import * as T from 'three';
import { costumeVertex, costumeFragment } from './costume.js';

// Shared, retargeted female skeleton and four dance takes, adapted from
// Microsoft Rocketbox (MIT, see cast/LICENSE.txt). Metres, Y up, +Z forward.
// Mesh indices in the file refer to a single palette for all seven carriages.
const joints = 32;
const stride = 7; // quaternion, then world-space joint origin
const scale = 1 / 10000;
const programs = [
  // take, beat offset, costume, stature, hip width
  [0, 28, 3, 1.03, 1],
  [1, 21, 1, 0.99, 0.98],
  [2, 14, 0, 1.01, 1.035],
  [3, 23, 4, 1.02, 0.96],
  [1, 5, 5, 1.025, 1.025],
  [0, 4, 2, 1.015, 0.975],
  [2, 34, 3, 1, 1.02],
];

export function readCompany(bytes) {
  // Little-endian header, interleaved vertices, indices, bind origins, tracks.
  const [signature, count, indexCount, bones, takes, rate, ...sizes] = new Uint32Array(
    bytes,
    0,
    10
  );
  if (
    signature !== 0x32445452 ||
    bones !== joints ||
    takes !== 4 ||
    !rate ||
    count > 65535 ||
    !count ||
    !indexCount ||
    indexCount % 3 ||
    !sizes.every((n) => n > 1 && n % rate === 0)
  )
    throw new Error('Bad dance header');
  const end =
    40 +
    22 * count +
    indexCount * 2 +
    6 * bones +
    sizes.reduce((n, t) => n + t * bones * stride * 2, 0);
  if (end > bytes.byteLength) throw new Error('Truncated dance data');
  const mesh = new T.BufferGeometry();
  const raw8 = new T.InterleavedBuffer(new Uint8Array(bytes, 40, count * 22), 22);
  const raw16 = new T.InterleavedBuffer(new Int16Array(bytes, 40, count * 11), 11);
  const attr = (name, buffer, length, offset, normalized = false) =>
    mesh.setAttribute(name, new T.InterleavedBufferAttribute(buffer, length, offset, normalized));
  attr('position', raw16, 3, 0);
  attr('normal', raw8, 3, 6);
  attr('surface', raw8, 1, 9);
  attr('uv', raw16, 2, 5);
  attr('joints', raw8, 4, 14);
  attr('weights', raw8, 4, 18, true);
  let o = 40 + count * 22;
  mesh.setIndex(new T.BufferAttribute(new Uint16Array(bytes, o, indexCount), 1));
  o += 2 * indexCount;
  const bind = new Int16Array(bytes, o, 3 * bones);
  o += 6 * bones;
  const tracks = sizes.map((size) => {
    // Signed frame deltas are stored one byte plane at a time for compression.
    const width = bones * stride;
    const clip = new Int16Array(size * width);
    const encoded = new Uint8Array(bytes, o, clip.byteLength);
    for (let i = 0; i < width; i++) {
      const lo = 2 * i * size;
      let value = 0;
      for (let f = 0; f < size; f++) {
        value += encoded[lo + f] | (encoded[lo + size + f] << 8);
        clip[f * width + i] = value;
      }
    }
    o += clip.byteLength;
    return { size, clip };
  });
  mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 1.08, 0), 1.54);
  return { mesh, bind, rate, tracks };
}

export async function loadCompany(signal) {
  const shape = new URL('./cast/company.bin', import.meta.url);
  const cloth = new URL('./cast/wardrobe.webp', import.meta.url);
  const response = async (url) => {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error('Missing dancer asset');
    return res;
  };
  const [data, blob] = await Promise.all([
    response(shape).then(async (r) => {
      const bytes = await r.arrayBuffer();
      if (new Uint8Array(bytes)[0] !== 31) return bytes;
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }),
    response(cloth).then((r) => r.blob()),
  ]);
  if (signal.aborted) return;
  const image = new Image(),
    url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  if (signal.aborted) return;
  const group = readCompany(data);
  const atlas = new T.Texture(image);
  atlas.flipY = false;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  return {
    ...group,
    atlas,
    dispose() {
      group.mesh.dispose();
      atlas.dispose();
    },
  };
}

export function dancer(id, company, light) {
  const [take, offset, look, height, width] = programs[id];
  const { size, clip } = company.tracks[take];
  const { rate, bind } = company;
  const rig = Array.from({ length: joints }, () => new T.Matrix4());
  const uniforms = {
    ...light,
    rig: { value: rig },
    portrait: { value: look },
    atlas: { value: company.atlas },
    trail: { value: new T.Vector2() },
    motion: { value: new T.Vector4() },
    reaction: { value: new T.Vector4() },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: costumeVertex,
    fragmentShader: costumeFragment,
    side: T.DoubleSide,
  });
  const mesh = new T.Mesh(company.mesh, material);
  mesh.name = 'Roof dancer ' + (id + 1);
  mesh.scale.set(width, height, 1);
  const q = new T.Quaternion(),
    next = new T.Quaternion(),
    bindPoint = new T.Vector3();
  const feet = [new T.Vector3(), new T.Vector3()];
  function update(beat, energy, accent, heading) {
    const t = beat + offset;
    const frame = (t * rate) % size;
    const first = Math.floor(frame),
      fraction = frame - first;
    let a = first * joints * stride,
      b = ((first + 1) % size) * joints * stride;
    // Interpolate rotations on the sphere and recover the bind offset after
    // interpolation, otherwise the wrists and face shear between samples.
    for (let i = 0; i < joints; i++, a += stride, b += stride) {
      q.fromArray(clip, a).normalize();
      next.fromArray(clip, b).normalize();
      q.slerp(next, fraction);
      bindPoint
        .fromArray(bind, 3 * i)
        .multiplyScalar(scale)
        .applyQuaternion(q);
      rig[i]
        .makeRotationFromQuaternion(q)
        .setPosition(
          T.MathUtils.lerp(clip[a + 4], clip[b + 4], fraction) * scale - bindPoint.x,
          T.MathUtils.lerp(clip[a + 5], clip[b + 5], fraction) * scale - bindPoint.y,
          T.MathUtils.lerp(clip[a + 6], clip[b + 6], fraction) * scale - bindPoint.z
        );
    }
    // A short history of head translation gives the loose ends their inertia.
    // Sample by musical phase so pausing or skipping a frame cannot kick the hair.
    const head = 5 * stride + 4;
    const at = (i) => ((first + size + i) % size) * joints * stride + head;
    const near = at(-2),
      now = at(0),
      last = at(-1),
      after = at(1);
    const lag = (k) =>
      T.MathUtils.clamp(
        scale *
          0.37 *
          T.MathUtils.lerp(
            clip[near + k] - clip[now + k],
            clip[last + k] - clip[after + k],
            fraction
          ),
        -0.042,
        0.042
      );
    uniforms.trail.value.set(lag(0), lag(2));
    const phase = t * Math.PI * 2;
    const breathe = Math.sin(t * 0.79 + id);
    uniforms.motion.value.set(phase, energy, accent, breathe);
    const eye = Math.sin(t * 0.895 + id * 3.1 + 0.44 * Math.sin(0.527 * t));
    uniforms.reaction.value.set(
      T.MathUtils.smoothstep(eye, 0.991, 1),
      Math.sin(t * 0.62 + id),
      Math.cos(phase * 0.5 - 0.32),
      id * 0.95
    );
    mesh.rotation.y = heading + 0.14 * Math.sin(t * 0.267 + id) + 0.065 * breathe;
    for (let i = 0; i < 2; i++) {
      const bone = 8 + i * 13;
      feet[i].fromArray(bind, bone * 3).multiplyScalar(scale);
      feet[i].z += 0.057;
      feet[i].applyMatrix4(rig[bone]).multiply(mesh.scale).applyQuaternion(mesh.quaternion);
    }
  }
  return { mesh, rig, feet, update, dispose: () => material.dispose() };
}
