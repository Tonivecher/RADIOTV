import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { performer } from './performer.js';
import { axle, grip, skatePose, skateSample, skaters, wheelRadius } from './skateMotion.js';
import { grindRail, park, parkHeight, parkPoint, parkRim } from './skateTerrain.js';

const vertex = `
  varying vec3 pigment, normalW, positionW, local;
  void main() {
    pigment = color;
    local = position;
    normalW = mat3(modelMatrix) * normal;
    vec4 p = modelMatrix * vec4(position, 1.);
    positionW = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;

const fragment = `
  varying vec3 pigment, normalW, positionW, local;
  uniform vec3 sun, warm, haze;
  uniform float night, lamps;
  #ifdef FOREDECK
    uniform vec4 contacts[3];
  #endif
  void main() {
    vec3 n = normalize(normalW);
    vec3 view = normalize(cameraPosition - positionW);
    float diffuse = max(0., dot(n, sun));
    float specular = pow(max(0., dot(normalize(sun + view), n)), 47.);
    vec3 value = pigment * (vec3(.39,.45,.56) * (1.-.39*night) + warm*diffuse*.66);
    value += warm*specular*.14 + pigment*vec3(1.,.72,.44)*lamps*.32;
    #ifdef FOREDECK
      vec2 p = local.xz;
      float a = dot(p,vec2(79.,-47.)), b = dot(p,vec2(33.,89.));
      float grain = cos(a)*sin(b)*(1.-smoothstep(.65,2.4,max(fwidth(a),fwidth(b))));
      float fleck = sin(dot(p,vec2(11.,19.)))*sin(dot(p,vec2(-9.,15.)));
      float joint = abs(fract((p.x+p.y*.26)/2.45+.13)-.5);
      float seam = 1.-smoothstep(.004,.004+fwidth(joint),joint);
      float lap = length(vec2((p.x-36.5)/4.3,(p.y-.14)/2.85));
      float worn = exp(-24.*abs(lap-1.))*(.55+.45*sin(p.x*3.1+p.y*2.7));
      float scuff = exp(-95.*abs(lap-.902-.009*sin(p.x*8.)))*smoothstep(.05,.96,fleck);
      float railSpan = smoothstep(34.56,34.8,p.x)*(1.-smoothstep(38.,38.23,p.x));
      float railOffset = p.y+.87;
      float railShade = exp(-48.*railOffset*railOffset)*railSpan;
      value *= (1.+grain*.021+fleck*.019-.11*seam-.071*worn-.09*scuff-.10*railShade)
             * (1.-.26*smoothstep(4.23,5.02,local.y));
      for (int i=0;i<3;i++) {
        vec4 c = contacts[i];
        vec2 d = local.xz-c.xy;
        vec2 shadow = d-vec2(.34,-.18)*(1.+c.z);
        float contact = exp(-dot(d,d)*8./(1.+3.*c.z))*.42/(1.+8.*c.z);
        float body = exp(-dot(shadow*vec2(.85,1.4),shadow*vec2(.85,1.4))*2.4)*.31;
        value *= 1.-c.w*(contact+body);
      }
    #endif
    value = mix(value,haze,1.-exp(-.0038*max(0.,length(positionW-cameraPosition)-29.)));
    gl_FragColor = vec4(value,1.);
  }
`;

function material(light, contacts) {
  return new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    vertexColors: true,
    uniforms: contacts ? { ...light, contacts: { value: contacts } } : light,
    defines: contacts ? { FOREDECK: 1 } : {},
  });
}

function paint(source, color) {
  const shape = source.index ? source.toNonIndexed() : source;
  if (shape !== source) source.dispose();
  const values = [];
  const c = new T.Color(color).convertLinearToSRGB();
  for (let i = 0; i < shape.attributes.position.count; i++) values.push(c.r, c.g, c.b);
  shape.deleteAttribute('uv');
  shape.setAttribute('color', new T.Float32BufferAttribute(values, 3));
  return shape;
}

function combine(pieces) {
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return geometry;
}

function slab(w, h, d, x, y, z, color) {
  return paint(new T.BoxGeometry(w, h, d).translate(x, y, z), color);
}

function tube(a, b, radius, color) {
  const p = new T.Vector3(...a), q = new T.Vector3(...b);
  const direction = q.clone().sub(p);
  const axis = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), direction.clone().normalize());
  p.lerp(q, 0.5);
  return paint(new T.CylinderGeometry(radius, radius, direction.length(), 10).applyQuaternion(axis)
    .translate(p.x, p.y, p.z), color);
}

export function ridingSurface() {
  const geometry = new T.BufferGeometry();
  const positions = [park.center, parkHeight(park.center, 0), 0];
  const colors = [0.63, 0.67, 0.65], indices = [];
  const count = parkRim.length, rings = 34;
  for (let row = 1; row <= rings; row++) {
    // Additional rings track the two inlaid rim stripes.
    const r = row <= 30 ? row * 0.0316 : [0.961, 0.967, 0.986, 1][row - 31];
    for (let i = 0; i < count; i++) {
      const angle = 2 * Math.PI * i / count;
      const [x, z] = row === rings ? parkRim[i] : parkPoint(r, angle);
      positions.push(x, parkHeight(x, z), z);
      const tint = T.MathUtils.smoothstep(r, 0.42, 0.96);
      const warmth = 0.018 * Math.cos(angle - 0.6) * tint;
      if (row === 32 || row === 33) colors.push(0.315, 0.43, 0.43);
      else colors.push(0.63 + 0.15 * tint + warmth, 0.67 + 0.08 * tint, 0.65 + 0.04 * tint - warmth);
      const a = 1 + (row - 1) * count + i, b = 1 + (row - 1) * count + (i + 1) % count;
      if (row === 1) indices.push(0, b, a);
      else indices.push(a - count, b - count, a, b - count, b, a);
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function fixtures() {
  const parts = [];
  const coping = new T.CatmullRomCurve3(parkRim.map(([x, z]) => new T.Vector3(x, park.rim + 0.006, z)), true);
  parts.push(paint(new T.TubeGeometry(coping, parkRim.length, 0.037, 8, true), 0xa5aaa0));
  const { from, to, y, z, radius } = grindRail;
  const rail = 0xa8aaa1, bracket = 0x42565a;
  parts.push(tube([from, y, z], [to, y, z], radius, rail));
  for (const x of [from, to]) {
    const floor = parkHeight(x, z);
    parts.push(tube([x, floor, z], [x, y, z], radius * 0.88, bracket));
    parts.push(slab(0.15, 0.017, 0.14, x, floor + 0.009, z, bracket));
  }
  return combine(parts);
}

function boardGeometry(color) {
  const parts = [];
  const rings = 10, samples = 28;
  const vertices = [], index = [], colors = [];
  const palette = [0x23292d, 0xb79066, color].map((c) => new T.Color(c).convertLinearToSRGB());
  for (let i = 0; i <= rings; i++) {
    const angle = Math.PI * i / rings;
    const w = 0.119 * Math.sin(angle) ** 0.36;
    const z = 0.423 * Math.cos(angle);
    const kick = 0.054 * T.MathUtils.smoothstep(Math.abs(z), 0.235, 0.425);
    for (let k = 0; k < samples; k++) {
      const a = 2 * Math.PI * k / samples, top = Math.sin(a);
      vertices.push(w * Math.cos(a), grip - 0.009 + 0.009 * top + kick, z);
      const c = palette[top > 0.15 ? 0 : top < -0.22 ? 2 : 1];
      colors.push(c.r, c.g, c.b);
      if (i) {
        const h = (i - 1) * samples + k, j = (i - 1) * samples + (k + 1) % samples;
        index.push(h, h + samples, j, j, h + samples, j + samples);
      }
    }
  }
  const deck = new T.BufferGeometry();
  deck.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  deck.setIndex(index);
  deck.computeVertexNormals();
  const skin = deck.toNonIndexed();
  deck.dispose();
  skin.setAttribute('color', new T.Float32BufferAttribute(index.flatMap((i) => colors.slice(3 * i, 3 * i + 3)), 3));
  parts.push(skin);
  for (const z of [-axle, axle]) {
    parts.push(slab(0.102, 0.016, 0.056, 0, 0.082, z, 0x333b40));
    parts.push(tube([0, 0.077, z - 0.019], [0, 0.018, z], 0.025, 0xaaaeb1));
    parts.push(tube([-0.101, 0, z], [0.101, 0, z], 0.014, 0xc3c6c8));
    for (const x of [-0.037, 0.037]) for (const dz of [-0.018, 0.018])
      parts.push(slab(0.011, 0.003, 0.012, x, grip + 0.002, z + dz, 0xb39f89));
  }
  return combine(parts);
}

function wheelsGeometry() {
  const parts = [];
  for (const x of [-0.095, 0.095]) {
    parts.push(tube([x - .015, 0, 0], [x + .015, 0, 0], wheelRadius, 0xe7d9bb));
    const outside = x + Math.sign(x) * 0.016;
    parts.push(tube([outside - 0.002, 0, 0], [outside + 0.002, 0, 0], 0.012, 0x41545c));
    parts.push(slab(0.003, 0.008, 0.003, outside + Math.sign(x) * 0.002, 0.018, 0.002, 0xc16e42));
  }
  return combine(parts);
}

function helmetGeometry(color, curls) {
  const shell = new T.SphereGeometry(1, 24, 12, 0, 2 * Math.PI, 0, curls ? 1.99 : 1.77)
    .scale(curls ? 0.174 : 0.139, curls ? 0.167 : 0.136, curls ? 0.182 : 0.153)
    .translate(0, 0.096, -0.022);
  const parts = [paint(shell, color)];
  for (const side of [-1, 1]) {
    parts.push(tube([side * 0.125, 0.083, -0.041], [side * 0.062, -0.096, 0.050], 0.008, 0x252b30));
    parts.push(tube([side * 0.117, 0.09, 0.039], [side * 0.069, -0.06, 0.045], 0.006, 0x252b30));
    for (const z of [-0.074, -0.029, 0.019]) {
      parts.push(paint(new T.SphereGeometry(1, 8, 6).scale(0.009, 0.016, 0.010)
        .translate(side * ((curls ? 0.152 : 0.117) - Math.abs(z + 0.025) * 0.23), 0.168, z), 0x303636));
    }
  }
  parts.push(tube([-0.062, -0.096, 0.050], [0.062, -0.096, 0.050], 0.008, 0x252b30));
  return combine(parts);
}

function protectivePads() {
  return combine([
    paint(new T.SphereGeometry(1, 14, 8).scale(0.088, 0.099, 0.047).translate(0, -0.008, 0.078), 0x242d36),
    paint(new T.SphereGeometry(1, 12, 6).scale(0.064, 0.071, 0.021).translate(0, -0.004, 0.116), 0x4d6270),
    paint(new T.CylinderGeometry(0.091, 0.092, 0.036, 12, 1, true).scale(1, 1, 0.93)
      .translate(0, -0.048, 0.015), 0x233440),
  ]);
}

function addRider(group, light, finish, wheels, pads, kit) {
  const rigRoot = new T.Group(), boardRoot = new T.Group();
  rigRoot.name = 'Skater ' + (group.children.length + 1);
  boardRoot.name = 'Skateboard';
  const actor = performer(kit.style, { ...light, energy: { value: 0 }, arrival: { value: 1 } });
  // Reuse the articulated wardrobe and its relaxed finger curl. Each curl
  // matrix is stored relative to the wrist before replacing the dance pose.
  actor.update(0, 0, 0, 0);
  actor.mesh.rotation.set(0, 0, 0);
  actor.mesh.frustumCulled = false;
  const fingers = actor.mesh.material.uniforms.digitRig.value;
  const curl = fingers.map((finger, i) => actor.rig[6 + 6 * Math.floor(i / 10)].clone().invert().multiply(finger));
  const board = new T.Mesh(boardGeometry(kit.deck), finish);
  const helmet = new T.Mesh(helmetGeometry(kit.helmet, kit.style === 2), finish);
  helmet.matrixAutoUpdate = false;
  const axles = [-axle, axle].map((z) => {
    const mesh = new T.Mesh(wheels, finish);
    mesh.position.z = z;
    return mesh;
  });
  const protectors = [8, 14, 5, 11].map((joint) => {
    const mesh = new T.Mesh(pads, finish);
    mesh.matrixAutoUpdate = false;
    return { mesh, joint };
  });
  boardRoot.add(board, ...axles);
  rigRoot.add(boardRoot, actor.mesh, helmet, ...protectors.map(({ mesh }) => mesh));
  group.add(rigRoot);
  const sample = skateSample();
  const elbowPad = new T.Matrix4();
  // A rotation keeps the shell on the outside of each elbow.
  elbowPad.makeRotationY(Math.PI).scale(new T.Vector3(0.64, 0.67, 0.69));
  return {
    update(time) {
      const state = sample(time, kit);
      rigRoot.position.set(state.x, state.y, state.z);
      rigRoot.rotation.y = state.yaw;
      boardRoot.quaternion.copy(state.board);
      for (const wheels of axles) wheels.rotation.x = state.wheel;
      skatePose(actor.rig, state, kit, time);
      for (let i = 0; i < fingers.length; i++)
        fingers[i].multiplyMatrices(actor.rig[6 + 6 * Math.floor(i / 10)], curl[i]);
      helmet.matrix.copy(actor.rig[2]);
      helmet.matrixWorldNeedsUpdate = true;
      for (const { mesh, joint } of protectors) {
        mesh.matrix.copy(actor.rig[joint]);
        if (joint === 5 || joint === 11) mesh.matrix.multiply(elbowPad);
        mesh.matrixWorldNeedsUpdate = true;
      }
      return state;
    },
    dispose() {
      actor.dispose();
      board.geometry.dispose();
      helmet.geometry.dispose();
    },
  };
}

export function skatepark(parent, light) {
  const root = new T.Group();
  root.name = 'Foredeck skatepark';
  const riders = new T.Group();
  riders.name = 'Foredeck skaters';
  const contacts = skaters.map(() => new T.Vector4());
  const surfaceMaterial = material(light, contacts), trim = material(light);
  const floor = new T.Mesh(ridingSurface(), surfaceMaterial);
  floor.name = 'Recessed bowl';
  const fittings = new T.Mesh(fixtures(), trim);
  const wheels = wheelsGeometry(), pads = protectivePads();
  const figures = skaters.map((kit) => addRider(riders, light, trim, wheels, pads, kit));
  root.add(floor, fittings, riders);
  parent.add(root);
  return {
    update(time, distance, inView) {
      // The bowl closes the hole in the hull at every level of detail.
      const active = inView && distance < 69;
      if (!riders.visible && !active) return;
      riders.visible = active;
      for (let i = 0; i < figures.length; i++) {
        const c = contacts[i];
        if (!riders.visible) c.w = 0;
        else {
          const s = figures[i].update(time);
          c.set(s.x, s.z, s.air, 1);
        }
      }
    },
    dispose() {
      root.removeFromParent();
      for (const rider of figures) rider.dispose();
      for (const geometry of [floor.geometry, fittings.geometry, wheels, pads]) geometry.dispose();
      surfaceMaterial.dispose();
      trim.dispose();
    },
  };
}
