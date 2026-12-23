import { CanvasTexture, MathUtils, Sprite, SpriteMaterial, Vector3 } from 'three';
import { dialogue, thoughtAt } from './deckDialogue.js';

// One canvas and one billboard for the whole party. Only repaint when the
// speaker or language changes, and keep the dots over the moving head.
export function guestThoughts(group) {
  const canvas = document.createElement('canvas');
  // WebGL allocates immutable texture storage on the first upload.
  canvas.width = 1024;
  canvas.height = 156;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const map = new CanvasTexture(canvas);
  const material = new SpriteMaterial({ map, transparent: true, depthWrite: false });
  const sprite = new Sprite(material);
  sprite.name = 'Guest thought';
  sprite.visible = false;
  sprite.renderOrder = 8;
  group.add(sprite);
  const eye = new Vector3();
  const lineFor = dialogue();
  const font = '600 45px -apple-system, BlinkMacSystemFont, Arial, sans-serif';
  let previous, text, started, tail, pixels;
  function paint(line, anchor) {
    text = line;
    tail = anchor;
    const width = pixels;
    map.repeat.x = width / canvas.width;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff8e9';
    ctx.shadowColor = 'rgba(17, 15, 36, 0.4)';
    ctx.shadowBlur = 9;
    ctx.shadowOffsetY = 4;
    ctx.beginPath();
    ctx.roundRect(11, 9, width - 22, 94, 47);
    ctx.fill();
    for (const [x, y, r] of [[width * (tail - 0.06), 115, 10], [width * tail, 138, 5.6]]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#232137';
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.fillText(line, width / 2, 71);
    map.needsUpdate = true;
  }
  return {
    update(actors, t, lap, elapsed, camera, form, context) {
      sprite.visible = false;
      const cue = thoughtAt(t);
      if (previous !== cue) {
        previous = cue;
        started = elapsed;
      }
      if (!cue || elapsed - started >= cue.duration) return;
      const { start, id, duration } = cue;
      const actor = actors[id];
      if (!actor?.rig && !actor?.anchor) return;
      const line = lineFor(cue, lap, document.documentElement.lang === 'en', context);
      if (line !== text) {
        ctx.font = font;
        pixels = Math.min(canvas.width, Math.ceil(ctx.measureText(line).width) + 108);
      }
      const age = Math.max(t - start, elapsed - started);
      const show = MathUtils.smootherstep(age, 0, 0.22);
      const fade = 1 - MathUtils.smootherstep(age, duration - 0.26, duration);
      // The sprite and the mesh share a parent. Keep depth testing on, so
      // another passenger in the foreground can pass in front of the text.
      group.updateWorldMatrix(true, false);
      actor.mesh.updateMatrix();
      if (actor.anchor) sprite.position.copy(actor.anchor);
      else if (actor.rig.length === 16)
        sprite.position.set(0, 0.29, 0).applyMatrix4(actor.rig[2]);
      else sprite.position.set(0, 1.814, -0.02).applyMatrix4(actor.rig[5]);
      sprite.position.y += 0.037 * show;
      sprite.position.applyMatrix4(actor.mesh.matrix);
      eye.copy(sprite.position).applyMatrix4(group.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const depth = -eye.z;
      if (depth < 1.1 || depth > 10) return;
      eye.applyMatrix4(camera.projectionMatrix);
      const x = 0.5 + 0.5 * eye.x, y = 0.5 - 0.5 * eye.y;
      const aspect = camera.aspect;
      let width = Math.min(0.57, pixels * 0.000418 / aspect) * (0.91 + 0.09 * show);
      let height = width * aspect * canvas.height / pixels;
      // Tuck the card closer to the head below the drifting sculpture.
      // Only the two dots extend below the rounded rectangle.
      let base = 0.08;
      if (form && y > form.y) {
        const beside = Math.abs(x - form.x) - form.rx;
        const room = y - form.y - form.ry * 0.95;
        const squeeze = (1 - MathUtils.smoothstep(beside, 0, width * 0.75))
          * (1 - MathUtils.smoothstep(room / height, 0.48, 0.95));
        base += 0.17 * squeeze;
        width *= 1 - 0.22 * squeeze;
        height *= 1 - 0.22 * squeeze;
      }
      const anchor = MathUtils.clamp(0.73, Math.max(0.19, 1 - (0.974 - x) / width),
        Math.min(0.83, (x - 0.026) / width));
      const left = x - anchor * width, right = left + width;
      const edge = Math.min(left, 1 - right, y - height, 0.89 - y);
      let opacity = show * fade * MathUtils.smoothstep(edge, 0, 0.025);
      if (form) {
        const dx = (form.x - MathUtils.clamp(form.x, left, right)) / form.rx;
        const dy = (form.y - MathUtils.clamp(form.y, y - (0.94 - base) * height, y)) / form.ry;
        opacity *= MathUtils.smoothstep(Math.hypot(dx, dy), 0.73, 0.92);
      }
      if (opacity < 0.005) return;
      if (line !== text || Math.abs(tail - anchor) > 0.042) paint(line, anchor);
      const span = 2 * depth / camera.projectionMatrix.elements[5];
      sprite.center.set(anchor, base);
      sprite.scale.set(width * aspect * span, height * span, 1);
      material.opacity = opacity;
      sprite.visible = true;
    },
    dispose() {
      sprite.removeFromParent();
      map.dispose();
      material.dispose();
    },
  };
}
