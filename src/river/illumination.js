import * as T from 'three';
const V = (...x) => new T.Vector3(...x);
const smooth = (a, b, x) => T.MathUtils.smoothstep(x, a, b);
const tau = 2 * Math.PI;
export const DAY_SECONDS = 480;
// Solar elevation in radians, key light, horizon and upper atmosphere, in sRGB.
const skyKeys = [
  [-0.33, 0.515, 0.671, 0.887, 0.123, 0.208, 0.354, 0.01, 0.018, 0.061],
  [-0.2, 0.625, 0.733, 0.92, 0.272, 0.376, 0.587, 0.018, 0.052, 0.143],
  [-0.09, 0.904, 0.553, 0.474, 0.746, 0.353, 0.412, 0.056, 0.071, 0.191],
  [0.0, 1.0, 0.516, 0.293, 0.997, 0.455, 0.289, 0.104, 0.101, 0.239],
  [0.116, 1.0, 0.7, 0.395, 0.966, 0.6, 0.394, 0.117, 0.194, 0.343],
  [0.28, 1.0, 0.858, 0.674, 0.871, 0.775, 0.666, 0.141, 0.305, 0.532],
  [0.55, 1.0, 0.944, 0.857, 0.798, 0.846, 0.887, 0.098, 0.312, 0.559],
];
const channels = [
  { tint: V(1, 1, 1), disc: V(1, 0.495, 0.16) },
  { tint: V(0.913, 1.016, 1.097), disc: V(0.24, 0.57, 1) },
  { tint: V(1.055, 0.928, 1.053), disc: V(0.98, 0.35, 0.64) },
];
function direction(vector, azimuth, elevation) {
  const radius = Math.cos(elevation);
  vector.set(-Math.sin(azimuth) * radius, Math.sin(elevation), -Math.cos(azimuth) * radius);
}
export function illumination(channel) {
  const first = channels[channel] || channels[0],
    tint = first.tint.clone(),
    color = V();
  const u = {
    railSpeed: { value: 0 },
    carSpeed: { value: 0 },
    bank: { value: 0 },
    distant: { value: 0 },
    origin: { value: 0 },
    waterY: { value: -9.6 },
    time: { value: 0 },
    skyPhase: { value: 0 },
    night: { value: 0 },
    lamps: { value: 0 },
    arrival: { value: 1 },
    orb: { value: V() },
    strength: { value: 0 },
    disc: { value: first.disc.clone() },
    sun: { value: V() },
    solar: { value: V() },
    moon: { value: V() },
    bearing: { value: 0 },
    warm: { value: V() },
    haze: { value: V() },
    zenith: { value: V() },
  };
  const colors = [u.warm.value, u.haze.value, u.zenith.value];
  function advance(dt, t, ch, portrait, skyTime = t) {
    const mood = channels[ch] || channels[0];
    const response = 1 - Math.exp(-dt * 1.52);
    tint.lerp(mood.tint, response);
    u.disc.value.lerp(mood.disc, response);
    u.time.value = t;
    const elapsed = ((skyTime % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;
    u.skyPhase.value = elapsed / DAY_SECONDS;
    const orbit = tau * u.skyPhase.value - 0.124;
    const altitude = 0.055 - 0.492 * Math.sin(orbit);
    const morning = smooth(-0.5, 0.5, -Math.cos(orbit)) * (1 - smooth(0.09, 0.42, altitude));
    const night = (u.night.value = 1 - smooth(-0.27, 0.064, altitude));
    u.lamps.value = 1 - smooth(0.008, 0.286, altitude);
    let i = 1;
    while (i < skyKeys.length - 1 && altitude > skyKeys[i][0]) i++;
    const a = skyKeys[i - 1],
      b = skyKeys[i],
      f = smooth(a[0], b[0], altitude);
    for (let j = 0; j < colors.length; j++) {
      const offset = 1 + j * 3;
      colors[j].fromArray(a, offset).lerp(color.fromArray(b, offset), f).multiply(tint);
    }
    u.haze.value.lerp(color.set(0.94, 0.679, 0.651), morning * (1 - night) * 0.42);
    u.zenith.value.lerp(color.set(0.129, 0.222, 0.414), morning * (1 - night) * 0.45);
    u.warm.value.lerp(color.set(1, 0.771, 0.606), morning * (1 - night) * 0.37);
    const bearing = (u.bearing.value = 0.708 + portrait * 0.379);
    direction(
      u.solar.value,
      bearing + (0.155 - 0.092 * portrait) * (Math.cos(0.124) - Math.cos(orbit)),
      altitude
    );
    direction(
      u.moon.value,
      bearing + 0.186 - 0.105 * portrait + (0.19 - 0.119 * portrait) * Math.cos(orbit),
      0.299 * Math.sin(orbit) - 0.092
    );
    // One continuous direction supplies highlights to glass, steel and water.
    u.sun.value.copy(u.solar.value).lerp(u.moon.value, night).normalize();
  }
  advance(0, 0, channel, 0);
  return { u, advance };
}
