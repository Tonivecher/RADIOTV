import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { safeStorage } from '../utils/storage';

export type SensorStatus =
  | 'gesture'
  | 'off'
  | 'requesting'
  | 'waiting'
  | 'on'
  | 'denied'
  | 'unavailable';

export interface MotionTargets {
  x: number;
  y: number;
  bx: number;
  by: number;
  scrollDepth: number;
}

export interface MotionEnvironmentState {
  enabled: boolean;
  visible: boolean;
  fine: boolean;
  backgroundPaused: boolean;
  sensorStatus: SensorStatus;
  sensorWanted: boolean;
  motionPaused: boolean;
  reducedMotion: boolean;
  toggleSensor: () => void;
  prepareSensorPermission: () => void;
  setBackgroundPaused: (paused: boolean) => void;
  getMotionTargets: () => Readonly<MotionTargets>;
  subscribeMotionTargets: (listener: () => void) => () => void;
}

const MotionEnvironmentContext = createContext<MotionEnvironmentState | null>(null);

export function useMotionEnvironment(): MotionEnvironmentState {
  const ctx = useContext(MotionEnvironmentContext);
  if (!ctx) {
    throw new Error('useMotionEnvironment must be used within MotionEnvironmentProvider');
  }
  return ctx;
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

type OrientationConstructor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<PermissionState>;
};

export function MotionEnvironmentProvider({
  children,
  reduced,
}: {
  children: ReactNode;
  reduced: boolean;
}) {
  const [fine, setFine] = useState(
    () => window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
  const [visible, setVisible] = useState(!document.hidden);
  const [backgroundPaused, setBackgroundPaused] = useState(
    () => safeStorage.getItem('radiotv_video_paused') === '1'
  );
  const [sensorWanted, setSensorWanted] = useState(
    () =>
      window.matchMedia('(pointer: coarse)').matches &&
      safeStorage.getItem('radiotv_tilt_enabled') !== '0'
  );
  const [permissionGranted, setPermissionGranted] = useState(() => {
    const orientation = window.DeviceOrientationEvent as OrientationConstructor | undefined;
    return Boolean(orientation) && typeof orientation?.requestPermission !== 'function';
  });

  const permissionGrantedRef = useRef(permissionGranted);
  const permissionPending = useRef(false);
  const [sensorAvailable, setSensorAvailable] = useState(true);
  const [sensorStatus, setSensorStatus] = useState<SensorStatus>(() =>
    !sensorWanted ? 'off' : permissionGranted ? 'waiting' : 'gesture'
  );
  const permissionAttempt = useRef(0);
  const mounted = useRef(true);

  const targetsRef = useRef<MotionTargets>({
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
    bx: 0,
    by: 0,
    scrollDepth: 0,
  });
  const subscribersRef = useRef<Set<() => void>>(new Set());

  const updateTargets = useCallback((patch: Partial<MotionTargets>) => {
    const target = targetsRef.current;
    let changed = false;
    if (patch.x !== undefined && patch.x !== target.x) {
      target.x = patch.x;
      changed = true;
    }
    if (patch.y !== undefined && patch.y !== target.y) {
      target.y = patch.y;
      changed = true;
    }
    if (patch.bx !== undefined && patch.bx !== target.bx) {
      target.bx = patch.bx;
      changed = true;
    }
    if (patch.by !== undefined && patch.by !== target.by) {
      target.by = patch.by;
      changed = true;
    }
    if (patch.scrollDepth !== undefined && patch.scrollDepth !== target.scrollDepth) {
      target.scrollDepth = patch.scrollDepth;
      changed = true;
    }
    if (!changed) return;
    subscribersRef.current.forEach((listener) => listener());
  }, []);

  const getMotionTargets = useCallback((): Readonly<MotionTargets> => targetsRef.current, []);

  const subscribeMotionTargets = useCallback((listener: () => void) => {
    subscribersRef.current.add(listener);
    return () => {
      subscribersRef.current.delete(listener);
    };
  }, []);

  const enabled = fine && !reduced && visible;
  const motionPaused = Boolean(reduced) || !visible || backgroundPaused;

  const sensorWantedRef = useRef(sensorWanted);
  sensorWantedRef.current = sensorWanted;
  const motionPausedRef = useRef(motionPaused);
  motionPausedRef.current = motionPaused;

  useEffect(() => {
    mounted.current = true;
    const query = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setFine(query.matches);
    const visibility = () => setVisible(!document.hidden);
    query.addEventListener('change', update);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      mounted.current = false;
      permissionAttempt.current += 1;
      query.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  const requestSensorPermission = useCallback((wanted = sensorWantedRef.current) => {
    if (
      !wanted ||
      permissionGrantedRef.current ||
      permissionPending.current ||
      motionPausedRef.current
    ) {
      return;
    }
    const orientation = window.DeviceOrientationEvent as OrientationConstructor | undefined;
    if (!window.isSecureContext || !orientation) {
      setSensorAvailable(false);
      setSensorStatus('unavailable');
      return;
    }
    if (typeof orientation.requestPermission !== 'function') {
      return;
    }

    const attempt = ++permissionAttempt.current;
    permissionPending.current = true;
    setSensorStatus('requesting');

    const finish = (permission: PermissionState) => {
      if (!mounted.current || attempt !== permissionAttempt.current) {
        return;
      }
      permissionPending.current = false;
      if (permission !== 'granted') {
        setSensorStatus('denied');
        return;
      }
      permissionGrantedRef.current = true;
      setPermissionGranted(true);
      setSensorAvailable(true);
      setSensorStatus('waiting');
    };

    // Both the boot entry and the toggle call this synchronously from their click.
    try {
      void orientation
        .requestPermission()
        .then(finish)
        .catch(() => finish('denied'));
    } catch {
      finish('denied');
    }
  }, []);

  const prepareSensorPermission = useCallback(() => {
    requestSensorPermission();
  }, [requestSensorPermission]);

  const toggleSensor = useCallback(() => {
    if (sensorWantedRef.current) {
      permissionAttempt.current += 1;
      permissionPending.current = false;
      safeStorage.setItem('radiotv_tilt_enabled', '0');
      setSensorWanted(false);
      setSensorStatus('off');
      return;
    }
    if (motionPausedRef.current) {
      return;
    }
    safeStorage.setItem('radiotv_tilt_enabled', '1');
    setSensorWanted(true);
    setSensorAvailable(true);
    setSensorStatus(permissionGrantedRef.current ? 'waiting' : 'gesture');
    requestSensorPermission(true);
  }, [requestSensorPermission]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let width = window.innerWidth;
    let height = window.innerHeight;

    const leave = () => {
      updateTargets({
        x: width / 2,
        y: height / 2,
        bx: 0,
        by: 0,
      });
    };
    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      leave();
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') {
        return;
      }
      if (!backgroundPaused && !sensorWanted) {
        updateTargets({
          x: event.clientX,
          y: event.clientY,
          bx: clamp((event.clientX / width - 0.5) * -16, 8),
          by: clamp((event.clientY / height - 0.5) * -12, 6),
        });
      } else {
        updateTargets({
          x: event.clientX,
          y: event.clientY,
        });
      }
    };

    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('blur', leave);
    document.addEventListener('pointerleave', leave);
    return () => {
      leave();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('resize', resize);
      window.removeEventListener('blur', leave);
      document.removeEventListener('pointerleave', leave);
    };
  }, [enabled, backgroundPaused, sensorWanted, updateTargets]);

  useEffect(() => {
    if (motionPaused || fine) {
      updateTargets({ scrollDepth: 0 });
      return;
    }
    const update = () =>
      updateTargets({
        scrollDepth: -Math.min(1, Math.max(0, window.scrollY) / (window.innerHeight * 2)) * 24,
      });
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [motionPaused, fine, updateTargets]);

  useEffect(() => {
    if (!sensorWanted || motionPaused) {
      updateTargets({ bx: 0, by: 0 });
      return;
    }
    if (!window.isSecureContext || !window.DeviceOrientationEvent) {
      setSensorStatus('unavailable');
      setSensorAvailable(false);
      return;
    }
    if (!permissionGranted || !sensorAvailable) {
      return;
    }

    let baseline: { beta: number; gamma: number } | null = null;
    setSensorStatus('waiting');
    const timeout = window.setTimeout(() => {
      setSensorStatus('unavailable');
      setSensorAvailable(false);
    }, 3000);

    const reset = () => {
      baseline = null;
      updateTargets({ bx: 0, by: 0 });
    };
    const orient = (event: DeviceOrientationEvent) => {
      if (
        event.beta === null ||
        event.gamma === null ||
        !Number.isFinite(event.beta) ||
        !Number.isFinite(event.gamma)
      ) {
        return;
      }
      if (!baseline) {
        baseline = { beta: event.beta, gamma: event.gamma };
      }
      window.clearTimeout(timeout);
      setSensorStatus('on');
      const beta = clamp(event.beta - baseline.beta, 24);
      const gamma = clamp(event.gamma - baseline.gamma, 24);
      const angle =
        ((window.screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180;
      updateTargets({
        bx: clamp((gamma * Math.cos(angle) + beta * Math.sin(angle)) * -0.5, 12),
        by: clamp((beta * Math.cos(angle) - gamma * Math.sin(angle)) * -0.35, 8),
      });
    };

    window.addEventListener('deviceorientation', orient, { passive: true });
    window.addEventListener('orientationchange', reset);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('deviceorientation', orient);
      window.removeEventListener('orientationchange', reset);
      reset();
    };
  }, [sensorWanted, motionPaused, permissionGranted, sensorAvailable, updateTargets]);

  useEffect(() => {
    if (motionPaused) {
      updateTargets({ bx: 0, by: 0, scrollDepth: 0 });
    }
  }, [motionPaused, updateTargets]);

  const value = useMemo<MotionEnvironmentState>(
    () => ({
      enabled,
      visible,
      fine,
      backgroundPaused,
      sensorStatus,
      sensorWanted,
      motionPaused,
      reducedMotion: reduced,
      toggleSensor,
      prepareSensorPermission,
      setBackgroundPaused,
      getMotionTargets,
      subscribeMotionTargets,
    }),
    [
      enabled,
      visible,
      fine,
      backgroundPaused,
      sensorStatus,
      sensorWanted,
      motionPaused,
      reduced,
      toggleSensor,
      prepareSensorPermission,
      getMotionTargets,
      subscribeMotionTargets,
    ]
  );

  return (
    <MotionEnvironmentContext.Provider value={value}>
      <div className="motion-world" data-motion={enabled ? 'on' : 'off'}>
        {children}
      </div>
    </MotionEnvironmentContext.Provider>
  );
}
