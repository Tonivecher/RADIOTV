export function waitForMediaReady(
  audio: HTMLMediaElement,
  ready: () => boolean,
  signal: AbortSignal,
  timeoutMs = 4500
): Promise<boolean> {
  if (signal.aborted || audio.error) return Promise.resolve(false);
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const events = ['loadedmetadata', 'canplay', 'seeked', 'progress'];
    const check = () => { if (ready()) finish(true); };
    const fail = () => finish(false);
    const timer = window.setTimeout(fail, timeoutMs);
    function finish(ok: boolean) {
      window.clearTimeout(timer);
      for (const event of events) audio.removeEventListener(event, check);
      audio.removeEventListener('error', fail);
      signal.removeEventListener('abort', fail);
      resolve(ok);
    }
    for (const event of events) audio.addEventListener(event, check);
    audio.addEventListener('error', fail, { once: true });
    signal.addEventListener('abort', fail, { once: true });
  });
}

export function playMedia(audio: HTMLMediaElement, signal: AbortSignal, timeoutMs = 20000): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      audio.pause();
      finish(new Error('Playback timed out'));
    }, timeoutMs);
    const abort = () => finish(signal.reason);
    function finish(error?: unknown) {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    }
    signal.addEventListener('abort', abort, { once: true });
    try {
      void audio.play().then(() => finish(), finish);
    } catch (error) {
      finish(error);
    }
  });
}

export function seekMedia(audio: HTMLMediaElement, seconds: number): void {
  const end = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration - 0.1 : seconds;
  const target = Math.max(0, Math.min(seconds, end));
  if (Number.isFinite(target) && Math.abs(audio.currentTime - target) > 0.05) audio.currentTime = target;
}

export function isMediaStalled(audio: HTMLMediaElement, priorTime: number): boolean {
  return audio.seeking ||
    (audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA && Math.abs(audio.currentTime - priorTime) < 0.05);
}
