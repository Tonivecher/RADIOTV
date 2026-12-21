import { MathUtils, Quaternion, Vector2, Vector3, Vector4 } from 'three';
import { axle, grip, skaters, wheelRadius } from './skateMotion.js';
import { grindRail, park, parkHeight } from './skateTerrain.js';

// Each caster is a set of capsules in an orthonormal light space. Sampling that
// space at a bowl fragment projects onto the actual curved mesh in its own pass.
const railCount = 3, riderSegments = 11;
const riderCount = skaters.length;
const wheelCenters = [-0.095, 0.095].flatMap(x => [-axle, axle].map(z => new Vector3(x, 0, z)));
const segmentCount = railCount + riderCount * riderSegments;
const words = 2 * segmentCount;
const spreadLimit = 0.24;
const wheelReach = 0.13;
const up = new Vector3(0, 1, 0);
const { clamp, smoothstep } = MathUtils;

export const shadowShader = `
  uniform vec3 shadowAcross, shadowUp, shadowLight;
  uniform vec2 shadowStyle;
  uniform bool skateCasters;
  uniform vec4 shadowSegments[${words}], shadowBounds[${riderCount + 1}];
  uniform vec4 wheelContacts[${riderCount * wheelCenters.length}], wheelBounds[${riderCount}];

  bool insideBounds(vec2 p, vec4 bounds, float pad) {
    return all(greaterThanEqual(p, bounds.xy-pad)) && all(lessThanEqual(p, bounds.zw+pad));
  }

  float castSegment(vec3 p, vec4 a, vec4 b, float edge) {
    vec2 ab = b.xy-a.xy, ap = p.xy-a.xy;
    float t = clamp(dot(ap,ab)/max(dot(ab,ab),.000001),0.,1.);
    float travel = mix(a.z,b.z,t)-p.z;
    // Ignore casters below the receiver. Spread grows with the distance to
    // the caster and broadens for a grazing or weak source.
    float soft = min(${spreadLimit},.009+max(0.,travel)*shadowStyle.y);
    float r = a.w;
    float falloff = soft+edge;
    float covered = 1.-smoothstep(max(0.,r-falloff*.58),r+falloff,length(ap-t*ab));
    float density = r/(r+soft*.65+edge*.35);
    return covered*density*smoothstep(-b.w,.018,travel);
  }

  float castBowl(vec3 localPoint, float edge) {
    if (shadowStyle.x <= .001) return 0.;
    vec3 p = vec3(dot(localPoint,shadowAcross),dot(localPoint,shadowUp),dot(localPoint,shadowLight));
    float cover = 0.;
    if (insideBounds(p.xy,shadowBounds[0],edge)) {
      for (int j=0;j<${railCount};j++)
        cover = max(cover,castSegment(p,shadowSegments[2*j],shadowSegments[2*j+1],edge));
    }
    if (skateCasters) {
      for (int i=0;i<${riderCount};i++) {
        if (insideBounds(p.xy,shadowBounds[i+1],edge)) {
          for (int j=0;j<${riderSegments};j++) {
            int k = 2*(${railCount}+i*${riderSegments}+j);
            cover = max(cover,castSegment(p,shadowSegments[k],shadowSegments[k+1],edge));
          }
        }
      }
    }
    return cover*shadowStyle.x;
  }

  float bowlContact(vec2 p, float edge) {
    float cover = 0.;
    // The base plates touch the slab at the actual ends of the bar.
    vec2 post = vec2(min(abs(p.x-(${grindRail.from}-${park.center})),
                        abs(p.x-(${grindRail.to}-${park.center}))), abs(p.y-(${grindRail.z})));
    cover = .64*(1.-smoothstep(.043,.114+edge,length(post)));
    if (skateCasters) {
      for (int i=0;i<${riderCount};i++) {
        if (insideBounds(p,wheelBounds[i],edge*2.)) {
          for (int j=0;j<${wheelCenters.length};j++) {
            vec4 tread = wheelContacts[${wheelCenters.length}*i+j];
            float blur = tread.w+edge;
            float spot = 1.-smoothstep(.018,.048+blur,length(p-tread.xy));
            cover = max(cover,tread.z*spot);
          }
        }
      }
    }
    return cover;
  }

  float rimLight(vec3 p) {
    // At low elevation the sunward rim screens the bottom. Intersect the ray
    // with the rim plane and feather across the beam of the bowl.
    float t = max(0.,${park.rim.toFixed(1)}-p.y)/max(.04,shadowLight.y);
    vec2 atRim = p.xz+t*shadowLight.xz;
    float u = atRim.x/${(park.max - park.center).toFixed(3)};
    float beam = ${park.width}*(1.-.13*clamp(u,-1.,1.));
    float r = length(vec2(u,atRim.y/beam));
    float soft = .025+min(t*.013,.14);
    return 1.-smoothstep(1.-soft,1.+soft,r);
  }
`;

function emptyBounds(bounds) {
  bounds.set(Infinity, Infinity, -Infinity, -Infinity);
}

function include(bounds, x, y, pad) {
  bounds.set(Math.min(bounds.x, x - pad), Math.min(bounds.y, y - pad),
    Math.max(bounds.z, x + pad), Math.max(bounds.w, y + pad));
}

export function skateShadows(parent, light) {
  const across = new Vector3(), vertical = new Vector3(), direction = new Vector3();
  const inverse = new Quaternion(), yaw = new Quaternion(), board = new Quaternion(), boardInverse = new Quaternion();
  const segments = Array.from({ length: words }, () => new Vector4());
  const bounds = Array.from({ length: riderCount + 1 }, () => new Vector4());
  const contacts = Array.from({ length: riderCount * wheelCenters.length }, () => new Vector4());
  const contactBounds = Array.from({ length: riderCount }, () => new Vector4());
  const a = new Vector3(), b = new Vector3(), offset = new Vector3(), tangent = new Vector3(), normal = new Vector3();
  const root = new Vector3();
  const { from, to, y, z, radius } = grindRail;
  const rail = [
    [new Vector3(from, y, z), new Vector3(to, y, z)],
    ...[from, to].map(x => [new Vector3(x, parkHeight(x, z), z), new Vector3(x, y, z)]),
  ];
  const uniforms = {
    shadowAcross: { value: across },
    shadowUp: { value: vertical },
    shadowLight: { value: direction },
    shadowStyle: { value: new Vector2() },
    skateCasters: { value: false },
    shadowSegments: { value: segments },
    shadowBounds: { value: bounds },
    wheelContacts: { value: contacts },
    wheelBounds: { value: contactBounds },
  };
  const style = uniforms.shadowStyle.value;

  function project(p, out, w) {
    // Keep x small even at a distant world origin.
    const x = p.x - park.center;
    out.set(x * across.x + p.y * across.y + p.z * across.z,
      x * vertical.x + p.y * vertical.y + p.z * vertical.z,
      x * direction.x + p.y * direction.y + p.z * direction.z, w);
  }

  function capsule(k, box, start, end, size, depthRadius = size) {
    const p = segments[2 * k], q = segments[2 * k + 1];
    project(start, p, size);
    project(end, q, depthRadius);
    include(box, p.x, p.y, size + spreadLimit);
    include(box, q.x, q.y, size + spreadLimit);
  }

  function joint(out, rig, id, x = 0, y = 0, z = 0) {
    return out.set(x, y, z).applyMatrix4(rig[id]).applyQuaternion(yaw).add(root);
  }

  return {
    uniforms,
    update(active) {
      uniforms.skateCasters.value = active;
      parent.getWorldQuaternion(inverse).invert();
      direction.copy(light.sun.value).applyQuaternion(inverse);
      const sun = smoothstep(light.solar.value.y, 0.015, 0.26);
      const moon = 0.34 * light.night.value * smoothstep(light.moon.value.y, 0.025, 0.18);
      const elevation = smoothstep(direction.y, 0.018, 0.16);
      style.x = (0.95 * sun + moon) * elevation;
      style.y = 0.018 + 0.031 * (1 - smoothstep(direction.y, 0.1, 0.5)) + 0.052 * light.night.value;
      across.set(direction.z, 0, -direction.x);
      if (across.lengthSq() < 1e-8) across.set(1, 0, 0);
      across.normalize();
      vertical.crossVectors(direction, across);
      emptyBounds(bounds[0]);
      for (let k = 0; k < rail.length; k++)
        capsule(k, bounds[0], ...rail[k], radius * (k === 0 ? 1 : 0.88));
      if (!active) for (const contact of contacts) contact.z = 0;
    },
    rider(i, state, rig, helmet) {
      const first = railCount + i * riderSegments, box = bounds[i + 1], contactBox = contactBounds[i];
      emptyBounds(box);
      emptyBounds(contactBox);
      yaw.setFromAxisAngle(up, state.yaw);
      board.copy(yaw).multiply(state.board);
      root.set(state.x, state.y, state.z);

      joint(a, rig, 0, 0, 0.03);
      joint(b, rig, 1, 0, 0.47);
      capsule(first, box, a, b, 0.185);
      joint(a, rig, 2, 0, 0.035);
      joint(b, rig, 2, 0, 0.125, -0.024);
      capsule(first + 1, box, a, b, helmet);

      let k = first + 2;
      for (const j of [4, 10]) {
        joint(a, rig, j);
        joint(b, rig, j + 1);
        capsule(k++, box, a, b, 0.066);
        a.copy(b);
        joint(b, rig, j + 2, 0, -0.075, 0.01);
        capsule(k++, box, a, b, 0.055);
        joint(a, rig, j + 3);
        joint(b, rig, j + 4);
        capsule(k++, box, a, b, 0.101);
        a.copy(b);
        joint(b, rig, j + 5, 0, -0.04, 0.047);
        capsule(k++, box, a, b, 0.082);
      }

      // Project the width of the deck perpendicular to its long axis, so an
      // edge-on flip narrows the cast even while the rider's pose stays upright.
      tangent.set(0, 0, 1).applyQuaternion(board).cross(direction);
      const endOn = 1 - smoothstep(tangent.lengthSq(), 0, 0.04);
      tangent.normalize();
      const width = Math.hypot(0.113 * tangent.dot(offset.set(1, 0, 0).applyQuaternion(board)),
        0.021 * tangent.dot(offset.set(0, 1, 0).applyQuaternion(board)));
      const size = Math.max(0.011, MathUtils.lerp(width, 0.105, endOn));
      a.set(0, grip + 0.015, -0.418 + size).applyQuaternion(board).add(root);
      b.set(0, grip + 0.015, 0.418 - size).applyQuaternion(board).add(root);
      capsule(k, box, a, b, size, 0.04);

      boardInverse.copy(board).invert();
      for (let j = 0; j < wheelCenters.length; j++) {
        const wheel = offset.copy(wheelCenters[j]).applyQuaternion(board).add(root);
        const { x, z } = wheel;
        const gx = (parkHeight(x + 0.012, z) - parkHeight(x - 0.012, z)) / 0.024;
        const gz = (parkHeight(x, z + 0.012) - parkHeight(x, z - 0.012)) / 0.024;
        normal.set(-gx, 1, -gz).normalize().applyQuaternion(boardInverse);
        const tread = Math.hypot(normal.y, normal.z);
        const scale = -wheelRadius / Math.max(tread, 1e-6);
        tangent.set(-0.015 * clamp(normal.x / 0.1, -1, 1), normal.y * scale, normal.z * scale)
          .applyQuaternion(board).add(wheel);
        const gap = Math.max(0, tangent.y - parkHeight(tangent.x, tangent.z));
        const strength = 1 - smoothstep(gap, 0.006, 0.14);
        contacts[i * wheelCenters.length + j].set(tangent.x - park.center, tangent.z, strength,
          0.034 + 0.34 * Math.min(gap, 0.14));
        include(contactBox, tangent.x - park.center, tangent.z, wheelReach);
      }
    },
  };
}
