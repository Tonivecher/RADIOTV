import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import {
  MotionConfig,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionValue,
} from 'framer-motion';
import { useI18n } from '../i18n/I18nContext';
import { useMotionEnvironment, type SensorStatus } from './MotionEnvironment';

type MotionState = {
  x: MotionValue<number>;
  y: MotionValue<number>;
  backgroundX: MotionValue<number>;
  backgroundY: MotionValue<number>;
  enabled: boolean;
  visible: boolean;
  sensorStatus: SensorStatus;
  sensorWanted: boolean;
  motionPaused: boolean;
  reducedMotion: boolean;
  toggleSensor: () => void;
  prepareSensorPermission: () => void;
  setBackgroundPaused: (paused: boolean) => void;
};

const SpatialContext = createContext<MotionState | null>(null);

export function useSpatialMotion() {
  const ctx = useContext(SpatialContext);
  if (!ctx) {
    throw new Error('useSpatialMotion must be used within SpatialMotionProvider');
  }
  return ctx;
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

export function StudioMotionScope({ children }: { children: ReactNode }) {
  const { reducedMotion } = useMotionEnvironment();
  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
      <SpatialMotionProvider>{children}</SpatialMotionProvider>
    </MotionConfig>
  );
}

export function SpatialMotionProvider({
  children,
  reduced,
}: {
  children: ReactNode;
  reduced?: boolean;
}) {
  const existing = useContext(SpatialContext);
  if (existing) {
    return <>{children}</>;
  }
  return (
    <SpatialMotionProviderInner reduced={reduced}>
      {children}
    </SpatialMotionProviderInner>
  );
}

function SpatialMotionProviderInner({
  children,
  reduced,
}: {
  children: ReactNode;
  reduced?: boolean;
}) {
  const env = useMotionEnvironment();
  const { getMotionTargets, subscribeMotionTargets } = env;
  const reducedMotion = reduced ?? env.reducedMotion;
  const initialTargets = getMotionTargets();

  const x = useMotionValue(initialTargets.x);
  const y = useMotionValue(initialTargets.y);
  const smoothX = useSpring(x, { stiffness: 60, damping: 24 });
  const smoothY = useSpring(y, { stiffness: 60, damping: 24 });

  const bx = useMotionValue(initialTargets.bx);
  const by = useMotionValue(initialTargets.by);
  const scrollDepth = useMotionValue(initialTargets.scrollDepth);
  const combinedY = useTransform([by, scrollDepth], ([tilt, scroll]) =>
    clamp(Number(tilt) + Number(scroll), 32)
  );
  const backgroundX = useSpring(bx, { stiffness: 30, damping: 24 });
  const backgroundY = useSpring(combinedY, { stiffness: 30, damping: 24 });

  useEffect(() => {
    const sync = () => {
      const target = getMotionTargets();
      x.set(target.x);
      y.set(target.y);
      bx.set(target.bx);
      by.set(target.by);
      scrollDepth.set(target.scrollDepth);
    };
    sync();
    return subscribeMotionTargets(sync);
  }, [getMotionTargets, subscribeMotionTargets, x, y, bx, by, scrollDepth]);

  useEffect(() => {
    if (env.motionPaused) {
      bx.set(0);
      by.set(0);
      scrollDepth.set(0);
      if (reducedMotion || !env.visible) {
        backgroundX.jump(0);
        backgroundY.jump(0);
      }
    }
  }, [env.motionPaused, reducedMotion, env.visible, bx, by, scrollDepth, backgroundX, backgroundY]);

  return (
    <SpatialContext.Provider
      value={{
        x: smoothX,
        y: smoothY,
        backgroundX,
        backgroundY,
        enabled: env.enabled,
        visible: env.visible,
        sensorStatus: env.sensorStatus,
        sensorWanted: env.sensorWanted,
        motionPaused: env.motionPaused,
        reducedMotion,
        toggleSensor: env.toggleSensor,
        prepareSensorPermission: env.prepareSensorPermission,
        setBackgroundPaused: env.setBackgroundPaused,
      }}
    >
      {children}
    </SpatialContext.Provider>
  );
}

export function BackgroundMotionControl() {
  const { t } = useI18n();
  const { sensorStatus, sensorWanted, motionPaused, toggleSensor } = useSpatialMotion();
  const [hintVisible, setHintVisible] = useState(false);
  const hintTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      window.clearTimeout(hintTimerRef.current);
    };
  }, []);

  const handleToggle = () => {
    toggleSensor();
    setHintVisible(true);
    window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => {
      setHintVisible(false);
    }, 3200);
  };

  const status = motionPaused
    ? t.motion.paused
    : t.motion.sensor[sensorStatus];
  const showStatus =
    hintVisible &&
    !motionPaused &&
    ['gesture', 'requesting', 'waiting', 'denied', 'unavailable'].includes(sensorStatus);

  return (
    <div className="background-motion-control">
      <button
        type="button"
        className="background-toggle background-motion-toggle"
        onClick={handleToggle}
        aria-pressed={sensorWanted}
        aria-label={sensorWanted ? t.motion.toggleOffAria : t.motion.toggleOnAria}
        title={status}
        disabled={motionPaused && !sensorWanted}
        aria-busy={sensorStatus === 'requesting'}
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <rect x="7" y="3" width="10" height="18" rx="3" transform="rotate(-14 12 12)" />
          <path d="m3 9-1 3 2 2m17-5 1 3-2 2M11 17h2" />
        </svg>
        <span>{t.motion.btnTilt}</span>
      </button>
      <span
        className={showStatus ? 'background-motion-status' : 'visually-hidden'}
        role="status"
      >
        {status}
      </span>
    </div>
  );
}

let panelSequence = 0;

/** Drift, depth and hover tilt own separate transform layers. No render follows pointermove. */
export function FloatPanel({
  children,
  className = '',
  depth = 1,
  'aria-label': label,
}: {
  children: ReactNode;
  className?: string;
  depth?: number;
} & Pick<HTMLAttributes<HTMLDivElement>, 'aria-label'>) {
  const { x, y, enabled, visible } = useSpatialMotion();
  const root = useRef<HTMLDivElement>(null);
  const bounds = useRef<DOMRect | null>(null);
  const frozen = useRef(false);
  const hovered = useRef(false);
  const updateTargets = useRef<() => void>(() => {});
  const [inView, setInView] = useState(true);
  const [phase] = useState(() => ++panelSequence);

  const tx = useMotionValue(0);
  const ty = useMotionValue(0);
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const smoothTx = useSpring(tx, { stiffness: 80, damping: 24 });
  const smoothTy = useSpring(ty, { stiffness: 80, damping: 24 });
  const smoothRx = useSpring(rx, { stiffness: 96, damping: 25 });
  const smoothRy = useSpring(ry, { stiffness: 96, damping: 25 });

  useEffect(() => {
    const element = root.current;
    if (!element) {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: '60px' }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!enabled) {
      updateTargets.current = () => {};
      tx.set(0);
      ty.set(0);
      rx.set(0);
      ry.set(0);
      return;
    }
    const update = () => {
      if (!inView || frozen.current) {
        return;
      }
      tx.set((x.get() / window.innerWidth - 0.5) * depth * 5);
      ty.set((y.get() / window.innerHeight - 0.5) * depth * 4);
      const b = bounds.current;
      if (b && hovered.current) {
        ry.set(Math.max(-2, Math.min(2, ((x.get() - b.left - b.width / 2) / b.width) * 4)));
        rx.set(Math.max(-2, Math.min(2, (-(y.get() - b.top - b.height / 2) / b.height) * 4)));
      }
    };
    updateTargets.current = update;
    update();
    const offX = x.on('change', update);
    const offY = y.on('change', update);
    return () => {
      updateTargets.current = () => {};
      offX();
      offY();
    };
  }, [enabled, inView, x, y, tx, ty, rx, ry, depth]);

  const freeze = () => {
    frozen.current = true;
    root.current?.setAttribute('data-frozen', 'true');
  };

  const thaw = () => {
    if (
      root.current?.matches(':focus-within') ||
      root.current?.hasAttribute('data-dragging')
    ) {
      return;
    }
    frozen.current = false;
    root.current?.removeAttribute('data-frozen');
    if (!hovered.current) {
      rx.set(0);
      ry.set(0);
    }
    updateTargets.current();
  };

  const dragCleanup = useRef<(() => void) | null>(null);

  useEffect(() => {
    const leave = () => {
      hovered.current = false;
      bounds.current = null;
      rx.set(0);
      ry.set(0);
    };
    window.addEventListener('blur', leave);
    return () => {
      window.removeEventListener('blur', leave);
      dragCleanup.current?.();
    };
  }, [rx, ry]);

  const beginDrag = () => {
    dragCleanup.current?.();
    root.current?.setAttribute('data-dragging', 'true');
    freeze();
    const finish = () => {
      root.current?.removeAttribute('data-dragging');
      thaw();
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      window.removeEventListener('blur', finish);
      dragCleanup.current = null;
    };
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('blur', finish);
    dragCleanup.current = () => {
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      window.removeEventListener('blur', finish);
    };
  };

  const slotClasses = className
    .split(' ')
    .filter(Boolean)
    .map((s) => `float-slot--${s}`)
    .join(' ');

  return (
    <div
      ref={root}
      aria-label={label}
      className={`float-slot ${slotClasses}`.trim()}
      data-paused={!enabled || !visible || !inView ? 'true' : undefined}
      onPointerEnter={() => {
        if (enabled && root.current) {
          bounds.current = root.current.getBoundingClientRect();
        }
        hovered.current = true;
      }}
      onPointerLeave={() => {
        hovered.current = false;
        if (!frozen.current) {
          rx.set(0);
          ry.set(0);
        }
      }}
      onFocusCapture={freeze}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          queueMicrotask(thaw);
        }
      }}
      onPointerDownCapture={beginDrag}
      onPointerUpCapture={() => {
        root.current?.removeAttribute('data-dragging');
        thaw();
      }}
      onPointerCancelCapture={() => {
        root.current?.removeAttribute('data-dragging');
        thaw();
      }}
    >
      <div className={`float-drift float-drift--${phase % 3}`}>
        <motion.div style={{ x: smoothTx, y: smoothTy }}>
          <motion.div
            className={className}
            style={{
              rotateX: smoothRx,
              rotateY: smoothRy,
              transformPerspective: 1100,
            }}
          >
            {children}
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}

export function MagneticMark({ children }: { children: ReactNode }) {
  const { backgroundX, backgroundY, enabled } = useSpatialMotion();
  const x = useTransform(backgroundX, (v) => (enabled ? -v * 1.7 : 0));
  const y = useTransform(backgroundY, (v) => (enabled ? -v * 1.7 : 0));
  const rotate = useTransform(backgroundX, (v) => (enabled ? -v * 0.9 : 0));

  return (
    <motion.span className="magnetic-mark" style={{ x, y, rotate }}>
      {children}
    </motion.span>
  );
}
