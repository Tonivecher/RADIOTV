import * as T from 'three';
import { expression, carriageMotion } from './expression.js';
import { roofDance } from './roofDance.js';
import { danceRig } from './danceRig.js';
import { hairGuides } from './hair.js';
import { forearmRoll, handGesture } from './gesture.js';
import { costumeVertex, costumeFragment } from './costume.js';

// Shared, retargeted female skeleton and seven dance takes, adapted from
// Microsoft Rocketbox (MIT, see cast/LICENSE.txt). Metres, Y up, +Z forward.
// Mesh indices in the file refer to a single palette for all seven carriages.
const joints = 42;
const stride = 7; // quaternion, then world-space joint origin
const scale = 1 / 10000;
// Each performer has one complete take. Positive swing delays the offbeat,
// negative swing anticipates it. Downbeats remain nailed to the audio clock.
const programs = [
  // starting beat, height, build, swing, weight
  [9, 1.02, 1.04, 0.045, 0.97],
  [21, 0.99, 1.015, 0.082, 0.72],
  [14, 1.01, 1.065, -0.035, 1.17],
  [15, 1.025, 1, 0.019, 0.66],
  [5, 1.015, 1.055, 0.055, 0.89],
  [4, 1, 1.025, -0.052, 1.05],
  [15, 1.025, 1.045, 0.008, 0.47],
];
const headerWords = 6 + programs.length;
const headerBytes = Uint32Array.BYTES_PER_ELEMENT * headerWords;

export function readCompany(bytes) {
  // Little-endian header, interleaved vertices, indices, bind origins, tracks.
  const [signature, count, indexCount, bones, takes, rate, ...sizes] = new Uint32Array(
    bytes,
    0,
    headerWords
  );
  if (
    signature !== 0x33445452 ||
    bones !== joints ||
    takes !== programs.length ||
    !rate ||
    count > 65535 ||
    !count ||
    !indexCount ||
    indexCount % 3 ||
    !sizes.every((n) => n > 1 && n % rate === 0)
  )
    throw new Error('Bad dance header');
  const end =
    headerBytes +
    22 * count +
    indexCount * 2 +
    6 * bones +
    sizes.reduce((n, t) => n + t * bones * stride * 2, 0);
  if (end > bytes.byteLength) throw new Error('Truncated dance data');
  const mesh = new T.BufferGeometry();
  const raw8 = new T.InterleavedBuffer(new Uint8Array(bytes, headerBytes, count * 22), 22);
  const raw16 = new T.InterleavedBuffer(new Int16Array(bytes, headerBytes, count * 11), 11);
  const attr = (name, buffer, length, offset, normalized = false) =>
    mesh.setAttribute(name, new T.InterleavedBufferAttribute(buffer, length, offset, normalized));
  attr('position', raw16, 3, 0);
  attr('normal', raw8, 3, 6);
  attr('surface', raw8, 1, 9);
  attr('uv', raw16, 2, 5);
  attr('joints', raw8, 4, 14);
  attr('weights', raw8, 4, 18, true);
  let o = headerBytes + count * 22;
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
  // Fine flyaways are packed last. Both levels point to the same GPU
  // attributes and index buffer. A distant actor skips those triangles.
  let coarseCount = indexCount;
  while (coarseCount && raw8.array[mesh.index.array[coarseCount - 1] * 22 + 9] === 7)
    coarseCount -= 3;
  const distant = new T.BufferGeometry();
  for (const [name, attribute] of Object.entries(mesh.attributes))
    distant.setAttribute(name, attribute);
  distant.setIndex(mesh.index);
  distant.setDrawRange(0, coarseCount);
  distant.boundingSphere = mesh.boundingSphere;
  return { mesh, distant, bind, rate, tracks };
}

async function response(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('Missing dancer asset');
  return res;
}

export async function castData(shape, signal) {
  const bytes = await (await response(shape, signal)).arrayBuffer();
  if (new Uint8Array(bytes)[0] !== 31) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function castFiles(shape, cloth, signal) {
  const [data, blob] = await Promise.all([
    castData(shape, signal),
    response(cloth, signal).then((r) => r.blob()),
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
  const atlas = new T.Texture(image);
  atlas.flipY = false;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  return { data, atlas };
}

export async function loadCompany(signal) {
  const shape = new URL('./cast/company.bin', import.meta.url);
  const cloth = new URL('./cast/wardrobe.webp', import.meta.url);
  const files = await castFiles(shape, cloth, signal);
  if (!files) return;
  const { data, atlas } = files;
  let group;
  try {
    group = readCompany(data);
  } catch (error) {
    atlas.dispose();
    throw error;
  }
  return {
    ...group,
    atlas,
    dispose() {
      group.mesh.dispose();
      group.distant.dispose();
      atlas.dispose();
    },
  };
}

// Separate the track sampler from the costume, face and gesture rig.
// The crowd can reuse the same motion data with a much lighter mesh.
export function danceTrack(company, id) {
  const { size, clip } = company.tracks[id];
  const { rate, bind } = company;
  const rig = Array.from({ length: joints }, () => new T.Matrix4());
  const q = new T.Quaternion(),
    next = new T.Quaternion(),
    before = new T.Quaternion(),
    after = new T.Quaternion(),
    bindPoint = new T.Vector3(),
    anchor = new T.Vector3();
  const rest = rig.map((_, i) => new T.Vector3().fromArray(bind, 3 * i).multiplyScalar(scale));
  const parents = new Int8Array(joints).fill(-1);
  const lag = new Float32Array(joints);
  const upper = new T.Vector3(), forearm = new T.Vector3(), axis = new T.Vector3();
  const shoulderPoint = new T.Vector3(), elbowPoint = new T.Vector3();
  const bendRotation = new T.Quaternion(), bendMatrix = new T.Matrix4();
  for (let side = 0; side < 2; side++) {
    const clavicle = 10 + 13 * side;
    const tips = 32 + 5 * side;
    for (let i = clavicle + 1; i < clavicle + 9; i++) {
      parents[i] = Math.min(i - 1, clavicle + 3);
      lag[i] = Math.min(0.055, (i - clavicle - 1) * 0.023);
    }
    for (let i = 0; i < 5; i++) {
      parents[tips + i] = clavicle + 4 + i;
      lag[tips + i] = 0.055;
    }
  }
  function sample(t) {
    // Uniform cubic splines reconstruct continuous velocity at the nine
    // motion samples per beat. Keep antipodal quaternions on the same arc.
    const width = joints * stride;
    let a, b, lo, hi, l, r, v, w;
    let delay = -1;
    for (let i = 0; i < joints; i++, lo += stride, a += stride, b += stride, hi += stride) {
      if (lag[i] !== delay) {
        delay = lag[i];
        const frame = T.MathUtils.euclideanModulo((t - delay) * rate, size);
        const first = Math.floor(frame), fraction = frame - first;
        const offset = i * stride;
        a = first * width + offset;
        b = ((first + 1) % size) * width + offset;
        lo = ((first + size - 1) % size) * width + offset;
        hi = ((first + 2) % size) * width + offset;
        l = (1 - fraction) ** 3 / 6;
        r = fraction ** 3 / 6;
        v = (4 - 6 * fraction ** 2 + 3 * fraction ** 3) / 6;
        w = 1 - l - v - r;
      }
      before.fromArray(clip, lo);
      q.fromArray(clip, a);
      next.fromArray(clip, b);
      after.fromArray(clip, hi);
      const u = before.dot(q) < 0 ? -l : l;
      const s = next.dot(q) < 0 ? -w : w;
      const h = after.dot(q) < 0 ? -r : r;
      q.set(
        before.x * u + q.x * v + next.x * s + after.x * h,
        before.y * u + q.y * v + next.y * s + after.y * h,
        before.z * u + q.z * v + next.z * s + after.z * h,
        before.w * u + q.w * v + next.w * s + after.w * h
      ).normalize();
      bindPoint.copy(rest[i]).applyQuaternion(q);
      // Reconstruct the attachments from the parent transform. Independent
      // captured origins can pull several centimetres apart across a blend.
      if (parents[i] !== -1) anchor.copy(rest[i]).applyMatrix4(rig[parents[i]]);
      else
        anchor.set(
          (clip[lo + 4] * l + clip[a + 4] * v + clip[b + 4] * w + clip[hi + 4] * r) * scale,
          (clip[lo + 5] * l + clip[a + 5] * v + clip[b + 5] * w + clip[hi + 5] * r) * scale,
          (clip[lo + 6] * l + clip[a + 6] * v + clip[b + 6] * w + clip[hi + 6] * r) * scale
        );
      rig[i].makeRotationFromQuaternion(q).setPosition(anchor.sub(bindPoint));
    }
    // Soften the last part of flexion before the forearm can enter the bicep.
    // Rotate the whole distal chain around the elbow to retain finger motion.
    for (let start = 11; start <= 24; start += 13) {
      shoulderPoint.copy(rest[start]).applyMatrix4(rig[start]);
      elbowPoint.copy(rest[start + 1]).applyMatrix4(rig[start + 1]);
      anchor.copy(rest[start + 2]).applyMatrix4(rig[start + 2]);
      upper.subVectors(elbowPoint, shoulderPoint).normalize();
      forearm.subVectors(anchor, elbowPoint).normalize();
      const softLimit = 2.08;
      const cosine = upper.dot(forearm);
      if (cosine >= Math.cos(softLimit)) continue;
      const bend = Math.acos(T.MathUtils.clamp(cosine, -1, 1));
      const excess = bend - softLimit;
      axis.crossVectors(upper, forearm);
      if (axis.lengthSq() < 1e-8) continue;
      bendRotation.setFromAxisAngle(axis.normalize(), 0.40 * Math.tanh(excess / 0.40) - excess);
      anchor.copy(elbowPoint).applyQuaternion(bendRotation).negate().add(elbowPoint);
      bendMatrix.makeRotationFromQuaternion(bendRotation).setPosition(anchor);
      for (let i = start + 1; i < start + 8; i++) rig[i].premultiply(bendMatrix);
      const tip = start === 11 ? 32 : 37;
      for (let i = tip; i < tip + 5; i++) rig[i].premultiply(bendMatrix);
    }
  }
  return { rig, sample };
}

// Wardrobe is independent of the motion take. A guest can wear any of
// the train outfits while still facing a partner or sitting at the bar.
export function costume(id, company, light, rig, colourway = 0) {
  const hair = hairGuides(id);
  const face = expression(id);
  const uniforms = {
    ...light,
    rig: { value: rig },
    portrait: { value: id },
    colourway: { value: colourway },
    stageKey: { value: new T.Vector3() },
    pupils: { value: face.pupils },
    lipFit: { value: face.lipFit },
    profile: { value: face.profile },
    atlas: { value: company.atlas },
    hairMid: { value: hair.mid },
    hairEnd: { value: hair.end },
    breath: { value: new T.Vector2() },
    eyes: { value: face.eyes },
    mouth: { value: face.mouth },
    motion: { value: new T.Vector4() },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: costumeVertex,
    fragmentShader: costumeFragment,
    side: T.DoubleSide,
  });
  const [, height, width] = programs[id];
  return { material, uniforms, hair, face, height, width };
}

export function dancer(id, company, light) {
  const [offset, , , swing, weight] = programs[id];
  const { rig, sample } = danceTrack(company, id);
  const { bind } = company;
  const { material, uniforms, hair, face, height, width } = costume(id, company, light, rig);
  const body = carriageMotion(id, bind, rig);
  const score = roofDance(id, company.tracks[id].size / company.rate, width);
  const movement = danceRig(bind);
  const mesh = new T.Mesh(company.mesh, material);
  mesh.name = 'Roof dancer ' + (id + 1);
  mesh.scale.set(width, height, 1);
  const feet = [new T.Vector3(), new T.Vector3()];
  const centre = new T.Vector3();
  const gesture = handGesture(id, mesh, bind, rig);
  const roll = forearmRoll(bind);
  function update(
    beat,
    energy,
    accent,
    heading,
    attention = 0,
    distance = 0,
    bearing = heading,
    elevation = 0,
    mood = undefined
  ) {
    mesh.geometry = distance > 21 ? company.distant : company.mesh;
    const t = beat + offset - swing * Math.sin(Math.PI * beat) ** 2;
    sample(t);
    const pose = mood ? score(beat, energy, mood) : score(beat, energy);
    movement.step(rig, pose);
    const phase = t * Math.PI * 2;
    const breathe = Math.sin(t * 0.79 + id);
    uniforms.motion.value.set(phase, energy, accent * weight, breathe);
    const time = light.time?.value ?? 0;
    body(time, t, energy, attention * (0.5 + 0.5 * Math.cos(pose.heading)));
    movement.gesture(rig, pose, beat, id, id === 6);
    const head = rig[5].elements;
    mesh.rotation.y = heading + 0.12 * Math.cos(id) + pose.heading;
    // Express the camera direction in the dancer's rotating head frame.
    // The eyes can meet the lens briefly without making the body follow it.
    const delta = mesh.rotation.y - bearing;
    const yaw = Math.atan2(head[8], head[10]) + delta;
    face.update(time, energy, attention, yaw, head[9] - elevation);
    const bend = accent * weight * 0.013 + (0.45 + 0.55 * energy) * 0.008 * Math.cos(phase - 0.33);
    hair.update(time, mesh.quaternion, rig, distance);
    gesture.update(time, distance, bend, 0.003 * breathe);
    roll(rig);
    centre
      .set(0, 1.08, -0.01)
      .applyMatrix4(rig[1])
      .multiply(mesh.scale)
      .applyQuaternion(mesh.quaternion);
    for (let i = 0; i < 2; i++) {
      const bone = 8 + i * 13;
      feet[i].fromArray(bind, bone * 3).multiplyScalar(scale);
      feet[i].z += 0.057;
      feet[i].applyMatrix4(rig[bone]).multiply(mesh.scale).applyQuaternion(mesh.quaternion);
    }
  }
  return {
    mesh,
    rig,
    feet,
    centre,
    update,
    dispose() {
      gesture.dispose();
      material.dispose();
    },
  };
}
