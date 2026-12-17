import * as T from 'three';
import { castFiles, danceTrack } from './company.js';
import { performer } from './performer.js';
import { Batch } from './coach.js';
import { floor } from './linerModel.js';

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
    const bytes = new T.InterleavedBuffer(new Uint8Array(data, cursor, size * 22), 22);
    const coords = new T.InterleavedBuffer(new Int16Array(data, cursor, size * 11), 11);
    const tex = new T.InterleavedBuffer(new Uint16Array(data, cursor, size * 11), 11);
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
    g.setIndex(new T.BufferAttribute(new Uint16Array(data, cursor, indices), 1));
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
  varying vec2 tex;
  varying float part;
  varying vec3 normalW,world,rest;
  void main(){
    mat4 skin=rig[int(joints.x)]*weights.x+rig[int(joints.y)]*weights.y+
              rig[int(joints.z)]*weights.z+rig[int(joints.w)]*weights.w;
    rest=position*.0001;
    vec4 p=modelMatrix*skin*vec4(rest,1.);
    world=p.xyz;
    normalW=mat3(modelMatrix)*mat3(skin)*(normal-128.);
    tex=uv; part=cloth;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`;
const fragment = `
  varying vec2 tex;
  varying float part;
  varying vec3 normalW,world,rest;
  uniform sampler2D wardrobe;
  uniform float night,time,energy,variant;
  uniform vec3 tint,sun,warm,disc;
  void main(){
    vec4 diffuse=texture2D(wardrobe,tex);
    if(part>1.5 && diffuse.a<.45)discard;
    vec3 n=normalize(normalW),v=normalize(cameraPosition-world);
    vec3 c=diffuse.rgb;
    // Leave faces, arms and hands alone when varying a shirt or a dress.
    float skin=smoothstep(.04,.19,c.r-c.b)*smoothstep(.24,.58,c.r)*smoothstep(.01,.08,c.r-c.g);
    float clothing=(1.-skin)*(1.-step(.5,part))*smoothstep(.69,.94,rest.y);
    float value=dot(c,vec3(.29,.57,.14));
    c=mix(c,tint*(.18+1.09*value),clothing*.93);
    float hair=step(1.5,part);
    float lift=smoothstep(.15,.43,value);
    vec3 dye=mix(vec3(.33,.19,.09),vec3(.09,.043,.027),fract(variant*.38));
    c=mix(c,dye*(.54+lift),hair*step(.5,variant)*.71);
    if(part<.5 && variant>2.5 && value<.46){
      float pattern=.5+.5*cos(rest.z*38.+4.*sin(55.*rest.x)+rest.y*62.);
      c+=clothing*vec3(.096,.081,.072)*smoothstep(.76,.99,pattern);
    }
    vec3 key=normalize(vec3(.48,.79,-.56)),rim=normalize(vec3(-.69,.55,.42));
    float spec=pow(max(0.,dot(n,normalize(key+v))),27.);
    float edge=pow(1.-clamp(abs(dot(n,v)),0.,1.),3.);
    vec3 gold=vec3(1.,.69,.41),teal=vec3(.22,.74,.92);
    float spill=.55+.34*sin(world.z*.83+time*1.14)+energy*.31;
    vec3 lit=vec3(.42,.43,.48)+warm*max(0.,dot(n,sun))*(.63-.37*night)
      +gold*max(0.,dot(key,n))*.59+teal*max(0.,dot(rim,n))*spill;
    c=c*lit+gold*spec*(.08+skin*.096)+edge*(teal*spill+gold*.34)*.51;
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
  for (let row = 0; row < 5; row++) {
    for (let j = 0; j < 7; j++) {
      const x = -18.88 - row * 1.67 + 0.26 * Math.sin(1.82 * j + row);
      const z = (j - 3) * 1.595 + 0.32 * Math.sin(row * 1.62 - j * 1.32);
      const toward = Math.atan2(-16.57 - x, -z);
      const partner = (row + 2 * j) % 5 === 0 ? 2.54 : 0;
      add(x, z, toward + 0.92 * Math.cos(row * 4.6 + j * 2.33) + partner);
    }
  }
  // The outer wings are clear of the video wall on the upper promenade.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++)
      add(-12.22 + 0.46 * Math.cos(i), side * (4.15 + 1.39 * i), -1.6 - 0.61 * side, 8.79);
  }
  add(-15.93, 0, -Math.PI / 2, 5.318);
  Object.assign(list.at(-1), { style: 4, take: 6, scale: 1.04 });
  // Vary the grouping nearest the lens so that identical outfits do not
  // stand side by side or obscure the sightline to the mixing desk.
  [2, 4, 1, 5, 2, 0, 3].forEach((style, i) => {
    list[28 + i].style = style;
  });
  list[27].style = 4;
  list[17].style = 6;
  list[30].heading = -0.52;
  list[31].heading = 2.53;
  list[33].heading = -1.24;
  return list;
}

const shirts = [0xf1d7aa, 0x337476, 0xb33540, 0x393e58, 0xdf784a, 0xe8edec, 0x4d889e, 0x693957];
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
function deckShadows(count) {
  const geometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadow = new T.InstancedMesh(
    geometry,
    new T.ShaderMaterial({
      vertexShader: `
    varying vec2 coord;
    void main(){
      coord=uv*2.-1.;
      gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
    }`,
      fragmentShader: `
    varying vec2 coord;
    void main(){
      float r=dot(coord,coord);
      gl_FragColor=vec4(.022,.015,.025,.265*max(0.,1.-r)*exp(-r*1.38));
    }`,
      transparent: true,
      depthWrite: false,
    }),
    count * (limbs.length + 1)
  );
  shadow.frustumCulled = false;
  shadow.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const m = new T.Matrix4(),
    ax = new T.Vector3(),
    az = new T.Vector3();
  const points = Array.from({ length: 27 }, () => new T.Vector3());
  let cursor = 0;
  function cast(actor, bind, y) {
    const { mesh } = actor;
    const rig = mesh.material.uniforms.rig.value;
    if (!bind) {
      shadow.setMatrixAt(
        cursor++,
        m.makeScale(1.63, 1, 0.97).setPosition(mesh.position.x, y + 0.01, mesh.position.z)
      );
      return;
    }
    mesh.updateMatrix();
    for (let j = 0; j < points.length; j++) {
      const v = points[j]
        .fromArray(bind, j * 3)
        .multiplyScalar(0.0001)
        .applyMatrix4(rig[j])
        .applyMatrix4(mesh.matrix);
      if (j === 0)
        shadow.setMatrixAt(cursor++, m.makeScale(1.61, 1, 1.12).setPosition(v.x, y + 0.009, v.z));
      // Main key is upstage, with a second broad source from port.
      const h = Math.max(0, v.y - y);
      v.x -= h * 0.625;
      v.z += h * 0.255;
    }
    for (const [a, b, r] of limbs) {
      const u = points[a],
        v = points[b],
        x = v.x - u.x,
        z = v.z - u.z;
      const length = Math.hypot(x, z);
      const width = 2.84 * r + 0.085 * Math.max(0, u.y - y);
      if (length < 0.0001) ax.set(1, 0, 0);
      else ax.set(x / length, 0, z / length);
      az.set(-ax.z, 0, ax.x).multiplyScalar(width);
      ax.multiplyScalar(length * 1.38 + width);
      m.makeBasis(ax, up, az).setPosition((v.x + u.x) * 0.5, y + 0.011, (v.z + u.z) * 0.5);
      shadow.setMatrixAt(cursor++, m);
    }
  }
  const up = new T.Vector3(0, 1, 0);
  return {
    mesh: shadow,
    cast,
    flush() {
      shadow.count = cursor;
      cursor = 0;
      shadow.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      shadow.dispose();
      geometry.dispose();
      shadow.material.dispose();
    },
  };
}

// Keep the DJ at the mixer while the original take drives the hips, head
// and shoulders. Swing each arm about the actual elbow after retargeting.
function mixDesk(mesh, bind, rig) {
  const phones = new Batch();
  const arc = new T.TorusGeometry(0.117, 0.012, 8, 24, Math.PI);
  phones.add(arc, 0, 0.088, -0.005, 1, 1.18, 1, 0x151b21);
  arc.dispose();
  const cup = new T.CylinderGeometry(0.067, 0.067, 0.041, 16);
  for (const s of [-1, 1]) {
    phones.add(cup, s * 0.105, 0.086, -0.005, 1, 1, 0.97, 0x171d24, 0, [0, 0, Math.PI / 2]);
    phones.add(cup, s * 0.13, 0.086, -0.005, 0.72, 0.24, 0.68, 0xdaa360, 0, [0, 0, Math.PI / 2]);
  }
  cup.dispose();
  const geometry = phones.geometry();
  geometry.setAttribute('color', geometry.attributes.base);
  const band = new T.Mesh(geometry, new T.MeshBasicMaterial({ vertexColors: true }));
  mesh.add(band);
  const joint = (i) => new T.Vector3().fromArray(bind, i * 3).multiplyScalar(0.0001);
  const head = joint(5),
    arms = [0, 1].map((side) => {
      const arm = 11 + side * 13;
      return { arm, side, shoulder: joint(arm), elbow: joint(arm + 1), wrist: joint(arm + 2) };
    });
  const point = new T.Vector3(),
    axis = new T.Vector3(),
    target = new T.Vector3(),
    shift = new T.Vector3();
  const rotation = new T.Quaternion(),
    m = new T.Matrix4();
  function turn(arm, side, start, end, index) {
    point.copy(start).applyMatrix4(rig[index]);
    axis
      .copy(end)
      .applyMatrix4(rig[index + 1])
      .sub(point)
      .normalize();
    rotation.setFromUnitVectors(axis, target.sub(point).normalize());
    shift.copy(point).applyQuaternion(rotation).negate().add(point);
    m.makeRotationFromQuaternion(rotation).setPosition(shift);
    for (let i = index; i < arm + 8; i++) rig[i].premultiply(m);
    for (let i = 32 + 5 * side; i < 37 + 5 * side; i++) rig[i].premultiply(m);
  }
  return {
    update(beat) {
      band.position.copy(head).applyMatrix4(rig[5]);
      band.quaternion.setFromRotationMatrix(rig[5]);
      mesh.rotation.y = -Math.PI * 0.5 + 0.05 * Math.sin(beat * 0.89);
      for (const { arm, side, shoulder, elbow, wrist } of arms) {
        const s = 1 - 2 * side;
        const slide = Math.sin(0.69 * beat + side * 2.37);
        target.set(s * 0.254, 1.14, 0.176);
        turn(arm, side, shoulder, elbow, arm);
        target.set(s * (0.29 + slide * 0.111), 1.122 + 0.043 * slide, 0.46);
        turn(arm, side, elbow, wrist, arm + 1);
      }
    },
    dispose() {
      band.material.dispose();
      geometry.dispose();
    },
  };
}

export function deckParty(parent, light, invalidate) {
  const group = new T.Group();
  group.name = 'Stern dance floor';
  group.userData.skipReflection = true;
  parent.add(group);
  const spots = guestList();
  const shadows = deckShadows(spots.length);
  group.add(shadows.mesh);
  const controller = new AbortController();
  let atlas,
    shapes,
    actors = [],
    fallback = false;
  const energy = { value: 0 };
  if (typeof window !== 'undefined') {
    castFiles(
      new URL('./cast/deck.bin', import.meta.url),
      new URL('./cast/deck.webp', import.meta.url),
      controller.signal
    )
      .then((files) => {
        if (!files) return;
        if (controller.signal.aborted) {
          files.atlas.dispose();
          return;
        }
        atlas = files.atlas;
        shapes = readDeck(files.data);
        invalidate?.();
      })
      .catch(() => {
        /* The procedural cast keeps dancing without the extra download. */
      });
  }
  function clear() {
    for (const actor of actors) {
      actor.mesh.removeFromParent();
      actor.dispose();
    }
    actors = [];
  }
  function populate(company) {
    clear();
    fallback = !(company && shapes);
    // During download, build the procedural wardrobe only once per style.
    const shared = [];
    actors = spots.map(({ x, y, z, style, take, scale }, i) => {
      let actor;
      if (fallback) {
        actor = performer(style, { ...light, energy, arrival: { value: 1 } }, shared[style]);
        shared[style] = actor.mesh.geometry;
      } else {
        const { rig, sample } = danceTrack(company, take);
        const color = shirts[(i * 3 + Math.floor(i / 7) * 2) % shirts.length];
        const tint = new T.Vector3(
          (color >> 16) / 255,
          ((color >> 8) & 255) / 255,
          (color & 255) / 255
        );
        const material = new T.ShaderMaterial({
          vertexShader: vertex,
          fragmentShader: fragment,
          side: T.DoubleSide,
          uniforms: {
            ...light,
            rig: { value: rig },
            tint: { value: tint },
            variant: { value: Math.floor(i / 7) % 5 },
            wardrobe: { value: atlas },
            energy,
          },
        });
        const mesh = new T.Mesh(shapes[style], material);
        const mixer = i === spots.length - 1 ? mixDesk(mesh, company.bind, rig) : null;
        actor = {
          mesh,
          update(beat, level, accent, heading) {
            sample(beat);
            if (mixer) return mixer.update(beat);
            mesh.rotation.y =
              heading +
              0.165 * Math.sin(beat * 0.41 + style) +
              0.076 * level * Math.cos(beat * 1.57);
          },
          dispose() {
            mixer?.dispose();
            material.dispose();
          },
        };
      }
      actor.mesh.position.set(x, y + 0.008, z);
      actor.mesh.scale.setScalar(scale * (style >= 4 ? 1.054 : 1));
      if (style >= 4) actor.mesh.scale.x *= 1.061;
      actor.mesh.name = i === spots.length - 1 ? 'DJ' : 'Deck guest ' + (i + 1);
      group.add(actor.mesh);
      return actor;
    });
  }
  return {
    update(company, distance, radio) {
      group.visible = distance < 155;
      if (!group.visible) return;
      if (!actors.length || (fallback && shapes && company)) populate(company);
      const beat = radio.beat ?? light.time.value * 2;
      energy.value = Math.min(1, (radio.bass || 0) * 0.71 + (radio.mid || 0) * 0.41);
      const pulse = Math.max(0, Math.cos(beat * 2 * Math.PI)) ** 3 * (0.19 + 0.81 * energy.value);
      for (let i = 0; i < actors.length; i++) {
        const { y, phase, heading } = spots[i];
        const who = actors[i];
        const sway = Math.sin(0.14 * beat + i * 2.72);
        const groove = beat + phase + 0.083 * sway + 0.052 * Math.sin(Math.PI * beat + phase);
        who.update(groove, energy.value, pulse, heading + 0.33 * sway);
        shadows.cast(who, fallback ? null : company.bind, y);
      }
      shadows.flush();
    },
    dispose() {
      controller.abort();
      clear();
      shapes?.forEach((g) => g.dispose());
      atlas?.dispose();
      shadows.dispose();
      group.removeFromParent();
    },
  };
}
