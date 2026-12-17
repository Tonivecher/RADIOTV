import * as THREE from 'three';

// A double-sided annulus in the turntable's own coordinate system. Its inner
// edge moves with the bass. The outer, finer ripples follow the upper bands.
export function createRecordHalo() {
  const uniforms = {
    time: { value: 0 },
    pulse: { value: new THREE.Vector3() },
    tint: { value: new THREE.Color('#ffc08d') },
    presence: { value: 1 },
  };
  const bend = `
    uniform float time;
    uniform vec3 pulse;
    vec3 orbit(float angle, float v, float depth) {
      float t = time*.52;
      float radius = 1.07 + v * (.49 + .11*pulse.y);
      float crest = sin(angle*3. + t*1.17 + v*2.9)
        + .43*cos(angle*5. - t*1.43 - 3.1*v)
        + .18*sin(angle*11. + t*1.2 + 5.*v) * pulse.z;
      float back = smoothstep(-.7, .8, -sin(angle));
      float ripple = sin(6.*angle + 5.*v - time*.8);
      radius += .035*crest + pulse.x*.044 + .016*ripple;
      float y = -.16 + back*.39 + v*.045 + (.095 + v*.06 + pulse.x*.083) * crest;
      return vec3(cos(angle)*radius, y+depth, sin(angle)*radius);
    }
  `;
  // Preserve the transparent sky when the filaments overlap in projection.
  const lightBlend = {
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  } as const;
  const vertexShader = bend + `
    varying vec2 coord;
    void main() {
      coord = uv;
      vec3 p = orbit(uv.x*6.2831853, uv.y, 0.);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
    }
  `;
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, ...lightBlend, toneMapped: false,
    fragmentShader: `
      varying vec2 coord;
      uniform float time, presence;
      uniform vec3 tint, pulse;
      void main() {
        float a = coord.x*6.2831853;
        float v = coord.y;
        float f = v*25.;
        float footprint = max(fwidth(f), .002);
        float d = abs(fract(f+.5)-.5)/footprint;
        float threads = (1.-smoothstep(.0,1.08,d))*(1.-smoothstep(.37,.95,footprint));
        float ridges = pow(.5+.5*cos(a*3. + v*3. - time*.56),3.);
        float sweep = pow(.5+.5*cos(a*2. - time*.65 + v*1.2),8.);
        float edge = smoothstep(0.,.16,v) * (1.-smoothstep(.55,1.,v));
        float front = smoothstep(-.4,.74,sin(a));
        vec3 amber = mix(sqrt(tint),vec3(1.,.85,.61),.38);
        vec3 iris = mix(vec3(.35,.47,1.),vec3(.86,.74,1.),v);
        vec3 color = mix(iris,amber,.5+.48*cos(a-.2+v*1.1));
        color = mix(color,vec3(1.,.94,.83),sweep*.49);
        float strength = (.58 + ridges*.34 + sweep*.58 + pulse.y*.3) * (1.-front*.38);
        float emission = .068 + .08*ridges + threads*.59 + .16*sweep;
        gl_FragColor = vec4(color*strength, emission*edge*presence);
      }
    `,
  });
  material.forceSinglePass = true;
  const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(1,1,352,40), material);
  ribbon.frustumCulled = false;

  const geometry = new THREE.BufferGeometry();
  const seeds = new Float32Array(420*3);
  for (let i=0; i<seeds.length; i++) {
    const n = Math.sin(i*37.59)*4879.31;
    seeds[i] = n - Math.floor(n);
  }
  geometry.setAttribute('position',new THREE.BufferAttribute(seeds,3));
  const flecks = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, ...lightBlend,
    vertexShader: bend + `
      varying float glint;
      varying float warmth;
      void main(){
        float a = position.x*6.2831853 + time*.108;
        vec3 p = orbit(a, position.y, (position.z-.5)*.51);
        p.xz *= 1. + position.z*.16;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
        glint = .5+.5*cos(a*5.+position.z*45. + time*.89);
        warmth = .5+.5*cos(a);
        gl_PointSize = 1.6 + glint*2.4 + 5.*pow(position.z,14.);
      }
    `,
    fragmentShader: `
      varying float glint, warmth;
      uniform float presence;
      uniform vec3 tint;
      void main(){
        vec2 uv = gl_PointCoord-.5;
        vec3 color = mix(vec3(.64,.69,1.), sqrt(tint), warmth);
        gl_FragColor = vec4(color,exp(-dot(uv,uv)*19.) * (.045+.54*glint) * presence);
      }
    `,
  }));
  flecks.frustumCulled = false;
  ribbon.add(flecks);
  return { ribbon, uniforms };
}
