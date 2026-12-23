import { complexion, headwear } from './djPortrait.js';
import { parts } from './djMesh.js';
import { armStart, fingers } from './djSet.js';

const { sin, cos, PI } = Math;
const wool = 0x191927,
  lapel = 0x242434,
  steel = 0xb9ad9f;
const leather = 0x151521,
  fold = (a, v) => 1 + 0.028 * sin(6 * a + v * 4) + 0.022 * cos(a * 3 + 9 * v);

function headphones(b) {
  b.at(2);
  const band = [];
  for (let i = 0; i <= 24; i++) {
    const a = (PI * i) / 24;
    band.push([0.103 * cos(a), 0.017 + 0.131 * sin(a), -0.021]);
  }
  for (const z of [-0.013, 0, 0.013])
    b.line(
      band.map(([x, y]) => [x, y, -0.021 + z]),
      0.0082,
      leather,
      0.21,
      30
    );
  b.grid(
    28,
    1,
    (u, v) => [0.111 * cos(PI * u), 0.017 + 0.138 * sin(PI * u), -0.039 + 0.036 * v],
    0x242331,
    0.21
  );
  for (const s of [-1, 1]) {
    const side = [0, 0, PI / 2];
    b.box(0.102 * s, 0.033, -0.02, 0.016, 0.06, 0.036, 0x353544, 0.37, 0.004, [0, 0, s * 0.14]);
    b.box(0.112 * s, 0.033, -0.02, 0.004, 0.03, 0.021, steel, 0.47);
    b.ball(0.088 * s, -0.022, 0.011, 0.021, 0.058, 0.046, 0x101018, 0.16);
    b.dial(0.107 * s, -0.021, 0.009, 0.048, 0.019, 0x1d1c28, 0.24, side);
    b.dial(0.118 * s, -0.021, 0.009, 0.041, 0.009, 0x363643, 0.36, side);
    b.dial(0.123 * s, -0.021, 0.009, 0.034, 0.003, 0x181a26, 0.22, side);
    b.ring(s * 0.125, -0.021, 0.009, 0.035, 0.0018, 0xc79962, 0.55, [0, PI / 2, 0]);
    for (let j = -2; j <= 2; j++) {
      b.box(
        s * 0.126,
        -0.021,
        0.009 + j * 0.006,
        0.0014,
        0.029 - 0.008 * Math.abs(j),
        0.0025,
        0xf5c686,
        0.37
      );
    }
    b.line(
      [
        [0.108 * s, 0.02, -0.018],
        [0.117 * s, 0.014, -0.023],
        [0.119 * s, -0.02, -0.038],
        [0.11 * s, -0.043, -0.025],
      ],
      0.0033,
      0x494754,
      0.45,
      10
    );
  }
}

function jacket(b) {
  b.at(1);
  // The paired tendons run from behind the ears to the notch at the
  // collar. Let the sides flare into the shoulders below the neckline.
  const throat = [
    [0.48, 0.078, 0.075, 0.006], [0.51, 0.074, 0.070, 0.006],
    [0.54, 0.065, 0.062, 0.007], [0.57, 0.060, 0.057, 0.008],
    [0.59, 0.056, 0.056, 0.01], [0.606, 0.055, 0.056, 0.012],
    [0.623, 0.056, 0.056, 0.013], [0.65, 0.059, 0.059, 0.014],
    [0.689, 0.056, 0.054, 0.014],
  ];
  b.grid(48, throat.length - 1, (u, v, i, j) => {
    const [y, w, d, z] = throat[j], a = (u - 0.5) * 2 * PI;
    const ridge = (Math.abs(a) - 0.13 - 1.77 * v) / 0.28;
    const f = 1 + 0.078 * Math.exp(-ridge * ridge) * sin(v * PI);
    const larynx = 0.0038 * Math.exp(-((a * a + (j - 4.5) ** 2 * 0.09) / 0.13));
    return [w * sin(a) * f, y, z + d * cos(a) * f + larynx];
  }, 0xca8874, 0.039);
  // A soft crew neck, velvet evening jacket and folded notch lapels.
  const chest = [
    [-0.018, 0.156, 0.118],
    [0.008, 0.158, 0.112],
    [0.042, 0.149, 0.108],
    [0.12, 0.148, 0.108],
    [0.21, 0.152, 0.111],
    [0.33, 0.176, 0.126],
    [0.404, 0.183, 0.129],
    [0.464, 0.193, 0.111],
    [0.507, 0.194, 0.095],
    [0.524, 0.176, 0.088],
    [0.537, 0.143, 0.078],
    [0.548, 0.102, 0.074],
    [0.55, 0.067, 0.068],
  ];
  const neck = (a) => 0.037 * Math.max(0, cos(a)) ** 2;
  b.grid(56, chest.length - 1, (u, v, i, j) => {
    const a = 2 * PI * u, [y, w, d] = chest[j];
    const f = fold(a, v);
    const taper = 1 - 0.18 * Math.max(0, (j - 7) / 5) * Math.abs(sin(a));
    return [w * sin(a) * f * taper, y - neck(a) * Math.max(0, (j - 8) / 4), d * cos(a) * f];
  }, 0x637892, 0.06);
  const line = [];
  for (let i = 0; i <= 28; i++) {
    const a = PI * (i / 28 - 0.5);
    line.push([0.069 * sin(a), 0.55 - neck(a), 0.082 * cos(a) + 0.008]);
  }
  b.line(line, 0.004, 0x435877, 0.06, 28);
  b.line(
    line.map(([x, y, z]) => [x * 1.14, y - 0.013, z * 1.11 + 0.007]),
    0.00186,
    steel,
    0.58,
    36
  );
  // Ink curls on the slate-blue shirt.
  for (let j = 0; j < 7; j++) {
    const points = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28,
        a = 2.65 * PI * t + 0.36 * j,
        r = 0.001 + 0.038 * t;
      const x = 0.026 * sin(j * 1.88) + r * sin(a);
      const y = 0.188 + 0.04 * j + r * cos(a);
      const k = chest.findIndex((r) => r[0] >= y);
      const [y0, w0, d0] = chest[k - 1],
        [y1, w1, d1] = chest[k];
      const v = (y - y0) / (y1 - y0);
      const theta = Math.asin(x / (w0 + v * (w1 - w0)));
      const z = (d0 + v * (d1 - d0)) * cos(theta) * fold(theta, (k - 1 + v) / (chest.length - 1)) + 0.0015;
      points.push([x, y, z]);
    }
    b.line(points, 0.0014, 0x384360, 0.05, 28);
    b.line(
      points.slice(6, 27).map(([x, y, z]) => [x * 0.91, y - 0.002, z + 0.001]),
      0.00058,
      0x424e6b,
      0.05,
      20
    );
  }
  b.grid(
    52,
    12,
    (u, v, i, j) => {
      const [y, w, d] = chest[j];
      const height = Math.min(1, j / 10);
      const edge = 0.34 + 0.17 * height + 0.08 * sin(4 * height) + 0.37 * Math.max(0, j - 10);
      const a = edge + (2 * PI - 2 * edge) * u;
      return [
        (w + 0.025) * sin(a) * fold(a, height),
        y - 0.106 * (1 - height) ** 6 + 0.008 * height ** 4,
        (d + 0.016) * cos(a) * fold(a, height) - 0.003,
      ];
    },
    wool,
    0.062
  );
  for (const s of [-1, 1]) {
    const lapels = [
      [
        [0.051, -0.118, 0.123],
        [0.063, -0.118, 0.122],
      ],
      [
        [0.058, 0.123, 0.114],
        [0.075, 0.123, 0.114],
      ],
      [
        [0.066, 0.294, 0.13],
        [0.12, 0.302, 0.111],
      ],
      [
        [0.074, 0.413, 0.142],
        [0.155, 0.444, 0.108],
      ],
      [
        [0.079, 0.46, 0.131],
        [0.118, 0.468, 0.115],
      ],
      [
        [0.082, 0.47, 0.128],
        [0.161, 0.49, 0.099],
      ],
      [
        [0.078, 0.522, 0.11],
        [0.128, 0.541, 0.075],
      ],
      [
        [0.071, 0.559, 0.059],
        [0.105, 0.561, 0.018],
      ],
      [
        [0.062, 0.572, -0.032],
        [0.074, 0.566, -0.063],
      ],
    ];
    b.grid(
      5,
      lapels.length - 1,
      (u, v, i, j) => {
        const [a, c] = lapels[j];
        return [
          s * (a[0] + u * (c[0] - a[0])),
          a[1] + u * (c[1] - a[1]),
          a[2] + u * (c[2] - a[2]) + 0.008 * sin(PI * u),
        ];
      },
      lapel,
      0.095
    );
    b.line(
      lapels.map(([a]) => [s * a[0], a[1], a[2]]),
      0.002,
      0x313141,
      0.14,
      24
    );
    b.line(
      [
        [0.092 * s, 0.133, 0.122],
        [0.14 * s, 0.144, 0.082],
        [0.174 * s, 0.149, 0.035],
      ],
      0.005,
      lapel,
      0.07
    );
    for (const y of [0.07, 0.18]) b.ball(s * 0.082, y, 0.114, 0.009, 0.009, 0.004, 0x13121d, 0.56);
  }
  b.line(
    [
      [0.093, 0.361, 0.129],
      [0.134, 0.375, 0.104],
      [0.161, 0.383, 0.082],
    ],
    0.0035,
    lapel,
    0.21
  );
}

function sleeve(b, s) {
  const first = armStart(s);
  b.at(first);
  // One tube from the shoulder seam to the folded cuff. The extra rows on
  // either side of the bend carry the compression folds through the elbow.
  const sections = [
    [0.061, 0.012, 0.016], [0.052, 0.047, 0.049], [0.036, 0.066, 0.066],
    [0.012, 0.075, 0.078], [-0.032, 0.077, 0.081], [-0.087, 0.075, 0.078],
    [-0.16, 0.068, 0.071], [-0.205, 0.064, 0.067], [-0.226, 0.065, 0.067],
    [-0.245, 0.062, 0.065], [-0.262, 0.064, 0.067], [-0.276, 0.061, 0.063],
    [-0.292, 0.06, 0.063], [-0.306, 0.059, 0.061], [-0.321, 0.06, 0.061],
    [-0.338, 0.061, 0.062], [-0.35, 0.063, 0.063], [-0.364, 0.06, 0.061],
    [-0.383, 0.059, 0.062], [-0.396, 0.061, 0.062], [-0.411, 0.057, 0.059],
    [-0.445, 0.054, 0.056], [-0.488, 0.05, 0.052], [-0.54, 0.045, 0.048],
    [-0.553, 0.046, 0.048], [-0.558, 0.046, 0.048], [-0.56, 0.041, 0.044],
    [-0.56, 0.029, 0.031],
  ];
  b.grid(32, sections.length - 1, (u, v, i, j) => {
    const [y, w, d] = sections[j], a = 2 * PI * u;
    const tension = Math.exp(-(((y + 0.321) / 0.091) ** 2));
    const gather = tension * (0.52 - 0.48 * sin(a));
    const radius = 1 + 0.024 * sin(5 * a + y * 8) + 0.019 * cos(3 * a - y * 9)
      + gather * 0.071 * sin(158 * y + 2.4 * cos(a));
    return [w * sin(a) * radius, y + gather * 0.009 * cos(a), d * cos(a) * radius];
  }, wool, 0.068);
  b.at(first + 1);
  b.dial(0, -0.243, 0, 0.039, 0.014, 0x7183a3, 0.08);
  for (let i = 0; i < 3; i++)
    b.dial(0.048 + i * 0.001, -0.218 + i * 0.014, 0, 0.005, 0.004, 0x555061, 0.38, [0, 0, PI / 2]);
  if (s < 0) {
    b.dial(0, -0.261, 0, 0.034, 0.016, 0x37b86e, 0.2);
    b.dial(0, -0.271, 0, 0.033, 0.003, 0xf2dfa8, 0.36);
  }
  b.at(first + 9);
  b.ring(0, -0.002, 0.012, 0.0105, 0.0014, 0xe3ccaa, 0.8, [], 1, 24);
}

// Keep a low-cost silhouette during loading and beyond the close camera.
export function standbyHands() {
  const b = parts();
  for (const s of [-1, 1]) {
    const first = armStart(s);
    b.at(first + 1);
    b.dial(0, -0.26, 0, 0.027, 0.053, complexion, 0.02);
    b.at(first + 2);
    const palm = [[-0.017, 0.024, 0.017], [0.01, 0.03, 0.019], [0.046, 0.041, 0.018],
      [0.073, 0.041, 0.015], [0.085, 0.036, 0.011], [0.091, 0, 0]];
    b.grid(14, palm.length - 1, (u, v, i, j) => {
      const [z, w, d] = palm[j];
      return [w * cos(2 * PI * u), d * sin(2 * PI * u) - 0.004, z];
    }, complexion, 0.04);
    for (let d = 0; d < 5; d++) {
      for (let k = 0; k < 3; k++) {
        b.at(first + 3 + 3 * d + k);
        const length = fingers[d][k], radius = (d === 4 ? 0.012 : 0.01 - d * 0.00055) - k * 0.00055;
        b.grid(8, 4, (u, v, i, j) => {
          const r = radius * [0.82, 1, 0.98, 0.86, 0][j];
          return [r * cos(2 * PI * u), r * sin(2 * PI * u), -0.005 + (length + 0.011) * v];
        }, complexion, 0.04);
      }
    }
  }
  return b.geometry();
}

export function outfit() {
  const b = parts();
  for (const s of [-1, 1]) {
    b.loft(
      [
        [0.075, 0.065, 0.067, 0, s * 0.128],
        [0.44, 0.075, 0.08, 0.022, s * 0.125],
        [0.8, 0.091, 0.11, 0.001, s * 0.09],
        [0.969, 0.094, 0.116, 0, s * 0.077],
      ],
      0x262837,
      0.04
    );
    b.ball(s * 0.127, 0.069, 0.037, 0.071, 0.067, 0.137, leather, 0.14);
  }
  jacket(b);
  headwear(b);
  headphones(b);
  for (const s of [-1, 1]) sleeve(b, s);
  return b.geometry();
}
