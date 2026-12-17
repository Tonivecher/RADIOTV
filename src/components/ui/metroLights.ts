import * as THREE from 'three';
import { getReactiveAudioEnergy } from '../../audio/reactiveTelemetry';

// The same folded surface carries both the bright filaments and their softer reflection.
const ribbonVertex = `
  uniform float seconds, travel, energy, aspect, layer;
  uniform vec2 pointer;
  varying vec2 coord;
  varying float edge, luster;
  void main() {
    float x = position.x;
    float v = position.y;
    float s = abs(x);
    float t = seconds * .52 + travel * 3.8;
    float side = smoothstep(.07,.82,s);
    float bend = sin(x*4.8 + v*1.35 + t + layer*.85);
    float phase = x*7.7 - t*1.3 + v*1.7 + layer;
    float curl = cos(phase + .45*bend);
    float z = side * (.052*curl + v*.073) + travel*.33;
    float height = mix(.72,1.05,smoothstep(.45,1.7,aspect));
    float crest = .135*bend + .081*curl + v*.10 + .044*sin(x*12. - v*2. + t);
    float dx = x - pointer.x;
    float touch = exp(-dx*dx*6.) * pointer.y;
    float y = -.218 + .018*sin(x*8. + t) + side*.10
      + (.16+.84*side) * crest * height * (1. + energy*.42)
      + touch*.105 - layer*.065 + .155*travel;
    gl_Position = vec4(x + pointer.x*.038*side, y, 0., 1.-z);
    edge = side;
    coord = uv;
    luster = .5+.5*cos(phase - .6*bend + v*2.);
  }
`;

const ribbonFragment = `
  uniform float seconds, travel, layer, energy, strands;
  varying vec2 coord;
  varying float edge, luster;
  void main() {
    float v = coord.y;
    float n = v*strands;
    // Keep fine lines stable at grazing angles and with low-res frame buffers.
    float pixel = max(.001, fwidth(n));
    float distancePx = abs(fract(n+.5)-.5)/pixel;
    float wire = (1.-smoothstep(.0,.95,distancePx)) * (1.-smoothstep(.38,1.05,pixel));
    float envelope = smoothstep(.0,.24,v)*smoothstep(.0,.36,1.-v);
    float flow = sin(17.*coord.x - seconds*1.15 + 3.*v + travel*5.);
    float highlights = pow(.5+.5*flow,5.);
    vec3 cool = mix(vec3(.26,.41,1.),vec3(.69,.58,1.),v);
    vec3 warm = mix(vec3(.99,.33,.13),vec3(1.,.80,.48),v);
    vec3 color = mix(cool,warm,smoothstep(.30,.73,coord.x + .05*v));
    color = mix(color, vec3(1.,.92,.85), .38*luster*luster);
    float intensity = (.30+.70*edge)*(.68+.32*luster + .38*highlights + energy*.21);
    float glow = .095 + .08*highlights + .092*luster*luster;
    gl_FragColor = vec4(color*(glow + wire*.68)*intensity*envelope*(1.-layer*.62),1.);
  }
`;

// Passing lights are projected onto the glass, using the cover crop of the original film.
const reflectionFragment = `
  varying vec2 coord;
  uniform float aspect, seconds, travel;
  uniform vec2 pointer;
  void main() {
    vec2 p = (coord-.5)*vec2(min(1.,aspect*.5625),min(1.,1.77778/aspect));
    float x = p.x + pointer.x*.009;
    float v = p.y;
    float glass = smoothstep(.0,.02,abs(x)-.033) * smoothstep(.0,.02,.157-abs(x))
                + smoothstep(.0,.022,abs(x)-.296);
    glass *= smoothstep(-.18,-.07,v)*smoothstep(-.40,-.22,-v);
    float phase = fract(.137*seconds - .18*travel + .38)*1.62-.81;
    float beam = exp(-pow(abs((x-phase)*6.),2.));
    float streak = exp(-abs((x-phase)*47.));
    vec3 light = mix(vec3(.34,.52,1.), vec3(1.,.60,.26), smoothstep(-.22,.19,x));
    vec3 c = light * (beam*.235 + streak*.10) * (.135+glass) * exp(-abs(v-.13)*5.);
    float glint = exp(-abs(v-.08)*38.) * exp(-abs(x-phase)*5.5);
    c += light * glint * (.05+.36*glass);
    gl_FragColor = vec4(c,1.);
  }
`;

export function createMetroLights(canvas: HTMLCanvasElement, host: HTMLElement) {
  let renderer: THREE.WebGLRenderer;
  try {
    const context = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!context) return;
    renderer = new THREE.WebGLRenderer({ canvas, context });
  } catch {
    // The film, scrubbing and all controls work independently of the light pass.
    return;
  }
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const point = new THREE.Vector2();
  const uniforms = {
    seconds: { value: 0 }, pointer: { value: new THREE.Vector2() },
    travel: { value: 0 }, aspect: { value: 1 }, energy: { value: 0 }, strands: { value: 28 },
  };
  const makeLayer = (geometry: THREE.PlaneGeometry, vertexShader: string, fragmentShader: string, layer: number) => {
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: { ...uniforms, layer: { value: layer } },
      transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    material.forceSinglePass = true;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const pane = makeLayer(new THREE.PlaneGeometry(2, 2),
    'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}', reflectionFragment, 0);
  const surface = new THREE.PlaneGeometry(2.8, 2, 180, 48);
  const silk = makeLayer(surface, ribbonVertex, ribbonFragment, 0);
  const reflection = makeLayer(surface, ribbonVertex, ribbonFragment, 1);
  // Sparse specks follow the ribbon, slightly out of focus on either side of the glass.
  const seeds = new Float32Array(250 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = (Math.sin(i * 43.873) * 124.3) % 1;
  const sparks = new THREE.BufferGeometry();
  sparks.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const flecks = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform float seconds, travel, aspect;
      uniform vec2 pointer;
      varying vec3 tint;
      void main() {
        float t = seconds*.33;
        float z = position.z;
        float x = position.x*1.14+.042*cos(t+z*7.) + pointer.x*.023;
        float y = -.176 + position.y*(.22+.13*z) + sin(x*5.+t+z*.4)*.117 + .06*cos(t+z*8.);
        float focus = .5+.5*sin(z*23.+t);
        gl_Position = vec4(x,y+.13*travel,0.,1.-travel*.46);
        gl_PointSize = (2.6+11.*pow(abs(z),10.))*(.84+.16*focus);
        tint = mix(vec3(.58,.68,1.),vec3(1.,.71,.32),smoothstep(-.4,.42,x))
          * (.18+.42*focus) * smoothstep(.08,.72,abs(x));
      }`,
    fragmentShader: `
      varying vec3 tint;
      void main() {
        vec2 p = gl_PointCoord-.5;
        gl_FragColor = vec4(tint * exp(-dot(p,p)*17.),1.);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  });
  const dust = new THREE.Points(sparks, flecks);
  dust.frustumCulled = false;
  scene.add(dust);
  let progress = 0;
  let previous = 0;
  let raf = 0;
  let paused = false;
  function paint(now: number) {
    raf = 0;
    const dt = paused || !previous ? 0 : Math.min(.06, (now - previous) / 1000);
    previous = now;
    uniforms.seconds.value += dt;
    uniforms.pointer.value.lerp(point, 1 - Math.exp(-dt * 4.3));
    uniforms.energy.value += (getReactiveAudioEnergy(now / 1000).level - uniforms.energy.value) * (1 - Math.exp(-dt * 6));
    uniforms.travel.value = progress;
    renderer.render(scene, camera);
    if (!document.hidden && !paused && progress < .72) raf = requestAnimationFrame(paint);
  }
  function wake() {
    if (!raf && !document.hidden) raf = requestAnimationFrame(paint);
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.65, Math.sqrt(2300000 / Math.max(1,w*h)));
    renderer.setSize(Math.max(1, w*dpr), Math.max(1, h*dpr), false);
    uniforms.aspect.value = w / Math.max(1,h);
    uniforms.strands.value = Math.min(34,Math.max(14,Math.round(h * dpr / 27)));
    wake();
  }
  function aim(e: PointerEvent) {
    point.set((2 * e.clientX / host.clientWidth - 1), 1 - 2 * e.clientY / host.clientHeight);
  }
  function center() { point.set(0,0); }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  host.addEventListener('pointermove', aim, { passive: true });
  host.addEventListener('pointerleave', center);
  document.addEventListener('visibilitychange', wake);
  resize();
  return {
    setProgress(value: number) {
      progress = value;
      canvas.style.opacity = String(1 - THREE.MathUtils.smoothstep(value, .08, .72));
      if (value < .72) wake();
    },
    pause(value: boolean) {
      paused = value;
      previous = 0;
      wake();
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      host.removeEventListener('pointermove', aim);
      host.removeEventListener('pointerleave', center);
      document.removeEventListener('visibilitychange', wake);
      sparks.dispose();
      flecks.dispose();
      pane.geometry.dispose();
      surface.dispose();
      for (const mesh of [pane, silk, reflection]) mesh.material.dispose();
      renderer.dispose();
    },
  };
}
