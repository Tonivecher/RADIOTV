import * as T from 'three';
import { createDolphins } from './dolphins.js';
import { contactUniforms } from './dolphinSplash.js';
import { trailLifetime } from './dolphinMotion.js';
import { scooterCrestProfile, swellPhase } from './scooterMotion.js';
import { shipContourTexture, shipSurface, shipWash } from './shipWater.js';

// Periodic slopes instead of screen-space grain. Mips progressively remove waves
// that are too small for a pixel, notably at the opposite bank.
function waveSlopes() {
  const n = 256,
    mask = n - 1,
    length = n * n;
  const field = new Float32Array(length),
    tmp = new Float32Array(length);
  const bytes = new Uint8Array(length * 4);
  let seed = 72663;
  for (let i = 0; i < length; i++) {
    field[i] = (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    // Unfiltered grains for the ship foam. RGB still carries the wave field.
    bytes[4 * i + 3] = Math.round((field[i] + 0.5) * 255);
  }
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < length; i++) {
      const row = i & ~mask;
      tmp[i] =
        (field[row | ((i - 1) & mask)] + field[i] * 2 + field[row | ((i + 1) & mask)]) * 0.25;
    }
    for (let i = 0; i < length; i++) {
      field[i] = (tmp[(i - n) & (length - 1)] + 2 * tmp[i] + tmp[(i + n) & (length - 1)]) * 0.25;
    }
  }
  const channel = (x) => Math.round(Math.min(255, Math.max(0, 127.5 + x * 840)));
  for (let i = 0; i < length; i++) {
    const row = i & ~mask;
    bytes[4 * i] = channel(field[row | ((i + 1) & mask)] - field[row | ((i - 1) & mask)]);
    bytes[4 * i + 1] = channel(field[(i + n) & (length - 1)] - field[(i - n) & (length - 1)]);
    bytes[4 * i + 2] = channel(field[i]);
  }
  const tex = new T.DataTexture(bytes, n, n);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

// Deep-water dispersion (omega² = g |k|). Displace the near field and use
// the same analytic derivatives for the mirror, glints and dolphin waterline.
export const riverSwell = `
  vec3 swell(vec2 p){
    vec2 world=p+vec2(origin,0.);
    ${swellPhase}
    vec3 slope=cos(phase)*amp;
    return vec3(dot(sin(phase),amp),dot(slope,kx),dot(slope,kz))*
      (1.-smoothstep(54.,104.,distance(p,cameraPosition.xz)));
  }
`;
export const scooterSurface = `
  uniform vec4 skiCrests[2];
  uniform vec2 skiHeadings[2];
  ${scooterCrestProfile}
  vec3 waterSwell(vec2 p){
    vec3 wave=swell(p);
    for(int i=0;i<2;i++){
      vec2 q=p-skiCrests[i].xy;
      if(skiCrests[i].z>0. && dot(q,q)<324.)
        wave+=skiCrest(p,skiCrests[i],skiHeadings[i]);
    }
    return wave;
  }
`;

export const scooterWakeMap = { width: 640, height: 384, spanX: 180, spanZ: 106 };
export const scooterWakeNoise = `
  float skiCells(vec2 p){
    // Both cells sharing a corner must hash the same lattice coordinate.
    uvec2 i=uvec2(ivec2(floor(p)));
    uvec4 h=uvec4(i.x,i.x+1u,i.x,i.x+1u)*1597334677u+
      uvec4(i.y,i.y,i.y+1u,i.y+1u)*3812015801u;
    h=(h^(h>>16u))*2246822519u;
    h=(h^(h>>13u))*3266489917u;
    vec4 k=vec4((h^(h>>16u))>>8u)/16777216.;
    vec2 f=fract(p);
    vec2 v=f*f*(3.-2.*f);
    return mix(mix(k.x,k.y,v.x),mix(k.z,k.w,v.x),v.y);
  }
`;

export function scooterWaterUniforms() {
  return {
    skiCrests: { value: [new T.Vector4(), new T.Vector4()] },
    skiHeadings: { value: [new T.Vector2(), new T.Vector2()] },
    skiShadows: { value: [new T.Vector4(0,0,0,0), new T.Vector4(0,0,0,0)] },
    skiShadowContact: { value: new Float32Array(2) },
    skiShadowHull: { value: [new T.Vector4(), new T.Vector4()] },
    skiShadowRider: { value: [new T.Vector4(), new T.Vector4()] },
    skiShadowHullShape: { value: [new T.Vector3(), new T.Vector3()] },
    skiShadowRiderShape: { value: [new T.Vector3(), new T.Vector3()] },
    skiShadowProjection: { value: [new T.Vector3(), new T.Vector3()] },
    skiLandings: { value: [new T.Vector4(), new T.Vector4()] },
    skiWake: { value: null },
    skiWakeCenter: { value: new T.Vector2() },
    skiWakeActive: { value: 0 },
  };
}

function surfaceGrid() {
  // Keep the dense patch around the camera and stretch only the outer
  // rings. The horizon still spans the full 10.4 km of the original plane.
  const plane = new T.PlaneGeometry(2, 2, 144, 144);
  plane.rotateX(-Math.PI / 2);
  const p = plane.attributes.position;
  const span = (u) => 100 * u + Math.sign(u) * 5100 * Math.pow(Math.max(0, Math.abs(u) * 5 - 4), 5);
  for (let i = 0; i < p.count; i++) p.setXYZ(i, span(p.getX(i)), 0, span(p.getZ(i)));
  return plane;
}

const vertexShader = `
  uniform mat4 mirrorVP;
  uniform float origin,time;
  varying vec3 pos;
  varying vec2 gradient;
  varying vec4 projected;
  ${riverSwell}
  ${scooterSurface}
  ${shipSurface}
  void main(){
    vec4 p=modelMatrix*vec4(position,1.);
    vec3 wave=waterSwell(p.xz);
    p.y+=wave.x+shipLift(p.xz,distance(p.xyz,cameraPosition));
    gradient=wave.yz;
    pos=p.xyz;
    projected=mirrorVP*p;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`;

const fragmentShader = `
  uniform sampler2D planar, ripples;
  uniform vec3 warm,zenith,haze,sun;
  uniform float time,night,waterY,bank,origin;
  ${contactUniforms}
  uniform vec4 skiShadows[2],skiLandings[2];
  uniform float skiShadowContact[2];
  uniform vec4 skiShadowHull[2],skiShadowRider[2];
  uniform vec3 skiShadowHullShape[2],skiShadowRiderShape[2],skiShadowProjection[2];
  uniform sampler2D skiWake;
  uniform vec2 skiWakeCenter;
  uniform float skiWakeActive;
  varying vec3 pos;
  varying vec2 gradient;
  varying vec4 projected;
  vec3 layer(vec2 uv){return texture2D(ripples,uv).rgb*2.-1.;}
  ${shipSurface}
  ${shipWash}
  float sq(float x){return x*x;}
  float skiCast(vec2 p,vec4 spot,vec3 shape){
    vec2 q=p-spot.xy;
    if(max(abs(q.x),abs(q.y))>=spot.w) return 0.;
    vec2 elliptical=vec2(q.x*shape.x,dot(q,shape.yz));
    return spot.z*(1.-smoothstep(.15,1.,dot(elliptical,elliptical)));
  }
  ${scooterWakeNoise}
  const vec2 skiTexel=1./vec2(${scooterWakeMap.width}.,${scooterWakeMap.height}.);
  vec2 skiFoam(vec2 uv){
    // Cubic B-spline, pairing each two weights into one hardware bilinear tap.
    vec2 grid=uv/skiTexel-.5;
    vec2 f=fract(grid), g=1.-f, f2=f*f, f3=f*f2;
    vec2 w0=g*g*g/6., w3=f3/6.;
    vec2 w1=(4.-6.*f2+3.*f3)/6., w2=1.-w0-w1-w3;
    vec2 a=w0+w1, b=w2+w3;
    vec2 center=(floor(grid)+.5)*skiTexel;
    vec2 lo=center+(-1.+w1/a)*skiTexel, hi=center+(1.+w3/b)*skiTexel;
    return mix(
      a.x*texture2D(skiWake,lo).rg+b.x*texture2D(skiWake,vec2(hi.x,lo.y)).rg,
      a.x*texture2D(skiWake,vec2(lo.x,hi.y)).rg+b.x*texture2D(skiWake,hi).rg,b.y);
  }
  float wake(vec2 point,float phase,float speed,float lane,float foam){
    float stern=cameraPosition.x+mod(time*speed+phase+122.-bank,1664.)-832.;
    float aft=(stern-point.x)*sign(speed);
    float travel=max(aft+6.,.001);
    float radius=abs(point.y-lane);
    float cusp=radius-travel*.247;
    float width=.35+.021*travel;
    float weight=smoothstep(-6.,1.,aft)*(1.-smoothstep(8.,74.,aft));
    float wave=exp(-abs(cusp-.2*foam)/width)*(.53+.47*sin(cusp*5.41+foam*2.));
    float bubbles=exp(-radius*.57)*smoothstep(6.,9.,aft)*exp(-travel*.036);
    return weight*(wave+1.42*bubbles)*(.64+.36*foam);
  }
  void main(){
    vec3 V=normalize(cameraPosition-pos);
    float d=distance(cameraPosition,pos);
    float nearDetail=1.-smoothstep(52.,260.,d);
    vec2 p=pos.xz;
    vec2 pier=vec2(mod(p.x+16.,32.)-16.,p.y);
    vec2 edge=abs(pier)-vec2(1.19,1.79);
    float wall=length(max(vec2(0.),edge))+min(max(edge.x,edge.y),0.);
    float corridor=1.-smoothstep(220.,470.,d);
    float contact=(1.-smoothstep(0.,1.78,wall))*corridor;
    // Flow follows the viaduct. Each band has its own direction and drift.
    const mat2 axes=mat2(.51,.86,-.86,.51);
    vec2 st=axes*(p+vec2(origin,0.));
    vec3 a=layer(st/vec2(168.,93.)+time*vec2(-.0021,.0026));
    vec3 b=layer((st+vec2(st.y,-st.x)*.22)/vec2(76.,33.)-time*vec2(.004,.0064)+a.xy*.004);
    vec3 c=layer((st+vec2(-st.y,st.x)*.31)/vec2(39.,16.)+time*vec2(.008,-.013)+b.xy*.002);
    vec4 f=texture2D(ripples,st/vec2(17.,8.4)-time*vec2(.01,-.029)+b.xy*.005)*2.-1.;
    vec2 waves=(.56*a.xy+.79*b.xy+.67*c.xy+.52*f.xy)*vec2(.59,1.);
    vec2 ripple=waves*axes-gradient*12.;
    float spray=0.;
    float skiContact=0.,skiShadow=0.;
    if(skiWakeActive>0.){
      vec2 uv=(p-skiWakeCenter)/vec2(${scooterWakeMap.spanX}.,-${scooterWakeMap.spanZ}.)+.5;
      vec2 world=p+vec2(origin,0.);
      float footprint=max(length(dFdx(world)),length(dFdy(world)));
      vec2 margin=min(uv,1.-uv);
      if(all(greaterThan(margin,2.*skiTexel))){
        vec2 probe=texture2D(skiWake,uv).rg;
        if(max(probe.r,probe.g)>.0){
          vec2 wet=skiFoam(uv);
          vec2 noiseAt=mat2(.81,.59,-.59,.81)*(world-vec2(.12*time,.075*time));
          float drift=skiCells(noiseAt*.93);
          float patches=skiCells(noiseAt*3.1+vec2(1.7,-2.1)*drift);
          float focus=1.-smoothstep(.025,.12,footprint);
          float grain=mix(.5,skiCells(noiseAt*12.7+vec2(patches*1.4)),focus);
          float coverage=smoothstep(.23,.77,.46*patches+.25*drift+.30*grain+.17*wet.r);
          float edgeFade=smoothstep(2.,7.,min(margin.x/skiTexel.x,margin.y/skiTexel.y));
          float mask=edgeFade*smoothstep(0.,.027,max(probe.r,probe.g));
          spray+=mask*wet.r*(.18+1.10*coverage);
          vec2 turbulence=vec2(patches-drift,drift-.5);
          ripple+=mask*wet.g*(1.9*waves*axes+2.7*turbulence);
        }
      }
    }
    for(int i=0;i<2;i++){
      vec4 c=skiShadows[i];
      vec2 q=p-c.xy;
      float range=dot(q,q);
      float contactStrength=skiShadowContact[i];
      if(contactStrength>0. && range<3.6){
        vec2 axis=vec2(sin(c.z),cos(c.z));
        vec2 local=vec2((dot(q,axis)+.18)*.69,dot(q,vec2(axis.y,-axis.x))*1.78);
        skiContact+=contactStrength*(1.-smoothstep(.18,1.,dot(local,local)));
      }
      if(skiShadowHull[i].z>0. && range<324.){
        vec3 projection=skiShadowProjection[i];
        float rise=pos.y-waterY-projection.z;
        // The displaced surface intercepts the ray sooner on a crest. The
        // existing fine wave slopes break up the edge between grid vertices.
        vec2 surface=p-projection.xy*rise+.045*waves*axes;
        float hull=skiCast(surface,skiShadowHull[i],skiShadowHullShape[i]);
        float rider=skiCast(surface,skiShadowRider[i],skiShadowRiderShape[i]);
        skiShadow+=(max(hull,rider)+.19*min(hull,rider))*(1.-smoothstep(196.,324.,range));
      }
      vec4 hit=skiLandings[i];
      vec2 delta=p-hit.xy;
      if(hit.w>0. && dot(delta,delta)<81.){
        float r=length(delta);
        float front=r-.42-hit.z*2.7+.13*f.z;
        float ring=hit.w*exp(-abs(front)*2.1);
        ripple+=delta/max(r,.01)*ring*cos(front*9.5)*1.5;
        spray+=ring*(.28+.47*smoothstep(-.19,.25,f.z));
      }
    }
    float dolphinFoam=0.;
    if(impactCount>0 && d<152.){
      float detail=1.-smoothstep(70.,152.,d);
      for(int i=0;i<impactCount;i++){
        vec4 hit=impacts[i];
        vec2 q=p-hit.xy;
        if(dot(q,q)>49.)continue;
        vec4 heading=travelDir[i];
        vec2 dir=heading.xy, side=vec2(-dir.y,dir.x);
        bool entry=hit.w>0.;
        float strength=abs(hit.w)*detail*(1.-smoothstep(.42,${trailLifetime},hit.z));
        float flecks=smoothstep(-.45,.53,.76*f.z+.38*c.z+.34*b.z);
        for(int part=0;part<3;part++){
          vec4 source=part==0?hit:(part==1?shoulderContacts[i]:flukeContacts[i]);
          float age=source.z;
          if(age<0. || age>1.82)continue;
          q=p-source.xy;
          float advance=dot(q,dir), across=dot(q,side);
          float build=smoothstep(0.,part==0?.032:.063,age);
          float decay=1.-smoothstep(.26,part==0?1.32:1.72,age);
          float action=strength*build*decay;
          float bias=across*heading.w;
          float spread=part==0?(entry?.51:.58):(part==1?.93:1.02);
          float along=(advance-.40*age)*(part==2?1.30:(entry?.82:.61));
          float lateral=across*(entry?.77:1.32);
          float r=length(vec2(along,lateral));
          float front=r-spread*age-.09-.062*b.z-.039*f.z;
          float fan=smoothstep(-.84,.22,advance/max(r,.11)+bias*.51);
          float rim=exp(-abs(front)*mix(5.4,8.0,decay))*fan;
          float lace=rim*smoothstep(-.21,.66,flecks+.28*sin(23.*across+12.*along+3.*b.z)-.23);
          float runout=max(0.,advance-(.24+.74*age));
          float churn=length(vec2(runout+max(0.,-advance)*1.6,lateral));
          float froth=1.-smoothstep(.02,.25+spread*.37*age,churn+.13*f.z+.06*c.z);
          float choppy=(part==0?.71:(part==1?.88:1.));
          dolphinFoam+=action*choppy*(.64*lace+.59*froth*flecks);
          ripple+=q/max(r,.12)*action*rim*.68*cos(front*13.);
        }
      }
    }
    float eddy=contact*sin(7.*wall-2.6*time+b.z*2.);
    ripple+=.19*eddy*normalize(pier+vec2(.0001));
    float hullShade,hullFoam,hullChurn;
    shipWater(p,d,f,b,ripple,hullShade,hullFoam,hullChurn);
    vec3 N=normalize(vec3(.039*ripple.x,1.,.039*ripple.y));
    vec3 R=reflect(-V,N);
    vec2 slope=(mat3(viewMatrix)*vec3(ripple.x,0.,ripple.y)).xz;
    vec2 uv=projected.xy/projected.w*.5+.5;
    float scale=(.52+.48*nearDetail)*(1.-.84*contact);
    uv+=slope*vec2(.0043,.049)*scale;
    uv=clamp(uv,.012,.988);
    vec2 delta=vec2(.00019,.0026+.0031*scale);
    vec3 mirror=.54*texture2D(planar,uv).rgb+
       .23*(texture2D(planar,uv+delta).rgb+texture2D(planar,uv-delta).rgb);

    // Keep the three silhouette taps everywhere. Only the wide glow fades
    // on distant sunlit water. At night the key light points at the moon.
    float highSun=smoothstep(.085,.225,sun.y*(1.-night));
    float glow=1.-highSun*smoothstep(68.,124.,d);
    if(glow>0.){
      // The mirror has no mip chain. Avoid implicit derivatives in the branch.
      vec3 haloA=textureLod(planar,uv+delta*3.1,0.).rgb;
      vec3 haloB=textureLod(planar,uv-delta*3.1,0.).rgb;
      mirror+=max(vec3(0.),max(haloA,haloB)-mirror-.09)*(.055+.092*night)*glow;
    }
    float sky=clamp(dot(N,V),0.,1.);
    float fresnel=.035+.965*pow(1.-sky,4.7);
    vec3 deep=mix(vec3(.047,.132,.155),vec3(.023,.055,.093),night)+.076*zenith;
    float modulation=clamp(.24*a.z+.32*b.z+.18*c.z+.26*ripple.y,-1.,1.);
    deep*=1.+.27*modulation;
    deep=mix(deep,haze*.52,.31*smoothstep(95.,360.,d));
    vec3 result=mix(deep,mirror*vec3(.94,.955,.985),.37+.53*fresnel);
    float crest=smoothstep(.18,.84,abs(ripple.y)+.16*c.z);
    result+=.036*modulation*(1.-.36*night);
    result+=haze*(.068*crest+.016*max(0.,eddy))*(1.-.31*night);

    // Low sun: a broken, tapering path of highlights. Dark reflections of
    // buildings and bridge spans occlude the strongest highlights.
    float lit=smoothstep(.15,.61,dot(mirror,vec3(.235,.625,.14)));
    vec2 H=normalize(sun.xz);
    float az=dot(R.xz,vec2(-H.y,H.x));
    float angle=R.y-sun.y;
    float disc=exp(-sq(az/.022)-sq(angle/.046));
    float halo=exp(-sq(az/.086)-sq(angle/.155));
    float diffusePath=exp(-sq(az/.26)-sq(angle/.44));
    float daylight=(1.-night*.66)*smoothstep(-.032,.04,sun.y)*smoothstep(.64,.99,dot(R.xz,H));
    float shadeZ=p.y+sun.z*(-waterY)/max(.045,sun.y);
    float castShadow=1.-smoothstep(.7,10.,abs(shadeZ));
    float under=1.-smoothstep(1.1,8.4,abs(p.y));
    result*=1.-min(.52,skiContact+skiShadow*mix(.86,.43,fresnel));
    result+=mix(warm,vec3(1.,.95,.87),.18)*daylight*(1.-.94*castShadow)*(1.-.74*skiShadow)*
      (lit*(disc*.56+halo*.19)+(.03+.06*lit)*diffusePath);
    result*=1.-(.18*under+.12*castShadow*daylight)*corridor;
    result*=1.-.30*contact-.15*(1.-smoothstep(0.,.24,wall));
    result+=haze*.086*(1.-smoothstep(.008,.22,abs(wall-.24-.105*b.z)))*corridor;
    result=mix(result,haze,.72*smoothstep(280.,1220.,d));
    if(p.y< -45.&&p.y> -138.){
      float froth=wake(p,497.,5.4,-95.,f.z)+wake(p,858.,-4.7,-68.,f.z)+wake(p,256.,6.2,-114.,f.z);
      result+=froth*mix(vec3(.44,.418,.392),vec3(.16,.211,.32),night);
    }
    result*=1.-min(.42,hullShade);
    vec3 wash=mix(vec3(.20,.33,.365),haze*.63,.26+.29*night)*(1.-.49*night);
    result=mix(result,wash,min(.49,.62*hullChurn));
    vec3 aerated=mix(vec3(.68,.76,.76),haze,.27+.26*night)*(1.-.48*night);
    result=mix(result,aerated,min(.69,hullFoam));
    vec3 froth=mix(vec3(.74,.87,.93),warm,.24)*(1.-.56*night);
    result=mix(result,froth,min(.92,spray));
    if(dolphinFoam>0.){
      vec3 dolphinWash=(mix(vec3(.48,.57,.60),haze,.31)+warm*.12*(1.-night))*(1.-.56*night);
      float coverage=dolphinFoam*(1.+.55*smoothstep(20.,57.,d));
      result=mix(result,dolphinWash,min(.59,coverage));
    }
    gl_FragColor=vec4(result,1.);
  }
`;

export function createRiver(scene, light, wakes, scooters = scooterWaterUniforms()) {
  const target = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  target.texture.name = 'River reflection';
  const mirror = new T.PerspectiveCamera(),
    vp = new T.Matrix4(),
    clip = new T.Vector4(),
    corner = new T.Vector4(),
    dolphins = createDolphins(scene, light, wakes[2], riverSwell),
    waves = waveSlopes(),
    contours = shipContourTexture();
  const uniforms = {
    ...light,
    ...dolphins.contacts,
    ...scooters,
    planar: { value: target.texture },
    ships: { value: wakes },
    shipContours: { value: contours },
    mirrorVP: { value: vp },
    ripples: { value: waves },
  };
  const material = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    toneMapped: false,
  });
  const geometry = surfaceGrid();
  const water = new T.Mesh(geometry, material);
  water.position.y = light.waterY.value;
  water.name = 'River';
  water.renderOrder = 3;
  scene.add(water);
  const hidden = [];
  let hasReflection = false,
    skipped = 0,
    lastFov = 0,
    lastHorizonOffset = 0,
    lastOrigin = NaN,
    lastWaterY = NaN;
  const camPos = new T.Vector3(),
    lastCamPos = new T.Vector3(),
    lastCamQuat = new T.Quaternion();
  function omit(o) {
    if (o.visible && (o === water || o.userData.skipReflection)) {
      hidden.push(o);
      o.visible = false;
    }
  }
  function invalidate() {
    hasReflection = false;
    skipped = 0;
  }
  function reflect(renderer, camera, width, height, route = light.time.value, stride = 1) {
    const y = light.waterY.value;
    camera.updateWorldMatrix(true, false);
    camPos.setFromMatrixPosition(camera.matrixWorld);
    dolphins.update(route, camPos);
    water.position.set(camPos.x, y, camPos.z);
    const ratio = Math.min(0.54, 1232 / Math.max(1, width));
    // Horizon drifts as the camera travels. Keep the allocation stable until the viewport resizes.
    const w = Math.max(2, Math.round(width * ratio)),
      h = Math.max(2, Math.round(height * ratio * 0.69));
    const origin = light.origin.value;
    const fov = camera.fov;
    const horizonOffset = camera.projectionMatrix.elements[9];
    const mustRender =
      !hasReflection ||
      stride <= 1 ||
      skipped >= stride - 1 ||
      w !== target.width ||
      h !== target.height ||
      origin !== lastOrigin ||
      Math.abs(y - lastWaterY) > 0.05 ||
      camPos.distanceTo(lastCamPos) > 1.8 ||
      2 * Math.acos(T.MathUtils.clamp(Math.abs(camera.quaternion.dot(lastCamQuat)), 0, 1)) > 0.08 ||
      Math.abs(fov - lastFov) > 0.5 ||
      Math.abs(horizonOffset - lastHorizonOffset) > 0.015;
    if (!mustRender) {
      skipped++;
      return;
    }
    skipped = 0;
    hasReflection = false;
    mirror.position.set(camPos.x, 2 * y - camPos.y, camPos.z);
    const q = camera.quaternion;
    mirror.quaternion.set(-q.x, q.y, -q.z, q.w);
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.layers.mask = camera.layers.mask;
    // The reflected basis reverses pitch and roll while preserving yaw.
    // Map the visible lower half to the upper mirror frustum.
    // Keep a small border around that crop for disturbed rays on the water.
    const proj = mirror.projectionMatrix.copy(camera.projectionMatrix);
    const e = proj.elements;
    // Looking down from above the train exposes more water than a level shot.
    const down = Math.max(0, -camera.matrixWorld.elements[9]) * e[5];
    const span = T.MathUtils.clamp(1.27 - e[9] + down, 0.82, 2.3);
    const sy = 2 / span;
    e[0] *= 0.92;
    e[8] *= 0.92;
    e[5] *= sy;
    e[9] = 1 - 0.13 * sy;
    mirror.updateMatrixWorld(true);
    // Oblique near plane in mirror space. Keep the troughs but exclude the
    // submerged hull and foundations from the reflected image.
    const m = mirror.matrixWorld.elements;
    clip.set(m[1], m[5], m[9], m[13] - y + 0.06);
    corner.set(
      (Math.sign(clip.x) + e[8]) / e[0],
      (Math.sign(clip.y) + e[9]) / e[5],
      -1,
      (1 + e[10]) / e[14]
    );
    const spanToWater = clip.dot(corner);
    if (spanToWater > 1e-5) {
      clip.multiplyScalar(2 / spanToWater);
      e[2] = clip.x;
      e[6] = clip.y;
      e[10] = clip.z + 1;
      e[14] = clip.w;
    }
    mirror.projectionMatrixInverse.copy(proj).invert();
    vp.multiplyMatrices(proj, mirror.matrixWorldInverse);
    if (w !== target.width || h !== target.height) target.setSize(w, h);
    const saved = renderer.getRenderTarget(),
      auto = renderer.autoClear;
    const face = renderer.getActiveCubeFace(),
      mip = renderer.getActiveMipmapLevel();
    try {
      scene.traverseVisible(omit);
      renderer.setRenderTarget(target);
      renderer.autoClear = true;
      renderer.render(scene, mirror);
      lastCamPos.copy(camPos);
      lastCamQuat.copy(camera.quaternion);
      lastFov = fov;
      lastHorizonOffset = horizonOffset;
      lastOrigin = origin;
      lastWaterY = y;
      hasReflection = true;
    } finally {
      renderer.setRenderTarget(saved, face, mip);
      renderer.autoClear = auto;
      for (const obj of hidden) obj.visible = true;
      hidden.length = 0;
    }
  }
  return {
    reflect,
    invalidate,
    dispose() {
      dolphins.dispose();
      scene.remove(water);
      geometry.dispose();
      material.dispose();
      target.dispose();
      waves.dispose();
      contours.dispose();
    },
  };
}
