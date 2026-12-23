import * as T from 'three';
import { jointVertex, stageShade } from './djMesh.js';
import { portrait, standbyPortrait, readPortrait } from './djPortrait.js';
import { outfit, standbyHands } from './djWardrobe.js';
import { readHand, handSkin } from './djHands.js';
import { performance } from './djSet.js';
import { consoleMesh } from './djConsole.js';
import { castData } from './company.js';

const matrices = () => Array.from({ length: 42 }, () => new T.Matrix4());

// Start both small downloads with the deck, before the first portrait cut.
// Only keep bytes until the DJ is visible. An aborted scene owns no GPU data.
export function residentAssets(signal) {
  if (typeof window === 'undefined' || !signal) return;
  return {
    face: castData(new URL('./cast/resident.bin', import.meta.url), signal).catch(() => null),
    hands: castData(new URL('./cast/hand.bin', import.meta.url), signal).catch(() => null),
  };
}

export function resident(light, initial, signal, invalidate, assets = residentAssets(signal)) {
  const mesh = new T.Group();
  mesh.name = 'DJ';
  const poses = matrices(),
    desk = matrices();
  const motion = performance(poses, desk);
  const uniforms = {
    pose: { value: poses },
    night: light.night,
    clock: light.time ?? light.clock,
    eye: { value: new T.Vector3(0, 1.7, 2) },
    energy: { value: 0 },
    blink: { value: 0 },
    smile: { value: 0 },
    head: { value: poses[2] },
  };
  const fabric = new T.ShaderMaterial({
    uniforms,
    defines: { RESIDENT_CLOTH: 1 },
    side: T.DoubleSide,
    vertexShader: jointVertex,
    fragmentShader: `${stageShade}
      uniform mat4 head;
      varying vec3 cut;
      varying float cloth;
      void main(){
        vec3 c=lightPart(paint,normalV,spec);
        // Yarn stays in garment space. Fade it before threads alias on the
        // approach shot. The soft contact shadow travels with the jaw.
        vec2 weave=vec2(cut.x+cut.z,cut.y)*2300.;
        float detail=1.-smoothstep(1.1,3.8,max(fwidth(weave.x),fwidth(weave.y)));
        c*=1.+cloth*detail*.052*sin(weave.x+weave.y)*sin(weave.x-weave.y);
        vec3 jaw=point-(head*vec4(0.,-.102,.053,1.)).xyz;
        c*=1.-.41*exp(-dot(jaw,jaw)*76.);
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const body = new T.Mesh(outfit(), fabric);
  const controls = consoleMesh(uniforms, motion);
  body.name = 'Resident outfit';
  body.geometry.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0.12), 1.46);
  const simple = new T.Mesh(standbyHands(), fabric);
  simple.geometry.boundingSphere = body.geometry.boundingSphere;
  simple.name = 'Distant hands';
  mesh.add(body, controls.mesh, simple);
  let face, backup, hands, closed = false;
  const geometry = [body.geometry, controls.mesh.geometry];
  function fit(scan) {
    if (backup) {
      backup.removeFromParent();
      backup.geometry.dispose();
      backup = null;
    }
    face = portrait(scan, uniforms);
    mesh.add(face);
  }
  if (initial) fit(initial);
  else {
    backup = new T.Mesh(standbyPortrait(), fabric);
    backup.frustumCulled = false;
    mesh.add(backup);
    if (assets) {
      assets.face
        .then((data) => {
          if (data && !closed && !signal.aborted) {
            fit(readPortrait(data));
            invalidate?.();
          }
        })
        .catch(() => {
          /* The procedural portrait keeps its glasses, headphones and cap. */
        });
    }
  }
  assets?.hands.then((data) => {
    if (!data || closed || signal.aborted) return;
    hands = handSkin(readHand(data), uniforms);
    hands.mesh.visible = false;
    mesh.add(hands.mesh);
    invalidate?.();
  }).catch(() => {
    /* A failed optional download leaves the articulated low-detail hands. */
  });
  const anchor = new T.Vector3();
  return {
    mesh,
    motion,
    anchor,
    update(time, radio, energy, eyeX, eyeZ, eyeY) {
      const beat = radio.beat ?? time * 2;
      if (eyeX !== undefined)
        uniforms.eye.value.set(eyeZ - mesh.position.z, eyeY - mesh.position.y, mesh.position.x - eyeX);
      const range = uniforms.eye.value.length();
      for (const g of geometry) g.setDrawRange(0, range > 13 ? g.userData.distant : Infinity);
      motion.update(time, beat, energy, uniforms.clock.value, radio.music);
      if (hands) {
        simple.visible = range > 13;
        hands.mesh.visible = !simple.visible;
        if (hands.mesh.visible) hands.update(poses);
      }
      controls.update(radio, beat);
      anchor.set(0, 0.177, 0).applyMatrix4(poses[2]);
      uniforms.energy.value = energy;
      uniforms.blink.value = motion.blink;
      uniforms.smile.value = motion.smile;
      if (face) {
        face.matrix.copy(poses[2]);
        face.matrixWorldNeedsUpdate = true;
      }
    },
    dispose() {
      closed = true;
      hands?.dispose();
      simple.geometry.dispose();
      backup?.geometry.dispose();
      face?.geometry.dispose();
      face?.material.uniforms.face.value.dispose();
      face?.material.dispose();
      body.geometry.dispose();
      controls.dispose();
      fabric.dispose();
    },
  };
}
