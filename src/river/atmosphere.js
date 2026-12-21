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
 uniform vec3 haze,zenith,solar,sun,moon,warm,orb,disc;
 varying vec3 ray;
 const float tau=6.28318530718;
 const float pi=3.14159265359;
 vec3 hash(vec2 cell){
   vec3 p=fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
   p+=dot(p,p.yxz+33.33);
   return fract((p.xxy+p.yxx)*p.zyx);
 }
 float hg(float cosTheta,float g){
   float g2=g*g;
   return (1.-g2)/(4.*pi*pow(max(.001,1.+g2-2.*g*cosTheta),1.5));
 }
 vec3 starLayer(vec2 polar,float density,float phaseFreq,float threshold,vec2 angularWidth){
   vec2 rate=vec2(round(tau*density),density);
   vec2 st=polar*rate;
   vec2 cell=floor(st);
   cell.x=mod(cell.x,rate.x);
   vec3 random=hash(cell);
   vec2 d=(fract(st)-(.14+.72*random.xy))/max(angularWidth*rate,vec2(.0001));
   float r=dot(d,d);
   float tw=.86+.14*sin(skyPhase*tau*phaseFreq+random.x*tau*5.+random.y*11.);
   float b=smoothstep(threshold,.997,random.z)*tw*(.78*exp(-r*1.95)+.11*exp(-r*.26));
   vec3 tint=mix(vec3(1.,.86,.72),vec3(.76,.88,1.),fract(random.z*19.37));
   return tint*b;
 }
 float plateMask(vec2 uv){
   // Suppress the baked sunset sun-beam in the Kloppenheim plate smoothly.
   float dx=(fract(uv.x-.111939)-.5)*tau;
   float dy=(uv.y-.105)*1.22;
   float r=length(vec2(dx,dy));
   float beam=exp(-pow(abs(dx-.22*dy)*4.2,2.))*(1.-smoothstep(.02,.34,dy))*smoothstep(-.05,.04,dy);
   return clamp((1.-smoothstep(.01,.24,r))+.58*beam,0.,1.);
 }
 void main(){
   vec3 dir=normalize(ray);
   float elev=asin(clamp(dir.y,-1.,1.));
   float posElev=max(elev,0.);
   float angle=dot(dir.xz,dir.xz)>1e-10?atan(-dir.x,-dir.z):0.;
   // Use the nearby longitude branch in each screen direction to preserve mip selection across the seam.
   float longitude=angle/tau;
   vec2 angleGrad=vec2(dFdx(longitude),dFdy(longitude));
   angleGrad-=round(angleGrad);
   vec2 starPolar=vec2(longitude,elev);
   vec2 dStarPolar=vec2(abs(angleGrad.x)+abs(angleGrad.y),fwidth(elev));
   float cell=angle-bearing;
   float wind=skyPhase*tau;
   float lift=smoothstep(.02,.35,elev);
   float drift=lift*.011*sin(wind*3.+elev*9.);
   // Map both layers inside the latitude crop, then fade their polar caps as longitude converges.
   float cloudLatitude=.024+.89*max(dir.y,0.)+.016*sin(wind*2.+cell*4.)*lift;
   float cirrusLatitude=.066+.87*posElev/(.70+.58*posElev);
   vec2 uv=vec2(.611939+longitude-bearing/tau+skyPhase+drift,cloudLatitude);
   vec2 dx=vec2(angleGrad.x+dFdx(drift),dFdx(cloudLatitude));
   vec2 dy=vec2(angleGrad.y+dFdy(drift),dFdy(cloudLatitude));
   vec3 raw=textureGrad(clouds,uv,dx,dy).rgb;
   vec3 avg=textureLod(clouds,uv,5.4-cloudBias).rgb;
   vec3 weights=vec3(.31,.56,.13);
   float luma=dot(raw,weights),soft=dot(avg,weights);
   float ridge=clamp(luma-soft,-.17,.155);

   float sunDist=length(dir-solar),moonDist=length(dir-moon);
   float cosSun=clamp(dot(dir,solar),-1.,1.);
   float cosMoon=clamp(dot(dir,moon),-1.,1.);
   float sunshine=smoothstep(-.16,.065,solar.y);
   float day=smoothstep(.11,.42,solar.y);
   float gold=1.-smoothstep(.096,.429,solar.y);
   float twilight=gold*smoothstep(-.22,.14,solar.y);
   float lunar=smoothstep(-.015,.082,moon.y);

   // Directional cloud relief: sample slightly toward shared sun/moon light.
   vec2 horiz=vec2(-dir.z,dir.x);
   float hLen=length(horiz);
   vec3 eastVec=hLen>1e-3?vec3(horiz.x/hLen,0.,horiz.y/hLen):vec3(1.,0.,0.);
   vec3 upVec=cross(eastVec,dir);
   vec2 lightStep=vec2(-dot(sun,eastVec)/tau,dot(sun,upVec)*.7)*.024;
   vec2 uvLit=uv+lightStep;
   float lumaLit=dot(textureGrad(clouds,uvLit,dx,dy).rgb,weights);

   // Remove the plate's baked highlight from the density used by the moving light.
   float plateSuppression=plateMask(uv);
   float baseDensity=clamp((luma-.30)*1.12+ridge*.90-plateSuppression*.18,0.,1.);
   float litDensity=clamp((lumaLit-.30)*1.12-plateMask(uvLit)*.18,0.,1.);
   float cloudCap=1.-smoothstep(.67,1.22,posElev);
   float lowCloud=smoothstep(.055,.54,baseDensity)*cloudCap;

   // Subtle high-altitude cirrus layer (integer skyPhase multiplier preserves 0..1 wrap).
   vec2 uvHigh=vec2(uv.x+skyPhase+.18,cirrusLatitude);
   vec2 highDx=vec2(dx.x,dFdx(cirrusLatitude));
   vec2 highDy=vec2(dy.x,dFdy(cirrusLatitude));
   vec2 plateSize=vec2(textureSize(clouds,0));
   vec2 highPixelX=highDx*plateSize,highPixelY=highDy*plateSize;
   float highFootprint=max(dot(highPixelX,highPixelX),dot(highPixelY,highPixelY));
   float highLod=max(2.-cloudBias,.5*log2(max(1.,highFootprint)));
   float highLuma=dot(textureLod(clouds,uvHigh,highLod).rgb,weights);
   float highDensity=highLuma-plateMask(uvHigh)*.16;
   float cirrus=smoothstep(.31,.66,highDensity)
          *smoothstep(.022,.23,posElev)*(1.-smoothstep(.74,1.29,posElev))*(1.-.65*lowCloud);

   float cloudOpacity=(.86*lowCloud+.24*cirrus)*readyTex;
   float cloudSlope=clamp((baseDensity-litDensity)*1.8+ridge*.65,-.45,.55);

   // Physically motivated Rayleigh + horizon air-mass sky gradient.
   float horizonBand=exp(-posElev*8.6);
   float upper=smoothstep(-.015,.46,elev);
   float highDay=smoothstep(.22,.48,solar.y);
   vec3 clearZenith=mix(zenith,zenith*vec3(.93,1.01,1.12)+vec3(.01,.025,.07),highDay*.55);
   vec3 clearHaze=mix(haze,mix(haze,vec3(.84,.88,.96),.16),highDay*.45);
   vec3 c=mix(clearHaze,clearZenith,pow(upper,.62));
   // Anti-solar Belt of Venus & subtle Earth shadow at dawn/sunset.
   float antiSun=1.-smoothstep(-.78,.18,cosSun);
   float venusBand=exp(-pow((posElev-.088)*11.5,2.))*antiSun*twilight;
   float earthShadow=(1.-smoothstep(0.,.075,posElev))*antiSun*twilight;
   c=mix(c,c*vec3(.68,.75,.92),earthShadow*.34);
   c+=vec3(.24,.105,.155)*venusBand*.48;
   // Subtle warm urban horizon glow behind the lit skyline at night.
   float cityGlow=exp(-posElev*13.5)*night*smoothstep(-.04,.01,elev);
   c+=vec3(.135,.098,.066)*cityGlow;

   // Broad Mie scatter and a compact aureole behind the clouds.
   float mieWide=hg(cosSun,.56)*(.29+.37*twilight);
   float aureole=exp(-22.*sunDist)*(.23+.22*twilight);
   float horizonExt=mix(.68,1.,smoothstep(-.04,.22,solar.y));
   vec3 sunWarmth=mix(mix(warm,vec3(1.,.78,.57),.42),vec3(.95,.97,1.),day*.86);
   float scatter=(mieWide*(.5+.5*horizonBand)+aureole)*sunshine*horizonExt;
   vec3 scatteringColor=mix(vec3(1.,.86,.70),vec3(.95,.98,1.),day);
   c+=max(scatteringColor-c,vec3(0.))*scatter;

   // Sculpted clouds: bright lit crests + silver lining vs cool self-shadowed bellies.
   float horizonFade=smoothstep(.008,.102,elev);
   float sunScatter=pow(max(0.,cosSun*.5+.5),5.)*sunshine;
   float moonScatter=pow(max(0.,cosMoon*.5+.5),4.)*lunar*night;
   vec3 cloudShadowCol=mix(
     mix(clearZenith*.76+clearHaze*.37,vec3(.48,.59,.73),day*.58),
     vec3(.032,.054,.105)+clearZenith*.42,
     night
   );
   vec3 cloudLitCol=mix(
     mix(vec3(1.,.74,.52),vec3(1.,.985,.95),day),
     vec3(.28,.40,.62),
     night
   );
   float litFactor=clamp(.42+cloudSlope*1.10+.18*sunScatter+.24*moonScatter,0.,1.);
   vec3 cloudColor=mix(cloudShadowCol,cloudLitCol,litFactor);
   // Warm golden/silver rim on thin cloud edges near sun or moon.
   float rimMask=smoothstep(.055,.24,baseDensity)*(1.-smoothstep(.30,.66,baseDensity));
   float backlight=pow(max(0.,cosSun),4.)*sunshine;
   cloudColor=mix(cloudColor,sunWarmth,rimMask*(.22+.42*twilight)*backlight);
   cloudColor+=vec3(.42,.60,.94)*rimMask*.30*moonScatter;
   // Subtle warm sunset under-glow on cloud undersides only during real dawn/dusk.
   float underGlow=twilight*smoothstep(-.14,.14,solar.y)*smoothstep(.02,.28,posElev);
   cloudColor=mix(cloudColor,sunWarmth,max(0.,.24-cloudSlope)*underGlow*.50);
   // Blend clouds into aerial haze with altitude & distance.
   vec3 cloudFinal=mix(clearHaze,cloudColor,smoothstep(.012,.14,posElev)*.84+.16);
   c=mix(c,cloudFinal,lowCloud*readyTex*horizonFade*(.88+.02*day-.30*night));
   // Delicate sunlit cirrus wisps aloft.
   vec3 cirrusCol=mix(mix(warm*1.08,vec3(.96,.98,1.),day),vec3(.24,.35,.55),night);
   c=mix(c,cirrusCol,cirrus*readyTex*horizonFade*(.30+.19*twilight-.17*night));

   // Grazing sunlight brings out thin cloud bodies on the sunward side.
   float lowSun=smoothstep(.015,.14,solar.y)*(1.-smoothstep(.29,.43,solar.y));
   float airy=smoothstep(.04,.16,posElev)*(1.-smoothstep(.49,.77,posElev));
   float grazing=lowSun*airy*smoothstep(-.18,.88,cosSun)
       *smoothstep(.035,.12,sunDist)*readyTex;
   // Compare locally against the plate's blue background to isolate sparse low clouds.
   vec3 cloudWeights=vec3(.55,.45,-.65);
   float thinDetail=dot(raw-avg,cloudWeights)+.45*max(ridge,0.);
   float thinBody=smoothstep(.004,.052,thinDetail)*(1.-plateSuppression)
       *(1.-smoothstep(.13,.39,baseDensity));
   float thinLight=smoothstep(-.09,.11,luma-lumaLit);
   // Use the cirrus layer's own footprint for both sides of its light gradient.
   vec2 highLitUv=uvHigh+lightStep*vec2(1.,.78);
   float highLit=dot(textureLod(clouds,highLitUv,highLod).rgb,weights)-plateMask(highLitUv)*.16;
   float cirrusLight=smoothstep(-.13,.17,highDensity-highLit);
   vec3 shade=vec3(-.15,-.17,-.20), crest=vec3(.31,.24,.18);
   c+=grazing*(mix(shade,crest,thinLight)*thinBody*.34
       +mix(shade,crest,cirrusLight)*cirrus*(1.-lowCloud));

   // A screen-space limb width keeps the disc stable from wide shots to a close-up.
   float limbWidth=max(.00065,fwidth(sunDist)*.72);
   float solarDisc=1.-smoothstep(.0085-limbWidth,.0085+limbWidth,sunDist);
   float cloudTrans=1.-cloudOpacity*horizonFade*.74;
   vec3 solarColor=mix(vec3(1.,.978,.918),vec3(1.,.999,.984),smoothstep(.02,.25,solar.y));
   float innerHalo=.44*exp(-58.*sunDist);
   c+=max(solarColor-c,vec3(0.))*innerHalo*sunshine*cloudTrans*horizonExt;
   c=mix(c,max(c,solarColor),solarDisc*smoothstep(-.013,.018,solar.y)*cloudTrans);

   // Moon halo, detailed lunar maria and atmospheric cloud veil.
   float moonMask=1.-smoothstep(.0101,.0115,moonDist);
   float cloudCover=1.-cloudOpacity*horizonFade*.35;
   c+=vec3(.38,.58,.94)*lunar*(.24*exp(-9.5*moonDist)+.40*exp(-52.*moonDist))*(.55+.45*cloudTrans);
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

   // Two-scale starfield with horizon extinction, cloud occlusion and skyPhase-synced twinkle.
   float starVis=smoothstep(.42,.95,night)*smoothstep(.03,.22,posElev)
        *(1.-cloudOpacity*.82)*smoothstep(.02,.095,moonDist);
   if(starVis>.001){
     vec3 s1=starLayer(starPolar,46.,36.,.73,dStarPolar);
     vec3 s2=starLayer(starPolar+vec2(.31/tau,.17),84.,54.,.83,dStarPolar)*.58;
     c+=(s1+s2)*starVis;
   }

   // Audio-reactive celestial orb glow + seamless horizon mist continuity with river/city haze.
   c+=disc*exp(-length(orb-dir)*8.55)*max(0.,.32+strength*.10);
   float mistSeam=1.-smoothstep(-.018,.042,elev);
   c=mix(c,haze,mistSeam*(.52-.18*night));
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
   varying float upper,wingLift,dist;
   void main(){
     float i=bird.x;
     float p=i*2.35+time*(7.95+.37*sin(i));
     float stroke=smoothstep(-.3,.6,sin(time*.916+i*3.23));
     float wing=abs(position.z);
     vec3 v=position;
     float flap=.31*min(wing*2.,1.)*sin(p)*stroke+.19*max(0.,2.*wing-1.)*sin(p-1.6)*stroke;
     v.y+=flap;
     v.y+=v.z*.19*cos(.49*time+i*.28);
     v.z*=1.-.15*stroke*abs(sin(p));
     float path=cameraPosition.x+mod(time*8.15+395.-bank+620.,1664.)-1240.;
     vec3 center=vec3(path-bird.y*2.82,32.+sin(.22*time+i)*1.41+bird.y*.25,-104.+bird.y*bird.z*4.44+6.6*sin(time*.18+i*.34));
     vec3 world=v+center;
     upper=wing;
     wingLift=clamp(.5+flap*1.6,0.,1.);
     dist=length(world-cameraPosition);
     gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
   }`,
    fragmentShader: `
   uniform vec3 haze,warm,zenith,solar;uniform float night;varying float upper,wingLift,dist;
   void main(){
     float sunlit=smoothstep(-.12,.25,solar.y)*(1.-night);
     vec3 darkTip=mix(vec3(.13,.15,.19),vec3(.05,.07,.11),night);
     vec3 plumage=mix(vec3(.42,.45,.50),vec3(.88,.90,.92)*mix(warm,vec3(1.),.45),sunlit*(.45+.55*wingLift));
     plumage=mix(plumage,zenith*.45+vec3(.06,.08,.12),night*.78);
     vec3 body=mix(plumage,darkTip,smoothstep(.76,1.,upper)*.72);
     float air=1.-exp(-dist*.0032);
     gl_FragColor=vec4(mix(body,haze,clamp(air*.85,0.,.92)),1.);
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
