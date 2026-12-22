import { Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { costume } from './company.js';
import { soleY } from './passengerSole.js';

// Convert the train's bind-space joints to the local frames of the existing
// passenger animation. The route, grip, foot contacts and poses stay intact.
export function passengerFit(bind) {
  const rest = Array.from({ length: 42 }, (_, i) =>
    new Vector3().fromArray(bind, 3 * i).multiplyScalar(0.0001));
  const links = [];
  const up = new Vector3(0, 1, 0);
  function attach(first, last, source, matrix) {
    // The clavicles share the torso transform, and fingertip indices
    // are stored separately from the other bones of each hand.
    let link = links.find(l => l.source === source && l.matrix === matrix);
    if (!link) {
      link = { source, matrix, joints: [] };
      links.push(link);
    }
    for (let i = first; i <= last; i++) link.joints.push(i);
  }
  function align(at, to, length) {
    const axis = to.clone().sub(at);
    const scale = length / axis.length();
    const turn = new Quaternion().setFromUnitVectors(axis.normalize(), up.clone().negate());
    return new Matrix4().makeScale(1, scale, 1)
      .multiply(new Matrix4().makeRotationFromQuaternion(turn))
      .multiply(new Matrix4().makeTranslation(-at.x, -at.y, -at.z));
  }
  const trunk = new Matrix4().makeScale(1, 1.02, 1);
  // Pitch the original shoulder line forward to the walking rig's sockets.
  trunk.elements[6] = 0.145;
  trunk.multiply(new Matrix4().makeTranslation(0, -rest[0].y, 0));
  attach(0, 0, 0, trunk);
  attach(1, 3, 1, trunk);
  attach(4, 5, 2, new Matrix4().makeTranslation(0, -0.679, -0.02).multiply(trunk));
  for (let side = 0; side < 2; side++) {
    const hip = 6 + 13 * side;
    const arm = hip + 5;
    const target = side ? 4 : 10;
    attach(hip, hip, target + 3, align(rest[hip], rest[hip + 1], 0.448));
    attach(hip + 1, hip + 1, target + 4, align(rest[hip + 1], rest[hip + 2], 0.434));
    const ankle = rest[hip + 2];
    const shoe = new Matrix4().makeScale(1, -soleY / ankle.y, 1)
      .multiply(new Matrix4().makeTranslation(-ankle.x, -ankle.y, -ankle.z));
    attach(hip + 2, hip + 3, target + 5, shoe);
    attach(arm - 1, arm - 1, 1, trunk);
    attach(arm, arm, target, align(rest[arm], rest[arm + 1], 0.32));
    attach(arm + 1, arm + 1, target + 1, align(rest[arm + 1], rest[arm + 2], 0.264));
    const wrist = rest[arm + 2], middle = rest[arm + 5];
    const hand = align(wrist, middle, middle.distanceTo(wrist));
    attach(arm + 2, arm + 7, target + 2, hand);
    attach(32 + 5 * side, 36 + 5 * side, target + 2, hand);
  }
  return (source, rig) => {
    for (const { source: from, matrix, joints } of links) {
      const joint = rig[joints[0]].multiplyMatrices(source[from], matrix);
      for (let i = 1; i < joints.length; i++) rig[joints[i]].copy(joint);
    }
  };
}

export function passengerCostume(actor, person, light, wardrobe, fit) {
  const { company } = wardrobe;
  const rig = Array.from({ length: 42 }, () => new Matrix4());
  const id = (person.id + 3 * person.style) % 7;
  const look = costume(id, company, light, rig, person.id % 5);
  const body = new Mesh(company.mesh, look.material);
  body.name = 'Promenade costume ' + id;
  actor.mesh.material.visible = false;
  actor.mesh.add(body);
  return {
    update(time, beat, energy, distance) {
      fit(actor.rig, rig);
      body.geometry = wardrobe.geometry(distance);
      look.face.update(time + person.id, energy, 0, 0, 0);
      look.hair.update(time, actor.mesh.quaternion, rig, distance);
      look.uniforms.motion.value.set(beat * 2 * Math.PI, energy, 0, Math.sin(time * 1.5 + id));
    },
    dispose() {
      body.removeFromParent();
      look.material.dispose();
    },
  };
}
