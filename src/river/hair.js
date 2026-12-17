import { Quaternion, Vector3 } from 'three';

// Four guides, left and right on each side of the shoulders. Simulate in
// carriage space, so turning the dancer also swings the ends of the hair.
export function hairGuides(id) {
  function spring() {
    return { position: new Vector3(), velocity: new Vector3(), previous: new Vector3() };
  }
  const guides = Array.from({ length: 4 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      anchor: new Vector3(side * 0.111, 1.438, i < 2 ? -0.164 : 0.079),
      end: new Vector3(side * 0.133, 1.275, i < 2 ? -0.18 : 0.139),
      rate: (id === 4 || id === 2 ? 1.22 : 1) * (1 + 0.075 * Math.cos(id + 1.8 * i)),
      middle: spring(),
      tip: spring(),
    };
  });
  const mid = guides.map(() => new Vector3()),
    end = guides.map(() => new Vector3());
  const inverse = new Quaternion();
  const head = new Vector3(),
    target = new Vector3(),
    force = new Vector3(),
    lag = new Vector3();
  let last = -Infinity;

  function follow(node, goal, rate, dt, limit, result) {
    const { velocity, position, previous } = node;
    if (dt < 0 || dt > 0.2) {
      position.copy(goal);
      velocity.setScalar(0);
    } else if (dt > 0) {
      // Interpolate the moving target during substeps, even on a slow phone.
      const steps = Math.ceil(dt * 120);
      const h = dt / steps;
      for (let k = 1; k <= steps; k++) {
        force.lerpVectors(previous, goal, k / steps).sub(position);
        velocity.addScaledVector(force, h * rate * rate).multiplyScalar(Math.exp(-1.36 * rate * h));
        position.addScaledVector(velocity, h);
      }
    }
    previous.copy(goal);
    result.subVectors(position, goal).clampLength(0, limit);
    position.addVectors(goal, result);
  }

  function update(time, rotation, rig, distance) {
    const dt = time - last;
    if (distance > 32) {
      if (Number.isFinite(last))
        for (let i = 0; i < 4; i++) {
          mid[i].setScalar(0);
          end[i].setScalar(0);
        }
      last = -Infinity;
      return;
    }
    last = time;
    inverse.copy(rotation).invert();
    for (let i = 0; i < guides.length; i++) {
      const guide = guides[i];
      head.copy(guide.anchor).applyMatrix4(rig[5]);
      target.copy(guide.anchor).applyMatrix4(rig[3]).lerp(head, 0.68).applyQuaternion(rotation);
      follow(guide.middle, target, 37 * guide.rate, dt, 0.065, lag);
      mid[i].copy(lag).applyQuaternion(inverse);
      target
        .copy(guide.end)
        .applyMatrix4(rig[3])
        .applyQuaternion(rotation)
        .addScaledVector(lag, 0.67);
      follow(guide.tip, target, 22 * guide.rate, dt, 0.101, end[i]);
      end[i].addScaledVector(lag, 0.67).clampLength(0, 0.123).applyQuaternion(inverse);
    }
  }
  return { mid, end, update };
}
