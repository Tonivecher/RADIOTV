import * as T from 'three';
const vertex = `varying vec2 coord;
 void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const prefilter = `
 uniform sampler2D plate;
 uniform vec2 pitch;
 varying vec2 coord;
 vec3 hot(vec2 uv){
   vec3 c=texture2D(plate,uv).rgb;
   float m=max(c.r,max(c.g,c.b));
   return c*smoothstep(.625,1.,m)*(.5+.5*dot(c,vec3(.33333)));
 }
 void main(){
   vec2 r=pitch*1.25;
   vec3 a=hot(coord+r)+hot(coord-r)+hot(coord+vec2(-r.x,r.y))+hot(coord+vec2(r.x,-r.y));
   gl_FragColor=vec4(a*.25,1.);
 }`;
const final = `
 uniform sampler2D plate,glow,depthMap;
 uniform float portrait;
 uniform float cutPulse;
 uniform float tunePulse;
 uniform vec2 pitch;
 uniform float night;
 uniform vec4 rail;
 varying vec2 coord;
 float random(vec2 p){return fract(52.982*.999*fract(dot(p,vec2(.06711056,.00583715))));}
 void main(){
   // Only the train and viaduct write projected speed into opaque alpha.
   // Integrate a short shutter along the rail, from the vanishing point.
   vec4 center=texture2D(plate,coord);
   vec3 rgb=center.rgb;
   float contrast=dot(fwidth(rgb),vec3(.23,.66,.11));
   float speed=2.*(1.-center.a);
   if(speed>.055){
     vec2 ray=rail.xy+rail.z*(coord-vec2(.5,rail.w))/pitch;
     vec2 span=ray*speed*.004;
     span*=min(1.,6.4/max(.001,length(span)));
     vec2 dv=span*pitch;
     rgb=rgb*.26+.23*(textureLod(plate,coord+.205*dv,0.).rgb+textureLod(plate,coord-.205*dv,0.).rgb)
               +.14*(textureLod(plate,coord+.41*dv,0.).rgb+textureLod(plate,coord-.41*dv,0.).rgb);
   }
   // Use actual perspective depth to keep the performer, hands and booth in
   // focus. Only gather distant samples, never bleed the silhouette onto glass.
   if(portrait>.01){
     float bg=smoothstep(.935,.982,texture2D(depthMap,coord).x);
     // Resolve subpixel highlights on hair and jewellery after MSAA. Only
     // sample sharp foreground edges, leaving face and fabric texture intact.
     float sharp=(1.-smoothstep(.0,.08,bg))*smoothstep(.09,.34,contrast);
     if(sharp>.0){
       vec2 tap=pitch*.52;
       vec3 corners=textureLod(plate,coord+tap,0.).rgb+textureLod(plate,coord-tap,0.).rgb
                   +textureLod(plate,coord+vec2(tap.x,-tap.y),0.).rgb
                   +textureLod(plate,coord+vec2(-tap.x,tap.y),0.).rgb;
       rgb=mix(rgb,corners*.25,portrait*.22*sharp);
     }
     if(bg>.01){
       vec2 ray=vec2(1.,0.);
       float radius=portrait*min(5.3,.0055/pitch.y);
       vec3 acc=rgb;
       float total=1.;
       for(int i=0;i<12;i++){
         ray=mat2(-.73737,.67549,-.67549,-.73737)*ray;
         vec2 tap=coord+ray*pitch*radius*sqrt((float(i)+.5)/12.);
         float w=smoothstep(.925,.983,textureLod(depthMap,tap,0.).x);
         vec3 sampleColor=textureLod(plate,tap,0.).rgb;
         w*=1.+dot(sampleColor,sampleColor)*.57;
         acc+=sampleColor*w;total+=w;
       }
       rgb=mix(rgb,acc/total,bg*portrait);
     }
   }
   if(cutPulse>.005){
     vec2 cr=pitch*(cutPulse*1.35);
     vec3 cutBlur=(textureLod(plate,coord+vec2(cr.x,0.),0.).rgb
                  +textureLod(plate,coord-vec2(cr.x,0.),0.).rgb
                  +textureLod(plate,coord+vec2(0.,cr.y),0.).rgb
                  +textureLod(plate,coord-vec2(0.,cr.y),0.).rgb)*.25;
     rgb=mix(rgb,cutBlur,cutPulse*.45);
   }
   vec2 p=coord-.5;
   vec2 dx=vec2(1.,0.)*pitch,dy=vec2(0.,1.)*pitch;
   vec3 small=textureLod(glow,coord,.4).rgb;
   vec3 medium=textureLod(glow,coord,1.67).rgb;
   vec3 wide=textureLod(glow,coord,3.8).rgb;
   vec3 halo=.26*small+.43*medium+.31*wide;
   vec3 anamorph=textureLod(glow,coord+dx*18.,1.2).rgb+textureLod(glow,coord-dx*18.,1.2).rgb;
   rgb+=vec3(1.,.844,.761)*halo*(.21+.047*night)*(1.-rgb*.8)+anamorph*(.013+.055*tunePulse);
   vec3 cutTint=mix(vec3(1.),vec3(1.03,1.01,.985),cutPulse);
   rgb=rgb*(1.025+.021*night)*(1.+.035*cutPulse)*cutTint+vec3(.003,.007,.015);
   rgb=mix(rgb,rgb*rgb*(3.-2.*rgb),.145);
   float vig=.33-.06*tunePulse*exp(-p.y*p.y*12.);
   rgb*=1.-vig*dot(p,p);
   rgb+=(random(gl_FragCoord.xy)-.5)*mix(.012,.008,portrait);
   gl_FragColor=vec4(rgb,1.);
 }`;
export function lens(renderer, light) {
  const camera = new T.Camera(),
    geometry = new T.PlaneGeometry(2, 2);
  function imageTarget(w, h, samples) {
    return new T.WebGLRenderTarget(w, h, {
      depthTexture: new T.DepthTexture(w, h, T.UnsignedIntType),
      samples,
    });
  }
  let image = imageTarget(1, 1, 4);
  const glow = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipMapLinearFilter,
  });
  const pitch = { value: new T.Vector2() };
  const u = {
    plate: { value: image.texture },
    depthMap: { value: image.depthTexture },
    portrait: { value: 0 },
    cutPulse: { value: 0 },
    tunePulse: { value: 0 },
    glow: { value: glow.texture },
    pitch,
    rail: { value: new T.Vector4() },
    night: light.night,
  };
  function pass(f) {
    const shader = new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: f,
      uniforms: u,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new T.Mesh(geometry, shader);
    mesh.frustumCulled = false;
    return mesh;
  }
  const bright = pass(prefilter),
    grade = pass(final);
  return {
    resize(w, h, samples = 4) {
      if (samples !== image.samples) {
        image.dispose();
        image = imageTarget(w, h, samples);
        u.plate.value = image.texture;
        u.depthMap.value = image.depthTexture;
      } else {
        image.setSize(w, h);
      }
      glow.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
      pitch.value.set(1 / w, 1 / h);
    },
    render(scene, cam, focus, cutPulse = 0, tunePulse = 0) {
      u.portrait.value = focus;
      u.cutPulse.value = cutPulse;
      u.tunePulse.value = tunePulse;
      const m = cam.matrixWorldInverse.elements,
        p = cam.projectionMatrix.elements;
      const focal = p[5] * image.height * 0.5;
      u.rail.value.set(m[0] * focal, m[1] * focal, m[2], 0.5 - 0.5 * p[9]);
      renderer.setRenderTarget(image);
      renderer.render(scene, cam);
      renderer.setRenderTarget(glow);
      renderer.render(bright, camera);
      renderer.setRenderTarget(null);
      renderer.render(grade, camera);
    },
    dispose() {
      image.dispose();
      glow.dispose();
      geometry.dispose();
      bright.material.dispose();
      grade.material.dispose();
    },
  };
}
