import { GrooveEnvelope } from '../audio/grooveEnvelope';
import { radioDsp } from '../audio/dspEngine';
import { beatClock } from './beat.js';
import { createPresenceTracker } from './presence.js';
import { harbour, contextFor } from './harbour.js';
import { renderQuality } from './quality.js';
import { speed as trainSpeed } from './travelling.js';
import { DAY_SECONDS } from './illumination.js';
import { sculpture } from './sculpture.js';
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

function routeSpectrum(canvas, ui, r) {
  const g = canvas.getContext('2d'),
    bars = new Float32Array(83);
  let visible = false,
    tick = 0,
    w = 0,
    h = 0,
    ink;
  const history = new Float32Array(126);
  let cursor = 0;
  function clear() {
    if (visible) g.clearRect(0, 0, w, h);
    visible = false;
    bars.fill(0);
    history.fill(0);
  }
  return {
    update() {
      ink = getComputedStyle(canvas).getPropertyValue('--glow');
    },
    clear,
    resize() {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      visible = false;
    },
    draw(dt) {
      if (!ui.spectrum || ui.reduced || !w || (!r.playing && !visible)) {
        if (visible) clear();
        return;
      }
      tick += dt;
      if (tick < 1 / 45) return;
      const audio = r.getActiveAudio();
      const bins =
        audio && radioDsp.isAttachedTo(audio)
          ? radioDsp.getSpectrumAndMeters(r.playing).bins
          : null;
      // In native audio mode the server provides three measured bands at 25 Hz.
      // A short, mirrored history pulls the recent signal away from the centre.
      cursor = (cursor + 3) % history.length;
      history[cursor] = r.bass;
      history[cursor + 1] = r.mid;
      history[cursor + 2] = r.top;
      const middle = (bars.length - 1) / 2;
      for (let i = 0; i < bars.length; i++) {
        const p = Math.abs((i / (bars.length - 1)) * 2 - 1);
        const j = (cursor + history.length - Math.abs(i - middle) * 3) % history.length;
        const low = history[j],
          mid = history[j + 1],
          high = history[j + 2];
        const amp = bins
          ? bins[Math.round(p * (bins.length - 1))] * 1.65
          : p < 0.5
            ? low + (mid - low) * 2 * p
            : mid + (high - mid) * (2 * p - 1);
        const target = r.playing ? amp : 0;
        bars[i] += (target - bars[i]) * (1 - Math.exp(-tick * (target > bars[i] ? 15 : 6)));
      }
      tick = 0;
      g.clearRect(0, 0, w, h);
      g.fillStyle = ink;
      const count = Math.floor(w / 3.65),
        step = w / count;
      let peak = 0;
      for (let i = 0; i < count; i++) {
        let x = (i + 0.5) * step,
          edge = Math.min(x, w - x, Math.abs(w * 0.5 - x));
        if (edge < 12) continue;
        let u = i / (count - 1),
          k = u * (bars.length - 1),
          j = Math.floor(k);
        let level = bars[j] + ((bars[j + 1] ?? bars[j]) - bars[j]) * (k - j);
        const amp = clamp(level * 1.15) * clamp((edge - 12) / 23);
        peak = Math.max(amp, peak);
        const y = (h - 1) * amp ** 1.95;
        g.globalAlpha = 0.29 + 0.46 * amp;
        if (y > 0.45) g.fillRect(x - step * 0.24, h - y, 0.48 * step, y);
      }
      visible = true;
      if (!r.playing && peak < 0.025) clear();
    },
  };
}

function gestures(c, fx, rail, ui, radio, actions, invalidate) {
  const zoom = (value) => actions.update({ zoom: clamp(value, 0.62, 1.25) });
  const pointers = new Map();
  function gap() {
    let [a, b] = Array.from(pointers.values());
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  let scale0 = 1,
    gap0 = 1,
    direction = '',
    orig = 0,
    distance = 0,
    began = 0,
    cabin = null,
    lastTap = -1000,
    travel = 0;
  function finish(e, cancel = false) {
    let a = pointers.get(e.pointerId);
    if (!a) return;
    pointers.delete(e.pointerId);
    if (pointers.size) {
      direction = 'drop';
      return;
    }
    if (!cancel && direction === 'ride' && Math.abs(distance) > Math.min(c.clientWidth * 0.1, 62)) {
      actions.channel((radio.ch + (distance < 0 ? 1 : 2)) % 3);
    }
    if (!cancel && direction === 'ride' && cabin !== null && !ui.clean &&
        travel + Math.abs(e.clientX - a.x) + Math.abs(e.clientY - a.y) < 6 && performance.now() - began < 370) {
      actions.cabin(cabin);
    }
    if (!cancel && direction === 'shape' && travel < 6 && performance.now() - began < 370) {
      if (performance.now() - lastTap < 345) {
        actions.reset();
        lastTap = -1000;
      } else {
        lastTap = performance.now();
        actions.editor();
      }
    }
    direction = '';
    fx.release();
    rail.move(0);
    c.classList.remove('dragging');
    invalidate();
  }
  c.onpointerdown = (e) => {
    if (e.button !== 0 || pointers.size >= 2) return;
    const shape = fx.hit(e);
    if (!shape) actions.dismiss();
    rail.hover(null);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, last: e.timeStamp });
    c.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      direction = 'pinch';
      scale0 = ui.zoom;
      gap0 = Math.max(2, gap());
      fx.press();
      rail.move(0);
      return;
    }
    direction = shape ? 'shape' : 'ride';
    cabin = shape ? null : rail.hitCabin(e);
    orig = e.clientX;
    distance = 0;
    travel = 0;
    began = performance.now();
    if (direction === 'shape') fx.press();
    c.classList.add('dragging');
  };
  c.onpointermove = (e) => {
    let a = pointers.get(e.pointerId);
    if (!a) {
      rail.hover(e);
      return;
    }
    const dx = e.clientX - a.x,
      dy = e.clientY - a.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, last: e.timeStamp });
    travel += Math.abs(dx) + Math.abs(dy);
    if (direction === 'pinch') {
      zoom((scale0 * gap()) / gap0);
    }
    if (direction === 'shape') fx.move(dx, dy, (e.timeStamp - a.last) / 1000);
    if (direction === 'ride') {
      distance = e.clientX - orig;
      rail.move(clamp(distance, -240, 240));
    }
    invalidate();
  };
  c.onpointerup = (e) => finish(e);
  c.onpointerleave = () => rail.hover(null);
  c.onpointercancel = (e) => finish(e, true);
  c.onlostpointercapture = (e) => finish(e, true);
  c.addEventListener(
    'wheel',
    (e) => {
      if (!fx.hit(e) || e.ctrlKey) return;
      e.preventDefault();
      zoom(ui.zoom * Math.exp(-e.deltaY * 0.0019));
    },
    { passive: false }
  );
}

export function startScene(host, bars, initial, clocks, actions) {
  const c = document.createElement('canvas');
  c.className = 'drift-world';
  c.setAttribute('aria-hidden', 'true');
  const gl = contextFor(c);
  if (!gl) return null;
  host.appendChild(c);
  const envelope = new GrooveEnvelope();
  const danceClock = beatClock();
  const presence = createPresenceTracker();
  const ui = { ...initial };
  const radio = { ...initial, bass: 0, mid: 0, top: 0, presence: null };
  const signal = routeSpectrum(bars, ui, radio);
  const fx = sculpture(c, ui, radio, actions.update);
  let rail;
  try {
    rail = harbour(c, gl, fx, ui, radio, clocks, actions.asset, actions.activeSoloist, actions.cabinProjection);
  } catch (error) {
    fx.destroy();
    c.remove();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    throw error;
  }
  let frame = 0,
    last = 0,
    closed = false,
    running = ui.stopped ? 0 : 1,
    quality = renderQuality(gl);
  const invalidate = () => {
    if (!frame && !closed && !document.hidden && !gl.isContextLost())
      frame = requestAnimationFrame(render);
  };
  fx.invalidate = invalidate;
  const resize = () => {
    if (closed || gl.isContextLost()) return;
    quality.reset();
    rail.resize(quality.current);
    signal.resize();
    invalidate();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  function draw(now) {
    const interval = last ? (now - last) / 1000 : 1 / 60;
    const delta = Math.min(0.12, interval);
    const dt = Math.min(0.06, delta);
    last = now;
    if (!ui.reduced && !ui.preparing) {
      const was = running;
      running = clamp(running + ((ui.stopped ? -1 : 1) * dt) / 0.44);
      const f = (running + was) * 0.5;
      const advance = delta * f * f * (3 - 2 * f);
      if (ui.lockedCabin == null && (!ui.camera || ui.camera === 'auto')) clocks.train += advance;
      else if (ui.lockedCabin != null) clocks.railOffset = (clocks.railOffset ?? 0) + advance * trainSpeed;
      clocks.elapsed += delta;
      // Integrate only the new interval so speed changes never skip a sunrise.
      if (!ui.skyPaused) clocks.sky += delta * (DAY_SECONDS / (60 * ui.skyMinutes));
      if (radio.playing && radio.setId) {
        const level = envelope.update(radio, dt);
        radio.bass = level[0];
        radio.mid = level[1];
        radio.top = level[2];
      } else radio.bass = radio.mid = radio.top = 0;
      const previousBeat = radio.beat ?? 0;
      radio.beat = danceClock(delta, envelope, radio.playing ? radio.getActiveAudio() : null);
      radio.music = danceClock.music;
      if (delta > 0) radio.beatHz = (radio.beat - previousBeat) / delta;
      if (!ui.stopped && quality.sample(interval)) rail.resize(quality.current);
    }
    if (!ui.preparing) {
      const snap = radio.getPresence?.();
      const activeAudio = radio.getActiveAudio?.();
      const playhead =
        activeAudio && !activeAudio.paused && !activeAudio.seeking && activeAudio.readyState >= 2
          ? activeAudio.currentTime
          : snap?.positionSec ?? 0;
      radio.presence = presence.update(dt, snap, playhead, ui.reduced);
    }
    fx.rate = ui.reduced ? 0 : running * running * (3 - 2 * running);
    fx.time = clocks.elapsed;
    fx.skyTime = clocks.sky;
    rail.draw(clocks.train, dt);
    signal.draw(dt);
  }
  function render(now) {
    frame = 0;
    if (closed || document.hidden || gl.isContextLost()) return;
    try {
      draw(now);
    } catch (error) {
      destroy();
      actions.failed(error);
      return;
    }
    if (!ui.reduced && !ui.preparing) invalidate();
  }
  function suspend() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    quality.reset();
    envelope.reset();
  }
  function visibility() {
    if (document.hidden) suspend();
    else invalidate();
  }
  function lost(event) {
    event.preventDefault();
    suspend();
    c.hidden = true;
    actions.lost(true);
  }
  function restored() {
    c.hidden = false;
    quality = renderQuality(gl);
    actions.lost(false);
    resize();
  }
  function destroy() {
    if (closed) return;
    closed = true;
    suspend();
    observer.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    c.removeEventListener('webglcontextlost', lost);
    c.removeEventListener('webglcontextrestored', restored);
    signal.clear();
    fx.destroy();
    rail.destroy();
    c.remove();
  }
  gestures(c, fx, rail, ui, radio, actions, invalidate);
  document.addEventListener('visibilitychange', visibility);
  c.addEventListener('webglcontextlost', lost);
  c.addEventListener('webglcontextrestored', restored);
  signal.update();
  resize();
  return {
    update(next) {
      if (closed) return;
      if (ui.stopped !== next.stopped) quality.reset();
      if (ui.preparing !== next.preparing || ui.reduced !== next.reduced || ui.playing !== next.playing || ui.setId !== next.setId)
        suspend();
      if (ui.setId !== next.setId || ui.ch !== next.ch) {
        signal.clear();
        presence.reset();
      }
      Object.assign(ui, next);
      Object.assign(radio, next);
      signal.update();
      invalidate();
    },
    destroy,
  };
}
