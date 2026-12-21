import * as T from 'three';
import { createFleet } from './fleet.js';
import { createBridge } from './viaduct.js';
import { createCity } from './city.js';
import { harbourTraffic } from './traffic.js';
import { createRiver } from './river.js';
import { illumination, sky, gulls } from './atmosphere.js';
import { sequence, followBooth, cabinCamera } from './travelling.js';
import { voyage } from './voyage.js';
import { cruiseLiner } from './liner.js';
import { lens } from './lens.js';
import { createScooters } from './scooters.js';

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function contextFor(canvas) {
  try {
    return canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }
}

function lamps(fleet) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const g = canvas.getContext('2d');
  for (const [w, h, alpha] of [
    [91, 85, 0.27],
    [43, 38, 0.44],
    [85, 3.6, 0.64],
    [18, 16, 0.91],
  ]) {
    g.save();
    g.translate(96, 96);
    g.scale(w, h);
    const p = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    p.addColorStop(0, 'white');
    p.addColorStop(0.28, '#ffffff8a');
    p.addColorStop(1, '#ffffff00');
    g.globalAlpha = alpha;
    g.fillStyle = p;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  const tex = new T.CanvasTexture(canvas);
  const sprites = [];
  for (const cab of [fleet.headCab, fleet.tailCab]) {
    const tail = cab === fleet.tailCab;
    for (const [x, y, z] of fleet.headlights) {
      const mat = new T.SpriteMaterial({
        map: tex,
        color: tail ? 0xff3f18 : 0xffdd9b,
        blending: T.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      });
      const sprite = new T.Sprite(mat);
      sprite.position.set(x + 0.21, y, z);
      sprite.userData.tail = tail;
      sprite.userData.axial = tail ? -fleet.length - x : x;
      sprite.renderOrder = 40;
      cab.add(sprite);
      sprites.push(sprite);
    }
  }
  return {
    update(s) {
      for (const lamp of sprites) {
        const dx = s.cameraX - (lamp.userData.axial + s.trainX);
        const distance = Math.hypot(dx, s.cameraZ, s.eye - lamp.position.y);
        const facing = clamp(0.37 + (0.85 * (lamp.userData.tail ? -dx : dx)) / distance);
        const spread = lamp.userData.tail ? 1.23 : 2.41;
        lamp.scale.setScalar(spread * (1 + Math.max(0, distance - 24) * 0.018));
        lamp.material.opacity = s.arrival * (lamp.userData.tail ? 0.69 : 0.96) * facing;
      }
    },
    dispose() {
      for (const l of sprites) {
        l.removeFromParent();
        l.material.dispose();
      }
      tex.dispose();
    },
  };
}
export function harbour(canvas, context, fx, ui, radio, clocks, onAsset, onSoloist) {
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: false, antialias: false });
  renderer.info.autoReset = false;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(38, 1, 0.95, 4500);
  const orb = new T.Group();
  orb.add(fx.mesh);
  scene.add(orb);
  const { u, advance } = illumination(radio.ch);
  const invalidate = () => fx.invalidate?.();
  const pending = new Set();
  let firstFrame = false;
  function watch(name) {
    pending.add(name);
    return (loaded = true) => {
      if (pending.delete(name)) onAsset?.(name, loaded);
      invalidate();
    };
  }
  const disposeSky = sky(scene, u, watch('sky')),
    disposeGulls = gulls(scene, u);
  const bridge = createBridge(scene, u, watch('bridge')),
    city = createCity(scene, u),
    fleet = createFleet(scene, u, watch('train'));
  const traffic = harbourTraffic(scene, u);
  const ship = cruiseLiner(scene, u, watch('party'));
  const scooters = createScooters(scene, u);
  const river = createRiver(scene, u, [...traffic.wakes, ship.wake], scooters.water),
    lights = lamps(fleet),
    post = lens(renderer, u);
  const run = (clocks.run ??= sequence(Math.floor(Math.random() * 60)));
  const frameCabin = cabinCamera();
  const raycaster = new T.Raycaster(), point = new T.Vector2();
  let pickable = false, active = null, pointer = null, hovered = null;
  function hitCabin(e) {
    if (!pickable || ui.clean || ui.lockedCabin != null) return null;
    const bounds = canvas.getBoundingClientRect();
    point.set((e.clientX - bounds.left) * 2 / bounds.width - 1, 1 - (e.clientY - bounds.top) * 2 / bounds.height);
    raycaster.setFromCamera(point, camera);
    return fleet.hitCabin(raycaster.ray, camera, point);
  }
  function hover(e) {
    pointer = e;
    const shape = e && fx.hit(e);
    const next = e && !shape ? hitCabin(e) : null;
    canvas.classList.toggle('over', !!shape);
    if (next === hovered) return;
    canvas.classList.toggle('over-cabin', next !== null);
    hovered = next;
    if (ui.reduced) invalidate();
  }
  const track = new T.Vector3();
  let trackedCar = -1;
  let w = 0,
    h = 0,
    drag = 0,
    pan = 0;
  function resize(quality = 1) {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    let dpr =
      Math.min(
        devicePixelRatio || 1,
        1.8,
        Math.sqrt(2220000 / (width * height)),
        2220 / width,
        1740 / height
      ) * quality;
    w = Math.round(width * dpr);
    h = Math.round(height * dpr);
    renderer.setSize(w, h, false);
    post.resize(w, h);
    fx.resize(w, h);
    invalidate();
  }
  function draw(t, dt) {
    if (!w || !h || context.isContextLost()) return;
    const aspect = w / h;
    pan = ui.reduced ? 0 : T.MathUtils.lerp(pan, drag, 1 - Math.exp(-dt * 13));
    const route = voyage(run, t, aspect, pan, fx.time, u.waterY.value);
    const s = frameCabin(route, ui.lockedCabin ?? null, dt, fx.time, canvas.clientWidth, canvas.clientHeight, ui.reduced);
    const displacement = clocks.railOffset ?? 0;
    s.trainX += displacement;
    s.cameraX += displacement;
    s.shipX += displacement;
    pickable = s.visible && s.arrival > 0.2;
    const portrait = 1 - T.MathUtils.smoothstep(aspect, 0.5, 1.06);
    s.hovered = hovered;
    s.signSpread = portrait * s.reveal;
    s.minSignHeight = (50 - 10 * s.signSpread) / canvas.clientHeight;
    const soloist = ui.lockedCabin == null && pickable && s.focus > 0.45 && s.reveal < 0.35 ? s.soloist : null;
    if (active !== soloist) {
      active = soloist;
      onSoloist?.(soloist);
    }
    // Rebase by whole bridge spans and texture periods, outside the camera math.
    const origin = 3200 * Math.floor((s.cameraX + 1600) / 3200);
    const x = s.cameraX - origin,
      front = s.trainX - origin;
    u.bank.value = ((s.cameraX % 1664) + 1664) % 1664;
    u.distant.value = 172 * Math.sin(s.cameraX * 0.00131) + 35 * Math.sin(s.cameraX * 0.00413);
    u.origin.value = origin;
    u.railSpeed.value = fx.rate * s.cameraSpeed;
    u.carSpeed.value = fx.rate * (s.speed - s.cameraSpeed);
    advance(ui.reduced ? 10 : dt, fx.time, radio.ch, portrait, fx.skyTime);
    u.arrival.value = s.arrival;
    camera.position.set(x, s.eye, s.cameraZ);
    fleet.group.visible = s.visible;
    fleet.group.position.set(front, 0, 0);
    if (s.visible) {
      fleet.update(s, fx.rate, radio);
      lights.update(s);
    }
    // Hold the frame relative to the carriage floor. The shoulders can
    // follow the dance without panning down on every dip or cropping heels.
    let yaw = s.angle,
      pitch = s.pitch;
    if (s.focus > 0) {
      if (trackedCar !== s.soloist) track.copy(fleet.subject);
      trackedCar = s.soloist;
      track.lerp(fleet.subject, 1 - Math.exp(-dt * 3.2));
      ({ yaw, pitch } = followBooth(s, track, aspect, portrait, pan));
    } else trackedCar = -1;
    camera.rotation.set(pitch, yaw, s.roll, 'YXZ');
    camera.near = s.near ?? 0.95;
    camera.fov = s.fov;
    const offsetX = s.offsetX ?? 0, offsetY = s.offsetY ?? 0;
    camera.setViewOffset(w, h, w * offsetX, h * (0.5 - s.horizon + offsetY), w, h);
    camera.updateMatrixWorld(true);
    bridge.update(x, front, fleet.length, s.close);
    city.update(camera);
    traffic.update(s);
    ship.update(s, fleet.company, radio, h);
    scooters.update(s, camera, h);
    orb.visible = ui.showForm;
    const pos = fx.position(fx.time, w, h);
    // Give the skyline room on a wide shot. Keep the pointer target
    // registered to the projected sculpture as the camera pulls away.
    const scale = 1 - (0.32 + 0.1 * portrait) * s.reveal;
    pos.y -= h * 0.06 * portrait * s.reveal;
    fx.area.y = pos.y / h;
    fx.area.rx *= scale;
    fx.area.ry *= scale;
    fx.animate(dt);
    // Pull the sculpture nearer as the camera tilts down. Keep its silhouette
    // above the water plane without changing its apparent size or hit area.
    const drift = 332 + 12 * Math.sin(fx.time * 0.149 + 0.5),
      depth = drift / (1 + 5.2 * s.overpass),
      frustum = 2 * depth * Math.tan((s.fov * Math.PI) / 360);
    orb.position
      .set((pos.x / w - 0.5 + offsetX) * frustum * aspect, (s.horizon - pos.y / h - offsetY) * frustum, -depth)
      .applyQuaternion(camera.quaternion);
    u.orb.value.copy(orb.position).normalize();
    u.strength.value = ui.showForm ? fx.energy : -3.2;
    orb.position.add(camera.position);
    orb.quaternion.copy(camera.quaternion);
    orb.scale.setScalar(((frustum * fx.diameter * scale) / (h * 4.85)) * (332 / drift));
    renderer.info.reset();
    scooters.renderWake(renderer);
    river.reflect(renderer, camera, w, h, t);
    post.render(scene, camera, s.focus);
    if (pointer) hover(pointer);
    if (!firstFrame && !pending.size && !context.isContextLost()) {
      firstFrame = true;
      onAsset?.('frame', true);
    }
  }
  canvas.addEventListener('webglcontextrestored', invalidate);
  return {
    resize,
    draw,
    hover,
    hitCabin,
    move(x) {
      drag = clamp(x / (canvas.clientWidth || 1), -0.4, 0.4);
    },
    destroy() {
      canvas.removeEventListener('webglcontextrestored', invalidate);
      disposeGulls();
      disposeSky();
      lights.dispose();
      river.dispose();
      scooters.dispose();
      ship.dispose();
      traffic.dispose();
      city.dispose();
      bridge.dispose();
      fleet.dispose();
      post.dispose();
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
