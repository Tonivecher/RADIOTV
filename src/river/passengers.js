import * as T from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { performer } from './performer.js';
import { passengerCostume, passengerFit } from './passengerCostume.js';
import { passengerWalk } from './passengerNavigation.js';
import { passengerPoser } from './passengerPose.js';
import { passengerPhone } from './passengerPhone.js';
import { passengerGrip } from './passengerGrip.js';
import { passengerShadows } from './passengerShadows.js';
import { boardingPause, foredeckGuest, passengerReactions, photoVisit } from './passengerReactions.js';
import { voyagePeriod } from './voyage.js';
import { deckActivities, socialGuests } from './socialDeck.js';

function distantGeometry(geometry) {
  const { position, normal, joint, armSurface, digitSkin } = geometry.attributes;
  const weights = [0.24, 0.24, 0.24, 0.6, 0.7, 0.3];
  const attributes = new Float32Array(position.count * weights.length);
  for (let i = 0, j = 0; i < position.count; i++) {
    attributes[j++] = normal.getX(i);
    attributes[j++] = normal.getY(i);
    attributes[j++] = normal.getZ(i);
    attributes[j++] = joint.getX(i);
    attributes[j++] = armSurface.getX(i);
    attributes[j++] = digitSkin.getX(i) > 0 ? 1 : 0;
  }
  const indices = geometry.index.array;
  const target = 3 * Math.floor(indices.length * 0.44 / 3);
  const [simplified] = MeshoptSimplifier.simplifyWithAttributes(indices, position.array, 3,
    attributes, weights.length, weights, null, target, 0.09);
  const far = new T.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) far.setAttribute(name, attribute);
  far.setIndex(new T.BufferAttribute(simplified, 1));
  far.boundingSphere = geometry.boundingSphere.clone();
  return far;
}

export function passengers(parent, light) {
  const root = new T.Group();
  root.name = 'Walking passengers';
  const socialGroup = new T.Group();
  socialGroup.name = 'Social guests';
  parent.add(root, socialGroup);
  const walk = passengerWalk(voyagePeriod, true, { boardingPause, foredeckId: foredeckGuest.id });
  const activities = deckActivities(voyagePeriod);
  const reactions = passengerReactions();
  const pose = passengerPoser();
  const grip = passengerGrip();
  const wardrobe = new Map(), camera = new T.Vector3();
  const lighting = { ...light, energy: { value: 0 }, arrival: { value: 1 } };
  let closed = false, fit;
  const walkers = [...walk.agents];
  walkers.splice(foredeckGuest.id, 0, foredeckGuest);
  const people = [...walkers, ...socialGuests];
  const figures = people.map((person) => {
    const shared = wardrobe.get(person.style);
    const feminine = [1, 3, 4, 6].includes(person.style);
    const actor = performer(person.style, lighting, {
      sharedGeometry: shared?.near, look: feminine ? undefined : 3 + person.id % 2,
      activity: person === foredeckGuest ? 'photographer' : 'passenger',
    });
    const costume = shared ?? { near: actor.mesh.geometry, far: null };
    if (!shared) wardrobe.set(person.style, costume);
    actor.update(0, 0, 0, 0);
    const digits = actor.mesh.material.uniforms.digitRig.value;
    const curl = digits.map((finger, i) => actor.rig[6 + 6 * Math.floor(i / 10)].clone().invert().multiply(finger));
    const social = !!person.name;
    actor.mesh.name = person.name ?? ('Walking passenger ' + (person.id + 1));
    actor.mesh.scale.setScalar(person.scale);
    (social ? socialGroup : root).add(actor.mesh);
    const phone = person === foredeckGuest ? passengerPhone() : null;
    if (phone) actor.mesh.add(phone.mesh);
    return { actor, digits, curl, costume, person, social, phone, feminine, state: {} };
  });
  if (MeshoptSimplifier.supported) MeshoptSimplifier.ready.then(() => {
    if (closed) return;
    for (const costume of wardrobe.values()) costume.far = distantGeometry(costume.near);
  }).catch(() => {
    // Keep the full meshes on WebGL clients where the optional WASM LOD fails.
  });
  const shadows = passengerShadows(parent, root, light, people);
  const finger = new T.Matrix4(), open = new T.Quaternion(), closedFinger = new T.Quaternion();
  const relaxed = new T.Vector3(), relaxedScale = new T.Vector3(1, 1, 1);

  function poseHand(digits, curl, first, wrist, amount) {
    for (let i = first; i < first + 10; i++) {
      let shape = curl[i];
      if (amount > 0) {
        // Recover the finger's hinge translation while opening the
        // joint, then parent it back onto the animated wrist.
        closedFinger.setFromRotationMatrix(shape);
        open.identity().slerp(closedFinger, 1 - amount);
        relaxed.setFromMatrixPosition(shape).multiplyScalar(1 - amount);
        shape = finger.compose(relaxed, open, relaxedScale);
      }
      digits[i].multiplyMatrices(wrist, shape);
    }
  }

  return {
    update(time, cameraX, cameraY, cameraZ, inView, radio, outfits) {
      if (closed) return;
      root.visible = socialGroup.visible = inView;
      shadows.begin();
      if (!inView) {
        shadows.flush();
        return;
      }
      camera.set(cameraX, cameraY, cameraZ);
      parent.worldToLocal(camera);
      const localTime = walk.at(time);
      const beat = radio?.beat ?? time * 2;
      const energy = Math.min(1, 0.71 * (radio?.bass || 0) + 0.41 * (radio?.mid || 0));
      if (outfits && !fit) {
        fit = passengerFit(outfits.company.bind, outfits.company.mesh);
        for (const f of figures)
          if (f.feminine) f.dress = passengerCostume(f.actor, f.person, lighting, outfits, fit);
      }
      for (const { actor, digits, curl, costume, person, social, phone, state, dress } of figures) {
        let contact = walk;
        if (phone) {
          reactions.visit(time, state);
          contact = photoVisit;
        } else if (social) {
          activities.sample(person, time, state, beat, energy);
          contact = activities;
        } else {
          walk.sample(person, localTime, state);
          state.yaw += state.turn;
          reactions.wave(person, time, state);
        }
        const mesh = actor.mesh;
        mesh.position.set(state.x, state.y, state.z);
        const distance = mesh.position.distanceTo(camera);
        mesh.visible = distance < 106;
        if (!mesh.visible) continue;
        mesh.rotation.y = state.yaw;
        const detailed = distance < 54;
        // A little hysteresis avoids switching twice as the liner rolls.
        const near = mesh.geometry === costume.near ? detailed : distance < 50;
        mesh.geometry = near || !costume.far ? costume.near : costume.far;
        pose(actor.rig, contact, person, state, social || phone ? time : localTime);
        const hand = social && Math.abs(state.wristRelease) > Math.abs(state.hand)
          ? state.wristRelease : state.hand;
        dress?.update(time, beat, energy, distance, Math.sign(hand || 0) * (state.open || 0));
        if (phone) {
          const wrist = actor.rig[12];
          phone.update(wrist);
          grip(digits, wrist, state.phonePressure);
        }
        // The costume skins its own fingers from the wrists. Only the
        // procedural material reads digitRig, including while assets load.
        if (mesh.material.visible) {
          poseHand(digits, curl, 0, actor.rig[6], hand < 0 ? state.open : 0);
          if (!phone) poseHand(digits, curl, 10, actor.rig[12], hand > 0 ? state.open : 0);
        }
        shadows.cast(actor, person, distance);
      }
      shadows.flush();
    },
    dispose() {
      if (closed) return;
      closed = true;
      root.removeFromParent();
      socialGroup.removeFromParent();
      for (const { actor, phone, dress } of figures) {
        dress?.dispose();
        phone?.dispose();
        actor.mesh.material.dispose();
      }
      for (const { near, far } of wardrobe.values()) {
        far?.dispose();
        near.dispose();
      }
      shadows.dispose();
    },
  };
}
