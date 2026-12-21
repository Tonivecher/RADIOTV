import * as T from 'three';
// Poly Haven, Rusty Metal Sheet (CC0).
import patina from './steel.jpg';
const vertex = `
 attribute vec3 pigment;
 attribute float alloy;
 varying vec3 world,norm,albedo;
 varying float kind;
 void main(){
   world=(instanceMatrix*vec4(position,1.)).xyz;
   norm=normal;kind=alloy;albedo=pigment;
   gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
 }`;
const fragment = `
 varying vec3 world,norm,albedo;
 varying float kind;
 uniform vec3 sun,zenith,haze,warm;
 uniform float night,arrival,railSpeed,closeUp;
 uniform sampler2D patina;
 uniform vec2 consist;
 void main(){
   vec3 N=normalize(norm),V=cameraPosition-world;
   float d=length(V);
   V/=d;
   float x=world.x,h=world.y,z=world.z;
   // Move the bridge's near clip past the foreground mast on a close pass.
   // Leave the train, wires, distant spans and reflections intact.
   if(cameraPosition.y>0. && cameraPosition.z<0. && h>.6 && z< -2. && d<closeUp)discard;
   vec2 panel=abs(N.y)>.6?world.xz:(abs(N.z)>.65?world.xy:world.zy);
   vec3 aging=texture2D(patina,panel*vec2(.17,.18)).rgb;
   float spots=dot(aging,vec3(.31,.53,.16));
   float streaks=texture2D(patina,panel*vec2(.8,.078)).r;
   float key=max(0.,dot(N,sun));
   float sky=.51+.49*N.y;
   float shadow=arrival*smoothstep(consist.x-1.,consist.x+1.,x)*(1.-smoothstep(consist.y-1.,consist.y+1.,x));
   float byWall=1.-smoothstep(1.48,2.52,abs(z));
   float cabinLight=shadow*byWall*max(0.,1.-abs(h+.09)*2.1);
   float abut=abs(mod(x+16.,32.)-16.);
   vec3 soft=mix(vec3(.64,.67,.81),vec3(.27,.34,.49),night);
   float ao=1.-.33*exp(-abs(h+2.)*.88)-.29*exp(-max(0.,h+9.6)*.91);
   vec3 irradiance=soft*(.47+sky*.42)+warm*(key*.72+.14)*(1.-.66*night);
   vec3 c=albedo*irradiance;
   c*=clamp(.65+.83*spots+.21*(streaks-.4),.48,1.43);
   c*=ao*(1.-shadow*byWall*.49);
   if(kind<.5){
     c*=.93+.15*step(.22,h+9.6);
     c*=1.-.16*exp(-abs(h+8.86)*7.)-.14*exp(-abs(h+8.14)*14.);
     c*=.87+.22*streaks;
     if(h< -2.35)c+=warm*.024*exp(-abs(h+2.35)*.5);
   }else if(kind<2.5){
     float fres=pow(1.-abs(dot(N,V)),3.);
     vec3 R=reflect(-V,N);
     float sunstrip=pow(max(0.,dot(R,sun)),24.);
     c+=mix(zenith,haze,.28)*(.071+.1*fres);
     c+=warm*(sunstrip*.58+max(N.y,0.)*.132+.03*streaks)*(1.-night*.6)*(1.-byWall*shadow*.86);
     c+=vec3(.89,.46,.15)*(.03+.18*night)*exp(-abs(h+.35)*4.)*exp(-abs(abut-8.)*.68);
     if(kind>1.5)c=mix(c,vec3(.054,.064,.11),.26*smoothstep(12.,112.,d));
   }else{
     c=albedo*(1.1+.44*night);
   }
   c+=warm*cabinLight*.09;
   float mist=1.-exp(-.0038*max(0.,d-31.));
   c=mix(c,haze,mist*.85);
   gl_FragColor=vec4(c,1.-min(.98,.5*railSpeed*gl_FragCoord.w));
 }`;
const baseBox = new T.BoxGeometry(),
  baseRound = new T.CylinderGeometry(1, 1, 1, 12);
const a = new T.Vector3(),
  b = new T.Vector3(),
  q = new T.Quaternion(),
  m = new T.Matrix4(),
  v = new T.Vector3(),
  n = new T.Vector3(),
  s = new T.Vector3(),
  up = new T.Vector3(0, 1, 0);
function span(detail) {
  const xyz = [],
    normal = [],
    rgb = [],
    type = [],
    index = [];
  function add(mesh, x, y, z, w, h, d, color, kind, rotation) {
    const start = xyz.length / 3,
      att = mesh.attributes;
    m.compose(v.set(x, y, z), rotation || q.identity(), s.set(w, h, d));
    for (let i = 0; i < att.position.count; i++) {
      v.fromBufferAttribute(att.position, i).applyMatrix4(m);
      n.fromBufferAttribute(att.normal, i);
      if (rotation) n.applyQuaternion(rotation);
      xyz.push(v.x, v.y, v.z);
      normal.push(n.x, n.y, n.z);
      rgb.push((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255);
      type.push(kind);
    }
    for (let i of mesh.index.array) index.push(start + i);
  }
  const steel = 0x494850,
    black = 0x191c25,
    blue = 0x31343c,
    brown = 0x574339,
    light = 0xa79981,
    stone = 0x88796b;
  const box = (x, y, z, w, h, d, c, k = 1) => add(baseBox, x, y, z, w, h, d, c, k);
  function line(A, B, r, c, k = 2) {
    a.fromArray(A);
    b.fromArray(B);
    const length = a.distanceTo(b);
    q.setFromUnitVectors(up, b.sub(a).normalize());
    add(
      baseBox,
      (A[0] + B[0]) * 0.5,
      (A[1] + B[1]) * 0.5,
      (A[2] + B[2]) * 0.5,
      r,
      length,
      r,
      c,
      k,
      q
    );
  }
  // Poured piers, coping, seating pads and waterline protection.
  box(0, -6.12, 0, 2.27, 7.08, 3.54, stone, 0);
  box(0, -9.244, 0, 3.21, 0.86, 4.55, 0x645e58, 0);
  box(0, -8.746, 0, 3.1, 0.171, 4.4, 0x93806a, 0);
  box(0, -2.36, 0, 3.26, 0.66, 4.73, stone, 0);
  box(0, -2.068, 0, 3.51, 0.21, 4.86, 0xa0998a, 0);
  for (let d of [-1, 1]) {
    box(0.0, -1.84, d * 1.52, 1.87, 0.28, 0.67, black);
    box(-0.43, -6.125, d * 1.77, 0.82, 6.92, 0.1, 0x605851, 0);
    line([d * 1, -3.79, 1.48], [d * 1.57, -2.438, 1.48], 0.3, stone, 0);
    box(0, -1.16, d * 1.52, 32, 1.08, 0.32, blue);
    box(0, -1.671, d * 1.52, 32, 0.11, 0.563, steel);
    box(0, -0.8, d * 1.52, 32, 0.117, 0.52, black);
  }
  box(0, -0.5, 0, 32, 0.414, 4.51, 0x6f6661, 0);
  box(0, -0.528, 2.3, 32, 0.31, 0.149, blue);
  box(0, -0.348, 2.34, 32, 0.077, 0.158, 0x93786b);
  box(0, -0.616, 2.388, 32, 0.069, 0.08, steel);
  box(0, -0.31, 0, 32, 0.17, 3.24, 0x393132);
  for (let d of [-1, 1]) {
    box(0, -0.143, 0.782 * d, 32, 0.16, 0.135, brown);
    box(0, -0.033, 0.782 * d, 32, 0.066, 0.094, 0xb7af9b);
    box(0, -0.204, 1.946 * d, 32, 0.24, 0.397, 0x514946, 0);
    box(0, -0.086, 1.946 * d, 32, 0.053, 0.445, 0x89837a);
  }
  for (let y of [-0.426, -0.523, -0.757]) box(0, y, 2.42, 32, 0.036, 0.046, 0x2a2523);
  // One catenary support per 32 m span, with a lightly sagging messenger wire.
  box(0, 4.33, -2.36, 0.19, 9.84, 0.243, steel);
  box(0, 4.5, -2.24, 0.099, 9.27, 0.066, blue);
  box(0, 0.15, -2.36, 0.485, 1.06, 0.525, steel);
  box(0, 9.247, -2.36, 0.24, 0.115, 0.29, light);
  line([0, 8.22, -2.36], [0, 8.03, 0.37], 0.089, steel);
  line([0, 9.02, -2.36], [0, 8.09, 0.13], 0.048, steel);
  line([0, 7.53, -2.36], [0, 8.09, -0.48], 0.08, steel);
  line([0, 8.07, 0], [0, 7.607, 0], 0.04, black);
  const thick = detail ? 0.025 : 0.059;
  box(0, 7.599, 0, 32, thick, thick, 0x312c29, 2);
  for (let i = 0; i < 8; i++) {
    const height = (x) => 7.98 + 0.39 * Math.pow(Math.abs(x - 4) * 0.25 - 1, 2);
    line([-16 + 4 * i, height(i), 0], [-12 + 4 * i, height(i + 1), 0], thick * 0.88, blue);
    if (i % 2 === 0) line([-16 + 4 * i, 7.6, 0], [-16 + 4 * i, height(i), 0], thick * 0.76, blue);
  }
  for (let j = 0; j < 2; j++) box(0, 0.416 + j * 0.384, -2.288, 32, 0.039, 0.037, steel);
  if (detail) {
    // Cross ties and stiffeners are visible from the river on the low pass.
    for (let j = 0; j < 8; j++) {
      const x = -14 + 4 * j;
      box(x, -1.12, 0, 0.17, 0.78, 2.85, blue);
      box(x, -1.53, 0, 0.32, 0.085, 2.95, steel);
      line([x - 2, -1.56, -1.33], [x + 2, -1.56, 1.33], 0.105, steel);
      line([x - 2, -1.56, 1.33], [x + 2, -1.56, -1.33], 0.105, steel);
    }
    for (let i = 0; i < 6; i++) box(0, 8.21, -2.04 + 0.067 * i, 0.175, 0.21, 0.03, black);
    for (let i = 0; i < 16; i++) {
      const x = -15.92 + 2 * i;
      for (const side of [-1, 1]) {
        box(x, -1.172, side * 1.709, 0.085, 0.934, 0.171, steel);
        line([x, -1.43, side * 1.7], [x, -0.71, side * 2.238], 0.086, blue);
      }
      box(x, -0.518, 2.475, 0.081, 0.485, 0.08, blue);
      box(x, 0.238, -2.28, 0.046, 1.24, 0.064, steel);
      for (const z of [-0.782, 0.782]) box(x, -0.138, z, 0.141, 0.09, 0.364, brown);
    }
    for (let i = 0; i < 48; i++)
      box(-16 + (i + 0.5) * (32 / 48), -0.2, 0, 0.209, 0.132, 2.717, 0x4d4642);
    for (let s of [-1, 1]) {
      box(0, -5.735, s * 1.735, 0.319, 6.34, 0.138, 0x59514e, 0);
      box(s * 0.823, -5.805, 1.806, 0.076, 6.216, 0.099, 0x504b49, 0);
      for (const side of [-1, 1]) {
        box(s * 8, -0.348, 2.437 * side, 0.62, 0.18, 0.155, black);
        box(s * 8, -0.341, 2.521 * side, 0.458, 0.089, 0.035, 0xff943b, 3);
      }
      box(s * 0.7, -2.279, 2.38, 0.14, 0.461, 0.062, black);
      box(s * 0.7, -2.25, 2.413, 0.083, 0.167, 0.022, 0xd99047, 3);
    }
    for (let i = 0; i < 8; i++) box(-14 + i * 4, -0.193, 1.974, 0.045, 0.268, 0.474, black);
    box(0.042, 3.715, -2.15, 0.441, 0.601, 0.087, black);
    for (let i = 0; i < 4; i++) box(0, 3.58 + i * 0.091, -2.094, 0.3, 0.034, 0.021, light);
  }
  const geo = new T.BufferGeometry();
  for (const [key, data, size] of [
    ['position', xyz, 3],
    ['normal', normal, 3],
    ['pigment', rgb, 3],
    ['alloy', type, 1],
  ])
    geo.setAttribute(key, new T.Float32BufferAttribute(data, size));
  geo.setIndex(index);
  return geo;
}
export function createBridge(scene, light, invalidate) {
  let disposed = false;
  const map = new T.TextureLoader().load(
    patina,
    () => { if (!disposed) invalidate(); },
    undefined,
    () => { if (!disposed) invalidate(false); }
  );
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  const range = new T.Vector2();
  const mat = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      ...light,
      closeUp: { value: 0 },
      patina: { value: map },
      consist: { value: range },
    },
  });
  let anchor = 0;
  const parts = [span(true), span(false)].map((geometry, i) => {
    const capacity = i ? 62 : 10;
    const mesh = new T.InstancedMesh(geometry, mat, capacity);
    const matrices = mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    geometry.computeBoundingBox();
    // Include wire overhangs and allow for rounding in the GPU transforms.
    const { min, max } = geometry.boundingBox.clone().expandByScalar(0.002);

    function packSpans(left, right) {
      let count = 0;
      let changed = false;
      for (let j = 0; j < capacity; j++) {
        const index = i === 0 ? j - 4 : j < 31 ? -5 - j : j - 25;
        const x = (anchor + index) * 32;
        if (x < left || x > right) continue;
        // The constructor fills the matrices with identities. Only X moves.
        const slot = count * 16 + 12;
        if (matrices.array[slot] !== x) {
          matrices.array[slot] = x;
          changed = true;
        }
        count++;
      }
      mesh.count = count;
      if (changed) matrices.needsUpdate = true;
      return count > 0;
    }

    // WebGLRenderer calls this before uploading instanceMatrix, for each pass.
    mesh.intersectsFrustum = (frustum) => {
      if (mesh.boundingSphere === null) {
        // Keep the original full batch's sort center across camera passes.
        packSpans(-Infinity, Infinity);
        mesh.computeBoundingSphere();
      }
      const planes = frustum.planes;
      // Keep the full batch for an array camera with multiple frusta.
      if (!planes) return packSpans(-Infinity, Infinity);
      let left = -Infinity;
      let right = Infinity;
      // Each plane restricts X using the AABB corner farthest into the frustum.
      // All spans in this batch share that box and differ only by X translation.
      for (let j = 0; j < planes.length; j++) {
        const { normal, constant } = planes[j];
        const x = normal.x;
        const support =
          x * (x > 0 ? max.x : min.x) +
          normal.y * (normal.y > 0 ? max.y : min.y) +
          normal.z * (normal.z > 0 ? max.z : min.z) + constant;
        if (x > 0) left = Math.max(left, -support / x);
        else if (x < 0) right = Math.min(right, -support / x);
        else if (support < 0) {
          mesh.count = 0;
          return false;
        }
      }
      if (left > right) {
        mesh.count = 0;
        return false;
      }
      return packSpans(left, right);
    };
    scene.add(mesh);
    return mesh;
  });
  return {
    update(x, front, length, focus) {
      mat.uniforms.closeUp.value = 19 * T.MathUtils.smoothstep(focus, 0.012, 0.22);
      range.set(front - length, front);
      anchor = Math.floor(x / 32);
    },
    dispose() {
      disposed = true;
      for (const m of parts) {
        scene.remove(m);
        m.geometry.dispose();
        m.dispose();
      }
      map.dispose();
      mat.dispose();
    },
  };
}
