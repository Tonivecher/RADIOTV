import * as T from 'three';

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
const vertex = `
  attribute vec3 pigment;
  attribute float joint, finish;
  uniform mat4 rig[16];
  varying vec3 vN, vP, color, body;
  varying float gloss;
  void main(){
    mat4 bone=rig[int(joint)];
    if(joint>0. && joint<1.) bone=rig[0]*(1.-joint)+rig[1]*joint;
    vec4 p=bone*vec4(position,1.);
    vec4 world=modelMatrix*p;
    vP=world.xyz; body=p.xyz;
    vN=mat3(modelMatrix)*mat3(bone)*normal;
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
function wardrobe(id) {
  const [skin, shirt, pants, gold, hair, cut] = kit(id);
  const femme = cut === 1 || cut === 3;
  const positions = [],
    indices = [],
    colors = [],
    joints = [],
    finishes = [];
  function loft(j, c, rows, gloss = 0, n = 14, wrinkle = 0) {
    const start = joints.length;
    for (let l = 0; l < rows.length; l++) {
      const [y, rx, rz = rx, x = 0, z = 0] = rows[l];
      for (let k = 0; k < n; k++) {
        const t = (2 * pi * k) / n;
        const crease = wrinkle * (0.049 * sin(t * 5 + l * 0.68) + 0.026 * sin(9 * t - 1.6 * l));
        const light = 1 + crease * 0.65;
        positions.push(
          x + rx * cos(t) * (1 + crease),
          y + crease * 0.094,
          z + rz * sin(t) * (1 + crease)
        );
        colors.push(
          ((c >> 16) / 255) * light,
          (((c >> 8) & 255) / 255) * light,
          ((c & 255) / 255) * light
        );
        joints.push(typeof j === 'function' ? j(y) : j);
        finishes.push(gloss);
        const a = start + l * n + k,
          b = start + l * n + ((k + 1) % n);
        if (l) indices.push(a - n, a, b, b, b - n, a - n);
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
  // Neck, tapered jaw, ears and a raised bridge under smoked lenses.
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
    ball(2, black, side * 0.046, 0.002, 0.097, 0.052, 0.03, 0.021, 2, 12);
    ball(2, gold, side * 0.09, 0.009, 0.057, 0.006, 0.007, 0.051, 2, 6);
    ball(2, gold, side * 0.101, -0.053, 0.009, 0.006, femme ? 0.021 : 0.008, 0.007, 2, 6);
  }
  band(2, gold, 0.009, 0.022, 0.005, 0.007, 0.116, 2);
  // Independent silhouettes match the four dancers in the studio.
  ball(2, hair, 0, 0.068, -0.01, 0.108, 0.085, 0.12);
  if (femme) {
    ball(2, hair, 0, 0.009, -0.071, 0.103, 0.119, 0.068);
    if (cut === 3)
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
          [-0.391, 0.012, 0.013, 0, -0.039],
          [-0.312, 0.041, 0.045, 0, -0.055],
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
    // Cloth bunches above the knees and at the cuff.
    loft(
      j + 3,
      pants,
      [
        [-0.502, 0.033, 0.049],
        [-0.46, 0.079, 0.086],
        [-0.435, 0.092, 0.103],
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
    loft(
      j + 4,
      pants,
      [
        [-0.412, 0.069, 0.071],
        [-0.391, 0.085, 0.087],
        [-0.37, 0.097, 0.091],
        [-0.361, 0.078, 0.073],
        [-0.313, 0.094, 0.1],
        [-0.221, 0.082, 0.09],
        [-0.112, 0.097, 0.103],
        [-0.063, 0.093, 0.095],
        [-0.037, 0.087, 0.1],
        [0.012, 0.09, 0.088],
        [0.061, 0.051, 0.056],
        [0.075, 0, 0],
      ],
      0,
      15,
      1.22
    );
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
    loft(
      j,
      skin,
      [
        [-0.363, 0.022, 0.022],
        [-0.332, 0.042, 0.04],
        [-0.304, 0.046, 0.046],
        [-0.246, 0.048 * w, 0.048 * w],
        [-0.164, 0.061 * w, 0.062 * w],
        [-0.094, 0.067 * w, 0.064 * w],
        [-0.035, 0.074 * w, 0.07 * w],
        [0.017, 0.067 * w, 0.065 * w],
        [0.051, 0.045, 0.045],
        [0.064, 0, 0],
      ],
      1
    );
    const reach = femme ? 0.097 : 0.244;
    loft(
      j,
      shirt,
      [
        [-reach, 0.083 * w, 0.084 * w],
        [-reach + 0.014, 0.087 * w, 0.09 * w],
        [-reach + 0.04, 0.079 * w, 0.082 * w],
        [-0.042, 0.085 * w, 0.088 * w],
        [0.012, 0.079 * w, 0.083 * w],
        [0.049, 0.056, 0.06],
        [0.065, 0, 0],
      ],
      0,
      14,
      0.68
    );
    band(j, femme ? gold : shirt, -reach + 0.01, 0.087 * w, 0.089 * w, 0.014);
    loft(
      j + 1,
      skin,
      [
        [-0.28, 0.027, 0.029],
        [-0.254, 0.03, 0.033],
        [-0.213, 0.033, 0.034],
        [-0.127, 0.041 * w, 0.046 * w],
        [-0.079, 0.049 * w, 0.051 * w],
        [-0.035, 0.049 * w, 0.048 * w],
        [0.01, 0.041, 0.04],
        [0.039, 0, 0],
      ],
      1
    );
    band(j + 1, black, -0.233, 0.035, 0.038, 0.029);
    band(j + 1, gold, -0.219, 0.036, 0.039, 0.011, 0, 2);
    ball(j + 2, skin, 0, -0.035, 0, 0.031, 0.058, 0.046, 1);
    ball(j + 2, skin, -s * 0.014, -0.047, 0.042, 0.017, 0.037, 0.018, 1);
    for (let k = 0; k < 4; k++)
      ball(
        j + 2,
        skin,
        -s * 0.011,
        -0.096 + 0.007 * Math.abs(k - 2),
        -0.031 + 0.021 * k,
        0.013,
        0.043 - 0.004 * Math.abs(k - 2),
        0.011,
        1,
        6
      );
  }
  const g = new T.BufferGeometry();
  for (const [name, array, size] of [
    ['position', positions, 3],
    ['pigment', colors, 3],
    ['joint', joints, 1],
    ['finish', finishes, 1],
  ])
    g.setAttribute(name, new T.Float32BufferAttribute(array, size));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.boundingSphere = new T.Sphere(new V(0, 1.12, 0), 1.69);
  return g;
}

// Hand level, elbow bend, reach, outward sweep. A held arm still responds
// to the shoulder. Each row is a phrase, not a single repeated pose.
const gestures = [
  [0.11, 0.72, 0.07, 0.07],
  [0.4, 1.51, 0.12, 0.19],
  [0.81, 0.84, 0.29, 0.12],
  [1.32, 1.39, 0.31, 0.34],
  [2.67, 0.42, 0.24, 0.14],
  [1.84, 0.94, 0.33, 0.33],
  [0.29, 0.25, 0.13, 0.06],
  [0.66, 1.19, 0.67, 0.26],
  [1.02, 0.57, 0.53, 0.27],
];
const phrases = [
  [1, 1, 3, 0, 4, 1, 2, 7, 1, 6, 0, 1, 4, 1, 5, 0],
  [0, 2, 3, 1, 4, 0, 4, 5, 2, 3, 6, 7, 8, 2, 0, 1],
  [7, 1, 3, 2, 8, 8, 2, 0, 1, 7, 3, 2, 1, 5, 1, 0],
  [6, 1, 7, 3, 1, 4, 2, 5, 5, 4, 4, 4, 3, 5, 1, 4],
];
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
// Solve a planted ankle and a pole-directed knee, never stretch the shin.
function solveLeg(thigh, shin, side) {
  axis.subVectors(b, a);
  const length = axis.length();
  axis.multiplyScalar(1 / length);
  const along = (length * length + 0.448 ** 2 - 0.434 ** 2) / (2 * length);
  pole.set(side * 0.28, 0, 1);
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
export function dancerPose(rig, id, beat, energy, accent = 0) {
  const cut = kit(id)[5],
    femme = cut === 1 || cut === 3;
  const phase = id * 2.39;
  const t = beat + 0.065 * sin(phase) - 0.04;
  const pulse = 2 * pi * t,
    bar = pi * t;
  const weight = sin(bar * 0.5 + phase * 0.06),
    groove = sin(bar - 0.44);
  const drive = 0.74 + 0.25 * energy + 0.09 * accent;
  const strike = (0.5 + 0.5 * cos(pulse - 0.15)) ** 1.5;
  const slide = (cut === 2 ? 0.18 : 0.127) * weight * drive + 0.027 * groove;
  const yaw =
    0.24 * sin(bar * 0.5 - 0.55) + 0.18 * sin(bar * 0.25 + phase) + 0.12 * sin(bar * 0.125);
  const h =
    0.913 - drive * (0.076 * strike + 0.032 * (1 + sin(0.5 * bar + phase)) + 0.013 * groove);
  const dip =
    (cut === 0 ? 0.19 : 0.1) + 0.07 * drive * sin(pulse - 0.95) + 0.092 * cos(bar * 0.25 + 0.1);
  local(rig[0], null, slide, h, 0.031 * cos(bar + 0.4), yaw * 0.62, 0.018, 0.102 * weight);
  local(
    rig[1],
    null,
    slide,
    h,
    0.031 * cos(bar + 0.4),
    yaw - 0.24 * groove * drive,
    dip,
    -0.137 * weight + 0.056 * sin(bar - 0.78)
  );
  local(
    rig[2],
    rig[1],
    0,
    0.679,
    0.02,
    0.37 * sin(0.56 * bar + phase) - 0.25 * yaw,
    0.127 * cos(pulse - 0.74) - 0.52 * dip,
    0.106 * sin(0.5 * bar - 0.84)
  );
  local(
    rig[3],
    rig[2],
    0,
    0.085,
    -0.132,
    0.14 * cos(bar),
    0.39 + 0.19 * cos(pulse - 1.6),
    0.33 * sin(bar - 1.03)
  );
  for (let i = 0; i < 2; i++) {
    const j = 4 + i * 6,
      s = i ? 1 : -1;
    const step = bar * 0.5 + (i ? 0 : pi) + phase * 0.06;
    const lift = Math.max(0, cos(step)) ** 3;
    const tap = sin(step) * lift;
    const heel = 0.137 * strike + 0.24 * lift;
    const ankle = 0.085 + 0.106 * lift + 0.21 * sin(heel);
    b.set(
      s * (0.19 + 0.051 * sin(phase) + 0.12 * tap),
      ankle,
      0.055 * s + 0.114 * tap + 0.031 * lift
    );
    a.set(s * 0.102, 0, 0).applyMatrix4(rig[0]);
    solveLeg(rig[j + 3], rig[j + 4], s);
    local(rig[j + 5], null, b.x, b.y, b.z, s * 0.144 + 0.21 * tap, heel, 0);
    const phrase = phrases[cut];
    const clock = t / 4 + id * 1.72 + (i ? 0.135 : 0) + 16;
    const slot = Math.floor(clock),
      idx = (slot % 8) * 2 + i;
    const from = gestures[phrase[idx]],
      to = gestures[phrase[(idx + 2) % 16]];
    const mix = ease((clock - slot - 0.47) / 0.53);
    const roll =
      from[0] +
      (to[0] - from[0]) * mix +
      0.115 * sin(bar * 0.5 + s) +
      0.098 * drive * sin(pulse - 0.97 + s * 0.29);
    const elbow =
      from[1] +
      (to[1] - from[1]) * mix +
      drive * (0.183 * cos(bar + s * 1.48) + 0.17 * sin(pulse - 1.2));
    const reach = from[2] + (to[2] - from[2]) * mix + 0.12 * groove * s;
    const swing = from[3] + (to[3] - from[3]) * mix;
    local(
      rig[j],
      rig[1],
      s * (femme ? 0.178 : 0.212),
      0.467 + s * 0.029 * cos(bar - 0.39),
      0.006,
      -s * (0.22 + 0.24 * cos(0.5 * bar + s)),
      -reach,
      s * (roll + swing * 0.27 * cos(bar - 0.37))
    );
    local(rig[j + 1], rig[j], 0, -0.32, 0, -s * 0.44, -Math.max(0.16, elbow), -s * 0.12);
    local(
      rig[j + 2],
      rig[j + 1],
      0,
      -0.264,
      0,
      0.24 * sin(bar + s),
      -0.15 + 0.18 * cos(pulse - 1.56),
      s * 0.17 * sin(bar - 0.84)
    );
  }
}
export function performer(id, uniforms, sharedGeometry) {
  const rig = Array.from({ length: 16 }, () => new M());
  const material = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { ...uniforms, rig: { value: rig } },
  });
  const mesh = new T.Mesh(sharedGeometry || wardrobe(id), material);
  return {
    mesh,
    rig,
    update(beat, energy, accent, look) {
      dancerPose(rig, id, beat, energy, accent);
      mesh.rotation.y = look + 0.31 * sin(beat * 0.41 + id * 0.78) + 0.17 * sin(beat * 0.24 + id);
    },
    dispose() {
      if (!sharedGeometry) mesh.geometry.dispose();
      material.dispose();
    },
  };
}
