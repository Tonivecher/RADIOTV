import * as T from 'three';
import { stair } from './passengerRoutes.js';
import { shoeHeel, shoeToe, soleY } from './passengerSole.js';
import { linerPerimeter } from './shipWater.js';
import { parkRim } from './skateTerrain.js';
import { flushShadowInstances } from './shadowInstances.js';

const { smoothstep } = T.MathUtils;
const deck = 0, landing = 5, tread = 6;
const deckHeights = [5, 8.79, 12.13, 15.37, 18.35];
const stairStart = stair.firstX - 0.155;
const depthBias = 0.003;

// The top faces and the suite walls built by hull() and terraces() in linerModel.
const edges = [
  [-35.5, 43.81, 10, 2.92, 23],
  [-15.58, 32.6, 9.47, 2.62, 7.45],
  [-10.65, 30.43, 8.91, 2.62, 7.45],
  [-6, 28, 8.29, 2.62, 7.45],
  [3.11, 26.27, 7.14, 2.62, 7.45],
];
const walls = [
  [-14, 31, 8.51, 2.14, 7.04],
  [-9.3, 29, 7.91, 2.14, 7.04],
  [-4.3, 26.8, 7.17, 2.14, 7.04],
  [4.72, 24.8, 6.32, 2.14, 7.04],
];
// Bay dividers on the three cabin balconies, from terraces().
const dividers = walls.slice(0, 3).map(([a, f], i) => {
  const trim = i === 1 ? .21 : 0;
  return new T.Vector4(a + 2.32, f - 7.05,
    edges[i + 1][2] - .61 - trim / 2, (.83 - trim) / 2);
});
const bowlRow = 5, wallRow = 6, contourWidth = 64;

// The rings are symmetric in z. Store their positive beam as a piecewise
// linear function of x so the clip follows the actual facets at the corners.
const contours = [...edges.map(args => linerPerimeter(...args)), parkRim,
  ...walls.map(args => linerPerimeter(...args))].map(loop => {
  const edge = [];
  for (const [x, z] of loop.slice().sort((a, b) => a[0] - b[0])) {
    const last = edge.at(-1);
    if (last && x - last[0] < 1e-8) last[1] = Math.max(last[1], Math.abs(z));
    else edge.push([x, Math.abs(z)]);
  }
  return edge;
});

function contourTexture() {
  const data = new Float32Array(contourWidth * contours.length * 4);
  for (const [row, points] of contours.entries()) {
    for (let i = 0; i < contourWidth; i++) {
      const [x, z] = points[Math.min(i, points.length - 1)];
      const offset = (row * contourWidth + i) * 4;
      data[offset] = x;
      data[offset + 1] = z;
      data[offset + 2] = points.length - 1;
    }
  }
  return floatTexture(data, contourWidth, contours.length);
}

function floatTexture(data, width, height) {
  const texture = new T.DataTexture(data, width, height, T.RGBAFormat, T.FloatType);
  texture.needsUpdate = true;
  return texture;
}

const nodes = [
  [0, 0, 0.02, 0], [1, 0, 0.49, 0], [2, 0, 0.025, 0], [2, 0, 0.133, -0.015],
  [4], [5], [6, 0, -0.116, 0.005], [7], [8], [9, 0, -0.029, 0.048],
  [10], [11], [12, 0, -0.116, 0.005], [13], [14], [15, 0, -0.029, 0.048],
  [9, 0, soleY, shoeHeel], [9, 0, soleY, shoeToe],
  [15, 0, soleY, shoeHeel], [15, 0, soleY, shoeToe],
];
const segments = [
  [0, 1, .158, .182], [1, 2, .114, .064], [2, 3, .083, .113],
  [1, 4, .106, .072], [4, 5, .068, .048], [5, 6, .05, .039],
  [0, 7, .125, .087], [7, 8, .091, .070], [8, 9, .069, .056],
  [1, 10, .106, .072], [10, 11, .068, .048], [11, 12, .05, .039],
  [0, 13, .125, .087], [13, 14, .091, .070], [14, 15, .069, .056],
];

// Each block carries four full-precision xyz points in three varying rows.
// The remaining joints and both soles are sampled only on receiver fragments.
const bodyBlocks = 3;
const vertexJoints = bodyBlocks * 4;
const firstSole = nodes.length - 4;

function shaderJoint(index) {
  if (index >= vertexJoints) return `joint${index}`;
  const start = index * 3;
  const xyz = [start, start + 1, start + 2].map(n => `body[${Math.floor(n / 4)}].${'xyzw'[n % 4]}`);
  return `vec3(${xyz.join(',')})`;
}

const vertexShader = `
  uniform highp sampler2D poses;
  in vec4 receiver;
  flat out vec4 body[${bodyBlocks * 3}];
  flat out vec4 caster;
  flat out vec4 surface;
  out vec3 plank;
  void main() {
    int row = int(receiver.x);
    caster = texelFetch(poses, ivec2(${nodes.length}, row), 0);
    for (int block = 0; block < ${bodyBlocks}; block++) {
      int j = block * 4, slot = block * 3;
      vec3 a = texelFetch(poses, ivec2(j, row), 0).xyz;
      vec3 b = texelFetch(poses, ivec2(j+1, row), 0).xyz;
      vec3 c = texelFetch(poses, ivec2(j+2, row), 0).xyz;
      vec3 d = texelFetch(poses, ivec2(j+3, row), 0).xyz;
      body[slot] = vec4(a,b.x);
      body[slot+1] = vec4(b.yz,c.xy);
      body[slot+2] = vec4(c.z,d);
    }
    surface = receiver;
    vec4 p = instanceMatrix * vec4(position, 1.);
    plank = p.xyz;
    gl_Position = projectionMatrix * modelViewMatrix * p;
  }
`;

const fragmentShader = `
  uniform sampler2D contours;
  uniform highp sampler2D poses;
  uniform vec3 key, across, vertical;
  uniform vec3 shadowStyle;
  uniform vec4 dividers[3];
  flat in vec4 body[${bodyBlocks * 3}];
  flat in vec4 caster;
  flat in vec4 surface;
  in vec3 plank;
  out vec4 shadowColor;

  // Signed lateral clearance. The standing sections have a long straight
  // edge, otherwise bisect the same x intervals used by the timber triangles.
  float clearance(vec2 p, int row) {
    vec3 first = texelFetch(contours, ivec2(0, row), 0).xyz;
    vec2 last = texelFetch(contours, ivec2(int(first.z), row), 0).xy;
    if (p.x < first.x) return min(p.x-first.x,first.y-abs(p.y));
    if (p.x > last.x) return min(last.x-p.x,last.y-abs(p.y));
    int l = 0, r = int(first.z);
    for (int step = 0; step < 6; step++) {
      if (r-l < 2) break;
      int mid = (l+r)/2;
      if (texelFetch(contours, ivec2(mid, row), 0).x < p.x) l = mid;
      else r = mid;
    }
    vec2 a = texelFetch(contours, ivec2(l, row), 0).xy;
    vec2 b = texelFetch(contours, ivec2(r, row), 0).xy;
    float beam = mix(a.y, b.y, clamp((p.x-a.x)/max(.00001,b.x-a.x),0.,1.));
    return min(beam-abs(p.y), min(p.x-first.x,last.x-p.x));
  }

  float receiverEdge(vec2 p, int id) {
    if (id == ${deck}) {
      float edge = clearance(p, id);
      float bridge = min(min(p.x-(${stair.bridgeStart}), ${stair.bridgeEnd}-p.x),
        1.095-abs(abs(p.y)-${stair.sideZ}));
      // The bridge continues under the deck skin. Open that seam at the transom.
      return min(max(edge, bridge), -clearance(p, ${bowlRow}));
    }
    if (id < ${landing}) return clearance(p, id);
    // Stair rectangles have already been trimmed on the CPU.
    return .08;
  }

  float blocked(vec3 p, int id) {
    if (id < ${landing - 1}) return clearance(p.xz, id+${wallRow});
    // Raked exhausts on the top deck; use the inner box of each rounded shell.
    vec2 at = vec2(p.x-9.+.245*(p.y-20.11), abs(p.z)-3.1);
    return min(2.37-abs(at.x), 1.20-abs(at.y));
  }

  float bayMask(vec3 p, int id, float travel) {
    if (abs(key.x) < .001) return 0.;
    vec4 bay = dividers[id];
    float step = sign(key.x);
    float x = bay.x + 2.05 * (floor((p.x-bay.x)/2.05) + max(0.,step));
    float cover = 0.;
    for (int j = 0; j < 3; j++) {
      float at = (x-p.x)/key.x;
      if (x >= bay.x && x < bay.y && at > 0. && at < travel) {
        float z = p.z + at*key.z;
        float edge = min(1.3-at*key.y, bay.w-abs(abs(z)-bay.z));
        cover = max(cover,smoothstep(-.028,.028,edge));
      }
      x += step * 2.05;
    }
    return cover;
  }

  vec3 poseAt(int joint) {
    return texelFetch(poses, ivec2(joint, int(surface.x)), 0).xyz;
  }

  float capsule(vec3 receiverPoint, vec3 a, vec3 b, float r0, float r1, inout float height, float best) {
    vec2 line = vec2(dot(b-a, across), dot(b-a, vertical));
    vec3 delta = receiverPoint-a;
    vec2 from = vec2(dot(delta, across), dot(delta, vertical));
    float t = clamp(dot(from,line)/max(dot(line,line),.000001),0.,1.);
    vec3 centre = mix(a,b,t);
    float h = centre.y-receiverPoint.y;
    float radius = mix(r0,r1,t)*caster.w;
    float spread = .017 + max(0.,h)*shadowStyle.y;
    float amount = (1.-smoothstep(max(0.,radius-.57*spread),radius+spread,length(from-line*t)))
      * radius/(radius+spread*.52) * smoothstep(-.032,.04,h);
    if (amount > best) height = h;
    return max(best,amount);
  }

  float shoe(vec3 p, vec3 a, vec3 b) {
    vec2 line = b.xz-a.xz;
    float t = clamp(dot(p.xz-a.xz,line)/max(dot(line,line),.000001),0.,1.);
    vec3 at = mix(a,b,t);
    float h = at.y-p.y;
    float r = length(p.xz-at.xz);
    float spread = min(.037,.37*max(0.,h));
    return (1.-smoothstep(.043*caster.w,.098*caster.w+spread,r))
      * (1.-smoothstep(.006,.105,h)) * smoothstep(-.029,-.006,h);
  }

  void main() {
    int id = int(surface.y);
    float clip = receiverEdge(plank.xz, id);
    if (clip <= 0.) discard;
    vec3 p = plank-caster.xyz;
    p.y -= ${depthBias};
    float contact = max(shoe(p,poseAt(${firstSole}),poseAt(${firstSole + 1})),
      shoe(p,poseAt(${firstSole + 2}),poseAt(${firstSole + 3})));
    float projected = 0.;
    if (surface.z*shadowStyle.x > .0001) {
      float height = 0.;
      ${Array.from({ length: firstSole - vertexJoints }, (_, i) =>
        `vec3 joint${i + vertexJoints} = poseAt(${i + vertexJoints});`).join('\n      ')}
      ${segments.map(([a, b, r0, r1]) =>
        `projected = capsule(p,${shaderJoint(a)},${shaderJoint(b)},${r0},${r1},height,projected);`).join('\n      ')}
      if (projected > .001 && id < ${landing}) {
        // Fade behind the solid cabin; each test lies on the ray from the
        // receiver to the winning body segment.
        float travel = max(0.,height)/key.y;
        vec3 start = vec3(plank.x,plank.y-${depthBias},plank.z);
        float wall = -1.;
        for (int j = 0; j < 4; j++) {
          wall = max(wall,blocked(start+key*(travel*float(j)/4.),id));
        }
        float mask = smoothstep(-.035,.035,wall);
        if (id < ${dividers.length}) mask = max(mask,bayMask(start,id,travel));
        projected *= 1.-mask;
      }
      if (id >= ${tread}) {
        // An uphill ray can hit the next nosing before it reaches the body.
        int next = id-${tread}+1;
        float lip = next == ${stair.count} ? ${stair.bridgeStart} :
          (${stairStart}) + float(next)*${stair.run};
        float rise = next == ${stair.count} ? 5.-(plank.y-${depthBias}) : ${stair.rise};
        float travel = (lip-plank.x)/max(.0001,key.x);
        float atZ = plank.z+travel*key.z;
        if (key.x > 0. && travel*key.y < height && abs(abs(atZ)-${stair.sideZ}) < 1.09) {
          projected *= smoothstep(rise-.018,rise+.016,travel*key.y);
        }
        projected *= 1.-smoothstep(.76,1.30,abs(p.x));
      }
      projected *= surface.z*shadowStyle.x;
    }
    float opacity = max(projected,contact*.45)*surface.w*shadowStyle.z*smoothstep(0.,.042,clip);
    shadowColor = vec4(.04,.033,.036,opacity);
  }
`;

export function passengerShadowLight(parent, light, key, inverse) {
  parent.getWorldQuaternion(inverse).invert();
  // Only the solar vector can cast sunlight. The shared highlight key
  // interpolates toward the moon even while the moon is above the horizon.
  const solar = light.solar.value;
  key.copy(solar).applyQuaternion(inverse);
  const power = .41 * smoothstep(solar.y, .025, .24) * smoothstep(key.y, .02, .18)
    * (1 - .52 * light.lamps.value) * (1 - light.night.value);
  // Limit the penumbra footprint at grazing angles without changing azimuth.
  key.y = Math.max(.31, key.y);
  key.normalize();
  return power;
}

export function passengerShadows(parent, root, light, people) {
  const geometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  // At most the main deck, landing and the treads of one flight per person.
  const capacity = people.length + people.filter(person => person.route.stairs).length * (stair.count + 1);
  const receivers = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    .setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('receiver', receivers);
  const stride = nodes.length + 1;
  const samples = new Float32Array(people.length * stride * 4);
  const poses = floatTexture(samples, stride, people.length), boundaries = contourTexture();
  const key = new T.Vector3(), across = new T.Vector3(), vertical = new T.Vector3();
  const style = new T.Vector3();
  const material = new T.ShaderMaterial({
    glslVersion: T.GLSL3, vertexShader, fragmentShader, transparent: true, depthWrite: false,
    uniforms: {
      poses: { value: poses }, contours: { value: boundaries }, key: { value: key },
      across: { value: across }, vertical: { value: vertical }, shadowStyle: { value: style },
      dividers: { value: dividers },
    },
  });
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.name = 'Passenger shadows';
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  root.add(mesh);

  const inverse = new T.Quaternion(), point = new T.Vector3(), quad = new T.Matrix4();
  const bounds = new T.Vector4(), reach = new T.Vector4();
  let cursor = 0, row = 0, dx = 0, dz = 0, fade = 0;

  function include(box, x, z, pad) {
    box.set(Math.min(box.x,x-pad), Math.min(box.y,z-pad),
      Math.max(box.z,x+pad), Math.max(box.w,z+pad));
  }

  function place(id, y, cast, xMin, xMax, zMin, zMax) {
    const origin = (row * stride + nodes.length) * 4;
    const x = samples[origin], h = samples[origin+1], z = samples[origin+2];
    reach.set(Infinity, Infinity, -Infinity, -Infinity);
    if (cast > 0) {
      const tx = x+(h-y)*dx, tz = z+(h-y)*dz;
      reach.set(bounds.x+tx, bounds.y+tz, bounds.z+tx, bounds.w+tz);
    }
    // A heel and a toe can meet different tread planes during a transfer.
    for (let j = firstSole; j < nodes.length; j += 2) {
      const heel = (row * stride + j) * 4, toe = heel + 4;
      const a = h + samples[heel+1] - y, b = h + samples[toe+1] - y;
      if (Math.max(a,b) <= -.029 || Math.min(a,b) >= .105) continue;
      include(reach, x+samples[heel], z+samples[heel+2], .16);
      include(reach, x+samples[toe], z+samples[toe+2], .16);
    }
    const a = Math.max(reach.x,xMin), b = Math.min(reach.z,xMax);
    const c = Math.max(reach.y,zMin), d = Math.min(reach.w,zMax);
    if (b <= a || d <= c) return;
    quad.makeScale(b-a,1,d-c).setPosition((a+b)*.5,y+depthBias,(c+d)*.5);
    mesh.setMatrixAt(cursor,quad);
    receivers.setXYZW(cursor++,row,id,cast,fade);
  }

  return {
    begin() {
      cursor = row = 0;
      const power = passengerShadowLight(parent, light, key, inverse);
      style.set(power, .023 + .025 * (1 - smoothstep(key.y, .31, .55)), 1 - .22 * light.night.value);
      across.set(key.z,0,-key.x);
      if (across.lengthSq() < 1e-8) across.set(1,0,0);
      across.normalize();
      vertical.crossVectors(key,across);
      dx = -key.x/key.y;
      dz = -key.z/key.y;
    },
    cast(actor, person, distance) {
      fade = 1 - smoothstep(distance, 44, 64);
      if (fade <= 0) return;
      const { rig, mesh: figure } = actor;
      const { x, y, z } = figure.position;
      const direct = Number(style.x > .0001);
      const scale = person.scale;
      const pad = .29*scale/key.y;
      bounds.set(Infinity, Infinity, -Infinity, -Infinity);
      const first = row * stride * 4;
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i], bone = rig[node[0]];
        if (node.length === 1) point.setFromMatrixPosition(bone);
        else point.fromArray(node, 1).applyMatrix4(bone);
        point.multiplyScalar(scale).applyQuaternion(figure.quaternion);
        point.toArray(samples, first + i * 4);
        if (direct > 0) include(bounds, point.x+point.y*dx, point.z+point.y*dz, pad);
      }
      const info = first + nodes.length * 4;
      samples[info] = x;
      samples[info+1] = y;
      samples[info+2] = z;
      samples[info+3] = scale;
      const start = cursor;
      const level = deckHeights.indexOf(person.route.y);
      if (person.route.stairs) {
        const side = Math.sign(z)*stair.sideZ;
        const stairFade = 1 - smoothstep(x, -36.21, stair.bridgeEnd);
        const limit = 1.3;
        place(deck, 5, direct * (1 - stairFade * smoothstep(Math.abs(5-y), .05, .6)),
          -35.625, 43.81, -10, 10);
        place(landing, stair.landingY, direct * (1 - smoothstep(y-stair.landingY,.18,.67)),
          -40.5205, -32.8935, -7, 7);
        for (let j = 0; j < stair.count; j++) {
          const edge = stairStart+j*stair.run;
          const min = Math.max(x-limit,edge), max = Math.min(x+limit,edge+stair.run,stair.bridgeStart);
          if (max <= min) continue;
          const height = stair.firstY + j*stair.rise + .026;
          const weight = direct * (1 - smoothstep(Math.abs(height-y), .15, .57));
          place(tread+j, height, weight, min, max, side-1.09,side+1.09);
        }
      } else {
        const [min, max, width] = edges[level];
        place(level, person.route.y, direct, min, max, -width, width);
      }
      if (cursor > start) row++;
    },
    flush() {
      flushShadowInstances(mesh, receivers, cursor);
      if (cursor) poses.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      poses.dispose();
      boundaries.dispose();
    },
  };
}
