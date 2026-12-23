import * as T from 'three';
import { MARQUEE_TEXT, STATION_MARQUEE_LABELS, drawOrbitalText, measureOrbital } from './orbitalFont.js';

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (a, b, k) => a + (b - a) * k;

/**
 * Bake the bespoke TONI ORBITAL broadcast marquee into a single 2048x1024
 * 4-row power-of-two RGBA atlas once at init (zero per-frame uploads):
 *   Row 0 (top, v=0.75..1.00): RADIO.TONIVECHER.ONLINE
 *   Row 1 (     v=0.50..0.75): CH 01 · MAIN
 *   Row 2 (     v=0.25..0.50): CH 02 · DEEP
 *   Row 3 (bot, v=0.00..0.25): CH 03 · DEEPTECH
 * Per-row channels:
 *   R = razor-sharp wordmark mask (slot u: 0.02..0.855)
 *   G = soft volumetric halo isolated inside that 2048x256 slice
 *   B = fine studio dial ticks flanking the marquee rails
 * The live ON AIR pulse dot and 4-bar audio meter occupy u: 0.87..0.985 in GLSL.
 */
function createMarqueeTexture() {
  const width = 2048;
  const rowHeight = 256;
  const rows = [MARQUEE_TEXT, ...STATION_MARQUEE_LABELS];
  const height = rowHeight * rows.length;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const empty = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    empty.needsUpdate = true;
    return empty;
  }

  ctx.clearRect(0, 0, width, height);

  const tracking = 12.5;
  const slotStart = width * 0.02;
  const slotWidth = width * 0.835;

  // Reuse one isolated 2048x256 scratch trio per row so halo blur never bleeds across rows.
  const crisp = document.createElement('canvas');
  crisp.width = width;
  crisp.height = rowHeight;
  const cg = crisp.getContext('2d');

  const halo = document.createElement('canvas');
  halo.width = width;
  halo.height = rowHeight;
  const hg = halo.getContext('2d');

  const ticks = document.createElement('canvas');
  ticks.width = width;
  ticks.height = rowHeight;
  const tg = ticks.getContext('2d');
  tg.fillStyle = '#fff';
  const tickCount = 128;
  for (let i = 0; i < tickCount; i++) {
    const tx = Math.round((i / tickCount) * width);
    const major = i % 8 === 0;
    const mid = i % 4 === 0;
    const th = major ? 14 : mid ? 9 : 5;
    const tw = major ? 3 : 2;
    tg.fillRect(tx, 54, tw, th);
    tg.fillRect(tx, rowHeight - 54 - th, tw, th);
  }
  const tickData = tg.getImageData(0, 0, width, rowHeight).data;
  const out = ctx.createImageData(width, height);
  const od = out.data;

  for (let r = 0; r < rows.length; r++) {
    const label = rows[r];
    const units = measureOrbital(label, tracking);
    const maxCapByWidth = (slotWidth / units) * 100;
    // Keep uniform cap height matching the rail spacing (ticks end at y=68 and y=188).
    const capHeight = Math.min(100, maxCapByWidth);
    const drawnW = (units / 100) * capHeight;
    const x = slotStart + (slotWidth - drawnW) * 0.5;
    const y = (rowHeight - capHeight) * 0.5;

    cg.clearRect(0, 0, width, rowHeight);
    drawOrbitalText(cg, label, x, y, capHeight, { tracking, fill: '#fff' });

    hg.clearRect(0, 0, width, rowHeight);
    hg.save();
    hg.filter = 'blur(7px)';
    hg.globalAlpha = 1;
    hg.drawImage(crisp, 0, 0);
    hg.filter = 'blur(2.5px)';
    hg.globalAlpha = 0.7;
    hg.drawImage(crisp, 0, 0);
    hg.restore();

    const crispData = cg.getImageData(0, 0, width, rowHeight).data;
    const haloData = hg.getImageData(0, 0, width, rowHeight).data;
    const rowOffset = r * rowHeight * width * 4;
    for (let i = 0; i < width * rowHeight; i++) {
      const src = i * 4;
      const dst = rowOffset + src;
      od[dst] = crispData[src + 3];
      od[dst + 1] = haloData[src + 3];
      od[dst + 2] = tickData[src + 3];
      od[dst + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);

  const texture = new T.CanvasTexture(canvas);
  texture.flipY = true;
  texture.wrapS = T.RepeatWrapping;
  texture.wrapT = T.ClampToEdgeWrapping;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.colorSpace = T.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const vertex = `
uniform float t, bass, hi, grain, wave;
uniform vec3 weights;
#ifdef DUSK
uniform vec3 first,second;
varying float vOrb;
varying vec3 vOrbDir;
varying vec2 vTubeUv;
varying vec3 vRepW;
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
 // Equal angular samples along six closed curves keep the silhouettes continuous during a turn.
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
 float r=.375+weights.y*.052+weights.z*.03+.026*twist+(.062+.024*sin(3.*s+t))*bass;
 r+=.016*cos(4.*b+3.*s-t*.42)+.014*sin(2.*b+3.*s-t*.67);
 #ifdef DUSK
 // Keep tubular forms smooth so the bespoke marquee runs cleanly along every silhouette.
 r*=1.-.235*first.z-.29*second.y;
 vec3 p=center+r*dir;
 vec3 n=dir;
 ridge=1.;
 vTubeUv=uv;
 // Group tubular forms by integer wrap count around each closed curve:
 //   x: 1 loop  (two L=10.35 r=0.427, halo L=8.09 r=0.375)
 //   y: 2 loops (one L=16.40 r=0.375, flower L=13.64 r=0.287)
 //   z: 3 loops (coil L=16.69 r=0.266)
 // Every weight sums strictly across integer loops so there is never a seam even mid-morph.
 vRepW=vec3(first.y+second.x, first.x+first.z, second.y);

 // Smooth sphere shell for the broadcast marquee orb; keep the return half nested inside.
 float orb=second.z;
 vOrb=orb;
 vOrbDir=vec3(0.,0.,1.);
 if(orb>.0001){
   vec3 shell=vec3(cos(s)*abs(cos(b)),sin(s)*abs(cos(b)),sin(b));
   float breathe=1.28+.022*sin(4.*b+t*.64)+bass*.13;
   float width=breathe-.16*max(0.,-cos(b));
   vOrbDir=normalize(normalMatrix*shell);
   p=mix(p,shell*width,orb);
   n=normalize(mix(n,shell,orb));
 }
 #else
 vec3 p=center+r*dir;
 vec3 n=dir;
 ridge=1.;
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
uniform float t, bass, hi, grain, wave;
uniform float stationFrom, stationTo, stationMix, tunePulse, tuneSlide, tuneDir;
uniform vec2 orbDrag;
uniform sampler2D orbMarquee;
varying float vOrb;
varying vec3 vOrbDir;
varying vec2 vTubeUv;
varying vec3 vRepW;
#endif
varying vec3 vNormal, vEye, vPosition;
varying float ridge, ao;
float box(float x,float w,float a){return 1.-smoothstep(w,w+a,abs(x));}
#ifdef DUSK
float sdCapsule(vec2 p, vec2 a, vec2 b, float r){
 vec2 pa=p-a, ba=b-a;
 float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-5),0.,1.);
 return length(pa-ba*h)-r;
}
// Live ON AIR pulse dot + 4-bar studio audio meter occupying u in [0.87, 0.985]
vec2 broadcastIndicator(float u, float v){
 float du=u-0.87;
 if(du<0.||du>0.115||v<0.||v>1.) return vec2(0.);
 // Convert slot to true square proportions on the marquee band (2048x256 => 8:1 aspect)
 float ax=du*8.0;
 float ay=v;
 // Pulsing ON AIR dot at ax=0.20, ay=0.50
 float beatPulse=0.5+0.5*sin(t*4.1);
 float energy=clamp(bass*1.15+0.28*beatPulse,0.,1.);
 float dotDist=length(vec2(ax-0.20,ay-0.50));
 float dotCore=1.-smoothstep(0.088,0.112,dotDist);
 float ringRadius=0.155+0.055*(0.5+0.5*sin(t*4.1));
 float ringLine=1.-smoothstep(0.010,0.025,abs(dotDist-ringRadius));
 float dotHalo=exp(-dotDist*7.5)*(0.45+0.55*energy);

 // 4 vertical rounded meter bars reacting to bass / mid / hi (idle wave when paused)
 float bars=0.;
 float barGlow=0.;
 for(int i=0;i<4;i++){
   float fi=float(i);
   float cx=0.455+fi*0.118;
   float idleWave=0.22+0.13*sin(t*3.6+fi*1.25)+0.05*cos(t*6.4-fi*0.8);
   float audioBand=bass*0.95;
   if(i==1) audioBand=bass*0.55+wave*0.65;
   else if(i==2) audioBand=wave*0.75+hi*0.45;
   else if(i==3) audioBand=hi*0.95;
   float level=clamp(max(idleWave,0.12+audioBand*0.82),0.12,0.36);
   float halfH=level*0.58;
   float d=sdCapsule(vec2(ax,ay),vec2(cx,0.5-halfH),vec2(cx,0.5+halfH),0.026);
   bars=max(bars,1.-smoothstep(-0.003,0.011,d));
   barGlow=max(barGlow,exp(-max(0.,d)*22.)*0.55);
 }
 float solid=max(dotCore,max(ringLine*0.78,bars));
 float glow=max(dotHalo,barGlow);
 return vec2(clamp(solid,0.,1.),clamp(glow,0.,1.));
}

vec3 sampleAtlasRow(float rowIdx, float rawU, float localV){
 float vBase=(3.0-rowIdx)*0.25;
 float v=vBase+clamp(localV,0.04,0.96)*0.25;
 return textureGrad(orbMarquee,vec2(rawU,v),dFdx(vec2(rawU,0.)),vec2(0.)).rgb;
}
vec3 sampleStation(float rawU, float localV){
 if(stationMix>=0.999) return sampleAtlasRow(stationTo,rawU,localV);
 float outU=rawU+tuneSlide-tuneDir*0.28;
 vec3 prevTex=sampleAtlasRow(stationFrom,outU,localV);
 vec3 nextTex=sampleAtlasRow(stationTo,rawU+tuneSlide,localV);
 return mix(prevTex,nextTex,stationMix);
}

// Evaluate one wrapped marquee band on a tubular form with strict 1:1 aspect ratio.
// Two opposing bands circle the cross-section (v period 0.5): one carries the active
// station callsign and the companion carries RADIO.TONIVECHER.ONLINE, biasing toward
// the station callsign while tuning.
vec3 tubeMarqueeLayer(
  float reps, float bandScale, float tubeS, float bandV, float bandIdx,
  vec3 baseBody, vec3 ink, vec3 gleam, vec3 lightTint, float contrast
){
 float speed=0.145/reps;
 float rawU=tubeS*reps + t*speed - orbDrag.y*0.18;
 float wrapU=fract(rawU);
 // Scale V around the band midline to match the real arc-length / circumference ratio.
 float v=(bandV-0.5)*bandScale+0.5;
 float inBand=smoothstep(-0.01,0.03,v)*smoothstep(1.01,0.97,v);
 float clampedV=clamp(v,0.,1.);
 vec3 brandTex=sampleAtlasRow(0.0,rawU,clampedV);
 vec3 callsignTex=sampleStation(rawU,clampedV);
 float stationBias=max(step(0.5,bandIdx),smoothstep(0.05,0.35,tunePulse));
 vec3 texVal=mix(brandTex,callsignTex,stationBias);
 vec2 ind=broadcastIndicator(wrapU,clampedV);

 // Subtle framing rails matching the baked dial ticks (y=54/256 => v=0.21, 0.79)
 float rDist=min(abs(v-0.79),abs(v-0.21));
 float rails=1.-smoothstep(0.010,0.026,rDist);
 float ticks=texVal.b*inBand*0.72;

 // Noble travelling carrier gleam wave along rails & ticks during channel tuning
 float carrierPos=fract((1.0-tunePulse)*1.35);
 float gleamDist=abs(fract(wrapU-carrierPos+0.5)-0.5);
 float carrierGleam=exp(-gleamDist*gleamDist*90.0)*tunePulse;

 // Soft glass bevel separating the two opposite tracks on each tube cross-section
 float edgeSep=1.-smoothstep(0.012,0.044,min(bandV,1.-bandV));
 float trackMask=smoothstep(0.0,0.035,bandV)*smoothstep(1.0,0.965,bandV);

 vec3 liveColor=mix(vec3(1.,.28,.12),vec3(1.,.58,.24),clamp(bass,0.,1.));
 float onAirMask=step(0.87,wrapU)*step(wrapU,0.916)*inBand;
 vec3 indInk=mix(mix(gleam,vec3(1.,.88,.64),0.48),liveColor,onAirMask);

 float inkMask=clamp(texVal.r*inBand*trackMask*(0.48+0.52*contrast),0.,1.);
 float indMask=clamp(ind.x*inBand*trackMask*(0.50+0.50*contrast),0.,1.);

 vec3 col=baseBody;
 col+=gleam*(rails*0.26+ticks*0.24)*trackMask*contrast;
 col+=mix(gleam,vec3(1.,.94,.84),0.45)*carrierGleam*(rails*0.36+ticks*0.38+inBand*0.10)*trackMask*contrast;
 col+=lightTint*(edgeSep*0.075);
 col+=gleam*(texVal.g*inBand*trackMask*(0.24+0.28*bass+0.18*tunePulse))*contrast;
 col=mix(col,ink*(0.96+0.22*bass+0.10*carrierGleam),inkMask);
 col+=indInk*(ind.y*inBand*trackMask*(0.40+0.44*bass));
 col=mix(col,indInk*(1.08+0.28*bass),indMask);
 return col;
}
#endif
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

 float contrast=mix(0.45,1.0,clamp(grain,0.,1.));
 vec3 ink=mix(vec3(1.,.98,.93),gleam,0.18);
 // Deeper satin smoked-glass body across all 6 forms so marquee ink pops cleanly day & night.
 vec3 bodyBase=mix(core*0.64,outc*0.28+tint*0.09,0.72);
 bodyBase+=gleam*(fr*0.36+0.07*top);

 // 1. Tubular broadcast marquee for the 5 closed curves (Knot, Figure eight, Flower, Ring, Loops).
 // Cross-fade cleanly through the smoked-glass body when loop counts change so text never double-exposes.
 vec3 tubeColor=bodyBase;
 float tubeW=max(0.,1.-vOrb);
 if(tubeW>0.001){
   float bandPos=vTubeUv.y*2.0;
   float bandIdx=floor(bandPos);
   float bandV=fract(bandPos);
   float sumRep=max(vRepW.x+vRepW.y+vRepW.z,1e-4);
   vec3 rw=vRepW/sumRep;
   float domW=max(rw.x,max(rw.y,rw.z));
   float clarity=smoothstep(0.56,0.90,domW);
   // Pick the dominant integer loop count for a single crisp marquee at every morph moment.
   float reps=1.0;
   float bandScale=1.12;
   if(rw.y>=rw.x && rw.y>=rw.z){
     // 2 loops (one L=16.40 r=0.375 => 1.16, flower L=13.64 r=0.287 => 1.06)
     reps=2.0;
     bandScale=1.14;
   } else if(rw.z>=rw.x && rw.z>=rw.y){
     // 3 loops (coil L=16.69 r=0.266 => 1.21)
     reps=3.0;
     bandScale=1.24;
   } else {
     // 1 loop (two L=10.35 r=0.427 => 1.04, halo L=8.09 r=0.375 => 1.17)
     reps=1.0;
     bandScale=1.12;
   }
   vec3 litTube=tubeMarqueeLayer(reps,bandScale,vTubeUv.x,bandV,bandIdx,bodyBase,ink,gleam,lightTint,contrast);
   tubeColor=mix(bodyBase,litTube,clarity)+mix(lightTint,vec3(1.),0.35)*fr*0.28;
 }

 // 2. Equatorial broadcast marquee for the Sphere (orb).
 vec3 orbColor=bodyBase;
 if(vOrb>.001){
   vec3 on=normalize(vOrbDir);
   float frontMask=smoothstep(-0.08,0.16,on.z);
   float dragPitch=clamp(orbDrag.x*0.32,-0.32,0.32);
   float lat=asin(clamp(on.y,-1.,1.))+dragPitch;
   float lon=atan(on.x,max(-1.,on.z));
   float tau=6.28318530718;

   // Primary equatorial band alternates gently between brand domain and active station
   // callsign, and snaps onto the station callsign while tuning.
   float mainBand=0.392;
   float rawMainU=(lon+3.14159265359)/tau + t*0.095 - orbDrag.y*0.18;
   float mainU=fract(rawMainU);
   float mainV=(lat/mainBand)*0.5+0.5;
   float inMain=smoothstep(-0.02,0.03,mainV)*smoothstep(1.02,0.97,mainV)*frontMask;
   float clampedMainV=clamp(mainV,0.,1.);
   vec3 brandMain=sampleAtlasRow(0.0,rawMainU,clampedMainV);
   vec3 callsignMain=sampleStation(rawMainU,clampedMainV);
   float mainStationBias=max(smoothstep(0.35,0.65,0.5+0.5*sin(t*0.22)),smoothstep(0.05,0.32,tunePulse));
   vec3 texMain=mix(brandMain,callsignMain,mainStationBias);
   vec2 indMain=broadcastIndicator(mainU,clampedMainV);

   // Counter-scrolling secondary bands above & below carry the active station callsign
   float secBand=0.25;
   float secOffset=0.58;
   float rawSecU=(lon+3.14159265359)/tau - t*0.042 - orbDrag.y*0.12 + 0.37;
   float topV=((lat-secOffset)/secBand)*0.5+0.5;
   float botV=((lat+secOffset)/secBand)*0.5+0.5;
   float inTop=smoothstep(-0.02,0.04,topV)*smoothstep(1.02,0.96,topV)*frontMask;
   float inBot=smoothstep(-0.02,0.04,botV)*smoothstep(1.02,0.96,botV)*frontMask;
   vec3 texTop=sampleStation(rawSecU,clamp(topV,0.,1.));
   vec3 texBot=sampleStation(rawSecU,clamp(botV,0.,1.));

   // Tight framing dial rails flanking the glyph cap height
   float railTop=1.-smoothstep(0.004,0.013,abs(lat-0.252));
   float railBot=1.-smoothstep(0.004,0.013,abs(lat+0.252));
   float rails=(railTop+railBot)*frontMask;
   float ticks=(texMain.b*inMain)*0.68;

   // Travelling carrier gleam wave sweeping across rails & ticks during tuning
   float orbCarrierPos=fract((1.0-tunePulse)*1.35);
   float orbGleamDist=abs(fract(mainU-orbCarrierPos+0.5)-0.5);
   float orbCarrierGleam=exp(-orbGleamDist*orbGleamDist*90.0)*tunePulse*frontMask;

   // Fine latitude hairlines in polar caps so the sphere stays sculpted
   float polarFade=smoothstep(0.80,0.95,abs(lat));
   float poleLines=(0.5+0.5*cos(lat*46.))*polarFade*0.09;

   vec3 orbBase=bodyBase+lightTint*(0.06*poleLines);
   float mainText=texMain.r*inMain;
   float mainGlow=texMain.g*inMain;
   float indSolid=indMain.x*inMain;
   float indGlow=indMain.y*inMain;
   float secText=texTop.r*inTop+texBot.r*inBot;
   float secGlow=texTop.g*inTop+texBot.g*inBot;

   vec3 secInk=mix(lightTint,gleam,0.45);
   vec3 liveColor=mix(vec3(1.,.28,.12),vec3(1.,.58,.24),clamp(bass,0.,1.));
   float onAirMask=step(0.87,mainU)*step(mainU,0.916)*inMain;
   vec3 indInk=mix(mix(gleam,vec3(1.,.88,.64),0.48),liveColor,onAirMask);

   orbColor=orbBase;
   orbColor+=gleam*(rails*0.26+ticks*0.24)*contrast;
   orbColor+=mix(gleam,vec3(1.,.94,.84),0.45)*orbCarrierGleam*(rails*0.36+ticks*0.38+inMain*0.10)*contrast;
   orbColor+=secInk*(secGlow*(0.08+0.12*tunePulse)+secText*(0.20+0.18*tunePulse))*contrast;
   orbColor+=gleam*(mainGlow*(0.24+0.28*bass+0.18*tunePulse))*contrast;
   orbColor=mix(orbColor,ink*(0.96+0.22*bass+0.10*orbCarrierGleam),clamp(mainText*(0.46+0.54*contrast),0.,1.));
   orbColor+=indInk*(indGlow*(0.42+0.44*bass));
   orbColor=mix(orbColor,indInk*(1.08+0.28*bass),clamp(indSolid*(0.48+0.52*contrast),0.,1.));
   orbColor+=mix(lightTint,vec3(1.),0.35)*fr*0.28;
 }

 // Cleanly dip through the smoked-glass body when transitioning between tube and sphere
 // so the two different text projections never double-expose mid-morph.
 float orbClarity=smoothstep(0.56,0.92,vOrb);
 float tubeClarity=smoothstep(0.56,0.92,1.-vOrb);
 vec3 baseWithRim=bodyBase+mix(lightTint,vec3(1.),0.35)*fr*0.28;
 outc=mix(baseWithRim,tubeColor,tubeClarity);
 outc=mix(outc,orbColor,orbClarity);

 #ifdef RIVER
   float haze=1.-smoothstep(-1.92,.78,vPosition.y);
   outc=mix(outc*.785+gleam*.082,lightTint*.45+.21,.16*haze);
   outc+=gleam*(.052+.055*bass);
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
  const marqueeTexture = createMarqueeTexture();
  let uniforms = {
    first: new T.Vector3(),
    second: new T.Vector3(),
    orbDrag: new T.Vector2(),
    orbMarquee: marqueeTexture,
    stationFrom: r.ch + 1,
    stationTo: r.ch + 1,
    stationMix: 1,
    tunePulse: 0,
    tuneSlide: 0,
    tuneDir: 1,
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
  let lastCh = r.ch;
  let tuning = false;
  let mixAge = 0;
  let pulseAge = 0;
  return {
    mesh,
    get tunePulse() {
      return ui.reduced ? 0 : u.tunePulse.value;
    },
    draw(t, dt, x, y, knot, zoom, weights) {
      const ch = r.ch;
      u.first.value.fromArray(weights);
      u.second.value.fromArray(weights, 3);
      u.orbDrag.value.set(x, y);
      if (initial) {
        lastCh = ch;
        u.stationFrom.value = u.stationTo.value = ch + 1;
        u.stationMix.value = 1;
        u.tunePulse.value = 0;
        u.tuneSlide.value = 0;
        u.tuneDir.value = 1;
        tuning = false;
      } else if (ui.reduced) {
        lastCh = ch;
        u.stationFrom.value = u.stationTo.value = ch + 1;
        u.stationMix.value = 1;
        u.tunePulse.value = 0;
        u.tuneSlide.value = 0;
        tuning = false;
      } else if (ch !== lastCh) {
        const dir = ((ch - lastCh + 3) % 3) === 1 ? 1 : -1;
        u.stationFrom.value = lastCh + 1;
        u.stationTo.value = ch + 1;
        u.stationMix.value = 0;
        u.tunePulse.value = 1;
        u.tuneDir.value = dir;
        u.tuneSlide.value = dir * 0.28;
        mixAge = 0;
        pulseAge = 0;
        tuning = true;
        lastCh = ch;
      } else if (tuning) {
        const stepDt = Math.max(0, dt);
        mixAge += stepDt;
        pulseAge += stepDt;
        const mu = clamp(mixAge / 0.62);
        u.stationMix.value = mu * mu * (3 - 2 * mu);
        const pu = clamp(pulseAge / 0.78);
        u.tunePulse.value = (1 - pu) * (1 - pu);
        u.tuneSlide.value *= Math.exp(-stepDt * 6.5);
        if (mu >= 1 && pu >= 1 && Math.abs(u.tuneSlide.value) < 1e-4) {
          u.stationFrom.value = u.stationTo.value;
          u.stationMix.value = 1;
          u.tunePulse.value = 0;
          u.tuneSlide.value = 0;
          tuning = false;
        }
      }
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
      marqueeTexture.dispose();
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
    get tunePulse() {
      return art.tunePulse;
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
