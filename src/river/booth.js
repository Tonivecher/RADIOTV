import * as T from 'three';
import { Batch } from './coach.js';
import { performer } from './performer.js';
import { dancer, loadCompany } from './company.js';

export const boothX = 11.2;
export const floorHeight = 4.266,
  clearance = 2.62;
const deckWidth = 4.58,
  deckDepth = 2.73;
const vertex = `
  attribute vec3 base;
  attribute float kind;
  varying vec3 local,world,n,c;
  varying float type;
  void main(){
    local=position; n=mat3(modelMatrix)*normal;
    world=(modelMatrix*vec4(position,1.)).xyz;
    c=base;type=kind;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`;
const frame = `
  varying vec3 local,world,n,c;
  varying float type;
  uniform vec3 warm,zenith,haze,sun;
  uniform float arrival,night,energy;
  uniform vec3 accent;
  uniform vec4 feet;
  void main(){
    vec3 N=normalize(n),V=normalize(cameraPosition-world);
    vec3 R=reflect(-V,N);
    float edge=pow(1.-abs(dot(V,N)),3.);
    vec3 lit=c*(.35+.24*(1.+N.y)+max(0.,dot(N,sun))*.45*warm);
    vec3 col=lit+mix(haze,zenith,.52)*(.115+edge*.24)+.19*pow(max(0.,dot(R,sun)),28.)*warm;
    if(type>.5&&type<1.5){
      vec2 uv=local.xz;
      float ring=length(uv);
      float halo=exp(-abs(ring-.973)*6.);
      float stripe=1.-smoothstep(.007,.019,abs(ring-.973));
      float rib=.5+.5*cos(uv.x*27.);
      float shadow=exp(-dot(uv,uv)*3.2);
      col=lit*(.9+.08*rib)+accent*(.08+halo*.24+stripe*(.6+.23*energy));
      vec2 left=uv-feet.xy,right=uv-feet.zw;
      float shoe=min(dot(left,left),dot(right,right));
      col*=1.-.44*shadow;
      col+=accent*.078*exp(-abs(uv.x+.17)*3.2);
      col*=1.-.67*exp(-shoe*43.)-.27*exp(-shoe*7.2);
      col+=vec3(.11,.12,.16)*pow(1.-abs(dot(N,V)),6.);
      col+=accent*.12*exp(-abs(1.33-abs(uv.y))*8.);
    }
    if(type>1.5&&type<2.5)col=accent*(1.04+.23*energy)+.17*warm;
    if(type>2.5)col=vec3(1.,.86,.64)*(1.+.18*energy);
    col=mix(col,haze,1.-exp(-.0038*max(0.,length(world-cameraPosition)-29.)));
    gl_FragColor=vec4(col,arrival);
  }`;
const glassVertex = `
  varying vec3 world,n;
  varying vec2 coord;
  void main(){
    world=(modelMatrix*vec4(position,1.)).xyz;
    n=mat3(modelMatrix)*normal; coord=uv;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`;
const glass = `
  varying vec3 world,n;
  varying vec2 coord;
  uniform vec3 warm,haze,zenith,sun,accent;
  uniform float night,arrival,time;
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
    gl_FragColor=vec4(col,min(.77,alpha)*arrival);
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
  return b.geometry();
}
const tones = [
  [1, 0.48, 0.19],
  [0.24, 0.79, 0.96],
  [1, 0.65, 0.25],
  [0.92, 0.34, 0.21],
  [1, 0.48, 0.23],
  [0.41, 0.84, 0.83],
  [1, 0.71, 0.37],
];
export function roofStudios(coaches, light, { castAssets, invalidate } = {}) {
  const structure = pavilion(),
    panel = new T.BoxGeometry(deckWidth, clearance, deckDepth);
  const rooms = coaches.map((car, i) => {
    const room = new T.Group();
    room.position.set(-boothX, floorHeight, 0);
    if (car.scale.x < 0) room.scale.x = -1;
    room.name = 'Dance cabin ' + (i + 1);
    const uniforms = {
      ...light,
      feet: { value: new T.Vector4() },
      accent: { value: new T.Vector3(...tones[i]) },
      energy: { value: 0 },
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
    const actor = castAssets ? dancer(i, castAssets, uniforms) : performer(i, uniforms);
    room.add(new T.Mesh(structure, frameMat), actor.mesh, windows);
    car.add(room);
    return { actor, frameMat, glassMat, room, uniforms };
  });
  const shoe = new T.Vector3();
  let cast = -1,
    company = castAssets;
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
      });
  }
  return {
    update(s, beat, r) {
      // Change the pairing only in the seven-second interval between trains.
      if (cast !== s.number) {
        cast = s.number;
        for (let i = 0; i < rooms.length; i++) {
          const guest = rooms[(i + cast) % rooms.length].actor;
          rooms[i].room.add(guest.mesh);
        }
      }
      const energy = Math.min(1, 0.7 * (r.bass || 0) + 0.33 * (r.mid || 0));
      const accent = Math.max(0, Math.cos(beat * Math.PI * 2)) ** 3 * (0.16 + energy * 0.84);
      for (let i = 0; i < rooms.length; i++) {
        const { room, uniforms, frameMat } = rooms[i];
        const id = (i + cast) % rooms.length;
        const actor = rooms[id].actor;
        uniforms.accent.value.fromArray(tones[id]);
        uniforms.energy.value = energy * 0.56 + accent * 0.44;
        frameMat.transparent = actor.mesh.material.transparent = s.arrival < 1;
        room.visible = s.arrival > 0.001;
        if (!room.visible) continue;
        // Performers use opposite sides of the glass as the train passes.
        const look = i < 2 ? -0.31 : Math.PI + 0.54;
        actor.update(beat, energy, accent, look);
        for (const side of [0, 1]) {
          if (actor.feet) shoe.copy(actor.feet[side]);
          else
            shoe
              .set(0, -0.08, 0.04)
              .applyMatrix4(actor.rig[9 + side * 6])
              .applyQuaternion(actor.mesh.quaternion);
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
