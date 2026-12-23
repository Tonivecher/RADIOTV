import { BufferAttribute, BufferGeometry, DoubleSide, LOD, Matrix4, Mesh, Quaternion,
  ShaderMaterial, Sphere, Vector3, Vector4 } from 'three';
import { guestGaze } from './expression.js';
import { castFiles } from './company.js';
import { nightVertex, nightFragment } from './nightMaterial.js';
import { shoeProfile } from './passengerSole.js';

// Eight MakeHuman outfits, one atlas, two index buffers per body. Both
// resolutions share the same vertices, skin weights and joint transforms.
export function readNightCast(data) {
  const view = new DataView(data);
  if (view.getUint32(0, true) !== 0x3154434e) throw Error('Bad ensemble header');
  const bytes = view.getUint32(4, true);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, bytes)));
  let cursor = 8 + Math.ceil(bytes / 4) * 4;
  if (info.length !== 8) throw Error('Incomplete ensemble');
  const cast = info.map(({ bones, eye, sole, count, near, far }) => {
    if (bones.length !== 20 || count > 65535 || !near || !far || near % 3 || far % 3)
      throw Error('Invalid ensemble mesh');
    const attributes = {};
    function unpack(name, dimensions, offset, Type, normalized = false) {
      const values = new Type(count * dimensions);
      const source = new Type(data, cursor, count * 28 / Type.BYTES_PER_ELEMENT);
      for (let i = 0, to = 0; i < count; i++) {
        const from = (i * 28 + offset) / Type.BYTES_PER_ELEMENT;
        for (let j = 0; j < dimensions; j++) values[to++] = source[from + j];
      }
      attributes[name] = new BufferAttribute(values, dimensions, normalized);
    }
    unpack('position', 3, 0, Int16Array);
    unpack('normal', 3, 6, Int8Array, true);
    unpack('panel', 1, 9, Uint8Array);
    unpack('uv', 2, 10, Int16Array);
    unpack('joints', 4, 14, Uint8Array);
    unpack('weights', 4, 18, Uint8Array, true);
    unpack('armUV', 3, 22, Int16Array);
    cursor += count * 28;
    const levels = [near, far].map((size) => {
      const geo = new BufferGeometry();
      for (const [name, attr] of Object.entries(attributes)) geo.setAttribute(name, attr);
      geo.setIndex(new BufferAttribute(new Uint16Array(data, cursor, size), 1));
      cursor += 2 * size;
      geo.boundingSphere = new Sphere(new Vector3(0, 1, 0), 1.55);
      return geo;
    });
    return { levels, bones: bones.map((p) => new Vector3(...p)), eye: new Vector3(...eye), sole };
  });
  if (cursor !== data.byteLength) throw Error('Unexpected ensemble payload');
  return cast;
}

// Captured rigs contain inverse bind transforms. The 16-joint action rigs
// instead locate each bone at its joint with -Y down the limb. Fit the
// source skeleton once, leaving the IK, board, phone and grips in charge.
export function fitNightCast(model, bind, role) {
  const { bones, eye, sole } = model;
  const pelvis = bones[0];
  const rest = (j) => new Vector3().fromArray(bind, j * 3).multiplyScalar(0.0001);
  const targets = [];
  function bone(i, joint, anchor, origin, scale, rotation = new Quaternion()) {
    const fit = new Matrix4().compose(anchor, rotation, scale);
    fit.multiply(new Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
    targets[i] = { joint, fit };
  }
  const down = new Vector3(0, -1, 0);
  const centre = bind ? rest(0) : new Vector3();
  const sy = (bind ? rest(11).y - centre.y : 0.467) / (bones[7].y - pelvis.y);
  const sx = (bind ? rest(11).x : role === 'rider' ? 0.187 : 0.18) / bones[7].x;
  const size = new Vector3(sx, sy, sy);
  for (const i of [0, 1, 2, 3, 4, 6, 13]) {
    const joint = bind ? Math.min(i, 3) : Math.min(i, 1);
    bone(i, joint, centre, pelvis, size);
  }
  const head = bind ? rest(5).add(new Vector3(0, 0.069, 0.099)) : new Vector3(0, 0.01, 0.095);
  const headScale = role === 'skater' ? 0.98 : sy;
  bone(5, bind ? 5 : 2, head, eye, new Vector3().setScalar(headScale));
  for (let side = 0; side < 2; side++) {
    const start = 7 + 7 * side;
    const arm = bind ? 11 + 13 * side : 10 - 6 * side;
    const leg = bind ? 6 + 13 * side : arm + 3;
    for (const [i, joint, length] of [[start, arm, 0.32], [start + 1, arm + 1, 0.264],
      [start + 3, leg, 0.448], [start + 4, leg + 1, 0.434]]) {
      const source = bones[i + 1].clone().sub(bones[i]);
      const dest = bind ? rest(joint + 1).sub(rest(joint)) : down.clone().multiplyScalar(length);
      const k = dest.length() / source.length();
      const direction = source.normalize();
      const rotation = new Quaternion().setFromUnitVectors(direction, dest.normalize());
      // Scale only along the limb so a long forearm does not inflate its cuff.
      const fit = new Matrix4().makeRotationFromQuaternion(rotation);
      const stretch = new Matrix4();
      for (let j = 0; j < 3; j++) for (let l = 0; l < 3; l++)
        stretch.elements[4 * j + l] += (k / sy - 1) * direction.getComponent(j) * direction.getComponent(l);
      fit.multiply(stretch).scale(new Vector3().setScalar(sy));
      fit.setPosition(bones[i].clone().applyMatrix4(fit).negate().add(bind ? rest(joint) : centre));
      targets[i] = { joint, fit };
    }
    const wrist = arm + 2;
    const forward = bind ? rest(wrist + 3).sub(rest(wrist)).normalize() : down;
    const hand = bones[start + 2];
    const q = new Quaternion().setFromUnitVectors(hand.clone().sub(bones[start + 1]).normalize(), forward);
    // Both menswear meshes were posed with curled fingers reaching across
    // the body. Roll the free palm back below the wrist, clear of the thigh.
    // The right hand carrying the phone keeps its fitted grip.
    if (!bind && (role === 'passenger' || (role === 'photographer' && side === 1))) {
      q.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), side ? -0.5 : 0.5));
    }
    bone(start + 2, wrist, bind ? rest(wrist) : centre, hand, new Vector3().setScalar(sy), q);
    const ankle = leg + 2;
    const foot = bones[start + 5];
    const heel = bind ? rest(ankle) : centre;
    bone(start + 5, ankle, heel, foot, new Vector3(sy, (bind ? heel.y : 0.084) / (foot.y - sole), sy));
    if (!bind && (role === 'passenger' || role === 'photographer')) {
      const shoe = targets[start + 5], geometry = model.levels[0];
      shoe.support = shoeProfile(geometry, shoe.fit, side ? -1 : 1, 1 / 16000, geometry.attributes.panel, 5);
    }
  }
  return targets;
}

let shared;
function load() {
  const controller = new AbortController();
  const entry = { users: 0, controller };
  entry.ready = castFiles(
    new URL('./cast/night.bin', import.meta.url),
    new URL('./cast/night.webp', import.meta.url),
    controller.signal
  ).then((files) => {
    if (!files) return;
    if (controller.signal.aborted) return files.atlas.dispose();
    entry.atlas = files.atlas;
    entry.models = readNightCast(files.data);
    return entry.models;
  }).catch((error) => {
    if (!controller.signal.aborted) console.warn('Using the lightweight cast', error);
  });
  return entry;
}

export function dressGuest(mesh, rig, look, role, bind, variation = 0) {
  if (typeof window === 'undefined' || typeof DecompressionStream === 'undefined') return;
  const entry = shared ??= load();
  const original = mesh.material;
  entry.users++;
  let disposed = false, lod, fabric;
  original.addEventListener('dispose', function release() {
    original.removeEventListener('dispose', release);
    disposed = true;
    lod?.removeFromParent();
    fabric?.dispose();
    if (--entry.users === 0) {
      entry.controller.abort();
      entry.models?.forEach((m) => m.levels.forEach((g) => g.dispose()));
      entry.atlas?.dispose();
      shared = undefined;
    }
  });
  entry.ready.then((cast) => {
    if (!cast || disposed) return;
    const model = cast[look];
    const target = fitNightCast(model, bind, role);
    const bones = target.map(() => new Matrix4());
    const eyes = new Vector4(0, 0, 0, 0);
    const onDeck = !!bind || role === 'passenger' || role === 'photographer';
    const gaze = onDeck && (look === 3 || look === 4) ? guestGaze(mesh.name) : null;
    fabric = new ShaderMaterial({
      vertexShader: nightVertex, fragmentShader: nightFragment, side: DoubleSide,
      uniforms: {
        ...original.uniforms,
        jointsWorld: { value: bones }, look: { value: look }, atlas: { value: entry.atlas },
        colourway: { value: variation }, unitSize: { value: model.bones[7].y / 1.27 },
        onDeck: { value: onDeck }, guestEyes: { value: eyes },
        arrival: original.uniforms.arrival ?? { value: 1 },
      },
    });
    lod = new LOD();
    lod.name = 'Night cast ' + look;
    const head = new Vector3(), eye = new Vector3();
    const update = (renderer, scene, camera) => {
      for (let i = 0; i < target.length; i++) {
        const { joint, fit, support } = target[i];
        bones[i].multiplyMatrices(rig[joint], fit);
        if (support) bones[i].elements[13] += support(rig[joint]);
      }
      if (gaze) {
        head.copy(model.eye).applyMatrix4(bones[5]).applyMatrix4(mesh.matrixWorld);
        eye.setFromMatrixPosition(camera.matrixWorld);
        gaze(original.uniforms.time.value, head.distanceToSquared(eye), eyes);
      }
    };
    for (const [level, geometry] of model.levels.entries()) {
      const body = new Mesh(geometry, fabric);
      body.onBeforeRender = update;
      lod.addLevel(body, level ? 23 : 0, 0.09);
    }
    mesh.add(lod);
    original.visible = false;
  });
}
