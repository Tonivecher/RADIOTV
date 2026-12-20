import { MathUtils, Matrix4 } from 'three';

const sunFloor = .012, sunFull = .22;
const moonFloor = .01, moonFull = .19, moonPower = .13;

export const scooterDirectLight = `
  float sunlight=smoothstep(${sunFloor},${sunFull},solar.y);
  float moonlight=smoothstep(${moonFloor},${moonFull},moon.y)*night*${moonPower};
`;

function projectLobe(spot, shape, axes, sx, sz, x, z, height, length, width, thickness, spread, opacity) {
  const acrossX = (axes[0] - sx * axes[1]) * width;
  const acrossZ = (axes[2] - sz * axes[1]) * width;
  const upX = (axes[4] - sx * axes[5]) * thickness;
  const upZ = (axes[6] - sz * axes[5]) * thickness;
  const alongX = (axes[8] - sx * axes[9]) * length;
  const alongZ = (axes[10] - sz * axes[9]) * length;
  // Covariance of the ellipsoid projected onto the local water plane.
  const xx = acrossX ** 2 + upX ** 2 + alongX ** 2 + spread ** 2;
  const zz = acrossZ ** 2 + upZ ** 2 + alongZ ** 2 + spread ** 2;
  const xz = acrossX * acrossZ + upX * upZ + alongX * alongZ;
  const invZ = 1 / Math.sqrt(zz - xz * xz / xx);
  spot.set(x - sx * height, z - sz * height, opacity, Math.sqrt(Math.max(xx, zz)));
  shape.set(1 / Math.sqrt(xx), -xz / xx * invZ, invZ);
}

export function createScooterShadows(water, light) {
  const rotation = new Matrix4();
  return function updateShadow(id, pose, model, rig) {
    const shadow = water.skiShadows.value[id];
    const contacts = water.skiShadowContact.value;
    const hull = water.skiShadowHull.value[id];
    const rider = water.skiShadowRider.value[id];
    const projection = water.skiShadowProjection.value[id];
    const x = pose.x - light.origin.value, z = pose.z;
    // Keep the craft center, yaw and visibility/clearance weight for callers.
    const gap = pose.height - pose.water;
    shadow.set(x, z, pose.yaw, model.visible ? 1 / (1 + 2.8 * Math.max(0, gap)) : 0);
    if (!model.visible) {
      contacts[id] = 0;
      hull.z = rider.z = 0;
      return;
    }

    const night = light.night.value;
    contacts[id] = (.34 - .22 * night) * (1 - MathUtils.smoothstep(gap, .06, .52));
    const solar = light.solar.value, moon = light.moon.value;
    const sun = MathUtils.smoothstep(solar.y, sunFloor, sunFull);
    const lunar = MathUtils.smoothstep(moon.y, moonFloor, moonFull) * night * moonPower;
    const power = sun + lunar;
    if (power === 0) {
      hull.z = rider.z = 0;
      return;
    }
    // At low elevation the long penumbra fades before the projection can run off the near water.
    const sunSlope = sun / Math.hypot(solar.y, .16);
    const moonSlope = lunar / Math.hypot(moon.y, .16);
    const sx = (solar.x * sunSlope + moon.x * moonSlope) / power;
    const sz = (solar.z * sunSlope + moon.z * moonSlope) / power;
    projection.set(sx, sz, pose.water);
    const axes = rotation.makeRotationFromQuaternion(model.quaternion).elements;
    const center = Math.max(.03, gap + .23 * axes[5]);
    const softness = .12 + .15 * center + .06 * Math.hypot(sx, sz);
    projectLobe(hull, water.skiShadowHullShape.value[id], axes, sx, sz,
      x + .23 * axes[4], z + .23 * axes[6], center, 1.86, .72, .29, softness,
      .45 * power / (1 + .26 * softness));

    const torso = rig[1].elements;
    const rx = torso[12] + .29 * torso[4], ry = torso[13] + .29 * torso[5], rz = torso[14] + .29 * torso[6];
    const chest = Math.max(.08, gap + axes[1] * rx + axes[5] * ry + axes[9] * rz);
    projectLobe(rider, water.skiShadowRiderShape.value[id], axes, sx, sz,
      x + axes[0] * rx + axes[4] * ry + axes[8] * rz, z + axes[2] * rx + axes[6] * ry + axes[10] * rz,
      chest, .48, .30, .58, softness + .18, .32 * power / (1 + .35 * softness));
  };
}
