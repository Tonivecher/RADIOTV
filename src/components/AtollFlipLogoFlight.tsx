import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const STATION_NAME = 'ToniVecherRadio';

interface AtollFlipLogoFlightProps {
  /** Incremented each time BootPreloader begins opening its doors (`onReveal`). */
  flightNonce: number;
  reducedMotion: boolean;
  onFlightDone?: () => void;
}

interface SourceCoords {
  cx: number;
  cy: number;
  height: number;
}

function hideElement(el: HTMLElement) {
  el.style.opacity = '0';
  el.style.visibility = 'hidden';
}

function clearTargetStyles(el: HTMLElement) {
  el.style.removeProperty('opacity');
  el.style.removeProperty('visibility');
}

/**
 * Atoll Digital FLIP Logo Flight (`pageTransitionOutHome` in `main.js`, lines 221-245).
 * Measures source `getBoundingClientRect()` of `[data-preloader-logo]` in `BootPreloader`
 * and destination `[data-target-heading]` (`StationWordmark` in `AmbientHeader`),
 * then flies individual letters smoothly across the viewport using the Web Animations API
 * (`duration: 1000ms, delay: idx * 30ms, easing: 'cubic-bezier(0.76, 0, 0.24, 1)'`).
 */
export const AtollFlipLogoFlight: React.FC<AtollFlipLogoFlightProps> = ({
  flightNonce,
  reducedMotion,
  onFlightDone,
}) => {
  const [activeNonce, setActiveNonce] = useState(0);
  const flightRef = useRef<HTMLDivElement | null>(null);
  const sourceCoordsRef = useRef<SourceCoords | null>(null);
  const onDoneRef = useRef(onFlightDone);
  onDoneRef.current = onFlightDone;

  // Capture source coordinates synchronously when flightNonce increments, then mount portal
  useEffect(() => {
    if (flightNonce <= 0) {
      return;
    }
    if (reducedMotion) {
      const targetEl = document.querySelector<HTMLElement>('[data-target-heading]');
      if (targetEl) {
        clearTargetStyles(targetEl);
      }
      onDoneRef.current?.();
      return;
    }

    const preloaderLogo = document.querySelector<HTMLElement>('[data-preloader-logo]');
    const rect = preloaderLogo?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      sourceCoordsRef.current = {
        cx: rect.left + rect.width / 2,
        cy: rect.top + rect.height / 2,
        height: rect.height,
      };
      if (preloaderLogo) {
        hideElement(preloaderLogo);
      }
    } else {
      sourceCoordsRef.current = {
        cx: window.innerWidth / 2,
        cy: window.innerHeight * 0.42,
        height: 26,
      };
    }

    setActiveNonce(flightNonce);
  }, [flightNonce, reducedMotion]);

  // Once portal DOM (`flightRef.current`) is mounted, measure target & run FLIP animation
  useLayoutEffect(() => {
    if (activeNonce <= 0) {
      return;
    }
    const flightEl = flightRef.current;
    const destEl = document.querySelector<HTMLElement>('[data-target-heading]');
    if (!flightEl || !destEl) {
      if (destEl) clearTargetStyles(destEl);
      setActiveNonce(0);
      onDoneRef.current?.();
      return;
    }

    const destRect = destEl.getBoundingClientRect();
    if (destRect.width === 0 || destRect.height === 0) {
      clearTargetStyles(destEl);
      setActiveNonce(0);
      onDoneRef.current?.();
      return;
    }

    const src = sourceCoordsRef.current || {
      cx: window.innerWidth / 2,
      cy: window.innerHeight * 0.42,
      height: 26,
    };

    const destCx = destRect.left + destRect.width / 2;
    const destCy = destRect.top + destRect.height / 2;
    const startX = src.cx - destCx;
    const startY = src.cy - destCy;
    const startScale = Math.min(2.15, Math.max(1.25, src.height / destRect.height));

    flightEl.style.left = `${destRect.left}px`;
    flightEl.style.top = `${destRect.top}px`;
    flightEl.style.height = `${destRect.height}px`;

    const letters = Array.from(flightEl.querySelectorAll<HTMLElement>('.letter-path'));
    hideElement(destEl);

    const startTransform = `translate3d(${startX}px, ${startY}px, 0) scale(${startScale})`;
    const endTransform = 'translate3d(0, 0, 0) scale(1)';
    const animations: Animation[] = [];
    let finished = false;
    let fallbackTimer = 0;

    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(fallbackTimer);
      clearTargetStyles(destEl);
      setActiveNonce(0);
      onDoneRef.current?.();
    };

    if (letters.length === 0) {
      finish();
      return;
    }

    const totalDuration = 1000 + Math.max(0, letters.length - 1) * 30;
    fallbackTimer = window.setTimeout(finish, totalDuration + 120);

    let canAnimate = true;
    for (let idx = 0; idx < letters.length; idx += 1) {
      const el = letters[idx];
      el.style.opacity = '1';
      el.style.visibility = 'visible';
      el.style.transform = startTransform;
      if (typeof el.animate !== 'function') {
        canAnimate = false;
        break;
      }
      try {
        const anim = el.animate(
          [
            { transform: startTransform, opacity: 1 },
            { transform: endTransform, opacity: 1 },
          ],
          {
            duration: 1000,
            delay: idx * 30,
            easing: 'cubic-bezier(0.76, 0, 0.24, 1)',
            fill: 'both',
          }
        );
        animations.push(anim);
      } catch {
        canAnimate = false;
        break;
      }
    }

    if (!canAnimate) {
      finish();
    } else {
      const lastAnim = animations[animations.length - 1];
      lastAnim.addEventListener('finish', finish, { once: true });
    }

    return () => {
      finished = true;
      window.clearTimeout(fallbackTimer);
      for (const anim of animations) {
        anim.cancel();
      }
      const targetNow = document.querySelector<HTMLElement>('[data-target-heading]');
      if (targetNow) {
        clearTargetStyles(targetNow);
      }
    };
  }, [activeNonce]);

  if (activeNonce <= 0 || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div className="atoll-flip-logo-layer" aria-hidden="true">
      <div ref={flightRef} className="logo-transition-name">
        {Array.from(STATION_NAME).map((ch, idx) => (
          <span key={idx} className="letter-path">
            {ch}
          </span>
        ))}
      </div>
    </div>,
    document.body
  );
};
