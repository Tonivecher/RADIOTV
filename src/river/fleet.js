import * as T from 'three';
import { roofStudios } from './booth.js';
import { wheelSparks } from './sparks.js';
import { bodies, makeAtlas, headlights, wheelbase } from './coach.js';

const pitch = 20.25,
  count = 7,
  length = pitch * count;

const vertexShader = `
 uniform float trainFront;
 attribute float kind;
 attribute vec3 base;
 varying vec3 world,local,norm,pigment;
 varying vec2 tex;
 flat varying float materialId;
 varying float orientation;
 void main(){
   vec4 p=modelMatrix*vec4(position,1.);
   world=p.xyz;
   local=position;
   norm=mat3(modelMatrix)*normal;
   pigment=base;
   tex=uv;
   if(kind==4.){
     // Keep the seat layout fixed on each shared body across origin rebases.
     float car=floor((trainFront-modelMatrix[3].x)/${pitch}+.5)+step(position.z,0.);
     vec2 cell=floor(uv*4.);
     float bay=cell.x+(3.-cell.y)*4.;
     bay=bay<6.?mod(bay+car,6.):6.+mod(bay+car,2.);
     tex+=(vec2(mod(bay,4.),3.-floor(bay*.25))-cell)*.25;
   }
   materialId=kind;
   orientation=modelMatrix[0][0];
   gl_Position=projectionMatrix*viewMatrix*p;
 }`;
const fragmentShader = `
 uniform sampler2D cabin,cloudProbe;
 uniform vec3 sun,warm,haze,zenith,livery;
 uniform float night,velocity,arrival,route,carSpeed,origin,skyPhase,cloudBias;
 varying vec3 world,local,norm,pigment;
 varying vec2 tex;
 flat varying float materialId;
 varying float orientation;

 float random2(vec2 p){
   vec3 a=fract(vec3(p.xyx)*.1031);
   a+=dot(a,a.yzx+33.33);
   return fract((a.x+a.y)*a.z);
 }
 float band(float v,float width,float edge){
   return 1.-smoothstep(width,width+edge,abs(v));
 }
 vec4 cabinLayer(vec2 uv,vec2 dx,vec2 dy){
   // Keep the entire mip footprint in the pane's tile, including the
   // coarser of the two mip levels used by trilinear filtering.
   const vec2 pixels=vec2(2048.,1024.);
   float span=max(length(dx*pixels),length(dy*pixels));
   float keep=8./max(8.,span);
   return textureGrad(cabin,uv,dx*keep,dy*keep);
 }
 void main(){
   // Derivatives must be taken before the material branches, including at a
   // sub-pixel window edge. Otherwise the implicit mip choice can shimmer.
   vec2 atlasDX=dFdx(tex),atlasDY=dFdy(tex);
   vec2 footprint=fwidth(local.xy);
   vec3 n=normalize(norm);
   vec3 sight=cameraPosition-world;
   float dist=length(sight);
   vec3 v=sight/dist;
   // Work in the body's longitudinal axis, including the mirrored cab.
   // The bounded offsets retain the UV margins at both vestibule leaves.
   vec2 shift=vec2(v.x*orientation,v.y)*vec2(.041,.035);
   vec2 shiftDX=dFdx(shift),shiftDY=dFdy(shift);
   vec3 ray=reflect(-v,n);
   float edge=pow(1.-clamp(dot(n,v),0.,1.),4.);
   float key=max(0.,dot(n,sun));
   float sky=clamp(.5+.5*n.y,0.,1.);
   float h=local.y;
   float id=materialId;
   bool stencil=id>5.5&&id<6.5&&tex.x>.25&&tex.x<.5;
   bool flank=id==13.||stencil;
   float low=1.-smoothstep(.85,1.79,h);
   float fine=1.-smoothstep(27.,102.,dist);
   float fragmentWidth=.0024*dist+.015+abs(velocity)*.0015;
   vec3 pale=mix(zenith,vec3(.77,.86,1.),.66);
   vec3 sunlight=mix(warm,pale,night*.54);
   float x=world.x+origin+.12*h;
   // Soft moving shadows from structures along the bank.
   float canopy=smoothstep(-.86,.24,sin(x*.137)+.44*sin(x*.245));
   float stripe=band(mod(x+16.3,32.)-16.,.052,.66+fragmentWidth);
   float shadow=.83+.17*canopy-.16*stripe;
   vec3 irradiance=(vec3(.29,.32,.38)+pale*(.46*sky+.14)+sunlight*(.49*key+.11*sky))*(1.-night*.29);
   vec3 c=pigment*irradiance;
   if(flank || id>1.5&&id<2.5)c=livery*(vec3(.31,.31,.36)+irradiance*.82)*(1.-night*.08);

   // Skyline reflected in the clearcoat. Buildings follow the reflected direction,
   // while the window level and highlights react to the camera's elevation.
   float street=atan(ray.z,ray.x)*5.31+(world.x+origin)*.086+world.z*.035;
   float a=street+.022*sin(h*7.9+local.x*.63);
   float skyline=.016+.085*random2(vec2(floor(a),.7))+.04*sin(.61*street);
   float horizon=ray.y+.302*(h-2.73)-.23*abs(n.x);
   float softness=.024+.00092*dist;
   float cloud=smoothstep(skyline-softness,skyline+softness,horizon);
   vec3 dusk=mix(mix(haze,warm,.36),zenith,smoothstep(.04,.62,horizon));
   vec3 environment=mix(vec3(.029,.049,.097)+zenith*.09,dusk,cloud);
   float yaw=atan(-sun.x,-sun.z)-atan(-ray.x,-ray.z);
   vec2 lookup=vec2(.611939+yaw*.159155+skyPhase,clamp((abs(ray.y)*.65+.08)*1.24,.02,.992));
   vec3 cloudReflection=textureLod(cloudProbe,lookup,2.35-cloudBias).rgb;
   // The azimuth of a vertical reflection is undefined at the zenith.
   float azimuthWeight=1.-smoothstep(.79,.98,abs(ray.y));
   environment+=azimuthWeight*smoothstep(.0,.21,horizon)*(cloudReflection-.36)*vec3(.69,.66,.68)*(1.-night*.75);
   float glint=pow(max(0.,dot(ray,sun)),24.);
   float stream=azimuthWeight*band(mod(street*1.04+2.,8.55)-4.275,.04,.54+fragmentWidth)*(.27+.73*abs(n.z));
   float scattered=pow(.5+.5*sin(.499*x+ray.x*2.7),15.);
   float lightLine=band(horizon-.025,.006,.071);
   float scatterStrength=id>3.5&&id<4.5?.036:.092;
   environment+=warm*(glint*.76+lightLine*(.19+.23*scattered)+stream*.12+scattered*scatterStrength);
   if(!flank&&(id>.5&&id<2.5 || id>5.5&&id<6.5)){
     float gloss=id<1.5?.15:.105;
     float shoulder=pow(1.-clamp(abs(ray.y-.16)*1.56,0.,1.),5.);
     // Keep the original finish for the roof, stripes and unpainted trim.
     vec3 finish=id<1.5?mix(environment,pale*sky,.42):environment;
     c=mix(c,finish,gloss+edge*.38);
     c+=sunlight*shoulder*(.07+.10*edge)+pale*sky*.036;
     c+=warm*(.11*glint+.049*stream+.083*scattered);
     if(id>1.5){
       float sweep=band(ray.y+.17*(h-1.92)+.009*sin(local.x*3.49),.012,.107+fragmentWidth);
       c+=pale*abs(n.z)*sweep*(.046+.083*edge)*(1.-.68*night);
     }
   }
   if(flank){
     // The crown and joint repeat in body metres. The reflection uses the
     // world-space view and sun, including on the trailing cab.
     float panelU=(local.x+19.991)/1.798;
     float panelX=fract(panelU)*2.-1.;
     float panelFinish=sin(floor(panelU)*2.39996+.71);
     float bow=.058*panelX+.018*panelFinish;
     float facing=clamp(dot(n,v),0.,1.);
     vec3 lacquerRay=reflect(-v,normalize(n+vec3(orientation*bow,.024*panelX,0.)));
     float reflectedSky=lacquerRay.y+.36*(h-1.82);
     float skyBreak=smoothstep(-.16,.19,reflectedSky);
     vec3 coat=mix(zenith*.12,mix(haze,warm,.21)*.69,skyBreak);
     coat+=(cloudReflection-.36)*(.18*skyBreak*azimuthWeight);
     float sheen=band(reflectedSky-.075,.026,.13+fragmentWidth);
     float sunSpec=pow(max(0.,dot(lacquerRay,sun)),17.);
     c=mix(c*(1.+.034*panelFinish),coat,.12+edge*.20);
     c+=(pale*sheen*(.16+.04*panelFinish+edge*.14)+warm*sunSpec*.22)*(1.-.73*night);
     // Resolve the recessed joint as a filtered dark groove and a softer
     // shoulder. Fade both when the footprint spans more than the detail.
     float jointX=panelX*.899;
     float filterWidth=max(.006,footprint.x);
     float jointEnd=smoothstep(1.16,1.27,h)*(1.-smoothstep(2.03,2.13,h));
     float joint=band(abs(jointX)-.899,.007,filterWidth)*min(1.,.026/filterWidth);
     float shoulder=band(jointX-sign(jointX)*.863,.006,.02+filterWidth)*min(1.,.046/filterWidth);
     c*=1.-jointEnd*joint*.47;
     c+=pale*jointEnd*shoulder*(.045+.042*key)*(.55+.45*facing)*(1.-.72*night);
   }
   if(id==10.||id==12.){
     // The grain runs along the car. Attenuate its fine height variation
     // over the pixel footprint instead of resolving individual scratches.
     float grain=sin(h*263.+1.6*sin(local.x*8.4)+.74*sin(h*63.+local.x*2.7));
     grain*=1.-smoothstep(.004,.014,footprint.y+.08*footprint.x);
     float satinSky=smoothstep(-.26,.49,ray.y+.20*(h-2.1));
     float satin=band(ray.y+.165*(h-2.06)-.057,.05,.30+fragmentWidth);
     vec2 sunSpread=(ray.xy-sun.xy)*vec2(4.5,2.1);
     float sheen=exp(-dot(sunSpread,sunSpread))*smoothstep(-.1,.8,dot(ray,sun));
     vec3 satinLight=mix(mix(zenith*.21,pale*.27,.42),mix(pale,warm,.23),satinSky);
     c=mix(c,satinLight,.245+.19*edge);
     c+=(pale*(.12*satin+.055*sky)+sunlight*.19*sheen)*(1.-.74*night);
     c*=1.+grain*.011;
     if(id==12.){
       float leafX=abs(mod(local.x+19.979,1.798)-.899)-.386;
       float edgeDistance=.355-abs(leafX);
       float housingShade=(1.-smoothstep(0.,.068,edgeDistance))*.16;
       float baseShade=(1.-smoothstep(1.09,1.33,h))*.29;
       c*=1.-housingShade-baseShade;
       // The livery band is painted on the leaf, flush with the steel.
       float aa=max(.002,footprint.y*.6);
       float stripeMask=smoothstep(1.286-aa,1.286+aa,h)*(1.-smoothstep(1.474-aa,1.474+aa,h));
       vec3 stripePaint=livery*(vec3(.23,.24,.28)+irradiance*.8);
       c=mix(c,stripePaint*(1.-housingShade)+pale*satin*.073,stripeMask);
     }
   }
   if(id==11.)c*=.75+.15*sky;
   c*=shadow*(1.-.34*low);
   if(id<9.5&&!stencil){
     float streak=random2(vec2(floor(local.x*31.),floor(h*2.7)));
     c*=1.-fine*(.049*low+.016)*streak*(1.-smoothstep(.012,.036,footprint.x));
     c+=.014*fine*(random2(floor(local.xy*46.))-.5)*(1.-smoothstep(.007,.023,max(footprint.x,footprint.y)));
   }
   if(id>2.5&&id<3.5)c=pigment;
   if(id>3.5&&id<5.5 || id>7.5&&id<8.5){
     vec3 glass=environment*(.61+.28*edge)+vec3(.02,.031,.047);
     glass+=pale*.043*band(h-3.27,.022,.11)+warm*.087*stream;
     glass+=mix(vec3(.033,.051,.081),pale*.15,smoothstep(2.31,3.54,h));
     if(id<4.5){
       vec2 cell=floor(tex*4.);
       vec2 pane=fract(tex*4.);
       float bay=cell.x+(3.-cell.y)*4.;
       vec2 wall=(vec2(floor(bay*.5),1.)+pane)*.25;
       // The seat row is closer to the pane than the opposite wall.
       const float seatDepth=.40;
       vec4 nearLayer=cabinLayer(tex-seatDepth*shift,
         (atlasDX-seatDepth*shiftDX)*1.13,(atlasDY-seatDepth*shiftDY)*1.13);
       vec3 back=cabinLayer(wall-shift,(atlasDX-shiftDX)*1.28,(atlasDY-shiftDY)*1.28).rgb;
       float farWindow=smoothstep(.013,.085,back.b-back.r);
       back*=1.-.29*farWindow*night;
       vec3 daylight=mix(vec3(1.,.98,.94),pale,.26*(1.-night));
       vec3 interior=(nearLayer.rgb+(1.-nearLayer.a)*back)*daylight;
       float grazing=1.-clamp(dot(n,v),0.,1.);
       // Daylight competes with the practical lights. Reflection gains
       // weight at shallow angles while the two layers stay visible.
       float reflection=(.28-.13*night)+.48*pow(grazing,2.);
       float transmission=(.70+.14*night)*(1.-.56*pow(grazing,1.6));
       float dx=abs(pane.x-.5)*2.6;
       float jamb=bay<6.?.774-dx:.259-abs(dx-.386);
       float reveal=smoothstep(0.,.09,jamb)*smoothstep(2.24,2.4,h)*(1.-smoothstep(3.21,3.46,h));
       c=interior*transmission*(.61+.39*reveal)+environment*reflection;
       c+=pale*(.024+.03*grazing)*(1.-.72*night)+warm*.044*stream;
     }else if(id<5.5){
       c=glass*(.86+.14*cloud)+vec3(.01,.015,.029);
       c+=pale*.047*band(h+.16*local.z-3.026,.018,.091)*abs(n.x);
     }else c=glass*.4+vec3(.015,.021,.036);
   }
   if(id>5.5&&id<7.5&&tex.x>0.){
     vec2 st=tex;
     if((orientation<0.) != (local.z<0. && id<6.5))st.x=(floor(st.x*4.)+.5)*.5-st.x;
     if(id>6.5){
       st.y=st.y/3.+(2.-route)/12.;
       atlasDX.y/=3.;atlasDY.y/=3.;
     }
     vec3 decal=textureGrad(cabin,st,atlasDX,atlasDY).rgb;
     if(id>6.5)c=decal*1.27;
     else if(tex.x>.75)c=decal.r>.9?vec3(.91,.85,.77):livery*.83;
     else if(tex.x<.5){
       c=mix(c,vec3(.96,.915,.84)*(.87+.13*shadow),smoothstep(.2,.82,1.-decal.r));
     }
     else c=decal*.82;
   }
   if(id==9.)c=orientation<0.?vec3(1.48,.085,.023):vec3(1.41,1.31,1.09);
   float extinction=.76*smoothstep(15.,272.,dist);
   if(id==9.)extinction*=.32;
   c=mix(c,haze,extinction);
   // Opaque alpha carries screen velocity into the short exposure pass.
   float mask=1.-min(.98,.5*carSpeed*gl_FragCoord.w);
   gl_FragColor=vec4(c,arrival<1.?arrival:mask);
 }`;

const liveries = [
  [1, 0.161, 0.071],
  [0.035, 0.423, 1],
  [1, 0.691, 0.048],
];

// A spatial response, in metres, shared by every wheelset. The three
// wavelengths give broad undulations and a shorter damped component.
function suspension(x) {
  return (
    0.014 * Math.sin(0.103 * x) +
    0.007 * Math.sin(0.164 * x + 0.81) +
    0.0026 * Math.sin(0.228 * x - 1.42)
  );
}
function pose(mesh, i, distance) {
  const center = distance - (i + 0.5) * pitch;
  const front = suspension(center + wheelbase * 0.5),
    rear = suspension(center - wheelbase * 0.5);
  const slope = (front - rear) / wheelbase;
  const roll = 0.0035 * Math.sin(0.086 * center - 0.71) + 0.00125 * Math.sin(0.152 * center + 0.86);
  const lateral =
    0.0047 * Math.sin(0.086 * center - 0.39) + 0.0018 * Math.sin(0.132 * center + 1.6);
  // The body origin is at one end. Restore the centre height after pitch,
  // with the opposite offset for the mirrored trailing cab.
  mesh.position.y = (front + rear) * 0.5 + mesh.scale.x * slope * pitch * 0.5;
  mesh.position.z = lateral - roll;
  mesh.rotation.set(roll, 0, Math.asin(slope), 'ZXY');
  mesh.updateMatrix();
}

export function createFleet(scene, light, invalidate) {
  const group = new T.Group();
  group.name = 'Electric multiple unit';
  const [cab, car, gear] = bodies(count, pitch),
    atlas = makeAtlas(),
    coaches = [];
  const arrival = light.arrival ?? { value: 1 };
  const uniforms = {
    ...light,
    arrival,
    route: { value: 0 },
    trainFront: { value: 0 },
    cabin: { value: atlas },
    livery: { value: new T.Vector3().fromArray(liveries[0]) },
    velocity: { value: 0 },
  };
  const material = new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms });
  for (let i = 0; i < count; i++) {
    const tail = i === count - 1;
    const mesh = new T.Mesh(i === 0 || tail ? cab : car, material);
    mesh.position.x = tail ? -length : -i * pitch;
    if (tail) mesh.scale.x = -1;
    mesh.name = i === 0 ? 'Cab' : tail ? 'Tail' : 'Car ' + (i + 1);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    coaches.push(mesh);
    group.add(mesh);
  }
  const fixed = new T.Mesh(gear, material);
  fixed.name = 'Bogie frames and current collectors';
  fixed.matrixAutoUpdate = false;
  group.add(fixed);
  const studios = roofStudios(coaches, light, { invalidate });
  const sparks = wheelSparks(group, pitch);
  scene.add(group);
  return {
    group,
    subject: studios.subject,
    hitCabin: studios.hitCabin,
    projectCabins(camera, width, height, focusedIndex) {
      group.updateMatrixWorld(true);
      return studios.projectCabins(camera, width, height, focusedIndex);
    },
    get company() {
      return studios.company;
    },
    length,
    headlights,
    headCab: coaches[0],
    tailCab: coaches[count - 1],
    coaches,
    taillights: headlights.map(([x, y, z]) => [-length - x, y, z]),
    update(state, rate, radio = {}) {
      const { index, speed, trainX: distance } = state;
      sparks.update(state, rate);
      for (let i = 0; i < count; i++) pose(coaches[i], i, distance);
      studios.update(state, radio.beat ?? light.time.value * 2, radio);
      material.visible = arrival.value > 0;
      uniforms.trainFront.value = group.position.x;
      material.transparent = arrival.value < 1;
      uniforms.route.value = liveries[index] ? index : 0;
      uniforms.livery.value.fromArray(liveries[uniforms.route.value]);
      uniforms.velocity.value = speed;
    },
    dispose() {
      studios.dispose();
      sparks.dispose();
      group.removeFromParent();
      cab.dispose();
      car.dispose();
      gear.dispose();
      material.dispose();
      atlas.dispose();
    },
  };
}
