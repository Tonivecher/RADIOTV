import * as T from 'three';

const { Vector3, Matrix4, Quaternion } = T;
const smooth = T.MathUtils.smoothstep;
const localJoint = (bind, index) => new Vector3().fromArray(bind, index * 3).multiplyScalar(0.0001);

// Keep the line from elbow to wrist and soften the captured axial roll.
// The rotation occurs about that line, so the wrist and digits stay planted.
export function forearmRoll(bind) {
  const arms = [11, 24].map((upper) => {
    const elbow = localJoint(bind, upper + 1);
    const axis = localJoint(bind, upper + 2).sub(elbow).normalize();
    return { upper, elbow, axis };
  });
  const parent = new Quaternion(), actual = new Quaternion(), neutral = new Quaternion();
  const change = new Quaternion(), roll = new Quaternion();
  const from = new Vector3(), to = new Vector3();
  const pivot = new Vector3(), offset = new Vector3();
  return (rig) => {
    for (const { upper, elbow, axis } of arms) {
      const lower = rig[upper + 1];
      parent.setFromRotationMatrix(rig[upper]);
      actual.setFromRotationMatrix(lower);
      from.copy(axis).applyQuaternion(parent);
      to.copy(axis).applyQuaternion(actual);
      neutral.setFromUnitVectors(from, to).multiply(parent);
      change.copy(neutral).invert().multiply(actual);
      const angle = 2 * Math.atan2(axis.x * change.x + axis.y * change.y + axis.z * change.z, change.w);
      roll.setFromAxisAngle(to, 0.55 * Math.sin(angle) + 0.12 * Math.sin(2 * angle)).multiply(neutral);
      pivot.copy(elbow).applyMatrix4(lower);
      offset.copy(elbow).applyQuaternion(roll);
      lower.makeRotationFromQuaternion(roll).setPosition(pivot.sub(offset));
    }
  };
}

// Orient a grip from two independent directions: the rolled paper and
// the line from the wrist to the pinch between index and middle fingers.
function gripFrame(axis, fingers) {
  const side = new Vector3().crossVectors(axis, fingers).normalize();
  const tangent = new Vector3().crossVectors(side, axis).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axis, tangent, side));
}

function paper() {
  const tube = new T.CylinderGeometry(0.0072, 0.0045, 0.122, 18);
  tube.translate(0, 0.022, 0);
  const material = new T.ShaderMaterial({
    uniforms: { heat: { value: 0 } },
    vertexShader: `
      varying vec3 n;
      varying float h;
      void main() {
        h=position.y;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float heat;
      varying vec3 n;
      varying float h;
      void main() {
        vec3 paper=mix(vec3(.64,.39,.2),vec3(.89,.79,.60),smoothstep(-.012,-.01,h));
        paper*=.77+.22*dot(normalize(n),vec3(.4,.68,.59))+.051*sin(h*630.);
        float ash=smoothstep(.068,.073,h);
        vec3 coal=mix(vec3(.19,.084,.051),vec3(.49,.39,.34),smoothstep(.078,.08,h));
        coal+=vec3(1.,.207,.024)*(.38+heat*2.7)*smoothstep(.072,.075,h);
        gl_FragColor=vec4(mix(paper,coal,ash),1.);
      }`,
  });
  const mesh = new T.Mesh(tube, material);
  mesh.name = 'Rolled paper';
  return mesh;
}

// Billboards are emitted in carriage coordinates. The smoke stays behind
// when the hand moves or the dancer turns, and travels with the train.
function vapour(side) {
  const geometry = new T.InstancedBufferGeometry();
  const quad = new T.PlaneGeometry(2, 2);
  geometry.setIndex(quad.index);
  geometry.setAttribute('position', quad.getAttribute('position'));
  // Two seconds of ember trail and up to one second of exhalation.
  const count = 76;
  const particles = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const velocity = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  particles.setUsage(T.DynamicDrawUsage);
  velocity.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('birth', particles);
  geometry.setAttribute('drift', velocity);
  geometry.instanceCount = count;
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock: { value: 0 }, heat: { value: 0 } },
    vertexShader: `
      attribute vec4 birth;
      attribute vec3 drift;
      uniform float clock,heat;
      varying vec2 uvSmoke;
      varying float alpha,glow,puff,seed,age;
      void main(){
        float slot=float(gl_InstanceID);
        age=clamp(clock-birth.w,0.,2.15);
        glow=1.-step(.5,slot);
        puff=step(.36,length(drift));
        seed=slot*2.39996;
        float travel=mix(age,(1.-exp(-1.85*age))*.54,puff);
        vec3 pos=birth.xyz+drift*travel;
        // A jet loses momentum, rolls at its edges, then becomes buoyant.
        float eddy=age*(.011+.028*puff)*sin(2.4*age+seed);
        pos.x+=eddy+age*.048*cos(pos.y*8.+clock*1.63);
        pos.z+=age*.035*cos(seed-age*3.1);
        pos.y+=mix(.037,.193,puff)*age*age+eddy;
        float radius=mix(.011+.067*age,.019+.211*age+.039*travel,puff);
        alpha=mix(.094,.33,puff)*(1.-smoothstep(.03,1.94,age))/(1.+puff*1.14*age);
        if(glow>.5){radius=.021+.015*heat;alpha=.32+.39*heat;}
        if(alpha<=0.)radius=0.;
        vec4 v=modelViewMatrix*vec4(pos,1.);
        float a=seed+age*(.6+sin(seed));
        uvSmoke=mat2(cos(a),-sin(a),sin(a),cos(a))*position.xy;
        v.xy+=position.xy*radius;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: `
      varying vec2 uvSmoke;
      varying float alpha,glow,puff,seed,age;
      float hash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);
        u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
                   mix(hash(i+vec2(0,1)),hash(i+vec2(1)),u.x),u.y);
      }
      void main(){
        float r=dot(uvSmoke,uvSmoke);
        if(r>=1.||alpha<=0.)discard;
        float falloff=1.-r;
        vec3 color=vec3(1.,.31,.064);
        float density=falloff*falloff;
        if(glow<.5){
          vec2 uv=uvSmoke*2.72+vec2(seed,-age*.86);
          float billow=noise(uv);
          float curl=noise(uv*2.32+billow*1.83);
          float vapor=.68*billow+.32*curl;
          density*=smoothstep(.16,.71,vapor+.19*falloff-.086*age);
          color=mix(vec3(.64,.704,.793),vec3(.97,.939,.90),.34+.48*vapor+.15*puff);
        }
        gl_FragColor=vec4(color,alpha*density);
      }`,
  });
  const cloud = new T.Mesh(geometry, mat);
  cloud.name = 'Drifting smoke';
  cloud.frustumCulled = false;
  cloud.matrixAutoUpdate = false;
  cloud.renderOrder = 7;
  const local = new Matrix4();
  const point = new Vector3(),
    velocityDir = new Vector3();
  const mouth = new Vector3(),
    ember = new Vector3();
  const lastMouth = new Vector3(),
    lastEmber = new Vector3();
  let next = 1,
    trail = 0,
    breath = 0,
    previous = -Infinity;

  function emit(from, to, start, t, interval, jet) {
    // Emit at a fixed cadence along the actual path between two frames.
    // Separate rates keep the ember faint and the exhale continuous.
    while (start <= t) {
      point.lerpVectors(from, to, (start - previous) / (t - previous));
      particles.setXYZW(next, point.x, point.y, point.z, start);
      if (jet) {
        const speed = 1.02 + 0.13 * Math.cos(13 * start);
        velocity.setXYZ(
          next,
          velocityDir.x * speed,
          0.09 + 0.047 * Math.sin(start * 9),
          velocityDir.z * speed
        );
      } else {
        velocity.setXYZ(
          next,
          0.011 * Math.cos(start * 2.7),
          0.184 + 0.04 * Math.sin(start * 5),
          0.013
        );
      }
      next = (next % (count - 1)) + 1;
      start += interval;
    }
    return start;
  }

  function update(mesh, tip, lips, face, t, heat, exhale) {
    local.compose(mesh.position, mesh.quaternion, mesh.scale);
    cloud.matrix.copy(local).invert();
    cloud.matrixWorldNeedsUpdate = true;
    mat.uniforms.clock.value = t;
    mat.uniforms.heat.value = heat;
    ember.copy(tip).applyMatrix4(local);
    mouth.copy(lips).applyMatrix4(local);
    particles.setXYZW(0, ember.x, ember.y, ember.z, t);
    if (t < previous || t - previous > 0.25) {
      for (let i = 1; i < count; i++) particles.setW(i, t - 3);
      trail = breath = t;
      previous = t;
    }
    if (t > previous) {
      trail = emit(lastEmber, ember, trail, t, 0.068, false);
      if (exhale) {
        velocityDir
          .set(side * 0.75 + 0.062 * Math.sin(t * 5.7), 0.02, 0.72)
          .applyQuaternion(face)
          .applyQuaternion(mesh.quaternion);
        velocityDir.y = 0;
        velocityDir.normalize();
        breath = emit(lastMouth, mouth, breath, t, 0.025, true);
      } else breath = t;
    }
    lastMouth.copy(mouth);
    lastEmber.copy(ember);
    previous = t;
    particles.needsUpdate = velocity.needsUpdate = true;
  }
  return { cloud, update };
}

// The first two fingers pinch the roll. The others close progressively
// from index to little finger. Pivot each phalanx about its own bind origin.
function fingers(bind, rig, side) {
  const wrist = side > 0 ? 13 : 26;
  const knuckle = side > 0 ? 32 : 37;
  const free = side > 0 ? 26 : 13;
  const other = side > 0 ? 37 : 32;
  const digits = Array.from({ length: 5 }, (_, i) => ({
    root: localJoint(bind, wrist + 1 + i),
    joint: localJoint(bind, knuckle + i),
    freeRoot: localJoint(bind, free + 1 + i),
    freeJoint: localJoint(bind, other + i),
    axis:
      i === 0
        ? new Vector3(0, -side, 0)
        : new Vector3(0.134, -side * 0.22, -side * 0.966).normalize(),
    flex: [0.24, 0.024, 0.044, 0.276, 0.433][i],
    curl: [0.314, 0.112, 0.166, 0.49, 0.672][i],
  }));
  const rotation = new Quaternion(),
    palm = new Quaternion(),
    pivot = new Vector3(),
    point = new Vector3();
  function turn(bone, parent, origin, axis, angle) {
    rotation.setFromAxisAngle(axis, angle);
    pivot.copy(origin).applyQuaternion(rotation);
    rig[bone]
      .makeRotationFromQuaternion(rotation)
      .setPosition(point.subVectors(origin, pivot))
      .premultiply(rig[parent]);
  }
  function relax(bone, parent, origin) {
    // Keep the free hand's captured expression, softening extreme extension.
    rotation.setFromRotationMatrix(rig[bone]).slerp(palm, 0.3);
    pivot.copy(origin).applyQuaternion(rotation);
    point.copy(origin).applyMatrix4(rig[parent]).sub(pivot);
    rig[bone].makeRotationFromQuaternion(rotation).setPosition(point);
  }
  return (time, pressure, grip = true) => {
    palm.setFromRotationMatrix(rig[free]);
    for (let i = 0; i < digits.length; i++) {
      const d = digits[i];
      const amount = 0.83 + 0.23 * pressure + 0.119 * Math.sin(2.79 * time - 0.48 * i + side);
      if (grip) {
        turn(wrist + 1 + i, wrist, d.root, d.axis, d.flex * amount);
        turn(knuckle + i, wrist + 1 + i, d.joint, d.axis, d.curl * amount);
      }
      relax(free + 1 + i, free, d.freeRoot);
      relax(other + i, free + 1 + i, d.freeJoint);
    }
  };
}

export function handGesture(id, mesh, bind, rig) {
  // Only the burgundy costume uses the prop. The other six retain both
  // hands from their original dance, without allocating a particle pool.
  if (id !== 6) {
    const left = fingers(bind, rig, -1),
      right = fingers(bind, rig, 1);
    return {
      update(time) {
        left(time, 0, false);
        right(time, 0, false);
      },
      dispose() {},
    };
  }
  return smokingGesture(mesh, bind, rig, 18.19, 7.62);
}

export function smokingGesture(mesh, bind, rig, cycle, delay) {
  const side = -1;
  const shoulder = side > 0 ? 11 : 24;
  const elbow = shoulder + 1,
    wrist = shoulder + 2;
  const articulate = fingers(bind, rig, side);
  const a = localJoint(bind, shoulder),
    b = localJoint(bind, elbow),
    c = localJoint(bind, wrist);
  const upper = b.distanceTo(a),
    lower = c.distanceTo(b);
  const grip = new Vector3(side * 0.596, 0.941, 0.095);
  const axis = new Vector3(side * 0.84, 0.533, 0)
    .normalize()
    .multiplyScalar(0.647)
    .addScaledVector(grip.clone().sub(c).normalize(), -0.762)
    .normalize();
  const draw = new Vector3(side * 0.765, -0.185, 0.618).normalize();
  const hold = gripFrame(draw, new Vector3(-side * 0.44, 0.8, -0.48)).multiply(
    gripFrame(axis, grip.clone().sub(c)).invert()
  );
  const prop = paper(),
    mist = vapour(side);
  const socket = new Vector3(),
    elbowPos = new Vector3(),
    wristPos = new Vector3();
  const lips = new Vector3(),
    pole = new Vector3(),
    aim = new Vector3(),
    reach = new Vector3();
  const finger = new Quaternion(),
    face = new Quaternion(),
    hand = new Quaternion(),
    rotate = new Quaternion();
  const offset = new Vector3(),
    tip = new Vector3(),
    from = new Vector3(),
    to = new Vector3();
  const base = new Vector3(0, 1, 0);
  mesh.add(prop, mist.cloud);
  const previous = [new Quaternion(), new Quaternion(), new Quaternion()];
  let lastTime = -Infinity;

  function align(bone, anchor, joint, child, target, mix, dt) {
    from.copy(child).applyMatrix4(rig[bone]);
    offset.copy(joint).applyMatrix4(rig[bone]);
    from.sub(offset).normalize();
    to.copy(target).sub(anchor).normalize();
    // Route the forearm in front of the chest instead of sweeping through
    // it when the two directions are nearly opposed.
    const curve = smooth(-from.dot(to), 0.1, 0.92);
    pole.set(bone === shoulder ? side * 0.52 : side * 0.13, 0, 1).transformDirection(rig[3]);
    to.lerp(from, 1 - mix)
      .addScaledVector(pole, curve * mix * (1 - mix) * 2.65)
      .normalize();
    rotate.setFromUnitVectors(from, to);
    hand.setFromRotationMatrix(rig[bone]).premultiply(rotate);
    if (dt > 0 && dt < 0.15 && mix < 1)
      hand.copy(previous[bone - shoulder].rotateTowards(hand, dt * 9));
    offset.copy(joint).applyQuaternion(hand);
    offset.subVectors(anchor, offset);
    rig[bone].makeRotationFromQuaternion(hand).setPosition(offset);
  }
  function update(t, distance, bend, breathe) {
    const dt = t - lastTime;
    const time = T.MathUtils.euclideanModulo(t - delay + 1.5, cycle) - 1.5;
    const mix = smooth(time, -1.39, 0) * (1 - smooth(time, 0.94, 2.48));
    const heat = smooth(time, -0.03, 0.37) * (1 - smooth(time, 0.76, 1.05));
    prop.visible = distance < 32;
    mist.cloud.visible = distance < 23;
    face.setFromRotationMatrix(rig[5]);
    lips.set(side * 0.009, 1.544, 0.062).applyMatrix4(rig[5]);
    // Keep limiting angular speed briefly after the reach has faded. A
    // fast captured turn may still be a few frames ahead of the wrist.
    if (mix > 0 || (time >= 2.48 && time < 2.86)) {
      // A two-link arm reaches the mouth without stretching. The pole keeps
      // the elbow outside the rib cage; blending rotations preserves lengths.
      socket.copy(a).applyMatrix4(rig[shoulder]);
      finger.copy(face).multiply(hold);
      wristPos.copy(grip).sub(c).applyQuaternion(finger).negate().add(lips);
      wristPos.addScaledVector(aim.copy(draw).applyQuaternion(face), 0.039);
      wristPos.z -= breathe;
      reach.copy(wristPos).sub(socket);
      const d = T.MathUtils.clamp(reach.length(), 0.052, upper + lower - 0.002);
      reach.normalize();
      const axial = (upper * upper - lower * lower + d * d) / (2 * d);
      pole.set(side * 0.72, -1, 0.49).transformDirection(rig[3]);
      pole.addScaledVector(reach, -pole.dot(reach)).normalize();
      elbowPos
        .copy(socket)
        .addScaledVector(reach, axial)
        .addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - axial * axial)));
      align(shoulder, socket, a, b, elbowPos, mix, dt);
      elbowPos.copy(b).applyMatrix4(rig[shoulder]);
      align(elbow, elbowPos, b, c, wristPos, mix, dt);
      wristPos.copy(c).applyMatrix4(rig[elbow]);
      hand.setFromRotationMatrix(rig[wrist]).slerp(finger.copy(face).multiply(hold), mix);
      // When a recorded wrist rolls past 180 degrees, the shortest turn
      // changes direction. Bound angular velocity during this hand-off.
      if (dt > 0 && dt < 0.15 && mix < 1) hand.copy(previous[2].rotateTowards(hand, dt * 10));
      offset.copy(c).applyQuaternion(hand);
      offset.subVectors(wristPos, offset);
      rig[wrist].makeRotationFromQuaternion(hand).setPosition(offset);
    }
    lastTime = t;
    for (let i = 0; i < 3; i++) previous[i].setFromRotationMatrix(rig[shoulder + i]);
    const exhale = smooth(time, 1.16, 1.43) * (1 - smooth(time, 1.87, 2.22));
    mesh.material.uniforms.breath?.value.set(heat, exhale);
    articulate(t, mix);
    if (!prop.visible) return;
    prop.position.copy(grip).applyMatrix4(rig[wrist]);
    prop.position.y -= bend;
    prop.position.z += breathe;
    prop.quaternion.setFromUnitVectors(base, aim.copy(axis).transformDirection(rig[wrist]));
    prop.material.uniforms.heat.value = heat;
    if (!mist.cloud.visible) return;
    tip.copy(prop.position).addScaledVector(aim, 0.083);
    lips.set(0, 1.544, 0.065).applyMatrix4(rig[5]);
    lips.y -= bend;
    mist.update(mesh, tip, lips, face, t, heat, exhale > 0.15);
  }
  function dispose() {
    for (const obj of [prop, mist.cloud]) {
      obj.removeFromParent();
      obj.geometry.dispose();
      obj.material.dispose();
    }
  }
  return { update, dispose };
}
