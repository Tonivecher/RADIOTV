import * as T from 'three';
import { jointVertex, stageShade } from './djMesh.js';
import { portrait, standbyPortrait, readPortrait } from './djPortrait.js';
import { outfit } from './djWardrobe.js';
import { performance } from './djSet.js';
import { consoleMesh } from './djConsole.js';
import { castData } from './company.js';

const matrices = () => Array.from({ length: 42 }, () => new T.Matrix4());
export function resident(light, initial, signal, invalidate) {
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
    side: T.DoubleSide,
    vertexShader: jointVertex,
    fragmentShader: `${stageShade}
      void main(){
        vec3 c=lightPart(paint,normalV,spec);
        float neck=1.-.22*smoothstep(1.46,1.56,point.y)*(1.-smoothstep(1.58,1.62,point.y))
          *(1.-smoothstep(.04,.1,abs(point.x)));
        gl_FragColor=vec4(c*neck,1.);
      }`,
  });
  const body = new T.Mesh(outfit(), fabric);
  const controls = consoleMesh(uniforms, motion);
  body.name = 'Resident outfit';
  body.geometry.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0.12), 1.46);
  mesh.add(body, controls.mesh);
  let face, backup;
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
    if (signal && typeof window !== 'undefined') {
      castData(new URL('./cast/resident.bin', import.meta.url), signal)
        .then((data) => {
          if (!signal.aborted) {
            fit(readPortrait(data));
            invalidate?.();
          }
        })
        .catch(() => {
          /* The procedural portrait keeps its glasses, headphones and cap. */
        });
    }
  }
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
      motion.update(time, beat, energy, uniforms.clock.value);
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
