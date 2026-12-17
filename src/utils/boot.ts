export type ResourceState = 'loading' | 'ready' | 'fallback';
export const sceneParts = ['scene', 'sky', 'bridge', 'train', 'party', 'frame'] as const;
export type SceneLoad = Record<(typeof sceneParts)[number], ResourceState>;
export type SceneEvent =
  { type: 'start' | 'fallback' } | { type: 'asset'; name: keyof SceneLoad; loaded: boolean };
export const initialSceneLoad: SceneLoad = {
  scene: 'loading',
  sky: 'loading',
  bridge: 'loading',
  train: 'loading',
  party: 'loading',
  frame: 'loading',
};

export function sceneLoad(state: SceneLoad, event: SceneEvent): SceneLoad {
  if (event.type === 'asset')
    return { ...state, [event.name]: event.loaded ? 'ready' : 'fallback' };
  if (event.type === 'start') return initialSceneLoad;
  return {
    scene: 'fallback',
    sky: 'fallback',
    bridge: 'fallback',
    train: 'fallback',
    party: 'fallback',
    frame: 'fallback',
  };
}
