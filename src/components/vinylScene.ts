import * as THREE from 'three';
import { GrooveEnvelope, type VinylSource } from '../audio/grooveEnvelope';
import type { PresenceSnapshot } from '../river/scene';
import type { WaveInput } from './VinylPlayground';
import {
  createVinylDropDetector,
  createVinylWaveScheduler,
  STATION_TONES,
  USER_TONE,
  type WaveTone,
} from './vinylWaveScheduler';

// Measure distance to a touch ray in 3D. A ripple stays in the scene as the camera moves.
// The analytic slope bends the reflection and the silhouette together.
const surfaceVertex = /* glsl */ `
  uniform float t;
  uniform float flow;
  uniform vec3 bands;
  uniform vec4 sources[7];
  uniform vec4 rays[7];
  uniform vec3 tones[7];
  varying vec3 pos;
  varying vec3 N;
  varying vec4 wakeColor;
  float bell(float v) { return exp(-v*v); }
  float heightAt(vec2 p) {
    float x = p.x;
    float z = p.y + .28*x + .57*sin(.47*x + .53*flow);
    float ridge = bell((z - .35 + .84*sin(.46*flow))*.54);
    float farRidge = bell((z + 6.4 - 2.45*sin(.4*x + .34*flow))*.49);
    float sweep = .33*sin(.63*z + .53*flow) + .28*sin(.63*x - .36*flow);
    float ripple = sin(1.34*x - .9*z + .76*flow) + .64*sin(.78*z - .59*x + .44*flow);
    float bass = bands.x;
    return sweep + ridge * (1.0 + .68*sin(.85*x + .63*flow) + .82*bass)
      + farRidge * (1.34 + .69*cos(.8*x - .53*flow) + .71*bass)
      + (.105 + .135*bands.y)*ripple
      + .16*bass*sin(1.34*z - .49*x + 1.28*flow);
  }
  void main() {
    // Spend more vertices on the foreground, where the listener bends the grooves.
    vec2 q = position.xz;
    vec2 p = q * (vec2(.39,.48) + vec2(.61,.52) * q*q / vec2(1089.,1225.));
    float h = heightAt(p);
    vec2 d = vec2(.045, 0.);
    vec2 slope = vec2(heightAt(p+d)-heightAt(p-d),heightAt(p+d.yx)-heightAt(p-d.yx)) / .09;
    vec3 surface = vec3(p.x, h, p.y);
    float lift = 0.;
    vec3 grad = vec3(0.);
    float wakeTotal = 0.;
    vec3 wTint = vec3(0.);
    for(int i=0; i<7; i++) {
      float power = rays[i].w;
      if(power < .001) continue;
      vec3 delta = surface - sources[i].xyz;
      vec3 radial = delta - rays[i].xyz*dot(delta,rays[i].xyz);
      float r = sqrt(dot(radial,radial)+.016);
      if (i == 0) {
        float plume = power * exp(-1.32*r*r);
        lift += plume;
        grad -= 2.64*plume*radial;
        float wContrib = plume * .86;
        wakeTotal += wContrib;
        wTint += tones[i] * max(0., wContrib);
      } else {
        float age = sources[i].w;
        float phase = r - 2.26*age;
        float width = .73 + .24*age;
        float env = power * bell(phase / width) * exp(-1.04*age) * smoothstep(0.,.19,age);
        env *= 1. - smoothstep(9., 18., length(delta));
        float crest = cos(phase*3.47);
        lift += env*crest;
        grad -= env * (2.*phase*crest/(width*width)+3.47*sin(phase*3.47))*radial/r;
        float wContrib = env * (.68 + .46*crest);
        wakeTotal += wContrib;
        wTint += tones[i] * max(0., wContrib);
      }
    }
    wakeColor = vec4(wTint, wakeTotal);
    // Soft saturation bounds overlapping impulses even during rapid repeated taps.
    float limit = inversesqrt(1.+lift*lift);
    slope += (grad.xz + grad.y * slope) * limit*limit*limit;
    N = normalize(vec3(-slope.x,1.,-slope.y));
    pos = surface + vec3(0.,lift*limit,0.);
    gl_Position = projectionMatrix * viewMatrix * vec4(pos,1.);
  }
`;

// RGB is display-referred throughout this pass. Alpha carries focal distance into the lens pass.
const surfaceFragment = /* glsl */ `
  varying vec3 pos;
  varying vec3 N;
  uniform float t;
  uniform vec3 bands;
  varying vec4 wakeColor;
  uniform vec3 tint;
  float bell(float v){return exp(-v*v);}
  // Analytic low pass of a periodic profile. Each harmonic loses contrast before
  // its pitch drops below ~4 screen pixels, so distant grooves cannot beat against the pixel grid.
  float ridge(float phase, float footprint) {
    float v = phase*6.2831853;
    float a = 1.-smoothstep(.085,.29,footprint);
    float b = 1.-smoothstep(.045,.15,footprint);
    return a*.43*cos(v) + b*.18*cos(v*2.-.53) + b*b*.065*cos(v*3.-.96);
  }
  void main() {
    vec3 n = normalize(N);
    vec3 eye = normalize(cameraPosition-pos);
    float depth = distance(cameraPosition,pos);
    float grazing = pow(1.-clamp(dot(n,eye),0.,1.),3.);
    vec2 center = vec2(7.,-45.);
    float radius = length(pos.xz-center);
    float u = radius*4.85 + .043*sin(pos.x*2.7 + pos.z*.8 - t*.57);
    float footprint = max(fwidth(u),.0001);
    float cut = ridge(u,footprint);
    float micro = ridge(u*4.,footprint*4.);
    float band = .5+.5*cos(radius*1.27+.3*sin(pos.x*.8+t*.45));
    vec3 sky = vec3(.43,.58,.91);
    vec3 room = mix(sky,tint,smoothstep(-4.,2.,pos.x-cameraPosition.x+.28*pos.z));
    vec3 halfKey = normalize(eye + normalize(vec3(.44,.67,-1.)));
    vec3 halfFill = normalize(eye + normalize(vec3(-.69,.55,-1.)));
    float studio = pow(max(dot(halfKey,n),0.),26.);
    float softbox = pow(max(dot(halfFill,n),0.),42.);
    vec3 R = reflect(-eye,n);
    float strip = bell(10.*(R.y-.39)) * (.46 + .54*band);
    // A broad radial reflection breaks into soft strips along each crest.
    float fan = bell(4.*(R.x-.38+.085*pos.x));
    float spec = .54*studio + .35*softbox + .21*strip + .22*fan;
    float shine = .052 + .025*band + .19*grazing + spec*(.73+.25*bands.z);
    // Fine, curved highlights follow the cutting direction. Suppress them at grazing angles.
    float brush = sin(u*1.48 + 1.8*sin(u*.4) + .47*sin(pos.x - .42*t));
    shine *= 1. + .085*brush*(1.-smoothstep(.06,.18,footprint));
    vec3 color = vec3(.018,.017,.041) + room*shine;
    float brightness = (.106 + .20*band + .77*grazing + spec*.87);
    color += mix(room,vec3(.99,.97,1.),.14+studio*.36)*brightness*(cut + micro*.19);
    float glint = 1.-exp(-2.2*wakeColor.a);
    vec3 crestHue = wakeColor.a > 0.0005 ? wakeColor.rgb / wakeColor.a : vec3(.14,.83,1.);
    vec3 foam = mix(crestHue,vec3(.93,.84,1.),smoothstep(.62,1.,glint)*.45);
    color += foam*glint*(.29 + .27*spec + .18*cut + .095*bands.z);
    color += vec3(.23,.39,.61) * pow(grazing,2.) * (.15+.27*bands.y);
    vec3 haze = vec3(.057,.048,.118) + room*.062;
    color = mix(max(color,vec3(.01)), haze, smoothstep(13.,31.,depth));
    gl_FragColor = vec4(color, min(1.,depth/26.));
  }
`;

const lensFragment = /* glsl */ `
  varying vec2 uv0;
  uniform sampler2D frame;
  uniform vec2 pixel;
  uniform float focus;
  uniform float opacity;
  void main() {
    vec4 center = texture2D(frame,uv0);
    float depth = max(.01,center.a);
    float blur = min(5.5,abs(1./depth-1./focus)*.76);
    vec3 rgb = center.rgb*2.;
    float weight = 2.;
    vec2 v = vec2(.9,.43);
    for(int i=0;i<8;i++){
      vec4 tap = texture2D(frame, uv0+v*pixel*(.76+blur)*sqrt((float(i)+1.)*.125));
      float a = smoothstep(-.072,-.018,tap.a-depth);
      weight+=a;
      rgb+=tap.rgb*a;
      v=mat2(-.73737,.67549,-.67549,-.73737)*v;
    }
    vec2 xy=uv0-.5;
    vec3 c=rgb/weight;
    c*=1.-.59*dot(xy,xy);
    gl_FragColor=vec4(c,opacity);
  }
`;

export function createVinylScene(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42,1,.05,110);
  const buffer = new THREE.WebGLRenderTarget(1,1);
  const envelope = new GrooveEnvelope();
  const size = new THREE.Vector2();
  const tint = new THREE.Vector3();
  const nextTint = new THREE.Vector3();
  let station = '';
  const sources = Array.from({ length: 7 }, () => new THREE.Vector4(0, 0, 0, 0));
  const rays = Array.from({ length: 7 }, () => new THREE.Vector4(0, 0, 0, 0));
  const tones = Array.from({ length: 7 }, () => new THREE.Vector3(USER_TONE[0], USER_TONE[1], USER_TONE[2]));
  const scheduler = createVinylWaveScheduler();
  const dropDetector = createVinylDropDetector();
  const uniforms = {
    t: { value: 0 },
    flow: { value: 0 },
    sources: { value: sources },
    rays: { value: rays },
    tones: { value: tones },
    bands: { value: new THREE.Vector3() },
    tint: { value: tint },
    pixel: { value: new THREE.Vector2() },
    frame: { value: buffer.texture },
    focus: { value: .3 },
    opacity: { value: 0 },
  };
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `varying vec2 v; uniform vec3 tint;
      void main(){
        float sky = exp(-length((v-vec2(.65,.65))*vec2(4.,8.)));
        vec3 c = vec3(.024,.019,.058) + vec3(.116,.1,.2)*pow(1.-v.y,1.14) + tint*.165*sky;
        gl_FragColor=vec4(c,1.);
      }`,
  }));
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(66,46,360,320).rotateX(-Math.PI/2).translate(0,0,-12),
    new THREE.ShaderMaterial({ uniforms, vertexShader: surfaceVertex, fragmentShader: surfaceFragment })
  );
  surface.frustumCulled = false;
  scene.add(backdrop, surface);
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, transparent:true, depthTest:false, depthWrite:false,
    vertexShader:`varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader:lensFragment,
  }));
  lens.frustumCulled = false;
  const ray = new THREE.Raycaster();
  const cursor = new THREE.Vector2();
  const coord = new THREE.Vector2();
  const lastStroke = new THREE.Vector2();
  let elapsed = 0;
  let stillTime = 5;
  let hold = 0;
  let zoom = 0;
  let strokeTime = 0;

  function setRay(slot: number, x: number, y: number, amplitude: number, tone: WaveTone = USER_TONE) {
    coord.set(x, Math.min(.69, y));
    ray.setFromCamera(coord, camera);
    const { origin, direction } = ray.ray;
    sources[slot].set(origin.x, origin.y, origin.z, 0);
    rays[slot].set(direction.x, direction.y, direction.z, amplitude);
    tones[slot].set(tone[0], tone[1], tone[2]);
  }

  function syncSchedulerSlots() {
    for (const s of scheduler.getSlots()) {
      sources[s.slot].w = s.age;
      rays[s.slot].w = s.amplitude;
      tones[s.slot].set(s.tone[0], s.tone[1], s.tone[2]);
    }
  }

  function interact(input: WaveInput, dt: number) {
    strokeTime += dt;
    const strength = hold * .65 + .13 * Math.exp(-1.55 * stillTime);
    setRay(0, cursor.x, cursor.y, strength, USER_TONE);
    const distance = Math.hypot(input.x - lastStroke.x, input.y - lastStroke.y);
    const drag = input.held && strokeTime > .18 && distance > .115;
    const hover = input.motion && strokeTime > .26 && distance > .22;
    if (input.tap || input.release || drag || hover) {
      const strength = input.tap ? .49 : input.release ? .43 : drag ? .235 : .095;
      const wave = scheduler.emitUserWave(input.x, input.y, strength);
      setRay(wave.slot, wave.x, wave.y, wave.amplitude, wave.tone);
      lastStroke.set(input.x, input.y);
      strokeTime = 0;
    }
    input.tap = input.release = input.motion = 0;
  }
  return {
    async prepare() {
      const current = renderer.getRenderTarget();
      let surface: Promise<THREE.Object3D>;
      try {
        renderer.setRenderTarget(buffer);
        // Three starts compiling synchronously with the bound target, then polls the programs.
        surface = renderer.compileAsync(scene, camera);
      } finally {
        renderer.setRenderTarget(current);
      }
      await Promise.all([surface, renderer.compileAsync(lens, camera)]);
    },
    render(
      source: VinylSource,
      input: WaveInput,
      dt: number,
      mix: number,
      presence?: PresenceSnapshot | null
    ) {
      elapsed += dt;
      const t = elapsed;
      const bands = envelope.update(source,dt);
      uniforms.bands.value.fromArray(bands);
      uniforms.t.value = t;
      uniforms.flow.value += dt * (.55 + .72 * bands[0] + .38 * bands[1]);
      uniforms.opacity.value = mix;
      const transfer = station !== '' && station !== source.channelId;
      if (station !== source.channelId) {
        station = source.channelId;
        const stationColor = STATION_TONES[station] ?? STATION_TONES['ch-afterglow'];
        nextTint.set(stationColor[0], stationColor[1], stationColor[2]);
        if (!transfer) tint.copy(nextTint);
      }
      tint.lerp(nextTint, -Math.expm1(-dt * 2.4));
      renderer.getDrawingBufferSize(size);
      const scale = Math.min(1, Math.sqrt(1960000 / Math.max(1,size.x*size.y)));
      const w = Math.max(1,Math.floor(size.x*scale)), h = Math.max(1,Math.floor(size.y*scale));
      if (buffer.width !== w || buffer.height !== h) buffer.setSize(w, h);
      uniforms.pixel.value.set(1/w,1/h);
      camera.aspect=w/h;
      const surround = Math.min(camera.aspect, 1.9);
      const push = THREE.MathUtils.smootherstep(t, 0, 12);
      stillTime = input.motion || input.held ? 0 : stillTime + dt;
      const follow = Math.exp(-Math.max(0, stillTime - 1.2) * .75);
      coord.set(input.x * follow, input.y * follow);
      cursor.lerp(coord, -Math.expm1(-dt * (input.held ? 13 : 7)));
      hold = THREE.MathUtils.damp(hold, input.held ? 1 : 0, input.held ? 6 : 3.6, dt);
      zoom = THREE.MathUtils.damp(zoom, input.depth, 3.1, dt);
      const pan = surround * (.94 * Math.sin(t * .145) - .67 * push);
      const steer = cursor.x * Math.min(1, surround);
      camera.position.set(
        pan + .37 * steer,
        3.62 + .21 * Math.sin(t * .22) - .23 * hold - .13 * zoom,
        7.65 - 2.18 * push + .52 * Math.sin(t * .24) - .49 * hold - .63 * zoom
      );
      camera.lookAt(pan * .72 + 1.09 * steer, .47 + .44 * cursor.y, camera.position.z - 10.1);
      camera.rotateZ(.035 + .037 * Math.sin(t * .13) - .027 * steer);
      camera.fov = 43 - 6.5 * zoom - 1.2 * hold;
      camera.updateProjectionMatrix();
      uniforms.focus.value = (7.55 - 1.1 * hold - .6 * zoom) / 26;
      const audio = source.getActiveAudio();
      const playing = Boolean(audio && !audio.paused && !audio.muted && !audio.seeking && audio.readyState >= 3);
      if (transfer) {
        dropDetector.reset();
        if (mix <= .08) {
          scheduler.resetChannel(station);
          syncSchedulerSlots();
        }
      }
      if (mix > .08) {
        camera.updateMatrixWorld();
        scheduler.stepAges(dt);
        // Let the new station send one soft crest across the surface without resetting the camera.
        if (transfer) {
          const x = station === 'ch-main' ? -.56 : station === 'ch-deep' ? 0 : .56;
          const stationWave = scheduler.emitStationWave(station, x, -.13, .45);
          if (stationWave) {
            setRay(stationWave.slot, stationWave.x, stationWave.y, stationWave.amplitude, stationWave.tone);
          }
        }
        interact(input, dt);
        if (presence) {
          const presenceWave = scheduler.observePresence(presence, station);
          if (presenceWave) {
            setRay(presenceWave.slot, presenceWave.x, presenceWave.y, presenceWave.amplitude, presenceWave.tone);
          }
        }
        const stationTone = STATION_TONES[station] ?? STATION_TONES['ch-afterglow'];
        const dropWave = scheduler.observeDrop(dropDetector.sample(bands[0], bands[1], playing, dt), stationTone);
        if (dropWave) {
          setRay(dropWave.slot, dropWave.x, dropWave.y, dropWave.amplitude, dropWave.tone);
        }
        syncSchedulerSlots();
      }
      renderer.setRenderTarget(buffer);
      renderer.render(scene,camera);
      renderer.setRenderTarget(null);
      renderer.autoClear=false;
      renderer.render(lens, camera);
      renderer.autoClear=true;
    },
    rest() {
      elapsed = hold = zoom = strokeTime = uniforms.flow.value = 0;
      stillTime = 5;
      cursor.set(0, 0);
      lastStroke.set(0, 0);
      scheduler.reset();
      dropDetector.reset();
      for (const s of sources) s.set(0, 0, 0, 0);
      for (const r of rays) r.set(0, 0, 0, 0);
      for (const tone of tones) tone.set(USER_TONE[0], USER_TONE[1], USER_TONE[2]);
      envelope.reset();
      buffer.setSize(1,1);
    },
    dispose() {
      envelope.reset();
      buffer.dispose();
      for (const mesh of [surface, backdrop]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      lens.material.dispose();
      lens.geometry.dispose();
    },
  };
}
