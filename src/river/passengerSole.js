// Extrema of the 18-sided bottom ring in the passenger trainer.
const depth = 0.154 * Math.sin(4 * Math.PI / 9);
export const shoeHeel = 0.055 - depth;
export const shoeToe = 0.055 + depth;
export const soleY = -0.084;
export const flatCentre = 0.052;

export function uphillSoleReach(yaw) {
  let reach = 0;
  for (let i = 0; i < 18; i++) {
    const theta = i * Math.PI / 9;
    const x = 0.073 * Math.cos(theta);
    const z = 0.055 + 0.154 * Math.sin(theta) - flatCentre;
    reach = Math.max(reach, x * Math.cos(yaw) + z * Math.sin(yaw));
  }
  return reach;
}
