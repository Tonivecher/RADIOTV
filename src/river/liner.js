import * as T from 'three';
import { buildLiner, deckGlazing } from './linerModel.js';
import { deckParty } from './deck.js';
import { lane, shipMotion } from './voyage.js';
import { skatepark } from './skatepark.js';
import { park } from './skateTerrain.js';
import { passengers } from './passengers.js';
import { wetHullPaint } from './shipWater.js';

const stageLightCount = 6;
const stageDeckY = 5;
const stageBeamRadius = 1.03;

const vertex = `
  attribute vec3 base;
  attribute float kind;
  attribute float cabinId;
  varying vec3 paint,N,P,local;
  varying float type;
  flat varying float roomId;
  varying vec2 surfaceUV;
  void main(){
    paint=base;
    type=kind;
    roomId=cabinId;
    local=position;
    surfaceUV=uv;
    P=(modelMatrix*vec4(position,1.)).xyz;
    N=mat3(modelMatrix)*normal;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }`;
const fragment = `
  varying vec3 paint,N,P,local;
  varying float type;
  flat varying float roomId;
  varying vec2 surfaceUV;
  uniform vec3 haze,zenith,sun,warm,disc,bands;
  uniform float night,lamps,time,waterY;
  uniform vec4 stageFootprints[${stageLightCount}],stageSources[${stageLightCount}];
  uniform float stagePower;
  vec3 stageWash(vec2 p){
    float edge=(1.-smoothstep(2.16,4.35,abs(p.x+23.42)))
              *(1.-smoothstep(8.95,9.43,abs(p.y)));
    vec3 wash=vec3(0.);
    if(edge>0. && stagePower>0.){
      for(int i=0;i<${stageLightCount};i++){
        vec4 footprint=stageFootprints[i];
        vec2 offset=p-footprint.xy;
        // Project the deck offset onto the plane normal to the beam.
        float along=dot(offset,footprint.zw);
        float radial2=(dot(offset,offset)-along*along)/(${stageBeamRadius}*${stageBeamRadius});
        float falloff=1.-smoothstep(0.,2.15,radial2);
        wash+=stageSources[i].rgb*(stageSources[i].a*falloff);
      }
    }
    wash*=edge*stagePower;
    return wash/(1.+1.25*max(wash.r,max(wash.g,wash.b)));
  }
  float noise1(float x){return fract(sin(x*34.7)*367.61);}
  float rule(float x,float w){
    float aa=max(.00001,fwidth(x));
    return (1.-smoothstep(w-aa*.46,w+aa*.65,abs(x)))*min(1.,2.*w/aa);
  }
  float seam(float x){
    float a=max(.001,fwidth(x));
    return (1.-smoothstep(.0,.028+a*.6,abs(fract(x)-.5)))*min(1.,.092/a);
  }
  const vec3 brass=vec3(1.,.64,.32);
  const vec3 blue=vec3(.17,.75,.91);
  ${deckGlazing}
  ${wetHullPaint}
  float cabinBox(vec2 p,vec2 centre,vec2 halfSize,float blur){
    vec2 d=abs(p-centre)-halfSize;
    return 1.-smoothstep(-blur,blur,max(d.x,d.y));
  }
  vec3 portReflection(vec3 r,float ripples){
    float wave=sin(local.x*.44+r.x*4.+r.y*8.-time*.72);
    float waterline=r.y+wave*.026*ripples;
    float bank=smoothstep(-.86,-.25,waterline);
    vec3 water=mix(vec3(.026,.054,.084)*(1.-.55*night),haze*.46,bank);
    water+=haze*(.035+.035*wave)*ripples;
    vec3 sky=mix(haze,zenith,smoothstep(-.08,.64,waterline));
    return mix(water,sky,smoothstep(-.34,.16,waterline));
  }
  vec3 cabinGlass(vec2 pane,vec3 n,vec3 v,vec3 tint,float id,bool roundPort){
    vec3 horizontal=normalize(cross(vec3(0.,1.,0.),n));
    vec3 vertical=cross(n,horizontal);
    float facing=max(0.,dot(n,v));
    float fresnel=pow(1.-facing,3.);
    vec2 view=vec2(dot(horizontal,v),dot(vertical,v));
    float detail=1.-smoothstep(.06,.23,max(fwidth(pane.x),fwidth(pane.y)));
    float arrangement=noise1(id+19.);
    float power=lamps*(.10+.90*smoothstep(.22,.82,noise1(id+5.)));
    vec3 lamp=mix(vec3(.83,.56,.34),vec3(.94,.77,.55),arrangement);
    vec2 shift=view/max(.42,facing);
    vec2 paneOffset=pane*2.-1.;
    vec3 glassNormal=normalize(n+(horizontal*paneOffset.x+vertical*paneOffset.y)*(roundPort?.13:.018));
    vec3 r=reflect(-v,glassNormal);
    vec3 reflection=portReflection(r,detail);
    float glint=pow(max(0.,dot(r,sun)),24.);
    reflection+=warm*glint*.14*(1.-.58*night);
    if(roundPort){
      vec2 back=paneOffset-shift*.30;
      float recess=1.-smoothstep(.38,1.20,length(back));
      float spill=1.-smoothstep(.12,1.35,length(back-vec2(arrangement-.50,.45)));
      vec3 room=tint*(.12+.09*recess)+lamp*power*(.028+.15*spill)*recess;
      float edge=smoothstep(.83,1.,length(paneOffset));
      return (room+reflection*(.43+.46*fresnel)*vec3(.82,.99,1.10))*(1.-.18*edge*detail);
    }
    // Sample the lining, furniture and back wall at their own depths.
    vec2 lining=pane-shift*vec2(.09,.15);
    vec2 back=pane-shift*vec2(.19,.35);
    float mirror=step(.49,arrangement);
    lining.x=mix(lining.x,1.-lining.x,mirror);
    back.x=mix(back.x,1.-back.x,mirror);
    float wall=smoothstep(.06,.32,back.y)*(1.-.58*smoothstep(.77,1.01,back.y));
    float curtain=1.-smoothstep(.17,.24,lining.x-.44*arrangement*arrangement);
    float fold=smoothstep(.01,.19,lining.x)*(.68+.32*cos(lining.x*24.));
    float chair=cabinBox(lining,vec2(.59+.19*arrangement,.22),vec2(.14,.20),.026);
    float bench=cabinBox(lining,vec2(.58,.14),vec2(.30,.14),.026);
    float furniture=mix(chair,bench,smoothstep(.41,.70,arrangement));
    vec2 fixture=vec2(.35+.37*arrangement,.61+.13*noise1(id+31.));
    float pool=1.-smoothstep(.04,.48,length((back-fixture)*vec2(1.24,1.)));
    float shade=cabinBox(back,fixture,vec2(.04+.016*arrangement,.048),.015);
    vec3 room=tint*(.15+.31*wall)+lamp*power*(.13*wall+.34*pool);
    vec3 fabric=mix(vec3(.18,.12,.10),vec3(.12,.16,.17),arrangement);
    room=mix(room,room*.38+fabric*(.27+.35*power),furniture*detail*.91);
    room+=lamp*power*.28*shade*detail;
    room=mix(room,room*.30+fabric*(.14+.36*fold)*(.57+.43*power),curtain*detail*.91);
    return room*(1.-.54*fresnel)+reflection*(.25+.46*fresnel);
  }
  void main(){
    vec3 n=normalize(N), eye=cameraPosition-P, v=normalize(eye);
    vec3 r=reflect(-v,n);
    float fresnel=pow(1.-clamp(abs(dot(n,v)),0.,1.),3.);
    vec3 sky=mix(haze,zenith,smoothstep(.03,.61,r.y));
    sky*=.47+.53*smoothstep(-.19,.06,r.y);
    float sunspot=pow(max(0.,dot(r,sun)),68.);
    float direct=max(0.,dot(sun,n));
    float bounce=.48+.34*n.y;
    float cabin=step(5.1,local.y)*(1.-step(18.34,local.y));
    float strip=mod(local.y-8.79,3.3);
    float ao=1.-cabin*(1.-abs(n.y))*.34*smoothstep(2.31,3.25,strip);
    float level=.54+.22*bands.x+.19*bands.y;
    vec3 light=vec3(.31,.345,.406)*(.89-.49*night)+warm*(.67*direct+.31*bounce)*(1.-.51*night);
    vec3 c=paint*light*ao;
    c+=sky*.17*fresnel;
    vec2 floorUV=local.xz+vec2(22.15,0.);
    float pool=1.-smoothstep(6.,13.5,length(floorUV));
    float inside=pool*(1.-smoothstep(2.,5.,abs(local.y-5.8)));
    c+=lamps*(.16+.2*bounce)*brass*paint*(.48+.52*cabin);
    c+=inside*(paint*.21+vec3(.041,.032,.031))*(.84+.3*level);
    if(type<.5){
      c+=warm*.36*sunspot;
    }else if(type<1.5){
      c=paint*(.27+sky*(.78+.49*fresnel)+.23*direct);
      c+=warm*(sunspot+.24*pow(max(0.,r.y),4.))+brass*lamps*.24;
    }else if(type<2.5){
      c=paint*(.86+.44*lamps+.16*level*inside);
    }else if(type<3.5){
      float occupied=smoothstep(.15,.43,paint.r);
      c=deckGlass(surfaceUV,P,n,v,paint,occupied,0.);
    }else if(type<4.5){
      float plank=local.z*6.21;
      float slat=local.x*.37+floor(plank+.5)*.643;
      float grain=sin(182.*local.z+2.6*sin(slat*4.3)+sin(local.z*16.93));
      float timber=1.+.128*(noise1(floor(plank+.5))-.5)+.043*grain-.44*seam(plank)-.26*seam(slat);
      c*=timber;
      c+=sky*(.063+.26*fresnel)*(.68+.32*grain)+warm*sunspot*.48;
      if(abs(local.y-${stageDeckY.toFixed(1)})<.012 && floorUV.x<10.){
        float radius=length(floorUV*vec2(1.13,1.));
        float angle=atan(floorUV.y,floorUV.x);
        float arc=.5+.5*cos(angle*8.+time*.49);
        float outer=rule(radius-5.81,.046)+rule(radius-5.59,.022);
        float inner=rule(radius-2.95,.043)+rule(radius-3.12,.014);
        float trim=rule(abs(floorUV.y)-6.04,.028);
        vec3 hue=mix(blue,disc,.46+.35*cos(angle*3.+time*.45));
        c*=1.-.25*pool;
        c+=inside*(outer*brass+inner*hue+trim*brass)*(.79+.31*lamps);
        c+=brass*exp(-abs(radius-5.79)*4.3)*.17;
        c+=inside*(.085+.15*lamps)*hue*(.31+arc)*level;
        c+=timber*stageWash(local.xz);

        vec2 seats=vec2(max(0.,abs(local.x+25.15)-6.71),abs(local.z)-8.38);
        c*=1.-.53*exp(-dot(seats,seats)*.83);
        c*=1.-.34*exp(-abs(length((local.xz+vec2(31.69,0.))/vec2(2.4,4.52))-1.)*7.);
        float uplight=exp(-abs(abs(local.z)-9.52)*1.61);
        c+=brass*.42*uplight*pow(.5+.5*cos((local.x+32.7)*2.883),1.6);
        c+=brass*.14*exp(-abs(abs(floorUV.y)-6.7)*1.61);
        c*=.69+.31*smoothstep(1.2,3.21,abs(local.x+15.));
      }
    }else if(type<5.5){
      float water=.5+.5*sin(local.x*1.9+time+sin(local.x*2.7+local.y*2.55-time));
      c+=sky*(.056+.34*fresnel)+warm*sunspot*.41;
      c+=vec3(.041,.093,.13)*water*(1.-smoothstep(.4,2.52,local.y));
      c*=.52+.48*smoothstep(.0,1.1,local.y);
    }else if(type<6.5){
      float column=floor(local.z*11.);
      float level=.07+.24*bands.x+.19*bands.y+.14*bands.z+.15*sin(column*.86+time*3.)+.13*cos(column*.4-time*1.71);
      float h=local.y-5.5;
      float grid=(1.-seam(local.z*11.))*(1.-seam(h*14.));
      c=mix(vec3(.026,.054,.084),mix(blue,brass,smoothstep(.09,.74,h)),grid*smoothstep(h-.05,h+.05,level));
    }else if(type<7.5){
      c+=paint*(.21+.047*sin(local.x*521.)*sin(local.z*491.))+.18*fresnel;
    }else if(type<8.5){
      // Curved luminous filaments travel across the wall behind the decks.
      vec2 uv=vec2(local.z,local.y-7.58);
      float a=length(uv*vec2(.66,1.)), theta=atan(uv.y,uv.x);
      float t=time*.51;
      float wave=sin(a*4.86+t-2.*theta)*.16+sin(uv.x*2.4-t+uv.y)*.19;
      float d=a-1.11-wave*(.62+bands.x*.81);
      vec3 hue=mix(blue,disc,.5+.48*cos(theta+t));
      c=vec3(.022,.035,.075)+hue*(.17+.24*level)*exp(-abs(d)*1.45);
      c+=mix(hue,brass,.5+.48*sin(theta-t))*(rule(d,.036)+.7*rule(d+.17,.019)+.18*rule(d-.31,.026));
      c+=hue*.12*pow(.5+.5*cos(d*19.),3.);
      c*=.87+.13*cos(uv.y*118.);
    }else if(type>16.5){
      float lip=smoothstep(.51,.89,surfaceUV.y);
      c=paint*(.29+.15*direct)+sky*(.035+.045*lip)*(.32+.68*fresnel);
    }else if(type>15.5){
      vec3 env=portReflection(r,0.);
      c=paint*(.22+.16*direct)+env*(.28+.32*fresnel);
      c+=warm*(.06*pow(max(0.,dot(r,sun)),22.)+.033*lamps);
    }else if(roomId>0.){
      c=cabinGlass(surfaceUV,n,v,paint,roomId,type>14.5);
    }else if(type>14.5){
      float glow=.24+.36*noise1(floor(local.x*.326+local.y));
      c=paint*.37+sky*(.25+.53*fresnel)+warm*sunspot*.61+brass*lamps*glow*.44;
    }else if(type>12.5){
      vec2 wet=wetHull(local,P.y-waterY,39.6,1.);
      float strake=rule(local.y-.39,.025)+.45*rule(local.y-1.11,.018);
      c*=1.-.43*wet.x;
      c+=sky*(.06+.29*fresnel)*wet.x;
      c+=haze*wet.y*.114*(1.-.52*night)+warm*sunspot*(.43+.58*wet.y);
      c+=strake*(.054+.11*fresnel)*sky;
    }else if(type>11.5){
      // Gain scales and a ten-segment level meter beside each channel fader.
      float x=local.x+16.51;
      float bus=floor((abs(local.z)-.008)/.136);
      float z=abs(local.z)-.076-bus*.136;
      float tick=rule(fract(x*28.)-.5,.064)*rule(z+.029,.009);
      float panel=rule(x-.11,.182)*step(.9,n.y);
      float h=clamp((x+.07)/.36,0.,1.);
      float level=.19+dot(bands,vec3(.39,.25,.16))+.11*sin(bus*2.7+time*3.+local.z);
      float meter=panel*rule(z-.045,.007)*(.2+.8*smoothstep(h-.05,h+.05,level));
      c+=panel*tick*.44+.15*rule(z+.067,.0015);
      c+=mix(blue,brass,smoothstep(.55,.78,h))*meter*(1.-seam(h*10.));
    }else if(type>10.5){
      float glow=.5+.5*clamp(n.z,-1.,1.);
      float rim=pow(1.-abs(n.x),2.);
      float fill=step(6.23,local.y)*step(local.y,6.4)*step(15.3,-local.x);
      c=paint*(.31+.39*glow+.21*lamps+.16*fill)+sky*.15+rim*.09;
      c*=.81+.19*smoothstep(0.,.03,mod(local.y-5.876,.61));
      c+=brass*(.14+.27*lamps)*pow(max(0.,dot(n,normalize(vec3(.8,0.,.6)))),28.);
      c+=vec3(.31,.41,.53)*pow(max(0.,dot(n,normalize(vec3(.88,0.,-.48)))),52.);
    }else if(type>9.5){
      vec2 uv=vec2(local.x+16.51,abs(local.z)-1.25);
      float radius=length(uv);
      vec2 dir=uv/max(.0001,radius);
      float glint=pow(abs(dot(dir,normalize(v.xz+vec2(.31,.1)))),6.);
      float groove=cos(radius*720.)*(1.-smoothstep(.002,.009,fwidth(radius)));
      c=vec3(.022,.031,.046)+vec3(.21,.246,.32)*glint*(.81+.19*groove);
      float phase=time*3.49*sign(local.z);
      float marker=step(.49,dot(dir,vec2(cos(phase),sin(phase))));
      vec3 label=mix(local.z>0.?brass:blue,vec3(.97,.92,.82),marker*.75);
      c=mix(c,label,1.-smoothstep(.096,.099,radius))+.13*rule(radius-.298,.002);
    }else{
      vec2 uv=local.xz+vec2(31.69,0.);
      float a=sin(dot(uv,vec2(6.14,11.23))+time*.95)+sin(uv.x*10.4-uv.y*8.62-time*.7);
      float b=cos(dot(uv,vec2(12.,-7.9))+.63*a+time*.84)+sin(uv.y*12.98+time*.78);
      float caustic=.12/(.19+abs(a+b));
      float edge=length(uv/vec2(2.22,4.29));
      c=mix(vec3(.026,.207,.28),vec3(.113,.545,.61),edge*.86)+blue*caustic*.36;
      c+=sky*(.086+.37*fresnel)+vec3(.54,.87,.94)*rule(edge-.976,.012);
      c+=brass*pow(max(0.,dot(normalize(r+vec3(.06*a,0.,.04*b)),sun)),54.)*.58;
    }
    float d=length(eye);
    gl_FragColor=vec4(mix(c,haze,min(1.,.00068*d+smoothstep(330.,600.,d))),1.);
  }`;

function nameplate() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.fillStyle = '#ffcf91';
  g.font = '600 106px Georgia, serif';
  g.fillText('R A D I O T V', 512, 112);
  g.font = '27px sans-serif';
  g.fillText('T O N I   V E C H E R', 512, 161);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const panel = new T.Mesh(
    new T.PlaneGeometry(7.21, 1.35),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false })
  );
  panel.rotation.y = -Math.PI * 0.5;
  panel.position.set(-35.391, 3.17, 0);
  return panel;
}

function clubLights(group, uniforms) {
  const { stageFootprints, stageSources, stagePower, night, bands, disc } = uniforms;
  const cones = new T.InstancedMesh(
    new T.CylinderGeometry(0.053, 1, 1, 22, 1, true).translate(0, -0.5, 0),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
    uniform vec4 stageSources[${stageLightCount}];
    varying vec3 p,n;
    varying float h,aboveDeck;
    flat varying vec3 beamColor;
    void main(){
      h=uv.y;
      beamColor=stageSources[gl_InstanceID].rgb;
      vec4 onShip=instanceMatrix*vec4(position,1.);
      aboveDeck=onShip.y-${stageDeckY.toFixed(1)};
      vec4 world=modelMatrix*onShip;
      p=world.xyz; n=mat3(modelMatrix*instanceMatrix)*(normal/vec3(1.,61.,1.));
      gl_Position=projectionMatrix*viewMatrix*world;
    }`,
      fragmentShader: `
   varying vec3 p,n;
   varying float h,aboveDeck;
   flat varying vec3 beamColor;
   uniform float stagePower;
   void main(){
     float edge=clamp(dot(normalize(n),normalize(cameraPosition-p)),0.,1.);
     float glow=pow(h,2.2)*.46+.184*h+.033*(1.-h);
     float scatter=sqrt(edge)*smoothstep(0.,.39,edge)*smoothstep(0.,.28,aboveDeck);
     gl_FragColor=vec4(beamColor,glow*scatter*stagePower);
   }`,
    }),
    stageLightCount
  );
  cones.name = 'Stage beams';
  cones.frustumCulled = false;
  cones.renderOrder = 5;
  cones.userData.skipReflection = true;
  group.add(cones);
  const head = new T.Object3D(),
    dir = new T.Vector3(),
    down = new T.Vector3(0, -1, 0),
    cool = new T.Vector3(),
    rose = new T.Vector3();
  const { clamp, lerp, smoothstep } = T.MathUtils;
  const points = new T.BufferGeometry();
  const bulbs = [];
  for (let j = -5; j <= 5; j++) bulbs.push(-16.09, 8.885, 0.72 * j);
  for (let j = 0; j < 9; j++) for (const s of [-1, 1]) bulbs.push(-32.7 + j * 2.18, 5.97, s * 9.62);
  for (const side of [-1, 1])
    for (const [start, end] of [
      [-33.06, -24.12],
      [-24.12, -15.73],
    ]) {
      for (let i = 0; i < 13; i++) {
        const t = i / 13;
        bulbs.push(start + t * (end - start), 9.052 - 3.57 * t * (1 - t), 9.39 * side);
      }
    }
  points.setAttribute('position', new T.Float32BufferAttribute(bulbs, 3));
  const flare = new T.Points(
    points,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
   varying float warmBulb;
   uniform float resolution;
   void main(){
     vec4 p=modelViewMatrix*vec4(position,1.);
     gl_Position=projectionMatrix*p;
     gl_PointSize=clamp(resolution*(abs(position.z)>8.?1.21:2.48)/max(1.,-p.z),1.,184.);
     warmBulb=abs(position.z)<8.?mod(float(gl_VertexID),2.):1.;
   }`,
      fragmentShader: `
   varying float warmBulb;
   uniform float lamps;
   void main(){
     vec2 q=gl_PointCoord-.5;
     float r=dot(q,q);
     float fog=.38*exp(-23.*r)+.46*exp(-130.*r)+.16*exp(-3600.*q.y*q.y-24.*q.x*q.x);
     gl_FragColor=vec4(mix(vec3(.24,.75,.98),vec3(1.,.6,.24),warmBulb),fog*(.36+.63*lamps));
   }`,
    })
  );
  flare.renderOrder = 6;
  group.add(flare);
  return {
    update(time, distance) {
      cones.visible = flare.visible = distance < 128;
      const range = 1 - smoothstep(distance, 106, 128);
      const bass = clamp(bands.value.x, 0, 1), mid = clamp(bands.value.y, 0, 1);
      stagePower.value = range * (0.53 + 0.68 * night.value + 0.46 * mid + 0.26 * bass);
      if (!cones.visible) return;
      const shift = 0.5 + 0.5 * Math.sin(0.59 * time);
      cool.set(lerp(0.13, 0.48, shift), lerp(0.83, 0.39, shift), 1);
      rose.set(1, 0.125, 0.34).lerp(disc.value, 0.27 + 0.34 * shift);
      for (let i = 0; i < stageLightCount; i++) {
        const z = 1.44 * (i - 2.5);
        head.position.set(-16.08, 8.886, z);
        dir.set(
          -7.3 - 2.12 * Math.cos(time * 0.44 + i * 1.3),
          -3.86,
          (2.84 + 0.92 * Math.sin(time * 0.58)) * Math.sin(time * 0.83 + i * 0.86) + z * 0.43
        );
        // Intersect the unscaled beam axis with the deck in ship coordinates.
        const deckFraction = (stageDeckY - head.position.y) / dir.y;
        const reach = dir.length();
        const x = head.position.x + dir.x * deckFraction;
        const deckZ = z + dir.z * deckFraction;
        dir.multiplyScalar(1 / reach);
        head.scale.set(stageBeamRadius, reach, stageBeamRadius);
        head.quaternion.setFromUnitVectors(down, dir);
        head.updateMatrix();
        cones.setMatrixAt(i, head.matrix);
        stageFootprints.value[i].set(x, deckZ, dir.x, dir.z);
        const pathLength = reach * deckFraction;
        const irradiance = -0.65 * dir.y / (1 + 0.012 * pathLength * pathLength);
        const color = i % 2 ? rose : cool;
        stageSources.value[i].set(color.x, color.y, color.z, irradiance);
      }
      cones.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      cones.dispose();
      cones.geometry.dispose();
      cones.material.dispose();
      points.dispose();
      flare.material.dispose();
    },
  };
}

export function cruiseLiner(scene, light, invalidate) {
  const group = new T.Group();
  group.name = 'RADIOTV liner';
  const uniforms = {
    ...light,
    bands: { value: new T.Vector3() },
    resolution: { value: 1 },
    stageFootprints: { value: Array.from({ length: stageLightCount }, () => new T.Vector4()) },
    stageSources: { value: Array.from({ length: stageLightCount }, () => new T.Vector4()) },
    stagePower: { value: 0 },
  };
  const material = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
  });
  material.defaultAttributeValues.cabinId = [0];
  const [outer, detail] = buildLiner();
  const hull = new T.Mesh(outer, material),
    deck = new T.Mesh(detail, material),
    name = nameplate();
  const wake = new T.Vector4();
  group.add(hull, deck, name);
  scene.add(group);
  const party = deckParty(group, uniforms, invalidate),
    lights = clubLights(group, uniforms),
    skating = skatepark(group, uniforms),
    walkers = passengers(group, uniforms);
  return {
    wake,
    thought: party.thought,
    update(s, company, radio, height) {
      const x = s.shipX - light.origin.value,
        t = light.time.value,
        dist = Math.hypot(s.shipX + 22 - s.cameraX, lane - s.cameraZ);
      group.visible = dist < 655;
      wake.set(x, lane, -1, 43);
      if (!group.visible) {
        skating.update(s.skateTime ?? t, Infinity, false);
        walkers.update(s.skateTime ?? t, 0, 0, 0, false);
        return;
      }
      const motion = shipMotion(t);
      group.position.set(x, light.waterY.value + motion.heave, lane);
      group.rotation.set(motion.pitch, Math.PI, motion.roll, 'YXZ');
      uniforms.bands.value.set(radio.bass || 0, radio.mid || 0, radio.top || 0);
      uniforms.resolution.value = height;
      deck.visible = name.visible = dist < 167;
      party.update(company, dist, radio, s.shipX - s.cameraX, lane - s.cameraZ, s.voyageTime);
      walkers.update(s.skateTime ?? t, s.cameraX - light.origin.value, s.eye, s.cameraZ,
        dist < 155, radio, party.wardrobe);
      lights.update(t, dist);
      const dx = s.shipX - park.center - s.cameraX, dz = lane - s.cameraZ;
      const bowDistance = Math.hypot(dx, dz);
      const forward = -dx * Math.sin(s.angle) - dz * Math.cos(s.angle);
      // From the stern interior the superstructure hides the entire foredeck.
      const behindCabins = s.cameraX - s.shipX > 14 && Math.abs(dz) < 10;
      skating.update(
        s.skateTime ?? t,
        bowDistance,
        !behindCabins && forward > Math.max(0, bowDistance * 0.42 - 8)
      );
    },
    dispose() {
      group.removeFromParent();
      party.dispose();
      lights.dispose();
      skating.dispose();
      walkers.dispose();
      name.material.map.dispose();
      name.geometry.dispose();
      name.material.dispose();
      outer.dispose();
      detail.dispose();
      material.dispose();
    },
  };
}
