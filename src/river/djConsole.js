import * as T from 'three';
import { jointVertex, parts, stageShade } from './djMesh.js';
import { armStart, channel, fingers, surface as y, wheel } from './djSet.js';

const { sin, cos, PI } = Math;
const black = 0x12141b,
  panel = 0x20232b,
  rim = 0x3f4350,
  steel = 0x98989e;
const cream = 0xf2eee5,
  amber = 0xffad43,
  ice = 0x58d6f4,
  lime = 0x78ed91;

// Screen printing is drawn once, in the same frame and units as the controls.
function legends() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.translate(1024, 1280);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#cccfd5';
  ctx.strokeStyle = '#888b98';
  ctx.lineWidth = 1.44;
  const label = (title, x, z, size = 0.008) => {
    ctx.font = '600 ' + Math.round(1600 * size) + 'px Arial';
    ctx.fillText(title, -1600 * x, -1600 * z);
  };
  const rect = (x, z, w, d) => ctx.fillRect(-1600 * (x + w / 2), -1600 * (z + d / 2), w * 1600, d * 1600);
  for (let i = 0; i < 4; i++) {
    const x = (2 * i - 3) * channel;
    label(['1', '2', '3', '4'][i], x, 0.661, 0.013);
    for (const [z, name] of [
      [0.617, 'TRIM'],
      [0.573, 'HI'],
      [0.533, 'MID'],
      [0.493, 'LOW'],
      [0.414, 'COLOR'],
    ]) {
      label(name, x, z + 0.019, 0.0066);
      for (let j = -5; j <= 5; j++) {
        const a = j * 0.45;
        rect(x + 0.017 * sin(a), z + 0.017 * cos(a), 0.0011, j ? 0.0011 : 0.003);
      }
    }
    label('CUE', x, 0.387, 0.006);
    for (let n = 0; n < 11; n++) {
      const z = 0.278 + 0.008 * n;
      rect(x - 0.019, z, n % 5 ? 0.005 : 0.009, 0.00083);
      if (!(n % 2)) label(String(n), x - 0.029, z, 0.0058);
    }
    label('A  THRU  B', x, 0.262, 0.006);
    ctx.strokeRect(-1600 * (x + 0.041), -1085, 131, 678);
  }
  for (const s of [-1, 1]) {
    const x = wheel * s;
    label('PLAYER   ' + (s > 0 ? 'A' : 'B'), x, 0.674, 0.011);
    label('CUE', s * 0.249, 0.34);
    label('PLAY / PAUSE', s * 0.249, 0.221, 0.007);
    label('TEMPO', s * 0.556, 0.519, 0.007);
    label('HOT CUE', s * 0.391, 0.283, 0.0075);
    for (let j = 0; j < 41; j++) rect(s * 0.575, 0.29 + j * 0.005, j % 5 ? 0.005 : 0.011, 0.00082);
    for (let j = 0; j < 4; j++) label('ABCD'[j], s * (0.347 + j * 0.049), 0.233);
    label('LOOP     IN      OUT', s * 0.26, 0.505, 0.0065);
    label('TRACK', s * 0.563, 0.596, 0.006);
    label('REVERSE', s * 0.252, 0.441, 0.0061);
    label('MASTER', s * 0.18, 0.658, 0.006);
    label(s > 0 ? 'PHONES' : 'BEAT FX', s * 0.181, 0.369, 0.006);
    for (let j = 0; j < 2; j++) {
      const meter = s * (0.166 + 0.018 * j);
      for (let n = 0; n < 14; n++) rect(meter - 0.008, 0.485 + n * 0.008, 0.002, 0.001);
    }
  }
  label('T O N I   V E C H E R', 0, 0.695, 0.009);
  for (let n = 0; n < 19; n++) rect((n - 9) * 0.007, 0.214, 0.00083, n % 3 ? 0.004 : 0.007);
  const texture = new T.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

function control(b, c) {
  b.at(c.joint);
  const x = 0,
    z = 0;
  if (c.type === 'level' || c.type === 'cross') {
    const across = c.type === 'cross';
    b.box(x, 0.014, z, across ? 0.019 : 0.037, 0.018, across ? 0.037 : 0.019, 0x353943, 0.23, 0.003);
    for (const s of [-1, 0, 1]) {
      const u = s * 0.006;
      b.box(
        across ? u : 0,
        0.023,
        z + (across ? 0 : u),
        across ? 0.0018 : 0.034,
        0.0013,
        across ? 0.034 : 0.0018,
        s ? black : cream,
        0.14
      );
    }
  } else if (c.type === 'filter' || c.type === 'gain') {
    b.dial(0, 0.014, 0, 0.013, 0.028, black, 0.09);
    b.dial(0, 0.029, 0, 0.0118, 0.006, rim, 0.22);
    b.box(0, 0.032, 0.007, 0.0026, 0.0015, 0.012, c.type === 'filter' ? ice : cream, 0.09);
    b.box(0, 0.025, 0.012, 0.002, 0.015, 0.002, cream, 0.08);
    for (let k = 0; k < 16; k++) {
      const a = (k * PI) / 8;
      b.box(0.013 * sin(a), 0.017, 0.013 * cos(a), 0.0018, 0.019, 0.001, 0x343338, 0.05, 0, [0, a, 0]);
    }
  } else if (c.type === 'jog') {
    b.dial(0, 0.014, 0, 0.113, 0.025, black, 0.32);
    b.ring(0, 0.026, 0, 0.108, 0.003, steel, 0.71, undefined, 1, 80);
    b.dial(0, 0.028, 0, 0.103, 0.007, 0x252731, 0.49);
    for (let i = 0; i < 40; i++) {
      const a = (i * PI) / 20;
      b.box(0.112 * cos(a), 0.016, 0.112 * sin(a), 0.004, 0.012, 0.009, rim, 0.31, 0, [0, -a, 0]);
    }
    for (const r of [0.059, 0.067, 0.072, 0.077, 0.082, 0.087, 0.092, 0.097])
      b.ring(0, 0.032, 0, r, 0.00052, 0x464750, 0.45);
    b.dial(0, 0.032, 0, 0.054, 0.0025, black, 0.06);
    b.ring(0, 0.034, 0, 0.05, 0.0014, c.x < 0 ? amber : ice, -2);
    b.box(0, 0.033, 0.085, 0.003, 0.001, 0.025, cream, -2);
    b.dial(0, 0.034, 0, 0.047, 0.001, 0x111520, -4);
  } else if (c.type === 'pad') {
    b.box(0, 0.003, 0, 0.038, 0.007, 0.026, amber, -7, 0.003);
  } else {
    b.dial(0, 0.004, 0, 0.021, 0.008, rim, 0.24);
    b.ring(0, 0.008, 0, 0.019, 0.002, c.type === 'play' ? lime : amber, c.type === 'play' ? -5 : -6);
    b.dial(0, 0.008, 0, 0.014, 0.001, black, 0.04);
    if (c.type === 'play') {
      b.line(
        [
          [0.004, 0.009, -0.006],
          [-0.006, 0.009, 0],
          [0.004, 0.009, 0.006],
          [0.004, 0.009, -0.006],
        ],
        0.001,
        cream,
        -2,
        6
      );
    } else for (const z of [-0.004, 0, 0.004]) b.box(0, 0.009, z, 0.012, 0.001, 0.001, cream, 0.1);
  }
}

function equipment(controls) {
  const b = parts();
  for (const [x, w] of [
    [0, 0.416],
    [wheel, 0.393],
    [-wheel, 0.393],
  ]) {
    b.box(x, y - 0.05, 0.45, w, 0.081, 0.529, black, 0.24, 0.009);
    b.box(x, y - 0.004, 0.45, w - 0.005, 0.008, 0.527, panel, -1);
    b.box(x, y - 0.044, 0.716, w - 0.02, 0.044, 0.002, 0x0b0d12, 0.12);
    for (let i = 0; i < 7; i++) {
      const col = x + (i - 3) * 0.042;
      b.dial(col, y - 0.044, 0.72, 0.012, 0.012, rim, 0.37, [PI / 2]);
      b.dial(col, y - 0.044, 0.727, 0.008, 0.003, black, 0.08, [PI / 2]);
    }
    b.box(x - 0.24, y - 0.089, 0.868, 0.127, 0.005, 0.043, black, 0.19, 0.002);
    for (let j = -1; j <= 1; j++) {
      const col = x + j * 0.042;
      b.dial(col, y - 0.044, 0.734, 0.01, 0.028, black, 0.14, [PI / 2]);
      b.line(
        [
          [col, y - 0.044, 0.74],
          [col, y - 0.047, 0.783],
          [col - 0.045, y - 0.086, 0.823],
          [col - 0.185, y - 0.086, 0.825],
          [col - 0.24, y - 0.087, 0.866],
          [col - 0.24, y - 0.099, 0.874],
        ],
        0.0048,
        0x10131c,
        0.18
      );
    }
  }
  for (let i = 0; i < 4; i++) {
    const x = (2 * i - 3) * channel;
    b.box(x, y + 0.001, 0.32, 0.005, 0.002, 0.09, 0x050709);
    for (const z of [0.617, 0.573, 0.533, 0.493, 0.414]) {
      b.dial(x, y + 0.001, z, 0.015, 0.002, 0x06080c, 0.24);
      if ((i === 1 || i === 2) && (z === 0.493 || z === 0.414)) continue;
      b.dial(x, y + 0.013, z, 0.0118, 0.026, 0x12131a, 0.16);
      b.dial(x, y + 0.026, z, 0.0105, 0.002, rim, 0.23);
      b.box(x, y + 0.028, z + 0.006, 0.002, 0.001, 0.01, z === 0.414 ? ice : cream, 0.2);
    }
    b.box(x, y + 0.004, 0.373, 0.028, 0.008, 0.013, i === 2 ? amber : black, i === 2 ? -2 : 0.3);
    b.box(x, y + 0.003, 0.272, 0.017, 0.007, 0.006, steel, 0.18);
    if (i === 0 || i === 3) b.box(x, y + 0.014, 0.333, 0.032, 0.02, 0.017, rim, 0.21);
    for (let j = 0; j < 12; j++)
      b.box(x + 0.024, y + 0.002, 0.406 + 0.013 * j, 0.005, 0.002, 0.008, cream, -3);
  }
  b.box(0, y + 0.001, 0.231, 0.128, 0.002, 0.005, 0x07080c);
  for (const s of [-1, 1]) {
    const x = wheel * s;
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 14; j++)
        b.box(s * (0.166 + 0.018 * i), y + 0.002, 0.485 + j * 0.008, 0.012, 0.003, 0.0056, cream, -3);
    for (let j = 0; j < 5; j++) {
      b.dial(0.181 * s, y + 0.013, 0.256 + j * 0.041, 0.014, 0.026, black, 0.16);
      b.box(0.181 * s, y + 0.027, 0.262 + j * 0.041, 0.002, 0.002, 0.013, cream, 0.1);
    }
    b.ring(0.181 * s, y + 0.025, 0.256, 0.014, 0.002, ice, -2);
    b.box(x, y + 0.025, 0.607, 0.263, 0.102, 0.018, black, 0.26, 0.004, [1.27, 0, 0]);
    b.box(x, y + 0.036, 0.604, 0.251, 0.091, 0.004, black, -8, 0, [1.27, 0, 0]);
    b.box(x, y + 0.012, 0.552, 0.25, 0.018, 0.012, rim, 0.22);
    b.dial(s * 0.562, y + 0.023, 0.629, 0.023, 0.042, rim, 0.48);
    b.dial(s * 0.562, y + 0.046, 0.629, 0.02, 0.004, black, 0.16);
    b.ring(s * 0.562, y + 0.046, 0.629, 0.019, 0.0016, steel, 0.7);
    b.box(0.556 * s, y + 0.001, 0.392, 0.005, 0.002, 0.215, black, 0.04);
    b.box(0.556 * s, y + 0.014, 0.372 + s * 0.04, 0.028, 0.02, 0.017, rim, 0.36);
    b.box(0.556 * s, y + 0.025, 0.372 + s * 0.04, 0.027, 0.001, 0.002, cream, 0.09);
    b.ring(x, y + 0.004, 0.397, 0.116, 0.0025, s > 0 ? ice : amber, -2, undefined, 1, 64);
    for (let i = 0; i < 4; i++) {
      if (s > 0 && !i) continue;
      b.box(
        s * (0.347 + i * 0.049),
        y + 0.004,
        0.256,
        0.038,
        0.008,
        0.026,
        [0xef6c35, 0x40b5e3, 0xbf79f7, 0x63d5c7][i],
        -2
      );
    }
    for (let j = 0; j < 4; j++) {
      b.dial(0.25 * s, y + 0.006, 0.355 + j * 0.036, 0.013, 0.012, rim, 0.12);
      b.ring(
        0.25 * s,
        y + 0.012,
        0.355 + j * 0.036,
        0.011,
        0.0014,
        j < 2 ? ice : amber,
        -2,
        undefined,
        1,
        16
      );
    }
    for (let i = 0; i < 6; i++)
      b.box(
        s * (0.269 + i * 0.044),
        y + 0.007,
        0.533,
        0.034,
        0.014,
        0.016,
        i === 2 ? amber : rim,
        i === 2 ? -2 : 0.22
      );
    b.box(s * 0.252, y + 0.008, 0.649, 0.041, 0.016, 0.026, black, 0.17);
    b.box(s * 0.252, y + 0.017, 0.649, 0.022, 0.002, 0.01, steel, 0.33);
    // Nearfield monitors outside the working area.
    const speaker = 0.956 * s;
    b.box(speaker, y + 0.117, 0.56, 0.241, 0.413, 0.264, black, 0.19, 0.015);
    for (const z of [0.426, 0.694]) {
      for (const [dy, r] of [
        [0.055, 0.084],
        [0.231, 0.04],
      ]) {
        const rot = [PI / 2];
        b.dial(speaker, y + dy, z, r, 0.012, 0x323441, 0.18, rot);
        b.ring(speaker, y + dy, z, r * 0.89, 0.007, 0x14141a, 0.31, []);
        b.dial(speaker, y + dy, z, 0.58 * r, 0.014, 0x161820, 0.09, rot);
        b.ball(speaker, y + dy, z, 0.36 * r, 0.36 * r, 0.21 * r, 0x434655, 0.47);
      }
      b.box(speaker, y - 0.054, z, 0.027, 0.004, 0.004, ice, -2);
    }
  }
  controls.forEach((c) => control(b, c));
  return b.geometry();
}

export function consoleMesh(shared, motion) {
  const map = legends();
  const waveData = new Uint8Array(64 * 4);
  const waveTex = new T.DataTexture(waveData, 64, 1, T.RGBAFormat);
  waveTex.minFilter = waveTex.magFilter = T.LinearFilter;
  waveTex.wrapS = waveTex.wrapT = T.ClampToEdgeWrapping;
  waveTex.generateMipmaps = false;
  waveTex.needsUpdate = true;
  const ring = new Uint8Array(64 * 4);
  let lastClock = null,
    activeVal = 0,
    trackSpin = 0,
    ringAccum = 0;
  const palms = [new T.Vector3(), new T.Vector3()];
  const pads = Array.from({ length: 6 }, () => new T.Vector3());
  const digits = [0, 1, 4];
  const lit = new T.Vector4();
  const meters = new T.Vector4();
  const master = new T.Vector2();
  const material = new T.ShaderMaterial({
    uniforms: {
      ...shared,
      pose: { value: motion.desk },
      palms: { value: palms },
      pads: { value: pads },
      ink: { value: map },
      waveTex: { value: waveTex },
      lit: { value: lit },
      beat: { value: 0 },
      bands: { value: new T.Vector3() },
      deckActive: { value: 0 },
      trackPos: { value: 0 },
      trackSpin: { value: 0 },
      meters: { value: meters },
      master: { value: master },
    },
    side: T.DoubleSide,
    vertexShader: jointVertex,
    fragmentShader: `${stageShade}
      uniform vec3 palms[2], pads[6], bands;
      uniform sampler2D ink, waveTex;
      uniform vec4 lit, meters;
      uniform vec2 master;
      uniform float beat, deckActive, trackPos, trackSpin;
      void main(){
        vec3 c=lightPart(paint,normalV,clamp(spec,0.,1.));
        float boost=.74+.25*energy+.22*pow(max(0.,cos(beat*6.2832)),5.);
        float x=abs(point.x);
        if(spec< -7.5) {
          vec2 uv=vec2(1.-coord.x,coord.y);
          vec4 w=texture2D(waveTex,vec2(uv.x,0.5));
          float envH=max(max(w.r,w.g*.9),w.b*.8);
          vec3 waveCol=w.r*vec3(1.,.45,.14)+w.g*vec3(.98,.78,.28)+w.b*vec3(.16,.82,1.);
          waveCol/=max(.35,w.r+w.g+w.b);
          vec3 bg=vec3(.018,.036,.062)+vec3(.012,.026,.04)*step(.92,fract(uv.x*16.));
          c=bg+waveCol*step(abs(uv.y-.49),.012+.36*envH)*deckActive*(.55+.55*envH);
          c+=vec3(.92,.36,.09)*step(abs(uv.x-.43),.005)*(.22+.78*deckActive);
          c+=vec3(.85,.9,1.)*.48*w.a*step(.78,uv.y)*deckActive;
          c+=vec3(.14,.74,.95)*(.18+.55*deckActive)*step(uv.y,.067)*step(uv.x,trackPos);
        } else if(spec< -4.5) {
          float power=spec< -6.5?lit.w:spec< -5.5?(point.x<0.?lit.x:lit.z):lit.y;
          c=paint*(.48+.92*power);
        } else if(spec< -3.5) {
          vec2 d=point.xz-vec2(sign(point.x)*.413,.397);
          float angle=atan(d.x,d.y)-trackSpin;
          c=vec3(.016,.036,.055)+vec3(.99,.74,.36)*step(.984,cos(angle))*step(.021,length(d))*(.25+.75*deckActive);
          c+=vec3(.22,.75,.9)*step(abs(length(d)-.019),.002)*mix(.22,boost,deckActive);
        } else if(spec< -2.5) {
          float chIdx=clamp(floor((point.x+.164)/.082),0.,3.);
          float chLevel=chIdx<.5?meters.x:chIdx<1.5?meters.y:chIdx<2.5?meters.z:meters.w;
          float mLevel=point.x<0.?master.x:master.y;
          float h=x<.155?(point.z-.404)/.155:(point.z-.483)/.113;
          float level=x<.155?chLevel:mLevel;
          c=(h>.87?vec3(1.,.19,.07):h>.68?vec3(1.,.69,.13):vec3(.27,1.,.61))*mix(.04,.12+.92*step(h,level),deckActive);
        } else if(spec< -1.5) c=paint*mix(.42,boost,deckActive);
        else if(spec<-.5 && normalV.y>.8){
          vec4 text=texture2D(ink,vec2(.5-point.x/1.28,(point.z-.16)/.64));
          c=mix(c,text.rgb,.86*text.a);
        }
        for(int i=0;i<2;i++){
          vec2 d=point.xz-palms[i].xz;
          float shadow=exp(-dot(d,d)*152.)*(1.-smoothstep(.055,.25,palms[i].y-point.y));
          c*=1.-.56*shadow;
          if(dot(d,d)<.036 && shadow>.002){
            for(int j=0;j<3;j++){
              vec3 pad=pads[3*i+j]-point;
              float height=max(.0,pad.y);
              float size=.012+.34*height;
              c*=1.-.54*exp(-dot(pad.xz,pad.xz)/(size*size))*(1.-smoothstep(.006,.078,height));
            }
          }
        }
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const mesh = new T.Mesh(equipment(motion.controls), material);
  mesh.name = 'Two players and four channel mixer';
  mesh.geometry.boundingSphere = new T.Sphere(new T.Vector3(0, 1.14, 0.48), 1.32);
  return {
    mesh,
    update(radio, beat) {
      const clock = shared.clock?.value;
      let dt = 1 / 60;
      if (Number.isFinite(clock)) {
        if (lastClock !== null && clock > lastClock) dt = Math.min(0.1, clock - lastClock);
        lastClock = clock;
      }
      const c = motion.controls;
      lit.set(c[3].press, c[11].press, c[10].press, c[13].press);
      material.uniforms.beat.value = beat;
      const b0 = radio.bass ?? 0,
        m0 = radio.mid ?? 0,
        t0 = radio.top ?? 0;
      material.uniforms.bands.value.set(b0, m0, t0);

      const music = radio.music;
      const playing = Boolean(radio.playing || music?.playing);
      activeVal += ((playing ? 1 : 0) - activeVal) * (1 - Math.exp(-dt * (playing ? 12 : 8)));
      if (!playing && activeVal < 0.002) activeVal = 0;
      material.uniforms.deckActive.value = activeVal;

      if (playing && music?.progress !== undefined) {
        material.uniforms.trackPos.value = T.MathUtils.clamp(music.progress, 0, 1);
      }
      trackSpin += dt * 3.49 * activeVal;
      material.uniforms.trackSpin.value = trackSpin;

      const beatHz = radio.beatHz > 0 ? radio.beatHz : 2;
      if (playing) {
        const data = music?.data;
        const count = data ? Math.floor(data.length / 3) : 0;
        if (count > 0) {
          const nextData = music.nextData && music.nextData !== data ? music.nextData : null;
          const nextCount = nextData ? Math.floor(nextData.length / 3) : 0;
          const localTime = music.localTime ?? 0;
          for (let i = 0; i < 64; i++) {
            const u = (i + 0.5) / 64;
            const offset = u <= 0.43 ? (u / 0.43 - 1) * 2.8 : ((u - 0.43) / 0.57) * 2.0;
            const idx = Math.round((localTime + offset) * 25);
            let r = 0,
              g = 0,
              bl = 0;
            if (idx >= 0 && idx < count) {
              const k = idx * 3;
              r = data[k];
              g = data[k + 1];
              bl = data[k + 2];
            } else if (nextData && idx >= count && idx - count < nextCount) {
              const k = (idx - count) * 3;
              r = nextData[k];
              g = nextData[k + 1];
              bl = nextData[k + 2];
            }
            const bPos = beat + offset * beatHz;
            const frac = bPos - Math.floor(bPos);
            const tick = frac < 0.08 || frac > 0.92 ? (Math.floor(bPos + 0.08) % 4 === 0 ? 255 : 150) : 0;
            const o = i * 4;
            waveData[o] = r;
            waveData[o + 1] = g;
            waveData[o + 2] = bl;
            waveData[o + 3] = tick;
          }
        } else {
          ringAccum += dt;
          if (ringAccum >= 0.04) {
            ringAccum %= 0.04;
            ring.copyWithin(0, 4);
            const frac = beat - Math.floor(beat);
            const tick = frac < 0.12 ? (Math.floor(beat) % 4 === 0 ? 255 : 150) : 0;
            ring[63 * 4] = Math.round(T.MathUtils.clamp(b0, 0, 1) * 255);
            ring[63 * 4 + 1] = Math.round(T.MathUtils.clamp(m0, 0, 1) * 255);
            ring[63 * 4 + 2] = Math.round(T.MathUtils.clamp(t0, 0, 1) * 255);
            ring[63 * 4 + 3] = tick;
          }
          waveData.set(ring);
        }
      } else {
        const decay = Math.exp(-dt * 6);
        for (let i = 0; i < waveData.length; i++) waveData[i] = Math.floor(waveData[i] * decay);
      }
      waveTex.needsUpdate = true;

      const faderL = T.MathUtils.clamp((c[2].position.z - 0.29) / 0.06, 0.2, 1);
      const faderR = T.MathUtils.clamp((c[9].position.z - 0.29) / 0.06, 0.2, 1);
      const xfade = T.MathUtils.clamp((c[14].position.x + 0.04) / 0.08, 0, 1);
      const gainL = faderL * (1 - 0.35 * xfade);
      const gainR = faderR * (0.65 + 0.35 * xfade);
      const baseEnergy = T.MathUtils.clamp(0.48 * b0 + 0.34 * m0 + 0.18 * t0, 0, 1);
      meters.set(
        0.12 * baseEnergy * activeVal,
        Math.min(1, (0.58 * b0 + 0.3 * m0 + 0.14 * t0) * gainL) * activeVal,
        Math.min(1, (0.44 * b0 + 0.36 * m0 + 0.24 * t0) * gainR) * activeVal,
        0.16 * (0.3 * b0 + 0.7 * m0) * activeVal
      );
      const pulse = Math.max(0, cos(beat * 6.2832)) ** 2 * 0.08;
      master.set(
        Math.min(1, (0.52 * b0 + 0.32 * m0 + 0.18 * t0 + pulse * b0)) * activeVal,
        Math.min(1, (0.48 * b0 + 0.35 * m0 + 0.21 * t0 + pulse * m0)) * activeVal
      );

      for (let j = 0; j < 2; j++) {
        const hand = motion.hands[j], first = armStart(hand.side);
        palms[j].set(0, -0.006, 0.069).applyMatrix4(motion.poses[first + 2]);
        for (let k = 0; k < 3; k++) {
          const d = digits[k];
          pads[3 * j + k].set(0, 0, fingers[d][2]).applyMatrix4(motion.poses[first + 5 + 3 * d]);
        }
      }
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
      waveTex.dispose();
      map?.dispose();
    },
  };
}
