import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { performer } from './performer.js';
import { scooterDirectLight } from './scooterLighting.js';
import { easeScooter } from './scooterMotion.js';

const vertex = `
  attribute vec3 surfaceFinish;
  varying vec3 pigment, N, W, local, finish;
  void main(){
    pigment=color;
    local=position;
    finish=surfaceFinish;
    N=mat3(modelMatrix)*normal;
    W=(modelMatrix*vec4(position,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(W,1.);
  }`;
const fragment = `
  uniform vec3 warm,zenith,haze,solar,moon;
  uniform float night;
  varying vec3 pigment,N,W,local,finish;
  float lobe(vec2 p){return 1.-smoothstep(.08,1.,dot(p,p));}
  float glint(vec3 n,vec3 h,float gloss){
    return pow(max(0.,dot(n,h))*inversesqrt(max(.002,dot(h,h))),gloss);
  }
  void main(){
    vec3 n=normalize(N), v=normalize(cameraPosition-W);
    vec3 reflected=reflect(-v,n);
    float rough=finish.x, metal=finish.y;
    ${scooterDirectLight}
    float openSky=mix(.28,1.,smoothstep(-.19,.25,solar.y));
    vec3 skyFill=mix(vec3(.43,.47,.54),haze*haze,.34)*openSky;
    vec3 waterFill=mix(vec3(.23,.35,.47),vec3(.11,.20,.31),night)*mix(.53,1.,openSky);
    vec3 ambient=mix(waterFill,skyFill,.5+.5*n.y);
    vec3 sunColor=warm*warm;
    vec3 moonColor=vec3(.46,.64,.94);
    vec3 direct=sunColor*(.53*sunlight*max(0.,dot(n,solar)))+
                moonColor*(.56*moonlight*max(0.,dot(n,moon)));
    float ao=1.;
    if(finish.z>.5 && local.y>.24){
      float footZ=local.x<0.?-.47:-.34;
      float feet=lobe(vec2((abs(local.x)-.408)*5.8,(local.z-footZ)*3.3));
      float seat=lobe(vec2(local.x*3.1,(local.z+.53)*1.44));
      float steering=lobe(vec2(local.x*5.,(local.z-.37)*3.5));
      ao-=smoothstep(.24,.34,local.y)*(.29*feet*(1.-smoothstep(.38,.57,local.y))+
          .32*seat*(1.-smoothstep(.36,.60,local.y))+
          .23*steering*smoothstep(.45,.80,local.y));
    }

    // Broad sky and water reflections separate at the horizon on the wet chines.
    float horizon=1.-smoothstep(.02,.12+.30*rough,abs(reflected.y));
    vec3 upper=mix(haze*haze,zenith*zenith,smoothstep(.01,.80,reflected.y));
    vec3 lower=waterFill*.72;
    vec3 environment=mix(lower,upper,smoothstep(-.24,.13,reflected.y));
    environment+=haze*haze*horizon*(.38+.10*sunlight)*(1.-.66*rough);
    float grazing=pow(1.-clamp(dot(n,v),0.,1.),5.);
    vec3 base=pigment*pigment;
    vec3 f0=mix(vec3(.045),base,metal);
    vec3 fresnel=mix(f0,vec3(.70),grazing*(1.-.80*rough));
    float gloss=mix(160.,6.,rough);
    float solarGlint=glint(n,solar+v,gloss);
    float lunarGlint=glint(n,moon+v,gloss);
    vec3 highlight=(sunColor*(sunlight*solarGlint)+moonColor*(moonlight*lunarGlint))*
                   (1.1-.94*rough);
    vec3 c=(base*(1.-.68*metal)*(ambient+direct)+fresnel*(environment+highlight*3.6))*ao;
    float peak=max(c.r,max(c.g,c.b));
    c=sqrt(c/(1.+.47*max(0.,peak-.48)));
    c=mix(c,haze,1.-exp(-.0038*max(0.,length(cameraPosition-W)-26.)));
    gl_FragColor=vec4(c,1.);
  }`;

const liveries = [
  { title: 'Coral', paint: 0xff562e, stripe: 0xf6e2b2, insert: 0xa92e26, vest: 0xffba39, rider: 0 },
  { title: 'Lagoon', paint: 0x22dbd7, stripe: 0xe9f9e8, insert: 0x087895, vest: 0xf55735, rider: 4 },
];
const rubber = 0x30313a, graphite = 0x202c36, silver = 0x9caab1;
const paint = [.20, 0], chine = [.32, 0], trim = [.48, 0], vinyl = [.68, 0];
const grip = [.86, 0], steel = [.28, .76], cloth = [.85, 0];
const down = new T.Vector3(0, -1, 0), up = new T.Vector3(0, 1, 0);
const spin = new T.Quaternion(), euler = new T.Euler();
const start = new T.Vector3(), end = new T.Vector3(), hinge = new T.Vector3();
const axis = new T.Vector3(), pole = new T.Vector3(), origin = new T.Vector3();

function tint(parts, source, shade, surface = shade === silver ? steel : shade === rubber ? grip : trim, recess = 0) {
  const shape = source.index ? source.toNonIndexed() : source;
  if (shape !== source) source.dispose();
  const c = new T.Color(shade).convertLinearToSRGB();
  const colors = new Float32Array(shape.attributes.position.count * 3);
  const finishes = new Float32Array(colors.length);
  for (let i = 0; i < colors.length; i += 3) {
    c.toArray(colors, i);
    finishes[i] = surface[0];
    finishes[i + 1] = surface[1];
    finishes[i + 2] = recess;
  }
  shape.deleteAttribute('uv');
  shape.setAttribute('color', new T.BufferAttribute(colors, 3));
  shape.setAttribute('surfaceFinish', new T.BufferAttribute(finishes, 3));
  parts.push(shape);
}
function box(parts, color, x, y, z, w, h, d, surface, recess) {
  tint(parts, new T.BoxGeometry(w, h, d).translate(x, y, z), color, surface, recess);
}
function tube(parts, color, a, b, radius, endRadius = radius) {
  start.fromArray(a);
  end.fromArray(b);
  axis.subVectors(end, start);
  spin.setFromUnitVectors(up, pole.copy(axis).normalize());
  start.lerp(end, 0.5);
  tint(parts, new T.CylinderGeometry(endRadius, radius, axis.length(), 10)
    .applyQuaternion(spin).translate(start.x, start.y, start.z), color);
}
function fairing(parts, rows, colors, surfaces) {
  // Stations run stern to bow. Each station traces the keel, chines,
  // rub strip and the crown of the moulded deck.
  const profiles = rows.map(([z, width, keel, chine, lip, crown]) => [
    [0, keel, z], [width * 0.76, chine, z], [width, lip, z],
    [width * 0.69, crown - 0.045, z], [0, crown, z],
    [-width * 0.69, crown - 0.045, z], [-width, lip, z], [-width * 0.76, chine, z],
  ]);
  const tracks = profiles[0].map((_, i) =>
    new T.CatmullRomCurve3(profiles.map(profile => new T.Vector3(...profile[i]))));
  const stations = Array.from({ length: 1 + (rows.length-1)*4 }, (_, j) =>
    tracks.map(line => line.getPoint(j / ((rows.length-1)*4)).toArray()));
  const finish = colors.map((color) => new T.Color(color).convertLinearToSRGB());
  const xyz = [], shades = [], norms = [], finishes = [];
  function triangle(a, b, c, band, normals) {
    const pigment = finish[band], surface = surfaces[band];
    xyz.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) {
      shades.push(pigment.r, pigment.g, pigment.b);
      finishes.push(surface[0], surface[1], 1);
    }
    if (normals) for (const n of normals) norms.push(...n);
    else {
      axis.fromArray(b).sub(start.fromArray(a));
      pole.fromArray(c).sub(start);
      axis.cross(pole).normalize();
      for (let i = 0; i < 3; i++) norms.push(axis.x,axis.y,axis.z);
    }
  }
  function surfaceNormal(row, side, band) {
    const ring = stations[row];
    const smooth = side === 0 || side === 4;
    const right = smooth ? (side+1)%ring.length : (band+1)%ring.length;
    const left = smooth ? (side+ring.length-1)%ring.length : band;
    axis.fromArray(ring[right]).sub(start.fromArray(ring[left]));
    pole.fromArray(stations[Math.min(stations.length-1,row+1)][side])
      .sub(start.fromArray(stations[Math.max(0,row-1)][side]));
    return axis.cross(pole).normalize().toArray();
  }
  for (let row = 1; row < stations.length; row++) {
    const low = stations[row - 1], high = stations[row];
    for (let side = 0; side < low.length; side++) {
      const next = (side + 1) % low.length;
      const band = Math.min(side, low.length - 1 - side);
      const a = surfaceNormal(row-1,side,side), b = surfaceNormal(row-1,next,side);
      const c = surfaceNormal(row,next,side), d = surfaceNormal(row,side,side);
      triangle(low[side], low[next], high[next], band, [a,b,c]);
      triangle(low[side], high[next], high[side], band, [a,c,d]);
    }
  }
  const ends = [stations[0], stations.at(-1)];
  for (const [i, ring] of ends.entries()) {
    const middle = [0, (ring[2][1] + ring[4][1]) / 2, ring[2][2]];
    for (let side = 0; side < ring.length; side++) {
      const next = ring[(side + 1) % ring.length];
      triangle(middle, i ? ring[side] : next, i ? next : ring[side], 2);
    }
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  shape.setAttribute('color', new T.Float32BufferAttribute(shades, 3));
  shape.setAttribute('normal', new T.Float32BufferAttribute(norms,3));
  shape.setAttribute('surfaceFinish', new T.Float32BufferAttribute(finishes,3));
  parts.push(shape);
}
function solid(parts, material, name) {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  const mesh = new T.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}

function buildHull(kit, material, id) {
  const parts = [];
  fairing(parts, [
    [-1.57, .41, -.16, -.09, .24, .32], [-1.38, .52, -.24, -.12, .29, .33],
    [-.72, .61, -.25, -.115, .29, .34], [.08, .63, -.235, -.10, .31, .36],
    [.71, .59, -.19, -.06, .34, id ? .55 : .47], [1.18, .49, -.09, .065, .37, .49],
    [1.53, .30, .055, .185, .36, .445], [1.76, .066, .24, .287, .35, .375],
  ], [graphite, 0x293943, kit.paint, kit.paint], [chine, chine, paint, paint]);
  fairing(parts, [
    [-1.43, .52, .267, .274, .30, .307], [-.72, .613, .269, .279, .30, .312],
    [.13, .629, .29, .301, .324, .336], [.74, .59, .317, .327, .350, .361],
    [1.21, .492, .35, .36, .383, .389], [1.54, .30, .347, .356, .374, .38],
    [1.72, .095, .338, .348, .362, .365],
  ], [kit.insert, rubber, kit.stripe, kit.insert], [trim, grip, paint, trim]);
  fairing(parts, [
    [-1.18, .24, .321, .34, .48, .55], [-.93, .285, .325, .36, .59, .665],
    [-.33, .244, .33, .38, .58, .651], [.09, .218, .35, .46, .62, .72],
    [.35, .16, .40, .49, .63, .67],
  ], [graphite, graphite, rubber, id ? 0x284653 : 0x38333e], [trim, vinyl, vinyl, vinyl]);
  fairing(parts, [
    [.19, .23, .36, .50, .79, .93], [.43, .35, .36, .54, .78, .87],
    [.76, .40, .38, .46, .63, .74], [1.17, .30, .40, .428, .52, .59],
    [1.49, .13, .38, .40, .446, .485],
  ], [graphite, kit.insert, kit.paint, kit.paint], [trim, chine, paint, paint]);
  for (const side of [-1, 1]) {
    const x = side * .406;
    box(parts, rubber, x, .349, -.52, .242, .034, 1.18, grip, 1);
    for (let j = 0; j < 5; j++) box(parts, 0x515764, x, .37, -.19 - j * .155, .13, .009, .021, grip, 1);
    tube(parts, graphite, [side * .23,.42,-1.47],[side * .33,.48,-1.25],.032);
    tube(parts, graphite, [side * .33,.48,-1.25],[side * .25,.47,-1.04],.032);
    tube(parts, kit.stripe, [side * .17,.557,1.21],[side * .31,.574,1.04],.018,.021);
    tube(parts, graphite, [side*.415,.28,-1.54],[side*.54,.313,-1.28],.022);
    tube(parts, graphite, [side*.54,.313,-1.28],[side*.615,.317,-.66],.023);
    tube(parts, graphite, [side*.615,.317,-.66],[side*.627,.336,.11],.024);
    tube(parts, graphite, [side*.627,.336,.11],[side*.584,.361,.77],.024);
    for (let fin = 0; fin < 4; fin++) {
      const z = .54+fin*.086;
      tube(parts, graphite, [side*(.275-fin*.002),.716-fin*.035,z],
        [side*(.326-fin*.007),.671-fin*.036,z+.016],.018,.013);
    }
  }
  fairing(parts, [
    [.208,.153,.804,.821,.855,.927],
    [.32,.178,.797,.835,.884,.951],
    [.42,.139,.805,.829,.869,.918],
  ], [graphite, graphite, rubber, graphite], [trim, trim, grip, trim]);
  tube(parts, silver, [0,.061,-1.52],[0,.044,-1.72],.131,.103);
  tube(parts, graphite, [0,.044,-1.72],[0,.04,-1.735],.079);
  tube(parts, graphite, [0,.69,.52],[0,1.06,.38],.074,.042);
  return solid(parts, material, 'Hull, footwells and waterjet');
}

function buildBar(material) {
  const parts = [];
  box(parts, graphite, 0, .021, .055, .26, .084, .175);
  box(parts, 0x7d9ca3, 0, .068, .064, .14, .011, .091);
  for (const s of [-1, 1]) {
    tube(parts, silver, [s*.08,0,.025],[s*.23,.012,0],.025);
    tube(parts, rubber, [s*.23,.012,0],[s*.385,.025,-.031],.031);
    tube(parts, silver, [s*.25,.014,.025],[s*.364,.001,.056],.009,.007);
  }
  const bar = solid(parts, material, 'Steering and grips');
  bar.position.set(0,1.10,.33);
  return bar;
}
function buildVest(kit, material) {
  const parts = [];
  const stations = [
    [.135,.151,.117], [.185,.195,.161], [.29,.204,.155], [.393,.22,.166],
    [.465,.217,.151], [.512,.168,.126], [.524,.105,.099],
  ];
  const contour = stations.map(([y,w,d]) => new T.Vector2(w / .205, y));
  const vest = new T.LatheGeometry(contour, 24);
  const pos = vest.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const d = stations[i % stations.length][2];
    pos.setXYZ(i, pos.getX(i) * .205, pos.getY(i), pos.getZ(i) * d + .01);
  }
  vest.computeVertexNormals();
  tint(parts, vest, kit.vest, cloth);
  for (const y of [.218,.322]) {
    for (const s of [-1,1]) {
      tube(parts, rubber, [s*.082,y,.156],[s*.198,y,.071],.012);
      tube(parts, rubber, [s*.198,y,.071],[s*.196,y,-.064],.011);
    }
    box(parts, graphite, 0,y,.169,.065,.028,.021);
  }
  box(parts, graphite, 0,.365,.171,.016,.28,.011);
  box(parts, kit.stripe, 0,.396,-.155,.24,.046,.017);
  const vestMesh = solid(parts, material, 'Rider flotation vest');
  vestMesh.matrixAutoUpdate = false;
  return vestMesh;
}

function limb(upper, lower, a, b, first, second, side, arm) {
  axis.subVectors(b, a);
  const length = Math.min(axis.length(), first + second - .001);
  axis.normalize();
  b.copy(a).addScaledVector(axis, length);
  const along = (length * length + first ** 2 - second ** 2) / (2 * length);
  pole.set(side * (arm ? .78 : .29), arm ? -.88 : 0, arm ? -.28 : 1);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  hinge.copy(a).addScaledVector(axis, along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, first ** 2 - along ** 2)));
  spin.setFromUnitVectors(down, pole.subVectors(hinge, a).normalize());
  upper.makeRotationFromQuaternion(spin).setPosition(a);
  spin.setFromUnitVectors(down, pole.subVectors(b, hinge).normalize());
  lower.makeRotationFromQuaternion(spin).setPosition(hinge);
}

export function createScooter(id, light) {
  const kit = liveries[id];
  const material = new T.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: light, vertexColors: true });
  const rigged = performer(kit.rider, { ...light, arrival: { value: 1 }, energy: { value: .42 } });
  const { mesh, rig } = rigged;
  // Retain the performer hand contours, expressed relative to each wrist.
  rigged.update(2.4, .18, 0, 0);
  mesh.rotation.set(0, 0, 0);
  const fingers = mesh.material.uniforms.digitRig.value;
  const inv = new T.Matrix4();
  const grasp = fingers.map((bone, i) => bone.clone().premultiply(inv.copy(rig[6 + 6 * (i >= 10)]).invert()));
  const group = new T.Group();
  group.name = 'Sport watercraft · ' + kit.title;
  mesh.name = 'Rider · ' + kit.title;
  mesh.frustumCulled = false;
  const hull = buildHull(kit, material, id), bar = buildBar(material), vest = buildVest(kit, material);
  const steerFrame = new T.Matrix4();
  group.add(hull, bar, mesh, vest);
  function pose(state, time) {
    const impact = easeScooter(state.impact / .145) * (1 - easeScooter((state.impact - .145) / .385));
    const hover = .025 * Math.sin(6.6 * time + id);
    const lean = -state.roll * .37;
    const fold = .47 + .22 * impact + .09 * state.pitch;
    rig[0].makeRotationFromEuler(euler.set(.07, .07 * id, lean*.47, 'YXZ'))
      .setPosition(.14 * lean, 1.024 + hover - .16 * impact, -.43 + .085 * impact);
    rig[1].makeRotationFromEuler(euler.set(fold, state.steer*.36, lean, 'YXZ'))
      .setPosition(.25 * lean, rig[0].elements[13], rig[0].elements[14]);
    rig[2].makeRotationFromEuler(euler.set(-fold * .52 - state.pitch*.44, state.steer * 1.1 + .044*Math.sin(time * 2.1),
      -lean*.36, 'YXZ')).setPosition(origin.set(0, .549, .004).applyMatrix4(rig[1]));
    rig[3].copy(rig[2]);
    bar.rotation.y = state.steer;
    steerFrame.makeRotationY(state.steer).setPosition(bar.position);
    for (let i = 0; i < 2; i++) {
      const s = 2 * i - 1, j = 4 + 6 * i;
      start.set(s * .212, .463, .011).applyMatrix4(rig[1]);
      end.set(s * .307, .09, -.049).applyMatrix4(steerFrame);
      limb(rig[j], rig[j + 1], start, end, .32, .264, s, true);
      rig[j + 2].makeRotationFromEuler(euler.set(-.42, state.steer + s*.61, -s*.12, 'YXZ')).setPosition(end);
      for (let k = 10*i; k < 10*(i+1); k++) fingers[k].multiplyMatrices(rig[j + 2], grasp[k]);
      start.set(s * .102, 0, 0).applyMatrix4(rig[0]);
      end.set(s * .408, .453, -.47 + i * .13);
      limb(rig[j + 3], rig[j + 4], start, end, .448, .434, s, false);
      rig[j + 5].makeRotationY(s*.1).setPosition(end);
    }
    vest.matrix.copy(rig[1]);
    vest.matrixWorldNeedsUpdate = true;
  }
  return {
    group, rig, pose,
    dispose() {
      group.removeFromParent();
      for (const piece of [hull, bar, vest]) piece.geometry.dispose();
      material.dispose();
      rigged.dispose();
    },
  };
}
