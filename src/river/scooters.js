import * as T from 'three';
import { riverSwell, scooterSurface, scooterWakeMap, scooterWakeNoise, scooterWaterUniforms } from './river.js';
import { createScooter } from './scooterModel.js';
import { createScooterShadows } from './scooterLighting.js';
import { easeScooter, wakeLife } from './scooterMotion.js';
import { scooterCourse } from './voyage.js';

const ribbonSteps = 64;
const bowSteps = 5;
const across = [-1, -.62, -.30, 0, .30, .62, 1];
const sprayLimit = 840;
const emissionRate = 48;
const sprayLife = 1.56;
const gravity = 9.81;
const ribbonVertex = `
  attribute vec4 wakeData;
  varying vec4 wake;
  varying vec3 world;
  void main(){
    wake=wakeData;
    world=position;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`;
const ribbonFragment = `
  uniform float origin;
  varying vec4 wake;
  varying vec3 world;
  ${scooterWakeNoise}
  void main(){
    float age=max(wake.x,0.);
    float decay=pow(1.-smoothstep(.05,${wakeLife},age),1.64)*wake.z;
    vec2 p=world.xz+vec2(origin,0.);
    float cloud=skiCells(mat2(.89,.46,-.46,.89)*p*1.17);
    float eddy=skiCells(vec2(wake.w*3.1,wake.y*2.7)+vec2(cloud,.2)*1.44);
    float edge=abs(wake.y+(eddy-.5)*mix(.15,.55,smoothstep(.05,1.,age)));
    float margin=1.-smoothstep(.63,1.,abs(wake.y));
    float core=1.-smoothstep(.02,.47+.10*cloud,edge);
    float broken=smoothstep(.24,.79,.64*cloud+.46*eddy);
    float bank=(1.-smoothstep(.23,.94,edge+.28*(cloud-.5)))*broken;
    float churn=decay*margin*(core*mix(.24,.97,broken)+bank*.63);
    float crest=exp(-abs(edge-.56-.27*(eddy-.5))*6.);
    gl_FragColor=vec4(min(churn,1.),decay*margin*(.27*core+.56*crest)*(.48+.52*broken),0.,1.);
  }`;
const sprayVertex = `
  uniform float dotsPerRadian,origin,time,waterY;
  attribute vec4 drop;
  varying vec4 particle;
  varying vec3 world;
  ${riverSwell}
  ${scooterSurface}
  void main(){
    world=position;
    particle=drop;
    vec3 drift=mat3(viewMatrix)*vec3(sin(drop.z),.38,cos(drop.z));
    particle.z=atan(-drift.y,drift.x);
    vec4 p=viewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*p;
    float pixels=drop.x*dotsPerRadian/max(1.,-p.z);
    gl_PointSize=clamp(pixels,1.,48.);
    float above=position.y-waterY-waterSwell(position.xz).x;
    particle.y*=smoothstep(.25,1.15,pixels)*smoothstep(-.02,.15,above)*
      (1.-smoothstep(55.,82.,distance(cameraPosition,position)));
  }`;
const sprayFragment = `
  uniform vec3 warm,haze,sun;
  uniform float night;
  varying vec4 particle;
  varying vec3 world;
  void main(){
    vec2 p=gl_PointCoord*2.-1.;
    vec2 a=vec2(cos(particle.z),sin(particle.z));
    p=vec2(dot(p,a),dot(p,vec2(-a.y,a.x)));
    p.y*=abs(particle.w);
    float r=dot(p,p);
    float falloff=1.-smoothstep(.18,.95,r);
    if(particle.w<0.){
      float edge=sin(p.x*6.+cos(p.y*8.))*sin(p.y*7.+p.x*4.);
      falloff=(1.-smoothstep(.06,.91,r+.25*edge))*(.74+.26*edge);
    }
    float alpha=particle.y*falloff;
    if(alpha<.004)discard;
    float backlight=.5+.5*dot(normalize(cameraPosition-world),-sun);
    vec3 c=mix(vec3(.69,.82,.9),warm,.17+.18*backlight)*(1.-.48*night);
    c=mix(c,haze,smoothstep(35.,118.,distance(cameraPosition,world)));
    gl_FragColor=vec4(c,alpha);
  }`;
const sheetVertex = `
  uniform float origin,time,waterY,route,stroke,corner;
  varying vec4 sheet;
  ${riverSwell}
  ${scooterSurface}
  void main(){
    float side=sign(position.x), across=abs(position.x)-1.;
    float station=position.z, layer=position.y;
    float sweep=sin(2.64*station);
    float outer=smoothstep(1.6,8.5,-side*corner);
    float breadth=.33+(.55*stroke+outer*1.36)*sweep;
    float x=side*(.42+.14*sweep+across*breadth*(.85+.22*layer));
    float z=1.28-3.45*station-across*(.66+station*.75+outer*.88);
    float lip=pow(across,.65)*(.14+(.34+outer*.83)*sweep);
    float fine=.025*sin(route*18.1-station*29.+layer*2.4)*across*across;
    vec3 p=(modelMatrix*vec4(x,lip*(.39+.31*layer)+fine+.029,z,1.)).xyz;
    p.y+=waterY+waterSwell(p.xz).x;
    sheet=vec4(station,across,layer,side);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;
const sheetFragment = `
  uniform vec3 warm;
  uniform float night,route,stroke,landing,corner,visibility;
  varying vec4 sheet;
  ${scooterWakeNoise}
  void main(){
    float station=sheet.x, spread=sheet.y;
    vec2 p=vec2(station*11.-route*(7.8+.77*sheet.z)+sheet.z*2.17,spread*5.7+sheet.w*.4);
    float cloud=skiCells(p);
    float flecks=skiCells(p*vec2(4.3,6.1)+vec2(cloud*1.7));
    float wisps=skiCells(p*vec2(2.2,3.1));
    float edge=spread+.25*(.59*wisps+.41*flecks-.5);
    float outer=smoothstep(1.6,8.5,-sheet.w*corner);
    float rim=(1.-smoothstep(.28+outer*.25,.83,edge))*(1.-smoothstep(.67,.89,spread));
    float ends=smoothstep(.02,.22,station)*(1.-smoothstep(.69,.98,station));
    float aeration=smoothstep(.19,.81,cloud*.55+wisps*.24+flecks*.30);
    float outerVeil=1.+outer*1.05-.36*smoothstep(1.6,8.5,sheet.w*corner);
    float veil=(.32+.22*stroke)*outerVeil*(1.-.58*landing)*ends*rim;
    float density=mix(.09,.87,aeration)*mix(1.,.43,spread);
    float alpha=visibility*veil*density*exp(-sheet.z*(.43+.22*cloud));
    if(alpha<.003)discard;
    vec3 value=mix(vec3(.81,.937,.97),warm,.19)*(1.-.49*night);
    gl_FragColor=vec4(value,alpha);
  }`;

function geometryOf(count, channel) {
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute(channel, new T.BufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  return geo;
}
function materials(light) {
  const common = { transparent: true, depthWrite: false };
  return {
    wake: new T.ShaderMaterial({ vertexShader: ribbonVertex, fragmentShader: ribbonFragment,
      uniforms: light, side: T.DoubleSide, depthTest: false, depthWrite: false,
      transparent: true, blending: T.CustomBlending, blendEquation: T.MaxEquation,
      blendSrc: T.OneFactor, blendDst: T.OneFactor, forceSinglePass: true }),
    spray: new T.ShaderMaterial({ ...common, vertexShader: sprayVertex, fragmentShader: sprayFragment,
      uniforms: { ...light, dotsPerRadian: { value: 1 } } }),
  };
}
function effectMeshes(mats, id) {
  // Two extra rows can anchor the takeoff and touchdown inside the history.
  const capacity = ribbonSteps + bowSteps + 2;
  const wake = geometryOf((capacity + 1) * across.length, 'wakeData');
  const indices = [];
  for (let t = 0; t < capacity; t++) {
    for (let w = 1; w < across.length; w++) {
      const i = t * across.length + w;
      indices.push(i - 1, i, i + across.length, i - 1, i + across.length, i - 1 + across.length);
    }
  }
  wake.setIndex(indices);
  const trail = new T.Mesh(wake, mats.wake);
  const spray = new T.Points(geometryOf(sprayLimit, 'drop'), mats.spray);
  trail.layers.set(7);
  trail.name = 'Watercraft world wake ' + (id + 1);
  spray.name = 'Watercraft bow, jet and landing spray ' + (id + 1);
  for (const mesh of [trail, spray]) {
    mesh.userData.skipReflection = true;
    mesh.frustumCulled = false;
  }
  trail.renderOrder = 8;
  spray.renderOrder = 9;
  return { trail, spray };
}

function spraySheet(light,id) {
  const positions = [], indices = [];
  const length = 18, width = 7;
  for (const side of [-1,1]) {
    for (let layer = 0; layer < 2; layer++) {
      const base = positions.length / 3;
      for (let x = 0; x <= length; x++) {
        for (let y = 0; y <= width; y++) {
          positions.push(side * (1 + y / width), layer, x / length);
          if (x && y) {
            const i = base + x * (width + 1) + y;
            indices.push(i,i-width-1,i-1, i-1,i-width-1,i-width-2);
          }
        }
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  const uniforms = {
    ...light, route: { value: 0 }, stroke: { value: 0 }, landing: { value: 0 },
    corner: { value: 0 }, visibility: { value: 0 },
  };
  const material = new T.ShaderMaterial({ vertexShader: sheetVertex, fragmentShader: sheetFragment,
    transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true, uniforms });
  const sheet = new T.Mesh(geometry,material);
  sheet.name = 'Watercraft chine spray sheets ' + (id + 1);
  sheet.frustumCulled = false;
  sheet.userData.skipReflection = true;
  sheet.renderOrder = 8;
  return sheet;
}

const sample = {};
const ages = new Float64Array(ribbonSteps + 3);
function trailAt(trail, id, a, ship, origin) {
  const geo = trail.geometry;
  const { position, wakeData } = geo.attributes;
  const now = scooterCourse.contact(id, a, ship, sample);
  const wetted = now.air ? 0 : easeScooter((now.impact + .018) / .16);
  for (let row = 0; row < bowSteps; row++) {
    const along = row / bowSteps;
    const width = .30 + Math.sin(Math.PI * along) * .79 + .27 * along;
    for (let col = 0; col < across.length; col++) {
      const v = across[col], side = v * width;
      const i = row * across.length + col;
      const hull = 1.53 - 3.21 * along;
      position.setXYZ(i, now.x - origin + now.nx * hull + now.nz * side, 0, now.z + now.nz * hull - now.nx * side);
      wakeData.setXYZW(i, 0, v, wetted * (.59 + .23 * Math.sin(Math.PI * along)), a - along * .22);
    }
  }
  for (let i = 0; i <= ribbonSteps; i++) ages[i] = i * wakeLife / ribbonSteps;
  let rows = ribbonSteps + 1;
  let jump;
  for (const cue of scooterCourse.events) {
    if (cue.id !== id || cue.at > a || cue.land < a - wakeLife) continue;
    jump = cue;
    for (const boundary of [cue.at, cue.land]) {
      const age = a - boundary;
      if (age <= 0 || age >= wakeLife) continue;
      let row = Math.floor(age * ribbonSteps / wakeLife) + 1;
      while (ages[row] < age) row++;
      ages.copyWithin(row + 1, row, rows);
      ages[row] = age;
      rows++;
    }
    break;
  }
  for (let row = 0; row < rows; row++) {
    const age = ages[row], t = a - age;
    const boat = scooterCourse.contact(id, t, ship + scooterCourse.shipSpeed * age, sample);
    const width = .66 + (1.12 + .059 * boat.speed) * age / (1 + .23 * age);
    const sidewash = T.MathUtils.clamp(-boat.turn / 8, -1, 1) * age / (1 + .7 * age);
    const flow = sidewash * .63 + Math.sin(4.09*t + id) * .14 * Math.min(1, age);
    const join = jump && t <= jump.land + 1.e-7
      ? easeScooter((jump.at - t) / .11)
      : easeScooter(boat.impact / .16);
    const strength = boat.air ? 0 : join * (.54 + .46 * easeScooter((boat.speed - 4.5) / 9));
    for (let col = 0; col < across.length; col++) {
      const v = across[col];
      const side = v * width + flow + v * v * sidewash * .36;
      const i = (row + bowSteps) * across.length + col;
      position.setXYZ(i, boat.x - origin - boat.nx * 1.68 + boat.nz * side, 0,
        boat.z - boat.nz * 1.68 - boat.nx * side);
      wakeData.setXYZW(i, age, v, strength, t);
    }
  }
  geo.setDrawRange(0, (rows + bowSteps - 1) * (across.length - 1) * 6);
  position.needsUpdate = wakeData.needsUpdate = true;
}
function hash(n) {
  const a = Math.sin(n * 78.233 + 0.125) * 43758.5453;
  return a - Math.floor(a);
}
function droplets(mesh, id, time, ship, ambient, origin, waterY) {
  const geo = mesh.geometry;
  const { position, drop } = geo.attributes;
  let points = 0;
  function particle(age, along, cross, forward, lateral, up, size, alpha, mist, seed) {
    const lift = .055 + age * (up - gravity * .5 * age);
    if (lift < -.10 || points >= sprayLimit) return;
    const travel = age / (1 + age * (mist ? 1.65 : .68));
    along += forward * travel;
    cross += lateral * travel;
    const x = sample.x + sample.nx * along + sample.nz * cross;
    const z = sample.z + sample.nz * along - sample.nx * cross;
    const fade = 1 - easeScooter((age - (mist ? .12 : .22)) / (mist ? .78 : 1.10));
    const angle = sample.yaw + Math.atan2(lateral, forward) + (seed - .5) * .75;
    position.setXYZ(points, x - origin, waterY + sample.water + lift, z);
    drop.setXYZW(points++, size * (mist ? 1 + .88 * age : 1), alpha * fade,
      angle, mist ? -1.84 : 1.25 + 1.4 * seed);
  }

  for (const cue of scooterCourse.events) {
    const age = time - cue.land;
    if (cue.id !== id || age < 0 || age > sprayLife) continue;
    // The packet starts at the contact, with energy from the entry and run.
    // Spread the release over a fraction of a second while the hull enters.
    scooterCourse.pose(id, cue.land, ship + scooterCourse.shipSpeed * age, ambient - age, sample);
    const entry = gravity * (cue.land - cue.at) - cue.verticalSpeed;
    const power = T.MathUtils.clamp(.56 + .090 * entry + .017 * sample.speed, .68, 1.45);
    const bias = T.MathUtils.clamp(-.13 * sample.turn, -.5, .5);
    for (let n = 0; n < 180; n++) {
      const seed = n + id * 1093 + Math.floor(cue.at * emissionRate);
      const r = hash(seed), q = hash(seed + 13.93), h = hash(seed + 2.37), v = hash(seed + 5.71);
      const delay = .13 * hash(seed + 31.7) ** 2;
      if (age < delay) continue;
      const side = r < .53 + bias ? 1 : -1;
      const mist = n % 3 === 0;
      const along = -.97 + 1.92 * q + delay * sample.speed * .34;
      const cross = side * (.33 + .23 * v);
      const forward = sample.speed * (.12 + .25 * q) - 2.7;
      const lateral = side * power * (2.7 + 4.9 * v) * (1 + side * bias * .5);
      const up = power * (mist ? 1.50 + 2.30 * v : 1.40 + 3.45 * h ** .49);
      const size = mist ? .28 + .54 * h : .035 + .095 * q ** 2;
      const alpha = mist ? .17 + .14 * q : .42 + .37 * v;
      particle(age - delay, along, cross, forward, lateral, up, size, alpha, mist, r);
    }
  }

  const last = Math.floor(time * emissionRate);
  for (let tick = last - emissionRate; tick <= last; tick++) {
    const t = tick / emissionRate, age = time - t;
    scooterCourse.pose(id, t, ship + scooterCourse.shipSpeed * age, ambient - age, sample);
    if (sample.air) continue;
    const seed = tick + id * 1093;
    const speed = T.MathUtils.clamp(sample.speed / 13, .33, 1.24);
    const jet = hash(seed + .53), jetWidth = hash(seed + 2.33);
    particle(age, -1.71, .21 * (jetWidth - .5), speed * (-4.2 + 5.4 * jet), 2.5 * (jetWidth - .5),
      speed * (1.3 + 2.1 * jet), .029 + .087 * jetWidth, .55, false, jet);
    if (tick % 2 === 0) {
      particle(age, -1.72, .07 - .14 * jetWidth, -2.5 * speed, 1.6 * (jetWidth - .5),
        speed * (1.25 + 1.35 * jet), .25 + .30 * jetWidth, .17, true, jet);
    }
    for (const side of [-1, 1]) {
      const outside = Math.max(0, -side * sample.turn) / 9;
      const intensity = speed + .86 * outside;
      for (let n = 0; n < 3; n++) {
        const r = hash(seed + .73 * side + 3.717 * n);
        const q = hash(seed + 1.58 * side - 5.31 * n);
        const mist = n === 2;
        const alpha = (mist ? .22 : .54) * speed * (n === 1 ? 1.25 * outside : 1);
        if (alpha < .015 || (mist && tick % 2)) continue;
        particle(age, .92 - 2.35 * r, side * (.40 + .13 * q), (3.4 * q - 2.25) * speed,
          side * (1.3 + 2.6 * r + 4.1 * outside) * intensity,
          (1.08 + 1.81 * q) * intensity + (n === 1 ? 1.45 * outside : 0),
          (mist ? .21 + .45 * q : .021 + .098 * r ** 2) * (1 + .26 * outside), alpha, mist, r);
      }
    }
  }
  geo.setDrawRange(0, points);
  position.needsUpdate = drop.needsUpdate = true;
}

export function createScooters(scene, light) {
  const group = new T.Group();
  group.name = 'Liner water scooters';
  scene.add(group);
  const water = scooterWaterUniforms();
  const updateShadow = createScooterShadows(water, light);
  const { width, height: wakeHeight, spanX, spanZ } = scooterWakeMap;
  const wakeMap = new T.WebGLRenderTarget(width, wakeHeight, { depthBuffer: false, stencilBuffer: false });
  wakeMap.texture.name = 'Watercraft foam and wake slopes';
  water.skiWake.value = wakeMap.texture;
  const wakeScene = new T.Scene();
  const overhead = new T.OrthographicCamera(-spanX/2, spanX/2, spanZ/2, -spanZ/2, 1, 16);
  overhead.rotation.x = -Math.PI / 2;
  const clearColor = new T.Color();
  const locals = { ...light, ...water };
  const mats = materials(locals);
  const boats = [0,1].map(id => {
    const model = createScooter(id, light);
    const effects = effectMeshes(mats, id);
    const sheet = spraySheet(locals,id);
    const wakePass = new T.Mesh(effects.trail.geometry, mats.wake);
    wakePass.frustumCulled = false;
    wakeScene.add(wakePass);
    group.add(model.group, effects.trail, effects.spray, sheet);
    return { ...model, ...effects, sheet, wakePass, state: {}, last: NaN, posed: NaN,
      ship: NaN, origin: NaN, wet: false, spraying: false };
  });
  const matrix = new T.Matrix4(), frustum = new T.Frustum(), bounds = new T.Sphere(new T.Vector3(), 12);
  const sampleCrest = {};
  let emissionTime = NaN, emissionShip = NaN, emissionAmbient;
  function update(s, camera, height) {
    const a = s.voyageTime, ship = s.shipX, origin = light.origin.value;
    const waterY = light.waterY.value, ambient = light.time.value;
    if (emissionTime !== a || emissionShip !== ship) {
      emissionAmbient = ambient;
      emissionTime = a;
      emissionShip = ship;
    }
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(matrix);
    mats.spray.uniforms.dotsPerRadian.value = height * camera.projectionMatrix.elements[5] * .5;
    water.skiWakeCenter.value.set(ship-origin,84);
    water.skiWakeActive.value = 0;
    for (let id = 0; id < boats.length; id++) {
      const boat = boats[id];
      const p = scooterCourse.pose(id, a, ship, ambient, boat.state);
      const distance = Math.hypot(p.x - s.cameraX, p.z - s.cameraZ, waterY + p.height - camera.position.y);
      const model = boat.group;
      model.visible = distance < 155;
      model.position.set(p.x - origin, waterY + p.height, p.z);
      model.rotation.set(-p.pitch, p.yaw, p.roll, 'YXZ');
      bounds.center.set(p.x - origin - .83*p.vx, waterY + .47, p.z - .83*p.vz);
      bounds.radius = 9 + p.speed * 2.5;
      const visible = distance < 130 && frustum.intersectsSphere(bounds);
      boat.trail.visible = visible;
      boat.wakePass.visible = visible;
      if (visible) water.skiWakeActive.value = 1;
      bounds.radius = 8 + p.speed * .73;
      bounds.center.set(p.x - origin - .52*p.vx, waterY + 1, p.z - .52*p.vz);
      boat.spray.visible = distance < 104 && frustum.intersectsSphere(bounds);
      boat.sheet.visible = boat.spray.visible && !p.air && distance < 58;
      if (boat.sheet.visible) {
        const uniforms = boat.sheet.material.uniforms;
        const landing = easeScooter(p.impact/.038)*(1-easeScooter((p.impact-.062)/.388));
        boat.sheet.position.set(p.x-origin,0,p.z);
        boat.sheet.rotation.y = p.yaw;
        uniforms.route.value = a;
        uniforms.stroke.value = Math.min(1,p.speed/14);
        uniforms.corner.value = p.turn;
        uniforms.landing.value = landing;
        uniforms.visibility.value = (1 - easeScooter((distance-39)/19)) *
          easeScooter((p.impact+.012)/.10);
      }
      const packet = water.skiCrests.value[id];
      const heading = water.skiHeadings.value[id];
      const hit = water.skiLandings.value[id];
      packet.set(0,0,0,1);
      hit.set(0,0,0,0);
      for (const event of scooterCourse.events) {
        if (event.id !== id) continue;
        if (a > event.at - 2.1 && a < event.at + 3.11) {
          const crest = scooterCourse.crest(event, a, ship, sampleCrest);
          if (Math.hypot(crest.x - s.cameraX, crest.z - s.cameraZ) < 126) {
            packet.set(crest.x-origin,crest.z,crest.height,crest.width);
            heading.set(crest.nx,crest.nz);
          }
        }
        const age = a - event.land;
        if (age >= 0 && age < 2.65) {
          const land = scooterCourse.contact(id,event.land,ship + scooterCourse.shipSpeed * age,sample);
          if (Math.hypot(land.x-s.cameraX,land.z-s.cameraZ)<135)
            hit.set(land.x-origin,land.z,age,easeScooter(age/.12)*(1-easeScooter((age-.39)/2.26)));
        }
      }
      if (model.visible && boat.posed !== a) {
        boat.pose(p, a);
        boat.posed = a;
      }
      updateShadow(id, p, model, boat.rig);
      const dirty = boat.last !== a || boat.ship !== ship || boat.origin !== origin;
      if (visible && (dirty || !boat.wet)) trailAt(boat.trail,id,a,ship,origin);
      if (boat.spray.visible && (dirty || !boat.spraying))
        droplets(boat.spray,id,a,ship,emissionAmbient,origin,waterY);
      boat.last = a;
      boat.ship = ship;
      boat.origin = origin;
      boat.wet = visible;
      boat.spraying = boat.spray.visible;
    }
  }
  return {
    water,
    update,
    renderWake(renderer) {
      if (!water.skiWakeActive.value) return;
      const center = water.skiWakeCenter.value;
      overhead.position.set(center.x,8,center.y);
      overhead.updateMatrixWorld(true);
      const target = renderer.getRenderTarget(), auto = renderer.autoClear;
      const alpha = renderer.getClearAlpha(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
      renderer.getClearColor(clearColor);
      try {
        renderer.setRenderTarget(wakeMap);
        renderer.setClearColor(0,0);
        renderer.autoClear = true;
        renderer.render(wakeScene, overhead);
      } finally {
        renderer.setRenderTarget(target, face, mip);
        renderer.setClearColor(clearColor, alpha);
        renderer.autoClear = auto;
      }
    },
    dispose() {
      group.removeFromParent();
      for (const boat of boats) {
        boat.dispose();
        boat.trail.geometry.dispose();
        boat.spray.geometry.dispose();
        boat.sheet.geometry.dispose();
        boat.sheet.material.dispose();
      }
      mats.wake.dispose();
      mats.spray.dispose();
      wakeMap.dispose();
      wakeScene.clear();
      group.clear();
    },
  };
}
