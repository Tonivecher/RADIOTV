// Extrema of the 18-sided bottom ring in the passenger trainer.
const depth = 0.154 * Math.sin(4 * Math.PI / 9);
export const shoeHeel = 0.055 - depth;
export const shoeToe = 0.055 + depth;
export const soleY = -0.084;
export const flatCentre = 0.052;

// A fitted shoe has a different heel and toe from the walking rig's
// trainer. Keep the rig's pitch, planted pivot and swing clearance, but
// measure the bottom of the visible shoe in that same ankle frame.
export function shoeProfile(geometry, fit, side, unit, panel, shoe) {
  const { position } = geometry.attributes;
  const m = fit.elements;
  const points = [];
  for (let i = 0; i < position.count; i++) {
    if (panel.getX(i) !== shoe || side * position.getX(i) <= 0) continue;
    const y = position.getY(i) * unit * m[5] + m[13];
    const z = position.getZ(i) * unit * m[10] + m[14];
    points.push({ y, z });
  }
  // Only vertices along the lower convex hull can touch the ground.
  points.sort((a, b) => a.z - b.z || a.y - b.y);
  const hull = [];
  for (const p of points) {
    if (hull.at(-1)?.z === p.z) continue;
    while (hull.length >= 2) {
      const a = hull.at(-2), b = hull.at(-1);
      if ((b.z - a.z) * (p.y - a.y) > (p.z - a.z) * (b.y - a.y)) break;
      hull.pop();
    }
    hull.push(p);
  }
  return (ankle) => {
    if (!hull.length) return 0;
    const y = ankle.elements[5], z = ankle.elements[9];
    let bottom = Infinity;
    for (const p of hull) bottom = Math.min(bottom, y * p.y + z * p.z);
    return y * soleY + z * (z > 0 ? shoeHeel : shoeToe) - bottom;
  };
}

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
