import React, { useEffect, useRef, useState } from 'react';

import { RadioMark } from '../RadioMark';
import { CREATOR_HANDLE, CREATOR_TELEGRAM_URL } from '../CreatorCredit';
import { createMetroLights } from './metroLights';

export type FrameLoad = { loaded: number; failed: number; total: number };

export interface MetroHeroProps {
  onFrames?: (progress: FrameLoad) => void;
  onPoster?: (loaded: boolean) => void;
  loadingCue?: React.ReactNode;
  /** Frame base path without trailing slash, e.g. /media/metro-frames/desktop */
  framesBase?: string;
  mobileFramesBase?: string;
  desktopFrameCount?: number;
  mobileFrameCount?: number;
  posterSrc?: string;
  title?: string;
  scrollHint?: string;
  scrollSubHint?: string;
  tagline?: string;
  signature?: { prefix?: string; name: string; url: string } | false;
  /** Total input distance (px) needed to scrub the full sequence. */
  scrubDistance?: number;
  touchScrubDistance?: number;
  /** Extra scroll distance past 100% before unlocking and entering the site. */
  unlockAfterEndPx?: number;
  canUnlock?: boolean;
  fastForward?: boolean;
  still: boolean;
  clean: boolean;
  resetToken: number;
  onReset: () => void;
  onMoved: (moved: boolean) => void;
  onArrive: () => void;
  onCueClick?: () => void;
  onUnlock?: () => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  ariaBusy?: boolean;
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

const DEFAULT_DESKTOP_FRAMES_BASE = '/media/metro-frames/desktop';
const DEFAULT_MOBILE_FRAMES_BASE = '/media/metro-frames/mobile';
const DEFAULT_DESKTOP_COUNT = 64;
const DEFAULT_MOBILE_COUNT = 48;
const DEFAULT_SIGNATURE = {
  prefix: 'created by',
  name: CREATOR_HANDLE,
  url: CREATOR_TELEGRAM_URL,
};
function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function frameUrl(base: string, index: number): string {
  const num = String(index + 1).padStart(3, '0');
  return `${base}/f${num}.webp`;
}

/**
 * Unikorns-style cover crop onto a 2D canvas (object-fit: cover equivalent).
 */
function drawImageProp(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  offsetX = 0.5,
  offsetY = 0.5
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih || !w || !h) return;

  const ox = clamp(offsetX, 0, 1);
  const oy = clamp(offsetY, 0, 1);

  const r = Math.min(w / iw, h / ih);
  let nw = iw * r;
  let nh = ih * r;
  let ar = 1;

  if (nw < w) ar = w / nw;
  if (Math.abs(ar - 1) < 1e-14 && nh < h) ar = h / nh;
  nw *= ar;
  nh *= ar;

  const cw = Math.min(iw, iw / (nw / w));
  const ch = Math.min(ih, ih / (nh / h));
  const cx = Math.max(0, (iw - cw) * ox);
  const cy = Math.max(0, (ih - ch) * oy);

  ctx.drawImage(img, cx, cy, cw, ch, x, y, w, h);
}

export const CITY_POSTER = '/media/drift-poster.webp';

// Inner pair of doors, measured in the original 16:9 frame before the cover crop.
// Each sample is [frame, half aperture, headroom, sill] on the 64-frame master.
// Mobile is sampled from the same take at 48 frames.
const OPENING = [
  [17, 0, .195, .878], [20, .012, .185, .895], [23, .024, .17, .908],
  [26, .065, .17, .923], [28, .096, .163, .949], [30, .13, .15, .965],
  [32, .156, .142, .983], [34, .18, .133, 1], [36, .194, .115, 1],
  [38, .212, .088, 1], [40, .231, .052, 1], [42, .243, 0, 1],
  [44, .274, 0, 1], [46, .344, 0, 1], [48, .403, 0, 1],
  [49, .453, 0, 1], [50, .51, 0, 1],
];

function revealCity(layer: HTMLElement, progress: number, w: number, h: number) {
  const frame = progress * 63;
  if (frame <= OPENING[0][0]) {
    layer.style.visibility = 'hidden';
    return;
  }
  const i = OPENING.findIndex(([key]) => key >= frame);
  const a = OPENING[i > 0 ? i - 1 : OPENING.length - 1];
  const b = OPENING[i > 0 ? i : OPENING.length - 1];
  const u = (frame - a[0]) / Math.max(1, b[0] - a[0]);
  const lerp = (n: number) => a[n] + (b[n] - a[n]) * u;
  const scale = 1 + .055 * progress;
  const boxW = Math.max(w, h * 16 / 9) * scale;
  const boxH = Math.max(h, w * 9 / 16) * scale;
  const x = Math.max(0, w * .5 - lerp(1) * boxW);
  const y = Math.max(0, h * .5 + (lerp(2) - .5) * boxH);
  const bottom = Math.max(0, h * .5 - (lerp(3) - .5) * boxH);
  layer.style.visibility = 'visible';
  layer.style.clipPath = `inset(${y.toFixed(2)}px ${x.toFixed(2)}px ${bottom.toFixed(2)}px)`;
  // Match the visible opening even when portrait cropping makes the jambs
  // leave the viewport long before they do in the original landscape shot.
  const glide = clamp((progress - .26) / .74, 0, 1);
  const cover = 1 - 2 * Math.min(x / w, y / h, bottom / h);
  const zoom = Math.max(.81 + .26 * glide, cover + .004);
  layer.style.setProperty('--view-scale', zoom.toFixed(4));
  layer.style.setProperty('--jamb', x.toFixed(2) + 'px');
  layer.style.setProperty('--edge-opacity', String(clamp(x / 32, 0, 1)));
  layer.style.opacity = String(clamp((frame - 17) / 3, 0, 1));
}

export default function MetroHero({
  framesBase = DEFAULT_DESKTOP_FRAMES_BASE,
  mobileFramesBase = DEFAULT_MOBILE_FRAMES_BASE,
  desktopFrameCount = DEFAULT_DESKTOP_COUNT,
  mobileFrameCount = DEFAULT_MOBILE_COUNT,
  posterSrc,
  title = 'CAR 4:20',
  scrollHint = 'SCROLL DOWN',
  scrollSubHint = 'Scroll down to open the doors',
  tagline = 'Your stop. Doors open.',
  signature = DEFAULT_SIGNATURE,
  scrubDistance = 1700,
  touchScrubDistance = 360,
  unlockAfterEndPx = 90,
  canUnlock = true,
  fastForward = false,
  still, clean, resetToken, onReset, onMoved, onArrive,
  onCueClick, onFrames, onPoster, loadingCue,
  onUnlock,
  onKeyDown,
  ariaBusy,
  children,
  className,
  style,
}: MetroHeroProps) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const horizonRef = useRef<HTMLDivElement>(null);
  const cityRef = useRef<HTMLImageElement>(null);
  const lightRef = useRef<HTMLCanvasElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const taglineRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const titleParts = /^(.*?)\s+(\d+):(\d+)$/.exec(title);

  const [seqConfig] = useState(() => {
    const isMobile =
      typeof window !== 'undefined' && window.matchMedia?.('(max-width: 760px)').matches;
    return isMobile
      ? { base: mobileFramesBase, count: mobileFrameCount, isMobile: true }
      : { base: framesBase, count: desktopFrameCount, isMobile: false };
  });

  const coverPoster = posterSrc || frameUrl(seqConfig.base, 0);
  const actions = useRef({ onReset, onMoved, onUnlock, onArrive, canUnlock, fastForward, still });
  actions.current = { onReset, onMoved, onUnlock, onArrive, canUnlock, fastForward, still };
  const controls = useRef<{ wake: () => void; reset: () => void; pause: (value: boolean) => void } | null>(null);
  useEffect(() => { if (fastForward) controls.current?.wake(); }, [fastForward]);
  useEffect(() => { if (resetToken) controls.current?.reset(); }, [resetToken]);
  useEffect(() => { controls.current?.pause(still); }, [still]);

  useEffect(() => {
    const section = sectionRef.current;
    const canvasEl = canvasRef.current;
    if (!section || !canvasEl) return;
    section.focus({ preventScroll: true });
    const canvas: HTMLCanvasElement = canvasEl;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) { onFrames?.({ loaded: 0, failed: 1, total: 1 }); return; }
    const lights = lightRef.current ? createMetroLights(lightRef.current, section, cityRef.current) : undefined;
    lights?.pause(actions.current.still);
    const frameCount = seqConfig.count;
    const frames: Array<HTMLImageElement | null> = new Array(frameCount).fill(null);
    let disposed = false;
    let rafId = 0;
    let targetProgress = 0;
    let currentProgress = 0;
    let overScrollPx = 0;
    let unlocked = false;
    let moved = false;
    let rideStart: number | null = null;
    let from = 0;
    let lastTime = 0;
    let locked = false;
    let lockedScrollY = 0;
    let touchStartY = 0;
    let lastDrawnIndex = -1;
    let cssW = 0;
    let cssH = 0;
    let dpr = 1;
    let needsRedraw = true;

    const findNearestReady = (desired: number): number => {
      if (frames[desired]) return desired;
      for (let delta = 1; delta < frameCount; delta += 1) {
        const right = desired + delta;
        if (right < frameCount && frames[right]) return right;
        const left = desired - delta;
        if (left >= 0 && frames[left]) return left;
      }
      return -1;
    };

    const drawFrameIndex = (desired: number, force = false) => {
      if (!cssW || !cssH) return;
      const base = Math.floor(desired);
      const next = frames[base + 1];
      const blend = Boolean(frames[base] && next && desired !== base);
      const idx = blend ? base : findNearestReady(Math.round(desired));
      if (idx === -1) return;
      if (!force && !needsRedraw && lastDrawnIndex === (blend ? desired : idx)) return;
      const img = frames[idx];
      if (!img) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawImageProp(ctx, img, 0, 0, cssW, cssH);
      if (blend && next) {
        ctx.globalAlpha = desired - base;
        drawImageProp(ctx, next, 0, 0, cssW, cssH);
        ctx.globalAlpha = 1;
      }
      lastDrawnIndex = blend ? desired : idx;
      if (horizonRef.current) revealCity(horizonRef.current, lastDrawnIndex / (frameCount - 1), cssW, cssH);
      needsRedraw = false;
    };

    const syncCanvasSize = () => {
      const nextW = canvas.clientWidth || window.innerWidth;
      const nextH = canvas.clientHeight || window.innerHeight;
      // Bound the frame buffer independently from CSS size on larger displays.
      const nextDpr = Math.min(1.5, window.devicePixelRatio || 1, Math.sqrt(2100000 / Math.max(1, nextW * nextH)));
      const bufW = Math.max(1, Math.round(nextW * nextDpr));
      const bufH = Math.max(1, Math.round(nextH * nextDpr));
      if (canvas.width !== bufW) canvas.width = bufW;
      if (canvas.height !== bufH) canvas.height = bufH;
      cssW = nextW;
      cssH = nextH;
      dpr = nextDpr;
      needsRedraw = true;
      const desired = clamp(currentProgress, 0, 1) * (frameCount - 1);
      drawFrameIndex(desired, true);
    };

    syncCanvasSize();
    const ro = new ResizeObserver(syncCanvasSize);
    ro.observe(canvas);

    // Count decoded frames, not requests. A still intro uses just the cover.
    const failures = new Set<number>();
    let loaded = 0;
    const progress = () => {
      if (disposed) return;
      onFrames?.(actions.current.still
        ? { loaded: Number(Boolean(frames[0])), failed: Number(failures.has(0)), total: 1 }
        : { loaded, failed: failures.size, total: frameCount });
    };
    const queued = new Set<number>();
    const pending = new Map<number, () => void>();
    let fullSequence = false;
    let firstPainted = false;

    function requestSequence() {
      if (fullSequence || disposed) return;
      fullSequence = true;
      const nearest = Math.round(targetProgress * (frameCount - 1));
      const ordered = [nearest, nearest + 1, nearest - 1, frameCount - 1];
      for (const step of [4, 2, 1]) {
        for (let i = 0; i < frameCount; i += step) ordered.push(i);
      }
      queued.clear();
      enqueue(ordered);
    }

    function enqueue(order: number[]) {
      for (const idx of order) {
        if (idx >= 0 && idx < frameCount && !frames[idx] && !failures.has(idx) && !queued.has(idx)) {
          queued.add(idx);
        }
      }
      pump();
    }

    function pump() {
      if (disposed || document.hidden || (actions.current.still && !queued.has(0))) return;
      const cap = fullSequence ? (seqConfig.isMobile ? 3 : 4) : 1;
      while (pending.size < cap && queued.size) {
        const idx: number = queued.values().next().value!;
        queued.delete(idx);
        if (frames[idx] || pending.has(idx)) continue;
        void loadImage(idx).finally(pump);
      }
    }
    const loadImage = (idx: number): Promise<void> =>
      new Promise((resolve) => {
        if (disposed) {
          resolve();
          return;
        }
        const img = new Image();
        img.decoding = 'async';
        img.fetchPriority = idx === 0 ? 'high' : fullSequence ? 'auto' : 'low';
        let settled = false;
        let deadline = window.setTimeout(timedOut, 45000);
        function settle() {
          if (settled) return false;
          settled = true;
          window.clearTimeout(deadline);
          pending.delete(idx);
          img.onload = img.onerror = null;
          resolve();
          return true;
        }
        function failed() {
          if (!settle() || disposed) return;
          img.removeAttribute('src');
          failures.add(idx);
          progress();
        }
        function timedOut() {
          if (document.hidden) deadline = window.setTimeout(timedOut, 45000);
          else failed();
        }
        pending.set(idx, () => {
          settle();
          img.removeAttribute('src');
        });
        img.onload = async () => {
          try {
            await img.decode();
          } catch {
            failed();
            return;
          }
          if (!settle() || disposed) return;
          frames[idx] = img;
          loaded++;
          progress();
          if (!firstPainted) {
            firstPainted = true;
            setReady(true);
            needsRedraw = true;
            const desired = Math.round(clamp(currentProgress, 0, 1) * (frameCount - 1));
            drawFrameIndex(desired, true);
          } else {
            const desired = clamp(currentProgress, 0, 1) * (frameCount - 1);
            if (Math.abs(idx - desired) < 1 || Math.abs(idx - desired) < Math.abs(lastDrawnIndex - desired)) {
              needsRedraw = true;
              scheduleFrame();
            }
          }
        };
        img.onerror = failed;
        img.src = frameUrl(seqConfig.base, idx);
      });

    progress();
    if (actions.current.still) enqueue([0]);
    else requestSequence();
    document.addEventListener('visibilitychange', pump);

    function engageLock() {
      if (locked || typeof document === 'undefined') return;
      locked = true;
      lockedScrollY = window.scrollY;
      const b = document.body.style;
      b.position = 'fixed';
      b.top = `-${lockedScrollY}px`;
      b.left = '0';
      b.right = '0';
      b.width = '100%';
      b.height = '100%';
      b.overscrollBehavior = 'none';
    }

    function releaseLock() {
      if (!locked || typeof document === 'undefined') return;
      locked = false;
      const b = document.body.style;
      b.position = '';
      b.top = '';
      b.left = '';
      b.right = '';
      b.width = '';
      b.height = '';
      b.overscrollBehavior = '';
      window.scrollTo(0, lockedScrollY);
    }

    engageLock();

    let lastAppliedProgress = -1;
    let touchActive = false;

    const scheduleFrame = () => {
      if (disposed || rafId) return;
      rafId = requestAnimationFrame(frame);
    };
    controls.current = {
      wake: () => { requestSequence(); scheduleFrame(); },
      reset: () => {
        unlocked = false;
        rideStart = null;
        overScrollPx = 0;
        targetProgress = 0;
        lastTime = 0;
        scheduleFrame();
      },
      pause: (value) => {
        lights?.pause(value);
        progress();
        if (!value) { requestSequence(); pump(); }
      },
    };

    function addDelta(deltaY: number, distanceScale: number) {
      if (unlocked || actions.current.fastForward) {
        if (deltaY < -2) actions.current.onReset();
        return;
      }

      if (deltaY > 0 && targetProgress >= 0.99 && currentProgress >= 0.9) {
        if (actions.current.canUnlock) {
          overScrollPx += deltaY;
          if (overScrollPx >= unlockAfterEndPx && !unlocked) {
            unlocked = true;
            actions.current.onUnlock?.();
          }
        }
        return true;
      }

      if (deltaY < 0) {
        overScrollPx = 0;
      }

      if (!rafId) lastTime = 0;
      targetProgress = clamp(targetProgress + deltaY / distanceScale, 0, 1);
      if (targetProgress > 0 && !actions.current.still) requestSequence();
      scheduleFrame();
      return true;
    }

    const isInteractiveTarget = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('button, a, input'));

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      addDelta(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? cssH : 1), scrubDistance);
      e.preventDefault();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isInteractiveTarget(e.target)) {
        touchActive = false;
        return;
      }
      touchActive = true;
      touchStartY = e.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!touchActive) return;
      const y = e.touches[0]?.clientY ?? touchStartY;
      const deltaY = touchStartY - y;
      touchStartY = y;
      addDelta(deltaY, touchScrubDistance);
      e.preventDefault();
    };
    const onTouchEnd = () => {
      if (!touchActive) return;
      touchActive = false;
      if (!unlocked && actions.current.canUnlock && targetProgress >= 0.96) {
        unlocked = true;
        actions.current.onUnlock?.();
      }
    };

    const onTouchCancel = () => { touchActive = false; };
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        addDelta(280, scrubDistance);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        addDelta(-280, scrubDistance);
      } else if (e.key === ' ') {
        const tgt = e.target;
        if (tgt instanceof HTMLElement && tgt.closest('button, a, input')) {
          return;
        }
        e.preventDefault();
        addDelta(280, scrubDistance);
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onWindowKeyDown);
    section.addEventListener('touchstart', onTouchStart, { passive: true });
    section.addEventListener('touchmove', onTouchMove, { passive: false });
    section.addEventListener('touchend', onTouchEnd, { passive: true });
    section.addEventListener('touchcancel', onTouchCancel);

    function applyProgressStyles(progress: number) {
      lights?.setProgress(progress);
      if (moved !== (progress > .002)) {
        moved = !moved;
        actions.current.onMoved(moved);
      }
      const scale = 1 + progress * 0.055;
      canvas.style.transform = `scale(${scale.toFixed(4)})`;

      if (titleRef.current) {
        const t = 1 - clamp(progress / 0.35, 0, 1);
        titleRef.current.style.opacity = t.toFixed(3);
        titleRef.current.style.transform = `translate3d(0, ${((1 - t) * -22).toFixed(1)}px, 0) scale(${(0.96 + t * 0.04).toFixed(4)})`;
      }
      if (hintRef.current) {
        const hintOpacity = 1 - clamp(progress / .19, 0, 1);
        hintRef.current.style.opacity = hintOpacity.toFixed(3);
        // Loading renders a non-interactive label. Only a scrubbed-out cue needs to be inert.
        hintRef.current.inert = hintOpacity < .1;
      }
      if (taglineRef.current) {
        const t = clamp((progress - 0.82) / 0.18, 0, 1);
        taglineRef.current.style.opacity = t.toFixed(3);
        taglineRef.current.style.transform = `translate3d(0, ${((1 - t) * 18).toFixed(1)}px, 0) scale(${(0.97 + t * 0.03).toFixed(4)})`;
      }
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
      }
    }

    function frame(now: number) {
      rafId = 0;
      if (disposed) return;
      const dt = lastTime ? Math.min(100, now - lastTime) : 16;
      lastTime = now;
      if (actions.current.fastForward) {
        if (rideStart === null) {
          rideStart = now;
          from = currentProgress;
        }
        // Include time to see the skyline before handing over to the live stage.
        const duration = Math.max(300, 2320 * (1 - from));
        const elapsed = now - rideStart;
        const u = Math.min(1, elapsed / duration);
        currentProgress = from + (1 - from) * (u * .44 + .56 * u * u * (3 - 2 * u));
        targetProgress = currentProgress;
        if (elapsed >= duration + 260) {
          actions.current.onArrive();
          return;
        }
      } else {
        const diff = targetProgress - currentProgress;
        currentProgress = actions.current.still || Math.abs(diff) < .0005
          ? targetProgress : currentProgress + diff * (1 - Math.exp(-dt / 85));
      }
      drawFrameIndex(currentProgress * (frameCount - 1));
      if (currentProgress !== lastAppliedProgress) {
        lastAppliedProgress = currentProgress;
        applyProgressStyles(currentProgress);
      }
      if (actions.current.fastForward || currentProgress !== targetProgress) scheduleFrame();
    }

    scheduleFrame();
    return () => {
      disposed = true;
      controls.current = null;
      lights?.dispose();
      document.removeEventListener('visibilitychange', pump);
      for (const cancel of pending.values()) cancel();
      pending.clear();
      queued.clear();
      frames.fill(null);
      ro.disconnect();
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onWindowKeyDown);
      section.removeEventListener('touchstart', onTouchStart);
      section.removeEventListener('touchmove', onTouchMove);
      section.removeEventListener('touchend', onTouchEnd);
      section.removeEventListener('touchcancel', onTouchCancel);
      cancelAnimationFrame(rafId);
      releaseLock();
    };
  }, [scrubDistance, touchScrubDistance, unlockAfterEndPx, seqConfig, onFrames]);

  const cue = (
    <>
      <span className="metro-door-label">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 3v18m4-18v18M6 9l-3 3 3 3m12-6 3 3-3 3" />
        </svg>
        {scrollHint}
      </span>
      <span className="metro-door-hint">{scrollSubHint}</span>
      <svg className="metro-arrow" width="18" height="22" viewBox="0 0 18 22"
        fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" aria-hidden="true">
        <path d="M9 2v13M4 10l5 5 5-5M5 16l4 4 4-4" />
      </svg>
    </>
  );

  return (
    <div ref={sectionRef} tabIndex={-1} role="dialog" aria-modal="true"
      aria-labelledby="moscow-intro-title" aria-busy={ariaBusy} onKeyDown={onKeyDown}
      className={className} style={style} data-clean={clean || undefined} data-still={still || undefined}>
      <div className="metro-film" aria-hidden="true" style={{ backgroundImage: `url("${coverPoster}")` }}>
        <canvas ref={canvasRef} className="metro-frames" style={{ opacity: ready ? 1 : 0 }} />
        <div className="metro-grade" />
        <div ref={horizonRef} className="metro-horizon">
          <img ref={cityRef} src={CITY_POSTER} alt="" decoding="async"
            onLoad={(event) => {
              const image = event.currentTarget;
              void image.decode().then(() => onPoster?.(true), () => onPoster?.(image.naturalWidth > 0));
            }}
            onError={(event) => { event.currentTarget.hidden = true; onPoster?.(false); }} />
        </div>
        <canvas ref={lightRef} className="metro-light" />
      </div>
      <div className="metro-overlay" inert={clean}>
        <div className="metro-brand">
          <RadioMark size={30} />
          <span data-preloader-logo className="moscow-intro__station-mark">ToniVecherRadio</span>
        </div>
        <div className="metro-headline" ref={titleRef}>
          <h2 id="moscow-intro-title" aria-label={title} className="moscow-intro__title-text num-tabular">
            {titleParts ? <>
              <span className="metro-car-label">{titleParts[1]}</span>
              <span className="metro-time">{titleParts[2]}<span className="moscow-intro__title-colon">:</span>{titleParts[3]}</span>
            </> : title}
          </h2>
        </div>
        <div className="metro-arrival" ref={taglineRef}>
          <span className="moscow-intro__tagline-text">{tagline}</span>
        </div>
        <div ref={hintRef} className="moscow-intro__scroll-cue">
          {loadingCue ?? (onCueClick ? (
            <button type="button" className="moscow-intro__scroll-pill moscow-intro__scroll-pill--interactive"
              onClick={onCueClick}>{cue}</button>
          ) : <div className="moscow-intro__scroll-pill">{cue}</div>)}
        </div>
        {signature && (
          <a
            className="metro-signature creator-credit"
            href={signature.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={
              signature.prefix
                ? `${signature.prefix} ${signature.name} on Telegram`
                : signature.name
            }
          >
            {signature.prefix && (
              <>
                <span className="creator-credit__prefix">{signature.prefix}</span>{' '}
              </>
            )}
            <span className="creator-credit__handle">{signature.name}</span>
          </a>
        )}
        <div className="metro-track" aria-hidden="true"><div ref={progressBarRef} /></div>
      </div>
      {children}
    </div>
  );
}
