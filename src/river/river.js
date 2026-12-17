import * as T from 'three';

// Periodic slopes instead of screen-space grain. Mips progressively remove waves
// that are too small for a pixel, notably at the opposite bank.
function waveSlopes() {
  const n = 256,
    mask = n - 1,
    length = n * n;
  const field = new Float32Array(length),
    tmp = new Float32Array(length);
  let seed = 72663;
  for (let i = 0; i < length; i++)
    field[i] = (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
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
  const bytes = new Uint8Array(length * 4);
  const channel = (x) => Math.round(Math.min(255, Math.max(0, 127.5 + x * 840)));
  for (let i = 0; i < length; i++) {
    const row = i & ~mask;
    bytes[4 * i] = channel(field[row | ((i + 1) & mask)] - field[row | ((i - 1) & mask)]);
    bytes[4 * i + 1] = channel(field[(i + n) & (length - 1)] - field[(i - n) & (length - 1)]);
    bytes[4 * i + 2] = channel(field[i]);
    bytes[4 * i + 3] = 255;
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

const vertexShader = `
  uniform mat4 mirrorVP;
  varying vec3 pos;
  varying vec4 projected;
  void main(){
    vec4 p=modelMatrix*vec4(position,1.);
    pos=p.xyz;
    projected=mirrorVP*p;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`;

const fragmentShader = `
  uniform sampler2D planar, ripples;
  uniform vec3 warm,zenith,haze,sun;
  uniform vec4 ships[3];
  uniform float time,night,waterY,bank,origin;
  varying vec3 pos;
  varying vec4 projected;
  vec3 layer(vec2 uv){return texture2D(ripples,uv).rgb*2.-1.;}
  float sq(float x){return x*x;}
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
    vec3 f=layer(st/vec2(17.,8.4)-time*vec2(.01,-.029)+b.xy*.005);
    vec2 waves=(.56*a.xy+.79*b.xy+.67*c.xy+.52*f.xy)*vec2(.59,1.);
    vec2 ripple=waves*axes;
    float eddy=contact*sin(7.*wall-2.6*time+b.z*2.);
    ripple+=.19*eddy*normalize(pier+vec2(.0001));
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

    vec3 haloA=texture2D(planar,uv+delta*3.1).rgb;
    vec3 haloB=texture2D(planar,uv-delta*3.1).rgb;
    mirror+=max(vec3(0.),max(haloA,haloB)-mirror-.09)*(.055+.092*night);
    float sky=clamp(dot(N,V),0.,1.);
    float fresnel=.035+.965*pow(1.-sky,4.7);
    vec3 deep=mix(vec3(.047,.132,.155),vec3(.023,.055,.093),night)+.076*zenith;
    float modulation=clamp(.24*a.z+.32*b.z+.18*c.z+.26*ripple.y,-1.,1.);
    deep*=1.+.27*modulation;
    float bank=smoothstep(95.,360.,d);
    deep=mix(deep,haze*.52,.31*bank);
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
    result+=mix(warm,vec3(1.,.95,.87),.18)*daylight*(1.-.94*castShadow)*
      (lit*(disc*.56+halo*.19)+(.03+.06*lit)*diffusePath);
    result*=1.-(.18*under+.12*castShadow*daylight)*corridor;
    result*=1.-.30*contact-.15*(1.-smoothstep(0.,.24,wall));
    result+=haze*.086*(1.-smoothstep(.008,.22,abs(wall-.24-.105*b.z)))*corridor;
    result=mix(result,haze,.72*smoothstep(280.,1220.,d));
    if(p.y< -45.&&p.y> -138.){
      float froth=wake(p,497.,5.4,-95.,f.z)+wake(p,858.,-4.7,-68.,f.z)+wake(p,256.,6.2,-114.,f.z);
      result+=froth*mix(vec3(.44,.418,.392),vec3(.16,.211,.32),night);
    }
    for(int i=0;i<3;i++){
      vec4 hull=ships[i];
      vec2 uv=vec2((hull.x-p.x)*hull.z,abs(p.y-hull.y));
      float side=hull.w*.19;
      float travel=uv.x+hull.w;
      if(travel>0.&&travel<157.&&uv.y<51.){
        float spread=travel*.234;
        float crest=uv.y-spread-.83*f.z;
        float foam=exp(-abs(crest)/(.5+travel*.016))*(.67+.33*sin(crest*4.8+a.z));
        foam+=exp(-uv.y*.39)*smoothstep(hull.w*1.52,hull.w*2.15,travel)*1.41;
        if(i==2){
          float bow=smoothstep(1.7,22.,travel);
          float keel=8.36*sqrt(bow);
          float contact=(1.-smoothstep(keel,keel+1.85,uv.y))*smoothstep(1.,8.,travel);
          result*=1.-.41*contact*(1.-smoothstep(73.,84.,travel));
          foam+=.64*exp(-abs(uv.y-keel-.56*f.z)*1.44)*smoothstep(2.,6.,travel)*(1.-smoothstep(15.,34.,travel));
          float prop=smoothstep(79.,89.,travel)*(1.-smoothstep(104.,157.,travel));
          float edge=abs(uv.y-3.74-.051*(travel-82.)-.84*f.z);
          foam+=prop*exp(-edge*.49)*(.86+.41*sin(uv.x*2.3+time*4.1+b.x));
          foam+=.65*exp(-abs(uv.y-side-.7*f.z)*1.35)*smoothstep(18.,30.,travel)*(1.-smoothstep(64.,90.,travel));
          result+=prop*vec3(.043,.12,.143)*exp(-edge*.6);
        }else result*=1.-.49*(1.-smoothstep(side,side+1.24,uv.y))*(1.-smoothstep(hull.w,hull.w+2.,abs(uv.x)));
        result+=foam*(.85+.36*f.z)*(1.-smoothstep(18.,144.,travel))*mix(vec3(.48,.46,.43),vec3(.18,.24,.31),night);
      }
    }
    gl_FragColor=vec4(result,1.);
  }
`;

export function createRiver(scene, light, wakes) {
  const target = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  target.texture.name = 'River reflection';
  const mirror = new T.PerspectiveCamera(),
    vp = new T.Matrix4(),
    waves = waveSlopes();
  const uniforms = {
    ...light,
    planar: { value: target.texture },
    ships: { value: wakes },
    mirrorVP: { value: vp },
    ripples: { value: waves },
  };
  const material = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    toneMapped: false,
  });
  const geometry = new T.PlaneGeometry(10400, 10400);
  geometry.rotateX(-Math.PI / 2);
  const water = new T.Mesh(geometry, material);
  water.position.y = light.waterY.value;
  water.name = 'River';
  water.renderOrder = 3;
  scene.add(water);
  const hidden = [];
  function omit(o) {
    if (o.visible && (o === water || o.userData.skipReflection)) {
      hidden.push(o);
      o.visible = false;
    }
  }
  function reflect(renderer, camera, width, height) {
    const y = (water.position.y = light.waterY.value);
    camera.updateWorldMatrix(true, false);
    mirror.position.setFromMatrixPosition(camera.matrixWorld);
    mirror.position.y = 2 * y - mirror.position.y;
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
    mirror.projectionMatrixInverse.copy(proj).invert();
    mirror.updateMatrixWorld(true);
    vp.multiplyMatrices(proj, mirror.matrixWorldInverse);
    const ratio = Math.min(0.54, 1232 / Math.max(1, width));
    // Horizon drifts as the camera travels. Keep the allocation stable until the viewport resizes.
    const w = Math.max(2, Math.round(width * ratio)),
      h = Math.max(2, Math.round(height * ratio * 0.69));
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
    } finally {
      renderer.setRenderTarget(saved, face, mip);
      renderer.autoClear = auto;
      for (const obj of hidden) obj.visible = true;
      hidden.length = 0;
    }
  }
  return {
    reflect,
    dispose() {
      scene.remove(water);
      geometry.dispose();
      material.dispose();
      target.dispose();
      waves.dispose();
    },
  };
}
