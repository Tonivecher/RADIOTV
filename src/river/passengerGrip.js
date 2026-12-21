import { Matrix4, Quaternion, Vector3 } from 'three';

// Proximal and distal directions, followed by the base offset. The short
// little finger seats closer to the edge, and the thumb closes onto the screen.
const fit = [
  [[-1, -0.212, -0.080], [-0.259, -1, -0.118], [-0.010, -0.0010, -0.0006]],
  [[-1, -0.095, 0.095], [0.077, -1, 0], [-0.0068, 0.0009, 0]],
  [[-1, 0.034, -0.038], [-0.026, -1, 0], [-0.0019, 0.0021, -0.0004]],
  [[-1, -0.198, 0.216], [-0.399, -1, -0.300], [0, 0.0012, 0.0030]],
  [[-0.257, -1, 0.002], [0.089, -1, -0.380], [-0.0008, -0.0044, 0]],
];

export function passengerGrip() {
  // Bind-space hinges of the performer's right hand. The four fingers
  // bend over the short edge onto the rear face. The thumb stays in front.
  const hinges = [0.046, 0.059, 0.065, 0.057, 0.048].map((length, i) => {
    const thumb = i === 4;
    const rest = new Vector3(0, -1, thumb ? 0.88 : (i - 1.5) * 0.09).normalize();
    const root = new Vector3(0, thumb ? -0.054 : -0.089, thumb ? 0.034 : (i - 1.5) * 0.041 / 2);
    const [proximal, distal, offset] = fit[i].map(values => new Vector3(...values));
    return { rest, root, middle: root.clone().addScaledVector(rest, 0.52 * length), proximal, distal, offset };
  });
  const base = new Matrix4(), tip = new Matrix4(), rotation = new Quaternion();
  const direction = new Vector3(), pivot = new Vector3(), offset = new Vector3();
  return (digits, wrist, pressure) => {
    const slack = 1 - pressure;
    for (let i = 0; i < hinges.length; i++) {
      const joint = hinges[i];
      const { rest, root, middle } = joint;
      const thumb = i === 4;
      direction.copy(joint.proximal).y += 0.027 * slack;
      rotation.setFromUnitVectors(rest, direction.normalize());
      base.makeRotationFromQuaternion(rotation).setPosition(offset.copy(root).add(joint.offset)
        .sub(pivot.copy(root).applyQuaternion(rotation)));
      direction.copy(joint.distal).x += (thumb ? 0.036 : -0.061) * slack;
      rotation.setFromUnitVectors(rest, direction.normalize());
      tip.makeRotationFromQuaternion(rotation).setPosition(offset.copy(middle).applyMatrix4(base)
        .sub(pivot.copy(middle).applyQuaternion(rotation)));
      digits[10 + 2 * i].multiplyMatrices(wrist, base);
      digits[11 + 2 * i].multiplyMatrices(wrist, tip);
    }
  };
}
