import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, PerspectiveCamera, Scene, Vector3, Vector4 } from 'three';
import { breaches, jumpPose } from './dolphinMotion.js';
import { illumination } from './illumination.js';
import { createRiver, scooterWaterUniforms } from './river.js';
import { createScooterShadows } from './scooterLighting.js';
import { createScooter } from './scooterModel.js';
import { backgroundSwell, crestHeight, scooterShots } from './scooterMotion.js';
import { createScooters } from './scooters.js';
import { sequence } from './travelling.js';
import { lane, scooterCourse as course, voyage, voyagePeriod } from './voyage.js';

const water = -9.6;
const run = sequence(21);
const shipAt = (t) => voyage(run,t,1.6,0,t,water).shipX;
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const near = (a,b,error) => assert(Math.abs(a-b) < error, `${a} vs ${b}`);

function state(id, time, lap = 0, ambient = time + lap * voyagePeriod) {
  return course.pose(id,time,shipAt(time + lap * voyagePeriod),ambient,{});
}

test('launches follow the crest into ballistic flight and resolve at the live waterline', () => {
  for (const cue of course.events) {
    const { at, land, id } = cue;
    const ride = state(id,at);
    const crest = course.crest(cue,at,shipAt(at),{});
    near(ride.water, backgroundSwell(ride.x,ride.z,at) + crestHeight(ride.x,ride.z,crest), .002);
    assert(ride.water - ride.surface > .48);
    assert(!state(id,at-.0001).air && ride.air);
    assert(!state(id,land).air && state(id,land-.0001).air);
    assert(land-at>.82 && land-at<1.17);
    for (const join of [at,land]) {
      const a = state(id,join-.0001), b = state(id,join+.0001);
      near(a.height,b.height,.002);
      near(a.pitch,b.pitch,.002);
      assert(distance(a,b)<.006);
    }
    const mid = state(id,(at+land)*.5);
    assert(mid.height-mid.water>1.17);
    near(mid.x-ride.x,cue.vx*(land-at)*.5,.0001);
    near(mid.z-ride.z,cue.vz*(land-at)*.5,.0001);
    const dip = state(id,land+.26), recovery = state(id,land+.64);
    assert(dip.height-dip.water < recovery.height-recovery.water-.09);
  }
});

test('both boats round the four sides and retain clearance through multiple passages', () => {
  for (const id of [0,1]) {
    const quadrants = new Set();
    for (let i=0;i<course.round*80;i++) {
      const a=i/80,p=course.heading(id,a,{});
      quadrants.add(Math.floor((Math.atan2(p.z-lane,p.x)+Math.PI)/(Math.PI/2)));
      const liner = Math.hypot(Math.max(-43.8-p.x,0,p.x-42),Math.max(Math.abs(p.z-lane)-10,0));
      assert(liner>2.8);
      assert(p.z - 61.45 > 5.2, 'ferry at z=57');
      assert(p.z - 1.8 > 64 && 164 - p.z > 54, 'bridge, launch and shoreline lanes');
      assert(p.speed > 4.7 && p.speed < 17);
      assert(Math.abs(p.turn) < 9.81);
      assert(distance(p,course.heading(1-id,a,{})) > 28);
      const again = course.heading(id,a+voyagePeriod,{});
      assert(distance(p,again)<.00001);
    }
    assert.equal(quadrants.size,4);
  }
  for(const lap of [0,1,3]) {
    for(const cue of breaches) {
      const phase = cue.at + lap*voyagePeriod;
      const flight = Math.sqrt(2*cue.height/9.81);
      const ship = shipAt(phase);
      for(let age=-flight-.36;age<flight+.36;age+=.025) {
        const d={x:ship+cue.x+age*cue.vx,z:lane+cue.z+age*cue.vz};
        for(const skew of [-.5,0,.5]) {
          for(const id of [0,1]) {
            const p=state(id,cue.at+age+skew,lap);
            assert(Math.hypot(distance(p,d),p.height-jumpPose(cue,age).y)>4.4);
          }
        }
      }
    }
  }
});

test('the normal camera frames the heading, crest, whole rider and landing on either screen', () => {
  for (const [w,h] of [[1280,720],[390,844],[360,900]]) {
    const cam = new PerspectiveCamera(38,w/h,.95,4500);
    for (const shot of scooterShots) {
      const cue = course.events.find(event => event.id === shot.id && event.at === shot.at);
      for (let i = 0; i <= 65; i++) {
        const t = cue.at-.35+i/30;
        const s = voyage(run,t,w/h,0,t,water);
        cam.position.set(s.cameraX,s.eye,s.cameraZ);
        cam.rotation.set(s.pitch,s.angle,s.roll,'YXZ');
        cam.fov=s.fov;
        cam.setViewOffset(w,h,0,h*(.5-s.horizon),w,h);
        cam.updateMatrixWorld(true);
        assert(cam.position.z < lane-15, 'camera clears the liner side');
        const p = state(shot.id,t);
        const object = new Group();
        object.position.set(p.x,water+p.height,p.z);
        object.rotation.set(-p.pitch,p.yaw,p.roll,'YXZ');
        object.updateMatrixWorld(true);
        const points = [
          [0,.28,1.62], [.53,.3,-1.27], [-.53,.3,-1.27], [0,1.76,-.22],
        ].map(v => object.localToWorld(new Vector3(...v)).project(cam));
        for (const v of points) {
          assert(v.z>0 && v.z<1);
          assert(Math.abs(v.x)<.94 && v.y>-.73 && v.y<.74, `${w}×${h}, ${shot.id}, ${t}: ${v.toArray()}`);
        }
      }
    }
  }
});

test('rider joints, palms and feet maintain contact at speed, in turns and under load', () => {
  for (const id of [0,1]) {
    const rider = createScooter(id,illumination(0).u);
    const bar = rider.group.getObjectByName('Steering and grips');
    for (let t=0;t<122;t+=.037) {
      rider.pose(state(id,t),t);
      rider.group.updateMatrixWorld(true);
      for (const side of [-1,1]) {
        const j=side<0 ? 4 : 10;
        const palm=new Vector3(0,-.076,.002).applyMatrix4(rider.rig[j+2]);
        const grip=bar.localToWorld(new Vector3(side*.31,.018,-.015));
        assert(palm.distanceTo(grip)<.039);
        const boot=new Vector3(0,-.084,0).applyMatrix4(rider.rig[j+5]);
        near(boot.y,.369,.001);
        assert(Math.abs(boot.x)>.36 && Math.abs(boot.x)<.46);
        const joint = n => new Vector3().setFromMatrixPosition(rider.rig[n]);
        near(joint(j).distanceTo(joint(j+1)),.32,.0001);
        near(joint(j+1).distanceTo(joint(j+2)),.264,.0001);
      }
    }
    rider.dispose();
  }
});

test('water shadows separate from the craft, soften and rejoin at the local waterline', () => {
  const { u } = illumination(0);
  const params = scooterWaterUniforms();
  const shadow = createScooterShadows(params, u);
  const model = new Group();
  const rig = [null, new Matrix4().makeTranslation(0, 1, -.4)];
  const p = { x: 880, z: 92, yaw: 0, height: .11, water: .04 };
  const [packet] = params.skiShadows.value;
  const contact = params.skiShadowContact.value;
  const [hull] = params.skiShadowHull.value;
  const [rider] = params.skiShadowRider.value;
  const [shape] = params.skiShadowHullShape.value;
  u.solar.value.set(-.6,.8,0);
  u.night.value = 0;
  shadow(0,p,model,rig);
  const docked = hull.clone(), closeContact = contact[0], narrow = shape.x;
  const nearWeight = packet.w;
  assert(closeContact > .3 && rider.x > hull.x);

  p.height += 1.5;
  shadow(0,p,model,rig);
  assert.equal(contact[0],0);
  assert(packet.w > 0 && packet.w < nearWeight);
  assert(hull.x - docked.x > 1 && hull.z > 0 && hull.z < docked.z);
  assert(shape.x < narrow);
  const airborne = hull.clone();
  p.water += 1.5;
  shadow(0,p,model,rig);
  near(hull.x,docked.x,1e-8);
  near(hull.z,docked.z,1e-8);
  near(contact[0],closeContact,1e-8);

  p.water -= 1.5;
  u.solar.value.x *= -1;
  shadow(0,p,model,rig);
  near(hull.x - p.x,p.x - airborne.x,1e-8);
  model.rotation.y = Math.PI / 2;
  shadow(0,p,model,rig);
  assert(shape.x < narrow / 2, 'the hull footprint turns with the body');
  const turned = hull.clone();
  const torso = rider.clone();
  u.origin.value = 3200;
  shadow(0,p,model,rig);
  near(hull.x + 3200,turned.x,1e-8);
  near(rider.x + 3200,torso.x,1e-8);
  near(packet.x + 3200,p.x,1e-8);
  assert.deepEqual(hull.toArray().slice(1),turned.toArray().slice(1));
  assert.deepEqual(rider.toArray().slice(1),torso.toArray().slice(1));

  const setSun = y => u.solar.value.set(Math.sqrt(1-y*y),y,0);
  setSun(.085);
  shadow(0,p,model,rig);
  assert(hull.x < turned.x - 3200 && hull.z > 0 && hull.z < turned.z * .4);
  setSun(.013);
  shadow(0,p,model,rig);
  assert(hull.z > 0 && hull.z < .001);
  setSun(-.05);
  u.moon.value.set(1,-.01,0);
  u.night.value = .4;
  shadow(0,p,model,rig);
  assert.equal(hull.z,0);
  assert.equal(rider.z,0);

  u.night.value = 1;
  u.moon.value.set(-Math.sqrt(.96),.2,0);
  shadow(0,p,model,rig);
  assert(hull.z > 0 && hull.z < turned.z * .15 && hull.x > packet.x);
  model.visible = false;
  shadow(0,p,model,rig);
  assert.equal(packet.w,0);
  assert.equal(contact[0],0);
  assert.equal(hull.z,0);
  assert.equal(rider.z,0);
});

test('a river without watercraft starts with all scooter shadow layers inactive', () => {
  const { u } = illumination(0);
  const scene = new Scene();
  const river = createRiver(scene,u,[new Vector4(),new Vector4(),new Vector4()]);
  const { uniforms } = scene.getObjectByName('River').material;
  assert(uniforms.skiShadows.value.every(p => p.w === 0));
  assert(uniforms.skiShadowContact.value.every(strength => strength === 0));
  assert(uniforms.skiShadowHull.value.every(p => p.z === 0));
  assert(uniforms.skiShadowRider.value.every(p => p.z === 0));
  river.dispose();
});

test('pause, seeks, rebase and teardown update only bounded world-space buffers', () => {
  const { u, advance } = illumination(0);
  const scene = new Scene();
  const scooters = createScooters(scene,u);
  const camera = new PerspectiveCamera(49,16/9,.95,4500);
  const root = scene.getObjectByName('Liner water scooters');
  const trail = root.getObjectByName('Watercraft world wake 1');
  const spray = root.getObjectByName('Watercraft bow, jet and landing spray 1');
  const sheets = root.getObjectByName('Watercraft chine spray sheets 1');
  const sprayPosition = spray.geometry.attributes.position;
  function update(t,ambient=t,origin=0,sky=94) {
    const s = voyage(run,t,16/9,0,ambient,water);
    u.origin.value=origin;
    advance(0,ambient,0,0,sky);
    camera.position.set(s.cameraX-origin,s.eye,s.cameraZ);
    camera.rotation.set(s.pitch,s.angle,s.roll,'YXZ');
    camera.updateMatrixWorld(true);
    scooters.update(s,camera,720);
  }
  update(81.77);
  assert(trail.visible && spray.visible && spray.geometry.drawRange.count>40);
  assert(sheets.visible);
  const version = sprayPosition.version;
  update(81.77,85);
  assert.equal(sprayPosition.version,version);
  assert.equal(sheets.material.uniforms.route.value,81.77);
  const boat = root.getObjectByName('Sport watercraft · Coral');
  const position = boat.position.clone();
  const daytime = scooters.water.skiShadowHull.value[0].clone();
  update(81.77,85,0,32);
  assert.deepEqual(boat.position.toArray(),position.toArray());
  assert(scooters.water.skiShadowHull.value[0].z < daytime.z*.2);
  assert.equal(sprayPosition.version,version);
  const before = trail.geometry.attributes.position.getX(20);
  update(81.77,85,-3200);
  near(trail.geometry.attributes.position.getX(20)-before,3200,.001);
  update(82.54);
  assert.equal(trail.geometry.attributes.wakeData.getZ(0),0,'bow has left the water');
  assert(!sheets.visible);
  update(83.23);
  assert(scooters.water.skiLandings.value[0].w>0);
  assert(sheets.visible && sheets.material.uniforms.landing.value>0);
  assert(trail.geometry.attributes.wakeData.getZ(0)>0);
  update(82.54);
  assert.equal(scooters.water.skiLandings.value[0].w,0);
  const flight = scooters.water.skiShadowHull.value[0].clone().sub(new Vector4(boat.position.x,boat.position.z,0,0));
  update(82.54+voyagePeriod,82.54+voyagePeriod,6400);
  assert(trail.visible && trail.geometry.drawRange.count<trail.geometry.index.count+1);
  const next = scooters.water.skiShadowHull.value[0];
  near(next.x-boat.position.x,flight.x,.003);
  near(next.y-boat.position.z,flight.y,.003);
  update(voyagePeriod/2+4);
  assert(!trail.visible && !spray.visible);
  const resources = new Set();
  root.traverse(node => {
    if(node.geometry) resources.add(node.geometry);
    if(node.material) resources.add(node.material);
  });
  const freed = new Set();
  for(const resource of resources) resource.addEventListener('dispose',()=>freed.add(resource));
  scooters.dispose();
  assert.equal(freed.size,resources.size);
  assert.equal(scene.children.length,0);
});

test('foam breaks at both flight boundaries and the landing spray stays near the contact', () => {
  const { u } = illumination(0);
  const scene = new Scene();
  const scooters = createScooters(scene, u);
  const camera = new PerspectiveCamera(49, 16 / 9, .95, 4500);
  const root = scene.getObjectByName('Liner water scooters');
  u.waterY.value = water;
  function draw(t, ambient = t, origin = 0) {
    const s = voyage(run, t, 16 / 9, 0, ambient, water);
    u.time.value = ambient;
    u.origin.value = origin;
    camera.position.set(s.cameraX - origin, s.eye, s.cameraZ);
    camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
    camera.updateMatrixWorld(true);
    scooters.update(s, camera, 720);
  }

  for (const cue of course.events.filter(({ at }) => at === 82 || at === 113)) {
    const { id, at, land } = cue;
    const wake = root.getObjectByName('Watercraft world wake ' + (id + 1)).geometry;
    const spray = root.getObjectByName('Watercraft bow, jet and landing spray ' + (id + 1));
    const { position, drop } = spray.geometry.attributes;
    const hit = state(id, land);
    function nearImpact() {
      const points = [];
      for (let i = 0; i < spray.geometry.drawRange.count; i++) {
        const dx = position.getX(i) + u.origin.value - hit.x;
        const dz = position.getZ(i) - hit.z;
        const height = position.getY(i) - water - hit.water;
        if (Math.abs(dx * hit.nx + dz * hit.nz) < 3.5 && height > .28 && drop.getY(i) > .05) {
          points.push({ height, side: dx * hit.nz - dz * hit.nx, mist: drop.getW(i) < 0 });
        }
      }
      return points;
    }

    draw(land - .075);
    assert.equal(nearImpact().length, 0);
    draw(land + .37);
    const { wakeData } = wake.attributes;
    const verts = (wake.drawRange.count / 36 + 1) * 7;
    const stamps = [];
    for (let i = 0; i < verts; i += 7) {
      const t = wakeData.getW(i);
      if (t >= at - .00001 && t <= land + .00001) {
        stamps.push(t);
        assert.equal(wakeData.getZ(i), 0);
      }
    }
    near(Math.min(...stamps), at, .00001);
    near(Math.max(...stamps), land, .00001);
    assert(wakeData.getZ(0) > 0);
    const burst = nearImpact();
    assert(burst.length > 35 && burst.some(point => point.mist) && burst.some(point => !point.mist));
    assert(burst.some(point => point.side > 2) && burst.some(point => point.side < -2));
    const snapshot = position.array.slice(0, spray.geometry.drawRange.count * 3);
    const version = position.version;
    draw(land + .37, land + 5);
    assert.equal(position.version, version);
    draw(land + .37, land + 5, 3200);
    assert.equal(spray.geometry.drawRange.count * 3, snapshot.length);
    for (let i = 0; i < snapshot.length; i++) {
      near(position.array[i] + (i % 3 === 0 ? 3200 : 0), snapshot[i], .0005);
    }
    draw(land + 1.65);
    assert.equal(nearImpact().length, 0);
    draw(land + .37);
    assert.deepEqual(position.array.slice(0, spray.geometry.drawRange.count * 3), snapshot);
  }
  scooters.dispose();
});
