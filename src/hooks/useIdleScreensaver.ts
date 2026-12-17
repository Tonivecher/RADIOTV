import { useCallback, useEffect, useState } from 'react';
import { safeStorage } from '../utils/storage';

interface UseIdleScreensaverOptions {
  enabled: boolean;
  interactive: boolean;
  /** Inactivity threshold before entering screensaver mode (default: 12 seconds). */
  timeoutMs?: number;
}

const DEFAULT_IDLE_MS = 12 * 1000;
const AUTO_KEY = 'radiotv_auto_waves';
const POINTER_MOVE_THRESHOLD_PX = 3;

/**
 * Tracks user inactivity while on the live radio stage.
 * After `timeoutMs` without pointer/touch/keyboard/wheel activity, enters screensaver mode
 * with a music-reactive macro view when playback and motion are enabled.
 * The interactive scene owns pointer gestures until the listener returns to the player.
 */
export function useIdleScreensaver({
  enabled,
  interactive,
  timeoutMs = DEFAULT_IDLE_MS,
}: UseIdleScreensaverOptions) {
  const [isIdle, setIsIdle] = useState(false);
  const [automatic, setAutomatic] = useState(() => safeStorage.getItem(AUTO_KEY) !== 'off');
  // A track handoff can briefly change playback readiness. Only entering/leaving
  // the interactive view should replace the inactivity timer and its listeners.
  const inWaves = interactive && isIdle;

  useEffect(() => {
    if (!enabled) {
      setIsIdle(false);
      return;
    }

    if (inWaves) {
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') setIsIdle(false);
      };
      const onVisibility = () => {
        if (document.hidden) setIsIdle(false);
      };
      window.addEventListener('keydown', onKey);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.removeEventListener('keydown', onKey);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }

    if (!automatic) {
      setIsIdle(false);
      return;
    }

    let timer: number | undefined;
    let lastPointerX: number | null = null;
    let lastPointerY: number | null = null;
    let ignoreScrollUntil = 0;

    const isEditingField = () => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
    };

    const scheduleIdle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (
          document.hidden ||
          isEditingField() ||
          document.documentElement.hasAttribute('data-globe-drag')
        ) {
          scheduleIdle();
          return;
        }
        if (window.scrollY > 48) {
          ignoreScrollUntil = Date.now() + 2000;
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        setIsIdle(true);
      }, timeoutMs);
    };

    const wake = () => {
      setIsIdle(false);
      scheduleIdle();
    };

    const onPointerMove = (e: MouseEvent) => {
      if (lastPointerX === null || lastPointerY === null) {
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        wake();
        return;
      }
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      if (dx * dx + dy * dy < POINTER_MOVE_THRESHOLD_PX * POINTER_MOVE_THRESHOLD_PX) {
        return;
      }
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      wake();
    };

    const onScroll = () => {
      if (Date.now() < ignoreScrollUntil) {
        return;
      }
      wake();
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        wake();
      }
    };

    scheduleIdle();

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('mousemove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', wake, { passive: true });
    window.addEventListener('touchstart', wake, { passive: true });
    window.addEventListener('wheel', wake, { passive: true });
    window.addEventListener('keydown', wake);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('touchstart', wake);
      window.removeEventListener('wheel', wake);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, inWaves, automatic, timeoutMs]);

  const enter = useCallback(() => setIsIdle(true), []);
  const exit = useCallback(() => setIsIdle(false), []);
  return {
    isIdle,
    automatic,
    toggleAutomatic: () => {
      safeStorage.setItem(AUTO_KEY, automatic ? 'off' : 'on');
      setAutomatic(!automatic);
    },
    enter,
    exit,
  };
}
