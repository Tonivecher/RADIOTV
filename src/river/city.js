import * as T from 'three';
import { cityVisibility } from './cityVisibility.js';
import { avenueTree, balustrade, frontageDetails, highrise, paintFrontage, paintStreets } from './cityArchitecture.js';
import { buildLandmarks, skylineHeight } from './landmarks.js';

// Raw atlas channels: diffuse wall, specular glass, room lighting.
// Sampling a mip chain avoids flicker as individual floors go below one pixel.
function facadeAtlas(random) {
  const size = 2048,
    c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { alpha: false });
  const rect = (x, y, w, h, r, b = 0, e = 0) => {
    g.fillStyle = 'rgb(' + Math.floor(r) + ',' + Math.floor(b) + ',' + Math.floor(e) + ')';
    g.fillRect(x, y, w, h);
  };
  for (let k = 0; k < 16; k++) {
    const style = k % 4;
    g.save();
    g.translate((k % 4) * 512, Math.floor(k / 4) * 512);
    rect(0, 0, 512, 512, 132);
    const step = style === 0 ? 32 : 16;
    const office = style === 1 || style === 2;
    for (let i = 0; i < 512; i += 16) {
      const hall = random(),
        floor = office && hall < 0.13;
      const lights = (office ? 0.18 : 0.14) * (0.4 + random() * 1.25);
      for (let j = 0; j < 512; j += step) {
        const light = floor ? random() < 0.86 : random() < lights;
        const bright = light ? 93 + random() * 155 : 0;
        const recess = style === 3 && j % 96 === 0;
        const a = office ? 1 : style === 3 ? 3 : 5;
        let x = j + a,
          y = i + (office ? 1 : 3),
          w = step - 2 * a,
          h = office ? 13 : 10;
        if (!recess) {
          rect(j, i, step, 16, 100 + random() * 70);
          rect(j, i, step, 1, 69);
          if (style === 3) rect(j, i, 2, 16, 220);
          if (style === 0 && i % 48 === 0) rect(j, i + 14, step, 2, 215);
        } else rect(j, i, step, 16, 42);
        const reflection = 125 + random() * 124;
        rect(x - 1, y - 1, w + 1, h + 1, 19);
        rect(x, y, w, h, 7, reflection, bright);
        rect(x, y, w, 2, 9, reflection * 0.91, bright * 1.14);
        if (office || style === 0) {
          rect(x, y + h - 3, w, 3, 14, reflection * 0.8, bright * 0.4);
          rect(x + Math.floor(w * 0.5), y, 1, h, 65);
        }
        if (light) {
          rect(x + Math.floor(random() * w * 0.42), y + h - 5, 3, 5, 21, 39, bright * 0.14);
          if (random() < 0.37) rect(x, y + 1, w, 3, 115, 55, bright * 0.13);
        }
        if (style === 2) rect(j, i + 14, step, 1, 145, 116);
      }
    }
    g.restore();
  }
  paintFrontage(g, rect);
  const texture = new T.CanvasTexture(c);
  texture.anisotropy = 4;
  return texture;
}

// The shore repeats in whole city blocks, never individual vertices. A single
// anchor keeps each facade, its roof fixtures and lights together at the seam.
const bankProjection = `
attribute float station;
uniform float time,bank,distant;
float atSeam(float x){
  return smoothstep(655.,822.,abs(x-position.x+station-cameraPosition.x));
}
float onBank(vec4 data){
  if(data.w!=0.)return cameraPosition.x+mod(time*data.w+data.z+122.-bank,1664.)-832.;
  if(station< -15000.)return cameraPosition.x;
  if(station< -5000.)return cameraPosition.x-distant;
  return cameraPosition.x+mod(station-bank+832.,1664.)-832.-station;
}`;
const vertex = `
attribute vec4 info;
attribute vec3 tone;
varying vec3 vWorld,vFace,vTone;
varying vec4 vInfo;
varying vec2 vUV;
${bankProjection}
void main(){
  vec3 p=position;
  p.x+=onBank(info);
  vWorld=p;
  vFace=normal;
  vInfo=info;
  // Lose the silhouette in the distance before a whole lot wraps to the
  // other end of the river. Use the same bank offset in the mirror pass.
  if(station> -5000.&&(info.x==3.||info.x>=5.||info.x==2.))vInfo.w=atSeam(p.x);
  vUV=uv;
  vTone=tone;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const fragment = `
uniform sampler2D facades;
uniform vec3 sun, warm, haze, zenith;
uniform float night,bank,lamps;
varying vec3 vWorld,vFace,vTone;
varying vec4 vInfo;
varying vec2 vUV;
float joint(float value,float interval,float width){
  float x=value/interval;
  float aa=max(fwidth(x),.001), edge=abs(fract(x+.5)-.5);
  return (1.-smoothstep(width,width+aa,edge))*(1.-smoothstep(.24,.56,aa));
}
vec3 paving(vec2 p,vec3 stone){
  float row=floor(p.y/2.);
  float slab=cos(p.y*1.12)*cos(p.x*(6.2831853*164./1664.)+row*2.7);
  float seams=max(joint(p.y,2.,.026),joint(p.x+row*2.,4.,.017));
  return stone*(1.+slab*.053-.173*seams);
}
vec3 streetMap(float x,float edge,float north){
  vec2 texel=vec2(520.+mod(x,1664.)*(1520./1664.),1036.+north*256.+clamp(edge,-5.,139.)*1.65);
  return textureLod(facades,vec2(texel.x,2048.-texel.y)/2048.,.65).rgb;
}
vec3 shoreSurface(float x,float edge,vec3 sky){
  float north=step(0.,vWorld.z);
  vec3 stone=paving(vec2(x,edge),vec3(.62,.54,.43));
  vec3 promenade=paving(vec2(x,edge),vec3(.57,.48,.38));
  vec3 road=vec3(.249,.266,.271)*(.95+.05*cos(x*(6.2831853*45./1664.)));
  float crossway=1.-smoothstep(2.4,3.8,abs(mod(x+19.,52.)-26.));
  float verge=smoothstep(16.,17.,edge)*(1.-smoothstep(29.,30.,edge))*(1.-crossway);
  float curb=max(1.-smoothstep(.31,.60,abs(edge-4.1)),1.-smoothstep(.26,.55,abs(edge-15.15)));
  vec3 gardens=vec3(.27,.35,.20)*(.92+.08*cos(x*(6.2831853*29./1664.)+cos(edge*.44)));
  vec3 surface=mix(stone,mix(road,promenade,north),smoothstep(3.65,4.35,edge));
  surface=mix(surface,stone,smoothstep(14.55,15.4,edge));
  surface=mix(mix(surface,gardens,verge),vec3(.64,.59,.48),curb*.76);
  float frontage=smoothstep(29.,31.,edge)*(1.-smoothstep(52.,59.,edge));
  vec3 apron=paving(vec2(x,edge),vec3(.47,.415,.345));
  surface=mix(surface,apron,frontage*.74);
  float serviceStreet=smoothstep(57.,60.,edge)*(1.-smoothstep(66.,68.,edge));
  surface=mix(surface,vec3(.382,.354,.314),smoothstep(39.,53.,edge));
  surface=mix(surface,road,serviceStreet*.61);
  surface=mix(surface,mix(stone,road,.63),smoothstep(69.,70.,edge)*(1.-smoothstep(72.,73.,edge))*.63);
  float fixture=mix(-729.,-819.,north);
  vec2 delta=vec2(mod(x-fixture+13.,26.)-13.,edge-3.1);
  float pool=exp(-dot(delta,delta*vec2(.036,.054)));
  float marking=joint(edge-9.83,10.,.016)*smoothstep(.41,.59,cos(x*(6.2831853*208./1664.)));
  surface=mix(surface,vec3(.83,.78,.62),.82*marking*(1.-north)*step(5.,edge)*step(edge,14.));
  vec3 lot=streetMap(x,edge,north);
  vec2 dir=vec2(sun.x,sun.z*(north*2.-1.));
  float sunlight=max(0.,sun.y);
  float shade=0.;
  // Sample the height field towards the moving sun. Occlusion only affects
  // the direct component. The warm display spill survives in the shade.
  for(int i=1;i<=3;i++){
    float stepSize=float(i*i)*2.65;
    vec2 sampleAt=vec2(x,edge)+dir*stepSize;
    float height=streetMap(sampleAt.x,sampleAt.y,north).r*63.75;
    shade=max(shade,smoothstep(.15,3.8,height-stepSize*sunlight));
  }
  vec3 light=sky*.86+warm*sunlight*(.88-.74*shade)+vec3(.108,.10,.079);
  return surface*light*(1.-.56*lot.g)+lamps*(pool*vec3(.35,.211,.09)+lot.b*vec3(.41,.215,.079));
}
void main(){
  vec3 toCam=cameraPosition-vWorld;
  float d=length(toCam);
  vec3 v=toCam/d;
  vec3 n=normalize(vFace);
  float side=max(0.,dot(n,sun));
  float lit=.45+.12*n.y+.19*n.x;
  vec3 sky=zenith*.35+vec3(.13,.16,.20);
  vec3 base=vTone*(sky*lit + warm*(.51-.22*night)*side);
  float alt=smoothstep(-6.,46.,vWorld.y);
  float directSun=pow(max(0.,dot(-v,sun)),8.);
  float backlight=pow(max(0.,dot(reflect(-v,n),sun)),28.);
  vec3 hazeColor=mix(haze*vec3(.75,.81,.94),haze,directSun*.82);
  float air=1.-exp(-.00092*max(0.,d-105.)*(1.15-.27*alt));
  if(vInfo.w>0.&&(vInfo.x==3.||vInfo.x>=5.||vInfo.x==2.)){
    float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
    if(grain<vInfo.w)discard;
  }
  if(vInfo.x==3.||vInfo.x>=5.){
    if(vInfo.x==5.||vInfo.x==6.){
      float x=mod(vWorld.x-cameraPosition.x+bank,1664.);
      float edge=abs(vWorld.z)-170.;
      vec3 court=paving(vec2(x,vWorld.z),vTone);
      base=vInfo.y<0. ? shoreSurface(x,edge,sky) :
        court*(sky*1.04+warm*max(0.,sun.y)*.65+vec3(.12,.106,.091))+
        lamps*vInfo.y*vec3(.10,.066,.028);
      if(vInfo.x==6.){
        // A feathered contact footprint shares the receiving surface's colour.
        // Its vertices wrap with the object casting it.
        vec2 q=vUV*vUV;
        float shadow=1.-smoothstep(.025,.96,dot(q,q));
        base*=1.-shadow*(.43+.09*(1.-night));
      }
    }else if(vInfo.x==7.){
      vec3 tiles=texture2D(facades,vUV).rgb;
      float high=smoothstep(-5.84,12.,vWorld.y);
      float fresnel=pow(1.-clamp(dot(n,v),0.,1.),2.);
      vec3 wall=vTone*(sky*(.87+.22*n.x+.09*n.z)+warm*side*.8+vec3(.186,.154,.118));
      vec3 glass=mix(sky,hazeColor,.33)*(.37+.44*fresnel+.25*side)+warm*.43*backlight;
      vec3 detail=wall*(.025+tiles.r*1.52)+glass*tiles.g;
      base=detail*(.59+.41*high);
      base+=tiles.b*(.042+lamps*1.38)*mix(vec3(1.,.59,.248),vec3(.87,.86,.75),step(.69,vInfo.z));
      base+=wall*vec3(.9,.48,.2)*lamps*(1.-high)*.38;
      float bay=fract(vUV.x*64.);
      float storey=fract(vUV.y*64.);
      float reveal=smoothstep(.025,.25,bay)*(1.-smoothstep(.87,.99,bay));
      float eaves=smoothstep(.69,.96,storey);
      float relief=(.12*reveal-.17*eaves)*(1.-smoothstep(.12,.46,fwidth(vUV.x*64.)));
      base*=.98+relief;
    }else if(vInfo.x==9.){
      // Street glass, steel jambs, transom and recessed display lights.
      float bay=floor(vUV.x/2.1);
      float room=fract(sin(bay*33.1+vInfo.y*81.)*753.69);
      float bars=max(joint(vUV.x,2.1,.037),joint(vUV.y-.21,2.32,.031));
      float shade=smoothstep(.04,.44,vUV.y)*(1.-smoothstep(2.24,3.8,vUV.y));
      float blind=smoothstep(.42,.48,room);
      float display=1.-smoothstep(.17,.48,abs(vUV.y-1.6)+.17*abs(mod(vUV.x,2.1)-1.05));
      float stripe=joint(vUV.y-.45,.85,.063);
      vec3 window=mix(sky,hazeColor,.63)*(.125+.24*room)+warm*backlight*.27;
      vec3 inside=mix(vec3(1.,.52,.185),vec3(1.,.83,.56),room);
      window+=inside*(.085+1.12*lamps)*(.23+.65*blind)*shade*(1.-.48*stripe);
      window+=inside*(.04+lamps*.74)*display*step(.62,room);
      window+=vec3(.045,.072,.089)*(.5+.5*side)*(1.-night);
      base=mix(window,vTone*(.082+.16*side),bars);
    }else if(vInfo.x==10.){
      vec3 foliage=texture2D(facades,vUV).rgb;
      if(foliage.b<.41)discard;
      float shade=foliage.r+.34*foliage.g;
      base=vTone*(sky*(.62+shade)+warm*(.22+.78*max(sun.y,side))*foliage.g*1.27+.11)*shade;
      base+=vec3(.121,.07,.016)*lamps*shade*(1.-smoothstep(-5.,3.,vWorld.y));
    }else if(vInfo.x==11.){
      float top=smoothstep(.85,1.,vUV.y);
      float u=vInfo.z>.5 ? mod(vWorld.x-cameraPosition.x+bank,1664.) : vUV.x;
      float metal=max(top,max(joint(u,1.3,.047),joint(vUV.y,.67,.092)));
      if(metal<.33)discard;
      base=vTone*(sky+warm*side+.24)+.135*top*sky;
      if(vInfo.z>.5)base+=(.12+.26*side)*top*vec3(.77,.60,.39);
    }else if(vInfo.x==12.){
      float stripe=joint(vUV.x,.81,.128);
      base=mix(vTone,vec3(.95,.88,.68),step(1.5,vInfo.z)*stripe);
      base*=sky*(1.+.26*n.y)+warm*side*.74+vec3(.148,.118,.098);
      base+=lamps*vTone*.23;
    }else if(vInfo.x==13.){
      // Pane spacing stays fixed as the tower narrows. Vertical gradients
      // reflect the sky above the darker silhouettes of the next street.
      // Sample the existing office atlas with continuous derivatives even
      // at a repeat. Far windows integrate to a stable floor instead of dots.
      vec2 storey=vUV/vec2(2.35,3.65);
      vec2 atlas=vec2(544.,32.)+mod(vec2(storey.x+floor(vInfo.y*83.),-storey.y),28.)*16.;
      vec2 surface=vec2(atlas.x,2048.-atlas.y)/2048.;
      vec3 panes=textureGrad(facades,surface,dFdx(storey)/128.,dFdy(storey)/128.).rgb;
      float seed=panes.g;
      float office=vInfo.y;
      float story=joint(storey.y,1.,.096);
      float pier=joint(storey.x,1.,.026);
      float frame=max(story,pier);
      float reflectedHorizon=smoothstep(.035,.31,-v.y+.025*seed+.088*n.x+.054*sin(vUV.x*.23+office*31.));
      float fresnel=pow(1.-clamp(dot(n,v),0.,1.),2.);
      vec3 tinted=mix(vTone*sky,hazeColor,.12+.57*reflectedHorizon);
      vec3 skyglass=tinted*(.42+.26*n.x+.17*n.z+.21*seed+.35*fresnel)+warm*backlight*.8;
      vec3 mullion=vTone*(sky*(.65+.21*n.x)+warm*side*.56+.07);
      base=mix(skyglass,mullion,frame);
      float light=panes.b*(.94+.37*office);
      vec3 roomLight=mix(vec3(1.,.656,.315),vec3(.63,.785,.925),step(.875,office));
      base+=roomLight*light*(1.-frame)*(.07+lamps*1.09);
    }else{
      float flood=vInfo.y*lamps;
      float facing=.79-.16*n.x+.09*n.z;
      base=vTone*(sky*(facing+.29*n.y)+warm*side*.72+vec3(.133,.125,.11));
      base+=vTone*vec3(1.,.79,.54)*flood*(.75+.17*n.z-.10*n.x);
      if(vInfo.z==-6.)base+=vTone*sky*(.14+.09*max(0.,-n.y))*(1.-.78*night);
      if(vInfo.z==-1.){
        base*=1.-.16*joint(vWorld.y,.625,.080);
      }else if(vInfo.z==-4.){
        float glint=pow(max(0.,dot(reflect(-v,n),sun)),12.);
        base+=vTone*(sky*.18+warm*glint*.48)*(1.-.63*night);
        base+=max(0.,flood-.54)*vec3(1.,.51,.162)*(1.+.38*side);
      }else if(vInfo.z>0.){
        // The landmark elevations keep their original storey heights even
        // though the riverfront atlas now devotes twice the texels to a floor.
        vec2 tower=vec2(vUV.x,2.*vUV.y);
        vec2 panel=vec2(tower.x,(32.+mod(tower.y*2048.,448.))/2048.);
        vec3 tiles=textureGrad(facades,panel,dFdx(tower),dFdy(tower)).rgb;
        float fresnel=pow(1.-clamp(dot(n,v),0.,1.),2.);
        vec3 glass=mix(sky,hazeColor,.34+.21*alt)+warm*(.35*backlight+.04)*side;
        glass*=.51-.30*n.x+.22*n.z+.38*side+.24*fresnel+.24*alt;
        glass+=vInfo.z*vec3(.021,.055,.082)*(1.-night);
        base=mix(base*(.50+.78*tiles.r),glass*(.39+.65*vInfo.z),tiles.g);
        base+=tiles.b*vec3(.92,.8,.63)*(.035+.68*lamps);
      }
    }
  }else if(vInfo.x==4.){
    float x=mod(vWorld.x-cameraPosition.x+bank,1664.);
    if(n.y>.5)base=shoreSurface(x,abs(vWorld.z)-170.,sky);
    else{
      float row=floor((vWorld.y+8.)/1.26);
      float bonds=max(joint(vWorld.y+8.,1.26,.041),joint(x+row*2.,4.,.021));
      float stain=smoothstep(-9.24,-7.12,vWorld.y);
      float fixture=vWorld.z>0. ? -819. : -729.;
      vec2 delta=vec2(mod(x-fixture+13.,26.)-13.,vWorld.y+6.53);
      float pool=exp(-dot(delta,delta*vec2(.078,.42)));
      base=vTone*(sky*.92+warm*side*.54+vec3(.105,.092,.073))*
        (.61+.39*stain)*(1.-.24*bonds+.072*cos(x*(6.2831853*77./1664.)+row*1.82));
      base+=lamps*pool*smoothstep(.02,.42,-vWorld.y-5.8)*vec3(.47,.263,.093);
    }
  }else if(vInfo.x>1.5){
    base=vTone*(sky*(.69+.19*n.y)+warm*side*.48+vec3(.07,.084,.043));
  }else if(vInfo.x>.5){
    vec3 tiles=texture2D(facades,vUV).rgb;
    float glass=vInfo.y;
    float fresnel=pow(1.-clamp(dot(n,v),0.,1.),2.);
    vec3 coolSky=mix(sky,vec3(.32,.44,.55),.45-.36*night);
    vec3 spec=mix(coolSky,hazeColor,.17+.5*alt+.19*n.x);
    spec+=vec3(.04,.081,.13)*glass*(1.-n.x);
    float bands=.42+.055*sin(vWorld.y*.36+vInfo.z*18.)+.31*alt+.23*n.x;
    vec3 reflected=spec*(bands+.31*fresnel+.35*backlight);
    reflected+=warm*.43*backlight*(1.-.7*night);
    vec3 opaque=base*(.21+tiles.r*1.37);
    vec3 glazing=reflected*mix(.45,1.04,glass)*(.86+.21*n.z);
    base=mix(opaque,glazing,tiles.g*.94);
    base*=.56+.44*smoothstep(-6.,17.,vWorld.y);
    base+=warm*(.06+.07*n.x)*glass*smoothstep(.72,1.,vInfo.z)*(.3+.7*alt)*(1.-night);
    vec3 interior=mix(vec3(1.,.68,.37),vec3(.86,.95,1.),float(vInfo.z>.69));
    // The buildings light up at slightly different levels of twilight.
    float lightOn=smoothstep(.04+vInfo.z*.41,.65+vInfo.z*.32,lamps);
    base+=interior*tiles.b*(.113+.81*lightOn+night*.54);
  }else if(vInfo.x<-.5){
    base=vTone;
  }else{
    base+=vTone*.062;
  }
  // Lower contrast before the dithered ends of the moving shore, where
  // window highlights would otherwise sparkle against the distant blocks.
  if(vInfo.w>0.&&(vInfo.x==3.||vInfo.x>=5.||vInfo.x==2.)){
    base=mix(base,hazeColor*(.37+.22*alt),smoothstep(0.,.61,vInfo.w)*.85);
  }
  base=mix(base,hazeColor,air*.95);
  gl_FragColor=vec4(base,1.);
}`;

const lightVertex = `
  attribute vec4 info;
  attribute vec3 tone;
  varying vec3 vLight;
  ${bankProjection}
  uniform float night,lamps;
  uniform float focal;
  void main(){
    vec3 p=position;
    p.x+=onBank(info);
    vec4 projected=projectionMatrix*viewMatrix*vec4(p,1.);
    float d=max(50.,projected.w);
    float span=info.x*focal/d;
    gl_PointSize=clamp(span,3.,42.);
    gl_Position=projected;
    vLight=tone*clamp(span/3.,.14,1.)*exp(-d*.00069)*(.12+.76*lamps+.42*night);
    if(info.y>0.)vLight*=1.-atSeam(p.x);
  }`;
const lightFragment = `
varying vec3 vLight;
void main(){
  vec2 q=gl_PointCoord*2.-1.;
  float r=dot(q,q);
  float a=exp(-r*72.)*1.37+exp(-r*7.)*.29+exp(-r*3.)*.075;
  gl_FragColor=vec4(vLight,min(a,1.));
}`;

export function createCity(scene, light) {
  let seed = 84651;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const range = (a, b) => a + (b - a) * random();
  const base = -5.84;
  const bronze = [0.71, 0.56, 0.45],
    slate = [0.36, 0.41, 0.49],
    dark = [0.14, 0.175, 0.205],
    gray = [0.56, 0.54, 0.56];
  const amber = [1, 0.64, 0.27],
    white = [0.87, 0.94, 1],
    red = [1, 0.15, 0.046];
  const pos = [],
    norm = [],
    uv = [],
    tone = [],
    info = [],
    indices = [],
    lp = [],
    lt = [],
    li = [];
  const stations = [],
    lightStations = [],
    lotEnds = [];
  function anchor(x = -10000) {
    lotEnds.push(indices.length);
    while (stations.length < pos.length / 3) stations.push(x);
    while (lightStations.length < lp.length / 3) lightStations.push(x);
  }
  const facades = facadeAtlas(random), plots = [];
  // Canvas rows run down from the top. CanvasTexture uploads them flipped.
  const facadeV = (canvasY) => 1 - canvasY / facades.image.height;
  // Keep the established inland districts and traffic placements stable when
  // changing how many random samples are used for riverfront architecture.
  const southInlandSeed = 857017682;
  const quayFixturesSeed = 1632535718;
  const northFrontSeed = 582809772;
  const northInlandSeed = 937698132;
  const uniforms = { ...light, facades: { value: facades }, focal: { value: 940 } };
  const lamp = (x, y, z, diameter, c = amber, phase = 0, speed = 0, landmark = 0) => {
    lp.push(x, y, z);
    lt.push(...c);
    li.push(diameter, landmark, phase, speed);
  };
  const wall = (x0, z0, x1, z1, y, h, c, style = -1, phase = 0, speed = 0) => {
    const start = pos.length / 3,
      dx = x1 - x0,
      dz = z1 - z0,
      w = Math.hypot(dx, dz);
    const tiles = style >= 0;
    const waterfront = style >= 4;
    const row = tiles ? Math.floor(random() * 4) : 0;
    // The third row is dedicated to trees and the two street maps.
    // Preserve the original number of random draws per wall.
    const tile = waterfront ? style + 8 : style + 4 * (row % 2);
    const bays = waterfront ? Math.min(15, Math.max(1, Math.round(w / [3.15, 3.8, 3.2, 2.8][style - 4]))) : 0;
    const floors = Math.min(15, Math.max(1, Math.round(h / 3.6)));
    const ww = waterfront ? bays * 32 - 2 : Math.min(501, w * (style === 0 ? 7.8 : 5.1));
    const hh = waterfront ? floors * 32 - 2 : Math.min(480, Math.max(16, Math.round(h / 3.6) * 16));
    const offsetX = random(), offsetY = random();
    const u = ((tile % 4) * 512 + (waterfront ? 1 + 32 * Math.floor(offsetX * (17 - bays))
      : 5 + Math.floor(offsetX * (502 - ww)))) / 2048;
    const atlasTop = Math.floor(tile / 4) * 512 + (waterfront ? 1 + 32 * Math.floor(offsetY * (17 - floors))
      : 5 + Math.floor(offsetY * (502 - hh) / 16) * 16);
    const bottomV = facadeV(atlasTop + hh), topV = facadeV(atlasTop);
    const glass = style === 1 || style === 2 ? 0.95 : 0.33;
    const k = tiles ? random() : phase;
    pos.push(x0, y, z0, x1, y, z1, x1, y + h, z1, x0, y + h, z0);
    for (let n = 0; n < 4; n++) {
      norm.push(-dz / w, 0, dx / w);
      tone.push(...c);
      info.push(waterfront ? 7 : tiles ? 1 : style === -5 ? 4 : style === -6 ? 8 : style + 1,
        style === -6 ? .05 : glass, k, speed);
    }
    uv.push(u, bottomV, u + ww / 2048, bottomV, u + ww / 2048, topV, u, topV);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  };
  function block(x, y, z, w, h, d, c, style = -1, phase = 0, speed = 0) {
    // The camera can look back along either bank.
    wall(x - w / 2, z + d / 2, x + w / 2, z + d / 2, y, h, c, style, phase, speed);
    wall(x + w / 2, z + d / 2, x + w / 2, z - d / 2, y, h, c, style, phase, speed);
    wall(x - w / 2, z - d / 2, x - w / 2, z + d / 2, y, h, c, style, phase, speed);
    if (z > 0) wall(x + w / 2, z - d / 2, x - w / 2, z - d / 2, y, h, c, style, phase, speed);
    if (y + h > 7) {
      // Cap inland blocks so high passes can't see other windows through
      // their tops. The riverfront builds its own roofs and parapets.
      if (style < 0 || style >= 4) return;
      c = slate;
    }
    const start = pos.length / 3;
    pos.push(
      x - w / 2,
      y + h,
      z + d / 2,
      x + w / 2,
      y + h,
      z + d / 2,
      x + w / 2,
      y + h,
      z - d / 2,
      x - w / 2,
      y + h,
      z - d / 2
    );
    for (let i = 0; i < 4; i++) {
      norm.push(0, 1, 0);
      tone.push(...c);
      info.push(style === -5 ? 4 : style === -6 ? 8 : 0, 0, phase, speed);
      uv.push(0, 0);
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  function prism(x, y, z, r, h, sides, c, style = -1, angle = 0.28) {
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides + angle,
        b = ((i + 1) * Math.PI * 2) / sides + angle;
      wall(
        x + r * Math.cos(b),
        z + r * Math.sin(b),
        x + r * Math.cos(a),
        z + r * Math.sin(a),
        y,
        h,
        c,
        style
      );
    }
  }

  // Append flat-shaded panels to the existing mesh. Both the main and
  // mirrored cameras see the same geometry, including the open arcades.
  const normal = new T.Vector3(),
    edge = new T.Vector3(),
    origin = new T.Vector3();
  function face([r, g, b, flood, glass = 0, mode = 3], ...points) {
    const start = pos.length / 3;
    origin.fromArray(points[0]);
    edge.fromArray(points[1]).sub(origin);
    normal.fromArray(points[2]).sub(origin);
    normal.crossVectors(edge, normal).normalize();
    const width = Math.min(480, edge.length() * (glass > 0.5 ? 10 : 13));
    const tile = glass > 0.5 ? 3 : 0;
    const offset = 8 + Math.floor(Math.abs(origin.x * 17 + origin.z * 41) % (496 - width));
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      pos.push(...p);
      norm.push(normal.x, normal.y, normal.z);
      tone.push(r, g, b);
      info.push(mode, flood, glass, 0);
      if (mode === 10) {
        const col = glass % 2, row = Math.floor(glass / 2);
        uv.push((col * 256 + (i === 1 || i === 2 ? 254 : 2)) / 2048,
          facadeV(1024 + row * 256 + (i < 2 ? 254 : 2)));
      } else if (mode >= 9) {
        uv.push(i === 1 || i === 2 ? edge.length() : 0, p[1] - (mode === 13 ? base : origin.y));
      } else if (mode === 6) {
        uv.push(i === 1 || i === 2 ? 1 : -1, i < 2 ? 1 : -1);
      } else {
        const px = tile * 512 + offset + (i === 1 || i === 2 ? width : 0);
        // Anchor all stepped faces to one floor grid, measured up from
        // the bottom of the detailed facade row.
        const py = facades.image.height - 7 - (p[1] - base) * (glass > 0.5 ? 3.6 : 4.1);
        uv.push(px / 2048, facadeV(py));
      }
    }
    indices.push(start, start + 1, start + 2);
    if (points.length === 4) indices.push(start, start + 2, start + 3);
  }
  const waterfrontPalette = [
    [[.98, .73, .43], [.75, .41, .25], [.99, .9, .71]],
    [[.65, .255, .164], [.55, .28, .187], [.81, .48, .271]],
    [[.94, .74, .55], [.96, .895, .75], [.55, .69, .601]],
    [[.59, .66, .66], [.44, .54, .62], [.83, .77, .63]],
  ];
  function pad(x, y, z, w, d, material) {
    face(material, [x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2],
      [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2]);
  }
  const shoreShadow = [0, 0, 0, -1, 0, 6];
  function riverfrontHouse(x, z, w, h, d, tint, style) {
    const bank = Math.sign(z);
    const front = z - bank * d / 2;
    plots.push([x, z, w, h, d, true]);
    pad(x, base + 0.031, z - bank * 0.85, w + 1.1, d + 7.8, shoreShadow);
    // Recessed shopfront glazing is under a projecting stone lintel.
    const glass = [...tint, Math.abs(x * .102) % 1, style, 9];
    const trim = tint.map((c) => c * 0.89);
    const sill = base + 0.28, lintel = base + Math.min(h * 0.58, 4.06);
    const a = x + bank * (w / 2 - 0.43), b = x - bank * (w / 2 - 0.43);
    const f = front - bank * 0.07;
    const masonry = (x, y, z, w, h, d, tint) => block(x, y, z, w, h, d, tint, -6);
    face(glass, [a, sill, f], [b, sill, f], [b, lintel, f], [a, lintel, f]);
    masonry(x, base, front, w, 0.34, 0.49, trim);
    masonry(x, lintel, front, w + 0.24, 0.43, 0.89, trim);
    for (let i = 0, bays = Math.max(2, Math.round(w / 8)); i <= bays; i++) {
      masonry(x + (i / bays - 0.5) * (w - 0.58), base, front,
        0.48 + 0.15 * (style % 2), lintel - base, 0.51, tint);
    }

    frontageDetails(face, x, base, z, w, h, d, style);
    const top = base + h;
    const roof = [[.174, .23, .315], [.34, .33, .285], [.61, .202, .088], [.165, .29, .31]][style];
    if (style === 0 || style === 2) {
      const eave = top + 0.16, ridge = top + Math.min(4.1, d * 0.19);
      const l = x - w / 2 - 0.23, r = x + w / 2 + 0.23;
      const f = z + d / 2 + 0.23, b = z - d / 2 - 0.23;
      const rl = x - w * 0.34, rr = x + w * 0.34;
      const tile = [...roof, 0.045];
      masonry(x, top - 0.13, z, w + 0.45, 0.29, d + 0.45, trim);
      face(tile, [l, eave, f], [r, eave, f], [rr, ridge, z], [rl, ridge, z]);
      face(tile, [r, eave, b], [l, eave, b], [rl, ridge, z], [rr, ridge, z]);
      face(tile, [l, eave, b], [l, eave, f], [rl, ridge, z]);
      face(tile, [r, eave, f], [r, eave, b], [rr, ridge, z]);
      masonry(rl + 1.4, ridge - 0.52, z, 0.81, 1.6, 0.89, trim);
    } else {
      pad(x, top + 0.015, z, w, d, [...roof, 0.025]);
      masonry(x, top - 0.36, z, w + 0.38, 0.34, d + 0.34, trim);
      const setback = style === 1 ? 0.53 : 0.65;
      masonry(x + w * 0.11, top + 0.02, z, w * setback, 1.87, d * 0.58, roof);
      if (top + 1.89 > 7) pad(x + w * 0.11, top + 1.89, z, w * setback, d * 0.58, [...roof, 0.03]);
    }
  }
  function district(x, z, w, h, d, repeat = false, frontage = false) {
    if (frontage) {
      // The frontage lots start 16.5 m before their original station.
      // Close the last parcel against the first across the bank period.
      const end = (z < 0 ? -765 : -810) - 16.5 + 1664;
      const left = x - 16.5;
      const parcel = Math.min(w, end - left);
      if (parcel < 8) return;
      x = left + parcel / 2;
      w = parcel * 0.79;
      d = Math.min(d, 27);
    }
    if (repeat) {
      h = skylineHeight(x, z, w, h, d);
      if (!h) return;
    }
    if (frontage) {
      // Preserve the gaps at monument approaches. Fill most of each of the
      // remaining parcels, with a continuous shopping street at ground level.
      const street = Math.sign(z) * (214 + (Math.abs(z) - 212) * .32);
      const width = w * 1.17;
      const limit = skylineHeight(x, street, width, h * 1.56 + 5.1, d);
      if (limit) {
        z = street;
        w = width;
        h = Math.min(limit, Math.round(limit / 3.6) * 3.6);
      }
    }
    const c = [bronze, gray, slate, [0.67, 0.53, 0.42], [0.37, 0.35, 0.37]][
      Math.floor(random() * 5)
    ];
    let style = Math.floor(random() * 4);
    // More pitched roofs on the promenade, more glass along the traffic side.
    if (frontage && z > 0 && style === 3 && Math.cos(x * .044) > -.35) {
      style = Math.sin(x * .1) > 0 ? 2 : 0;
    }
    const tint = frontage ? waterfrontPalette[style][Math.floor(Math.abs(x * 0.47) % 3)] : c;
    block(x, base, z, w, h, d, tint, frontage ? 4 + style : style);
    if (random() < 0.74) {
      const step = range(0.85, 3.8);
      if (!frontage) block(x, base + h, z, w * 0.73, step, d * 0.68, slate);
      if (random() < 0.5) {
        const height = range(1.6, 4.6);
        if (!frontage) block(x + w * 0.12, base + h + 1, z, w * 0.14, height, d * 0.34, dark);
      }
    }
    if (random() < 0.25) {
      const mast = range(4, 11.5);
      if (!frontage) block(x + w * 0.33, base + h, z, 0.31, mast, 0.36, slate);
    }
    if (random() < 0.29 && !frontage) block(x, base + h - 0.35, z, w + 0.6, 0.53, d + 0.5, gray);
    if (frontage) riverfrontHouse(x, z, w, h, d, tint, style);
    else if (Math.abs(z) > 335 || !repeat) {
      const limit = repeat ? skylineHeight(x, z, w, 162, d) : 164;
      highrise(face, x, base, z, w, h, d, style, limit);
    }
    anchor(repeat ? x : undefined);
  }
  // Successive districts, with a bend at the far end of the river.
  for (let row = 0; row < 3; row++) {
    const r = 2240 - row * 450;
    for (let a = -1.52; a < 2.82; a += range(0.015, 0.029)) {
      let d = r + range(-92, 112);
      const high = 0.62 + 0.24 * Math.cos(9 * a) + 0.14 * Math.sin(16 * a);
      district(
        -d * Math.cos(a),
        -d * Math.sin(a),
        range(28, 66),
        range(34, 98) * high + 17,
        range(30, 60)
      );
    }
  }
  for (let row = 0; row < 6; row++) {
    if (row === 1) seed = southInlandSeed;
    const r = 730 + row * 79;
    for (let a = -1.36; a < 0.28; a += range(0.036, 0.073)) {
      const radius = r + range(-14, 38);
      district(
        -Math.cos(a) * radius,
        -Math.sin(a) * radius,
        range(27, 52),
        range(13, 52) + row * 4,
        range(20, 46)
      );
    }
    for (let x = -765; x < 899;) {
      const w = range(16, 54),
        z = -213 - row * 84 - range(0, 39);
      const h = 7 + row * 4 + range(3, 14 + row * 5.25);
      district(x, z, w, h, range(17, 34), true, row === 0);
      x += w + range(2, 25);
    }
  }

  // Distant offices on the bend use parallax instead of the repeating bank.
  prism(-891, base, 113, 19.8, 82, 8, gray, 1);
  prism(-891, base + 82, 113, 20.2, 2.1, 8, slate);
  lamp(-891, base + 85, 113, 4.9, red);
  anchor();
  district(-861, 61, 44, 71, 37);

  buildLandmarks({
    base,
    face,
    anchor,
    lamp: (x, y, z, size, color) => lamp(x, y, z, size, color, 0, 0, 1),
  });

  // Embankment, coping, service wall, access lights and waterside road.
  const quay = -170;
  const quayStone = [0.56, 0.49, 0.41];
  block(-165, -19, quay - 128, 2190, 13.16, 256, quayStone, -5);
  block(-165, -6.27, quay, 2190, 0.48, 0.58, gray);
  block(-165, -8.28, quay, 2190, 0.39, 0.39, dark);
  balustrade(face, -1, base, -1260, 930);
  anchor(-20000);
  block(-997, -19, 70, 485, 13.10, 540, slate);
  anchor();
  seed = quayFixturesSeed;
  for (let x = -751; x < 913; x += 13) {
    block(x, -9.6, quay + 0.28, 0.57, 3.71, 0.55, dark);
    if (random() > 0.57) block(x, -6.16, quay + 0.16, 3.4, 0.28, 0.63, bronze);
    anchor(x);
  }
  for (let x = -729; x < 935; x += 26) {
    block(x, -5.8, quay - 1, 0.157, 6.1, 0.157, dark);
    block(x + 0.57, 0.23, quay - 1, 1.21, 0.19, 0.25, gray);
    lamp(x + 1.15, 0.22, quay - 0.85, 4.33, random() < 0.87 ? [1, 0.7, 0.39] : white);
    lamp(x, -6.42, quay + 0.44, 2.82, [1, 0.72, 0.44]);
    if (random() < 0.31) {
      block(x, base, quay - 18, 3.7, 2.71, 2.2, slate);
      block(x, base + 2.72, quay - 18, 4.6, 0.33, 3.4, dark);
    }
    anchor(x);
  }
  for (let i = 0; i < 54; i++) {
    const s = i % 2 ? 1 : -1,
      z = quay - 10 + 2 * s,
      phase = range(0, 1420),
      speed = s * (i % 3 ? 14 : 11),
      cx = 8;
    const car = [gray, slate, dark, bronze][i % 4];
    block(cx, -5.7, z, 4.33, 0.82, 1.92, car, -1, phase, speed);
    block(cx, -4.88, z, 2.8, 0.66, 1.62, slate, -1, phase, speed);
    lamp(cx + s * 2.18, -5.01, z + 0.78, 2.85, white, phase, speed);
    lamp(cx - s * 2.18, -5.01, z + 0.78, 2.25, red, phase, speed);
  }
  // Three low river launches, each following its own lane.
  // Match these positions to the small displacement wakes in river.js.
  for (const [phase, speed, z] of [
    [497, 5.4, -95],
    [858, -4.7, -68],
    [256, 6.2, -114],
  ]) {
    const sign = Math.sign(speed);
    function hull(x, y, dz, w, h, d, c, lit = false) {
      block(sign * x, y, z + dz, w, h, d, c, lit ? -2 : -1, phase, speed);
    }
    const deck = [0.93, 0.89, 0.76],
      waterline = [0.73, 0.27, 0.12];
    hull(-0.6, -9.69, 0, 14.4, 1.17, 4.46, slate);
    hull(-0.6, -9.41, 0, 14.5, 0.34, 4.49, waterline);
    for (let i = 0; i < 6; i++)
      hull(6.75 + i * 0.38, -9.52 + 0.08 * i, 0, 0.481, 1.08 - 0.04 * i, 4.29 - i * 0.63, slate);
    hull(0, -8.6, 0, 15, 0.36, 4.64, deck);
    hull(-0.75, -8.31, 0, 10.6, 1.45, 3.98, deck);
    hull(-0.95, -7.77, 0, 10.47, 0.97, 4.02, dark);
    for (let i = 0; i < 9; i++) {
      if (i !== 5)
        hull(-5.46 + i * 1.12, -7.69, 2.025, 0.94, 0.64, 0.04, [0.94, 0.704, 0.42], true);
      hull(-5.99 + i * 1.12, -7.77, 2.045, 0.061, 1, 0.08, gray);
    }
    hull(-1, -6.91, 0, 11.06, 0.27, 4.61, deck);
    hull(2.44, -6.66, 0, 3.47, 1.12, 3.13, gray);
    hull(2.5, -6.28, 0, 3.64, 0.74, 3.21, dark);
    hull(2.45, -5.57, 0, 3.99, 0.18, 3.69, deck);
    hull(2.19, -5.43, 0, 0.13, 1.85, 0.13, bronze);
    hull(-4.44, -6.7, 0, 1.21, 0.95, 1.73, slate);
    lamp(sign * 2.19, -3.56, z, 3.83, white, phase, speed);
    lamp(sign * 7.7, -8.2, z, 3.05, white, phase, speed);
    lamp(sign * -7.8, -8.41, z + 1.97, 2.71, red, phase, speed);
  }
  anchor();
  // Plant in groups with breaks at the cross paths and monument approaches.
  for (const bank of [-1, 1]) {
    for (let lot = 0; lot < 32; lot++) {
      for (let j = 0; j < (lot % 2 ? 2 : 3); j++) {
        const x = -833 + lot * 52 + [0, 10, 28][j] + 1.3 * Math.sin(lot * 4.7 + j);
        const z = bank * (190.4 + (j % 2) * 3);
        if (!skylineHeight(x, z, 8, 8, 10)) continue;
        const variant = (lot + j * 3) % 6;
        const h = 8.6 + variant * 1.04, r = 4.3 + variant * .53;
        pad(x + .37, base + .023, z + .24, 7.32, 2 * r + 1.5, shoreShadow);
        plots.push([x, z, 1.26 * r, .81 * h, r, false]);
        avenueTree(face, x, base, z, h, r, variant);
        anchor(x);
      }
    }
  }
  // Ferry landings and service ladders along the shore.
  for (let i = 0; i < 10; i++) {
    const x = -690 + i * 166.4;
    block(x, -9.62, quay + 3.3, 36, 0.94, 6.6, dark);
    block(x, -8.7, quay + 3.3, 36, 0.15, 6.83, gray);
    for (let j = -2; j < 3; j++) {
      block(x + j * 8, -9.71, quay + 6.87, 0.55, 2.1, 0.54, slate);
      if (Math.abs(j) === 2) lamp(x + 8 * j, -7.42, quay + 6.87, 2.1, [0.71, 0.89, 1]);
    }
    anchor(x);
  }
  // The return along the north shore opens onto a denser skyline with
  // an illuminated ferry quay. Share the original atlas and draw calls.
  block(0, -19, 298, 1870, 13.16, 256, quayStone, -5);
  block(0, -6.27, 170, 1870, 0.48, 0.58, gray);
  block(0, -8.28, 170, 1870, 0.39, 0.39, dark);
  balustrade(face, 1, base, -935, 935);
  anchor(-20000);
  for (let x = -819; x < 845; x += 26) {
    block(x, base, 171, 0.16, 6.1, 0.16, dark);
    block(x, 0.22, 170.6, 0.22, 0.14, 1.24, gray);
    lamp(x, 0.16, 169.92, 3.9, white);
    lamp(x, -6.42, 169.57, 3.4, amber);
    block(x, -9.6, 169.62, 0.46, 3.62, 0.6, dark);
    anchor(x);
  }
  for (let row = 0; row < 5; row++) {
    if (row === 0) seed = northFrontSeed;
    if (row === 1) seed = northInlandSeed;
    for (let x = -810; x < 830;) {
      const w = range(18, 53);
      const skyline = 0.62 + 0.38 * Math.sin(x * 0.037 + row * 0.24);
      district(
        x,
        212 + row * 75 + range(0, 29),
        w,
        range(13, 25 + row * 15) * skyline + row * 4,
        range(16, 34),
        true,
        row === 0
      );
      x += w + range(4, 23);
    }
  }
  for (let row = 0; row < 3; row++) {
    for (let a = -1.54; a < 1.55; a += range(0.034, 0.058)) {
      const r = 980 + row * 172 + range(-52, 48);
      district(
        r * Math.cos(a),
        r * Math.sin(a),
        range(32, 57),
        range(18, 78) * (0.75 + 0.23 * Math.cos(a * 14)),
        range(24, 49)
      );
    }
  }
  block(1050, -20, 0, 400, 14.10, 660, slate);
  anchor();
  // The cross streets lead to a second, lower row with planted courtyards.
  // Leave the avenues framing the six monuments free of new buildings.
  for (const dir of [-1, 1]) {
    for (let i = 0; i < 52; i++) {
      const x = i * 32 - 816 + dir * 4, z = dir * (255 + 3 * Math.cos(i * 5.9));
      const w = 24 + 6 * Math.sin(i * 2.1);
      const h = skylineHeight(x, z, w, 12 + 15 * random(), 16);
      if (h < 7) continue;
      const style = (i + 1) % 3;
      const tint = waterfrontPalette[style][Math.floor(random() * 3)];
      plots.push([x, z, w, h, 16, false]);
      block(x, base, z, w, h, 16, tint, 4 + style);
      if (base + h > 7) pad(x, base + h, z, w, 16, [...slate, .02]);
      if (i % 3) avenueTree(face, x - 13, base, z - dir * 11, 12.7, 6, i % 4);
      anchor(x);
    }
  }
  paintStreets(facades.image, plots);
  const geo = new T.BufferGeometry(),
    pts = new T.BufferGeometry();
  const attr = (geo, name, data, count) =>
    geo.setAttribute(name, new T.Float32BufferAttribute(data, count));
  attr(geo, 'station', stations, 1);
  attr(pts, 'station', lightStations, 1);
  attr(geo, 'position', pos, 3);
  attr(geo, 'normal', norm, 3);
  attr(geo, 'uv', uv, 2);
  attr(geo, 'tone', tone, 3);
  attr(geo, 'info', info, 4);
  geo.setIndex(indices);
  attr(pts, 'position', lp, 3);
  attr(pts, 'tone', lt, 3);
  attr(pts, 'info', li, 4);
  const city = new T.Mesh(
    geo,
    new T.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms })
  );
  const lamps = new T.Points(
    pts,
    new T.ShaderMaterial({
      vertexShader: lightVertex,
      fragmentShader: lightFragment,
      uniforms,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
  );
  city.frustumCulled = lamps.frustumCulled = false;
  const select = cityVisibility(geo, lotEnds, uniforms);
  let mainCamera;
  // The river supplies its cropped, oblique projection only at draw time.
  city.onBeforeRender = (renderer, scene, camera) => select(camera, mainCamera);
  scene.add(city, lamps);
  return {
    update(camera) {
      mainCamera = camera;
      uniforms.focal.value = (900 * camera.projectionMatrix.elements[5]) / 2;
    },
    dispose() {
      scene.remove(city, lamps);
      geo.dispose();
      pts.dispose();
      facades.dispose();
      city.material.dispose();
      lamps.material.dispose();
    },
  };
}
