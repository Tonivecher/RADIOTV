import * as T from 'three';
import { dressGuest } from './nightCast.js';
import { castData, castFiles, costume, danceTrack } from './company.js';
import { performer } from './performer.js';
import { resident, residentAssets } from './resident.js';
import { crowdResponse, djMark, setTime } from './djSet.js';
import { presenceCrowdWave } from './presence.js';
import { smokingGesture } from './gesture.js';
import { partyMotion } from './partyMotion.js';
import { partyEffects } from './partyEffects.js';
import { flushShadowInstances } from './shadowInstances.js';
import { floor } from './linerModel.js';
import { armVolume } from './costume.js';
import { guestThoughts } from './guestThoughts.js';
import { deckEncounters } from './encounters.js';
import { musicalCue } from './roofDance.js';

function linkArmNeighbours(a, b) {
  if (a.neighbours && !a.neighbours.includes(b)) a.neighbours.push(b);
  if (b.neighbours && !b.neighbours.includes(a)) b.neighbours.push(a);
}

// The source meshes retain the raised lip of their original sleeves. The
// wardrobe can expose that skin, so fair the upper arm in bind space. Weld
// by position for the calculation and keep per-island vertices and UVs.
function refineArms(bytes, coords, triangles, style) {
  const vertices = new Array(bytes.length / 22).fill(null);
  const nodes = new Map();
  const axis = new T.Vector3(0.739, -0.674, -0.009).normalize();
  const trim = style < 4 ? 0.129 : 0.18;
  for (let i = 0, vertex = 0; i < bytes.length; i += 22, vertex++) {
    const p = i / 2;
    const x = coords[p], y = coords[p + 1], z = coords[p + 2];
    const lateral = Math.abs(x);
    if (bytes[i + 9] || lateral < 1340 || y < 8400) continue;
    // Three 16-bit lanes fit exactly in a JS number.
    const key = (x & 65535) * 4294967296 + (y & 65535) * 65536 + (z & 65535);
    let node = nodes.get(key);
    if (node) {
      (node.copies ??= []).push(i);
    } else {
      const t = ((lateral - 1721) * axis.x + (y - 13800) * axis.y + (z + 605) * axis.z) * 0.0001;
      const amount = T.MathUtils.smoothstep(t, 0.013, 0.055) *
        (1 - T.MathUtils.smoothstep(t, trim, trim + 0.064)) *
        T.MathUtils.smoothstep(lateral, 1540, 1890);
      node = {
        x, y, z, amount, first: i, copies: null, neighbours: amount > 0 ? [] : null,
        nx: 0, ny: 0, nz: 0,
      };
      nodes.set(key, node);
    }
    vertices[vertex] = node;
  }
  const faces = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const a = vertices[triangles[i]], b = vertices[triangles[i + 1]], c = vertices[triangles[i + 2]];
    if (a && b) linkArmNeighbours(a, b);
    if (b && c) linkArmNeighbours(b, c);
    if (c && a) linkArmNeighbours(c, a);
    if (a?.neighbours || b?.neighbours || c?.neighbours || a?.copies || b?.copies || c?.copies)
      faces.push(i);
  }
  const moving = [];
  for (const node of nodes.values()) if (node.neighbours?.length > 2) moving.push(node);
  const next = new Float64Array(moving.length * 3);
  // Alternating smoothing and inflation removes the local rim without
  // steadily shrinking the shoulder across the passes.
  for (const step of [0.76, -0.31, 0.76, -0.31, 0.76, -0.31, 0.76, -0.31]) {
    let i = 0;
    for (const node of moving) {
      let x = 0, y = 0, z = 0;
      for (const neighbour of node.neighbours) {
        x += neighbour.x;
        y += neighbour.y;
        z += neighbour.z;
      }
      const inv = 1 / node.neighbours.length, amount = node.amount * step;
      next[i++] = node.x + (x * inv - node.x) * amount;
      next[i++] = node.y + (y * inv - node.y) * amount;
      next[i++] = node.z + (z * inv - node.z) * amount;
    }
    i = 0;
    for (const node of moving) {
      node.x = next[i++];
      node.y = next[i++];
      node.z = next[i++];
    }
  }
  const sample = new T.Vector3(), from = new T.Vector3(), edge = new T.Vector3();
  for (const i of faces) {
    const a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
    const v = vertices[a], w = vertices[b], x = vertices[c];
    if (v) sample.set(v.x, v.y, v.z);
    else sample.fromArray(coords, a * 11);
    if (w) from.set(w.x, w.y, w.z);
    else from.fromArray(coords, b * 11);
    if (x) edge.set(x.x, x.y, x.z);
    else edge.fromArray(coords, c * 11);
    from.sub(sample);
    edge.sub(sample).cross(from);
    if (v) { v.nx += edge.x; v.ny += edge.y; v.nz += edge.z; }
    if (w) { w.nx += edge.x; w.ny += edge.y; w.nz += edge.z; }
    if (x) { x.nx += edge.x; x.ny += edge.y; x.nz += edge.z; }
  }
  const normal = new T.Vector3(), surface = new T.Vector3();
  const directions = [], joints = [];
  const influences = new Uint32Array(256);
  const byWeight = (a, b) => influences[b] - influences[a];
  for (const { first, copies, amount, x, y, z, nx, ny, nz } of nodes.values()) {
    if (!copies && amount === 0) continue;
    normal.set(0, 0, 0);
    directions.length = 0;
    joints.length = 0;
    const count = 1 + (copies?.length ?? 0);
    for (let k = 0; k < count; k++) {
      const i = k === 0 ? first : copies[k - 1];
      const r = bytes[i + 6], g = bytes[i + 7], b = bytes[i + 8];
      const direction = (r << 16) | (g << 8) | b;
      if (!directions.includes(direction)) {
        directions.push(direction);
        normal.x += r - 128;
        normal.y += g - 128;
        normal.z += b - 128;
      }
      for (let j = 0; j < 4; j++) {
        const weight = bytes[i + 18 + j];
        if (!weight) continue;
        const joint = bytes[i + 14 + j];
        if (!influences[joint]) joints.push(joint);
        influences[joint] += weight;
      }
    }
    normal.normalize();
    surface.set(nx, ny, nz).normalize();
    if (surface.dot(normal) < 0) surface.negate();
    if (surface.lengthSq()) normal.lerp(surface, amount * 0.88).normalize();
    normal.multiplyScalar(127);
    // Keep first-seen joint order for equal weights, as before welding.
    joints.sort(byWeight);
    const ranked = Math.min(joints.length, 4);
    let sum = 0;
    for (let j = 0; j < ranked; j++) sum += influences[joints[j]];
    let remaining = 255;
    for (let j = 0; j < ranked; j++) {
      const joint = joints[j];
      const quantized = j === ranked - 1 ? remaining : Math.round((255 * influences[joint]) / sum);
      bytes[first + 14 + j] = joint;
      bytes[first + 18 + j] = quantized;
      remaining -= quantized;
    }
    for (const joint of joints) influences[joint] = 0;
    bytes.fill(0, first + 18 + ranked, first + 22);
    bytes[first + 6] = Math.round(normal.x + 128);
    bytes[first + 7] = Math.round(normal.y + 128);
    bytes[first + 8] = Math.round(normal.z + 128);
    const p = first / 2;
    coords[p] = Math.round(x);
    coords[p + 1] = Math.round(y);
    coords[p + 2] = Math.round(z);
    if (copies) for (const i of copies) {
      bytes.copyWithin(i, first, first + 9);
      bytes.copyWithin(i + 14, first + 14, first + 22);
    }
  }
}

// Seven adult Microsoft Rocketbox meshes (cast/LICENSE.txt). Skin weights
// and bind space match the 42-joint train palette. All costumes share one UV atlas.
export function readDeck(data) {
  const view = new DataView(data);
  if (view.getUint32(0, true) !== 0x314b4344) throw Error('Bad deck header');
  let cursor = 4;
  const shapes = [];
  for (let i = 0; i < 7; i++) {
    const size = view.getUint32(cursor, true),
      indices = view.getUint32(cursor + 4, true);
    cursor += 8;
    if (
      !size ||
      size > 65535 ||
      !indices ||
      indices % 3 ||
      cursor + size * 22 + indices * 2 > data.byteLength
    )
      throw Error('Bad guest mesh');
    const g = new T.BufferGeometry();
    const vertices = new Uint8Array(data, cursor, size * 22).slice();
    const positions = new Int16Array(vertices.buffer);
    const triangles = new Uint16Array(data, cursor + size * 22, indices);
    refineArms(vertices, positions, triangles, i);
    const bytes = new T.InterleavedBuffer(vertices, 22);
    const coords = new T.InterleavedBuffer(positions, 11);
    const tex = new T.InterleavedBuffer(new Uint16Array(vertices.buffer), 11);
    for (const [name, source, n, offset, unit] of [
      ['position', coords, 3, 0, false],
      ['normal', bytes, 3, 6, false],
      ['cloth', bytes, 1, 9, false],
      ['uv', tex, 2, 5, true],
      ['joints', bytes, 4, 14, false],
      ['weights', bytes, 4, 18, true],
    ])
      g.setAttribute(name, new T.InterleavedBufferAttribute(source, n, offset, unit));
    cursor += size * 22;
    g.setIndex(new T.BufferAttribute(triangles, 1));
    cursor += indices * 2;
    g.boundingSphere = new T.Sphere(new T.Vector3(0, 1.02, 0), 1.46);
    shapes.push(g);
  }
  return shapes;
}

const vertex = `
  attribute vec4 weights,joints;
  attribute float cloth;
  uniform mat4 rig[42];
  uniform float time,style,variant,energy;
  varying vec2 tex;
  varying float part;
  varying vec3 normalW,world,rest;
  ${armVolume}
  void main(){
    mat4 skin=rig[int(joints.x)]*weights.x+rig[int(joints.y)]*weights.y+
              rig[int(joints.z)]*weights.z+rig[int(joints.w)]*weights.w;
    rest=position*.0001;
    vec3 cut=rest;
    vec3 n=normal-128.;
    if(style<4. && cloth>.5 && cloth<2.5){
      float ends=(1.-smoothstep(1.34,1.64,rest.y))*(1.-smoothstep(-.156,-.091,rest.z));
      float gust=time*(3.52+.37*style)+variant*1.73+rest.y*8.6;
      cut.x+=ends*(.018+.016*energy)*sin(gust);
      cut.z-=ends*.014*(.72+sin(gust*.84));
    }
    vec3 deformed=(skin*vec4(cut,1.)).xyz;
    if(cloth<.5 || cloth>4.5 && cloth<5.5) deformed+=roundArm(mat3(skin),cut);
    vec4 p=modelMatrix*vec4(deformed,1.);
    world=p.xyz;
    normalW=mat3(modelMatrix)*mat3(skin)*n;
    tex=uv; part=cloth;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`;
const fragment = `
  varying vec2 tex;
  varying float part;
  varying vec3 normalW,world,rest;
  uniform sampler2D wardrobe;
  uniform float night,lamps,time,energy,variant,style;
  uniform vec3 tint,sun,warm,disc,stageKey;
  void main(){
    vec4 diffuse=texture2D(wardrobe,tex);
    if(part>1.5 && part<2.5 && diffuse.a<.45)discard;
    vec3 n=normalize(normalW),v=normalize(cameraPosition-world);
    vec3 c=diffuse.rgb;
    // Tailor the clothes in bind space. Hems and piping follow the skin
    // through every captured pose, independent of the viewing angle.
    float x=abs(rest.x),y=rest.y;
    float skin=0.,shine=.06,glow=0.;
    vec3 coal=vec3(.048,.046,.078);
    vec3 metal=vec3(.98,.84,.59);
    float value=dot(c,vec3(.29,.57,.14));
    vec3 tone=vec3(.78,.515,.363);
    if(style==0.||style==2.||style==4.)tone=vec3(.834,.576,.445);
    if(style==5.)tone=vec3(.537,.296,.183);
    if(style==6.)tone=vec3(.393,.205,.135);
    float front=smoothstep(-.006,.052,rest.z);
    if(part<.5){
      float seams=0.;
      float shade=.875+.23*value;
      float waist=1.008+.015*cos(19.*rest.x);
      float shoulder=1.-smoothstep(.145,.173,x);
      float torso=1.-smoothstep(.193,.24,x);
      float inside=smoothstep(.096,.153,x);
      float leg=(1.-step(waist,y))*torso;
      if(style<3.5){
        float crop=1.157+.014*sin(22.*rest.x+variant);
        float neck=1.328+.022*cos(29.*x);
        float strap=1.-smoothstep(.007,.012,abs(x-.101));
        if(style==1.){neck=1.352-.047*front;strap=0.;}
        if(style==2.){neck=1.342+rest.x*.58;strap=0.;crop+=.042*rest.x;}
        if(style==3.){neck=1.325+.06*x;strap=1.-smoothstep(.014,.019,abs(x-.125+.32*(y-1.304)));}
        float top=step(crop,y)*max(1.-step(neck,y),strap)*shoulder;
        float piping=1.-smoothstep(.004,.012,abs(y-crop-.012));
        float bottom=leg;
        if(style!=2.)bottom*=step(style==1.?.691:.762,y);
        float boot=1.-step(style==1.?.125:style==2.?.144:.429,y);
        skin=(1.-max(bottom,boot))*(1.-top);
        vec3 shorts=mix(coal,tint,.085);
        if(style==2.)shorts=mix(coal,tint,.32);
        if(style==0.&&variant>1.5)shorts=vec3(.74,.795,.87);
        float trim=step(waist-.041,y)*bottom;
        float band=smoothstep(.755,.77,y)*(1.-smoothstep(.788,.796,y))*bottom;
        if(style==1.)band=step(.69,y)*(1.-step(.726,y))*bottom;
        if(style==2.){
          float line=1.-smoothstep(.006,.01,abs(rest.z+.03));
          band=line*smoothstep(.132,.169,x)*smoothstep(.153,.21,y)*bottom;
        }
        vec3 suit=tint;
        if(style==3.)suit=mix(coal,tint,.16);
        if(variant==3.&&style!=3.)suit=mix(suit,metal,.29);
        if(variant==1.||variant==4.){
          float slash=1.-smoothstep(.006,.011,abs(y-1.246-.59*rest.x));
          suit=mix(suit,coal,.84*slash);
        }
        if(style==1.)suit*=.86+.14*cos((x+.113*y)*219.);
        c=mix(shorts,suit,top);
        c=mix(c,mix(coal,tint,.23),trim);
        seams=max(piping*top,band);
        if(style==3.)seams=max(seams,strap*top);
        c=mix(c,style==3.?tint:metal,.9*seams);
        vec3 leather=variant>2.?vec3(.77,.78,.86):coal;
        c=mix(c,leather,boot);
        c*=shade;
        float navel=exp(-10600.*dot(vec2(x,y-1.082),vec2(x,y-1.082)))*front;
        tone*=1.-.153*exp(-780.*pow(abs(y-1.16),2.))*torso-.42*navel;
        tone*=1.-.16*exp(-900.*pow(abs(y-1.38),2.))*inside*front;
        c=mix(c,tone*(.927+.073*shade),skin);
        shine=.034*skin+top*.34+.21*seams+.24*boot+.16*bottom;
      }else{
        float jersey=step(waist,y);
        float tank=step(x,.118+.051*(1.-smoothstep(1.15,1.34,y)));
        float neck=1.314+.14*smoothstep(.014,.107,x);
        float top=tank*step(y,neck);
        if(style==4.&&variant>1.)top=1.-smoothstep(.249,.266,x);
        if(style==5.)top=0.;
        if(style==6.&&variant>1.)top=1.-smoothstep(.19,.213,x);
        float hem=style==5.?.624:0.;
        float sock=step(y,style==5.?.254:.083);
        float cuff=1.-smoothstep(.009,.021,abs(y-.244));
        float pants=(1.-jersey)*step(hem,y)*torso;
        skin=(1.-pants)*(1.-sock)*(1.-top*jersey);
        vec3 cargo=mix(coal,tint,style==5.?.66:.125);
        float tape=smoothstep(.135,.172,x)*step(.15,y)*pants*(1.-smoothstep(.017,.027,abs(rest.z+.027)));
        cargo=mix(cargo,tint,.64*tape);
        cargo*=.62+.58*value;
        float belt=step(waist-.035,y)*pants;
        cargo=mix(cargo,coal,belt);
        float straps=step(.087,x)*step(1.38,y);
        vec3 vest=mix(tint,coal,style==6.?.84:.19);
        vest=mix(vest,tint,step(1.234,y)*step(y,1.281)*front+straps);
        float rib=exp(-2300.*pow(abs(y-neck),2.))*top;
        c=mix(cargo,vest*shade+rib*.23,jersey);
        c=mix(c,vec3(.785,.799,.838)-.64*cuff,sock);
        c=mix(c,mix(tint,coal,.33+.5*step(.044,y)),step(y,.112));
        float muscle=front*torso*(.142*exp(-1450.*pow(abs(y-1.245),2.))+.161*exp(-900.*x*x));
        tone*=1.-muscle-.093*front*exp(-2860.*pow(abs(y-1.094),2.));
        c=mix(c,tone*(.965+.035*shade),skin);
        shine=.048+.12*(1.-skin);
      }
    }else if(part<2.5){
      float hair=step(1.5,part);
      if(style==5.)c*=vec3(.658,.544,.476);
      if(style==6.)c*=vec3(.88,.81,.76);
      if(style==3.)c*=vec3(1.,.945,.873);
      skin=1.-hair;
      vec3 dye=mix(vec3(.091,.046,.037),vec3(.91,.67,.413),step(2.5,variant));
      if(style==0.)dye=mix(vec3(.855,.663,.432),tint,variant==1.?.55:0.);
      if(style==6.)dye=coal;
      c=mix(c,dye*(.58+.6*value),hair*.68);
      shine=.061;
    }else{
      c=coal;
      if(part>3.5&&part<4.5){c=metal;shine=.89;}
      if(part>4.5&&part<5.5){c=mix(tint,coal,.14);glow=.26+.12*energy;}
      if(part>5.5&&part<6.5){c=mix(coal,tint,.27+.115*n.y);shine=1.04;}
      if(part>6.5)c=tone;
    }
    vec3 fill=normalize(vec3(.48,.79,-.56)),rim=normalize(vec3(-.69,.55,.42));
    float spec=pow(max(0.,dot(n,normalize(sun+v))),27.)*smoothstep(-.032,.04,sun.y);
    float stageSpec=pow(max(0.,dot(n,normalize(stageKey+v))),27.);
    float edge=pow(1.-clamp(abs(dot(n,v)),0.,1.),3.);
    vec3 gold=vec3(1.,.69,.41),teal=vec3(.22,.74,.92);
    float spill=.55+.34*sin(world.z*.83+time*1.14)+energy*.31;
    vec3 lit=vec3(.42,.43,.48)+warm*max(0.,dot(n,sun))*(.63-.37*night)
      +gold*(max(0.,dot(fill,n))*(.48-.12*lamps)+max(0.,dot(stageKey,n))*(.15+.18*lamps))
      +teal*max(0.,dot(rim,n))*spill;
    vec3 uv=mix(vec3(1.,.135,.36),vec3(.24,.313,1.),.5+.5*sin(.7*time+world.x*.722));
    lit+=uv*max(0.,dot(n,rim))*(.36+.5*energy);
    vec3 highlight=warm*spec*(.78-.66*night)+gold*stageSpec*(.32+.51*lamps);
    c=c*(lit+glow)+highlight*shine+edge*(teal*spill+uv*.415+gold*.24)*(.38+.45*shine);
    c+=disc*(.11+.18*night)*max(0.,-n.x)*spill;
    float wash=.5+.5*sin(time*.78+world.z*.97);
    c+=mix(teal,gold,wash)*(.07+.17*energy)*max(0.,n.y)*(.31+night);
    c*=.69+.31*smoothstep(.01,.21,rest.y);
    gl_FragColor=vec4(c,1.);
  }`;

// Small groups leave a corridor along each bar. Neighbours turn toward
// one another, or look upstage. Headings are independent of the camera.
export function guestList() {
  const list = [];
  const add = (x, z, heading, level = floor) => {
    const i = list.length;
    list.push({
      index: i,
      role: level === floor ? 'dance' : 'balcony',
      x,
      y: level,
      z,
      heading,
      style: (i * 3 + Math.floor(i / 7) * 2) % 7,
      take: (i * 5 + Math.floor(i / 7) * 3) % 7,
      phase: 1 + ((i * 11) % 23) + 0.09 * Math.sin(i * 1.7),
      scale: 0.952 + 0.097 * (0.5 + 0.5 * Math.sin(i * 2.35)),
    });
  };
  // Leave a winding path between the pairs, from the stern past the
  // bar to the front of the booth. Guests return to these marks after a duet.
  // Stagger the rows so a wide sweep clears the next dancer's torso.
  const floorMarks = [
    [-18.89, -4.89],
    [-18.62, -3.43],
    [-19.47, -2.11],
    [-19.14, -0.5],
    [-19.28, 0.97],
    [-19.31, 2.36],
    [-19.5, 5.69],
    [-20.43, -4.74],
    [-20.14, -3.31],
    [-21.2, -2.33],
    [-20.45, -0.92],
    [-20.67, 0.42],
    [-21.3, 3.62],
    [-20.74, 4.95],
    [-21.98, -4.82],
    [-22.57, -3.1],
    [-22.49, -1.65],
    [-21.85, -0.45],
    [-22.5, 1.83],
    [-22.62, 3.27],
    [-22.19, 5.12],
    [-23.85, -5.1],
    [-24.17, -3.56],
    [-24.03, -2.14],
    [-24.14, -0.54],
    [-24.07, 1.79],
    [-24.03, 3.39],
    [-23.64, 4.76],
    [-25.77, -4.83],
    [-25.67, -3.38],
    [-25.34, -1.81],
    [-25.66, -0.38],
    [-25.54, 2.03],
    [-25.6, 3.43],
    [-25.27, 5.07],
  ];
  floorMarks.forEach(([x, z], i) => {
    const row = Math.floor(i / 7),
      j = i % 7;
    const toward = Math.atan2(-16.57 - x, -z);
    const partner = (row + 2 * j) % 5 === 0 ? 2.54 : 0;
    add(x, z, toward + 0.92 * Math.cos(row * 4.6 + j * 2.33) + partner);
  });
  // The outer wings are clear of the video wall on the upper promenade.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++)
      add(-12.22 + 0.46 * Math.cos(i), side * (4.02 + 1.65 * i), -1.6 - 0.61 * side, 8.79);
  }
  // Small groups by the bars and sofas. Toe out instead of facing dead-on so that
  // guests can look from their partner to the dance floor mid-conversation.
  let drink = 0;
  function couple(x, z, dx, dz, side, offset, styles, seat = false) {
    const length = Math.hypot(dx, dz);
    for (const dir of [1, -1]) {
      const second = dir === -1;
      const hand = (seat ? 1 : -1) * side * dir;
      const yaw = seat
        ? (side === 1 ? Math.PI : 0) - 0.46 * hand
        : Math.atan2(dx * dir, dz * dir) + 0.14 * hand;
      add(x - dir * dx * 0.5, z - dir * dz * 0.5, yaw);
      Object.assign(list.at(-1), {
        role: 'lounge',
        drink,
        seat,
        style: styles[+second],
        hand,
        offset,
        second,
        smoking: drink === 1,
        toast: new T.Vector3(
          x - (dir * 0.052 * dx) / length,
          floor + 1.346,
          z - (dir * 0.052 * dz) / length
        ),
      });
      drink++;
    }
  }
  for (const s of [1, -1]) {
    couple(-27.06, s * 5.53, 0.28, s * 1.072, s, s === 1 ? -1.99 : 5.11, s === 1 ? [2, 3] : [0, 6]);
    couple(
      -17.72,
      s === 1 ? 6.61 : -5.91,
      -0.165,
      s * 1.13,
      s,
      s === 1 ? 8.23 : 2.86,
      s === 1 ? [6, 1] : [2, 4]
    );
    // Let both knees clear the front of the cushion in the fitted skirts.
    couple(-25.15, s * 7.805, 1.32, 0, s, 8 + 4.25 * s, s === 1 ? [4, 1] : [5, 3], true);
    couple(-20.3, s * 7.805, 1.32, 0, s, 6 + 3.46 * s, s === 1 ? [0, 5] : [1, 2], true);
  }
  add(djMark.x, djMark.z, djMark.heading, djMark.y);
  Object.assign(list.at(-1), { role: 'dj', style: 6, take: 6, scale: 1.04 });
  // Vary the grouping nearest the lens so that identical outfits do not
  // stand side by side or obscure the sightline to the mixing desk.
  [2, 4, 1, 5, 2, 0, 3].forEach((style, i) => {
    list[28 + i].style = style;
  });
  list[27].style = 4;
  list[17].style = 6;
  for (const [a, b] of [
    [1, 8],
    [4, 5],
    [11, 18],
    [15, 16],
    [22, 29],
    [23, 24],
    [26, 33],
    [31, 32],
  ]) {
    const u = list[a],
      v = list[b];
    u.heading = Math.atan2(v.x - u.x, v.z - u.z);
    v.heading = u.heading + Math.PI;
    u.partner = b;
    v.partner = a;
    v.phase = u.phase + 0.235;
  }
  list[30].heading = -0.52;
  list[28].heading = 2.28;
  list[34].heading = -1.87;
  // Keep the channel between the pool, the bar and the booth clear. Spread
  // the new guests across the crowd, including the two middle rows.
  for (const [x, z, style, swap] of [
    [-25.43, -6.13, 6], [-22.89, -6.17, 5, 9], [-20.56, -6.13, 4],
    [-18.94, -6.22, 6, 18], [-26.98, -2.31, 5], [-27.04, 3.53, 6],
    [-24.77, 6.14, 4, 32], [-21.96, 6.32, 5],
  ]) {
    add(x, z, Math.atan2(-16.57 - x, -z) + 0.41 * Math.sin(list.length * 2.36));
    list.at(-1).style = swap === undefined ? style : list[swap].style;
    if (swap !== undefined) list[swap].style = style;
  }
  // Neighbours share a cue, but alternate who initiates each exchange.
  for (const [a, b] of [[0, 7], [9, 10], [12, 19], [14, 59], [20, 65], [28, 58],
    [6, 13], [27, 34], [60, 61], [30, 62], [2, 3]]) {
    const first = list[a], second = list[b];
    const axis = Math.atan2(second.x - first.x, second.z - first.z);
    first.friend = b;
    second.friend = a;
    const side = Math.sin(axis - first.heading) < 0 ? -1 : 1;
    first.heading = axis - side * 0.93;
    second.heading = axis + Math.PI + side * 0.86;
    first.glance = side;
    second.glance = -side;
  }
  return list;
}

const shirts = [0x41ebd2, 0xe9f395, 0xff3d62, 0xa284ff, 0xff7435, 0xecf3ff, 0x37a6ff, 0xf24dba];
// Project the main joints onto the deck. A single instanced pass paints
// soft shadows for the whole party, including the feet and moving forearms.
const limbs = [
  [0, 3, 0.214],
  [3, 5, 0.14],
  [5, 5, 0.137],
  [6, 7, 0.099],
  [19, 20, 0.099],
  [7, 8, 0.071],
  [20, 21, 0.071],
  [8, 9, 0.087],
  [21, 22, 0.087],
  [11, 12, 0.061],
  [12, 13, 0.05],
  [24, 25, 0.061],
  [25, 26, 0.05],
];
const contactJoints = [0, 9, 22];
const projectedJoints = [...new Set([...contactJoints, ...limbs.flatMap(([a, b]) => [a, b])])];

export function deckShadows(count) {
  const geometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  // Two light sources overlap at twilight. Hip occlusion and both soles
  // stay under each guest independently of the direction of either light.
  const capacity = count * (2 * limbs.length + 3);
  const profile = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  geometry.setAttribute('profile', profile.setUsage(T.DynamicDrawUsage));
  const shadow = new T.InstancedMesh(
    geometry,
    new T.ShaderMaterial({
      vertexShader: `
    attribute vec3 profile;
    varying vec3 shape,deck;
    varying vec2 coord;
    void main(){
      coord=uv*2.-1.;
      shape=profile;
      vec4 p=instanceMatrix*vec4(position,1.);
      deck=p.xyz;
      gl_Position=projectionMatrix*modelViewMatrix*p;
    }`,
      fragmentShader: `
    varying vec3 shape,deck;
    varying vec2 coord;
    void main(){
      // Round the ends of projected limbs without pinching at the joints.
      float along=coord.x*(1.+shape.x);
      float r=length(vec2(max(0.,abs(along)-shape.x),coord.y));
      float f=clamp(.5+.5*along/max(.001,shape.x),0.,1.);
      float opacity=mix(shape.y,shape.z,f)*(1.-smoothstep(.06,1.,r));
      // Clip to the timber, including the rounded balcony and raised DJ booth.
      float edge=9.62-abs(deck.z);
      if(deck.y>8.)edge=2.62-length(max(vec2(-deck.x-12.96,abs(deck.z)-6.85),vec2(0.)));
      else if(deck.y>5.2)edge=min(1.53-abs(deck.x+15.64),3.54-abs(deck.z));
      gl_FragColor=vec4(.025,.025,.047,opacity*smoothstep(0.,.11,edge));
    }`,
      transparent: true,
      depthWrite: false,
    }),
    capacity
  );
  shadow.frustumCulled = false;
  shadow.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const rotation = new T.Quaternion(),
    inverse = new T.Quaternion(),
    sun = new T.Vector3(),
    stage = new T.Vector3(),
    heel = new T.Vector3(),
    up = new T.Vector3(0, 1, 0),
    m = new T.Matrix4(),
    ax = new T.Vector3(),
    az = new T.Vector3();
  const points = [];
  for (const j of projectedJoints) points[j] = new T.Vector3();
  let cursor = 0,
    sunlight = 0,
    lamps = 0;
  function begin(group, light) {
    // The parent has already pitched, rolled and turned through pi this frame.
    group.getWorldQuaternion(rotation);
    sun.copy(light.sun.value).applyQuaternion(inverse.copy(rotation).invert());
    lamps = light.lamps.value;
    // The shared sky key also tracks the rising moon. It must not bring
    // back a solar projection after the sun has gone below the horizon.
    const elevation = Math.min(sun.y, light.solar.value.y);
    sunlight = 0.3 * T.MathUtils.smoothstep(elevation, 0, 0.15) * (1 - 0.56 * lamps);
  }
  function stamp(span, start, end = start) {
    profile.setXYZ(cursor, span, start, end);
    shadow.setMatrixAt(cursor++, m);
  }
  function segment(x, z, endX, endZ, y, width, start, end) {
    const dx = endX - x,
      dz = endZ - z;
    const length = Math.hypot(dx, dz);
    if (length < 0.0001) ax.set(1, 0, 0);
    else ax.set(dx / length, 0, dz / length);
    az.set(-ax.z, 0, ax.x).multiplyScalar(width);
    ax.multiplyScalar(length + width);
    m.makeBasis(ax, up, az).setPosition((x + endX) * 0.5, y + 0.009, (z + endZ) * 0.5);
    stamp(length / width, start, end);
  }
  function project(key, strength, y) {
    if (strength <= 0) return;
    // Limit the run at grazing incidence. Keep both sources independent so
    // the cast fades in place as the sun sets instead of swinging across feet.
    const slope = -1 / Math.max(0.39, key.y);
    const dx = key.x * slope,
      dz = key.z * slope;
    for (const [a, b, r] of limbs) {
      const u = points[a],
        v = points[b];
      const h = Math.max(0, u.y - y),
        k = Math.max(0, v.y - y);
      const height = (h + k) * 0.5;
      const width = 2.85 * r + 0.115 * height;
      segment(
        u.x + h * dx,
        u.z + h * dz,
        v.x + k * dx,
        v.z + k * dz,
        y,
        width,
        strength / (1 + 0.43 * height)
      );
    }
  }
  function contact(height) {
    return 0.57 / (1 + 29 * Math.max(0, height - 0.01));
  }
  function cast(actor, bind, y) {
    const { mesh } = actor;
    if (!bind) {
      m.makeScale(1.63, 1, 0.97).setPosition(mesh.position.x, y + 0.01, mesh.position.z);
      stamp(0, 0.24);
      return;
    }
    const { rig, stageKey } = mesh.material.uniforms;
    // Blend the nearest lamps with the centre of the overhead bar in liner space.
    const { x, z } = mesh.position;
    stage.set(-16.08 - x, 8.886 - y, T.MathUtils.clamp(0.62 * z, -3.6, 3.6) - z).normalize();
    stageKey.value.copy(stage).applyQuaternion(rotation);
    // The shaders still need stageKey when neither light projects a body.
    // Hip occlusion and heel/toe contacts are independent of both lights.
    const stageStrength = y < 8 ? 0.19 * lamps : 0;
    const joints = sunlight > 0 || stageStrength > 0 ? projectedJoints : contactJoints;
    mesh.updateMatrix();
    for (const j of joints) {
      points[j]
        .fromArray(bind, j * 3)
        .multiplyScalar(0.0001)
        .applyMatrix4(rig.value[j])
        .applyMatrix4(mesh.matrix);
    }
    m.makeScale(1.54, 1, 1.02).setPosition(points[0].x, y + 0.009, points[0].z);
    stamp(0, 0.16);
    for (let ankle = 8; ankle <= 21; ankle += 13) {
      // The ankle joint is 10 cm above the sole. Follow the rotated heel
      // and the independent toe bone, even when only one end has landed.
      heel.fromArray(bind, ankle * 3).multiplyScalar(0.0001);
      heel.y = 0;
      heel.z -= 0.023;
      heel.applyMatrix4(rig.value[ankle]).applyMatrix4(mesh.matrix);
      const toe = points[ankle + 1];
      const width = 0.2 * mesh.scale.x + Math.max(0, heel.y + toe.y - 2 * y) * 0.47;
      segment(heel.x, heel.z, toe.x, toe.z, y, width, contact(heel.y - y), contact(toe.y - y));
    }
    project(sun, sunlight, y);
    project(stage, stageStrength, y);
  }
  return {
    mesh: shadow,
    begin,
    cast,
    flush() {
      flushShadowInstances(shadow, profile, cursor);
      cursor = 0;
    },
    dispose() {
      shadow.dispose();
      geometry.dispose();
      shadow.material.dispose();
    },
  };
}

// Only triangle indices differ. There is one shared set of vertex buffers
// and one face atlas across the train and every viewing distance on deck.
export function deckCostumes(source, data) {
  if (!data) return [source, source];
  const [signature, count, medium, far] = new Uint32Array(data, 0, 4);
  if (signature !== 0x31444c46 || count !== source.attributes.position.count ||
      !far || far >= medium || medium % 3 || far % 3 || 16 + (medium + far) * 2 !== data.byteLength)
    throw Error('Invalid deck costume indices');
  const indices = new Uint16Array(data, 16);
  if (indices.some(i => i >= count)) throw Error('Invalid deck costume vertex');
  return [indices.subarray(0, medium), indices.subarray(medium)].map(index => {
    const shape = new T.BufferGeometry();
    for (const [key, attribute] of Object.entries(source.attributes))
      shape.setAttribute(key, attribute);
    shape.setIndex(new T.BufferAttribute(index, 1));
    shape.boundingSphere = source.boundingSphere;
    return shape;
  });
}

export function deckParty(parent, light, invalidate) {
  const group = new T.Group();
  group.name = 'Stern dance floor';
  group.userData.skipReflection = true;
  parent.add(group);
  const spots = guestList();
  const arrange = deckEncounters(spots);
  const thoughts = typeof document === 'undefined' ? null : guestThoughts(group);
  const shadows = deckShadows(spots.length);
  const effects = partyEffects(group, spots.filter((s) => s.role === 'lounge').length);
  group.add(shadows.mesh);
  const controller = new AbortController();
  const artistFiles = residentAssets(controller.signal);
  let artist;
  let atlas,
    shapes,
    indices,
    levels,
    wardrobe,
    actors = [],
    fallback = false;
  const energy = { value: 0 };
  const deckMood = {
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
  let lastMoodTime = null;
  let dialogueContext;
  if (typeof window !== 'undefined') {
    Promise.all([
      castFiles(new URL('./cast/deck.bin', import.meta.url),
        new URL('./cast/deck.webp', import.meta.url), controller.signal),
      castData(new URL('./cast/floor.bin', import.meta.url), controller.signal).catch(() => null),
    ])
      .then(([files, floorIndices]) => {
        if (!files) return;
        if (controller.signal.aborted) {
          files.atlas.dispose();
          return;
        }
        try {
          shapes = readDeck(files.data);
          atlas = files.atlas;
          indices = floorIndices;
        } catch (error) {
          files.atlas.dispose();
          throw error;
        }
        invalidate?.();
      })
      .catch(() => {
        /* The procedural cast keeps dancing without the extra download. */
        if (!controller.signal.aborted) invalidate?.(false);
      });
  }
  function clear() {
    for (const actor of actors) {
      if (!actor) continue;
      actor.mesh.removeFromParent();
      if (actor !== artist) actor.dispose();
    }
    actors = [];
  }
  function populate(company) {
    clear();
    fallback = !(company && shapes);
    // During download, build the procedural wardrobe only once per style.
    const shared = [];
    const motion = fallback ? null : partyMotion(company.bind);
    if (!fallback && indices) {
      try {
        levels = deckCostumes(company.mesh, indices);
      } catch (error) {
        console.warn('Using full-resolution costumes on deck', error);
      }
    }
    if (!fallback) {
      wardrobe = {
        company,
        geometry(distance) {
          return !levels || distance < 3.2 ? company.mesh : levels[distance < 15 ? 0 : 1];
        },
      };
    }
    actors = spots.map(({ x, y, z, style, take, scale }, i) => {
      let actor;
      const spot = spots[i];
      if (spot.role === 'dj') {
        artist ??= resident(light, null, controller.signal, invalidate, artistFiles);
        artist.mesh.position.set(x, y + djMark.lift, z);
        artist.mesh.rotation.y = spot.heading;
        group.add(artist.mesh);
        return artist;
      }
      if (fallback) {
        const { role, seat } = spot;
        const cut = [1, 3, 4, 6, 0, 2, 5][style];
        actor = performer(cut, { ...light, energy, arrival: { value: 1 } }, {
          sharedGeometry: shared[style], role, seat, spot,
        });
        shared[style] = actor.mesh.geometry;
      } else {
        const { rig, sample } = danceTrack(company, take);
        const row = Math.floor(i / 7);
        const portrait = (i + 2 * row + 6) % 7;
        const dress = style < 4 ? costume(portrait, company, light, rig, (3 * i + row) % 5) : null;
        const color = shirts[(i * 3 + row * 2) % shirts.length];
        const tint = new T.Vector3(
          (color >> 16) / 255,
          ((color >> 8) & 255) / 255,
          (color & 255) / 255
        );
        const material = dress?.material ?? new T.ShaderMaterial({
          vertexShader: vertex,
          fragmentShader: fragment,
          side: T.DoubleSide,
          uniforms: {
            ...light,
            stageKey: { value: new T.Vector3() },
            rig: { value: rig },
            tint: { value: tint },
            variant: { value: Math.floor(i / 7) % 5 },
            style: { value: style },
            wardrobe: { value: atlas },
            energy,
          },
        });
        const mesh = new T.Mesh(dress ? company.mesh : shapes[style], material);
        if (dress) mesh.scale.set(dress.width, dress.height, 1);
        else dressGuest(mesh, rig, 3 + i % 2, spot.role, company.bind, (i * 3 + row) % 4);
        const smoke = spot.smoking ? smokingGesture(mesh, company.bind, rig, 16, 5.25) : null;
        actor = {
          mesh,
          rig,
          update(groove, level, accent, heading, beat, distance, hz, mood) {
            if (spot.role === 'lounge') {
              const centre = motion.lounge(rig, mesh, spot, light.time.value, beat);
              effects.place(spot.drink, mesh, centre);
              smoke?.update(light.time.value, distance, 0, 0);
            } else {
              sample(groove);
              mesh.rotation.y = heading;
              const pose = motion.step(rig, spot, beat, level, accent, hz, mood);
              motion.dance(rig, mesh, spot, beat, level, accent, pose);
            }
            if (dress) {
              const time = light.time.value;
              const phase = time + spot.phase;
              dress.uniforms.motion.value.set(groove * 2 * Math.PI, level,
                spot.role === 'lounge' ? 0 : accent, Math.sin(phase * 1.52));
              const meeting = spot.meeting;
              const attention = meeting?.amount || 0;
              dress.face.update(phase, level, attention, attention ? -meeting.toward : 0, 0);
              if (attention) {
                dress.face.mouth.x += 0.27 * (meeting.hear + meeting.duet);
                dress.face.mouth.z += meeting.say * (0.62 + 0.48 * Math.sin(26 * time));
              }
              dress.hair.update(time, mesh.quaternion, rig, distance);
              mesh.geometry = wardrobe.geometry(distance);
            }
          },
          dispose() {
            smoke?.dispose();
            material.dispose();
          },
        };
      }
      actor.mesh.position.set(x, y + 0.008, z);
      actor.mesh.scale.multiplyScalar(scale * (style >= 4 ? 1.054 : 1));
      if (style >= 4) actor.mesh.scale.x *= 1.023;
      if (spot.meeting) {
        spot.meeting.scaleX = actor.mesh.scale.x;
        spot.meeting.scaleZ = actor.mesh.scale.z;
      }
      actor.mesh.name = 'Deck guest ' + (i + 1);
      group.add(actor.mesh);
      return actor;
    });
  }
  return {
    get wardrobe() { return wardrobe; },
    thought(t, lap, camera, form) {
      if (group.visible) thoughts?.update(actors, t, lap, light.time.value, camera, form, dialogueContext);
    },
    update(company, distance, radio, eyeX = -22, eyeZ = distance, voyageTime = light.time.value,
      eyeY = 7, boothTime = voyageTime) {
      group.visible = distance < 155;
      if (!group.visible) return;
      if (!actors.length || (fallback && shapes && company)) populate(company);
      const target = musicalCue(radio?.music);
      const now = light.time?.value ?? 0;
      const dt = lastMoodTime === null ? null : now - lastMoodTime;
      lastMoodTime = now;
      if (dt === null || Math.abs(dt) > 1.2 || dt < 0) {
        deckMood.bounceScale = target.bounceScale;
        deckMood.swayScale = target.swayScale;
        deckMood.armScale = target.armScale;
        deckMood.jumpScale = target.jumpScale;
        deckMood.buildProgress = target.buildProgress;
        deckMood.dropImpact = target.dropImpact;
        deckMood.chamber = target.chamber;
        deckMood.surge = target.surge;
      } else {
        const k = 1 - Math.exp(-dt * 4.2);
        deckMood.bounceScale += (target.bounceScale - deckMood.bounceScale) * k;
        deckMood.swayScale += (target.swayScale - deckMood.swayScale) * k;
        deckMood.armScale += (target.armScale - deckMood.armScale) * k;
        deckMood.jumpScale += (target.jumpScale - deckMood.jumpScale) * k;
        deckMood.buildProgress += (target.buildProgress - deckMood.buildProgress) * k;
        deckMood.dropImpact += (target.dropImpact - deckMood.dropImpact) * k;
        deckMood.chamber += (target.chamber - deckMood.chamber) * k;
        deckMood.surge += (target.surge - deckMood.surge) * k;
      }
      deckMood.phase = target.phase;
      deckMood.confidence = target.confidence;
      deckMood.active =
        target.active ||
        deckMood.chamber > 1e-4 ||
        deckMood.surge > 1e-4 ||
        deckMood.buildProgress > 1e-4 ||
        deckMood.dropImpact > 1e-4 ||
        Math.abs(deckMood.bounceScale - 1) > 1e-4 ||
        Math.abs(deckMood.swayScale - 1) > 1e-4 ||
        Math.abs(deckMood.armScale - 1) > 1e-4 ||
        Math.abs(deckMood.jumpScale - 1) > 1e-4;
      dialogueContext = {
        playing: Boolean(radio?.playing),
        phase: radio?.music?.phase ?? 'groove',
        confidence: radio?.music?.confidence ?? 0,
        lowRatio: radio?.music?.lowRatio ?? 1,
        bass: radio?.bass ?? 0,
      };
      const beat = radio.beat ?? light.time.value * 2;
      energy.value = Math.min(1, (radio.bass || 0) * 0.71 + (radio.mid || 0) * 0.41);
      const pulse = Math.max(0, Math.cos(beat * 2 * Math.PI)) ** 3 * (0.19 + 0.81 * energy.value);
      arrange(voyageTime);
      const cue = setTime(boothTime);
      shadows.begin(group, light);
      for (let i = 0; i < actors.length; i++) {
        const { y, phase, heading, meeting } = spots[i];
        const { x, z } = meeting ?? spots[i];
        const who = actors[i];
        if (!who) continue;
        if (who === artist) {
          who.update(boothTime, radio, energy.value, eyeX, eyeZ, eyeY);
          shadows.cast(who, null, y);
          continue;
        }
        spots[i].rally = Math.min(
          1,
          Math.max(
            crowdResponse(cue, spots[i], radio.music),
            presenceCrowdWave(spots[i], radio.presence)
          )
        );
        if (meeting) {
          who.mesh.position.x = x;
          who.mesh.position.z = z;
        }
        const sway = Math.sin(0.14 * beat + i * 2.72);
        const groove = beat + phase + 0.083 * sway + 0.052 * Math.sin(Math.PI * beat + phase);
        const range = Math.hypot(eyeX - x, eyeZ - z);
        who.update(groove, energy.value, pulse, meeting?.yaw ?? heading, beat, range, radio.beatHz, deckMood);
        shadows.cast(who, fallback ? null : company.bind, y);
      }
      effects.update(beat, !fallback, distance);
      shadows.flush();
    },
    dispose() {
      controller.abort();
      clear();
      artist?.dispose();
      shapes?.forEach((g) => g.dispose());
      levels?.forEach((g) => g.dispose());
      atlas?.dispose();
      effects.dispose();
      thoughts?.dispose();
      shadows.dispose();
      group.removeFromParent();
    },
  };
}
