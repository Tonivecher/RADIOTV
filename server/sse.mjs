export function writeSse(client, frame) {
  const { res, cleanup } = client;
  if (!res.destroyed && !res.writableEnded) {
    try {
      if (res.write(frame)) return;
    } catch {
      // The response can close before the write.
    }
  }
  cleanup();
  res.destroy();
}
