import * as T from 'three';
import { Batch } from './coach.js';
import { deckGlazing, shipQuad } from './linerModel.js';

const dark = 0x18202d,
  enamel = 0xe7ded0,
  red = 0xb83c24,
  brass = 0xba9463;
const vertex = `
  attribute vec3 base;
  attribute float kind;
  varying vec3 paint,N,P;
  varying float type;
  varying vec2 pane;
  varying vec3 local;
  void main(){
    paint=base;
    type=kind;
    pane=uv;
    local=position;
    P=(modelMatrix*vec4(position,1.)).xyz;
    N=mat3(modelMatrix)*normal;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }`;
const fragment = `
  varying vec3 paint,N,P;
  varying float type;
  varying vec2 pane;
  varying vec3 local;
  uniform vec3 haze,zenith,sun,warm;
  uniform float night,lamps,time,exposure,waterY;
  ${deckGlazing}
  float roundedPanel(vec2 point,vec2 span,float radius){
    vec2 q=abs(point)-span+radius;
    return length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
  }
  vec3 airGlass(vec3 sky,vec3 r,float edge){
    vec3 reflected=mix(haze*.32,sky,smoothstep(-.4,.22,r.y));
    return vec3(.023,.037,.053)+reflected*(.32+.51*edge)
          +warm*.67*pow(max(0.,dot(sun,r)),35.);
  }
  void main(){
    vec3 n=normalize(N),v=normalize(cameraPosition-P);
    vec3 r=reflect(-v,n);
    float edge=pow(max(0.,1.-abs(dot(v,n))),3.);
    vec3 sky=mix(haze,zenith,smoothstep(-.28,.6,r.y));
    vec3 body=paint*(vec3(.29,.32,.42)*(.91-.38*night)+warm*(.36+.19*n.y+.37*max(0.,dot(n,sun))));
    body+=edge*sky*.23;
    if((type>.5&&type<1.5)||(type>6.5&&type<7.5)){
      float bridge=step(6.5,type);
      float roomLight=mix(smoothstep(.15,.55,paint.r),.29,bridge);
      body=deckGlass(pane,P,n,v,paint,roomLight,bridge);
    }else if(type>1.5&&type<2.5){
      body=paint*(.86+.46*lamps);
    }else if(type>2.5&&type<3.5){
      body=paint*(.61+1.1*pow(.5+.5*cos(time*4.68),6.));
    }else if(type>4.5&&type<5.5){
      float ripple=.16*sin(P.x*(6.28318530718*830./3200.)+P.z*.53+time*1.18);
      float height=P.y-waterY+ripple;
      float wet=1.-smoothstep(.06,1.18,height);
      body*=1.-.49*wet;
      body+=sky*(.08+.18*edge)*(.3+.7*wet)+haze*.055*exp(-abs(height-.23)*2.1);
    }else if(type>5.5&&type<6.5){
      body*=.65+.35*smoothstep(0.,.72,abs(n.y));
      body+=sky*(.12+.32*edge)+warm*.48*pow(max(0.,dot(r,sun)),34.);
    }
    if(type>7.5){
      float front=smoothstep(-.01,.016,local.x-.89+local.y*.52-abs(local.z)*.33);
      float chin=smoothstep(-.02,.024,local.y+.78+max(0.,local.x-2.)*.13);
      float divider=(1.-smoothstep(.026,.054,abs(local.z)))*smoothstep(1.55,2.49,local.x);
      float jamb=1.-smoothstep(.036,.073,abs(local.x-2.20+local.y*.39-abs(local.z)*.42));
      vec3 canopy=airGlass(sky,r,edge);
      canopy=mix(canopy,vec3(.095,.12,.134)+.36*canopy,max(divider,jamb));
      body=mix(body,canopy,front*chin);
      float side=smoothstep(.72,.86,abs(local.z));
      vec2 door=vec2(local.x+.6-.14*local.y,local.y+.11);
      float outline=roundedPanel(door,vec2(1.04,.76),.16);
      float seal=1.-smoothstep(.012,.012+max(.009,fwidth(outline)),abs(outline));
      body*=1.-.52*seal*side;
      float belt=abs(local.y+.38+.086*local.x);
      float stripe=1.-smoothstep(.048,.065,belt);
      stripe*=smoothstep(-2.87,-1.62,local.x)*(1.-smoothstep(2.16,2.88,local.x));
      body=mix(body,body*vec3(.73,.18,.12),stripe*side);
      vec2 glazing=vec2(door.x,local.y-.23);
      float aperture=roundedPanel(glazing,vec2(.82,.375),.14);
      float gasket=1.-smoothstep(-.044,-.026,aperture);
      float window=1.-smoothstep(-.09,-.071,aperture);
      float pillar=smoothstep(.027,.055,abs(glazing.x-.04));
      vec3 glass=airGlass(sky,r,edge);
      glass+=vec3(.03,.046,.053)*(1.-smoothstep(-.28,.25,glazing.y));
      body=mix(body,vec3(.037,.045,.055),gasket*side);
      body=mix(body,glass,window*pillar*side);
      float grip=roundedPanel(door-vec2(-.54,-.27),vec2(.13,.027),.024);
      body=mix(body,.19+.26*sky,(1.-smoothstep(-.008,.012,grip))*side);
    }
    float d=distance(cameraPosition,P);
    gl_FragColor=vec4(mix(body,haze,min(1.,.00116*d+smoothstep(335.,650.,d))),exposure);
  }`;

// Longitudinal sections of a displacement hull. Flare the rail above the
// waterline and give the bow more sheer than the square transom.
function hull(b, length, beam, y, depth, color, kind = 0) {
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
  b.add(geom, 0, y, 0, 1, 1, 1, color, kind);
  geom.dispose();
}

function vessel(yacht) {
  const b = new Batch();
  const L = yacht ? 28 : 46,
    W = yacht ? 6.6 : 8.7;
  hull(b, L - 0.12, W - 0.3, -1.2, 1.56, red, 5);
  hull(b, L, W, 0.24, 1.27, yacht ? enamel : dark, 5);
  hull(b, L + 0.17, W + 0.12, 1.49, 0.18, brass, 6);
  hull(b, L, W, 1.66, 0.19, yacht ? 0xb9a893 : 0xb6b8b2);

  const cabin = (x, y, w, d, h, bridge) => {
    const half = w / 2,
      beam = d / 2;
    const corner = bridge ? 0.48 : 0.31;
    const plan = [
      [-half + corner, -beam],
      [half - corner, -beam],
      [half, -beam + corner],
      [half, beam - corner],
      [half - corner, beam],
      [-half + corner, beam],
      [-half, beam - corner],
      [-half, -beam + corner],
    ];
    const sill = y + h * (bridge ? 0.39 : 0.29),
      lintel = y + h * 0.91;
    const rake = bridge ? (yacht ? 0.77 : 0.29) : yacht ? 0.22 : 0.055;
    const trim = yacht ? 0x31535a : 0xa53b2a;
    b.bevel(x, (y + sill) / 2, 0, w, sill - y, d, 0.16, enamel);
    b.bevel(x - rake * 0.45, y + h, 0, w + 0.84 - rake, 0.27, d + 0.58, 0.12, enamel);
    for (let i = 0; i < plan.length; i++) {
      const [a, z] = plan[i],
        [u, v] = plan[(i + 1) % plan.length];
      const length = Math.hypot(u - a, v - z);
      const n = Math.max(1, Math.round(length / (bridge ? 1.86 : yacht ? 2.04 : 2.43)));
      const point = (t, height, recess) => {
        const px = T.MathUtils.lerp(a, u, t);
        const pz = T.MathUtils.lerp(z, v, t);
        const upper = (height - sill) / (y + h - sill);
        return [
          x + px - rake * (px / w + 0.5) * upper - (recess * (v - z)) / length,
          height,
          pz * (1 - 0.043 * upper) + (recess * (u - a)) / length,
        ];
      };
      const face = (l, r, bottom, top, inset, c, k = 0) =>
        shipQuad(
          b,
          [
            point(r, bottom, inset),
            point(l, bottom, inset),
            point(l, top, inset),
            point(r, top, inset),
          ],
          c,
          k
        );
      face(0, 1, sill - 0.15, sill + 0.065, 0, trim);
      face(0, 1, lintel, y + h - 0.06, 0, dark);
      const margin = Math.min(0.09, (length * 0.31) / n) / length;
      for (let j = 0; j < n; j++) {
        const l = j / n,
          r = (j + 1) / n,
          left = l + margin,
          right = r - margin;
        const inset = bridge ? 0.105 : 0.18;
        const low = sill + 0.055;
        const glazing = (j * 13 + i * 7 + Math.round(y * 10)) % 11;
        const tint = bridge ? 0x254953 : glazing < 2 ? 0x182935 : glazing < 6 ? 0x5c6358 : 0xa69475;
        const door = !bridge && (i === 0 || i === 4) && j === (yacht ? n - 2 : 1);
        face(l, left, low, lintel, 0, enamel);
        face(right, r, low, lintel, 0, enamel);
        face(
          left,
          right,
          low + 0.044,
          lintel - 0.042,
          inset,
          door ? 0x243b46 : tint,
          bridge ? 7 : 1
        );
        shipQuad(
          b,
          [
            point(right, low, 0),
            point(left, low, 0),
            point(left, low + 0.044, inset),
            point(right, low + 0.044, inset),
          ],
          dark,
          6
        );
        shipQuad(
          b,
          [
            point(left, lintel, 0),
            point(right, lintel, 0),
            point(right, lintel - 0.042, inset),
            point(left, lintel - 0.042, inset),
          ],
          dark,
          0
        );
        shipQuad(
          b,
          [
            point(left, lintel, 0),
            point(left, lintel - 0.042, inset),
            point(left, low + 0.044, inset),
            point(left, low, 0),
          ],
          dark,
          0
        );
        shipQuad(
          b,
          [
            point(right, low, 0),
            point(right, low + 0.044, inset),
            point(right, lintel - 0.042, inset),
            point(right, lintel, 0),
          ],
          dark,
          0
        );
        if (door) {
          const [px, py, pz] = point(left + 0.21 * (right - left), low - 0.26, -0.022);
          b.box(px, py, pz, 0.22, 0.052, 0.075, brass, 6);
        }
      }
    }
    if (bridge)
      for (const s of [-1, 1])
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
  };
  cabin(-0.065 * L, 1.85, L * 0.74, W - 0.91, 2.4, false);
  if (!yacht) cabin(-3.1, 4.32, 29.3, W - 1.42, 2.37, false);
  const deck = yacht ? 4.39 : 6.84;
  cabin(L * 0.153, deck, yacht ? 6.8 : 9.6, W - 2.7, 1.88, true);
  b.box(-L * 0.14, deck + 0.93, 0, 2.48, 1.94, 1.58, dark, 0, [0, 0, 0.19]);
  b.box(-L * 0.14 - 0.12, deck + 1.44, 0, 2.51, 0.47, 1.62, red, 0, [0, 0, 0.19]);
  const bollard = new T.CylinderGeometry(0.86, 1, 1, 10);
  b.bevel(L * 0.345, 2.02, 0, L * 0.108, 0.22, W * 0.31, 0.08, yacht ? 0xa98c71 : 0xa4a8a4);
  b.box(L * 0.398, 2.26, 0, 0.54, 0.52, yacht ? 0.82 : 1.15, dark, 6);
  b.box(-L * 0.472, 1.98, 0, 0.36, 0.34, W * 0.6, enamel);
  for (const s of [-1, 1]) {
    const forecastle = L * (yacht ? 0.305 : 0.294);
    for (const [dx, y, z] of [
      [0, 2.35, W * 0.44],
      [L * 0.095, 2.45, W * 0.32],
      [L * 0.154, 2.62, W * 0.12],
    ]) {
      b.box(forecastle + dx, y, s * z, 0.06, 0.86, 0.062, enamel);
      b.add(bollard, forecastle + dx - 0.25, y - 0.27, s * z * 0.74, 0.11, 0.26, 0.11, dark, 6);
    }
    for (const [x0, z0, x1, z1, y] of [
      [forecastle, W * 0.44, forecastle + L * 0.095, W * 0.32, 2.77],
      [forecastle + L * 0.095, W * 0.32, forecastle + L * 0.154, W * 0.12, 2.9],
    ]) {
      const dx = x1 - x0,
        dz = (z1 - z0) * s;
      b.box((x0 + x1) / 2, y, ((z0 + z1) * s) / 2, Math.hypot(dx, dz), 0.071, 0.071, enamel, 0, [
        0,
        -Math.atan2(dz, dx),
        0.04,
      ]);
    }
    if (!yacht)
      for (const x of [-16.1, -12.56, -0.64]) {
        const z = s * (W * 0.307);
        b.box(x, 6.99, z, 2.28, 0.27, 0.61, dark);
        b.box(x, 7.18, z, 2.31, 0.15, 0.66, 0xb28762);
        b.box(x, 7.51, z + s * 0.29, 2.31, 0.52, 0.1, 0xb28762);
      }
    for (const level of yacht ? [1.86] : [1.86, 4.43, 6.93]) {
      const len = (level < 3 ? 0.847 : level < 6 ? 0.734 : 0.62) * L;
      const z = s * (W * 0.5 - (level < 3 ? 0.06 : level < 6 ? 0.28 : 0.63));
      for (const y of [0.48, 0.93]) b.box(-0.066 * L, level + y, z, len, 0.068, 0.07, enamel);
      for (let i = 0; i <= 18; i++)
        b.box(-0.066 * L + len * (i / 18 - 0.5), level + 0.47, z, 0.052, 1, 0.057, enamel);
    }
    for (let i = 0; i < 5; i++) {
      const dz = s * (W / 2 + 0.02);
      const x = -L * 0.42 + i * L * 0.16;
      b.box(x, 1.49, dz + s * 0.05, 0.045, 0.58, 0.047, brass);
      b.wheel(x, 1.09, dz, 0.37, 0.22, dark);
      b.wheel(x, 1.09, dz + s * 0.115, 0.23, 0.034, 0x4c5556, 6);
      b.wheel(x, 1.09, dz + s * 0.14, 0.138, 0.031, 0x252b30);
    }
    b.box(-L * 0.217, deck + 0.48, s * W * 0.283, 4.35, 0.61, 1.24, red);
  }
  bollard.dispose();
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
  // A single skin carries the cockpit, cabin seals and painted livery.
  oval(0.055, 0, 0, 3.725, 1.31, 1.28, enamel, 8);
  oval(0.08, -0.66, 0, 3.2, 0.72, 1.13, 0x263040);
  oval(-0.96, 1.01, 0, 1.95, 0.64, 0.93, 0x33404a);
  oval(2.64, -0.91, 0, 0.29, 0.26, 0.26, 0xffedbb, 2);
  const boom = new T.CylinderGeometry(0.66, 0.155, 6.09, 12);
  b.add(boom, -5.22, 0.47, 0, 1, 1, 1, enamel, 0, [0, 0, -1.708]);
  const shape = new T.Shape();
  shape.moveTo(-7.71, 0.35);
  shape.lineTo(-8.34, 0.12);
  shape.lineTo(-8.794, 0.35);
  shape.lineTo(-8.43, 2.67);
  shape.quadraticCurveTo(-8.13, 2.79, -7.94, 2.66);
  shape.lineTo(-7.52, 0.93);
  const fin = new T.ExtrudeGeometry(shape, { depth: 0.126, bevelEnabled: false, curveSegments: 3 });
  b.add(fin, 0, 0, -0.063, 1, 1, 1, red);
  fin.dispose();
  b.box(-8.25, 1.56, 0, 0.22, 1.88, 0.145, 0x903d35, 0, [0, 0, 0.074]);
  b.box(-7.15, 0.84, 0, 0.69, 0.114, 3.26, dark);
  b.box(-8.42, 2.8, 0, 0.22, 0.21, 0.23, 0xff3d1f, 3);
  b.box(0, 1.66, 0, 0.21, 1.15, 0.21, dark);
  oval(0, 2.17, 0, 0.41, 0.15, 0.39, 0x52636c, 6);
  oval(-8.1, 1.61, 0.102, 0.26, 0.24, 0.12, dark, 6);
  for (const x of [-1.46, 1.64]) b.box(x, -0.83, 0, 0.13, 0.11, 1.72, dark, 6);
  for (const s of [-1, 1]) {
    oval(-1.63, 1.05, 0.61 * s, 1.27, 0.39, 0.4, enamel);
    oval(-2.57, 1.14, 0.662 * s, 0.46, 0.225, 0.274, 0x55606a, 6);
    oval(-2.89, 1.135, 0.66 * s, 0.18, 0.16, 0.21, dark);
    b.box(-0.19, -1.89, 1.23 * s, 5.65, 0.093, 0.092, dark);
    b.box(2.8, -1.74, 1.23 * s, 0.57, 0.099, 0.098, dark, 6, [0, 0, 0.52]);
    b.box(3.068, -1.566, 1.23 * s, 0.18, 0.092, 0.095, dark, 6, [0, 0, 0.67]);
    for (const x of [-1.46, 1.64]) {
      const topY = -0.82,
        bottomY = -1.89,
        topZ = 0.79,
        bottomZ = 1.23;
      const rise = topY - bottomY,
        offset = (topZ - bottomZ) * s;
      b.box(
        x,
        (topY + bottomY) / 2,
        ((topZ + bottomZ) * s) / 2,
        0.11,
        Math.hypot(rise, offset) + 0.04,
        0.11,
        dark,
        6,
        [Math.atan2(offset, rise), 0, 0]
      );
      b.box(x, bottomY + 0.013, bottomZ * s, 0.23, 0.103, 0.142, 0x53626b, 6);
    }
    oval(-0.31, -0.42, 1.279 * s, 0.114, 0.137, 0.116, s === 1 ? 0x2dffb0 : 0xff301e, 2);
  }
  ball.dispose();
  boom.dispose();
  const rotor = new Batch();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    rotor.box(3.21 * Math.cos(a), 0, -3.21 * Math.sin(a), 6.47, 0.053, 0.263, 0x596670, 6, [
      0,
      a,
      0,
    ]);
    rotor.box(6.32 * Math.cos(a), 0, -6.32 * Math.sin(a), 0.35, 0.061, 0.267, brass, 6, [0, a, 0]);
  }
  const tail = new Batch();
  tail.box(0, 0, 0, 12.42, 0.09, 0.43, dark, 6, [0, 0.21, 0]);
  for (const sign of [-1, 1]) {
    tail.box(sign * 6.08, 0, -sign * 1.29, 0.34, 0.11, 0.44, 0xd95634, 0, [0, 0.21, 0]);
  }
  return [b.geometry(), rotor.geometry(), tail.geometry()];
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
    uniforms: { ...light, exposure: { value: 0.62 } },
  });
  blades.transparent = true;
  blades.depthWrite = false;
  const [airframe, rotor, tailRotor] = helicopter();
  const aircraft = new T.Mesh(airframe, solid);
  aircraft.name = 'River helicopter';
  const main = new T.Mesh(rotor, blades),
    tail = new T.Mesh(tailRotor, blades);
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
  let flybyX = 0,
    take = -1,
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
        s.age >= s.flyby - 8 &&
        s.age < s.flyby + 6.4
      ) {
        take = s.number;
        flybyX = s.trainX + s.speed * (s.flyby - s.age) - 70.875;
        crossing = t + (s.flyby - s.age);
      }
      const dt = t - crossing;
      aircraft.visible = take >= 0 && Math.abs(dt) < 6.4;
      if (!aircraft.visible) return;
      const direction = take % 4 === 0 ? -1 : 1;
      const dx = -11,
        dz = direction * 31;
      const x = flybyX + dx * dt;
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
      for (const mesh of [aircraft, main, tail, ...ships]) mesh.geometry.dispose();
      solid.dispose();
      blades.dispose();
    },
  };
}
