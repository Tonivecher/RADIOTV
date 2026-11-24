import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReducedMotion } from 'framer-motion';
import gsap from 'gsap';

const STATION_NAME = 'ToniVecherRadio';

interface AtollFlipLogoFlightProps {
  /** Incremented each time BootPreloader begins opening its doors (`onReveal`). */
  flightNonce: number;
  onFlightDone?: () => void;
}

interface SourceCoords {
  cx: number;
  cy: number;
  height: number;
}

/**
 * Atoll Digital FLIP Logo Flight (`pageTransitionOutHome` in `main.js`, lines 221-245).
 * Measures source `getBoundingClientRect()` of `[data-preloader-logo]` in `BootPreloader`
 * and destination `[data-target-heading]` (`StationWordmark` in `AmbientHeader`),
 * then flies individual letters smoothly across the viewport (`duration: 1.0, stagger: 0.03, ease: 'power4.inOut'`).
 */
export const AtollFlipLogoFlight: React.FC<AtollFlipLogoFlightProps> = ({
  flightNonce,
  onFlightDone,
}) => {
  const reducedMotion = Boolean(useReducedMotion());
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
        gsap.set(targetEl, { clearProps: 'opacity,visibility' });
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
      gsap.set(preloaderLogo, { autoAlpha: 0 });
    } else {
      sourceCoordsRef.current = {
        cx: window.innerWidth / 2,
        cy: window.innerHeight * 0.42,
        height: 26,
      };
    }

    setActiveNonce(flightNonce);
  }, [flightNonce, reducedMotion]);

  // Once portal DOM (`flightRef.current`) is mounted, measure target & run FLIP timeline
  useLayoutEffect(() => {
    if (activeNonce <= 0) {
      return;
    }
    const flightEl = flightRef.current;
    const destEl = document.querySelector<HTMLElement>('[data-target-heading]');
    if (!flightEl || !destEl) {
      if (destEl) gsap.set(destEl, { clearProps: 'opacity,visibility' });
      setActiveNonce(0);
      onDoneRef.current?.();
      return;
    }

    const destRect = destEl.getBoundingClientRect();
    if (destRect.width === 0 || destRect.height === 0) {
      gsap.set(destEl, { clearProps: 'opacity,visibility' });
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

    const letters = flightEl.querySelectorAll<HTMLElement>('.letter-path');
    gsap.set(destEl, { autoAlpha: 0 });
    gsap.set(letters, {
      x: startX,
      y: startY,
      scale: startScale,
      autoAlpha: 1,
    });

    const tl = gsap.timeline({
      onComplete: () => {
        gsap.set(destEl, { clearProps: 'opacity,visibility' });
        setActiveNonce(0);
        onDoneRef.current?.();
      },
    });

    tl.to(letters, {
      x: 0,
      y: 0,
      scale: 1,
      duration: 1.0,
      stagger: 0.03,
      ease: 'power4.inOut',
    });

    return () => {
      tl.kill();
      const targetNow = document.querySelector<HTMLElement>('[data-target-heading]');
      if (targetNow) {
        gsap.set(targetNow, { clearProps: 'opacity,visibility' });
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
