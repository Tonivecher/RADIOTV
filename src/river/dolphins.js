import * as T from 'three';
import { breaches, crossing, dolphinContactProbes, dolphinWaterline, trailLifetime } from './dolphinMotion.js';
import { dolphinGeometry, dolphinMaterial } from './dolphinModel.js';
import { dolphinSplash, sprayRange } from './dolphinSplash.js';

export function createDolphins(scene, light, liner, surface) {
  const pod = new T.Group();
  pod.name = 'Dolphins';
  const geometry = dolphinGeometry();
  const probes = dolphinContactProbes(geometry);
  const swimmers = breaches.map((cue) => {
    const body = new T.Mesh(geometry, dolphinMaterial(light, surface));
    body.scale.setScalar(cue.scale);
    pod.add(body);
    const speed = Math.hypot(cue.vx, cue.vz);
    return {
      body, cue, sample: crossing(cue), waterline: dolphinWaterline(cue, probes),
      dx: cue.vx / speed, dz: cue.vz / speed, sideBias: Math.sin(cue.at * 4),
    };
  });
  const splash = dolphinSplash(light, surface);
  const { contacts } = splash;
  pod.add(splash.sheet, splash.drops);
  scene.add(pod);
  function setContact(uniform, contact, age, origin) {
    if (contact.age === Infinity) {
      uniform.set(0, 0, -1, 0);
      return Infinity;
    }
    const elapsed = age - contact.age;
    uniform.set(contact.x - origin, contact.z, elapsed, contact.height);
    return elapsed;
  }
  function airAge(source, age, cameraX, cameraZ) {
    // Leave room for the lateral extent of a sheet or ballistic drop.
    const range = sprayRange + 3;
    return Math.hypot(source.x - cameraX, source.z - cameraZ) < range ? age : Infinity;
  }
  return {
    contacts,
    update(route, camera) {
      let count = 0, visible = false, youngest = Infinity;
      const origin = light.origin.value;
      for (const { body, cue, sample, waterline, dx, dz, sideBias } of swimmers) {
        const state = sample(route, light.time.value, liner, origin);
        body.visible = !!state?.pose;
        if (!state) continue;
        const { pose, x, z, age } = state;
        if (pose) {
          visible = true;
          body.position.set(x, light.waterY.value + pose.y, z);
          body.rotation.set(pose.roll, pose.yaw, pose.pitch, 'YZX');
          body.material.uniforms.flex.value.set(pose.bend, pose.kick, pose.fluke);
        }
        const events = waterline(state, camera, origin);
        for (let i = 0; i < events.length && count < contacts.impacts.value.length; i++) {
          const [first, shoulder, flukes] = events[i];
          const elapsed = age - first.age;
          if (elapsed < 0 || elapsed >= trailLifetime) continue;
          contacts.impacts.value[count].set(first.x - origin, first.z, elapsed, cue.scale * (i === 1 ? 1 : -1));
          contacts.travelDir.value[count].set(dx, dz, first.height, sideBias);
          const shoulderAge = setContact(contacts.shoulderContacts.value[count], shoulder, age, origin);
          const flukeAge = setContact(contacts.flukeContacts.value[count], flukes, age, origin);
          youngest = Math.min(youngest,
            airAge(first, elapsed, camera.x + origin, camera.z),
            airAge(shoulder, shoulderAge, camera.x + origin, camera.z),
            airAge(flukes, flukeAge, camera.x + origin, camera.z));
          count++;
        }
      }
      splash.update(count, youngest);
      pod.visible = visible || splash.drops.visible || splash.sheet.visible;
    },
    dispose() {
      pod.removeFromParent();
      geometry.dispose();
      for (const { body } of swimmers) body.material.dispose();
      splash.dispose();
    },
  };
}
