import { MathUtils } from 'three';

export const park = { min: 31.52, max: 42, center: 36.76, rim: 5, bottom: 3.2, width: 3.93 };
const length = (park.max - park.min) / 2;

function beam(u) {
  return park.width * (1 - 0.13 * u);
}

export function parkRadius(x, z) {
  const u = (x - park.center) / length;
  return Math.hypot(u, z / beam(MathUtils.clamp(u, -1, 1)));
}

export function parkPoint(radius, angle) {
  const u = radius * Math.cos(angle);
  return [park.center + length * u, radius * Math.sin(angle) * beam(u)];
}

// The same polygon closes the teak deck and the liner of the bowl.
export const parkRim = Array.from({ length: 112 }, (_, i) => parkPoint(1, i * 2 * Math.PI / 112));

export function parkHeight(x, z) {
  const r = parkRadius(x, z);
  if (r >= 1) return park.rim;
  const u = (x - park.center) / length;
  // Long shallow run-in at the cabin end, tighter pockets on the stem and port side.
  const rollIn = 0.34 + 0.11 * u + 0.096 * z / park.width;
  const bank = Math.max(0, (r - rollIn) / (1 - rollIn));
  const dish = 0.075 * (1 - u) + 0.05 * (1 + z / park.width);
  return park.bottom + dish * (1 - r * r) + (park.rim - park.bottom) * bank ** 2.45;
}

export const grindRail = { from: 34.68, to: 38.12, y: 3.61, z: -0.78, radius: 0.031 };
