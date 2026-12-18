const leases = new WeakMap<HTMLCanvasElement, object>();

export function leaseWebGLContext(canvas: HTMLCanvasElement, lose: () => void) {
  const lease = {};
  leases.set(canvas, lease);
  return () => queueMicrotask(() => {
    // StrictMode and effect updates can reuse this canvas in the very same commit.
    if (leases.get(canvas) !== lease) return;
    leases.delete(canvas);
    lose();
  });
}
