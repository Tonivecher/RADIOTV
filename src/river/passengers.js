import * as T from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { performer } from './performer.js';
import { passengerWalk } from './passengerNavigation.js';
import { passengerPoser } from './passengerPose.js';
import { voyagePeriod } from './voyage.js';

function distantGeometry(geometry) {
  const { position, normal, joint, armSurface, digitSkin } = geometry.attributes;
  const weights = [0.24, 0.24, 0.24, 0.6, 0.7, 0.3];
  const attributes = new Float32Array(position.count * weights.length);
  for (let i = 0, j = 0; i < position.count; i++) {
    attributes[j++] = normal.getX(i);
    attributes[j++] = normal.getY(i);
    attributes[j++] = normal.getZ(i);
    attributes[j++] = joint.getX(i);
    attributes[j++] = armSurface.getX(i);
    attributes[j++] = digitSkin.getX(i) > 0 ? 1 : 0;
  }
  const indices = geometry.index.array;
  const target = 3 * Math.floor(indices.length * 0.44 / 3);
  const [simplified] = MeshoptSimplifier.simplifyWithAttributes(indices, position.array, 3,
    attributes, weights.length, weights, null, target, 0.09);
  const far = new T.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) far.setAttribute(name, attribute);
  far.setIndex(new T.BufferAttribute(simplified, 1));
  far.boundingSphere = geometry.boundingSphere.clone();
  return far;
}

export function passengers(parent, light) {
  const root = new T.Group();
  root.name = 'Walking passengers';
  parent.add(root);
  const walk = passengerWalk(voyagePeriod);
  const pose = passengerPoser();
  const wardrobe = new Map(), camera = new T.Vector3(), state = {};
  const lighting = { ...light, energy: { value: 0 }, arrival: { value: 1 } };
  let closed = false;
  const figures = walk.agents.map((person) => {
    const shared = wardrobe.get(person.style);
    const actor = performer(person.style, lighting, { sharedGeometry: shared?.near });
    const costume = shared ?? { near: actor.mesh.geometry, far: null };
    if (!shared) wardrobe.set(person.style, costume);
    actor.update(0, 0, 0, 0);
    const digits = actor.mesh.material.uniforms.digitRig.value;
    const curl = digits.map((finger, i) => actor.rig[6 + 6 * Math.floor(i / 10)].clone().invert().multiply(finger));
    actor.mesh.name = 'Walking passenger ' + (person.id + 1);
    actor.mesh.scale.setScalar(person.scale);
    root.add(actor.mesh);
    return { actor, digits, curl, costume };
  });
  if (MeshoptSimplifier.supported) MeshoptSimplifier.ready.then(() => {
    if (closed) return;
    for (const costume of wardrobe.values()) costume.far = distantGeometry(costume.near);
  }).catch(() => {
    // Keep the full meshes on WebGL clients where the optional WASM LOD fails.
  });
  const shadowGeometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadowMaterial = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 uv0;
      void main() {
        uv0 = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 uv0;
      void main() {
        float r = length(uv0 * 2. - 1.);
        gl_FragColor = vec4(.055, .029, .016, .26 * (1. - smoothstep(.16, 1., r)));
      }`,
  });
  const shadows = new T.InstancedMesh(shadowGeometry, shadowMaterial, 2 * figures.length);
  shadows.instanceMatrix.setUsage(T.DynamicDrawUsage);
  shadows.frustumCulled = false;
  root.add(shadows);
  const dummy = new T.Object3D();
  const sole = new T.Vector3();

  return {
    update(time, cameraX, cameraY, cameraZ, inView) {
      root.visible = inView;
      if (!inView) return;
      camera.set(cameraX, cameraY, cameraZ);
      parent.worldToLocal(camera);
      const localTime = walk.at(time);
      let contacts = 0;
      for (const person of walk.agents) {
        const { actor, digits, curl, costume } = figures[person.id];
        walk.sample(person, localTime, state);
        const mesh = actor.mesh;
        mesh.position.set(state.x, state.y, state.z);
        const distance = mesh.position.distanceTo(camera);
        mesh.visible = distance < 106;
        if (!mesh.visible) continue;
        mesh.rotation.y = state.yaw;
        const detailed = distance < 54;
        // A little hysteresis avoids switching twice as the liner rolls.
        const near = mesh.geometry === costume.near ? detailed : distance < 50;
        mesh.geometry = near || !costume.far ? costume.near : costume.far;
        const feet = pose(actor.rig, walk, person, state, localTime);
        for (let i = 0; i < digits.length; i++)
          digits[i].multiplyMatrices(actor.rig[6 + 6 * Math.floor(i / 10)], curl[i]);
        if (detailed) for (const foot of feet) {
          if (!foot.planted) continue;
          sole.copy(foot.sole).multiplyScalar(person.scale).applyQuaternion(mesh.quaternion);
          dummy.position.copy(mesh.position).add(sole);
          dummy.position.y += 0.009;
          dummy.rotation.y = state.yaw;
          dummy.scale.set(0.39, 1, person.route.stairs ? 0.25 : 0.48);
          dummy.updateMatrix();
          shadows.setMatrixAt(contacts++, dummy.matrix);
        }
      }
      shadows.count = contacts;
      shadows.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      closed = true;
      root.removeFromParent();
      for (const { actor } of figures) actor.mesh.material.dispose();
      for (const { near, far } of wardrobe.values()) {
        far?.dispose();
        near.dispose();
      }
      shadows.dispose();
      shadowGeometry.dispose();
      shadowMaterial.dispose();
    },
  };
}
