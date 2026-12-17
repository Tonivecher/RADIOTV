import * as T from 'three';

const { Vector3, Matrix4, Quaternion } = T;
const smooth = T.MathUtils.smoothstep;
const localJoint = (bind, index) => new Vector3().fromArray(bind, index * 3).multiplyScalar(0.0001);

// Orient a grip from two independent directions: the rolled paper and
// the line from the wrist to the pinch between index and middle fingers.
function gripFrame(axis, fingers) {
  const side = new Vector3().crossVectors(axis, fingers).normalize();
  const tangent = new Vector3().crossVectors(side, axis).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axis, tangent, side));
}

function paper() {
  const tube = new T.CylinderGeometry(0.0076, 0.0045, 0.122, 12);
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
function vapour() {
  const geometry = new T.InstancedBufferGeometry();
  const quad = new T.PlaneGeometry(2, 2);
  geometry.setIndex(quad.index);
  geometry.setAttribute('position', quad.getAttribute('position'));
  const count = 38;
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
      varying float alpha,glow;
      void main(){
        float slot=float(gl_InstanceID);
        float age=clamp(clock-birth.w,0.,1.61);
        glow=1.-step(.5,slot);
        float puff=step(.24,drift.y);
        float seed=slot*2.39996;
        vec3 pos=birth.xyz+drift*age;
        pos.x+=age*(.034*sin(seed+age*2.2)+.052*cos(pos.y*9.+clock*1.7));
        pos.z+=age*.035*cos(seed-age*3.1);
        pos.y+=.037*age*age;
        float radius=mix(.013+.062*age,.039+.112*age,puff);
        alpha=mix(.113,.128,puff)*(1.-smoothstep(.1,1.56,age));
        if(glow>.5){radius=.021+.015*heat;alpha=.32+.39*heat;}
        vec4 v=modelViewMatrix*vec4(pos,1.);
        uvSmoke=position.xy;
        v.xy+=position.xy*radius;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: `
      varying vec2 uvSmoke;
      varying float alpha,glow;
      void main(){
        float r=dot(uvSmoke,uvSmoke);
        float a=alpha*pow(max(0.,1.-r),2.);
        vec3 c=mix(vec3(.82,.845,.87),vec3(1.,.31,.064),glow);
        gl_FragColor=vec4(c,a);
      }`,
  });
  const cloud = new T.Mesh(geometry, mat);
  cloud.name = 'Drifting smoke';
  cloud.frustumCulled = false;
  cloud.matrixAutoUpdate = false;
  cloud.renderOrder = 7;
  const p = new Vector3(),
    v = new Vector3();
  let next = 1,
    trail = -Infinity,
    breath = -1;
  function emit(slot, point, time) {
    p.copy(point).applyMatrix4(local);
    particles.setXYZW(slot, p.x, p.y, p.z, time);
  }
  const local = new Matrix4();
  function update(mesh, tip, lips, face, t, heat, exhale) {
    if (t < trail || t - trail > 1.7) {
      for (let i = 1; i < count; i++) particles.setW(i, t - 2);
      trail = breath = t - 1;
    }
    local.compose(mesh.position, mesh.quaternion, mesh.scale);
    cloud.matrix.copy(local).invert();
    cloud.matrixWorldNeedsUpdate = true;
    mat.uniforms.clock.value = t;
    mat.uniforms.heat.value = heat;
    emit(0, tip, t);
    if (t - trail > 0.064) {
      emit(next, tip, t);
      velocity.setXYZ(next, 0.011 * Math.cos(t * 2.7), 0.184 + 0.04 * Math.sin(t * 5), 0.013);
      next = (next % (count - 1)) + 1;
      trail = t;
    }
    if (exhale && t - breath > 0.047) {
      emit(next, lips, t);
      v.set(0.24 * Math.sin(t * 1.4) + 0.06, 0.155, 0.39)
        .applyQuaternion(face)
        .applyQuaternion(mesh.quaternion);
      v.y = Math.max(0.26, v.y + 0.12);
      velocity.setXYZ(next, v.x, v.y, v.z);
      next = (next % (count - 1)) + 1;
      breath = t;
    }
    particles.needsUpdate = velocity.needsUpdate = true;
  }
  return { cloud, update };
}

export function handGesture(id, mesh, bind, rig) {
  const side = id % 2 ? -1 : 1;
  const shoulder = side > 0 ? 11 : 24;
  const elbow = shoulder + 1,
    wrist = shoulder + 2;
  const knuckle = side > 0 ? 32 : 37;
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
    mist = vapour();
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
  const cycle = 17.2 + id * 0.91;
  const delay = [6.98, 12.4, 8.2, 3.54, 14.2, 10.6, 4.7][id];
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
    const time = T.MathUtils.euclideanModulo(t - delay + 1.25, cycle) - 1.25;
    const mix = smooth(time, -1.02, 0) * (1 - smooth(time, 0.94, 2.1));
    const heat = smooth(time, -0.03, 0.37) * (1 - smooth(time, 0.76, 1.05));
    prop.visible = distance < 32;
    mist.cloud.visible = distance < 23;
    face.setFromRotationMatrix(rig[5]);
    lips.set(side * 0.009, 1.544, 0.062).applyMatrix4(rig[5]);
    if (mix > 0) {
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
    // Keep the fingers on the same roll during the recorded wrist rotations.
    for (let i = 0; i < 5; i++) {
      rig[wrist + 1 + i].copy(rig[wrist]);
      rig[knuckle + i].copy(rig[wrist]);
    }
    if (!prop.visible) return;
    prop.position.copy(grip).applyMatrix4(rig[wrist]);
    prop.position.y -= bend;
    prop.position.z += breathe;
    prop.quaternion.setFromUnitVectors(base, aim.copy(axis).transformDirection(rig[wrist]));
    prop.material.uniforms.heat.value = heat;
    if (!mist.cloud.visible) return;
    lips.y -= bend;
    tip.copy(prop.position).addScaledVector(aim, 0.083);
    mist.update(mesh, tip, lips, face, t, heat, time > 1.32 && time < 2.04);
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
