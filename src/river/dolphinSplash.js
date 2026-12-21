import * as T from 'three';

// Two jumps can overlap, with two water crossings per jump. Each crossing
// carries the first disturbance, shoulder wash and fluke stroke in one slot.
const capacity = 4;
const dropletsPerPart = 48;
const airLifetime = .78;
export const sprayRange = 132;
export const contactUniforms = `
  uniform vec4 impacts[${capacity}]; // x, z, age, signed scale (+ entry)
  uniform vec4 shoulderContacts[${capacity}], flukeContacts[${capacity}]; // x, z, age, swell height
  uniform vec4 travelDir[${capacity}]; // direction, initial swell height, side bias
  uniform int impactCount;
`;

export function dolphinSplash(light, surface) {
  const contacts = {
    impacts: { value: Array.from({ length: capacity }, () => new T.Vector4()) },
    shoulderContacts: { value: Array.from({ length: capacity }, () => new T.Vector4()) },
    flukeContacts: { value: Array.from({ length: capacity }, () => new T.Vector4()) },
    travelDir: { value: Array.from({ length: capacity }, () => new T.Vector4()) },
    impactCount: { value: 0 },
  };
  const shared = `
    ${contactUniforms}
    uniform float waterY,origin,time;
    ${surface}
    float airDetail(vec2 p){
      return 1.-smoothstep(76.,${sprayRange.toFixed(1)},distance(p,cameraPosition.xz));
    }
    vec4 source(int slot,int part){
      vec4 main=impacts[slot];
      if(part==0)return vec4(main.xyz,travelDir[slot].z);
      return part==1?shoulderContacts[slot]:flukeContacts[slot];
    }
    vec2 flow(vec2 local,vec4 heading){
      return mat2(heading.xy,vec2(-heading.y,heading.x))*local;
    }
  `;
  const tint = `
    uniform vec3 haze,zenith,warm,sun;
    uniform float night;
    vec3 sprayLight(float foam,float sheen){
      vec3 ambient=mix(zenith,haze,.70);
      vec3 light=mix(vec3(.32,.43,.48),ambient,.54);
      light+=warm*(.11+.15*max(sun.y,0.))*(1.-night);
      return (light*(.58+.46*foam)+ambient*.21*sheen)*(1.-.56*night);
    }
  `;

  const drops = new T.Points(new T.BufferGeometry(), new T.ShaderMaterial({
    uniforms: { ...light, ...contacts, resolution: { value: 1 } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      ${shared}
      uniform float resolution;
      varying vec3 center;
      varying float opacity, edgeLight, slope;
      varying vec2 direction;
      void main(){
        int slot=gl_VertexID/${3 * dropletsPerPart};
        int part=gl_VertexID/${dropletsPerPart}%3;
        vec4 hit=source(slot,part), heading=travelDir[slot];
        bool entry=impacts[slot].w>0.;
        float size=abs(impacts[slot].w), r=position.x, s=position.y;
        float delay=position.z*(part==0?.075:.11);
        float t=hit.z-delay;
        float signSide=r<(.5+heading.w*.16)?-1.:1.;
        float spread=fract(r*7.37+s*2.83);
        float sideSpeed=(.26+2.68*spread*spread)*(entry?1.:.62);
        float alongSpeed=entry?(.37+1.86*s):(-.18+2.37*s);
        float lift=(part==0?(entry?1.50:1.75):(part==1?(entry?2.95:2.55):2.32));
        float up=size*(.41+lift*pow(r,.77))*(1.+.15*signSide*heading.w);
        float rise=t*(up-4.905*t);
        if(t<=0.||rise<0.){
          gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; return;
        }
        vec2 speed=flow(vec2(alongSpeed,sideSpeed*signSide),heading);
        vec2 p=hit.xy+speed*(t+.25*delay);
        center=vec3(p.x,waterY+hit.w+rise,p.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(center,1.);
        vec3 motion=mat3(viewMatrix)*vec3(speed.x,up-9.81*t,speed.y);
        direction=normalize(motion.xy+vec2(.0001));
        slope=min(.65,.20*length(motion.xy));
        float diameter=resolution*projectionMatrix[1][1]*(.007+.027*pow(fract(r*4.77+s*6.23),2.2))*size/gl_Position.w;
        gl_PointSize=clamp(diameter*(1.+slope),1.,21.);
        opacity=airDetail(p)*min(1.,diameter)*(.32+.45*s)*smoothstep(0.,.020,t)
          *(1.-smoothstep(.68,1.,t*4.905/up));
        edgeLight=fract(r+s*3.25);
      }`,
    fragmentShader: `
      uniform float waterY,origin,time;
      ${surface}
      ${tint}
      varying vec3 center;
      varying float opacity, edgeLight, slope;
      varying vec2 direction;
      void main(){
        if(center.y<waterY+swell(center.xz).x)discard;
        vec2 d=(gl_PointCoord*2.-1.)*vec2(1.,-1.);
        float across=dot(d,vec2(-direction.y,direction.x));
        float mask=1.-smoothstep(.30,1.,dot(d,d)+slope*3.3*across*across);
        gl_FragColor=vec4(sprayLight(.62+edgeLight*.38,.7),opacity*mask);
      }`,
  }));
  const dropData = new Float32Array(3 * 3 * dropletsPerPart * capacity);
  let seed = 26147;
  for (let i = 0; i < 3 * 3 * dropletsPerPart; i++) {
    dropData[i] = (seed = (seed * 16807) % 2147483647) / 2147483647;
    // The first drop at each contact has no launch delay.
    if (i % (3 * dropletsPerPart) === 2) dropData[i] = 0;
  }
  for (let slot = 1; slot < capacity; slot++)
    dropData.copyWithin(slot * 9 * dropletsPerPart, 0, 9 * dropletsPerPart);
  drops.geometry.setAttribute('position', new T.BufferAttribute(dropData, 3));
  drops.frustumCulled = false;
  drops.name = 'Breach spray';
  drops.renderOrder = 5;
  drops.onBeforeRender = renderer => {
    drops.material.uniforms.resolution.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height;
  };

  // Each pair of low water sheets forks at the impact. They are cut by the
  // same waterline as the animal and the drops in both views.
  const sheet = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({
    uniforms: { ...light, ...contacts },
    transparent: true,
    side: T.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    vertexShader: `
      ${shared}
      attribute vec2 contactIndex;
      varying vec3 P;
      varying vec2 sheetUV;
      varying float alpha, crest;
      void main(){
        int slot=int(contactIndex.x), part=int(contactIndex.y);
        vec4 hit=source(slot,part), heading=travelDir[slot];
        bool entry=impacts[slot].w>0.;
        float s=position.x, r=position.y, side=position.z, size=abs(impacts[slot].w);
        float t=max(0.,hit.z-.032*s*s);
        float duration=part==0?.23:(part==1?.34:.27);
        if(hit.z<0.||hit.z>duration+.055){
          gl_Position=vec4(2.,2.,2.,1.); alpha=0.; return;
        }
        float life=clamp(t/duration,0.,1.);
        float grain=.69+.21*sin(s*24.3+side*2.+heading.w)+.10*sin(s*49.7+float(part));
        float lobe=(1.+side*.30*heading.w)*(.58+.42*sin(3.14159*s));
        float push=part==0?.47:(part==1?1.:.69);
        vec2 fan=vec2(mix(.27,1.65,s),side*mix(2.4,.42,s)*(entry?1.:.52));
        if(part==2)fan*=vec2(.60,1.24);
        // A rooted wedge rolls out at the base as its scalloped lip rises and falls.
        vec2 lip=fan*push*(.05+t*(1.16+.42*grain))*lobe;
        vec2 drift=vec2(.47,.12*side)*t;
        vec2 p=hit.xy+flow(size*(drift+lip*(.40+.60*r)),heading);
        float lift=(entry?1.87:1.62)*(part==0?.58:(part==1?1.27:1.02));
        float rise=t*max(0.,lift*lobe*grain-4.905*t)*r*(1.12-.12*r);
        float height=mix(swell(p).x-.014,hit.w+rise+.018,r);
        P=vec3(p.x,waterY+height,p.y);
        sheetUV=vec2(s,r);
        crest=r*grain*(1.-life);
        alpha=airDetail(p)*smoothstep(0.,.036,t)*(1.-smoothstep(.45,1.0,life));
        gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
      }`,
    fragmentShader: `
      uniform float waterY,origin,time;
      ${surface}
      ${tint}
      varying vec3 P;
      varying vec2 sheetUV;
      varying float alpha, crest;
      void main(){
        if(alpha<.001||P.y<waterY+swell(P.xz).x)discard;
        vec3 n=normalize(cross(dFdx(P),dFdy(P)));
        vec3 v=normalize(cameraPosition-P);
        float shine=pow(1.-abs(dot(n,v)),2.);
        float folds=sin(sheetUV.x*56.+sheetUV.y*8.)*.26+sin(sheetUV.x*104.-sheetUV.y*13.)*.19;
        float edge=smoothstep(.04,.18,sheetUV.x)*(1.-smoothstep(.84,.99,sheetUV.x));
        float spray=smoothstep(-.32,.37,folds+(1.-sheetUV.y)*.61);
        float density=alpha*edge*spray*(.61+.23*crest);
        gl_FragColor=vec4(sprayLight(.52+crest,shine),density);
      }`,
  }));
  const positions = [], indices = [], contactIndex = [];
  const columns = 14, rows = 4;
  for (let slot = 0; slot < capacity; slot++) {
    for (let part = 0; part < 3; part++) {
      for (const side of [-1, 1]) {
        const first = positions.length / 3;
        for (let y = 0; y <= rows; y++) {
          for (let x = 0; x <= columns; x++) {
            positions.push(x / columns, y / rows, side);
            contactIndex.push(slot, part);
            if (!y || !x) continue;
            const i = first + y * (columns + 1) + x;
            indices.push(i - columns - 2, i - 1, i, i - columns - 2, i, i - columns - 1);
          }
        }
      }
    }
  }
  const sheetIndicesPerHit = indices.length / capacity;
  sheet.geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  sheet.geometry.setAttribute('contactIndex', new T.Float32BufferAttribute(contactIndex, 2));
  sheet.geometry.setIndex(indices);
  sheet.frustumCulled = false;
  sheet.name = 'Dolphin water sheets';
  sheet.renderOrder = 4;

  return {
    contacts, drops, sheet,
    update(count, youngest) {
      contacts.impactCount.value = count;
      drops.visible = youngest < airLifetime;
      sheet.visible = youngest < .4;
      drops.geometry.setDrawRange(0, count * 3 * dropletsPerPart);
      sheet.geometry.setDrawRange(0, count * sheetIndicesPerHit);
    },
    dispose() {
      drops.geometry.dispose();
      drops.material.dispose();
      sheet.geometry.dispose();
      sheet.material.dispose();
    },
  };
}
