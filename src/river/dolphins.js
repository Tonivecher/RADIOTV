import * as T from 'three';
import { breaches, crossing, trailLifetime } from './dolphinMotion.js';
import { dolphinGeometry, dolphinMaterial } from './dolphinModel.js';

// Two overlapping jumps, with a second impulse as each animal re-enters.
const capacity = 4;
export const contactUniforms = `
  uniform vec4 impacts[${capacity}]; // x, z, age, signed intensity (+ entry)
  uniform vec2 travelDir[${capacity}];
  uniform int impactCount;
`;

function sprayCloud(light, contacts) {
  const perHit = 320;
  const seeds = new Float32Array(3 * perHit * capacity);
  let seed = 26147;
  // When an old impact expires, later ones move up one uniform slot.
  // Reuse the same distribution so droplets keep following their paths.
  for (let i = 0; i < perHit * 3; i++) seeds[i] = (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 1; i < capacity; i++) seeds.copyWithin(3 * perHit * i, 0, 3 * perHit);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(seeds, 3));
  const material = new T.ShaderMaterial({
    uniforms: { ...light, ...contacts, resolution: { value: 1 } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      ${contactUniforms}
      uniform float waterY,resolution;
      varying float opacity;
      varying vec2 streak;
      void main(){
        int i=gl_VertexID/${perHit};
        vec4 hit=impacts[i];
        vec2 dir=travelDir[i],side=vec2(-dir.y,dir.x);
        float delay=position.z*.32;
        float t=hit.z-delay;
        float speed=(1.38+3.94*position.y)*sqrt(abs(hit.w));
        float height=.024+t*(speed-4.905*t);
        if(t<=0.||height<0.){
          gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;
        }
        float angle=6.283185*position.x+hit.w*7.;
        vec2 jet=dir*cos(angle)+side*sin(angle);
        vec2 velocity=jet*(.8+1.9*position.z)+dir*(hit.w>0.?1.69:-.24);
        vec2 p=hit.xy+jet*.12+velocity*t+dir*((delay-.16)*2.12);
        gl_Position=projectionMatrix*viewMatrix*vec4(p.x,waterY+height,p.y,1.);
        vec3 motion=mat3(viewMatrix)*vec3(velocity.x,speed-9.81*t,velocity.y);
        streak=motion.xy/(1.+length(motion.xy));
        float diameter=resolution*projectionMatrix[1][1]*(.025+.055*(1.-position.y))/gl_Position.w;
        gl_PointSize=clamp(diameter,1.,15.);
        opacity=smoothstep(.0,.08,height)*min(1.,diameter)*(.31+.48*position.x);
      }`,
    fragmentShader: `
      uniform vec3 haze,warm;
      uniform float night;
      varying float opacity;
      varying vec2 streak;
      void main(){
        vec2 d=gl_PointCoord*2.-1.;
        float across=dot(d,streak.yx);
        float mask=1.-smoothstep(.0,1.,dot(d,d)+3.*across*across);
        vec3 c=mix(vec3(.86,.95,1.),warm,.19)+haze*.13;
        gl_FragColor=vec4(c*(1.-.52*night),opacity*mask);
      }`,
  });
  const spray = new T.Points(geometry, material);
  spray.frustumCulled = false;
  spray.name = 'Breach spray';
  // The cropped planar pass has a smaller viewport than the main plate.
  spray.onBeforeRender = (renderer) => {
    material.uniforms.resolution.value =
      renderer.getRenderTarget()?.height ?? renderer.domElement.height;
  };
  return spray;
}

export function createDolphins(scene, light, liner, surface) {
  const contacts = {
    impacts: { value: Array.from({ length: capacity }, () => new T.Vector4()) },
    travelDir: { value: Array.from({ length: capacity }, () => new T.Vector2()) },
    impactCount: { value: 0 },
  };
  const pod = new T.Group();
  pod.name = 'Dolphins';
  const geometry = dolphinGeometry();
  const swimmers = breaches.map((cue) => {
    const body = new T.Mesh(geometry, dolphinMaterial(light, surface));
    body.scale.setScalar(cue.scale);
    pod.add(body);
    return { body, cue, sample: crossing(cue) };
  });
  const spray = sprayCloud(light, contacts);
  pod.add(spray);
  scene.add(pod);
  return {
    contacts,
    update(route) {
      let count = 0,
        visible = false,
        airborne = false;
      for (const { body, cue, sample } of swimmers) {
        const state = sample(route, light.time.value, liner, light.origin.value);
        body.visible = !!state?.pose;
        if (!state) continue;
        const { pose, x, z, hits } = state;
        if (pose) {
          visible = true;
          body.position.set(x, light.waterY.value + pose.y, z);
          body.rotation.set(pose.roll, pose.yaw, pose.pitch, 'YZX');
          body.material.uniforms.flex.value.set(pose.bend, pose.kick, pose.fluke);
        }
        for (const hit of hits) {
          if (hit.age <= 0 || hit.age >= trailLifetime) continue;
          contacts.impacts.value[count].set(
            hit.x,
            hit.z,
            hit.age,
            cue.scale * (hit.dt > 0 ? 1 : -0.73)
          );
          contacts.travelDir.value[count].set(cue.vx, cue.vz).normalize();
          airborne ||= hit.age < 1.4;
          count++;
        }
      }
      contacts.impactCount.value = count;
      spray.geometry.setDrawRange(0, (count * spray.geometry.attributes.position.count) / capacity);
      spray.visible = airborne;
      pod.visible = visible || airborne;
    },
    dispose() {
      pod.removeFromParent();
      geometry.dispose();
      for (const { body } of swimmers) body.material.dispose();
      spray.geometry.dispose();
      spray.material.dispose();
    },
  };
}
