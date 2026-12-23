import * as T from 'three';
import { dressGuest } from './nightCast.js';
import { createDanceScore } from '../utils/danceScore.ts';
import { armFrames } from './danceRig.js';
import { createFloorScore } from './partyMotion.js';
import { roofDance } from './roofDance.js';

// All measurements in metres. Hip, chest, head and hair are followed by
// two chains of upper arm, forearm, hand, thigh, shin and trainer.
const V = T.Vector3,
  M = T.Matrix4;
const sin = Math.sin,
  cos = Math.cos,
  pi = Math.PI;
const ease = (t) => {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
};
const styles = [
  // skin, shirt, trousers, jewellery, hair, cut
  [0xb57451, 0xefdfbe, 0x293342, 0xffbd5b, 0x251513, 0],
  [0xd99572, 0x933027, 0xeccba1, 0xffcf76, 0x281620, 1],
  [0x794331, 0xc6732c, 0x343032, 0xf5c17a, 0x231a20, 2],
  [0xce8667, 0x2d3449, 0x839da8, 0x98eeec, 0x281922, 3],
  [0xaa6447, 0xead8b2, 0x632f30, 0xffbb60, 0x1e1720, 3],
  [0xc99572, 0x49636d, 0xc9a16d, 0xe8a952, 0x38211c, 0],
  [0x74412f, 0xeaab68, 0x2a3339, 0x88dcd4, 0x1b1110, 1],
];
const kit = (i) => styles[i % styles.length];
const black = 0x181821,
  white = 0xf4eee2;
const elbowY = -0.32;
const forearmLength = 0.264;
const wristY = elbowY - forearmLength;
const knuckleY = -0.089;
const palmWidth = 0.041;
const digits = [-1, 1].map((side) =>
  [0.046, 0.059, 0.065, 0.057, 0.048].map((length, i) => {
    const thumb = i === 4;
    const root = new V(0, thumb ? -0.054 : knuckleY, thumb ? 0.034 : (i - 1.5) * palmWidth / 2);
    const direction = new V(0, -1, thumb ? 0.88 : (i - 1.5) * 0.09).normalize();
    const middle = root.clone().addScaledVector(direction, 0.52 * length);
    const axis = new V().crossVectors(direction, new V(-side, 0, thumb ? -0.77 : 0)).normalize();
    return { root, direction, middle, axis, length };
  })
);
const vertex = `
  attribute vec3 pigment;
  attribute float joint, finish, armSurface;
  uniform mat4 rig[16];
  #ifdef DECK_HANDS
    attribute vec3 digitSkin;
    uniform mat4 digitRig[20];
  #endif
  varying vec3 vN, vP, color, body;
  varying float gloss;
  // Carry each cloth ring along the limb without flattening its cross
  // section as the two bones rotate away from one another.
  vec4 sleeve(mat4 upper,mat4 lower,float lengthToJoint,float bend){
    vec3 centre=vec3(0.,position.y,0.);
    vec3 radial=position-centre;
    vec3 turned=mix(mat3(upper)*radial,mat3(lower)*radial,bend);
    vec4 p=mix(upper*vec4(centre,1.),lower*vec4(centre+vec3(0.,lengthToJoint,0.),1.),bend);
    p.xyz+=turned*(length(radial)/max(.00001,length(turned)));
    return p;
  }
  void main(){
    mat4 bone=rig[int(joint)];
    if(joint>0. && joint<1.) bone=rig[0]*(1.-joint)+rig[1]*joint;
    vec4 p=bone*vec4(position,1.);
    vec3 n=mat3(bone)*normal;
    if(armSurface>.5){
      int shoulder=int(joint);
      mat4 elbow=rig[shoulder+1], wrist=rig[shoulder+2];
      float bend=1.-smoothstep(-.390,-.247,position.y);
      float flex=1.-smoothstep(-.629,-.541,position.y);
      p=sleeve(bone,elbow,.32,bend);
      p=mix(p,wrist*vec4(position+vec3(0.,.584,0.),1.),flex);
      n=mix(n,mat3(elbow)*normal,bend);
      n=mix(n,mat3(wrist)*normal,flex);
    }else if((joint==7.||joint==13.)&&position.y<-.34){
      mat4 shin=rig[int(joint)+1];
      float bend=1.-smoothstep(-.556,-.34,position.y);
      p=sleeve(bone,shin,.448,bend);
      n=mix(n,mat3(shin)*normal,bend);
    }
    #ifdef DECK_HANDS
    if(digitSkin.x>.5){
      int digit=2*(int(digitSkin.x)-1);
      mat4 first=digitRig[digit], second=digitRig[digit+1];
      vec4 hand=vec4(position+vec3(0.,.584,0.),1.);
      p=mix(bone*hand,first*hand,digitSkin.y);
      p=mix(p,second*hand,digitSkin.z);
      n=mix(n,mat3(first)*normal,digitSkin.y);
      n=mix(n,mat3(second)*normal,digitSkin.z);
    }
    #endif
    vec4 world=modelMatrix*p;
    vP=world.xyz; body=p.xyz;
    vN=mat3(modelMatrix)*n;
    color=pigment; gloss=finish;
    gl_Position=projectionMatrix*viewMatrix*world;
  }`;
const fragment = `
  varying vec3 vN,vP,color,body;
  varying float gloss;
  uniform vec3 sun,warm,haze;
  uniform float night,arrival,energy;
  void main(){
    vec3 n=normalize(vN),v=normalize(cameraPosition-vP);
    float facing=abs(dot(n,v)),f=pow(1.-facing,3.);
    vec3 l=normalize(vec3(-.44,.82,.39*sign(v.z)));
    vec3 rim=normalize(vec3(.82,.59,-.57*sign(v.z)));
    float k=max(0.,dot(n,l));
    float bounce=.5+.5*n.y;
    float metal=step(1.5,gloss);
    float skin=smoothstep(.35,.8,gloss)*(1.-metal);
    float ambient=.63+.37*smoothstep(.01,.36,body.y);
    float cloth=1.-skin-metal;
    vec3 tungsten=vec3(1.,.72,.44);
    vec3 blue=vec3(.39,.63,1.);
    float direct=max(0.,dot(n,sun));
    vec3 diffuse=vec3(.32,.33,.41)+bounce*vec3(.23,.2,.17)
      +tungsten*(.29+energy*.14)*k+warm*direct*(.46-.31*night)
      +blue*max(0.,dot(n,rim))*.37;
    float weave=sin(682.*body.y+19.*body.z)*sin(544.*body.x);
    vec3 c=color*diffuse*ambient*(1.+.045*weave*cloth);
    c+=skin*vec3(.12,.043,.018)*(.28+max(0.,dot(-n,l)));
    c+=f*(blue*.2+tungsten*(.23+.36*max(0.,dot(n,rim))))*(1.+.42*night);
    c+=tungsten*pow(max(0.,dot(n,normalize(l+v))),mix(19.,61.,metal))*(.045+.08*skin+.75*metal);
    if(metal>.5){
      vec3 r=reflect(-v,n);
      c+=color*pow(.5+.5*sin(r.x*17.+r.y*8.),7.)*.6+vec3(.06,.14,.23)*smoothstep(-.05,.05,r.y);
    }
    c=mix(c,haze,1.-exp(-.0038*max(0.,length(vP-cameraPosition)-29.)));
    gl_FragColor=vec4(c,arrival);
  }`;

// Lathe asymmetric sections around each bone. Uneven hems, fabric folds,
// pockets and footwear share a single indexed draw per performer.
function wardrobe(id, roof) {
  const [skin, shirt, pants, gold, hair, cut] = kit(id);
  const femme = roof || cut === 1 || cut === 3;
  const positions = [],
    indices = [],
    colors = [],
    joints = [],
    finishes = [],
    arms = [],
    digitSkin = [];
  function loft(j, c, rows, gloss = 0, n = 14, wrinkle = 0, arm = false) {
    const start = joints.length;
    for (let l = 0; l < rows.length; l++) {
      const [y, rx, rz = rx, x = 0, z = 0] = rows[l];
      const pigment = typeof c === 'function' ? c(y) : c;
      for (let k = 0; k < n; k++) {
        const t = (2 * pi * k) / n;
        const crease = wrinkle * (0.049 * sin(t * 5 + l * 0.68) + 0.026 * sin(9 * t - 1.6 * l));
        const light = 1 + crease * 0.65;
        const palm = arm && !roof && l < 4;
        const across = palm ? 2 * Math.asin(sin(t)) / pi : sin(t);
        const depth = palm ? Math.sign(cos(t)) * Math.sqrt(1 - across ** 4) : cos(t);
        positions.push(x + rx * depth * (1 + crease), y + crease * 0.094, z + rz * across * (1 + crease));
        colors.push(
          ((pigment >> 16) / 255) * light,
          (((pigment >> 8) & 255) / 255) * light,
          ((pigment & 255) / 255) * light
        );
        joints.push(typeof j === 'function' ? j(y) : j);
        finishes.push(typeof gloss === 'function' ? gloss(y) : gloss);
        arms.push(Number(arm));
        if (!roof) digitSkin.push(0, 0, 0);
        const a = start + l * n + k,
          b = start + l * n + ((k + 1) % n);
        // The thumb branches from the side of the palm at this opening.
        if (l && !(palm && l === 2 && k >= 2 && k < 6)) indices.push(a - n, a, b, b, b - n, a - n);
      }
    }
  }
  function ball(j, c, x, y, z, w, h, d, m = 0, n = 9) {
    const rows = [];
    for (let a = -3; a <= 3; a++) {
      const f = (a * pi) / 6;
      rows.push([y + h * sin(f), w * cos(f), d * cos(f), x, z]);
    }
    loft(j, c, rows, m, n);
  }
  function hand(j, side, start) {
    const sideIndex = side === 1 ? 1 : 0;
    const ring = Array.from({ length: 16 }, (_, k) => start + k);
    const across = new V(), point = new V();
    for (const [i, digit] of digits[sideIndex].entries()) {
      const { root, direction, length } = digit;
      const thumb = i === 4;
      const base = [];
      if (thumb) {
        for (let k = 2; k <= 6; k++) base.push(start + 32 + k);
        for (let k = 6; k >= 2; k--) base.push(start + 16 + k);
      } else {
        for (let k = 0; k <= 2; k++) base.push(ring[(12 + 2 * i + k) % 16]);
        for (let k = 0; k <= 2; k++) {
          const index = ring[10 - 2 * i + k];
          if (index !== base.at(-1) && index !== base[0]) base.push(index);
        }
      }

      // The first loop reuses palm vertices, including the edges shared by
      // adjacent digits. Subsequent rings put the joints inside the surface.
      const widthAxis = across.set(0, -direction.z, direction.y);
      const contour = base.map((index) => {
        point.fromArray(positions, 3 * index).sub(root);
        point.y -= wristY;
        const angle = Math.atan2(point.dot(widthAxis), point.x * 0.9);
        return [cos(angle), sin(angle)];
      });
      function addVertex(point, progress) {
        const index = joints.length;
        positions.push(point.x, point.y + wristY, point.z);
        colors.push((skin >> 16) / 255, ((skin >> 8) & 255) / 255, (skin & 255) / 255);
        joints.push(j + 2);
        finishes.push(1);
        arms.push(0);
        digitSkin.push(1 + 5 * sideIndex + i,
          ease(progress / 0.25), ease((progress - 0.40) / 0.24));
        return index;
      }
      const widths = thumb ? [0.0105, 0.010] : [0.0084, 0.0088 - 0.0007 * Math.abs(1.7 - i)];
      let outer = base;
      for (const [progress, radius] of [
        [0.09, 1], [0.23, 0.99], [0.41, 0.91], [0.53, 0.91],
        [0.65, 0.85], [0.82, 0.76], [0.94, 0.67], [0.99, 0.39],
      ]) {
        const inner = contour.map(([x, y]) => addVertex(point.copy(root)
          .addScaledVector(direction, progress * length)
          .addScaledVector(widthAxis, y * widths[1] * radius)
          .setX(x * widths[0] * radius), progress));
        for (let k = 0; k < inner.length; k++) {
          const next = (k + 1) % inner.length;
          indices.push(outer[k], outer[next], inner[k], outer[next], inner[next], inner[k]);
        }
        outer = inner;
      }
      const tip = addVertex(point.copy(root).addScaledVector(direction, length), 1);
      for (let k = 0; k < outer.length; k++) indices.push(outer[k], outer[(k + 1) % outer.length], tip);
    }
  }
  function band(j, c, y, w, d, h, z = 0, m = 0, x = 0) {
    loft(
      j,
      c,
      [
        [y - h / 2, 0, 0, x, z],
        [y - h / 2, w, d, x, z],
        [y + h / 2, w, d, x, z],
        [y + h / 2, 0, 0, x, z],
      ],
      m
    );
  }
  const spine = (y) => ease((y - 0.02) / 0.36);
  const waist = femme ? 0.147 : 0.189,
    chest = femme ? 0.177 : 0.212;
  const shirtSections = [
    [0.029, waist, 0.138],
    [0.029, waist + 0.033, 0.155],
    [0.043, waist + 0.037, 0.16],
    [0.056, waist + 0.028, 0.147],
    [0.077, waist + 0.035, 0.151],
    [0.11, waist + 0.02, 0.143],
    [0.13, waist + 0.03, 0.128],
    [0.17, waist + 0.01, 0.12],
    [0.222, waist, 0.114],
    [0.29, waist + 0.01, 0.12],
    [0.353, chest, 0.132, 0, 0.009],
    [0.402, chest, 0.137, 0, 0.008],
    [0.47, chest + 0.012, 0.112],
    [0.5, chest + 0.023, 0.103],
    [0.523, 0.161, 0.093],
    [0.55, 0.09, 0.079],
    [0.552, 0.062, 0.054],
  ];
  loft(spine, shirt, femme ? shirtSections.slice(7) : shirtSections, 0, 24, 0.82);
  loft(
    0,
    pants,
    [
      [-0.105, 0.075, 0.09],
      [-0.07, 0.162, 0.13],
      [0.016, 0.197, 0.132],
      [0.092, waist + 0.011, 0.115],
      [0.106, waist, 0.112],
    ],
    0,
    16,
    0.5
  );
  if (femme) {
    loft(
      spine,
      pants,
      [
        [-0.038, 0.232, 0.153],
        [0.018, 0.209, 0.148],
        [0.14, 0.176, 0.133],
        [0.195, 0.172, 0.134],
      ],
      0,
      24,
      1.3
    );
    band(spine, black, 0.17, 0.184, 0.146, 0.039);
    ball(spine, gold, 0, 0.17, 0.145, 0.031, 0.018, 0.006, 2);
  } else {
    const scarf = cut === 2 ? gold : black;
    // Narrow woven stripes and a stitched hem.
    band(1, scarf, 0.393, 0.032, 0.006, 0.007, 0.145, 0, -0.094);
    for (const side of [-1, 1])
      ball(1, scarf, side * 0.116, 0.523, 0.056, 0.076, 0.004, 0.013, 0, 9);
    for (let i = 0; i < 11; i++)
      ball(1, scarf, 0, 0.454 - 0.004 * i, 0.131 + 0.005 * sin(i), 0.004, 0.003, 0.004, 1.8, 5);
    band(1, scarf, 0.536, 0.111, 0.093, 0.017);
  }
  // Neck, tapered jaw, ears and nose.
  loft(
    1,
    skin,
    [
      [0.5, 0.085, 0.076],
      [0.567, 0.062, 0.061],
      [0.634, 0.065, 0.067, 0, 0.012],
    ],
    1
  );
  loft(
    2,
    skin,
    [
      [-0.114, 0.018, 0.03, 0, 0.049],
      [-0.107, 0.046, 0.048, 0, 0.042],
      [-0.083, 0.076, 0.073, 0, 0.026],
      [-0.035, 0.088, 0.096, 0, 0.008],
      [0.002, 0.096, 0.102, 0, 0.006],
      [0.07, 0.093, 0.102, 0, -0.004],
      [0.112, 0.069, 0.081, 0, -0.012],
      [0.13, 0, 0],
    ],
    1,
    18
  );
  ball(2, skin, 0, -0.032, 0.105, 0.017, 0.029, 0.019, 1);
  ball(2, femme ? 0x8e4844 : 0x643a32, 0, -0.067, 0.101, 0.027, 0.005, 0.006);
  for (const side of [-1, 1]) {
    ball(2, skin, side * 0.091, -0.019, 0, 0.015, 0.029, 0.019, 1);
    if (roof) {
      ball(2, 0xcda791, side * 0.034, 0.007, 0.094, 0.018, 0.007, 0.006);
      ball(2, 0x33262b, side * 0.033, 0.008, 0.1, 0.006, 0.007, 0.002);
      ball(2, hair, side * 0.036, 0.024, 0.092, 0.023, 0.004, 0.004);
    } else {
      ball(2, black, side * 0.046, 0.002, 0.097, 0.052, 0.03, 0.021, 2, 12);
      ball(2, gold, side * 0.09, 0.009, 0.057, 0.006, 0.007, 0.051, 2, 6);
    }
    ball(2, gold, side * 0.101, -0.053, 0.009, 0.006, femme ? 0.021 : 0.008, 0.007, 2, 6);
  }
  if (!roof) band(2, gold, 0.009, 0.022, 0.005, 0.007, 0.116, 2);
  // Give the seven studio dancers distinct hair silhouettes.
  ball(2, hair, 0, 0.068, -0.01, 0.108, 0.085, 0.12);
  if (femme) {
    ball(2, hair, 0, 0.009, -0.071, 0.103, 0.119, 0.068);
    if (roof && (id === 2 || id === 4)) {
      for (let i = 0; i < 19; i++) {
        const angle = i * 2.4, rise = i / 19;
        const radius = 0.104 * Math.sqrt(1 - rise * rise);
        ball(2, hair, radius * cos(angle), -0.018 + 0.151 * rise, radius * sin(angle) - 0.029,
          0.037, 0.047, 0.042, 0, 7);
      }
    } else if (cut === 3)
      for (const side of [-1, 1]) {
        ball(2, hair, side * 0.088, 0.127, -0.044, 0.061, 0.061, 0.059, 0, 12);
        ball(2, gold, side * 0.088, 0.1, -0.078, 0.038, 0.009, 0.035, 2);
      }
    else {
      ball(2, gold, 0, 0.087, -0.123, 0.042, 0.044, 0.035, 2);
      loft(
        3,
        hair,
        [
          [-(roof && id === 1 ? 0.24 : 0.391), 0.012, 0.013, 0, -0.039],
          [-(roof && id === 1 ? 0.205 : 0.312), 0.041, 0.045, 0, -0.055],
          [-0.19, 0.06, 0.054, 0, -0.065],
          [-0.074, 0.066, 0.059, 0, -0.053],
          [0.012, 0.041, 0.049],
          [0.037, 0.005, 0.01],
        ],
        0,
        14,
        1.25
      );
    }
  } else if (cut === 2) {
    for (let a = 0; a < 27; a++) {
      const t = a * 2.4,
        h = a / 27,
        r = 0.119 * Math.sqrt(1 - h * h);
      ball(2, hair, r * cos(t), 0.039 + 0.137 * h, r * sin(t) - 0.014, 0.06, 0.064, 0.061, 0, 7);
    }
  } else {
    loft(
      2,
      hair,
      [
        [-0.119, 0.023, 0.038, 0, 0.048],
        [-0.103, 0.061, 0.071, 0, 0.023],
        [-0.069, 0.082, 0.08, 0, 0.013],
        [-0.053, 0.086, 0.074, 0, 0.009],
      ],
      0,
      18
    );
    ball(2, black, 0, 0.081, 0.001, 0.114, 0.081, 0.12);
    ball(2, black, 0, 0.043, 0.084, 0.122, 0.009, 0.114);
    band(2, gold, 0.09, 0.026, 0.008, 0.023, 0.118, 2);
  }
  for (let a = -7; a <= 7; a++) {
    const t = a / 7;
    ball(1, gold, 0.1 * t, 0.423 + 0.105 * t * t, 0.157 - 0.079 * t * t, 0.008, 0.01, 0.009, 2, 5);
  }
  ball(1, gold, 0, 0.402, 0.156, 0.014, 0.021, 0.005, 2);
  for (let i = 0; i < 2; i++) {
    const j = 4 + i * 6,
      s = i ? 1 : -1;
    const w = femme ? 0.88 : 1;
    // A single piece of cloth runs from cuff to waist, through the knee.
    loft(
      j + 3,
      pants,
      [
        [-0.86, 0.069, 0.071],
        [-0.839, 0.085, 0.087],
        [-0.818, 0.097, 0.091],
        [-0.809, 0.078, 0.073],
        [-0.761, 0.094, 0.1],
        [-0.669, 0.082, 0.09],
        [-0.56, 0.097, 0.103],
        [-0.511, 0.093, 0.095],
        [-0.485, 0.087, 0.1],
        [-0.465, 0.086, 0.09, 0, 0.006],
        [-0.448, 0.086, 0.094, 0, 0.009],
        [-0.431, 0.092, 0.097, 0, 0.005],
        [-0.409, 0.088, 0.092],
        [-0.38, 0.096, 0.109],
        [-0.35, 0.089, 0.092],
        [-0.27, 0.101, 0.109],
        [-0.174, 0.116, 0.122],
        [-0.081, 0.11, 0.128],
        [0.013, 0.105, 0.115],
        [0.061, 0.079, 0.079],
        [0.084, 0, 0],
      ],
      0,
      15,
      1.05
    );
    ball(j + 3, pants, s * 0.095, -0.224, 0.004, 0.031, 0.088, 0.081, 0);
    band(j + 3, black, -0.167, 0.036, 0.083, 0.012, 0, 0, s * 0.094);
    band(j + 4, cut === 3 ? gold : black, -0.369, 0.091, 0.086, 0.016);
    loft(
      j + 5,
      white,
      [
        [-0.084, 0, 0, 0, 0.053],
        [-0.084, 0.073, 0.154, 0, 0.055],
        [-0.071, 0.074, 0.159, 0, 0.055],
        [-0.052, 0.074, 0.153, 0, 0.056],
        [-0.05, 0.06, 0.146, 0, 0.052],
      ],
      0,
      18
    );
    loft(
      j + 5,
      cut === 2 ? shirt : black,
      [
        [-0.054, 0.073, 0.152, 0, 0.058],
        [-0.036, 0.072, 0.149, 0, 0.055],
        [-0.01, 0.072, 0.132, 0, 0.041],
        [0.023, 0.071, 0.103, 0, 0.022],
        [0.067, 0.065, 0.065, 0, -0.008],
        [0.092, 0.058, 0.063, 0, -0.008],
      ],
      0,
      16
    );
    ball(j + 5, gold, s * 0.067, -0.022, 0.052, 0.007, 0.009, 0.063, 1.8);
    for (let l = 0; l < 3; l++)
      ball(j + 5, white, 0, 0.028 - l * 0.013, 0.088 + l * 0.021, 0.041, 0.004, 0.007, 0, 7);
    const cuff = femme ? -0.099 : -0.206;
    // The sleeve, elbow, wrist and palm share one loft in shoulder space.
    // Extra rings on either side of the hinges carry the skinning weights.
    const armStart = joints.length;
    loft(
      j,
      (y) => y < cuff ? skin : shirt,
      [
        ...(roof ? [
          [-0.675, 0.005, 0.023, -s * 0.009, 0.007],
          [-0.667, 0.015, 0.033, -s * 0.007, 0.006],
          [-0.638, 0.019, 0.037, -s * 0.003, 0.005],
          [-0.609, 0.020, 0.032, 0, 0.003],
        ] : [
          [wristY + knuckleY, 0.012, palmWidth],
          [-0.649, 0.017, 0.040, -s * 0.002],
          [-0.625, 0.019, 0.036, -s * 0.002],
          [-0.604, 0.019, 0.029],
        ]),
        [-0.584, 0.022, 0.027],
        [-0.555, 0.025, 0.029],
        [-0.506, 0.032 * w, 0.036 * w],
        [-0.443, 0.041 * w, 0.046 * w],
        [-0.391, 0.047 * w, 0.049 * w],
        [-0.355, 0.046 * w, 0.045 * w, -s * 0.003],
        [-0.32, 0.042 * w, 0.044 * w, -s * 0.006],
        [-0.282, 0.046 * w, 0.047 * w],
        [-0.237, 0.053 * w, 0.051 * w],
        ...(femme ? [[-0.179, 0.061 * w, 0.059 * w]] : []),
        [cuff - 0.003, (femme ? 0.068 : 0.057) * w, (femme ? 0.064 : 0.057) * w],
        [cuff, (femme ? 0.078 : 0.069) * w, (femme ? 0.074 : 0.066) * w],
        [cuff + 0.026, (femme ? 0.077 : 0.074) * w, (femme ? 0.074 : 0.072) * w],
        [-0.037, 0.079 * w, 0.076 * w],
        [0.012, 0.073 * w, 0.069 * w],
        [0.052, 0.046 * w, 0.051 * w],
        [0.074, 0, 0, -s * 0.012],
      ],
      (y) => y < cuff ? 1 : 0,
      16,
      0,
      true
    );
    if (!roof) {
      hand(j, s, armStart);
      continue;
    }
    for (let k = 0; k < 4; k++) {
      const z = -0.02 + 0.018 * k;
      const length = [0.043, 0.059, 0.065, 0.057][k];
      loft(j + 2, skin, [
        [-0.077 - length, 0.002, 0.003, -s * 0.023, z * 1.16],
        [-0.072 - length, 0.007, 0.0065, -s * 0.021, z * 1.14],
        [-0.079 - length * 0.56, 0.008, 0.007, -s * 0.016, z * 1.06],
        [-0.071, 0.009, 0.0085, -s * 0.008, z],
      ], 1, 9);
    }
    loft(j + 2, skin, [
      [-0.081, 0.002, 0.003, -s * 0.026, 0.045],
      [-0.073, 0.008, 0.008, -s * 0.022, 0.045],
      [-0.051, 0.01, 0.011, -s * 0.013, 0.034],
      [-0.027, 0.011, 0.011, -s * 0.006, 0.018],
    ], 1, 10);
  }
  const g = new T.BufferGeometry();
  for (const [name, array, size] of [
    ['position', positions, 3],
    ['pigment', colors, 3],
    ['joint', joints, 1],
    ['finish', finishes, 1],
    ['armSurface', arms, 1],
  ])
    g.setAttribute(name, new T.Float32BufferAttribute(array, size));
  if (!roof) g.setAttribute('digitSkin', new T.Float32BufferAttribute(digitSkin, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.boundingSphere = new T.Sphere(new V(0, 1.12, 0), 1.69);
  return g;
}

const score = createDanceScore();
const floorScore = createFloorScore();
const frames = armFrames();
const a = new V(),
  b = new V(),
  knee = new V(),
  axis = new V(),
  pole = new V(),
  axisY = new V(0, -1, 0);
const spin = new T.Quaternion(),
  euler = new T.Euler();
function local(matrix, base, x, y, z, yaw, pitch, roll) {
  matrix.makeRotationFromEuler(euler.set(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z);
  if (base) matrix.premultiply(base);
}
function ankleHeight(foot) {
  if (!foot) return 0.084;
  const toe = sin(foot.pitch);
  return 0.084 + foot.y + Math.max(0.211 * toe, -0.101 * toe);
}
// Solve a planted ankle and a pole-directed knee, never stretch the shin.
function solveLeg(thigh, shin, side, yaw) {
  axis.subVectors(b, a);
  const distance = axis.length();
  const length = Math.min(distance, 0.879);
  axis.multiplyScalar(1 / distance);
  b.copy(a).addScaledVector(axis, length);
  const along = (length * length + 0.448 ** 2 - 0.434 ** 2) / (2 * length);
  pole.set(side * 0.28, 0, 1).applyAxisAngle(axisY, -yaw);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  knee
    .copy(a)
    .addScaledVector(axis, along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, 0.448 ** 2 - along ** 2)));
  spin.setFromUnitVectors(axisY, pole.subVectors(knee, a).normalize());
  thigh.makeRotationFromQuaternion(spin).setPosition(a);
  spin.setFromUnitVectors(axisY, pole.subVectors(b, knee).normalize());
  shin.makeRotationFromQuaternion(spin).setPosition(knee);
}
function poseDigits(matrices, side, palm, relaxed, gather) {
  const set = digits[side];
  for (let i = 0; i < set.length; i++) {
    const { root, middle, axis } = set[i];
    const base = matrices[10 * side + 2 * i];
    const tip = matrices[10 * side + 2 * i + 1];
    const thumb = i === 4;
    base.makeRotationAxis(axis, relaxed * (thumb ? 0.30 : 0.11 + 0.045 * (3 - i)) + gather * 0.18);
    base.setPosition(pole.copy(root).sub(knee.copy(root).applyMatrix4(base))).premultiply(palm);
    tip.makeRotationAxis(axis, relaxed * (thumb ? 0.20 : 0.28 + 0.075 * (3 - i)) + gather * 0.22);
    tip.setPosition(pole.copy(middle).sub(knee.copy(middle).applyMatrix4(tip))).premultiply(base);
  }
}
export function dancerPose(rig, id, beat, energy, accent = 0,
  { roof, role, seatHeight, digitRig, spot, hz, solo } = {}, mood = undefined) {
  const cut = kit(id)[5], femme = roof || cut === 1 || cut === 3;
  const phase = id * 2.39;
  const bar = pi * (beat + 0.065 * sin(phase) - 0.04);
  const pulse = 2 * bar, groove = sin(bar - 0.44);
  const quiet = role === 'lounge' || role === 'dj';
  const move = quiet ? null : solo ?? (spot && (role === 'dance' || role === 'balcony')
    ? (mood ? floorScore(beat, spot, energy, accent, hz, mood) : floorScore(beat, spot, energy, accent, hz))
    : score(beat, spot ?? { index: id, soloBars: roof ? 12 : 0 }, energy, accent, hz));
  const slide = move ? move.x : 0.022 * sin(0.5 * bar + phase) + 0.027 * groove;
  const z = move ? move.z : 0.031 * cos(bar + 0.4);
  const yaw = move ? move.yaw : 0.14 * sin(0.5 * bar - 0.55) + 0.12 * sin(0.25 * bar + phase);
  const dip = (cut === 0 ? 0.14 : 0.085) + (move ? move.pitch : 0.07 * cos(bar * 0.25));
  let h = seatHeight ?? (move ? 0.949 - move.sink : 0.89 - 0.013 * cos(pulse));
  local(rig[0], null, slide, h, z, yaw, 0.018, move?.tilt ?? 0);
  // Fit the loaded hip to both trainer contacts before solving either leg.
  for (let i = 0; move && i < 2; i++) {
    const foot = move.feet[i];
    a.set(i ? -0.102 : 0.102, 0, 0).applyMatrix4(rig[0]);
    const reach = 0.879 ** 2 - (foot.x - a.x) ** 2 - (foot.z - a.z) ** 2;
    h = Math.min(h, ankleHeight(foot) + Math.sqrt(Math.max(0, reach)) - (a.y - rig[0].elements[13]));
  }
  rig[0].elements[13] = h;
  local(rig[1], null, slide, h, z, move?.turn ?? yaw - 0.1 * groove, dip,
    move?.lean ?? 0.04 * sin(bar - 0.78));
  local(rig[2], rig[1], 0, 0.679, 0.02, (move?.glance ?? 0) + 0.29 * sin(0.56 * bar + phase) - 0.25 * yaw,
    (move?.nod ?? 0.127 * cos(pulse - 0.74)) - 0.52 * dip, 0.106 * sin(0.5 * bar - 0.84));
  local(rig[3], rig[2], 0, 0.085, -0.132, 0.14 * cos(bar),
    0.39 + 0.19 * cos(pulse - 1.6), 0.33 * sin(bar - 1.03));
  for (let i = 0; i < 2; i++) {
    const j = 4 + i * 6, s = i ? 1 : -1;
    const foot = move?.feet[1 - i];
    b.set(foot?.x ?? s * (0.19 + 0.051 * sin(phase)), ankleHeight(foot),
      foot?.z ?? (seatHeight ? 0.413 + 0.04 * s : 0.055 * s));
    a.set(s * 0.102, 0, 0).applyMatrix4(rig[0]);
    solveLeg(rig[j + 3], rig[j + 4], s, 0.5 * (yaw + (foot?.yaw ?? 0)));
    local(rig[j + 5], null, b.x, b.y, b.z, s * 0.144 + (foot?.yaw ?? 0), foot?.pitch ?? 0, 0);

    const width = s * (femme ? 0.178 : 0.212);
    if (!move) {
      const reach = (role === 'dj' ? 0.48 : 0.24) + 0.073 * groove * s;
      const bend = 0.92 + 0.16 * sin(bar * 0.49 + s);
      local(rig[j], rig[1], width, 0.467 + s * 0.029 * cos(bar - 0.39), 0.006,
        -s * (0.22 + 0.24 * cos(0.5 * bar + s)), -reach, s * (0.18 + 0.09 * groove));
      local(rig[j + 1], rig[j], 0, elbowY, 0, -s * 0.26,
        -(0.18 + 1.45 * Math.tanh(bend / 1.45)), -s * 0.075);
      local(rig[j + 2], rig[j + 1], 0, -forearmLength, 0,
        0.14 * sin(bar + s - 0.37), -0.10 + 0.14 * cos(pulse - 1.85), s * 0.12 * sin(bar - 1.08));
      if (digitRig) poseDigits(digitRig, i, rig[j + 2], 0.90, 0.31 + 0.14 * groove);
      continue;
    }
    const hand = move.arms[1 - i];
    const { upper, lower } = frames(hand, s);
    rig[j].makeRotationFromQuaternion(upper)
      .setPosition(width, 0.467 + s * 0.32 * move.shrug, 0.006).premultiply(rig[1]);
    a.set(0, elbowY, 0).applyMatrix4(rig[j]);
    rig[j + 1].makeRotationFromQuaternion(lower).premultiply(rig[1]).setPosition(a);
    local(rig[j + 2], rig[j + 1], 0, -forearmLength, 0, 0.17 * sin(bar + s),
      -0.13 - 0.19 * (hand.wrist ?? move.wrist), s * (0.10 + 0.12 * sin(bar - 1.08)));
    if (digitRig) poseDigits(digitRig, i, rig[j + 2], 1.03 - 0.18 * hand.lift,
      0.38 + 0.23 * sin(pulse - 2.8 + s * 0.4) + 0.11 * groove);
  }
  return move?.jump ?? 0;
}
export function performer(id, uniforms, { sharedGeometry, roof, role, seat, spot, look, activity } = {}) {
  const rig = Array.from({ length: 16 }, () => new M());
  const digitRig = roof ? undefined : Array.from({ length: 20 }, () => new M());
  const material = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    defines: digitRig ? { DECK_HANDS: 1 } : {},
    uniforms: {
      ...uniforms,
      rig: { value: rig },
      ...(digitRig && { digitRig: { value: digitRig } }),
    },
  });
  const mesh = new T.Mesh(sharedGeometry || wardrobe(id, roof), material);
  if (look !== undefined) dressGuest(mesh, rig, look, activity, null, (id * 3) % 4);
  const feet = [new V(), new V()];
  const centre = new V();
  const part = spot ?? { index: id, role, soloBars: roof ? 12 : 0 };
  const solo = roof ? roofDance(id) : null;
  const pose = { roof, role, seatHeight: undefined, digitRig, spot: part, hz: 2 };
  if (roof) mesh.name = 'Roof dancer ' + (id + 1);
  return {
    mesh,
    rig,
    feet,
    centre,
    update(beat, energy, accent, look, masterBeat, _distance, hz, mood, roofMood) {
      const activeMood = roof
        ? (typeof roofMood === 'object' ? roofMood : typeof mood === 'object' ? mood : undefined)
        : mood;
      if (seat) pose.seatHeight = 0.724 / mesh.scale.y;
      pose.hz = hz;
      if (solo) pose.solo = activeMood ? solo(beat, energy, activeMood) : solo(beat, energy);
      const jump = dancerPose(rig, id, spot ? masterBeat ?? beat : beat, energy, accent, pose, activeMood);
      if (spot) mesh.position.y = spot.y + 0.008 + jump;
      const turn = role === 'dj' || role === 'lounge' ? 0.25 : 0;
      mesh.rotation.y = look + (pose.solo?.heading ?? 0)
        + turn * (0.22 * sin(beat * 0.41 + id * 0.78) + 0.11 * sin(beat * 0.24 + id));
      centre.set(0, 0.23, 0).applyMatrix4(rig[1]).applyQuaternion(mesh.quaternion);
      for (let i = 0; i < feet.length; i++) {
        feet[i].set(0, -0.084, 0.06).applyMatrix4(rig[9 + 6 * i]).applyQuaternion(mesh.quaternion);
      }
    },
    dispose() {
      if (!sharedGeometry) mesh.geometry.dispose();
      material.dispose();
    },
  };
}
