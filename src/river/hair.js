import { Quaternion, Vector3 } from 'three';

const stopDistance = 32;
const fadeDistance = 26;

function spring() {
  return { position: new Vector3(), velocity: new Vector3(), previous: new Vector3() };
}

// Four pairs of guides, on either side of the chest and back. Follow their
// targets in carriage space, then return offsets in the dancer's mesh space.
export function hairGuides(id) {
  const guides = Array.from({ length: 4 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const front = i >= 2;
    return {
      anchor: new Vector3(side * 0.111, 1.438, front ? 0.079 : -0.164),
      end: new Vector3(side * 0.133, 1.275, front ? 0.139 : -0.18),
      rate: (id === 4 || id === 2 ? 1.22 : 1) * (1 + 0.075 * Math.cos(id + 1.8 * i)),
      middle: spring(),
      tip: spring(),
    };
  });
  const mid = guides.map(() => new Vector3());
  const end = guides.map(() => new Vector3());
  const inverse = new Quaternion();
  const head = new Vector3();
  const target = new Vector3();
  const speed = new Vector3();
  const error = new Vector3();
  const slope = new Vector3();
  let last = -Infinity;

  function follow(node, goal, rate, dt, limit, result) {
    const { velocity, position, previous } = node;
    if (dt < 0 || dt > 0.2) {
      position.copy(goal);
      velocity.setScalar(0);
    } else if (dt > 1e-6) {
      // Exact critically damped step for a target moving linearly over dt.
      speed.subVectors(goal, previous).divideScalar(dt);
      error.subVectors(position, previous).addScaledVector(speed, 2 / rate);
      slope.subVectors(velocity, speed).addScaledVector(error, rate);
      const decay = Math.exp(-rate * dt);
      position.copy(goal).addScaledVector(speed, -2 / rate)
        .addScaledVector(error, decay).addScaledVector(slope, dt * decay);
      velocity.copy(speed).addScaledVector(slope, (1 - rate * dt) * decay)
        .addScaledVector(error, -rate * decay);
    }
    previous.copy(goal);
    result.subVectors(position, goal);
    // Saturate the rendered offset without clipping the spring's velocity.
    result.multiplyScalar(1 / Math.sqrt(1 + result.lengthSq() / (limit * limit)));
  }

  function update(time, rotation, rig, distance) {
    const dt = time - last;
    if (distance >= stopDistance) {
      if (Number.isFinite(last)) {
        for (let i = 0; i < guides.length; i++) {
          mid[i].setScalar(0);
          end[i].setScalar(0);
        }
      }
      last = -Infinity;
      return;
    }
    last = time;
    const near = Math.min(1, (stopDistance - distance) / (stopDistance - fadeDistance));
    const visibility = near * near * (3 - 2 * near);
    inverse.copy(rotation).invert();
    for (let i = 0; i < guides.length; i++) {
      const guide = guides[i];
      head.copy(guide.anchor).applyMatrix4(rig[5]);
      target.copy(guide.anchor).applyMatrix4(rig[3]).lerp(head, 0.72).applyQuaternion(rotation);
      follow(guide.middle, target, 37 * guide.rate, dt, 0.048, mid[i]);

      head.copy(guide.end).applyMatrix4(rig[5]);
      target.copy(guide.end).applyMatrix4(rig[3]).lerp(head, 0.19).applyQuaternion(rotation);
      follow(guide.tip, target, 22 * guide.rate, dt, 0.088, end[i]);
      mid[i].applyQuaternion(inverse).multiplyScalar(visibility);
      end[i].applyQuaternion(inverse).multiplyScalar(visibility);
    }
  }

  return { mid, end, update };
}
