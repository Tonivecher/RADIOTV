import type { VinylSource } from '../audio/grooveEnvelope';

export type CameraMode = 'auto' | 'face' | 'hands' | 'floor' | 'deck' | 'roof' | 'ship' | 'train';
export type PresenceImpulseKind = 'moment' | 'like' | 'reaction';

export interface PresenceSnapshot {
  channelKey: string;
  heatmap: number[];
  durationSec: number;
  positionSec: number;
  impulseSeq: number;
  impulseKind: PresenceImpulseKind;
  impulseWeight: number;
}

export interface SceneOptions {
  camera: CameraMode;
  cameraTake: number;
  zoom: number;
  texture: number;
  auto: boolean;
  form: number;
  revision: number;
  spectrum: boolean;
  showForm: boolean;
  skyPaused: boolean;
  skyMinutes: number;
  stopped: boolean;
  reduced: boolean;
}
export type LockedCabinTarget = 'train' | number | null;
export interface CabinScreenMarker {
  index: number;
  x: number;
  roofY: number;
  visible: boolean;
}
export interface CabinGlassRect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface CabinProjectionFrame {
  overviewAlpha: number;
  glassAlpha: number;
  markers: CabinScreenMarker[];
  glass: CabinGlassRect | null;
}
export interface SceneInput extends SceneOptions, VinylSource {
  preparing?: boolean;
  lockedCabin: LockedCabinTarget;
  clean: boolean;
  playing: boolean;
  ch: number;
  getPresence?: () => PresenceSnapshot;
}
export interface SceneHandle {
  update(input: SceneInput): void;
  destroy(): void;
}
export function startScene(
  host: HTMLElement,
  bars: HTMLCanvasElement,
  initial: SceneInput,
  clocks: { train: number; elapsed: number; sky: number },
  actions: {
    update: (patch: Partial<SceneOptions>) => void;
    channel: (index: number) => void;
    cabin: (index: number) => void;
    activeSoloist: (index: number | null) => void;
    cabinProjection?: (frame: CabinProjectionFrame | null) => void;
    reset: () => void;
    dismiss: () => void;
    editor: () => void;
    failed: (error: unknown) => void;
    lost: (lost: boolean) => void;
    asset?: (name: 'sky' | 'bridge' | 'train' | 'party' | 'frame', loaded: boolean) => void;
  }
): SceneHandle | null;
