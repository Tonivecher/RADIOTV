import { Euler, Matrix4, Quaternion, Vector3, Vector4, MathUtils } from 'three';

const { smoothstep: smooth, lerp } = MathUtils;
const tau = Math.PI * 2;
const rand = (i) => MathUtils.euclideanModulo(Math.sin(i * 12.9898 + 7.13) * 43758.5453, 1);

// A glance holds on a target between two short saccades. Sample the clock directly
// so a paused or backgrounded player never needs to catch up on blinks.
export function expression(id) {
  const eyes = new Vector4(),
    mouth = new Vector4();
  const seed = 19 * id + 1;
  const interval = 3.36 + 1.21 * rand(seed);
  const tilt = 0.63 + rand(seed + 1) * 0.52;
  function blink(t) {
    return smooth(t, 0, 0.076) * (1 - smooth(t, 0.096, 0.247));
  }
  function update(time, energy, attention, yaw, pitch) {
    const cycle = time + id * 1.735;
    const event = Math.floor(cycle / interval);
    const age = cycle - event * interval - 0.38 - rand(event + seed) * 1.57;
    const closure = Math.max(blink(age), rand(event + seed * 3) > 0.81 ? blink(age - 0.304) : 0);
    const look = cycle / (1.44 + rand(seed + 4) * 0.69);
    const step = Math.floor(look),
      f = look - step;
    const move = smooth(f, 0.012, 0.087);
    const horizontal = lerp(rand(step + seed - 1), rand(step + seed), move) - 0.5;
    const vertical = lerp(rand(step + seed + 8), rand(step + seed + 9), move) - 0.5;
    const meet = attention * smooth(Math.cos(yaw), 0.34, 0.93);
    const x = horizontal * (0.38 - 0.24 * meet) - 0.36 * meet * Math.sin(yaw);
    const y = vertical * (0.19 - 0.11 * meet) - 0.28 * meet * pitch;
    const smile = smooth(Math.sin(cycle * 0.97 + id + 0.6 * Math.sin(0.53 * cycle)), -0.8, 1);
    const lift = smooth(Math.cos(cycle * 1.3 + seed), 0.1, 1) * (0.49 + 0.38 * energy);
    const inhale = 0.5 + 0.5 * Math.sin(cycle * 1.71 + tilt);
    eyes.set(closure, x, y, lift);
    mouth.set(
      smile * tilt,
      0.52 * Math.sin(cycle * 0.83 + id),
      0.12 + 0.72 * inhale * (0.31 + 0.69 * energy),
      0.64 * smile + 0.25 * lift
    );
  }
  return { eyes, mouth, update };
}

// Counter-rotate the chest and shoulders about the captured spine. Each
// child inherits its parent's correction before the hand IK is solved.
export function carriageMotion(id, bind, rig) {
  const turn = new Euler(0, 0, 0, 'YXZ'),
    rotation = new Quaternion(),
    transform = new Matrix4();
  const pivot = new Vector3(),
    spun = new Vector3();
  const style = 0.68 + 0.41 * rand(id + 7),
    phaseShift = 0.58 * id;
  function pivotAt(index, pitch, yaw, roll) {
    pivot
      .fromArray(bind, 3 * index)
      .multiplyScalar(0.0001)
      .applyMatrix4(rig[index]);
    rotation.setFromEuler(turn.set(pitch, yaw, roll));
    spun.copy(pivot).applyQuaternion(rotation);
    transform.makeRotationFromQuaternion(rotation).setPosition(pivot.sub(spun));
  }
  function chain(first, last) {
    for (let i = first; i <= last; i++) rig[i].premultiply(transform);
  }
  return (time, beat, energy, attention) => {
    const phase = tau * beat * 0.5 + phaseShift;
    const level = style * (0.42 + 0.58 * energy);
    const breath = Math.sin(time * 1.64 + phaseShift + 0.17 * Math.sin(time * 0.6));
    const shift = level * Math.sin(phase - 0.47);
    const twist = level * Math.sin(phase * 0.5 - 0.79);
    pivotAt(2, 0.012 * breath + 0.011 * shift, 0.043 * twist, -0.032 * shift);
    chain(3, 5);
    chain(10, 18);
    chain(23, 41);
    for (let side = 0; side < 2; side++) {
      const sign = side ? -1 : 1;
      const shoulder = 10 + 13 * side;
      const roll = 0.033 * sign * breath + 0.061 * level * Math.cos(phase - 0.83 + 0.15 * sign);
      pivotAt(shoulder, 0.021 * shift, -0.04 * twist, roll);
      chain(shoulder, shoulder + 8);
      chain(32 + 5 * side, 36 + 5 * side);
    }
    const m = rig[5].elements;
    const yaw = Math.atan2(m[8], m[10]);
    const pitch = Math.asin(MathUtils.clamp(m[9], -1, 1));
    const follow = attention * (0.67 + 0.116 * breath);
    const nod = level * (0.025 * Math.cos(phase * 2 - 1.08) + 0.013 * Math.sin(phase - 0.66));
    pivotAt(
      5,
      pitch * follow + nod,
      -Math.sin(yaw) * follow - 0.026 * twist,
      0.037 * level * Math.sin(phase - 1.3) + 0.017 * breath
    );
    rig[5].premultiply(transform);
  };
}
