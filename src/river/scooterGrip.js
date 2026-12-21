import { Matrix4, Quaternion, Vector3 } from 'three';

export function gripEnds(side) {
  return [[side * .23, .012, 0], [side * .385, .025, -.031]];
}

// Each hand is authored in the moving bar's frame. The performer mesh uses
// -Y along the fingers and +Z towards the thumb on both hands.
export function scooterGrip(side) {
  const [inner, outer] = gripEnds(side).map(point => new Vector3(...point));
  const thumbward = inner.clone().sub(outer).normalize();
  const forward = new Vector3(0, 1, 0).cross(thumbward).multiplyScalar(side).normalize();
  const top = thumbward.clone().cross(forward).multiplyScalar(side);
  const direction = forward.clone().addScaledVector(top, .05).normalize();
  const back = direction.clone().negate();
  const palm = new Matrix4().makeBasis(back.clone().cross(thumbward), back, thumbward)
    .setPosition(inner.lerp(outer, .55).addScaledVector(top, .036)
      .addScaledVector(forward, .004).addScaledVector(direction, -.076));
  const down = new Vector3(0, -1, 0);
  const inside = new Vector3(-side, 0, 0);
  const digits = [];
  function pivot(rotation, joint, target) {
    return new Matrix4().makeRotationFromQuaternion(rotation)
      .setPosition(target.clone().sub(joint.clone().applyQuaternion(rotation)));
  }
  for (const [i, length] of [.046, .059, .065, .057, .048].entries()) {
    const thumb = i === 4;
    const root = new Vector3(0, thumb ? -.054 : -.089, thumb ? .034 : (i - 1.5) * .041 / 2);
    const rest = new Vector3(0, -1, thumb ? .88 : (i - 1.5) * .09).normalize();
    const middle = root.clone().addScaledVector(rest, .52 * length);
    const proximal = new Vector3().copy(down).multiplyScalar(thumb ? -.92 : 1)
      .addScaledVector(inside, thumb ? .12 : [.36, .51, .62, .49][i]);
    const distal = new Vector3().copy(down).multiplyScalar(thumb ? -.18 : -.45)
      .addScaledVector(inside, thumb ? .97 : .89);
    proximal.z = thumb ? .38 : rest.z * .43;
    distal.z = thumb ? -.23 : rest.z * .24;
    const base = pivot(new Quaternion().setFromUnitVectors(rest, proximal.normalize()), root,
      thumb ? root.clone().addScaledVector(inside, -.011) : root);
    const tip = pivot(new Quaternion().setFromUnitVectors(rest, distal.normalize()), middle,
      middle.clone().applyMatrix4(base));
    digits.push(base, tip);
  }
  return { palm, digits };
}

// Raise the palm pad over the rubber while blending back to the existing
// wrist and knuckle rings. The same mesh still supplies the sleeve and skin.
export function shapeScooterPalms(geometry) {
  const { position, joint, armSurface } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    if (!armSurface.getX(i)) continue;
    const y = position.getY(i) + .584;
    if (y < -.089001 || y >= -.023) continue;
    const side = joint.getX(i) === 4 ? -1 : 1;
    const pad = .016 * Math.sin(Math.PI * (y + .089) / .066) ** 2;
    const knuckles = .005 * Math.max(0, 1 - (y + .089) / .025);
    const lift = pad + knuckles;
    position.setX(i, position.getX(i) + side * lift);
  }
  geometry.computeVertexNormals();
}
