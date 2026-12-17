import { getReactiveAudioEnergy } from '../../audio/reactiveTelemetry';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

// Soft backlit reflections are generated once, then projected across the original
// wet window glass. The main 3D stage keeps the only WebGL context.
function reflectionStrip(poster: HTMLImageElement | null) {
  const strip = document.createElement('canvas');
  strip.width = 1536;
  strip.height = 384;
  const g = strip.getContext('2d');
  if (!g) return strip;
  if (poster?.naturalWidth) {
    // Use the cloud and tower section, mirrored at the join so the skyline loops.
    for (let i = 0; i < 2; i++) {
      g.save();
      if (i) { g.translate(strip.width, 0); g.scale(-1, 1); }
      g.drawImage(poster, 0, poster.naturalHeight * .05, poster.naturalWidth * .595,
        poster.naturalHeight * .416, 0, 0, 768, 384);
      g.restore();
    }
  }
  let seed = 8945;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 182; i++) {
    const x = random() * strip.width;
    const y = 282 + random() * 84;
    const r = 1.5 + random() * 3;
    g.fillStyle = random() > .3 ? '#ffcd7d' : '#cbe1ff';
    g.globalAlpha = .32 + random() * .6;
    g.fillRect(x, y, r * 2.4, r);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createLinearGradient(0, 0, 0, 384);
  fade.addColorStop(0, 'transparent');
  fade.addColorStop(.55, '#fff');
  fade.addColorStop(.81, '#fff');
  fade.addColorStop(1, 'transparent');
  g.fillStyle = fade;
  g.fillRect(0, 0, 1536, 384);
  return strip;
}

function flareSprite(color: string) {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 192;
  const g = sprite.getContext('2d');
  if (!g) return sprite;
  const fill = g.createRadialGradient(96, 96, 0, 96, 96, 96);
  fill.addColorStop(0, color);
  fill.addColorStop(.1, color + 'd4');
  fill.addColorStop(.32, color + '64');
  fill.addColorStop(.67, color + '1d');
  fill.addColorStop(1, color + '00');
  g.fillStyle = fill;
  g.fillRect(0, 0, 192, 192);
  return sprite;
}

export function createMetroLights(canvas: HTMLCanvasElement, host: HTMLElement, poster: HTMLImageElement | null = null) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const g: CanvasRenderingContext2D = context;
  const amber = flareSprite('#ffad54');
  const pearl = flareSprite('#ffe4b9');
  const steel = flareSprite('#99c9fb');
  let city = reflectionStrip(poster);
  let progress = 0, seconds = 0, previous = 0;
  let raf = 0, idle = 0, paused = false, disposed = false;
  let cursorX = 0, cursorY = 0, x = 0, y = 0, energy = 0;
  const light = (sprite: HTMLCanvasElement, cx: number, cy: number, w: number, h: number, strength: number) => {
    g.globalAlpha = clamp(strength);
    g.drawImage(sprite, cx - w, cy - h, w * 2, h * 2);
  };

  function paint(now: number) {
    raf = 0;
    if (disposed || document.hidden) return;
    const dt = paused || !previous ? 0 : Math.min(.09, (now - previous) / 1000);
    previous = now;
    seconds += dt;
    const k = 1 - Math.exp(-dt * 4.1);
    x += (cursorX - x) * k;
    y += (cursorY - y) * k;
    if (!paused) energy += (getReactiveAudioEnergy(now / 1000).level - energy) * k;
    const w = canvas.width, h = canvas.height;
    const s = Math.max(w / 1280, h / 720) * (1 + progress * .055);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.setTransform(s, 0, 0, s, w / 2, h / 2);
    const shift = seconds * 91 + x * 14 + progress * 160;
    const near = 1 - smooth((progress - .07) / .31);
    const phase = ((shift * 5.3 + 630) % 1920 + 1920) % 1920 - 960;
    const sweep = .78 + energy * .29;
    const bleed = smooth((progress - .255) / .17) * (1 - smooth((progress - .45) / .36));

    if (near > 0) {
      // Apertures follow the outer door leaves as they slide apart.
      const offset = smooth((progress - .13) / .41) * 317;
      g.save();
      g.beginPath();
      for (const dir of [-1, 1]) {
        const c = dir * (136 + offset);
        if (typeof g.roundRect === 'function') {
          g.roundRect(c - 79, -272, 158, 385, 35);
          g.roundRect(dir > 0 ? 391 : -682, -269, 291, 371, 24);
        } else {
          g.rect(c - 79, -272, 158, 385);
          g.rect(dir > 0 ? 391 : -682, -269, 291, 371);
        }
      }
      g.clip();
      const left = -((shift + 1140) % 1472);
      g.globalAlpha = near * .56;
      for (let i = -1; i < 2; i++) g.drawImage(city, left + i * 1472, -255 + y * 4, 1472, 368);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 10; i++) {
        const u = 920 - ((i * 193.1 + 480 + shift * 3.2) % 1840);
        const v = 12 + y * 3 + Math.sin(i * 35.8) * 29;
        const color = i % 4 === 1 ? steel : amber;
        light(color, u, v, 136, 29, near * .34 * sweep);
        light(color, u, v, 44, 5, near * .56 * sweep);
        light(pearl, u, v, 29, 1.9, near * .84);
        light(color, u - 4, v + 35, 29, 84, near * .14);
      }
      light(amber, -phase, -45, 154, 285, near * .53);
      light(pearl, -phase, -56, 20, 200, near * .19);
      g.restore();
      light(steel, -phase, -33, 248, 513, near * .14);
      light(amber, -phase + 7, 45, 95, 393, near * .16);
      light(amber, -phase + 21, 278, 156, 56, near * .21);
    }
    if (bleed > 0) {
      const centre = 92 * progress;
      light(amber, centre, -56, 528, 487, .24 * bleed);
      light(pearl, centre, -65, 367, 18, .16 * bleed);
      light(amber, centre, 285, 230, 160, .24 * bleed);
    }
    g.globalAlpha = 1;
    if (!paused && progress < .38) {
      // Cap the idle reflection pass on high-refresh screens.
      idle = window.setTimeout(() => { idle = 0; wake(); }, 22);
    }
  }

  function wake() {
    window.clearTimeout(idle);
    if (!disposed && !raf && !document.hidden) raf = requestAnimationFrame(paint);
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(1050000 / Math.max(1, w * h)));
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    wake();
  }
  function aim(e: PointerEvent) {
    cursorX = 2 * e.clientX / host.clientWidth - 1;
    cursorY = 1 - 2 * e.clientY / host.clientHeight;
  }
  function center() { cursorX = cursorY = 0; }
  function cityReady() { city = reflectionStrip(poster); wake(); }
  function visibility() {
    previous = 0;
    if (document.hidden) {
      window.clearTimeout(idle);
      cancelAnimationFrame(raf);
      raf = 0;
    } else wake();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  if (!poster?.complete) poster?.addEventListener('load', cityReady, { once: true });
  host.addEventListener('pointermove', aim, { passive: true });
  host.addEventListener('pointerleave', center);
  document.addEventListener('visibilitychange', visibility);
  resize();
  return {
    setProgress(value: number) {
      const wasVisible = progress < .82;
      progress = value;
      if (wasVisible || value < .82) wake();
    },
    pause(value: boolean) { paused = value; previous = 0; wake(); },
    dispose() {
      disposed = true;
      window.clearTimeout(idle);
      cancelAnimationFrame(raf);
      observer.disconnect();
      poster?.removeEventListener('load', cityReady);
      host.removeEventListener('pointermove', aim);
      host.removeEventListener('pointerleave', center);
      document.removeEventListener('visibilitychange', visibility);
    },
  };
}
