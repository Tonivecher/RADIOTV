import { Box3, DynamicDrawUsage, Frustum, Matrix4, Vector3 } from 'three';

// Keep in step with onBank in city.js. Positions and anchors below are the
// actual Float32 attributes. Leave room at the clip planes and the mod seam.
const period = 1664, half = period / 2, margin = 2;

function cityBlocks(geometry, lotEnds) {
  const { position, station, info } = geometry.attributes;
  const source = geometry.index.array.slice();
  const blocks = [];
  const lot = new Box3(), point = new Vector3();
  let start = 0;
  for (const end of lotEnds) {
    const first = source[start];
    const anchor = station.getX(first);
    const motion = info.getW(first) ? 'traffic' :
      anchor < -15000 ? 'quay' : anchor < -5000 ? 'distant' : 'bank';
    lot.makeEmpty();
    for (let i = start; i < end; i++) {
      lot.expandByPoint(point.fromBufferAttribute(position, source[i]));
    }
    // Cars and launches have independent clocks. Bound their complete lanes
    // so the bank never clips traffic or repacks for individual vehicles.
    if (motion === 'traffic') {
      lot.min.x -= half;
      lot.max.x += half;
    }
    const previous = blocks.at(-1);
    const span = motion === 'distant' ? 240 : 104;
    if (previous && previous.motion === motion &&
        Math.max(previous.box.max.x, lot.max.x) - Math.min(previous.box.min.x, lot.min.x) <= span &&
        Math.max(previous.box.max.z, lot.max.z) - Math.min(previous.box.min.z, lot.min.z) <= span) {
      previous.box.union(lot);
      previous.low = Math.min(previous.low, anchor);
      previous.high = Math.max(previous.high, anchor);
      previous.end = end;
    } else {
      blocks.push({ motion, box: lot.clone(), low: anchor, high: anchor, start, end });
    }
    start = end;
  }
  for (const block of blocks) {
    block.box.expandByScalar(margin);
    block.indices = source.subarray(block.start, block.end);
    block.offset = block.start;
  }
  return blocks;
}

export function cityVisibility(geometry, lotEnds, uniforms) {
  const blocks = cityBlocks(geometry, lotEnds);
  const index = geometry.index.setUsage(DynamicDrawUsage);
  const view = new Frustum(), primary = new Frustum();
  const vp = new Matrix4(), primaryVP = new Matrix4(), translation = new Matrix4();
  const bounds = new Box3();
  let paired = false, bank, distant;
  // The initial bufferData takes the entire array, including any pending edits.
  index.onUpload(() => index.clearUpdateRanges());

  function project(camera, matrix) {
    // All four shader paths add cameraPosition.x, even after a world rebase.
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(translation.makeTranslation(camera.matrixWorld.elements[12], 0, 0));
  }

  function intersects(box, shift) {
    bounds.copy(box);
    bounds.min.x += shift;
    bounds.max.x += shift;
    return view.intersectsBox(bounds) || (paired && primary.intersectsBox(bounds));
  }

  function visible({ box, motion, low, high }) {
    if (motion === 'distant') return intersects(box, -distant);
    if (motion !== 'bank') return intersects(box, 0);
    // When a group of lots straddles the wrap, check both ends of the bank.
    const a = Math.floor((low - margin - bank + half) / period);
    const b = Math.floor((high + margin - bank + half) / period);
    return intersects(box, -bank - a * period) || (a !== b && intersects(box, -bank - b * period));
  }

  return function select(camera, mainCamera = camera) {
    project(camera, vp);
    const nextBank = uniforms.bank?.value ?? 0, nextDistant = uniforms.distant?.value ?? 0;
    // The mirror draws first. Pack the union once and reuse it for the main
    // pass only if its projection, pose and moving bank are still identical.
    if (paired && camera === mainCamera) {
      paired = false;
      if (bank === nextBank && distant === nextDistant && primaryVP.equals(vp)) return;
    }
    bank = nextBank;
    distant = nextDistant;
    view.setFromProjectionMatrix(vp);
    paired = camera !== mainCamera;
    if (paired) {
      project(mainCamera, primaryVP);
      primary.setFromProjectionMatrix(primaryVP);
    }

    // Only the affected span of the existing index buffer needs an upload.
    // Keep draw order, including coplanar details, and all vertex buffers.
    let cursor = 0, first = index.count, last = 0;
    for (const block of blocks) {
      if (!camera.isArrayCamera && !mainCamera.isArrayCamera && !visible(block)) {
        block.offset = -1;
        continue;
      }
      if (block.offset !== cursor) {
        index.array.set(block.indices, cursor);
        block.offset = cursor;
        first = Math.min(first, cursor);
        last = cursor + block.indices.length;
      }
      cursor += block.indices.length;
    }
    geometry.setDrawRange(0, cursor);
    if (last > first) {
      index.addUpdateRange(first, last - first);
      index.needsUpdate = true;
    }
  };
}
