import { BoxGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function passengerPhone() {
  // The lens faces -X. The short edge nearest the palm sits diagonally
  // across the fingers, with its closest corner under the thumb.
  function part(x, y, z, depth, width, height, color) {
    const geometry = new BoxGeometry(depth, width, height).translate(x, y, z);
    const tint = new Color(color);
    const colors = new Float32BufferAttribute(3 * geometry.attributes.position.count, 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    return geometry.setAttribute('color', colors);
  }
  const parts = [
    part(-0.024, -0.145, 0, 0.015, 0.162, 0.082, 0x78a8a9),
    part(-0.0156, -0.147, 0, 0.002, 0.151, 0.073, 0x273b4d),
    part(-0.0324, -0.197, 0.021, 0.003, 0.031, 0.024, 0x213035),
    part(-0.0344, -0.202, 0.024, 0.002, 0.011, 0.010, 0x89b4ba),
  ];
  const geometry = mergeGeometries(parts).translate(0, 0.145, 0).rotateX(-0.18)
    .translate(0.002, -0.178, 0.004);
  for (const part of parts) part.dispose();
  const material = new MeshBasicMaterial({ vertexColors: true });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'Passenger phone';
  mesh.matrixAutoUpdate = false;
  return {
    mesh,
    update(wrist) {
      mesh.matrix.copy(wrist);
      mesh.matrixWorldNeedsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
