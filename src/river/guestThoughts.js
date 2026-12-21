import { CanvasTexture, MathUtils, Sprite, SpriteMaterial, Vector3 } from 'three';

// Each thought belongs to a particular guest. The intervals follow the
// camera's pass, from the toast on the stern to the DJ's turntables.
const cues = [
  [22.68, 41, 'Дружим с детства', 'Friends since childhood'],
  [27.23, 17, 'Собираю винил', 'I collect vinyl'],
  [32.44, 11, 'Мой первый рейв', 'My first rave'],
  [39.34, 43, 'Я с ночной смены', 'Just off the night shift'],
  [49.77, 57, 'Это мой ремикс', 'This is my remix'],
];
const duration = 2.85;

export function thoughtAt(t, lap) {
  if (t < cues[0][0] || t > cues.at(-1)[0] + duration) return;
  for (const cue of cues) {
    const [start, id] = cue;
    if (t < start || t >= start + duration) continue;
    if (id === (lap % 2 ? 11 : 17)) continue;
    if (id === 43 && lap % 2 === 0) continue;
    if (id === 41 && lap % 2 !== 0) continue;
    return cue;
  }
}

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
    update(actors, t, lap, elapsed, camera, form) {
      sprite.visible = false;
      const cue = thoughtAt(t, lap);
      if (previous !== cue) {
        previous = cue;
        started = elapsed;
      }
      if (!cue || elapsed - started >= duration) return;
      const [start, id, ru, en] = cue;
      const actor = actors[id];
      if (!actor?.rig) return;
      const line = document.documentElement.lang === 'en' ? en : ru;
      if (line !== text) {
        ctx.font = font;
        pixels = Math.min(canvas.width, Math.ceil(ctx.measureText(line).width) + 108);
      }
      const age = Math.max(t - start, elapsed - started);
      const show = MathUtils.smootherstep(age, 0, 0.34);
      const fade = 1 - MathUtils.smootherstep(age, duration - 0.42, duration);
      // The sprite and the mesh share a parent. Keep depth testing on, so
      // another passenger in the foreground can pass in front of the text.
      group.updateWorldMatrix(true, false);
      actor.mesh.updateMatrix();
      if (actor.rig.length === 16)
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
      const width = Math.min(0.47, pixels * 0.000399 / aspect) * (0.91 + 0.09 * show);
      const height = width * aspect * canvas.height / pixels;
      const anchor = MathUtils.clamp((x - 0.027) / width, 0.36, 0.76);
      const left = x - anchor * width, right = left + width;
      const edge = Math.min(left, 1 - right, y - height, 0.89 - y);
      let opacity = show * fade * MathUtils.smoothstep(edge, 0, 0.025);
      if (form) {
        const dx = (form.x - MathUtils.clamp(form.x, left, right)) / form.rx;
        const dy = (form.y - MathUtils.clamp(form.y, y - height, y)) / form.ry;
        opacity *= MathUtils.smoothstep(Math.hypot(dx, dy), 0.95, 1.28);
      }
      if (opacity < 0.005) return;
      if (line !== text || Math.abs(tail - anchor) > 0.042) paint(line, anchor);
      const span = 2 * depth / camera.projectionMatrix.elements[5];
      sprite.center.set(anchor, 0.08);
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
