import * as T from 'three';
import { trackingTime } from './travelling.js';
import { wheelbase, axleOffset } from './coach.js';

// A brief spray at a joint. World-space trajectories stay behind as the
// wheel moves on. Project both ends of a short exposure into the view plane.
const vertexShader = `
  attribute vec4 flight;
  attribute vec2 timing;
  uniform float age, speed, side, axle, relative;
  varying vec2 coord;
  varying float heat;
  vec3 pointAt(float t) {
    float run = t / (1. + 2.4*t);
    return vec3(-axle - speed*t + flight.x*run,
                .055 + flight.y*t - 4.905*t*t,
                side*(.782 + flight.z*run));
  }
  void main() {
    float t = age - timing.x;
    float progress = clamp(t/timing.y,0.,1.);
    float exposure = min(.0035+.009*fract(flight.x*.727),max(t,0.));
    vec3 head = (modelViewMatrix * vec4(pointAt(t),1.)).xyz;
    vec3 previous = pointAt(t-exposure);
    previous.x -= exposure * relative;
    vec3 tail = (modelViewMatrix * vec4(previous,1.)).xyz;
    vec2 d = normalize(head.xy - tail.xy + vec2(.0001,0.));
    vec3 p = mix(tail,head,uv.x);
    float radius = (.046 + .043*flight.w)*(1.-.52*progress);
    p.xy += radius * (vec2(-d.y,d.x)*position.y + d*position.x*.45);
    coord = position.xy;
    heat = smoothstep(0.,.014,t)*(1.-smoothstep(.15,1.,progress))*flight.w;
    if (flight.w == 0.) {
      p = (modelViewMatrix * vec4(pointAt(0.),1.)).xyz;
      p.xy += position.xy * vec2(.52,.28);
      heat = .82*smoothstep(0.,.019,t)*(1.-smoothstep(.032,.15,t));
    }
    gl_Position = projectionMatrix*vec4(p,1.);
  }`;
const fragmentShader = `
  varying vec2 coord;
  varying float heat;
  void main() {
    float distance2 = coord.y*coord.y + pow(max(0.,abs(coord.x)-.68)*2.65,2.);
    float core = exp(-distance2*18.);
    float halo = exp(-distance2*3.);
    vec3 c = mix(vec3(1.,.165,.019),vec3(1.,.85,.46),core*heat);
    gl_FragColor = vec4(c,heat*(1.+.38*coord.x)*(1.36*core+.33*halo));
  }`;

export function wheelSparks(group, pitch) {
  const count = 32;
  const geometry = new T.InstancedBufferGeometry();
  const quad = new T.PlaneGeometry(2, 2);
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.attributes.position);
  geometry.setAttribute('uv', quad.attributes.uv);
  const flight = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const timing = new T.InstancedBufferAttribute(new Float32Array(count * 2), 2);
  geometry.setAttribute('flight', flight);
  geometry.setAttribute('timing', timing);
  // The first instance is a small contact glow at the wheel.
  timing.setXY(0, 0, 0.15);
  const uniforms = {
    relative: { value: 0 },
    age: { value: 0 },
    speed: { value: 0 },
    side: { value: 1 },
    axle: { value: 0 },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
  });
  const sparks = new T.Mesh(geometry, material);
  sparks.name = 'Wheel contact sparks';
  sparks.frustumCulled = false;
  sparks.renderOrder = 39;
  sparks.visible = false;
  group.add(sparks);

  let pass = -1,
    last = -1,
    seed;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const events = [];
  return {
    update({ age, number, speed, cameraSpeed, shots }, rate) {
      sparks.visible = false;
      if (rate < 0.85) return;
      if (pass !== number) {
        pass = number;
        last = -1;
        seed = (number + 1) * 72341;
        // Front bogie on approach, then a different axle on the return leg.
        const inset = (pitch - wheelbase) / 2;
        events.length = 0;
        events.push([trackingTime(8.05 + random() * 1.24), inset - axleOffset, 1]);
        // A short transfer exposes the wheels on the camera side of
        // the train. Full turns can leave us on the same bank twice.
        function rail(side) {
          const i = shots.findIndex((shot, k) => !shot.reveal && shots[k + 1]?.bank === side);
          const shot = shots[i];
          const axle = (i + 1) * pitch + (random() < 0.5 ? inset : -inset) + axleOffset;
          events.push([shot.end + shot.transfer * (0.35 + 0.14 * random()), axle, side]);
        }
        if (random() > 0.52) rail(1);
        rail(-1);
      }
      for (let i = 0; i < events.length; i++) {
        const [start, axle, side] = events[i];
        const elapsed = age - start;
        if (elapsed < 0 || elapsed > 0.58) continue;
        if (last !== i) {
          last = i;
          seed = (number + 3) * 9341 + i * 3911;
          geometry.instanceCount = 24 + Math.floor(random() * 9);
          for (let j = 1; j < geometry.instanceCount; j++) {
            const energy = random();
            flight.setXYZW(
              j,
              random() * 26 - 4,
              0.58 + random() * 4.6,
              3.2 + random() * 12,
              0.59 + energy * 0.67
            );
            timing.setXY(j, random() ** 1.4 * 0.158, 0.17 + energy * 0.24);
          }
          flight.needsUpdate = timing.needsUpdate = true;
        }
        uniforms.age.value = elapsed;
        uniforms.speed.value = speed;
        uniforms.relative.value = speed - cameraSpeed;
        uniforms.axle.value = axle;
        uniforms.side.value = side;
        sparks.visible = true;
        break;
      }
    },
    dispose() {
      sparks.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
