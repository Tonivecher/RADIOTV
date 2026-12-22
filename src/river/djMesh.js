import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// One indexed draw per articulated assembly. All dimensions in metres.
// Parts are built in the frame of the shaft, hinge or bone that drives them.
export function parts() {
  const pos = [],
    norm = [],
    rgb = [],
    joint = [],
    finish = [],
    index = [],
    detail = [],
    uv = [];
  const color = new T.Color(),
    euler = new T.Euler(),
    matrix = new T.Matrix4();
  const v = new T.Vector3(),
    normal = new T.Matrix3();
  let bone = 0;
  function add(g, x, y, z, w, h, d, paint, gloss = 0, rotation = []) {
    const { position, normal: normals, uv: coords } = g.attributes;
    const start = pos.length / 3;
    const faces =
      g.type === 'TubeGeometry' ||
      g.type === 'TorusGeometry' ||
      (g === sphere && Math.max(w, h, d) < 0.03) ||
      (g === cylinder && Math.max(w, h, d) < 0.024) ||
      (g === cube && Math.max(w, h, d) < 0.05)
        ? detail
        : index;
    euler.set(rotation[0] ?? 0, rotation[1] ?? 0, rotation[2] ?? 0, 'YXZ');
    matrix
      .makeRotationFromEuler(euler)
      .scale(v.set(w, h, d))
      .setPosition(x, y, z);
    normal.getNormalMatrix(matrix);
    color.setHex(paint, T.LinearSRGBColorSpace);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(matrix);
      pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normals, i).applyNormalMatrix(normal);
      norm.push(v.x, v.y, v.z);
      rgb.push(color.r, color.g, color.b);
      joint.push(bone);
      finish.push(gloss);
      uv.push(coords?.getX(i) ?? 0, coords?.getY(i) ?? 0);
    }
    if (g.index) for (const i of g.index.array) faces.push(start + i);
    else for (let i = 0; i < position.count; i++) faces.push(start + i);
  }
  const sphere = new T.SphereGeometry(1, 16, 11);
  const cylinder = new T.CylinderGeometry(1, 1, 1, 24);
  const cube = new T.BoxGeometry();
  function shape(g, paint, gloss) {
    add(g, 0, 0, 0, 1, 1, 1, paint, gloss);
    g.dispose();
  }
  function grid(n, m, fn, paint, gloss) {
    const vertices = [],
      faces = [],
      coords = [];
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        const k = vertices.length / 3;
        vertices.push(...fn(i / n, j / m, i, j));
        coords.push(i / n, j / m);
        if (j && i) faces.push(k - n - 2, k - n - 1, k, k - n - 2, k, k - 1);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(coords, 2));
    g.setIndex(faces);
    g.computeVertexNormals();
    shape(g, paint, gloss);
  }
  return {
    at(i) {
      bone = i;
    },
    grid,
    ball(...values) {
      add(sphere, ...values);
    },
    box(x, y, z, w, h, d, paint, gloss, radius = 0, rotation) {
      if (!radius) return add(cube, x, y, z, w, h, d, paint, gloss, rotation);
      const g = new RoundedBoxGeometry(w, h, d, 2, radius);
      add(g, x, y, z, 1, 1, 1, paint, gloss, rotation);
      g.dispose();
    },
    dial(x, y, z, r, h, paint, gloss, rotation) {
      add(cylinder, x, y, z, r, h, r, paint, gloss, rotation);
    },
    ring(x, y, z, r, tube, paint, gloss, rotation = [Math.PI / 2], ratio = 1, steps = 40) {
      const g = new T.TorusGeometry(r, tube, 6, steps);
      add(g, x, y, z, 1, ratio, 1, paint, gloss, rotation);
      g.dispose();
    },
    line(points, radius, paint, gloss, steps = 14) {
      const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
      shape(new T.TubeGeometry(path, steps, radius, 6), paint, gloss);
    },
    // Sections are [height, half width, half depth, depth offset, lateral offset].
    loft(sections, paint, gloss = 0, n = 24, fold) {
      grid(
        n,
        sections.length - 1,
        (u, t, i, j) => {
          const a = u * Math.PI * 2,
            [y, w, d, z = 0, x = 0] = sections[j];
          const f = fold ? fold(a, t) : 1;
          return [x + w * Math.sin(a) * f, y, z + d * Math.cos(a) * f];
        },
        paint,
        gloss
      );
    },
    geometry() {
      const g = new T.BufferGeometry();
      for (const [k, data, size] of [
        ['position', pos, 3],
        ['normal', norm, 3],
        ['base', rgb, 3],
        ['joint', joint, 1],
        ['finish', finish, 1],
        ['uv', uv, 2],
      ])
        g.setAttribute(k, new T.Float32BufferAttribute(data, size));
      g.userData.distant = index.length;
      g.setIndex(index.concat(detail));
      sphere.dispose();
      cylinder.dispose();
      cube.dispose();
      return g;
    },
  };
}

export const jointVertex = `
  attribute vec3 base;
  attribute float joint, finish;
  uniform mat4 pose[42];
  varying vec2 coord;
  varying vec3 normalV, point, paint;
  varying float spec;
  void main() {
    mat4 part = pose[int(joint)];
    vec4 p = part * vec4(position,1.);
    point = p.xyz;
    normalV = mat3(part) * normal;
    paint = base;
    spec = finish;
    coord = uv;
    gl_Position = projectionMatrix * modelViewMatrix * p;
  }
`;

// The liner shader works in display colour. Keep a soft booth key on the
// performer even when the sun has set, with cool and warm grazing lights.
export const stageShade = `
  uniform float night, energy, clock;
  uniform vec3 eye;
  varying vec3 normalV, point, paint;
  varying vec2 coord;
  varying float spec;
  vec3 lightPart(vec3 color, vec3 n, float gloss) {
    vec3 v = normalize(eye - point);
    n = normalize(n);
    if (dot(n,v)<0.) n=-n;
    vec3 key=normalize(vec3(-.57,.82,.72)), rim=normalize(vec3(1.,.51,-.39));
    float diff = max(0.,dot(n,key));
    float fres = pow(1.-abs(dot(v,n)),3.);
    vec3 gold = vec3(1.,.69,.43), cyan = vec3(.24,.68,1.);
    float edge=max(0.,dot(rim,n));
    float fill=.64-.19*night+.11*n.y;
    vec3 c=color*(fill+diff*vec3(.46,.43,.4)+.18*edge);
    c+=mix(cyan,gold,.42+.36*sin(clock*.81+point.x*4.))*(.12+.26*night+.08*energy)*pow(edge,3.);
    c+=gold*(.08+.19*night)*pow(max(0.,dot(n,normalize(vec3(-1.,.39,-.45)))),4.);
    c+=fres*(.055+.36*gloss)*mix(cyan,gold,smoothstep(-.4,.4,n.x));
    float hot=max(0.,dot(n,normalize(key+v)));
    c+=gloss*vec3(1.,.91,.8)*(.24*pow(hot,9.)+.8*pow(hot,65.));
    c+=gloss*cyan*.25*pow(max(0.,dot(n,normalize(rim+v))),21.);
    return c;
  }
`;
