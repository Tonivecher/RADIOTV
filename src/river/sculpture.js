import * as T from 'three';
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (a, b, k) => a + (b - a) * k;
const vertex = `
uniform float t, bass, hi, grain, wave;
uniform vec3 weights;
#ifdef DUSK
uniform vec3 first,second;
#endif
varying vec3 vNormal, vEye, vPosition;
varying float ridge, ao;
const float pi=3.14159265359;
vec3 curve(float s){
 float wobble=sin(t*.72+s*4.)*(.04+wave*.15);
 float R=1.02+.395*cos(s*3.+t*.08)+wobble;
 vec3 one=vec3(R*cos(s*2.),R*sin(s*2.),.64*sin(3.*s+t*.08));
 vec3 two=vec3(1.38*sin(s),.88*sin(2.*s),.67*cos(s)+.17*sin(3.*s+t*.15));
 float a=1.16+.2*cos(s*5.+t*.3);
 vec3 three=vec3(a*cos(s),a*sin(s),.6*sin(s*4.+t*.19));
 #ifdef DUSK
 // Equal angular samples along six closed curves keep the ribs continuous during a turn.
 float petals=1.04+.415*cos(5.*s)+.58*wobble;
 vec3 flower=vec3(petals*cos(s),petals*sin(s),.34*sin(5.*s+t*.23));
 float D=1.19+.13*cos(3.*s+t*.34)+wobble;
 vec3 halo=vec3(D*cos(s),D*sin(s),.29*cos(2.*s+t*.31));
 float b=3.*s+t*.12;
 vec3 coil=vec3(.86*cos(s)+.62*cos(b),.86*sin(s)-.62*sin(b),.63*sin(s*4.));
 vec3 globe=vec3(1.16*cos(s),1.16*sin(s),.08*sin(4.*s+t*.3));
 return one*first.x+two*first.y+flower*first.z+halo*second.x+coil*second.y+globe*second.z;
 #else
 return one*weights.x+two*weights.y+three*weights.z;
 #endif
}
void main(){
 float s=uv.x*2.*pi;
 float b=uv.y*2.*pi;
 vec3 center=curve(s);
 vec3 tangent=normalize(curve(s+.0012)-curve(s-.0012)+vec3(1.e-7,0.,0.));
 vec3 side=normalize(cross(tangent,vec3(0.,0.,1.)));
 vec3 up=cross(side,tangent);
 float twist=sin(s*6.-t*.7)+cos(s*4.+t*.35);
 vec3 dir=normalize(side*cos(b)+up*sin(b));
 float r=.375+weights.y*.052+weights.z*.03+.039*twist+(.066+.028*sin(3.*s+t))*bass;
 r+=.031*cos(4.*b+3.*s-t*.42)+.026*sin(2.*b+3.*s-t*.67);
 #ifdef DUSK
 r*=1.-.235*first.z-.29*second.y;
 #endif
 float phase=2.*pi*uv.x*156.+.48*sin(b*2.+t*.26);
 float amount=grain*(.13+.048*hi);
 ridge=mix(1.,.5+.5*cos(phase),clamp(grain*1.35,0.,1.));
 float end=r*(1.-amount*(1.-ridge));
 vec3 p=center+end*dir;
 vec3 n=normalize(dir+tangent*sin(phase)*amount*10.4);
 #ifdef DUSK
 // Close the centre for the orb. The return half of the section stays inside the visible shell.
 float orb=second.z;
 if(orb>.0001){
   float lon=s+.37*sin(2.*b+t*.46)+.34*sin(b)*sin(t*.72);
   vec3 shell=vec3(cos(s)*abs(cos(b)),sin(s)*abs(cos(b)),sin(b));
   float fold=lon*68.;
   float ridges=.5+.5*cos(fold);
   float roundness=1.28+.07*sin(6.*lon+t*.53)*abs(cos(b))+.08*sin(4.*b+t*.82)+bass*.13;
   float width=roundness-.108*(1.-ridges)*grain*abs(cos(b))-.16*max(0.,-cos(b));
   vec3 orbN=normalize(shell+vec3(-sin(s),cos(s),.18*cos(b))*sin(fold)*grain*1.22*abs(cos(b)));
   p=mix(p,shell*width,orb);
   n=normalize(mix(n,orbN,orb));
   ridge=mix(ridge,mix(1.,ridges,clamp(grain*1.5,0.,1.)),orb);
 }
 #endif
 vNormal=normalMatrix*n;
 vec4 v=modelViewMatrix*vec4(p,1.);
 vEye=-v.xyz;
 vPosition=p;
 ao=smoothstep(.04,1.56,length(p));
 gl_Position=projectionMatrix*v;
}`;
const fragment = `
uniform vec3 tint, lightTint;
#ifdef DUSK
uniform float bass;
#endif
varying vec3 vNormal, vEye, vPosition;
varying float ridge, ao;
float box(float x,float w,float a){return 1.-smoothstep(w,w+a,abs(x));}
void main(){
 vec3 n=normalize(vNormal),v=normalize(vEye);
 vec3 refl=reflect(-v,n);
 float fr=pow(1.-abs(dot(n,v)),3.);
 float light=.48+.52*dot(n,normalize(vec3(-.4,.69,.7)));
 float top=pow(max(0.,dot(n,normalize(vec3(-.3,.75,.9)))),2.);
 float rim=pow(max(0.,dot(n,normalize(vec3(.77,.15,.58)))),5.);
 float strip=box(refl.y-.52+.17*refl.x,.046,.16);
 float strip2=box(refl.x+.69-.16*refl.z,.05,.22);
 float field=smoothstep(-.4,.84,refl.y);
 vec3 outc=mix(tint*.28, tint*1.3,light*light);
 outc+=lightTint*(.24*top+.19*field+.2*rim);
 outc+=vec3(.76,.87,1.)*(strip*.52+strip2*.22)*(.27+.73*light);
 outc+=mix(lightTint,vec3(1.),.5)*fr*.6;
 outc*=mix(.48,1.,ao)*(.6+.4*smoothstep(-1.,1.,vPosition.z));
 outc*=mix(.38,1.03,ridge);
 outc+=.14*top*pow(ridge,6.);
 #ifdef DUSK
 float lightA=dot(normalize(vec3(.4,.1,.86)),n)*.5+.5;
 float h=smoothstep(-1.6,1.8,vPosition.y);
 float bottom=pow(1.-lightA,1.6);
 vec3 core=tint*.077+vec3(.044,.018,.063);
 vec3 gleam=mix(lightTint,vec3(1.,.966,.88),.51);
 outc=mix(core,outc*.97+gleam*.055,.72+.26*h);
 outc+=tint*(.15+.18*bottom)+lightTint*(.024+fr*.31);
 outc+=gleam*(.29+.48*bass)*pow(ridge,4.)*(.46+.54*lightA);
 outc+=gleam*pow(1.-h,2.)*.22;
 outc+=.19*pow(max(0.,dot(n,normalize(vec3(.3,-.56,.54)))),4.);
 outc*=.62+.38*ao;
 #ifdef RIVER
   float haze=1.-smoothstep(-1.92,.78,vPosition.y);
   outc=mix(outc*.785+gleam*.082,lightTint*.45+.21,.16*haze);
   outc+=gleam*(.079+.065*bass)*pow(ridge,3.);
   outc/=1.+.26*max(outc-.77,vec3(0.));
 #endif
 #endif
 gl_FragColor=vec4(outc,1.);
}`;

const dusk = [
  [0.988, 0.245, 0.096, 1, 0.73, 0.45],
  [0.034, 0.23, 0.978, 0.21, 0.88, 1],
  [0.673, 0.129, 0.73, 1, 0.48, 0.78],
];

function object(ui, r) {
  let uniforms = {
    first: new T.Vector3(),
    second: new T.Vector3(),
    t: 0,
    bass: 0,
    hi: 0,
    grain: 1,
    wave: 0,
    weights: new T.Vector3(),
    tint: new T.Vector3(),
    lightTint: new T.Vector3(),
  };
  const u = Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }]));

  const compact = matchMedia('(max-width: 760px)').matches;
  const geo = new T.PlaneGeometry(1, 1, 156 * (compact ? 6 : 9), compact ? 32 : 44);
  const mat = new T.ShaderMaterial({
    defines: { DUSK: 1, RIVER: 1 },
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: u,
    side: T.DoubleSide,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const k = new T.Vector3();
  let initial = true;
  return {
    mesh,
    draw(t, dt, x, y, knot, zoom, weights) {
      const ch = r.ch;
      u.first.value.fromArray(weights);
      u.second.value.fromArray(weights, 3);
      const ease = ui.reduced || initial ? 1 : 1 - Math.exp(-dt * 1.54);
      initial = false;
      u.weights.value.lerp(k.set(ch === 0 ? 1 : 0, ch === 1 ? 1 : 0, ch === 2 ? 1 : 0), ease);
      const shade = dusk[ch];
      u.tint.value.lerp(k.fromArray(shade), ease);
      u.lightTint.value.lerp(k.fromArray(shade, 3), ease);
      u.t.value = t;
      const attack = ui.reduced ? 1 : 1 - Math.exp(-dt * 5.25);
      u.bass.value += ((ui.reduced ? 0 : r.bass) - u.bass.value) * attack;
      u.wave.value += ((ui.reduced ? 0 : r.mid) - u.wave.value) * attack;
      u.hi.value += ((ui.reduced ? 0 : r.top) - u.hi.value) * attack;
      u.grain.value = knot;
      mesh.rotation.set(
        0.24 * Math.sin(t * 0.21) + x,
        -0.22 + 0.27 * Math.cos(t * 0.17) + y,
        0.41 + t * 0.064
      );
      mesh.scale.setScalar(zoom);
    },
    destroy() {
      geo.dispose();
      mat.dispose();
    },
  };
}

const dwell = [5.7, 7.3, 6.6, 8.5, 6.4, 7.65];

export function sculpture(canvas, ui, r, update) {
  const art = object(ui, r);
  let x = -0.09,
    y = 0.07,
    X = x,
    Y = y,
    rot = 0,
    z = ui.zoom,
    tempo = 0,
    gesture = false,
    diameter = 0;
  let target = ui.form,
    revision = ui.revision,
    elapsed = 0,
    since = 0,
    duration = 0;
  const weights = dwell.map((_, i) => +(i === target));
  const previous = weights.slice();
  function change(index, seconds) {
    for (let i = 0; i < weights.length; i++) previous[i] = weights[i];
    target = index;
    duration = seconds;
    elapsed = since = 0;
  }
  const model = {
    mesh: art.mesh,
    get diameter() {
      return diameter;
    },
    get energy() {
      return tempo;
    },
    time: 0,
    skyTime: 0,
    rate: 1,
    area: null,
    resize(w, h) {
      diameter =
        w / h < 0.84 ? Math.min(w * 0.774, h * 0.354) * 0.827 : Math.min(w * 0.473, h * 0.575) * 0.745;
    },
    position(t, w, h) {
      const portrait = clamp((0.98 - w / h) / 0.43),
        upright = portrait * portrait * (3 - 2 * portrait);
      // The form drifts on its own clock. Rail motion, transport controls and
      // changes of station never reset the phase or the pointer hit target.
      const drift = Math.sin(t * 0.158 - 0.75) + 0.32 * Math.sin(t * 0.314 + 1.6);
      const lift = Math.sin(t * 0.227 + 0.4) + 0.34 * Math.cos(t * 0.376);
      const px = w * ease(0.723 + 0.052 * drift, 0.689 + 0.037 * drift, upright);
      const py = h * ease(0.219 + 0.014 * lift, 0.345 + 0.015 * lift, upright);
      this.area = {
        x: px / w,
        y: py / h,
        rx: (diameter * z * 0.405) / w,
        ry: (diameter * z * 0.405) / h,
      };
      return { x: px, y: py, radius: diameter * 0.39 * z };
    },

    animate(dt) {
      if (ui.revision !== revision) {
        X = -0.09;
        Y = 0.07;
        rot = 0;
        revision = ui.revision;
        since = 0;
      }
      if (ui.form !== target) change(ui.form, 1.38);
      if (duration) {
        elapsed += dt;
        const t = ui.reduced ? 1 : clamp(elapsed / duration),
          k = t * t * t * (10 + t * (6 * t - 15));
        for (let i = 0; i < weights.length; i++)
          weights[i] = previous[i] * (1 - k) + (i === target ? k : 0);
        if (t >= 1) duration = 0;
      } else if (!ui.reduced && ui.auto && !gesture && ui.showForm) {
        since += dt * (1 + 0.21 * r.bass);
        if (since >= dwell[target]) {
          change((target + 1) % dwell.length, 4.55);
          update({ form: target });
        }
      }
      const smooth = ui.reduced ? 1 : 1 - Math.exp(-dt * 12.5);
      if (!gesture && !ui.reduced) {
        Y += rot * dt;
        rot *= Math.exp(-dt * 4.4);
      }
      x = ease(x, X, smooth);
      y = ease(y, Y, smooth);
      z = ease(z, ui.zoom, smooth);
      tempo = ease(tempo, ui.reduced ? 0 : r.bass, ui.reduced ? 1 : 1 - Math.exp(-dt * 4.2));
      art.draw(this.time * 0.74, dt, x, y, ui.texture, z, weights);
    },
    hit(e) {
      const a = this.area;
      if (!a || !ui.showForm) return false;
      let b = canvas.getBoundingClientRect();
      const u = (e.clientX - b.left) / b.width,
        v = (e.clientY - b.top) / b.height;
      return v < 0.524 && ((u - a.x) / a.rx) ** 2 + ((v - a.y) / a.ry) ** 2 < 1.38;
    },
    press() {
      gesture = true;
      rot = 0;
    },
    move(dx, dy, delta) {
      let size = Math.min(canvas.clientHeight, canvas.clientWidth);
      const v = (dx * 6.4) / size;
      X += (dy * 6.4) / size;
      Y += v;
      rot = clamp(v / Math.max(0.011, delta), -3.1, 3.1);
    },
    release() {
      gesture = false;
    },

    destroy() {
      art.destroy();
    },
  };
  return model;
}
