import * as T from 'three';
import { STRIDE, trackingTime } from './travelling.js';
import { Batch } from './coach.js';

const crossingCue = 16.59;
const crossingTime = trackingTime(crossingCue);
const dark = 0x18202d,
  enamel = 0xe7ded0,
  red = 0xb83c24,
  brass = 0xba9463;
const vertex = `
  attribute vec3 base;
  attribute float kind;
  varying vec3 paint,N,P;
  varying float type;
  void main(){
    paint=base;
    type=kind;
    P=(modelMatrix*vec4(position,1.)).xyz;
    N=mat3(modelMatrix)*normal;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }`;
const fragment = `
  varying vec3 paint,N,P;
  varying float type;
  uniform vec3 haze,zenith,sun,warm;
  uniform float night,lamps,time,exposure;
  void main(){
    vec3 n=normalize(N),v=normalize(cameraPosition-P);
    vec3 r=reflect(-v,n);
    float edge=pow(max(0.,1.-abs(dot(v,n))),3.);
    vec3 sky=mix(haze,zenith,smoothstep(-.28,.6,r.y));
    vec3 body=paint*(vec3(.29,.32,.42)*(.91-.38*night)+warm*(.36+.19*n.y+.37*max(0.,dot(n,sun))));
    body+=edge*sky*.23;
    if(type>.5&&type<1.5)body=sky*(.18+.46*edge)+paint*(.08+lamps*.89);
    if(type>1.5&&type<2.5)body=paint*(.86+.46*lamps);
    if(type>2.5&&type<3.5)body=paint*(.61+1.1*pow(.5+.5*cos(time*4.68),6.));
    if(type>3.5)body=vec3(.019,.032,.051)+sky*(.29+.58*edge)+warm*pow(max(0.,dot(sun,r)),24.);
    float d=distance(cameraPosition,P);
    gl_FragColor=vec4(mix(body,haze,min(1.,.00116*d+smoothstep(335.,650.,d))),exposure);
  }`;

// Longitudinal sections of a displacement hull. Flare the rail above the
// waterline and give the bow more sheer than the square transom.
function hull(b, length, beam, y, depth, color) {
  const shape = new T.Shape();
  const half = length / 2,
    z = beam / 2;
  shape.moveTo(-half + 0.34, -z);
  shape.lineTo(half * 0.45, -z);
  shape.bezierCurveTo(half * 0.83, -z, half * 0.98, -z * 0.24, half, 0);
  shape.bezierCurveTo(half * 0.98, z * 0.24, half * 0.83, z, half * 0.45, z);
  shape.lineTo(-half + 0.34, z);
  shape.quadraticCurveTo(-half, z, -half, z * 0.84);
  shape.lineTo(-half, -z * 0.84);
  shape.quadraticCurveTo(-half, -z, -half + 0.34, -z);
  const geom = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 9 });
  geom.rotateX(-Math.PI / 2);
  const attr = geom.getAttribute('position');
  for (let i = 0; i < attr.count; i++) {
    const u = attr.getX(i) / half,
      v = attr.getY(i) / depth;
    attr.setZ(i, attr.getZ(i) * (0.95 + 0.05 * v));
    attr.setX(i, attr.getX(i) - 0.19 * depth * (1 - v) * u);
    attr.setY(i, attr.getY(i) + 0.51 * Math.max(0, u) ** 4);
  }
  geom.computeVertexNormals();
  b.add(geom, 0, y, 0, 1, 1, 1, color);
  geom.dispose();
}

function vessel(yacht) {
  const b = new Batch();
  const L = yacht ? 28 : 46,
    W = yacht ? 6.6 : 8.7;
  hull(b, L - 0.12, W - 0.3, -1.2, 1.56, red);
  hull(b, L, W, 0.24, 1.27, yacht ? enamel : dark);
  hull(b, L + 0.17, W + 0.12, 1.49, 0.18, brass);
  hull(b, L, W, 1.66, 0.19, enamel);
  const cabin = (x, y, w, d, h, bridge) => {
    b.bevel(x, y + h * 0.5, 0, w, h, d, 0.29, enamel);
    b.bevel(x, y + h * 0.57, 0, w + 0.12, h * 0.58, d + 0.13, 0.31, dark);
    b.bevel(x - 0.12, y + h, 0, w + 1.05, 0.27, d + 0.72, 0.11, enamel);
    for (const s of [-1, 1]) {
      const n = Math.floor(w / 1.49);
      for (let j = 0; j < n; j++) {
        const amber = (j * 7 + Math.round(y * 8)) % 9;
        b.box(
          x + w * ((j + 0.5) / n - 0.5),
          y + h * 0.58,
          s * (d * 0.5 + 0.086),
          w / n - 0.14,
          h * 0.47,
          0.065,
          bridge ? 0x395562 : amber < 2 ? 0x392d27 : amber < 5 ? 0xd08946 : 0xf2bc73,
          1
        );
      }
      b.box(x, y + 0.24, s * (d * 0.5 + 0.05), w - 0.46, 0.14, 0.12, yacht ? dark : red);
      b.box(
        x + s * (w * 0.5 + 0.079),
        y + h * 0.57,
        0,
        0.048,
        h * 0.44,
        d - 0.61,
        bridge ? 0x293d54 : 0xcd8846,
        1
      );
      for (let j = -2; j <= 2; j++)
        b.box(
          x + s * (w * 0.5 + 0.13),
          y + h * 0.57,
          j * d * 0.164,
          0.041,
          h * 0.59,
          0.075,
          enamel
        );
      if (bridge)
        b.box(
          x + w * 0.16,
          y + h + 0.25,
          s * d * 0.52,
          0.31,
          0.23,
          0.18,
          s === 1 ? 0x3affbd : 0xff3420,
          2
        );
    }
  };
  cabin(-0.065 * L, 1.85, L * 0.74, W - 0.91, 2.4, false);
  if (!yacht) cabin(-3.1, 4.32, 29.3, W - 1.42, 2.37, false);
  const deck = yacht ? 4.39 : 6.84;
  cabin(L * 0.153, deck, yacht ? 6.8 : 9.6, W - 2.7, 1.88, true);
  b.box(-L * 0.14, deck + 0.93, 0, 2.48, 1.94, 1.58, dark, 0, [0, 0, 0.19]);
  b.box(-L * 0.14 - 0.12, deck + 1.44, 0, 2.51, 0.47, 1.62, red, 0, [0, 0, 0.19]);
  for (const s of [-1, 1]) {
    for (const level of yacht ? [1.86] : [1.86, 4.43, 6.93]) {
      const len = (level < 3 ? 0.847 : level < 6 ? 0.734 : 0.62) * L;
      const z = s * (W * 0.5 - (level < 3 ? 0.06 : level < 6 ? 0.28 : 0.63));
      for (const y of [0.48, 0.93]) b.box(-0.066 * L, level + y, z, len, 0.068, 0.07, enamel);
      for (let i = 0; i <= 18; i++)
        b.box(-0.066 * L + len * (i / 18 - 0.5), level + 0.47, z, 0.052, 1, 0.057, enamel);
    }
    for (let i = 0; i < 5; i++) {
      const dz = s * (W / 2 + 0.065);
      b.wheel(-L * 0.42 + i * L * 0.16, 1.09, dz, 0.37, 0.22, dark);
    }
    b.box(-L * 0.217, deck + 0.48, s * W * 0.283, 4.35, 0.61, 1.24, red);
  }
  const mast = L * 0.116;
  b.box(mast, deck + 3.46, 0, 0.12, 3.54, 0.12, enamel);
  b.box(mast, deck + 4.34, 0, 0.15, 0.13, 2.45, enamel);
  b.box(mast, deck + 5.33, 0, 0.25, 0.27, 0.25, 0xffe6b6, 2);
  b.bevel(mast - 1.54, deck + 2.5, 0, 0.85, 0.85, 0.85, 0.4, enamel);
  return b.geometry();
}

// Nose points along local +X. The rotor hub and the tail rotor are separate
// axes, so the bank, pitch and blade motion never shear the fuselage.
function helicopter() {
  const b = new Batch();
  const ball = new T.SphereGeometry(1, 22, 14);
  const oval = (x, y, z, rx, ry, rz, c, k = 0) => b.add(ball, x, y, z, rx, ry, rz, c, k);
  oval(0, 0, 0, 3.61, 1.31, 1.28, enamel);
  oval(1.47, 0.16, 0, 2.31, 1.17, 1.235, 0x263344, 4);
  oval(0.08, -0.66, 0, 3.2, 0.72, 1.13, 0x263040);
  oval(-0.97, 1.03, 0, 1.88, 0.62, 0.96, dark);
  oval(2.64, -0.91, 0, 0.29, 0.26, 0.26, 0xffedbb, 2);
  const boom = new T.CylinderGeometry(0.66, 0.155, 6.09, 12);
  b.add(boom, -5.22, 0.47, 0, 1, 1, 1, enamel, 0, [0, 0, -1.708]);
  b.box(-8.09, 1.45, 0, 0.68, 2.73, 0.131, red, 0, [0, 0, 0.28]);
  b.box(-7.15, 0.84, 0, 0.69, 0.114, 3.26, dark);
  b.box(-8.42, 2.8, 0, 0.22, 0.21, 0.23, 0xff3d1f, 3);
  b.box(0, 1.66, 0, 0.21, 1.15, 0.21, dark);
  for (const s of [-1, 1]) {
    oval(-1.89, 1.17, 0.72 * s, 0.82, 0.39, 0.39, enamel);
    oval(-2.51, 1.22, 0.77 * s, 0.29, 0.28, 0.28, dark);
    b.bevel(-0.57, 0.246, 1.205 * s, 1.93, 1.04, 0.17, 0.078, dark, 4);
    b.box(-0.63, 0.24, 1.295 * s, 0.104, 1.07, 0.049, enamel);
    b.box(0.53, 0.236, 1.226 * s, 0.13, 1.14, 0.11, enamel, 0, [0, 0, 0.162]);
    b.box(0.08, -0.334, 1.255 * s, 3.77, 0.135, 0.064, red);
    b.box(-0.19, -1.89, 1.23 * s, 5.65, 0.093, 0.092, dark);
    b.box(2.81, -1.72, 1.23 * s, 0.62, 0.099, 0.098, dark, 0, [0, 0, 0.52]);
    for (const x of [-1.46, 1.64])
      b.box(x, -1.41, 0.99 * s, 0.097, 1.11, 0.095, dark, 0, [0.48 * s, 0, 0]);
    oval(-0.31, -0.42, 1.279 * s, 0.114, 0.137, 0.116, s === 1 ? 0x2dffb0 : 0xff301e, 2);
  }
  ball.dispose();
  boom.dispose();
  const rotor = new Batch();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    rotor.box(3.21 * Math.cos(a), 0, -3.21 * Math.sin(a), 6.47, 0.053, 0.222, dark, 0, [0, a, 0]);
    rotor.box(6.32 * Math.cos(a), 0, -6.32 * Math.sin(a), 0.24, 0.061, 0.23, brass, 0, [0, a, 0]);
  }
  return [b.geometry(), rotor.geometry()];
}

export function harbourTraffic(scene, light) {
  const group = new T.Group();
  scene.add(group);
  const solid = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { ...light, exposure: { value: 1 } },
  });
  const blades = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { ...light, exposure: { value: 0.38 } },
  });
  blades.transparent = true;
  blades.depthWrite = false;
  const [airframe, rotor] = helicopter();
  const aircraft = new T.Mesh(airframe, solid);
  aircraft.name = 'River helicopter';
  const main = new T.Mesh(rotor, blades),
    tail = new T.Mesh(rotor, blades);
  main.position.y = 2.19;
  tail.position.set(-8.1, 1.61, 0.167);
  tail.scale.setScalar(0.155);
  aircraft.add(main, tail);
  group.add(aircraft);
  const ships = [new T.Mesh(vessel(false), solid), new T.Mesh(vessel(true), solid)];
  ships[0].name = 'Night ferry';
  ships[1].name = 'Launch';
  group.add(...ships);
  const wakes = ships.map(() => new T.Vector4());
  let take = -1,
    crossing = 0;
  function sail(i, centre, speed, lane, period, half, x, origin, t) {
    const ship = ships[i];
    const along =
      T.MathUtils.euclideanModulo(centre + t * speed - x + period * 0.5, period) - period * 0.5;
    ship.visible = Math.abs(along) < 652;
    const px = x - origin + along;
    ship.position.set(px, light.waterY.value + 0.075 * Math.sin(0.85 * t + i), lane);
    ship.rotation.set(
      0.013 * Math.sin(1.12 * t + i),
      speed < 0 ? Math.PI : 0,
      0.005 * Math.cos(0.82 * t + i),
      'YXZ'
    );
    wakes[i].set(px, lane, Math.sign(speed), half);
  }
  return {
    wakes,
    update(s) {
      const t = light.time.value,
        origin = light.origin.value;
      sail(0, 1000, -6.15, 57, 1952, 23, s.cameraX, origin, t);
      sail(1, 403, 7.3, -43, 2144, 14, s.cameraX, origin, t);
      // One crossing every other train. Once launched, flight time and rotor
      // speed belong to the city clock, even when the listener stops the train.
      if (
        s.number % 2 === 0 &&
        s.number !== take &&
        s.age >= crossingTime - 8 &&
        s.age < crossingTime + 6.4
      ) {
        take = s.number;
        crossing = t + (crossingTime - s.age);
      }
      const dt = t - crossing;
      aircraft.visible = take >= 0 && Math.abs(dt) < 6.4;
      if (!aircraft.visible) return;
      const direction = take % 4 === 0 ? -1 : 1;
      const dx = -11,
        dz = direction * 31;
      const x = take * STRIDE + 514 + s.speed * (crossingTime - crossingCue) + dx * dt;
      const y = 23 + 0.14 * dt * dt + 1.8 * Math.max(0, Math.abs(dt) - 2.4) ** 3;
      aircraft.position.set(x - origin, y, dz * dt);
      aircraft.rotation.set(
        0.097 * Math.cos(0.75 * dt),
        Math.atan2(-dz, dx),
        -0.067 + 0.029 * Math.sin(0.77 * dt),
        'YXZ'
      );
      main.rotation.y = t * 31.22;
      tail.rotation.set(Math.PI / 2, t * 89.4, 0);
    },
    dispose() {
      group.removeFromParent();
      for (const mesh of [aircraft, main, ...ships]) mesh.geometry.dispose();
      solid.dispose();
      blades.dispose();
    },
  };
}
