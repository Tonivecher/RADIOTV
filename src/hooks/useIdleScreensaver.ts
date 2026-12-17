import { useEffect, useState } from 'react';
import { safeStorage } from '../utils/storage';

interface UseIdleScreensaverOptions {
  enabled: boolean;
  onIdle: () => void;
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
  onIdle,
  timeoutMs = DEFAULT_IDLE_MS,
}: UseIdleScreensaverOptions) {
  const [automatic, setAutomatic] = useState(() => safeStorage.getItem(AUTO_KEY) === 'on');

  useEffect(() => {
    if (!enabled || !automatic) return;
    let timer: number | undefined;
    let lastPointerX: number | null = null;
    let lastPointerY: number | null = null;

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
        onIdle();
      }, timeoutMs);
    };

    const onPointerMove = (e: MouseEvent) => {
      if (lastPointerX === null || lastPointerY === null) {
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        scheduleIdle();
        return;
      }
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      if (dx * dx + dy * dy < POINTER_MOVE_THRESHOLD_PX * POINTER_MOVE_THRESHOLD_PX) {
        return;
      }
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      scheduleIdle();
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        scheduleIdle();
      }
    };

    scheduleIdle();

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('mousemove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', scheduleIdle, { passive: true });
    window.addEventListener('touchstart', scheduleIdle, { passive: true });
    window.addEventListener('wheel', scheduleIdle, { passive: true });
    window.addEventListener('keydown', scheduleIdle);
    window.addEventListener('scroll', scheduleIdle, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('pointerdown', scheduleIdle);
      window.removeEventListener('touchstart', scheduleIdle);
      window.removeEventListener('wheel', scheduleIdle);
      window.removeEventListener('keydown', scheduleIdle);
      window.removeEventListener('scroll', scheduleIdle);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, automatic, timeoutMs, onIdle]);

  return {
    automatic,
    toggleAutomatic: () => {
      safeStorage.setItem(AUTO_KEY, automatic ? 'off' : 'on');
      setAutomatic(!automatic);
    },
  };
}
