import * as T from 'three';
import { armStart, fingers, knuckle } from './djSet.js';
import { stageShade } from './djMesh.js';

// One CC0 MakeHuman hand, straightened and fitted to the mixer rig.
// Each record holds signed 10 μm XYZ, four bone IDs, four weights and RGB.
// Mirror the bind shape, winding and bone palette together for the other side.
const bones = 17;
export function readHand(data) {
  if (data.byteLength < 8) throw Error('Bad hand header');
  const view = new DataView(data);
  const count = view.getUint16(4, true), size = view.getUint16(6, true);
  if (view.getUint32(0, true) !== 0x31444e48 || !count || count > 32768 || !size || size % 3 ||
      8 + 2 * size + 17 * count !== data.byteLength) throw Error('Bad hand header');
  const indices = new Uint16Array(data, 8, size);
  const pos = new Float32Array(6 * count), color = new Uint8Array(6 * count);
  const joint = new Uint8Array(8 * count), weight = new Uint8Array(8 * count);
  const index = new Uint16Array(size * 2);
  for (let i = 0; i < size; i++) {
    if (indices[i] >= count) throw Error('Bad hand index');
    index[i] = indices[i];
    index[size + i] = count + indices[i + 2 - 2 * (i % 3)];
  }
  for (let i = 0, k = 8 + 2 * size; i < count; i++, k += 17) {
    for (let j = 0; j < 3; j++) {
      const x = view.getInt16(k + 2 * j, true) / 1e5;
      pos[3 * i + j] = x;
      pos[3 * (count + i) + j] = j === 0 ? -x : x;
      color[3 * i + j] = color[3 * (count + i) + j] = view.getUint8(k + 14 + j);
    }
    let sum = 0;
    for (let j = 0; j < 4; j++) {
      const id = view.getUint8(k + 6 + j), w = view.getUint8(k + 10 + j);
      if (id >= bones) throw Error('Bad finger joint');
      joint[4 * i + j] = id;
      joint[4 * (count + i) + j] = id + bones;
      weight[4 * i + j] = weight[4 * (count + i) + j] = w;
      sum += w;
    }
    if (sum !== 255) throw Error('Bad finger weights');
  }
  const geo = new T.BufferGeometry();
  geo.setIndex(new T.BufferAttribute(index, 1));
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('tint', new T.BufferAttribute(color, 3, true));
  geo.setAttribute('joints', new T.BufferAttribute(joint, 4));
  geo.setAttribute('weights', new T.BufferAttribute(weight, 4, true));
  geo.computeVertexNormals();
  geo.boundingSphere = new T.Sphere(new T.Vector3(0, 1.51, 0.26), 1.05);
  return geo;
}

function bindPose(side) {
  const inverse = [], origin = new T.Vector3(), step = new T.Vector3();
  const turn = new T.Quaternion();
  for (let d = 0; d < 5; d++) {
    knuckle(side, d, origin);
    if (d === 4) turn.setFromEuler(new T.Euler(0.32, -side * 0.8, 0, 'YXZ'));
    for (const length of fingers[d]) {
      inverse.push(new T.Matrix4().makeRotationFromQuaternion(turn).setPosition(origin).invert());
      origin.add(step.set(0, 0, length).applyQuaternion(turn));
    }
  }
  return inverse;
}

export function handSkin(geometry, uniforms) {
  const palette = Array.from({ length: 2 * bones }, () => new T.Matrix4());
  const binds = [bindPose(1), bindPose(-1)];
  const forearm = new T.Vector3(), direction = new T.Vector3(), rotation = new T.Quaternion();
  const material = new T.ShaderMaterial({
    uniforms: { ...uniforms, palette: { value: palette } },
    vertexShader: `
      attribute vec4 weights, joints;
      attribute vec3 tint;
      uniform mat4 palette[34];
      varying vec3 normalV, point, paint;
      void main(){
        mat4 skin=palette[int(joints.x)]*weights.x+palette[int(joints.y)]*weights.y+
                  palette[int(joints.z)]*weights.z+palette[int(joints.w)]*weights.w;
        point=(skin*vec4(position,1.)).xyz;
        normalV=mat3(skin)*normal;
        paint=tint;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }
    `,
    fragmentShader: `${stageShade}
      void main(){
        vec3 n=normalize(normalV);
        vec3 c=lightPart(paint,n,.045);
        float contact=1.-smoothstep(1.073,1.151,point.y);
        c*=1.-contact*(.10+.19*max(0.,-n.y));
        gl_FragColor=vec4(c,1.);
      }
    `,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Resident hands';
  return {
    mesh,
    update(poses) {
      for (let i = 0; i < 2; i++) {
        const first = armStart(i ? -1 : 1), base = i * bones;
        const palm = poses[first + 2];
        // Propagate pronation back into the sleeve. The wrist only bends,
        // even as a turn carries the back of the hand through a large arc.
        direction.set(0, 0, 1).transformDirection(palm);
        forearm.set(0, -1, 0).transformDirection(poses[first + 1]);
        rotation.setFromUnitVectors(direction, forearm);
        palette[base].makeRotationFromQuaternion(rotation).multiply(palm).copyPosition(palm);
        palette[base + 1].copy(palm);
        for (let j = 0; j < 15; j++)
          palette[base + 2 + j].multiplyMatrices(poses[first + 3 + j], binds[i][j]);
      }
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
