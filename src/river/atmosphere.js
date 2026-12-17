import * as T from 'three';
// Poly Haven, Kloppenheim 06 (CC0), cloud detail only.
import clouds from './clouds.webp';
import compactClouds from './clouds-small.webp';

export { illumination } from './illumination.js';
const skyVertex = `
 varying vec3 ray;
 void main(){
   vec4 v=inverse(projectionMatrix)*vec4(position.xy,1.,1.);
   ray=vec3(v.xyz*mat3(viewMatrix));
   gl_Position=vec4(position.xy,1.,1.);
 }`;
const skyFragment = `
 uniform sampler2D clouds;
 uniform float readyTex,skyPhase,bearing,night,strength,cloudBias;
 uniform vec3 haze,zenith,solar,moon,warm,orb,disc;
 varying vec3 ray;
 const float tau=6.28318530718;
 vec3 hash(vec2 cell){
   vec3 p=fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
   p+=dot(p,p.yxz+33.33);
   return fract((p.xxy+p.yxx)*p.zyx);
 }
 float stars(vec2 polar){
   // Stable angular cells. Use a minimum pixel footprint even on small screens.
   vec2 st=polar*48.;
   vec3 random=hash(floor(st));
   vec2 d=(fract(st)-(.14+.72*random.xy))/max(fwidth(st),vec2(.0001));
   float r=dot(d,d);
   return smoothstep(.72,.995,random.z)*(.65*exp(-r*1.72)+.09*exp(-r*.233));
 }
 void main(){
   vec3 dir=normalize(ray);
   float elev=asin(clamp(dir.y,-1.,1.));
   float angle=atan(-dir.x,-dir.z);
   float cell=atan(sin(angle-bearing),cos(angle-bearing));
   float span=skyPhase;
   float wind=span*tau;
   float lift=smoothstep(.02,.35,elev);
   vec2 uv=vec2(.611939+cell/tau+span+lift*.011*sin(wind*3.+elev*9.),
                clamp(elev*.875+.019*sin(wind*2.+cell*4.)*lift,.019,.996));
   vec3 raw=texture2D(clouds,uv).rgb;
   vec3 avg=textureLod(clouds,uv,5.75-cloudBias).rgb;
   vec3 weights=vec3(.31,.56,.13);
   float luma=dot(raw,weights),soft=dot(avg,weights);
   float ridge=clamp(luma-soft,-.17,.155);
   // The cloud plate was captured at sunset. Reduce its baked glow as the
   // cloud layer drifts away from the simulated sun.
   float radius=length(vec2((fract(uv.x-.111939)-.5)*tau,(uv.y-.10)*1.14));
   float shadow=.082*(1.-smoothstep(.007,.19,radius))*smoothstep(.049,.24,length(dir-solar));
   float field=clamp((luma-.382)*.64+ridge*.72-shadow,-.16,.183);
   float city=smoothstep(.002,.071,elev);
   float sunDist=length(dir-solar),moonDist=length(dir-moon);
   float sunshine=smoothstep(-.16,.065,solar.y);
   float day=smoothstep(.11,.42,solar.y);
   float gold=1.-smoothstep(.096,.429,solar.y);
   float bright=exp(-sunDist*4.68);
   float upper=smoothstep(-.012,.388,elev);
   vec3 base=mix(haze,zenith,pow(upper,.66));
   vec3 c=base*(.814+.13*city+.061*day);
   vec3 shades=mix(vec3(.976,.747,.624),vec3(1.,.963,.861),day);
   float dawn=gold*smoothstep(-.205,.008,solar.y);
   float energy=mix(1.91,1.52,day);
   vec3 cloudLight=mix(shades,vec3(.175,.274,.43),night);
   float vapor=smoothstep(-.035,.10,field);
   c+=cloudLight*field*city*energy*readyTex*(.77+.34*bright);
   c+=vec3(.126,.106,.07)*vapor*vapor*day*city*readyTex;
   c+=city*(raw-raw.bgr)*.42*readyTex*dawn;
   c+=warm*bright*(.21+.19*gold)*sunshine;
   c+=sunshine*mix(vec3(1.,.817,.42),vec3(.78,.89,1.),day)*
        (.46*exp(-16.*sunDist)+1.2*exp(-63.*sunDist));
   c+=vec3(1.,.952,.772)*(1.-smoothstep(.007,.0095,sunDist))*sunshine;
   float lunar=smoothstep(-.015,.082,moon.y);
   float moonMask=1.-smoothstep(.0101,.0115,moonDist);
   float cloudCover=smoothstep(-.084,-.014,field)*.35+.65;
   c+=vec3(.364,.564,.927)*lunar*(.26*exp(-10.*moonDist)+.37*exp(-54.*moonDist));
   if(moonMask*lunar>0.){
     vec3 east=normalize(vec3(-moon.z,0.,moon.x));
     vec2 face=vec2(dot(dir,east),dot(dir,cross(east,moon)))/.0108;
     float limb=sqrt(max(0.,1.-dot(face,face)));
     vec2 p=face+.061*sin(15.*face.yx+3.1*face);
     vec2 a=p-vec2(-.37,.19),b=p-vec2(.324,.132),d=p-vec2(.144,.413);
     float maria=.29*exp(-dot(a,a)*6.7)+.248*exp(-dot(b,b)*13.)+.145*exp(-dot(d,d)*19.);
     float lunarTone=.738+.188*limb-maria;
     c=mix(c,vec3(.911,.962,1.)*lunarTone+.061*c,lunar*moonMask*cloudCover);
   }
   float dots=stars(vec2(angle,elev));
   c+=vec3(.82,.89,1.)*dots*smoothstep(.53,1.,night)*smoothstep(.037,.184,elev)
        *(.84-.57*vapor)*smoothstep(.019,.084,moonDist);
   c+=disc*exp(-length(orb-dir)*8.55)*max(0.,.32+strength*.10);
   c+=vec3(.028,.024,.044)*smoothstep(.05,.46,elev)*(1.-.84*night);
   gl_FragColor=vec4(max(c,vec3(.008)),1.);
 }`;
export function sky(scene, light, invalidate) {
  const readyTex = { value: 0 };
  let live = true;
  const compact =
    matchMedia('(max-width: 760px), (pointer: coarse)').matches || navigator.connection?.saveData;
  light.cloudBias = { value: compact ? 1 : 0 };
  const map = new T.TextureLoader().load(compact ? compactClouds : clouds, () => {
    if (!live) return;
    readyTex.value = 1;
    invalidate();
  }, undefined, () => { if (live) invalidate(false); });
  map.wrapS = T.RepeatWrapping;
  light.cloudProbe = { value: map };
  const mat = new T.ShaderMaterial({
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    uniforms: { ...light, clouds: { value: map }, readyTex },
    depthTest: true,
    depthWrite: false,
  });
  const geo = new T.PlaneGeometry(2, 2);
  const sky = new T.Mesh(geo, mat);
  sky.renderOrder = 10;
  sky.frustumCulled = false;
  scene.add(sky);
  return () => {
    live = false;
    scene.remove(sky);
    map.dispose();
    mat.dispose();
    geo.dispose();
  };
}

// Distinct, linked shoulder and wrist beats for the small flock over the far bank.
export function gulls(scene, light) {
  const points = [],
    birds = [];
  for (let i = 0; i < 9; i++) {
    const off = i === 0 ? 0 : Math.ceil(i * 0.5),
      flank = i % 2 ? -1 : 1;
    const push = (...vs) => {
      for (const v of vs) {
        points.push(...v);
        birds.push(i, off, flank);
      }
    };
    for (const side of [-1, 1]) {
      const shoulder = [0.05, 0.0, side * 0.048],
        elbow = [0.092, 0.075, side * 0.49],
        tip = [-0.134, -0.016, side * 0.92];
      const tail = [-0.277, -0.022, side * 0.071],
        back = [-0.132, 0.025, side * 0.46];
      push(
        shoulder,
        elbow,
        back,
        back,
        tail,
        shoulder,
        elbow,
        tip,
        back,
        shoulder,
        tail,
        [0.29, 0.047, 0]
      );
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geo.setAttribute('bird', new T.Float32BufferAttribute(birds, 3));
  const mat = new T.ShaderMaterial({
    uniforms: light,
    side: T.DoubleSide,
    vertexShader: `
   attribute vec3 bird;
   uniform float time,bank;
   varying float upper;
   void main(){
     float i=bird.x;
     float p=i*2.35+time*(7.95+.37*sin(i));
     float stroke=smoothstep(-.3,.6,sin(time*.916+i*3.23));
     float wing=abs(position.z);
     vec3 v=position;
     v.y+=.31*min(wing*2.,1.)*sin(p)*stroke+.19*max(0.,2.*wing-1.)*sin(p-1.6)*stroke;
     v.y+=v.z*.19*cos(.49*time+i*.28);
     v.z*=1.-.15*stroke*abs(sin(p));
     float path=cameraPosition.x+mod(time*8.15+395.-bank+620.,1664.)-1240.;
     vec3 center=vec3(path-bird.y*2.82,32.+sin(.22*time+i)*1.41+bird.y*.25,-104.+bird.y*bird.z*4.44+6.6*sin(time*.18+i*.34));
     upper=wing;
     gl_Position=projectionMatrix*viewMatrix*vec4(v+center,1.);
   }`,
    fragmentShader: `
   uniform vec3 haze;uniform float night;varying float upper;
   void main(){
     float d=gl_FragCoord.w;
     vec3 color=mix(vec3(.095,.092,.121),haze,.13+.27*(1.-smoothstep(.001,.008,d)));
     gl_FragColor=vec4(color+smoothstep(.9,1.,upper)*.15,1.);
   }`,
  });
  const flock = new T.Mesh(geo, mat);
  flock.frustumCulled = false;
  scene.add(flock);
  return () => {
    scene.remove(flock);
    geo.dispose();
    mat.dispose();
  };
}
