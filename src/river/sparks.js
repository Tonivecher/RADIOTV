import * as T from 'three';
import { trackingTime } from './travelling.js';
import { wheelbase, axleOffset } from './coach.js';

// Each spark leaves the wheel at its own birth time. Both ends of the
// trail use that same contact point and the current camera.
const vertexShader = `
  attribute vec4 flight;
  attribute vec4 timing;
  uniform float age, speed, side, axle;
  varying vec2 coord;
  varying float heat, opacity, contactGlow;
  const float railClearance = .018;
  const float launchLift = .037;
  const float gravityHalf = 11.9;
  const float airDrag = 6.6;
  const float bedDrag = 35.;
  vec3 displacement(float t, float landing) {
    float airTime = min(t,landing);
    float airSlip = 1.+airDrag*airTime;
    float bedTime = t-airTime;
    // Keep the impact velocity continuous as drag increases on the bed.
    float run = airTime/airSlip + bedTime/((1.+bedDrag*bedTime)*airSlip*airSlip);
    float rise = (landing-airTime)*(launchLift/landing+gravityHalf*airTime);
    return vec3(flight.x*run,railClearance+rise,side*flight.z*run);
  }
  void main() {
    float t = age - timing.x;
    coord = position.xy;
    if (t <= 0. || t >= timing.y) {
      gl_Position = vec4(2.,2.,2.,1.);
      return;
    }

    vec3 contact = vec3(-axle,0.,side*.782);
    contactGlow = 0.;
    if (flight.w == 0.) {
      vec4 view = modelViewMatrix*vec4(contact+vec3(0.,railClearance+launchLift,0.),1.);
      view.xy += position.xy*vec2(.24,.115);
      heat = .83;
      opacity = .57*smoothstep(0.,.014,t)*(1.-smoothstep(.027,timing.y,t));
      contactGlow = 1.;
      gl_Position = projectionMatrix*view;
      return;
    }

    float landing = flight.y;
    float airPhase = min(1.,t/landing);
    float bedPhase = smoothstep(landing,timing.y,t);
    float impact = smoothstep(landing,landing+.021,t);
    contact.x -= speed*t;
    vec3 head = (modelViewMatrix*vec4(contact+displacement(t,landing),1.)).xyz;
    float shutter = timing.z*mix(.86,1.15,airPhase)*(1.-.72*impact);
    vec3 tail = (modelViewMatrix*vec4(contact+displacement(max(0.,t-shutter),landing),1.)).xyz;
    // Divide by depth before finding the perpendicular. The common lens
    // scale cancels in view units, even during a camera transfer.
    vec2 delta = head.xy/max(.01,-head.z)-tail.xy/max(.01,-tail.z);
    vec2 axis = length(delta) > .000001 ? normalize(delta) : vec2(1.,0.);
    vec2 crosswise = vec2(-axis.y,axis.x);
    float radius = timing.w*(1.-.28*airPhase)*(1.-.58*bedPhase);
    vec3 view = mix(tail,head,uv.x);
    view.xy += radius*(crosswise*position.y + axis*position.x*.72);
    heat = mix(.48,1.,flight.w)*exp(-.85*airPhase-1.22*bedPhase);
    opacity = smoothstep(0.,.014,t)*mix(.49,1.14,flight.w)
            * (1.-.36*airPhase)*(1.-.48*impact)*(1.-bedPhase);
    gl_Position = projectionMatrix*vec4(view,1.);
  }`;
const fragmentShader = `
  varying vec2 coord;
  varying float heat, opacity, contactGlow;
  void main() {
    float along = .5+.5*coord.x;
    float crossSection = coord.y/mix(.45,1.,along);
    float cap = smoothstep(-1.,-.66,coord.x)*(1.-smoothstep(.58,1.,coord.x));
    float streak = cap*exp(-4.2*crossSection*crossSection)*mix(.26,.87,along);
    float beadOffset = coord.x-.48;
    float bead = exp(-12.*beadOffset*beadOffset-5.8*coord.y*coord.y);
    float glow = exp(-3.8*dot(coord,coord));
    float coverage = mix(streak+.48*bead,glow,contactGlow) *
      (1.-smoothstep(.78,1.,max(abs(coord.x),abs(coord.y))));
    vec3 color = mix(vec3(1.,.21,.046),vec3(1.,.92,.68),heat*mix(.48,1.,max(bead,contactGlow)));
    gl_FragColor = vec4(color,opacity*coverage);
  }`;

export function wheelSparks(group, pitch) {
  const count = 40;
  const geometry = new T.InstancedBufferGeometry();
  const quad = new T.PlaneGeometry(2, 2);
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.attributes.position);
  geometry.setAttribute('uv', quad.attributes.uv);
  const flight = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const timing = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  geometry.setAttribute('flight', flight);
  geometry.setAttribute('timing', timing);
  // The first instance is a small contact glow at the wheel.
  timing.setXYZW(0, 0, 0.205, 0, 0);
  const uniforms = {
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
    // Keep bright spark cores out of the lens pass's rail motion blur.
    blending: T.CustomBlending,
    blendSrc: T.SrcAlphaFactor,
    blendDst: T.OneFactor,
    blendSrcAlpha: T.OneFactor,
    blendDstAlpha: T.OneFactor,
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
    update({ age, number, speed, shots }, rate) {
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
          geometry.instanceCount = 32 + Math.floor(random() * 9);
          for (let j = 1; j < geometry.instanceCount; j++) {
            const energy = random() ** 0.87;
            const scatter = 2 * random() - 1;
            const along = 10.5 + (14 + 14 * energy) * scatter + (random() - 0.5) * 8;
            const landing = 0.108 + 0.128 * random() + 0.136 * energy ** 2.25;
            const lifetime = landing + 0.033 + 0.04 * energy;
            const outward = 4.2 + 3.6 * (1 - Math.abs(scatter)) + 2.4 * energy;
            flight.setXYZW(
              j,
              along,
              landing,
              outward,
              0.11 + 0.89 * energy
            );
            timing.setXYZW(
              j,
              random() ** 1.42 * Math.min(0.224, 0.558 - lifetime),
              lifetime,
              0.010 + 0.031 * energy,
              0.031 + 0.045 * energy
            );
          }
          flight.needsUpdate = timing.needsUpdate = true;
        }
        uniforms.age.value = elapsed;
        uniforms.speed.value = speed;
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
