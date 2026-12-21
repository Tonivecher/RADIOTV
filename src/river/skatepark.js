import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { performer } from './performer.js';
import { curlAroundEdge } from './skateGrab.js';
import { axle, grip, skatePose, skateSample, skaters, wheelRadius } from './skateMotion.js';
import { cues, railEntry, railExit, skateLine } from './skateRuns.js';
import { shadowShader, skateShadows } from './skateShadows.js';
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
    ${shadowShader}

    float stoneHash(vec2 p) {
      vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
      q += dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }

    float stone(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f*f*(3.-2.*f);
      return mix(mix(stoneHash(i),stoneHash(i+vec2(1.,0.)),f.x),
                 mix(stoneHash(i+vec2(0.,1.)),stoneHash(i+1.),f.x),f.y)-.5;
    }
  #endif

  void main() {
    vec3 n = normalize(normalW);
    vec3 view = normalize(cameraPosition - positionW);
    vec3 halfVector = normalize(sun + view);
    float diffuse = max(0., dot(n, sun));
    float specular = max(0., dot(halfVector, n));
    vec3 value;
    #if defined(FOREDECK)
      vec3 p = local-vec3(${park.center},0.,0.);
      float footprint = max(length(dFdx(p)),length(dFdy(p)));
      float edge = min(.15,.55*footprint);
      float rim = mix(1.,rimLight(p),.76*shadowStyle.x);
      float castShadow = castBowl(p,edge);
      float contact = bowlContact(p.xz,edge);
      float grit = stone(p.xz*17.3)*(1.-smoothstep(.025,.11,footprint));
      float mottle = stone(p.xz*2.7)*(1.-smoothstep(.16,.42,footprint));
      vec3 concrete = pigment*(1.+.054*mottle+.042*grit);
      vec3 ambient = vec3(.43,.465,.50)*(1.-.39*night) + vec3(1.,.72,.44)*lamps*.24;
      vec3 direct = warm*(diffuse*.67+pow(specular,19.)*.026);
      value = concrete*(ambient*(1.-(.34-.11*night)*contact) +
        direct*rim*(1.-castShadow)*(1.-.29*contact));
    #elif defined(PARK_METAL)
      vec3 key = warm*(.31*diffuse+.23*pow(specular,12.)+.29*pow(specular,62.));
      vec3 sky = vec3(.47,.53,.60)*(1.-.36*night);
      value = pigment*(sky+key+vec3(.22,.15,.095)*lamps)+key*.22;
    #else
      value = pigment * (vec3(.39,.45,.56) * (1.-.39*night) + warm*diffuse*.66);
      value += warm*pow(specular,47.)*.14 + pigment*vec3(1.,.72,.44)*lamps*.32;
    #endif
    value = mix(value,haze,1.-exp(-.0038*max(0.,length(positionW-cameraPosition)-29.)));
    gl_FragColor = vec4(value,1.);
  }
`;

function material(uniforms, defines = {}) {
  return new T.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, vertexColors: true, uniforms, defines });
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

// Bake broad wheel wear into the bowl's vertex colors. The route intervals
// that are airborne or supported by the rail contribute no concrete wear.
const wheelPaths = skaters.flatMap(({ line }) => {
  const segments = [], a = new T.Vector3(), b = new T.Vector3();
  for (let t = 0; t < 16; t += 0.125) {
    const mid = t + 0.0625;
    if (cues[line].some(({ start, end }) => mid > start && mid < end) ||
        (line === 0 && mid > railEntry && mid < railExit)) continue;
    skateLine(line, t, a);
    skateLine(line, t + 0.125, b);
    const dx = b.x - a.x, dz = b.z - a.z;
    segments.push({ x: a.x, z: a.z, dx, dz, inverseLengthSq: 1 / (dx * dx + dz * dz) });
  }
  return segments;
});

function wheelWear(x, z) {
  let distanceSq = .16;
  for (const path of wheelPaths) {
    const dx = x - path.x, dz = z - path.z;
    const t = T.MathUtils.clamp((dx * path.dx + dz * path.dz) * path.inverseLengthSq, 0, 1);
    distanceSq = Math.min(distanceSq, (dx - t * path.dx) ** 2 + (dz - t * path.dz) ** 2);
  }
  const patch = .69 + .17 * Math.sin(x * 2.3 + z * 1.7) + .14 * Math.sin(z * 4.9 - x * 1.1 + Math.sin(x));
  return .055 * patch * (1 - T.MathUtils.smoothstep(distanceSq, .013, .16));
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
      const wear = wheelWear(x, z);
      if (row === 32 || row === 33) colors.push(0.315, 0.43, 0.43);
      else colors.push(0.63 + 0.13 * tint + warmth - wear,
        0.655 + 0.09 * tint - wear, 0.645 + 0.056 * tint - warmth - wear * 0.8);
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
  const rail = 0xbfc6c9, bracket = 0x50636f;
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

function addRider(group, light, finish, wheels, pads, kit, shadows, index) {
  const rigRoot = new T.Group(), boardRoot = new T.Group();
  rigRoot.name = 'Skater ' + (group.children.length + 1);
  boardRoot.name = 'Skateboard';
  const actor = performer(kit.style, { ...light, energy: { value: 0 }, arrival: { value: 1 } },
    { look: [4, 7, 3][kit.line], activity: 'skater' });
  // Reuse the articulated wardrobe and its relaxed finger curl. Each curl
  // matrix is stored relative to the wrist before replacing the dance pose.
  actor.update(0, 0, 0, 0);
  actor.mesh.rotation.set(0, 0, 0);
  actor.mesh.frustumCulled = false;
  const fingers = actor.mesh.material.uniforms.digitRig.value;
  const curl = fingers.map((finger, i) => actor.rig[6 + 6 * Math.floor(i / 10)].clone().invert().multiply(finger));
  const hinges = kit.line === 0 ? curl.slice(0, 10).map((finger, i) =>
    i % 2 ? curl[i - 1].clone().invert().multiply(finger) : finger) : null;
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
      const grabbing = hinges && state.grab > 0;
      if (grabbing) curlAroundEdge(fingers, hinges, actor.rig[6], T.MathUtils.smoothstep(state.grab, 0.48, 1));
      for (let i = grabbing ? 10 : 0; i < fingers.length; i++)
        fingers[i].multiplyMatrices(actor.rig[6 + 6 * Math.floor(i / 10)], curl[i]);
      helmet.matrix.copy(actor.rig[2]);
      helmet.matrixWorldNeedsUpdate = true;
      for (const { mesh, joint } of protectors) {
        mesh.matrix.copy(actor.rig[joint]);
        if (joint === 5 || joint === 11) mesh.matrix.multiply(elbowPad);
        mesh.matrixWorldNeedsUpdate = true;
      }
      shadows.rider(index, state, actor.rig, kit.style === 2 ? 0.164 : 0.134);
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
  const shadows = skateShadows(root, light);
  const surfaceMaterial = material({ ...light, ...shadows.uniforms }, { FOREDECK: 1 });
  const trim = material(light), metal = material(light, { PARK_METAL: 1 });
  const floor = new T.Mesh(ridingSurface(), surfaceMaterial);
  floor.name = 'Recessed bowl';
  const fittings = new T.Mesh(fixtures(), metal);
  const wheels = wheelsGeometry(), pads = protectivePads();
  const figures = skaters.map((kit, i) => addRider(riders, light, trim, wheels, pads, kit, shadows, i));
  root.add(floor, fittings, riders);
  parent.add(root);
  return {
    update(time, distance, inView) {
      // The bowl closes the hole in the hull at every level of detail.
      const active = inView && distance < 69;
      riders.visible = active;
      shadows.update(active);
      if (active) for (const rider of figures) rider.update(time);
    },
    dispose() {
      root.removeFromParent();
      for (const rider of figures) rider.dispose();
      for (const geometry of [floor.geometry, fittings.geometry, wheels, pads]) geometry.dispose();
      surfaceMaterial.dispose();
      trim.dispose();
      metal.dispose();
    },
  };
}
