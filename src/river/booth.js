import * as T from 'three';
import { cabinTones as tones } from '../constants/cabinTones.ts';
import { Batch } from './coach.js';
import { performer } from './performer.js';
import { dancer, loadCompany } from './company.js';
import { musicalCue } from './roofDance.js';

export const boothX = 11.2;
  export const floorHeight = 4.266,
  clearance = 2.62;
const deckWidth = 4.58,
  deckDepth = 2.73;
// Clear touchscreen field inside both front and perspective-foreshortened rear
// brass arches (|x_proj| >= 1.06), below the ceiling turntable & rear transom
// beam (y_proj >= 2.02), and above the floor sill.
export const GLASS_BOUNDS = {
  x: 0.98,
  yMin: 0.34,
  yMax: 1.90,
  z: -deckDepth * 0.5 - 0.004,
};
const vertex = `
  attribute vec3 base;
  attribute float kind;
  varying vec3 local,world,n,c;
  varying float type;
  varying vec2 sight;
  void main(){
    local=position; n=mat3(modelMatrix)*normal;
    vec3 cam=cameraPosition-modelMatrix[3].xyz;
    vec2 axis=normalize(vec2(dot(modelMatrix[0].xyz,cam),dot(modelMatrix[2].xyz,cam)));
    sight=vec2(dot(local.xz,axis),dot(local.xz,vec2(axis.y,-axis.x)));
    world=(modelMatrix*vec4(position,1.)).xyz;
    c=base;type=kind;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`;
const frame = `
  varying vec3 local,world,n,c;
  varying float type;
  varying vec2 sight;
  uniform vec3 warm,zenith,haze,sun;
  uniform float arrival,night,energy,time,roomId,focus,highlight,projection,chamber,surge;
  uniform vec3 accent;
  uniform vec4 feet;
  void main(){
    vec3 N=normalize(n),V=normalize(cameraPosition-world);
    vec3 R=reflect(-V,N);
    float edge=pow(max(0.,1.-abs(dot(V,N))),3.);
    vec3 lit=c*(.35+.24*(1.+N.y)+max(0.,dot(N,sun))*.45*warm);
    vec3 col=lit+mix(haze,zenith,.52)*(.115+edge*.24)+.19*pow(max(0.,dot(R,sun)),28.)*warm;
    vec3 warmChamber=mix(accent,vec3(1.,.72,.42),.46*chamber);
    vec3 flareCol=mix(vec3(1.,.78,.42),accent,.52);
    if(type>.5&&type<1.5){
      vec2 uv=local.xz;
      float ring=length(uv);
      float halo=exp(-abs(ring-.973)*6.);
      float stripe=1.-smoothstep(.007,.019,abs(ring-.973));
      float az=atan(uv.x,uv.y);
      float spoke=cos(az*36.+time*.22+roomId);
      float rib=.5+.5*cos(uv.x*27.);
      float groove=(.5+.5*sin(ring*131.))*(1.-smoothstep(.018,.056,fwidth(ring)));
      float brass=exp(-106.*abs(ring-1.189))+.46*exp(-141.*abs(ring-.841));
      float fan=exp(-28.*abs(ring-1.09))*(.49+.39*spoke);
      float inlay=exp(-87.*abs(abs(uv.x)-1.701+.29*cos(uv.y*1.7)));
      float shadow=exp(-dot(uv,uv)*3.2);
      vec3 floorAccent=mix(accent,warmChamber,chamber);
      col=lit*(.9+.08*rib)+accent*(.08+halo*.24+stripe*(.6+.23*energy));
      col+=vec3(.69,.46,.23)*(brass*(1.+.48*surge)+.52*inlay)+floorAccent*fan*(.57+.32*energy+.42*surge-.14*chamber);
      col+=flareCol*brass*.28*surge;
      col+=vec3(.061,.047,.046)*groove*(1.-smoothstep(.78,.97,ring));
      vec2 left=uv-feet.xy,right=uv-feet.zw;
      float shoe=min(dot(left,left),dot(right,right));
      col*=1.-.44*shadow;
      col+=accent*.078*exp(-abs(uv.x+.17)*3.2);
      col*=1.-.67*exp(-shoe*43.)-.27*exp(-shoe*7.2);
      col+=vec3(.11,.12,.16)*pow(1.-abs(dot(N,V)),6.);
      col+=accent*.12*exp(-abs(1.33-abs(uv.y))*8.);
    }
    if(type>1.5&&type<2.5)col=mix(accent,flareCol,.38*surge)*(1.04+.23*energy+.48*surge+.7*highlight)+.17*warm;
    if(type>2.5&&type<3.5)col=mix(vec3(1.,.86,.64),flareCol,.3*surge)*(1.+.18*energy+.42*surge);
    if(type>3.5&&type<4.5){
      float reflection=.23+.62*smoothstep(-.24,.45,R.y)+.11*sin(R.y*45.);
      float spec=pow(max(0.,cos(R.x*3.4+R.z*2.7+R.y)),16.);
      col=c*reflection+edge*accent*.35+spec*vec3(.59,.51,.39)+flareCol*surge*(.22+.36*edge);
    }
    if(type>4.5&&type<5.5){
      // A recessed turntable over the floor, with concentric light diffusers.
      float r=length(local.xz);
      float az=atan(local.z,local.x);
      float wave=sin(az*(3.+mod(roomId,3.))+time*.47+roomId);
      float louvers=.5+.5*cos(az*48.);
      float line=exp(-abs(r-.784-.049*wave)*49.);
      float rim=exp(-abs(r-1.009)*65.)+.51*exp(-abs(r-.605)*56.);
      vec3 roofGlow=mix(accent,warmChamber,chamber);
      col=vec3(.045,.044,.058)+roofGlow*(line*(.89+.31*energy+.38*surge)+rim*(1.+.32*surge));
      col+=mix(vec3(1.,.79,.54),flareCol,.35*surge)*(.25+.75*louvers)*exp(-abs(r-.927)*17.)*(1.+.45*surge-.12*chamber);
      col+=.61*vec3(1.,.86,.69)*(1.-smoothstep(.235,.278,r))*(1.+.18*chamber+.28*surge);
    }
    if(type>5.5){
      float r=local.y*1.36+time*.29+roomId;
      float bank=.72+.28*sin(r);
      vec3 bankGlow=mix(accent,warmChamber,chamber);
      col=bankGlow*bank*(.88+.23*energy+.34*surge-.16*chamber)+vec3(.23,.129,.054)*(1.+.35*chamber);
    }
    col=mix(col,haze,1.-exp(-.0038*max(0.,length(world-cameraPosition)-29.)));
    // Let the near frame pass between the camera and the dancer without
    // masking the choreography. Retain the rear ribs and the deck.
    float crossfade=smoothstep(.86,1.34,sight.x)*(1.-smoothstep(.41,.94,abs(sight.y)));
    crossfade*=smoothstep(.026,.12,local.y)*(1.-smoothstep(2.23,2.56,local.y));
    gl_FragColor=vec4(col,arrival*(1.-focus*(1.-projection)*crossfade*.98));
  }`;
const glassVertex = `
  varying vec3 world,n,localPos;
  varying vec2 coord;
  void main(){
    localPos=position;
    world=(modelMatrix*vec4(position,1.)).xyz;
    n=mat3(modelMatrix)*normal; coord=uv;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`;
const glass = `
  varying vec3 world,n,localPos;
  varying vec2 coord;
  uniform vec3 warm,haze,zenith,sun,accent;
  uniform float night,arrival,time,focus,projection;
  void main(){
    vec3 V=normalize(cameraPosition-world);
    vec3 N=normalize(n);
    vec3 R=reflect(-V,N);
    float fres=pow(1.-abs(dot(N,V)),3.);
    vec2 p=min(coord,1.-coord);
    float side=min(p.x,p.y);
    float bevel=1.-smoothstep(.004,.012,side);
    float gasket=exp(-32.*side);
    float horizon=smoothstep(-.17,.23,R.y);
    float angle=R.x+R.z*.28;
    float streak=pow(max(0.,cos(15.*angle+2.7*R.y+.35*sin(time*.27))),28.);
    float strip=pow(max(0.,cos(5.1*angle+R.y)),13.);
    float sunspot=pow(max(0.,dot(R,sun)),110.);
    vec3 col=mix(vec3(.045,.11,.17),mix(haze,zenith,.53),horizon)+vec3(.025,.073,.102);
    col+=mix(vec3(.43,.58,.68),accent,.42)*(gasket*.6+bevel*.38+strip*.22+streak*.32);
    col+=warm*sunspot;
    float alpha=.075+.40*fres+.11*strip+.10*streak+.28*gasket+.18*bevel+.45*sunspot;
    // A second, offset highlight evokes the far face of laminated glass.
    float skyline=1.5*R.x+.7*R.z+world.x*.00027;
    float tower=floor(25.*skyline);
    float roof=.016+.155*fract(sin(tower*39.157)*453.23);
    float pane=(1.-smoothstep(roof-.018,roof+.018,R.y))*smoothstep(-.21,-.105,R.y);
    float windows=pow(.5+.5*cos(R.y*480.),5.)*pow(.5+.5*sin(skyline*478.),3.);
    float seam=exp(-92.*abs(coord.x-.116));
    float lobe=pow(max(0.,cos(4.4*angle+R.y*.81-.93)),7.);
    col+=mix(vec3(.12,.19,.3),vec3(.88,.52,.21),windows)*pane*(.32+.34*night)*.72;
    col+=vec3(.22,.31,.36)*lobe+vec3(.38,.56,.58)*seam;
    alpha+=.058*pane+.08*lobe+.16*seam;
    if(!gl_FrontFacing){alpha=.32+.13*gasket;col=vec3(.032,.067,.107)+accent*.081+vec3(.08,.14,.22)*strip;}
    // Hold the view through both panes on a close pass. Edge reflections
    // survive the transition, without a moving flare across the eyes.
    alpha*=1.-max(focus,projection)*(.69-.37*gasket);
    float outAlpha=min(.77,alpha);
    // Subtle whole-pane electrochromic polarization across the physical front
    // window sheet (edge-to-edge into the gasket, zero inner backing box).
    if(projection>.001 && gl_FrontFacing && abs(localPos.z)>1.34){
      vec3 polar=mix(vec3(.020,.032,.056),col,.42)+accent*(.062*gasket+.038*bevel);
      col=mix(col,polar,projection*.48);
      outAlpha=mix(outAlpha,clamp(outAlpha+.105,.155,.32),projection);
    }
    gl_FragColor=vec4(col,outAlpha*arrival);
  }`;

function pavilion() {
  const b = new Batch(),
    w = deckWidth,
    d = deckDepth,
    h = clearance;
  const steel = 0x535964,
    rubber = 0x161b23,
    chrome = 0xc6bcb1;
  b.bevel(0, -0.091, 0, w + 0.18, 0.178, d + 0.13, 0.053, steel);
  b.box(0, -0.016, 0, w, 0.031, d, rubber, 1);
  b.bevel(0, h + 0.029, 0, w + 0.035, 0.073, d + 0.035, 0.028, rubber);
  b.box(0, h + 0.036, 0, w - 0.53, 0.086, d - 0.33, steel);
  for (const z of [-1, 1]) {
    const a = z * d * 0.5;
    for (const [y, height, c, kind] of [
      [-0.125, 0.041, rubber, 0],
      [-0.051, 0.019, chrome, 2],
      [0.035, 0.069, steel, 0],
      [0.074, 0.016, chrome, 0],
      [h - 0.034, 0.069, steel, 0],
      [h - 0.068, 0.012, chrome, 0],
      [h + 0.032, 0.019, chrome, 0],
    ]) {
      b.box(0, y, a, w + 0.068, height, 0.077, c, kind);
    }
    b.box(0, h - 0.062, z * 1.14, w - 0.47, 0.021, 0.047, chrome, 3);
    b.box(0, h - 0.04, z * 1.14, w - 0.335, 0.033, 0.12, steel);
    for (const s of [-1, 1]) {
      const x = s * w * 0.5;
      b.bevel(x, h * 0.5, a, 0.115, h, 0.108, 0.023, rubber);
      b.box(x + s * 0.045, h * 0.5, a, 0.022, h, 0.069, chrome);
      b.box(x, h * 0.5, a + 0.044 * z, 0.076, h, 0.024, steel);
      b.box(x - 0.078 * s, h * 0.5, a, 0.024, h - 0.13, 0.023, chrome);
      b.box(x - 0.111 * s, h * 0.5, a - 0.093 * z, 0.016, h - 0.185, 0.022, chrome, 2);
      b.box(x - 0.261 * s, h * 0.5, a, 0.016, h, 0.025, steel);
      for (const y of [0.08, h - 0.102]) b.box(x - 0.116 * s, y, a, 0.292, 0.082, 0.117, steel);
      for (let i = 0; i < 4; i++)
        b.wheel(x - s * (0.087 + 0.099 * i), -0.086, a, 0.018, 0.13, chrome);
    }
    for (const x of [-1.77, 1.77]) b.box(x, -0.184, z * 1.02, 0.342, 0.17, 0.348, rubber);
    const x = z * w * 0.5;
    for (const y of [0.032, h - 0.036]) b.box(x, y, 0, 0.082, 0.074, d, steel);
    b.box(x, h - 0.087, 0, 0.019, 0.016, d - 0.31, chrome, 2);
    b.box(x, 0.082, 0, 0.04, 0.021, d, chrome);
    if (z > 0)
      for (let i = -2; i <= 2; i++) {
        b.box(i * 0.757, h - 0.012, 0, 0.269, 0.029, 0.21, steel);
        b.box(i * 0.757, h - 0.035, 0.045, 0.153, 0.022, 0.097, chrome, 3);
      }
  }
  // Three concentric brass arches at the sides of each clear sight line.
  // Bake the canopy, rails and ribs into one buffer shared by all cars.
  const brass = 0xb78b59;
  const disc = new T.CylinderGeometry(1, 1, 1, 64);
  b.add(disc, 0, h - 0.049, 0, 1.083, 0.062, 1.083, brass, 4);
  b.add(disc, 0, h - 0.087, 0, 1.045, 0.019, 1.045, rubber, 5);
  b.add(disc, 0, h + 0.089, 0, 1.053, 0.022, 1.053, rubber, 5);
  disc.dispose();
  for (const sign of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const radius = 0.49 + 0.119 * k;
      const path = [];
      for (let j = 0; j <= 12; j++) {
        const a = (Math.PI * 0.5 * j) / 12;
        path.push(
          new T.Vector3(
            sign * (1.421 + radius * Math.sin(a)),
            h - 0.069 - 0.49 + radius * 0.79 * Math.cos(a) - 0.082 * k,
            0
          )
        );
      }
      const foot = path.at(-1);
      path.push(new T.Vector3(foot.x, 0.46, 0));
      for (let j = 1; j <= 9; j++) {
        const a = (Math.PI * 0.5 * j) / 9;
        path.push(
          new T.Vector3(foot.x - sign * 0.38 * (1 - Math.cos(a)), 0.46 - 0.38 * Math.sin(a), 0)
        );
      }
      const arc = new T.TubeGeometry(
        new T.CatmullRomCurve3(path),
        42,
        k === 1 ? 0.018 : 0.033,
        6,
        false
      );
      for (const z of [-1.242, 1.242]) b.add(arc, 0, 0, z, 1, 1, 1, brass, k === 1 ? 6 : 4);
      arc.dispose();
    }
    for (let j = -5; j <= 5; j++) {
      const z = j * 0.21,
        len = 0.137 + 0.35 * (0.5 + 0.5 * Math.cos(z * 5.36));
      b.box(2.217 * sign, 0.105 + len / 2, z, 0.036, len + 0.06, 0.043, brass, 4);
      b.box(2.186 * sign, 0.105 + len / 2, z, 0.017, len, 0.018, chrome, 6);
    }
    for (const z of [-1, 1]) {
      b.box(sign * 2.198, 0.248, z * 1.199, 0.186, 0.33, 0.15, brass, 4);
      b.box(sign * 2.18, h - 0.216, z * 1.204, 0.21, 0.23, 0.167, brass, 4);
      b.box(sign * 2.209, h * 0.5, z * 1.281, 0.073, 2.22, 0.044, rubber);
    }
    b.box(0, -0.116, sign * 1.424, w + 0.059, 0.026, 0.027, brass, 4);
    b.box(0, h + 0.079, sign * 1.328, w - 0.075, 0.026, 0.047, brass, 4);
  }
  return b.geometry();
}
// Transform the ray into each car's own frame, including suspension and roll.
export function cabinPicker(rooms) {
  const bounds = new T.Box3(
    new T.Vector3(-deckWidth / 2, 0, -deckDepth / 2),
    new T.Vector3(deckWidth / 2, clearance, deckDepth / 2)
  );
  const inverse = new T.Matrix4(), local = new T.Ray(), hit = new T.Vector3();
  return (ray) => {
    let nearest = Infinity, result = null;
    for (let i = 0; i < rooms.length; i++) {
      const { room } = rooms[i];
      if (!room.visible) continue;
      local.copy(ray).applyMatrix4(inverse.copy(room.matrixWorld).invert());
      if (!local.intersectBox(bounds, hit)) continue;
      hit.applyMatrix4(room.matrixWorld);
      const distance = hit.distanceToSquared(ray.origin);
      if (distance < nearest) {
        nearest = distance;
        result = i;
      }
    }
    return result;
  };
}

export function cabinProjector(rooms) {
  const world = new T.Vector3(), clip = new T.Vector4();
  const corners = [
    [-GLASS_BOUNDS.x, GLASS_BOUNDS.yMin, GLASS_BOUNDS.z],
    [GLASS_BOUNDS.x, GLASS_BOUNDS.yMin, GLASS_BOUNDS.z],
    [-GLASS_BOUNDS.x, GLASS_BOUNDS.yMax, GLASS_BOUNDS.z],
    [GLASS_BOUNDS.x, GLASS_BOUNDS.yMax, GLASS_BOUNDS.z],
  ];
  function toScreen(room, lx, ly, lz, camera, width, height) {
    world.set(lx, ly, lz).applyMatrix4(room.matrixWorld);
    clip.set(world.x, world.y, world.z, 1)
      .applyMatrix4(camera.matrixWorldInverse)
      .applyMatrix4(camera.projectionMatrix);
    if (clip.w <= camera.near) return null;
    const nx = clip.x / clip.w, ny = clip.y / clip.w;
    return {
      x: (nx * 0.5 + 0.5) * width,
      y: (0.5 - ny * 0.5) * height,
      inView: nx > -1.18 && nx < 1.18 && ny > -1.18 && ny < 1.18,
    };
  }
  return (camera, width, height, focusedIndex = null) => {
    if (!width || !height) return { markers: [], glass: null };
    const markers = rooms.map(({ room }, index) => {
      if (!room.visible) return { index, x: 0, roofY: 0, visible: false };
      const top = toScreen(room, 0, clearance + 0.14, 0, camera, width, height);
      if (!top || !top.inView) return { index, x: 0, roofY: 0, visible: false };
      return { index, x: top.x, roofY: top.y, visible: true };
    });
    let glass = null;
    if (typeof focusedIndex === 'number' && rooms[focusedIndex]?.room.visible) {
      const { room } = rooms[focusedIndex];
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, ok = true;
      for (const [cx, cy, cz] of corners) {
        const pt = toScreen(room, cx, cy, cz, camera, width, height);
        if (!pt) { ok = false; break; }
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
      if (ok && maxX > minX + 40 && maxY > minY + 40) {
        glass = {
          left: minX,
          top: minY,
          width: maxX - minX,
          height: maxY - minY,
        };
      }
    }
    return { markers, glass };
  };
}

export function roofStudios(coaches, light, { castAssets, invalidate } = {}) {
  const structure = pavilion(),
    panel = new T.BoxGeometry(deckWidth, clearance, deckDepth);
  const rooms = coaches.map((car, i) => {
    const room = new T.Group();
    room.position.set(-boothX, floorHeight, 0);
    if (car.scale.x < 0) room.scale.x = -1;
    room.name = 'Dance cabin ' + (i + 1);
    room.updateMatrix();
    const uniforms = {
      ...light,
      feet: { value: new T.Vector4() },
      accent: { value: new T.Vector3(...tones[i]) },
      energy: { value: 0 },
      focus: { value: 0 },
      chamber: { value: 0 },
      surge: { value: 0 },
      roomId: { value: i },
      highlight: { value: 0 },
      projection: { value: 0 },
    };
    const frameMat = new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: frame,
      uniforms,
    });
    const glassMat = new T.ShaderMaterial({
      vertexShader: glassVertex,
      fragmentShader: glass,
      uniforms,
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
    });
    const windows = new T.Mesh(panel, glassMat);
    windows.position.y = clearance * 0.5;
    windows.renderOrder = 9;
    const actor = castAssets ? dancer(i, castAssets, uniforms) : performer(i, uniforms, { roof: true });
    room.add(new T.Mesh(structure, frameMat), actor.mesh, windows);
    car.add(room);
    return { actor, frameMat, glassMat, room, uniforms };
  });
  const shoe = new T.Vector3(),
    subject = new T.Vector3();
  let cast = -1,
    company = castAssets,
    lastTime = null;
  const mood = {
    active: false,
    phase: 'groove',
    confidence: 0,
    bounceScale: 1,
    swayScale: 1,
    armScale: 1,
    jumpScale: 1,
    buildProgress: 0,
    dropImpact: 0,
    chamber: 0,
    surge: 0,
  };
  const controller = new AbortController();
  if (!company && typeof window !== 'undefined') {
    // The light rig also covers offline, unsupported decoders and failed requests.
    loadCompany(controller.signal)
      .then((result) => {
        if (!result) return;
        if (controller.signal.aborted) {
          result.dispose();
          return;
        }
        company = result;
        rooms.forEach(({ actor, uniforms }, i) => {
          const replacement = dancer(i, company, uniforms);
          actor.mesh.parent.add(replacement.mesh);
          actor.mesh.removeFromParent();
          actor.dispose();
          rooms[i].actor = replacement;
        });
        invalidate?.();
      })
      .catch(() => {
        /* Keep the lightweight cast if the radio is on a weak connection. */
        if (!controller.signal.aborted) invalidate?.(false);
      });
  }
  return {
    subject,
    hitCabin: cabinPicker(rooms),
    projectCabins: cabinProjector(rooms),
    get company() {
      return company;
    },
    update(s, beat, r) {
      // Change the pairing only in the seven-second interval between trains.
      const switched = cast !== s.number;
      if (switched) {
        cast = s.number;
        for (let i = 0; i < rooms.length; i++) {
          const guest = rooms[(i + cast) % rooms.length].actor;
          rooms[i].room.add(guest.mesh);
        }
      }
      const target = musicalCue(r.music);
      const now = light.time?.value ?? 0;
      const dt = lastTime === null ? null : now - lastTime;
      lastTime = now;
      if (switched || dt === null || Math.abs(dt) > 1.2 || dt < 0) {
        mood.bounceScale = target.bounceScale;
        mood.swayScale = target.swayScale;
        mood.armScale = target.armScale;
        mood.jumpScale = target.jumpScale;
        mood.buildProgress = target.buildProgress;
        mood.dropImpact = target.dropImpact;
        mood.chamber = target.chamber;
        mood.surge = target.surge;
      } else {
        const k = 1 - Math.exp(-dt * 4.2);
        mood.bounceScale += (target.bounceScale - mood.bounceScale) * k;
        mood.swayScale += (target.swayScale - mood.swayScale) * k;
        mood.armScale += (target.armScale - mood.armScale) * k;
        mood.jumpScale += (target.jumpScale - mood.jumpScale) * k;
        mood.buildProgress += (target.buildProgress - mood.buildProgress) * k;
        mood.dropImpact += (target.dropImpact - mood.dropImpact) * k;
        mood.chamber += (target.chamber - mood.chamber) * k;
        mood.surge += (target.surge - mood.surge) * k;
      }
      mood.phase = target.phase;
      mood.confidence = target.confidence;
      mood.active =
        target.active ||
        mood.chamber > 1e-4 ||
        mood.surge > 1e-4 ||
        mood.buildProgress > 1e-4 ||
        mood.dropImpact > 1e-4 ||
        Math.abs(mood.bounceScale - 1) > 1e-4 ||
        Math.abs(mood.swayScale - 1) > 1e-4 ||
        Math.abs(mood.armScale - 1) > 1e-4 ||
        Math.abs(mood.jumpScale - 1) > 1e-4;
      const energy = Math.min(1, 0.7 * (r.bass || 0) + 0.33 * (r.mid || 0));
      const accent = Math.max(0, Math.cos(beat * Math.PI * 2)) ** 3 * (0.16 + energy * 0.84);
      for (let i = 0; i < rooms.length; i++) {
        const { room, uniforms, frameMat } = rooms[i];
        const id = (i + cast) % rooms.length;
        const actor = rooms[id].actor;
        uniforms.energy.value = energy * 0.56 + accent * 0.44;
        uniforms.chamber.value = mood.chamber;
        uniforms.surge.value = mood.surge;
        actor.mesh.material.transparent = s.arrival < 1;
        room.visible = s.arrival > 0.001;
        if (!room.visible) continue;
        // A fixed mark on the deck, never a turntable that faces the lens.
        const look = (s.shots?.[i].heading ?? i * Math.PI) + 0.08 * Math.cos(1.7 * id);
        const attention = s.soloist === i ? s.focus : 0;
        const projected = s.projectedCabin === i ? (s.glassProjection ?? 0) : 0;
        frameMat.transparent = (attention > 0 && projected < 0.999) || s.arrival < 1;
        uniforms.focus.value = attention;
        uniforms.projection.value = projected;
        uniforms.highlight.value = s.hovered === i ? 1 : Math.max(projected * 0.85, attention * 0.55);
        const relative =
          s.cameraX - s.trainX - room.position.x * coaches[i].scale.x - coaches[i].position.x;
        const distance = Math.hypot(relative, s.cameraZ);
        actor.update(
          beat,
          energy,
          accent,
          look,
          attention,
          distance,
          attention ? Math.atan2(relative, s.cameraZ) : look,
          attention ? Math.atan2(s.eye - floorHeight - 1.62, distance) : 0,
          mood
        );
        if (attention) {
          subject.copy(actor.centre);
          subject.applyMatrix4(room.matrix).applyMatrix4(coaches[i].matrix);
        }
        for (const side of [0, 1]) {
          shoe.copy(actor.feet[side]);
          uniforms.feet.value.setComponent(side * 2, shoe.x).setComponent(side * 2 + 1, shoe.z);
        }
      }
    },
    dispose() {
      controller.abort();
      for (const x of rooms) {
        x.room.removeFromParent();
        x.actor.dispose();
        x.frameMat.dispose();
        x.glassMat.dispose();
      }
      company?.dispose();
      panel.dispose();
      structure.dispose();
    },
  };
}
