import * as T from 'three';

// Local +X points along the rostrum. The back, melon and lower jaw have
// separate profiles so the beak meets the forehead above the mouth line.
export function dolphinGeometry() {
  const vertices = [],
    indices = [],
    tones = [];
  function loft(sections, point, tone, steps = 16) {
    let start = vertices.length / 3;
    for (let i = 0; i < sections.length; i++) {
      for (let j = 0; j < steps; j++) {
        const a = (2 * Math.PI * j) / steps;
        const u = Math.cos(a),
          v = Math.sin(a);
        vertices.push(...point(sections[i], u, v));
        tones.push(tone(u, v));
        if (!i) continue;
        const k = start + j,
          next = start + ((j + 1) % steps);
        indices.push(k - steps, k, next, k - steps, next, next - steps);
      }
      start += steps;
    }
  }
  // Axial position, upper and lower contour, half width.
  loft(
    [
      [-1.62, 0.006, -0.028, 0.009],
      [-1.52, 0.042, -0.065, 0.074],
      [-1.35, 0.074, -0.084, 0.064],
      [-1.14, 0.106, -0.13, 0.073],
      [-0.91, 0.158, -0.166, 0.11],
      [-0.66, 0.214, -0.21, 0.165],
      [-0.4, 0.265, -0.26, 0.222],
      [-0.15, 0.31, -0.298, 0.27],
      [0.15, 0.345, -0.329, 0.311],
      [0.42, 0.355, -0.336, 0.331],
      [0.65, 0.34, -0.325, 0.32],
      [0.88, 0.316, -0.29, 0.302],
      [1.06, 0.281, -0.242, 0.27],
      [1.18, 0.234, -0.206, 0.232],
      [1.26, 0.169, -0.181, 0.197],
      [1.31, 0.092, -0.164, 0.164],
      [1.33, 0.033, -0.15, 0.142],
      [1.36, 0.014, -0.14, 0.127],
      [1.49, 0.006, -0.12, 0.104],
      [1.63, -0.003, -0.099, 0.075],
      [1.69, -0.019, -0.08, 0.045],
      [1.716, -0.046, -0.056, 0.008],
    ],
    ([x, top, bottom, width], u, v) => [x, (top + bottom + (top - bottom) * v) * 0.5, width * u],
    (_, v) => v,
    28
  );

  // Swept, falcate dorsal fin, with a concave trailing edge.
  loft(
    [
      [0.222, -0.08, 0.354, 0.095],
      [0.299, -0.095, 0.289, 0.079],
      [0.365, -0.105, 0.202, 0.06],
      [0.453, -0.13, 0.136, 0.043],
      [0.554, -0.201, 0.09, 0.024],
      [0.627, -0.279, 0.05, 0.014],
      [0.673, -0.346, 0.006, 0.004],
    ],
    ([y, x, chord, r], u, v) => [x + chord * u, y, r * v],
    () => 0.84
  );
  for (const side of [-1, 1]) {
    const wing = ([z, x, y, chord, r], u, v) => [x + chord * u, y - side * v * r, z * side];
    // Thin horizontal flukes diverge from a central V notch.
    loft(
      [
        [0, -1.466, -0.012, 0.128, 0.06],
        [0.11, -1.516, -0.019, 0.19, 0.053],
        [0.23, -1.56, -0.033, 0.17, 0.044],
        [0.38, -1.64, -0.044, 0.131, 0.03],
        [0.49, -1.726, -0.039, 0.077, 0.021],
        [0.575, -1.81, -0.018, 0.035, 0.01],
        [0.605, -1.85, 0.003, 0.005, 0.002],
      ],
      wing,
      () => 0.67
    );
    // The paired pectorals sweep back and down from behind the eyes.
    loft(
      [
        [0.183, 0.658, -0.13, 0.169, 0.077],
        [0.31, 0.58, -0.192, 0.173, 0.063],
        [0.42, 0.509, -0.267, 0.148, 0.048],
        [0.55, 0.407, -0.351, 0.119, 0.04],
        [0.642, 0.301, -0.408, 0.082, 0.024],
        [0.701, 0.201, -0.443, 0.039, 0.012],
        [0.714, 0.159, -0.454, 0.006, 0.004],
      ],
      wing,
      () => 0.35
    );
  }
  const geometry = new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('tone', new T.Float32BufferAttribute(tones, 1));
  geometry.computeVertexNormals();
  geometry.boundingSphere = new T.Sphere(new T.Vector3(), 2.45);
  return geometry;
}

export function dolphinMaterial(light, surface) {
  return new T.ShaderMaterial({
    uniforms: { ...light, flex: { value: new T.Vector3() } },
    vertexShader: `
      attribute float tone;
      uniform vec3 flex;
      varying vec3 P, N, local;
      varying float back;
      void main(){
        local=position;
        back=tone;
        vec3 p=position;
        float tail=max(0.,-.13-p.x), tip=max(0.,-1.29-p.x);
        // A travelling dorsoventral stroke. The flukes lag the peduncle.
        float bend=-flex.x*p.x*p.x+flex.y*tail*tail+flex.z*tip*tip;
        float slope=-2.*(flex.x*p.x+flex.y*tail+flex.z*tip);
        vec2 tangent=normalize(vec2(1.,slope));
        p.xy=vec2(p.x,bend)+vec2(-tangent.y,tangent.x)*p.y;
        vec3 n=vec3(mat2(tangent,vec2(-tangent.y,tangent.x))*normal.xy,normal.z);
        N=mat3(modelMatrix)*n;
        P=(modelMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
    fragmentShader: `
      uniform vec3 haze,zenith,sun,warm;
      uniform float waterY,night,origin,time;
      varying vec3 P, N, local;
      varying float back;
      ${surface}
      void main(){
        // The mirrored camera looks up through the surface. Clip the same
        // moving waterline in both passes, including during tail clearance.
        if(P.y<waterY+swell(P.xz).x)discard;
        vec3 n=normalize(N), v=normalize(cameraPosition-P), r=reflect(-v,n);
        float x=local.x;
        float saddle=back+.24*exp(-pow(abs(x-.26)*2.,2.))-.16*smoothstep(.55,1.3,x);
        vec3 flank=mix(vec3(.93,.95,.92),vec3(.46,.61,.68),smoothstep(-.62,-.09,saddle));
        vec3 skin=mix(flank,vec3(.135,.225,.285),smoothstep(-.08,.72,saddle));
        float lip=abs(local.y+.056+.026*(1.-smoothstep(1.14,1.44,x)));
        float eye=length((local.xy-vec2(1.044,-.024))*vec2(.83,1.));
        float marking=max((1.-smoothstep(.004,.012,lip))*smoothstep(1.08,1.22,x),
                          1.-smoothstep(.022,.031,eye));
        skin=mix(skin,vec3(.025,.034,.052),marking);
        float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
        float spec=max(0.,dot(r,sun));
        vec3 sky=mix(haze,zenith,smoothstep(.06,.68,r.y));
        vec3 bounce=vec3(.36,.45,.52)+.18*max(n.y,0.);
        vec3 color=skin*(bounce+warm*(.24+.56*max(dot(sun,n),0.)))*(1.-.45*night);
        color+=sky*(.16+.42*rim)*smoothstep(-.32,.19,r.y);
        color+=warm*.27*pow(1.-abs(r.y-.11)*.8,12.)*smoothstep(.2,.82,n.y);
        color+=warm*(.39*pow(spec,29.)+.76*pow(spec,151.));
        color+=vec3(.16,.21,.23)*rim*(.76+.24*night);
        gl_FragColor=vec4(color,1.);
      }`,
  });
}
