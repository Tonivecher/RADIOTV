// Rest-space cuts, embroidery, ink and hosiery from the Night Session wardrobe.
export const nightVertex = `
  attribute vec4 weights, joints;
  attribute float panel;
  attribute vec3 armUV;
  uniform mat4 jointsWorld[20];
  uniform float unitSize, look;
  uniform bool onDeck;
  varying vec3 vNormal, world, sleeve, restPoint;
  varying vec2 tex;
  varying float part;
  void main() {
    mat4 skin = jointsWorld[int(joints.x)]*weights.x + jointsWorld[int(joints.y)]*weights.y
      + jointsWorld[int(joints.z)]*weights.z + jointsWorld[int(joints.w)]*weights.w;
    vec3 p = position / 16000.;
    restPoint = p / unitSize;
    sleeve = armUV / vec3(32760.,16000.,16000.);
    // Keep a little ease in the shirt when the upper arm lifts.
    if(look==3. || look==4.){
      if(panel>5.5 && panel<6.5)p+=normal*.006;
      if(panel<.5 && restPoint.y>.89 && restPoint.y<1.31 && abs(restPoint.x)<.26)p-=normal*.008;
      if(onDeck){
        float y=restPoint.y, x=abs(restPoint.x);
        // Take in the shirt at the waist, leaving room over the deltoids.
        float torso=1.-smoothstep(.161,.221,x);
        float waist=(1.-smoothstep(.94,1.237,y))*smoothstep(.72,.87,y)*torso;
        p.x*=1.-.142*waist;
        p.z-=(p.z-.022*unitSize)*.28*waist;
        if(panel>5.5)p.y+=.038*unitSize*(1.-smoothstep(.86,1.04,y));
        if(panel<.5 && y<.82){
          // Taper around the leg bones rather than pulling the feet inward.
          float axis=.101+.034*clamp((.85-y)/.38,0.,1.)+.046*clamp((.47-y)/.4,0.,1.);
          float taper=smoothstep(.087,.20,y)*(1.-smoothstep(.50,.82,y));
          p.x-=(p.x-sign(p.x)*axis*unitSize)*.24*taper;
          p.z-=(p.z-.023*unitSize)*.21*taper;
        }
      }
    }
    vec4 point = modelMatrix * skin * vec4(p,1.);
    world = point.xyz;
    vNormal = mat3(modelMatrix) * mat3(skin) * normal;
    part = panel;
    tex = uv / 16000.;
    gl_Position = projectionMatrix * viewMatrix * point;
  }`;

export const nightFragment = `
  uniform sampler2D atlas;
  uniform vec3 sun, warm, haze;
  uniform float night, energy, arrival, look, colourway;
  uniform vec4 guestEyes;
  uniform bool onDeck;
  varying vec3 vNormal, world, sleeve, restPoint;
  varying vec2 tex;
  varying float part;
  float stroke(float s,float w){
    float f=clamp(fwidth(s)*.54,.00025,.01);
    return 1.-smoothstep(w-f,w+f,abs(s));
  }
  float strip(float s,float a,float b){return smoothstep(a-.001,a+.001,s)*(1.-smoothstep(b-.001,b+.001,s));}
  float sheet(float v){return step(0.,v)*step(v,1.);}
  vec3 shirting(vec3 base){
    if(onDeck){
      if(colourway<.5)return look==3.?vec3(.014,.012,.02):vec3(.367,.237,.129);
      if(colourway<1.5)return look==3.?vec3(.025,.027,.059):vec3(.008,.066,.059);
      if(colourway<2.5)return look==3.?vec3(.146,.008,.031):vec3(.56,.48,.366);
      return look==3.?vec3(.063,.039,.045):vec3(.032,.026,.057);
    }
    if(colourway<.5)return base;
    if(colourway<1.5)return look==3.?vec3(.017,.051,.081):vec3(.03,.113,.108);
    if(colourway<2.5)return look==3.?vec3(.19,.035,.02):vec3(.55,.53,.44);
    return look==3.?vec3(.065,.074,.032):vec3(.041,.044,.068);
  }
  vec4 samplePanel(vec4 cell,vec2 coord){
    vec2 origin=vec2(mod(look,2.)*1536.,floor(look*.5)*1024.);
    vec2 pixel=origin+cell.xy+2.5+clamp(coord,0.,1.)*(cell.zw-5.);
    return texture2D(atlas,pixel/vec2(3072.,4096.));
  }
  vec4 inkMap(vec2 coord){return samplePanel(vec4(1280.,640.,256.,384.),coord);}
  // The left and right irises occupy separate islands in the eye panel.
  // Locate the lids in millimetres on the mesh so they do not follow the gaze.
  void guestEye(inout vec3 eye, vec2 uv, vec3 view){
    float right=step(0.,restPoint.x);
    vec2 center=mix(vec2(94.,89.),vec2(225.,39.),right);
    vec2 iris=(uv*vec2(315.,123.)+2.5-center)/vec2(35.,14.);
    iris-=guestEyes.yz;
    float ring=length(iris);
    float aa=clamp(.45*fwidth(ring),.035,.52);
    float pupil=1.-smoothstep(.31-aa,.31+aa,ring);
    float colour=1.-smoothstep(.85-aa,.85+aa,ring);
    float light=smoothstep(.35,.76,ring);
    vec3 brown=mix(vec3(.29,.156,.085),vec3(.11,.065,.044),light);
    vec3 white=mix(vec3(.75,.715,.67),eye,.26);
    vec3 surface=mix(white,mix(brown,vec3(.049,.031,.027),pupil),colour);
    float y=(restPoint.y-(look==3.?1.4865:1.4875))*1000.;
    float x=(abs(restPoint.x)-.028)*74.;
    float seam=-1.85+1.24*x*x;
    float lid=mix(4.5-2.7*x*x,seam,guestEyes.x);
    float lower=mix(-5.4+2.3*x*x,seam,guestEyes.x);
    float pixel=clamp(fwidth(y)*.55,.18,2.4);
    surface*=.72+.28*smoothstep(.1,3.8,lid-y);
    vec2 glint=iris-vec2(-.28+.12*view.x,-.27);
    surface+=vec3(.67,.7,.74)*exp(-dot(glint,glint)*16.)*(1.-guestEyes.x);
    vec3 skin=look==3.?vec3(.74,.535,.428):vec3(.36,.227,.157);
    float shut=smoothstep(.0,.21,guestEyes.x);
    float open=smoothstep(lower-pixel,lower+pixel,y)*(1.-smoothstep(lid-pixel,lid+pixel,y));
    open*=1.-smoothstep(.74,1.,guestEyes.x);
    surface=mix(surface,skin,shut*(1.-open));
    surface*=1.-.67*shut*(1.-smoothstep(.0,pixel+.82,abs(lid-y)));
    eye=mix(eye,surface,guestEyes.w);
  }
  void main(){
    vec3 vViewPosition=cameraPosition-world;
    vec3 v=normalize(vViewPosition);
    vec3 n=normalize(vNormal);
    if(!gl_FrontFacing)n=-n;
    vec4 diffuseColor=vec4(1.);
    float shine=.04;
    vec2 coord=vec2(tex.x,1.-tex.y);
    if(part<.5){
      diffuseColor=samplePanel(vec4(0.,0.,896.,896.),coord);
      // One portrait has a painted black eye. Reflect only the affected
      // patch across the nose in the rotated face island of the skin atlas.
      if(onDeck && look==3.){
        vec2 px=2.5+coord*891.;
        float radius=length((px-vec2(752.,428.))/vec2(30.,33.));
        vec2 sampleUV=(vec2(1536.,1024.)+vec2(px.x,925.-px.y))/vec2(3072.,4096.);
        vec2 dx=dFdx(sampleUV),dy=dFdy(sampleUV);
        if(radius<1.)diffuseColor.rgb=mix(diffuseColor.rgb,textureGrad(atlas,sampleUV,dx,dy).rgb,
          1.-smoothstep(.64,1.,radius));
      }
      diffuseColor.rgb=pow(diffuseColor.rgb,vec3(2.2));
      // Rest space makes the ink follow the shoulder as the forearm twists.
      vec3 P=restPoint;
      float x=abs(P.x), y=P.y, z=P.z;
      float arm=smoothstep(.15,.83,sleeve.x);
      float front=smoothstep(.035,.099,z);
      vec3 gold=look==1. || look==3. || look==7.?vec3(.55,.65,.71):vec3(.86,.43,.115);
      vec3 skin=diffuseColor.rgb;
      float tattoo=0.,metal=0.,garment=0.;
      float u=fract(.5+sleeve.y*.5);
      float v=(sleeve.z+.034)*3.47;
      float visible=(P.x>0.)==(look==1.||look==4.)?1.:0.;
      float detailed=inkMap(vec2(u,v)).r*sheet(v);
      float stripes=stroke(sleeve.z-.144,.003)+stroke(sleeve.z-.155,.0015);
      float twin=inkMap(vec2(fract(u+.32),v*1.12)).r*sheet(v*1.12);
      tattoo+=arm*mix(look==2.?twin:look==1.?0.:stripes,detailed,visible);
      if(look==3.||look==4.){
          vec2 uv=vec2(fract(sleeve.y*.5+.52), (sleeve.z-.129)*4.06);
          tattoo+=inkMap(uv).r*sheet(uv.y)*arm*(1.-visible);
      }
      vec2 back=vec2(P.x*4.8+.5,(y-1.024)*3.31);
      tattoo+=inkMap(back).r*sheet(back.x)*sheet(back.y)*(1.-front)*(1.-arm);
      if(look==0.){
          vec2 chest=vec2((P.x+.067)*9.4+.5,(y-1.266)*12.8);
          tattoo+=inkMap(chest).r*sheet(chest.x)*sheet(chest.y)*front;
      }
      if(look==2.){
          vec2 shin=vec2((P.x-.119)*9.6+.5,(y-.274)*5.);
          tattoo+=inkMap(shin).r*sheet(shin.x)*sheet(shin.y)*smoothstep(.0,.06,z);
      }
      if(look==5.){
          vec2 side=vec2((P.x+.112)*9.4+.5,(y-.453)*6.7);
          tattoo+=inkMap(side).r*sheet(side.x)*sheet(side.y)*front;
      }
      if(look==6.||look==7.){
          vec2 motif=vec2((P.x-(look==6.?.013:-.062))*7.7+.5,(y-1.201)*7.92);
          tattoo+=inkMap(motif).r*sheet(motif.x)*sheet(motif.y)*front*.81;
      }
      skin=mix(skin,skin*vec3(.065,.067,.088)+.002,clamp(tattoo*.94,0.,1.));
      metal=arm*(stroke(sleeve.z-.350,.004)+stroke(sleeve.z-.37,.0025));
      if(look==0.)metal+=stroke(y-1.368,.003)*step(x,.07);
      if(look==5.||look==6.||look==7.){
          float size=look==6.?1.217:1.291;
          metal+=stroke(y-size-.55*x,.00185)*smoothstep(.014,.084,z)*step(x,.11);
          metal+=stroke(length(vec2(x,y-size+.006))-.007,.0022)*front;
          if(look==6.)metal+=stroke(y-1.361,.0055)*step(x,.065)+stroke(y-1.349,.0018)*step(x,.065);
      }
      vec3 fabric=vec3(.012,.008,.01);
      if(look==3.||look==4.){
          // Matte woven twill with narrow side seams and a gathered cuff.
          garment=step(y,1.012)*(1.-arm);
          fabric=look==3.?vec3(.086,.068,.046):vec3(.013,.015,.022);
          if(onDeck)fabric=look==3.?vec3(.018,.014,.024):vec3(.009,.013,.022);
          fabric*=.96+.054*sin(108.*y+15.*x+sin(62.*z))+.027*sin(145.*y-28.*z);
          fabric*=1.-.4*stroke(y-.165,.023);
          if((x<.25 && y>(onDeck?.947:.904) && y<1.22) || (x>.135 && x<.251 && y>1.2 && y<1.296)){
              garment=1.;
              fabric=shirting(look==3.?vec3(.012,.017,.021):vec3(.45,.34,.236));
          }
          float beard=smoothstep(.028,.038,x)*(1.-smoothstep(1.42,1.47,y))+(1.-smoothstep(1.4,1.422,y));
          beard*=smoothstep(1.36,1.39,y)*smoothstep(.017,.095,z);
          if(look==3.)skin*=1.-clamp(beard,0.,1.)*.6;
      }else{
          // A fitted lining backs the outer fabric where folds stretch during a turn.
          skin*=1.-.18*front*exp(-pow(x*68.,2.)-pow(abs(y-1.158)*14.,2.));
          // Opaque lining under the draped outer meshes.
          garment=strip(y,.709,.912)*(1.-arm);
          fabric=look==0.?vec3(.019,.011,.014):look==2.?vec3(.006,.041,.046):vec3(.015,.014,.019);
          if(look==5. && y<.283){garment=1.;fabric=vec3(.012,.009,.012);}
          if(look==6. && y<.78){garment=1.;fabric=vec3(.009,.014,.026);}
          if(look==7.){garment+=step(y,.991)*(1.-arm);fabric=vec3(.68,.57,.45);}
          if(look==1.)garment+=step(y,1.005)*(1.-arm);
          if(look==0.&&y<.244){garment=1.;fabric=vec3(.018,.012,.014);}
          if(look==2.&&y<.228){garment=1.;fabric=vec3(.034,.012,.005);}
      }
      if(look!=3. && look!=4. && x>.060 && z>.085 && x<.162 && y>1.045 && y<1.184){
          garment=1.;
          if(look==0.)fabric=vec3(.243,.005,.021);
          if(look==1.||look==6.)fabric=vec3(.82,.66,.47);
          if(look==2.)fabric=vec3(.006,.085,.064);
          if(look==5.)fabric=vec3(.011,.009,.018);
          if(look==7.)fabric=vec3(.116,.011,.047);
      }
      // Waist-high dotted tights under the red dress. The shorter black dress
      // has sheer stockings with a scalloped top and the ink visible beneath.
      if((look==0. || look==5.) && y<.735){
          vec2 axis=mix(vec2(.157,.013),vec2(.11,.055),smoothstep(.275,.58,y));
          float az=atan(x-axis.x,z-axis.y);
          float rim=1.-clamp(abs(dot(normalize(vNormal),normalize(vViewPosition))),0.,1.);
          vec3 silk=vec3(.008,.004,.011);
          vec3 nylon=mix(silk,skin,(look==5.?.275:.34)*(1.-.78*rim));
          float seam=stroke(abs(az)-3.123,.022);
          nylon=mix(nylon,silk,seam*.9);
          if(look==5.){
              float h=.567-y;
              float scallop=.0031*cos(12.*az)+.0016*cos(24.*az);
              float lace=strip(h+scallop,-.001,.043);
              float mesh=.5+.5*cos(24.*az+1.47*sin(h*401.));
              vec3 braid=mix(silk,nylon,.36*mesh);
              braid+=vec3(.094,.049,.021)*stroke(h-.009,.0016);
              braid*=1.-.72*stroke(h+scallop-.038,.0022);
              skin=mix(skin,mix(nylon,braid,lace),smoothstep(-.001,.001,h+scallop));
          }else{
              vec2 tile=vec2(az*1.909859,y*33.);
              tile.x+=.5*mod(floor(tile.y),2.);
              float dots=1.-smoothstep(.044,.109,length(fract(tile)-.5));
              skin=mix(nylon,silk,dots*(1.-smoothstep(.18,.67,fwidth(tile.y))));
          }
      }
      diffuseColor.rgb=mix(mix(skin,fabric,clamp(garment,0.,1.)),gold,clamp(metal,0.,1.));
      diffuseColor.a=1.;
      shine=.07+.21*metal;
    }else if(part>5.5){
      float pants=step(6.5,part);
      vec3 p=restPoint;
      float x=abs(p.x),y=p.y,z=p.z;
      float a=atan(p.x,z-.035);
      float b=0.;
      vec3 gold=vec3(.78,.393,.117);
      vec3 c=vec3(.05);
      float weave=.965+.035*sin(y*1040.)*sin(x*847.+z*358.);
      float fold=sin(a*25.+sin(24.*x)+.98*sin(11.*y));
      float line=.5+.5*cos(a*32.);
      if(look==0.){
          // Matte bordeaux with a narrow sash and a draped metal chain.
          c=mix(vec3(.052,.002,.013),vec3(.306,.006,.026),smoothstep(.59,1.19,y));
          c*=1.+.105*fold*smoothstep(.90,.59,y);
          float belt=stroke(y-.994,.023);
          c=mix(c,vec3(.018,.007,.011),belt);
          b+=stroke(abs(y-.994)-.022,.0012);
          b+=stroke(length(vec2(x,y-.994))-.018,.0037)*step(.11,z);
          float chain=.914+.071*pow(abs(sin(a+.47)),2.);
          b+=stroke(y-chain,.0024)+stroke(y-chain+.011,.0012)*step(0.,cos(a*106.));
          b+=stroke(y-chain+.028,.0032)*step(.84,sin(a*32.));
          b+=stroke(y-1.026,.002)*step(.75,cos(a*36.));
      }
      if(look==1.){
          c=vec3(.83,.712,.532)*(.96+.04*cos(a*146.));
          if(pants>.5){
              c=vec3(.020,.022,.031);
              c*=.93+.055*fold;
              float belt=stroke(y-.996,.026);
              c=mix(c,vec3(.055,.029,.021),belt);
              b+=stroke(y-.996,.0024)+stroke(length(vec2(x,y-.996))-.021,.003)*step(.098,z);
              b+=stroke(y-.99,.004)*stroke(line-.78,.13);
          }else{
              c*=.94+.06*sin(618.*p.x+z*28.);
              c=mix(c,vec3(.18,.068,.018),stroke(y-1.375,.005));
          }
      }
      if(look==2.){
          // A block-printed pattern, offset around the circumference.
          float stripe=sin(a*8.+y*18.+.8*sin(y*23.));
          float stamp=cos(y*53.+1.8*stripe)+sin(a*12.+.8*cos(28.*y));
          c=mix(vec3(.004,.054,.062),vec3(.008,.113,.091),smoothstep(-.5,-.4,stamp));
          c=mix(c,vec3(.021,.235,.176),smoothstep(1.38,1.48,stamp));
          c=mix(c,vec3(.651,.388,.096),stroke(stamp-.12,.042));
          float band=stroke(y-.996,.046);
          c=mix(c,vec3(.005,.046,.039),band);
          b+=stroke(abs(y-.996)-.036,.0025)+stroke(y-.996-.008*sin(a*5.),.0024)*step(.10,z);
          b+=stroke(length(vec2(x,y-1.))-.018,.004)*step(.11,z);
      }
      if(look==3.){
          c=vec3(.012,.017,.021)*(.95+.05*sin(590.*y));
          vec2 loc=vec2(p.x-.082,y-1.175);
          if(z>.073&&length(loc)<.033){
              float mark=step(0.,cos(loc.y*580.)+.15);
              c=mix(c,vec3(.74,.221,.067),mark);
          }
          c=mix(c,vec3(.017,.019,.016),stroke(y-.875,.007));
      }
      if(look==4.){
          c=vec3(.45,.34,.236)*(.89+.11*cos(a*89.));
          c*=1.-.38*stroke(y-1.341,.008);
          c=mix(c,vec3(.086,.048,.025),stroke(x,.012)*strip(y,1.175,1.30)*step(.09,z));
          b+=stroke(x,.004)*stroke(fract(y*25.)-.5,.11)*strip(y,1.175,1.30)*step(.1,z);
      }
      if(look==5.){
          // Matte black cocktail dress with a narrow, asymmetric bronze sash.
          c=vec3(.011,.009,.018)*(.92+.08*cos(53.*y+fold*.61));
          float torso=1.-smoothstep(.163,.19,x);
          float belt=.981+.119*p.x;
          c=mix(c,vec3(.042,.019,.016),stroke(y-belt,.014)*torso);
          b+=stroke(abs(y-belt)-.012,.0017)*torso;
          b+=stroke(length(vec2(p.x-.053,y-belt))-.016,.003)*step(.071,z);
          b+=stroke(y-belt+.046+.022*cos(2.94*a-.5),.002)*torso*step(.01,z);
          b+=stroke(y-.654-.059*p.x,.0018)*step(.3,cos(62.*a));
          float cuff=(stroke(x-.413,.0024)+stroke(x-.406,.0016))*step(.91,y);
          b+=cuff;
      }
      if(look==6.){
          // Warm ivory corsage and a pleated floor-length skirt with a gold waist chain.
          if(pants>.5){
              float pleat=sin(33.*a+sin(7.*a+y*4.)+.96*sin(5.*y));
              c=mix(vec3(.006,.026,.057),vec3(.009,.119,.161),smoothstep(.12,1.,y));
              c*=.93+.092*pleat+.051*cos(65.*a);
              float belt=stroke(y-.973,.034);
              c=mix(c,vec3(.023,.016,.009),belt);
              b+=stroke(abs(y-.97)-.026,.0026)+stroke(y-.975,.0024);
              b+=stroke(length(vec2(x,y-.977))-.021,.003)*step(.08,z);
              float loop=.93-.071*abs(cos(2.6*a));
              b+=stroke(y-loop,.0024)+stroke(y-loop+.009,.0015);
              b+=stroke(y-loop+.025,.0033)*step(.68,cos(54.*a));
              b+=stroke(y-.202,.004)+stroke(y-.226,.0024);
          }else{
              c=vec3(.83,.651,.414)*(.97+.046*sin(91.*a));
              float boning=stroke(abs(a)-.54-.25*sin(y*13.),.018);
              b+=boning*.7+stroke(x,.0018)*step(.06,z);
              c*=1.-.094*stroke(fract(y*96.+x*43.)-.5,.11);
          }
      }
      if(look==7.){
          // Deep plum camisole and draped wide-leg trousers in stone linen.
          gold=vec3(.65,.69,.76);
          if(pants>.5){
              c=vec3(.65,.562,.436)*(.955+.033*cos(764.*p.x+z*131.));
              float belt=stroke(y-.992,.024);
              c=mix(c,vec3(.023,.011,.017),belt);
              b+=stroke(abs(y-.992)-.021,.0015);
              b+=stroke(max(abs(y-.992)*1.3,x)-.023,.003)*step(.08,z);
          }else{
              c=vec3(.116,.011,.047)*(.93+.12*cos(15.*a+.5*sin(p.z*14.)));
              c*=.96+.04*cos(y*281.+x*119.);
              b+=stroke(y-1.035,.0016)*step(.62,cos(a*22.));
          }
      }
      // Work on the front panel before skinning. Tailor the binding to each cut.
      if(pants<.5 && look!=3. && look!=4.){
          float arc=sqrt(x*x+.000009);
          float edge=y-1.052-2.37*arc;
          if(look==1.)edge=min(y-1.062-2.35*arc,1.326-y-1.94*arc);
          if(look==2.)edge=y-1.058-2.53*arc;
          if(look==5.)edge=y-1.073-2.19*arc;
          if(look==6.)edge=y-1.079-3.19*arc;
          if(look==7.)edge=y-1.098-1.94*arc;
          float cut=min(edge,min(1.364-y,(z-.027)*4.));
          float binding=stroke(cut+.006,.0055);
          float fillet=stroke(cut+.017,.0018);
          if(cut>0.)discard;
          c*=1.-.37*binding;
          b+=binding*.78+fillet*.49;
      }
      diffuseColor.rgb=mix(c*weave,gold,clamp(b,0.,1.));
      shine=.036+.28*b;
      if(look==3. || look==4.){
        if(onDeck){
          float chain=y-1.159-.88*sqrt(x*x+.00006);
          float front=smoothstep(.05,.103,z)*(1.-smoothstep(.105,.142,x));
          float pendant=stroke(length(vec2(x,y-1.145))-.011,.002);
          float clasp=stroke(x,.0016)*strip(y,1.155,1.167);
          b+=front*(stroke(chain,.0019)+pendant+clasp);
          // Fade the knit and the finer cross threads independently as
          // they approach the pixel footprint. Keep the broad folds.
          float footprint=max(fwidth(y),fwidth(.814*p.x+.344*z));
          weave=mix(weave,.965,smoothstep(.0012,.003,footprint));
          float knit=.041*cos(517.*y)*(1.-smoothstep(.0024,.006,fwidth(y)));
          vec3 dye=shirting(c)*(.92+.079*fold+knit);
          dye*=1.-.4*stroke(y-.886,.007);
          if(guestEyes.w>0.){
            float collar=1.263+4.4*x*x+.014*smoothstep(.078,.105,x)-y;
            float edge=look==3.?collar:1.239+1.24*x-y;
            float neck=(1.-smoothstep(.071,.109,x))*smoothstep(.035,.087,z);
            float binding=stroke(edge-.007,.006);
            float hem=stroke(edge-.013,.0017);
            float gathers=sin(97.*y+15.*a+sin(183.*z))*(1.-smoothstep(.87,1.075,y));
            float relief=.13*gathers+neck*(.28*binding-.4*hem-.32*exp(-abs(edge)*26.));
            dye*=1.+guestEyes.w*relief;
          }
          diffuseColor.rgb=mix(dye*weave,gold,clamp(b,0.,1.));
        }else if(colourway>.5)diffuseColor.rgb=mix(shirting(c)*weave,gold,clamp(b,0.,1.));
      }else{
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.gbr,.27*colourway);
      }
    }else{
      vec4 cell=vec4(896.,0.,640.,640.);
      if(part>1.5)cell=vec4(0.,896.,320.,128.);
      if(part>2.5)cell=vec4(320.,896.,256.,128.);
      if(part>3.5)cell=vec4(576.,896.,320.,128.);
      if(part>4.5)cell=vec4(896.,640.,384.,384.);
      diffuseColor=samplePanel(cell,coord);
      if(part<3.5 && diffuseColor.a<.32)discard;
      if(guestEyes.w>0. && part>1.5 && part<4.5){
        if(part>3.5)guestEye(diffuseColor.rgb,coord,v);
        else{
          if(part>2.5 && diffuseColor.a<.32+guestEyes.w*.29+guestEyes.x*.4)discard;
          vec3 root=look==3.?vec3(.152,.091,.058):vec3(.08,.051,.035);
          diffuseColor.rgb+=guestEyes.w*root*(1.9+2.1*(1.-diffuseColor.a));
        }
      }
      if(part<1.5){
        if(look==2. || look==4. || look==6.)diffuseColor.rgb*=vec3(.49,.31,.29);
        if(look==7.)diffuseColor.rgb*=vec3(.63,.39,.33);
        shine=.084;
      }else if(part<3.5)diffuseColor.rgb*=vec3(.48,.33,.31);
      else if(part<4.5)shine=.27;
      else diffuseColor.rgb*=look==3.?.36:.81;
      diffuseColor.rgb=pow(diffuseColor.rgb,vec3(2.2));
    }
    vec3 key=normalize(vec3(-.51,.79,.53*sign(v.z)));
    vec3 rim=normalize(vec3(.8,.6,-.64*sign(v.z)));
    float bounce=.5+.5*n.y;
    float facing=abs(dot(n,v));
    vec3 light=vec3(.47,.46,.54)+bounce*vec3(.25,.25,.26)
      +vec3(.87,.64,.49)*(.42+.09*energy)*max(0.,dot(n,key))
      +warm*max(0.,dot(n,sun))*(.60-.44*night)
      +vec3(.28,.38,.72)*max(0.,dot(n,rim))*.4;
    vec3 col=pow(max(vec3(0.),diffuseColor.rgb*light),vec3(.455));
    col+=pow(1.-clamp(facing,0.,1.),3.)*vec3(.13,.15,.21)*(.5+.5*night);
    col+=vec3(1.,.87,.71)*pow(max(0.,dot(n,normalize(key+v))),29.)*shine;
    col=mix(col,haze,1.-exp(-.0038*max(0.,length(vViewPosition)-29.)));
    gl_FragColor=vec4(col,arrival);
  }`;
