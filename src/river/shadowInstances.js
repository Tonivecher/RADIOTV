function markInstances(attribute, count) {
  // Every frame rewrites the entire active prefix, even after a seek
  // or multiple updates before the next render.
  attribute.clearUpdateRanges();
  if (!count) return;
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

export function flushShadowInstances(mesh, attribute, count) {
  mesh.count = count;
  markInstances(mesh.instanceMatrix, count);
  markInstances(attribute, count);
}
