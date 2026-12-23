// The colour and depth renderbuffers need the same actual sample count.
// Some WebGL2 drivers round a request for 2 up to 4.
function levelsFor(gl) {
  const counts = (format) => gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
  const color = counts(gl.RGBA8), depth = counts(gl.DEPTH_COMPONENT24);
  const supports = (n) => color?.includes(n) && depth?.includes(n);
  const low = supports(2) ? 2 : 4;
  const full = supports(4) ? 4 : low;
  const levels = [
    { reflection: 1, reflectionStride: 1, samples: full, scale: 1 },
    { reflection: 0.84, reflectionStride: 1, samples: full, scale: 1 },
    { reflection: 0.72, reflectionStride: 1, samples: full, scale: 1 },
  ];
  if (low !== full) levels.push({ reflection: 0.72, reflectionStride: 1, samples: low, scale: 1 });
  levels.push(
    { reflection: 0.72, reflectionStride: 1, samples: low, scale: 0.94 },
    { reflection: 0.72, reflectionStride: 1, samples: low, scale: 0.88 },
    // Emergency tiers for sustained < 26 fps on weak mobile GPUs / battery saver:
    { reflection: 0.5, reflectionStride: 1, samples: low, scale: 0.88 },
    { reflection: 0.5, reflectionStride: 2, samples: low, scale: 0.84 },
    // Three.js WebGLRenderTarget({ samples: 0 }) disables MSAA (non-multisampled FBO),
    // universally compatible with RGBA8 + DEPTH_COMPONENT24 without blit resolve overhead.
    { reflection: 0.5, reflectionStride: 2, samples: 0, scale: 0.82 },
    { reflection: 0.5, reflectionStride: 2, samples: 0, scale: 0.76 },
  );
  return levels;
}

export function renderQuality(gl) {
  const levels = levelsFor(gl);
  let level = 0, trial = 0, recovery = 6;
  let settle, elapsed, frames, slow, healthy;
  function reset() {
    settle = 2;
    elapsed = frames = slow = healthy = 0;
  }
  reset();

  function sample(delta) {
    if (!(delta > 0 && delta < 0.5)) {
      reset();
      return false;
    }
    if (settle > 0) {
      settle -= delta;
      return false;
    }
    elapsed += Math.min(delta, 0.12);
    frames++;
    if (elapsed < 2) return false;
    const fps = frames / elapsed;
    elapsed = frames = 0;

    // Two slow windows to step down. A steady 30 Hz display can also
    // recover, at half the speed of a display with clear headroom.
    slow = fps < 26 ? slow + 1 : 0;
    healthy = fps >= 29 ? healthy + (fps >= 42 ? 2 : 1) : 0;
    if (trial > 0 && --trial === 0) recovery = 6;
    if (slow >= 2 && level < levels.length - 1) {
      // Back off if restoring detail immediately made the scene slow again.
      recovery = trial ? Math.min(48, recovery * 2) : 6;
      trial = 0;
      level++;
    } else if (healthy >= recovery && level > 0) {
      trial = 5;
      level--;
    } else return false;
    reset();
    return true;
  }
  return { get current() { return levels[level]; }, reset, sample };
}
