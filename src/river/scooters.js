import * as T from 'three';
import { riverSwell, scooterSurface, scooterWaterUniforms } from './river.js';
import { createScooter } from './scooterModel.js';
import { easeScooter, wakeLife } from './scooterMotion.js';
import { scooterCourse } from './voyage.js';

const ribbonSteps = 58;
const bowSteps = 5;
const across = [-1, -.62, -.30, 0, .30, .62, 1];
const sprayLimit = 720;
const emissionRate = 48;
const sprayLife = 1.15;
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
  float noise(vec2 p){
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    vec4 k=fract(sin(vec4(0.,13.4,71.9,85.3)+dot(i,vec2(13.4,71.9)))*4375.41);
    return mix(mix(k.x,k.y,f.x),mix(k.z,k.w,f.x),f.y);
  }
  void main(){
    float age=max(wake.x,0.);
    float decay=pow(1.-smoothstep(.12,${wakeLife},age),1.9)*wake.z;
    vec2 p=world.xz+vec2(origin,0.);
    float cloud=noise(p*1.3), grain=noise(p*5.7);
    float curl=noise(vec2(wake.w*5.5,wake.y*3.1));
    float edge=abs(wake.y+.23*(curl-.5)*smoothstep(0.,.55,age));
    float core=(1.-smoothstep(.04,.53,edge+cloud*.18-.05))*
      mix(.76,.39,smoothstep(.2,1.3,age));
    float field=smoothstep(.30,.75,.56*cloud+.29*grain+.33*curl);
    float spread=(1.-smoothstep(.39,1.,edge+.26*(cloud-.5)))*field;
    float pulse=edge-.59-.26*(curl-.5)-.12*cloud;
    float waves=exp(-abs(pulse)*13.)*(.55+.45*grain);
    float churn=decay*(core*(.56+.58*field)+spread*.73+waves*.19);
    if(churn<.007)discard;
    gl_FragColor=vec4(clamp(churn,0.,1.),clamp(decay*(.38*field+.62*waves),0.,1.),0.,1.);
  }`;
const sprayVertex = `
  uniform float dotsPerRadian;
  attribute vec4 drop;
  varying vec4 particle;
  varying vec3 world;
  void main(){
    world=position;
    particle=drop;
    if(drop.w<0.){
      vec3 drift=mat3(viewMatrix)*vec3(-sin(drop.z),.27,-cos(drop.z));
      particle.z=atan(-drift.y,drift.x);
    }
    vec4 p=viewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*p;
    gl_PointSize=clamp(drop.x*dotsPerRadian/max(1.,-p.z),1.,48.);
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
    float falloff=1.-smoothstep(.11,1.,r);
    if(particle.w<0.){
      float edge=sin(p.x*11.+cos(p.y*6.))*sin(p.y*9.+p.x*3.);
      falloff=(1.-smoothstep(.08,1.04,r+.21*edge))*(.69+.31*edge);
    }
    float alpha=particle.y*falloff;
    if(alpha<.018)discard;
    vec3 c=mix(vec3(.72,.86,.93),warm,.2+sun.y*.1)*(1.-.45*night);
    c=mix(c,haze,smoothstep(42.,130.,distance(cameraPosition,world)));
    gl_FragColor=vec4(c,alpha);
  }`;
const sheetVertex = `
  uniform float origin,time,waterY,route,stroke,landing,corner;
  varying vec4 sheet;
  ${riverSwell}
  ${scooterSurface}
  void main(){
    float side=sign(position.x), across=abs(position.x)-1.;
    float station=position.z, layer=position.y;
    float sweep=sin(2.64*station);
    float outer=max(0.,-side*corner)*.08;
    float burst=landing*(.59+.42*sweep);
    float breadth=.43+(.59*stroke+outer+1.23*burst)*sweep;
    float x=side*(.42+.18*sweep+across*breadth*(.64+.13*layer));
    float z=1.28-3.92*station-across*(.61+station*.61+.81*burst);
    float lip=pow(across,.62)*(.24+.37*sweep+outer+.89*burst);
    float fine=.025*sin(route*18.1-station*29.+layer*2.4)*across*across;
    vec3 p=(modelMatrix*vec4(x,lip*(.39+.31*layer)+fine+.029,z,1.)).xyz;
    p.y+=waterY+waterSwell(p.xz).x;
    sheet=vec4(station,across,layer,side);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;
const sheetFragment = `
  uniform vec3 warm;
  uniform float night,route,stroke,landing;
  varying vec4 sheet;
  float eddy(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    vec4 k=fract(sin(dot(i,vec2(12.47,66.1))+vec4(0.,12.47,66.1,78.57))*4723.36);
    return mix(mix(k.x,k.y,f.x),mix(k.z,k.w,f.x),f.y);
  }
  void main(){
    float station=sheet.x, spread=sheet.y;
    vec2 p=vec2(station*11.-route*(7.8+.77*sheet.z)+sheet.z*2.17,spread*5.7+sheet.w*.4);
    float cloud=eddy(p);
    float flecks=eddy(p*vec2(4.3,6.1)+vec2(cloud*1.7));
    float wisps=eddy(p*vec2(2.2,3.1));
    float edge=spread+.25*(.59*wisps+.41*flecks-.5);
    float rim=(1.-smoothstep(.28,.83,edge))*(1.-smoothstep(.67,.89,spread));
    float ends=smoothstep(.02,.22,station)*(1.-smoothstep(.69,.98,station));
    float aeration=smoothstep(.19,.81,cloud*.55+wisps*.24+flecks*.30);
    float veil=(.39+.22*stroke+.36*landing)*ends*rim;
    float density=mix(.09,.87,aeration)*mix(1.,.43,spread);
    float alpha=veil*density*exp(-sheet.z*(.43+.22*cloud));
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
      uniforms: light, side: T.DoubleSide, depthTest: false, depthWrite: false }),
    spray: new T.ShaderMaterial({ ...common, vertexShader: sprayVertex, fragmentShader: sprayFragment,
      uniforms: { ...light, dotsPerRadian: { value: 1 } } }),
  };
}
function effectMeshes(mats, id) {
  const wake = geometryOf((bowSteps + ribbonSteps + 1) * across.length, 'wakeData');
  const indices = [];
  for (let t = 0; t < ribbonSteps + bowSteps; t++) {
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
  const length = 20, width = 8;
  for (const side of [-1,1]) {
    for (let layer = 0; layer < 3; layer++) {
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
    ...light, route: { value: 0 }, stroke: { value: 0 }, landing: { value: 0 }, corner: { value: 0 },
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
function trailAt(trail, id, a, ship, origin, distance) {
  const geo = trail.geometry;
  const rows = distance < 35 ? ribbonSteps : distance < 69 ? 42 : 27;
  const { position, wakeData } = geo.attributes;
  const now = scooterCourse.contact(id, a, ship, sample);
  for (let row = 0; row < bowSteps; row++) {
    const along = row / bowSteps;
    const width = .30 + Math.sin(Math.PI * along) * .79 + .27 * along;
    for (let col = 0; col < across.length; col++) {
      const v = across[col], side = v * width;
      const i = row * across.length + col;
      const hull = 1.53 - 3.21 * along;
      position.setXYZ(i, now.x - origin + now.nx * hull + now.nz * side, 0, now.z + now.nz * hull - now.nx * side);
      wakeData.setXYZW(i, 0, v, now.air ? 0 : .8 + .19 * Math.sin(Math.PI * along), a - along * .22);
    }
  }
  for (let row = 0; row <= rows; row++) {
    const age = row * wakeLife / rows, t = a - age;
    const boat = scooterCourse.contact(id, t, ship + scooterCourse.shipSpeed * age, sample);
    const width = .57 + .97 * age + .094 * age * Math.min(7, boat.speed);
    const flow = (1 + .21 * Math.sin(2.16 * t + id)) * age * .28;
    const strength = boat.air ? 0 : .82 + .18 * easeScooter(age / .21);
    for (let col = 0; col < across.length; col++) {
      const v = across[col];
      const side = v * width + flow;
      const i = (row + bowSteps) * across.length + col;
      position.setXYZ(i, boat.x - origin - boat.nx * 1.68 + boat.nz * side, 0,
        boat.z - boat.nz * 1.68 - boat.nx * side);
      wakeData.setXYZW(i, age, v, strength, t);
    }
  }
  geo.setDrawRange(0, (rows + bowSteps) * (across.length - 1) * 6);
  position.needsUpdate = wakeData.needsUpdate = true;
}
function hash(n) {
  const a = Math.sin(n * 78.233 + 0.125) * 43758.5453;
  return a - Math.floor(a);
}
function droplets(mesh, id, time, ship, ambient, origin, waterY, distance) {
  const geo = mesh.geometry;
  const { position, drop } = geo.attributes;
  let points = 0;
  function spray(emission, cueAge, seed, kind) {
    const r = hash(seed), q = hash(seed + 13.93), n = hash(seed + 2.37);
    const age = time - emission;
    const jet = kind === 0;
    const impact = kind === 3;
    const mist = kind === 4 || kind === 5;
    const side = kind === 1 || kind === 4 ? -1 : kind === 2 || kind === 5 ? 1 : r < .5 ? -1 : 1;
    const turn = Math.max(0, -side * sample.turn);
    const startX = jet ? -1.65 : impact ? .06 + 2.16 * n - 1.21 : .19 + .99 * n;
    const startZ = jet ? (.24 * q - .12) : side * (.36 + .20 * q);
    const flow = jet ? -3.6 + 4.1 * n : impact ? -.95 + q * 4.2 : -4.7 + 4.4 * n;
    const spread = side * (jet ? .27 + r * 1.16 : impact ? 1.45 + 5.1 * n : 1.35 + 2.65 * q + turn * .105);
    const height = jet ? 1 + 1.38 * q : impact ? 1.75 + 3.75 * r :
      mist ? .52 + 1.0*r+turn*.04 : 1.06 + 1.57 * r + turn * .075;
    const drag = age / (1 + age * 1.5);
    const along = startX + flow * drag;
    const across = startZ + spread * drag;
    const y = .16 + height * age - 4.905 * age ** 2 + (jet ? .08 : 0);
    if (y < .035 || points >= sprayLimit) return;
    const x = sample.x + sample.nx * along + sample.nz * across;
    const z = sample.z + sample.nz * along - sample.nx * across;
    const size = (mist ? .19 + .44 * q : .011 + (jet ? .095 : impact ? .089 : .051) * q ** 2) * (1 + .62 * age);
    const alpha = (jet ? .67 : impact ? .77 : mist ? .27 : .59) * (.7 + .30*n) *
      (1 - easeScooter((age - .095) / (impact ? .82 : .48))) * (1 - .5 * cueAge);
    position.setXYZ(points, x-origin, waterY+sample.water+y, z);
    drop.setXYZW(points++, size, alpha, mist ? sample.yaw : 6.28 * r, mist ? -1.96 : 1.1 + 1.7 * q);
  }
  const last = Math.floor(time * emissionRate);
  const step = distance < 43 ? 1 : 2;
  for (let tick = last - Math.ceil(sprayLife * emissionRate); tick <= last; tick++) {
    if (tick % step) continue;
    const t = tick / emissionRate, age = time - t;
    scooterCourse.pose(id, t, ship + scooterCourse.shipSpeed * age, ambient - age, sample);
    if (sample.air) continue;
    const seed = tick + id * 1093;
    spray(t, 0, seed + .53, 0);
    spray(t, 0, seed + .81, 0);
    spray(t, 0, seed + 2.91, 1);
    spray(t, 0, seed + .17, 2);
    if (step === 1) {
      spray(t, 0, seed + 5.79, 4);
      spray(t, 0, seed + 6.29, 5);
    }
    if (Math.abs(sample.turn) > 3.1)
      spray(t, 0, seed + .35, sample.turn > 0 ? 1 : 2);
  }
  for (const cue of scooterCourse.events) {
    const age = time - cue.land;
    if (cue.id !== id || age < 0 || age > sprayLife) continue;
    for (let tick = 0; tick < 7; tick++) {
      const spread = tick * 0.019;
      if (age < spread) break;
      scooterCourse.pose(id, cue.land + spread, ship + scooterCourse.shipSpeed * (age - spread),
        ambient - age + spread, sample);
      for (let n = 0; n < (distance < 45 ? 14 : 6); n++)
        spray(cue.land + spread, spread, 5000 + id * 31 + tick * 141 + n, 3);
      spray(cue.land + spread, spread, 5410 + tick, 4);
      spray(cue.land + spread, spread, 5420 + tick, 5);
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
  const wakeMap = new T.WebGLRenderTarget(640, 384, { depthBuffer: false, stencilBuffer: false });
  wakeMap.texture.name = 'Watercraft foam and wake slopes';
  water.skiWake.value = wakeMap.texture;
  const overhead = new T.OrthographicCamera(-90,90,53,-53,1,16);
  overhead.rotation.x = -Math.PI / 2;
  overhead.layers.set(7);
  const clearColor = new T.Color();
  const locals = { ...light, ...water };
  const mats = materials(locals);
  const boats = [0,1].map(id => {
    const model = createScooter(id, light);
    const effects = effectMeshes(mats, id);
    const sheet = spraySheet(locals,id);
    group.add(model.group, effects.trail, effects.spray, sheet);
    return { ...model, ...effects, sheet, state: {}, last: NaN, posed: NaN, origin: NaN, lod: NaN };
  });
  const matrix = new T.Matrix4(), frustum = new T.Frustum(), bounds = new T.Sphere(new T.Vector3(), 12);
  const sampleCrest = {};
  function update(s, camera, height) {
    const a = s.voyageTime, ship = s.shipX, origin = light.origin.value;
    const waterY = light.waterY.value, ambient = light.time.value;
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
      if (visible) water.skiWakeActive.value = 1;
      bounds.radius = 6 + p.speed * .60;
      bounds.center.set(p.x - origin, waterY + 1, p.z);
      boat.spray.visible = distance < 83 && frustum.intersectsSphere(bounds);
      boat.sheet.visible = boat.spray.visible && !p.air && distance < 52;
      if (boat.sheet.visible) {
        const uniforms = boat.sheet.material.uniforms;
        const landing = easeScooter(p.impact/.038)*(1-easeScooter((p.impact-.062)/.388));
        boat.sheet.position.set(p.x-origin,0,p.z);
        boat.sheet.rotation.y = p.yaw;
        uniforms.route.value = a;
        uniforms.stroke.value = Math.min(1,p.speed/14);
        uniforms.corner.value = p.turn;
        uniforms.landing.value = landing;
      }
      const packet = water.skiCrests.value[id];
      const heading = water.skiHeadings.value[id];
      const hit = water.skiLandings.value[id];
      const shade = water.skiShadows.value[id];
      packet.set(0,0,0,1);
      hit.set(0,0,0,0);
      shade.set(p.x-origin, p.z, p.yaw, model.visible ? 1 / (1 + 2.8 * Math.max(0, p.height-p.water)) : 0);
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
      const lod = (visible ? 1 : 0) + (boat.spray.visible ? 2 : 0) +
        (distance < 35 ? 4 : distance < 43 ? 8 : distance < 69 ? 12 : 16);
      if (model.visible && boat.posed !== a) {
        boat.pose(p, a);
        boat.posed = a;
      }
      if (boat.last !== a || boat.origin !== origin || boat.lod !== lod) {
        if (visible) trailAt(boat.trail,id,a,ship,origin,distance);
        if (boat.spray.visible) droplets(boat.spray,id,a,ship,ambient,origin,waterY,distance);
      }
      boat.last = a;
      boat.origin = origin;
      boat.lod = lod;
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
        renderer.render(scene, overhead);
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
      group.clear();
    },
  };
}
