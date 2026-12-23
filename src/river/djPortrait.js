import * as T from 'three';
import { parts, stageShade } from './djMesh.js';

export const complexion = 0xd59880;
const hair = 0x221b23,
  cap = 0x141420,
  seam = 0x30303d,
  frame = 0x19151c;
const gold = 0xcaa776;

// The local scan is an indexed surface, a blink displacement, the open
// boundary and RGB texels sampled on that surface. Units are 10 micrometres.
export function readPortrait(buffer) {
  const [signature, count, size, rim, w, h] = new Uint16Array(buffer, 0, 6);
  if (
    signature !== 0x444a ||
    count !== 478 ||
    rim !== 36 ||
    size % 3 ||
    buffer.byteLength !== 12 + count * 12 + 2 * (size + rim) + 3 * w * h
  )
    throw Error('Bad portrait');
  const data = new Int16Array(buffer, 12, 6 * count);
  const original = new Uint16Array(buffer, 12 + count * 12, size);
  const oval = new Uint16Array(buffer, original.byteOffset + 2 * size, rim);
  const rgb = new Uint8Array(buffer, oval.byteOffset + 2 * rim);
  const geometry = new T.BufferGeometry();
  const pos = [],
    skin = [],
    index = [...original],
    shade = [],
    blink = [];
  for (let i = 0; i < count; i++) {
    const k = i * 6;
    pos.push(data[k] / 1e5, data[k + 1] / 1e5, data[k + 2] / 1e5);
    skin.push(data[k + 3] / (100 * w), data[k + 4] / (100 * h));
    blink.push(data[k + 5] / 1e5);
    shade.push(0);
  }
  // Continue the temples, jaw and forehead round the cranium. Keep the
  // photographic detail on the front and fade to the ear and neck colour.
  let previous = oval;
  for (let row = 1; row <= 5; row++) {
    const t = row / 5,
      edge = [];
    for (const id of oval) {
      const [x, y, z] = pos.slice(3 * id, 3 * id + 3);
      edge.push(pos.length / 3);
      const jaw = 1 - T.MathUtils.smoothstep(y, -0.105, -0.054);
      const brow = T.MathUtils.smoothstep(y, 0.008, 0.047);
      pos.push(
        x * (1 + 0.085 * Math.sin(t * 2.2) - 0.045 * t),
        y + t * (0.041 * brow + 0.042 * jaw),
        T.MathUtils.lerp(z, -0.026, t)
      );
      skin.push(skin[id * 2], skin[id * 2 + 1]);
      shade.push(Math.min(1, t * 2.2));
      blink.push(0);
    }
    for (let i = 0; i < rim; i++) {
      const j = (i + 1) % rim;
      index.push(previous[i], previous[j], edge[i], edge[i], previous[j], edge[j]);
    }
    previous = edge;
  }
  geometry.setIndex(index);
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(skin, 2));
  geometry.setAttribute('temple', new T.Float32BufferAttribute(shade, 1));
  geometry.setAttribute('eyelid', new T.Float32BufferAttribute(blink, 1));
  geometry.computeVertexNormals();
  const rgba = new Uint8Array(4 * w * h);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    rgba[j] = rgb[i];
    rgba[j + 1] = rgb[i + 1];
    rgba[j + 2] = rgb[i + 2];
    rgba[j + 3] = 255;
  }
  const texture = new T.DataTexture(rgba, w, h);
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { geometry, texture };
}

export function portrait(scan, uniforms) {
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { ...uniforms, face: { value: scan.texture } },
    vertexShader: `
      uniform mat4 head;
      attribute float eyelid, temple;
      uniform float blink, smile;
      varying vec3 normalV, point, local;
      varying vec2 coord;
      varying float edge;
      void main(){
        vec3 p=position;
        p.y += eyelid*blink;
        float grin=exp(-pow(abs(abs(p.x)-.03)*51.,2.)-pow(abs(p.y+.062)*63.,2.));
        p.y+=.0033*smile*grin;
        p.x+=sign(p.x)*.002*smile*grin;
        local=p;
        point=(head*vec4(p,1.)).xyz;
        normalV=mat3(head)*normal;
        coord=uv;
        edge=temple;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: `
      ${stageShade}
      varying float edge;
      uniform sampler2D face;
      uniform mat4 head;
      varying vec3 local;
      void main(){
        vec3 skin=texture2D(face,coord).rgb;
        skin=mix(skin*vec3(1.075,1.052,.997),vec3(.828,.581,.486),edge);
        vec3 c=lightPart(skin,normalV,.064);
        c=mix(c,skin,.29*(1.-edge));
        // Soft shade below the brim and a narrow shadow from the frames.
        // The highlight moves across each lens as the head turns.
        vec3 sight=normalize(eye-point)*mat3(head);
        float front=smoothstep(.04,.087,local.z);
        vec2 lens=vec2(local.x-sign(local.x)*.034,(local.y+.006)*1.075);
        vec2 glass=lens-sight.xy*max(0.,.106-local.z)/max(.4,sight.z);
        float shadow=abs(length(lens+vec2(-.002,.004))-.024);
        c*=1.-front*(.24*smoothstep(.009,.055,local.y)+.118*(1.-smoothstep(.0,.0045,shadow)));
        float stripe=glass.y+.28*glass.x-.011+.018*sight.y;
        float glint=1.-smoothstep(.001,.006,abs(stripe));
        c+=front*(1.-smoothstep(.020,.024,length(glass)))*vec3(.69,.85,1.)*(.018+.066*glint);
        gl_FragColor=vec4(c,1.);
      }
    `,
  });
  const face = new T.Mesh(scan.geometry, material);
  face.matrixAutoUpdate = false;
  face.name = 'Resident portrait';
  return face;
}

export function standbyPortrait() {
  const b = parts();
  b.at(2);
  b.loft(
    [
      [-0.114, 0.012, 0.014, 0.078],
      [-0.108, 0.039, 0.037, 0.057],
      [-0.09, 0.056, 0.055, 0.042],
      [-0.068, 0.068, 0.071, 0.025],
      [-0.027, 0.073, 0.085, 0.014],
      [0.017, 0.074, 0.091, 0.012],
      [0.055, 0.068, 0.092, 0.008],
      [0.079, 0.047, 0.061, 0.012],
      [0.09, 0, 0],
    ],
    complexion
  );
  b.ball(0, -0.027, 0.101, 0.012, 0.021, 0.017, 0xd99078, 0.04);
  for (const s of [-1, 1]) {
    b.ball(s * 0.033, 0, 0.094, 0.013, 0.004, 0.003, 0xe3cebc);
    b.ball(s * 0.033, 0, 0.097, 0.004, 0.004, 0.002, hair);
    b.line(
      [
        [s * 0.014, 0.012, 0.103],
        [s * 0.036, 0.017, 0.096],
        [s * 0.053, 0.012, 0.081],
      ],
      0.0026,
      hair
    );
  }
  b.line(
    [
      [-0.028, -0.06, 0.091],
      [0, -0.066, 0.099],
      [0.028, -0.06, 0.091],
    ],
    0.0026,
    0x793d3c
  );
  return b.geometry();
}

export function headwear(b) {
  b.at(2);
  b.loft(
    [
      [-0.08, 0.025, 0.02, -0.023],
      [-0.062, 0.056, 0.043, -0.021],
      [-0.04, 0.073, 0.069, -0.018],
      [0.001, 0.08, 0.08, -0.012],
      [0.034, 0.078, 0.079, -0.008],
      [0.068, 0.071, 0.07, 0.004],
      [0.086, 0.054, 0.056, 0.009],
      [0.096, 0, 0],
    ],
    complexion
  );
  // Hair, a short fade above each ear and a curved, stitched peak.
  b.loft(
    [
      [-0.058, 0.047, 0.03, -0.05],
      [-0.033, 0.073, 0.052, -0.041],
      [-0.009, 0.078, 0.066, -0.03],
      [0.028, 0.081, 0.087, -0.012],
      [0.05, 0.078, 0.1, 0],
      [0.069, 0.074, 0.101, 0.004],
      [0.091, 0.055, 0.069, 0.004],
      [0.107, 0, 0],
    ],
    hair,
    0.04,
    36
  );
  b.grid(
    40,
    6,
    (u, v) => {
      const a = 3.12 * (u - 0.5);
      return [
        0.081 * Math.sin(a),
        0.058 + v * 0.028 - 0.027 * Math.pow(Math.abs(Math.sin(a)), 5) + 0.0015 * Math.sin(11 * a),
        0.102 * Math.cos(a) + 0.002,
      ];
    },
    hair,
    0.02
  );
  b.loft(
    [
      [0.058, 0.082, 0.101, 0.002],
      [0.06, 0.086, 0.108, 0.002],
      [0.066, 0.086, 0.109, 0.002],
      [0.082, 0.082, 0.104, 0.001],
      [0.105, 0.075, 0.09, -0.002],
      [0.12, 0.059, 0.071, 0],
      [0.128, 0.035, 0.043, 0],
      [0.131, 0, 0],
    ],
    cap,
    0.055,
    42
  );
  for (const a of [0, 1.04, -1.04, 2.1, -2.1, Math.PI])
    b.line(
      [
        [0.086, 0.06, 0.108],
        [0.086, 0.066, 0.109],
        [0.077, 0.102, 0.093],
        [0.057, 0.122, 0.069],
        [0, 0.132, 0],
      ].map(([x, y, z]) => [x * Math.sin(a), y, z * Math.cos(a) + 0.002]),
      0.00077,
      seam,
      0.07
    );
  b.ball(0, 0.132, 0, 0.008, 0.003, 0.008, cap);
  const brim = (u, v) => {
    const a = (u - 0.5) * Math.PI;
    return [
      0.082 * Math.sin(a),
      0.087 - 0.024 * Math.sin(a) ** 2 + v * 0.009,
      0.019 + (0.063 + 0.098 * v) * Math.cos(a),
    ];
  };
  b.grid(40, 6, brim, cap, 0.04);
  b.line(
    Array.from({ length: 25 }, (_, i) => brim(i / 24, 1)),
    0.0025,
    0x17141d,
    0.12,
    48
  );
  for (const f of [0.9, 0.95])
    b.line(
      Array.from({ length: 25 }, (_, i) => brim(i / 24, f)),
      0.00046,
      0x4a4244,
      0.07,
      48
    );
  for (const s of [-1, 1]) {
    b.ball(s * 0.077, -0.026, 0.018, 0.016, 0.031, 0.014, 0xd9957e, 0.02, [0, s * 0.27, -s * 0.2]);
    b.ball(s * 0.082, -0.024, 0.027, 0.008, 0.018, 0.007, 0x9c5847);
    b.line(
      [
        [s * 0.079, -0.036, 0.032],
        [s * 0.077, -0.015, 0.034],
        [s * 0.087, -0.009, 0.029],
        [s * 0.089, -0.025, 0.028],
        [s * 0.08, -0.047, 0.027],
      ],
      0.0029,
      complexion
    );
    b.ring(s * 0.034, -0.006, 0.106, 0.024, 0.00145, frame, 0.32, [0, s * 0.125, 0], 0.93, 52);
    b.line(
      [
        [s * 0.057, -0.002, 0.103],
        [s * 0.069, 0.001, 0.097],
        [s * 0.077, 0.001, 0.056],
        [s * 0.08, -0.002, 0.016],
        [s * 0.074, -0.022, 0.009],
      ],
      0.00155,
      frame,
      0.41
    );
    b.ball(s * 0.059, -0.002, 0.103, 0.0028, 0.0015, 0.0016, gold, 0.52);
    // Faint glints move with the curvature of the rims, without opaque lenses.
    b.line(
      [
        [s * 0.043, 0.014, 0.106],
        [s * 0.033, 0.016, 0.107],
        [s * 0.026, 0.015, 0.108],
      ],
      0.00054,
      0x8c817d,
      0.45,
      8
    );
  }
  b.line(
    [
      [-0.012, 0.001, 0.11],
      [-0.007, 0.004, 0.114],
      [0.007, 0.004, 0.114],
      [0.012, 0.001, 0.11],
    ],
    0.0016,
    frame,
    0.38
  );
}
