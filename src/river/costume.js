// Linear blend skinning shortens the cross section when an elbow or wrist
// bends. Recover part of the radial volume around the bind joint.
export const armVolume = `
  vec3 roundJoint(mat3 skin, vec3 point, vec3 pivot, vec3 axis, float radius){
    vec3 d=point-pivot;
    float along=dot(d,axis);
    vec3 radial=d-axis*along;
    vec3 bent=skin*radial;
    float restore=clamp(length(radial)/max(.0001,length(bent))-1.,0.,.66);
    return bent*restore*(1.-smoothstep(.01,radius,abs(along)));
  }
  vec3 roundArm(mat3 skin, vec3 point){
    if(abs(point.x)<.263) return vec3(0.);
    float side=sign(point.x);
    return roundJoint(skin,point,vec3(side*.3589,1.2098,-.0628),
                      vec3(side*.754,-.651,.091),.116)
          +roundJoint(skin,point,vec3(side*.5244,1.063,.0306),
                      vec3(side*.556,-.762,.332),.067);
  }
`;

export const costumeVertex = `
  attribute vec4 weights,joints;
  attribute float surface;
  uniform mat4 rig[42];
  uniform vec4 motion;
  uniform float portrait;
  uniform vec4 profile;
  uniform vec3 hairMid[4],hairEnd[4];
  uniform vec2 breath;
  uniform vec4 eyes,mouth;
  varying vec3 vN,vP,local,rest;
  varying float type,occlusion;
  varying vec2 coord;
  float bell(float v){return exp(-v*v);}
  ${armVolume}
  // Approximate the collar and ribcage in the animated chest frame. Push
  // along the authored drape so a front lock cannot flip behind a shoulder.
  vec3 drapeHair(vec3 p, vec3 cut, float reach, float back){
    mat3 chest=mat3(rig[3]);
    // The promenade fit scales and shears the chest. A transpose would
    // put the back of the head inside the ribcage and lift the hair.
    vec3 q=inverse(chest)*(p-rig[3][3].xyz);
    float shoulder=1.-smoothstep(1.37,1.51,q.y);
    float width=mix(.077,.199,shoulder);
    float depth=mix(.069,.129,shoulder);
    vec2 radial=vec2(width,depth);
    vec2 centre=vec2(0.,-.045);
    vec2 outwards=normalize((cut.xz-centre)/radial+vec2(.0001,0.));
    vec2 scaled=(q.xz-centre)/radial;
    float along=dot(scaled,outwards);
    vec2 aside=scaled-outwards*along;
    float hull=sqrt(max(.0,1.04-dot(aside,aside)));
    float gap=hull-along;
    float contact=smoothstep(-.01,.35,gap)*gap;
    vec3 radialPush=vec3(outwards.x*width,0.,outwards.y*depth)*contact;
    // The back is broad and flatter than the neck's radial cross section.
    // Clear the nape first, so the curtain cannot disappear above its ends.
    float backDepth=mix(.108,.158,1.-smoothstep(1.385,1.52,q.y))
                    -.021*smoothstep(.083,.184,abs(q.x));
    float intoBack=q.z+backDepth;
    float backPush=.5*(intoBack+sqrt(intoBack*intoBack+.00011));
    return p+chest*mix(radialPush,vec3(0.,0.,-backPush),back)*reach;
  }
  // Move the entire lower sweep around the shoulder from a shared guide.
  // A contact computed separately at each vertex can fold the tip back.
  vec3 shoulderDrape(float side, float lengthBias, vec3 lag){
    mat3 chest=mat3(rig[3]);
    vec3 shoulder=(rig[side>0.?11:24]*vec4(side*.1721,1.38,-.0605,1.)).xyz;
    vec4 guide=vec4(side*.132,1.391+lengthBias*.73,-.125,1.);
    vec3 posed=mix((rig[5]*guide).xyz,(rig[3]*guide).xyz,.245)+lag*.54;
    vec3 radii=vec3(.118,.087,.120);
    vec3 q=(inverse(chest)*(posed-shoulder))/radii;
    vec3 route=vec3(0.,.37,-.929);
    float along=dot(q,route);
    vec3 across=q-route*along;
    float span=dot(across,across);
    float edge=sqrt(max(.07,1.18-span));
    float gap=edge-along;
    float contact=.5*(gap+sqrt(gap*gap+.018));
    float weight=1.-smoothstep(.46,1.27,span);
    float reach=contact*inversesqrt(1.+contact*contact*.36);
    return chest*(route*radii)*(reach*weight);
  }
  void main(){
    mat4 skin=rig[int(joints.x)]*weights.x+rig[int(joints.y)]*weights.y+
              rig[int(joints.z)]*weights.z+rig[int(joints.w)]*weights.w;
    vec3 n=normal-256.*step(vec3(127.5),normal);
    rest=position*.0001;
    coord=(uv+65536.*(1.-step(vec2(0.),uv)))/65535.;
    type=surface;
    vec3 cut=rest;
    float phase=motion.x;
    float strength=.45+.55*motion.y;
    bool locks=surface==5.||surface==7.;
    float along=coord.y;
    float lockId=floor(coord.x*256.);
    // Packed lock ranges include matching coarse locks and their flyaways.
    // The asymmetric cut has a side curtain swept behind the neck.
    bool swept=(lockId>=11.&&lockId<=21.)||(lockId>=76.&&lockId<=99.)||
               (lockId>=171.&&lockId<=181.);
    bool backCurtain=(lockId>=35.&&lockId<=51.)||lockId>=196.;
    bool shortFlyaways=lockId>=100.&&lockId<=158.;
    float lengthBias=0.;
    if(surface==1.){
      // Work in the neutral head's centimetre coordinates. The albedo
      // follows the same vertices as the cheeks, eyelids and jaw.
      vec3 q=rest*100.;
      float x=abs(q.x),side=sign(q.x),y=q.y;
      float face=smoothstep(-1.,3.2,q.z);
      float jaw=smoothstep(148.,151.,y)*(1.-smoothstep(153.,157.5,y));
      float malar=bell((y-158.)*.32);
      float socket=bell((x-3.07)*.65)*face;
      float eye=bell((y-161.1)*.84)*socket;
      float bridge=bell(x*.79)*bell((y-158.75)*.38)*face;
      float lower=smoothstep(148.8,151.,y)*(1.-smoothstep(151.2,154.4,y));
      float outer=smoothstep(1.7,5.1,x)*smoothstep(-2.7,.7,q.z);
      cut.x+=.01*side*(outer*(profile.x*malar+profile.y*jaw)+profile.w*eye);
      cut.z+=.01*(bridge*profile.z+.18*eye-.15*lower*face);
      cut.y-=.0023*lower*face;
      // Suppress the deep orbital ridge of the generic head. Give each
      // upper lid a little volume as it rolls down across the cornea.
      float brow=bell((y-162.89)*1.12)*socket;
      float lid=bell((y-161.24)*1.56)*socket;
      float squint=.095*mouth.w+.076*breath.x;
      cut.z+=.0014*lid*eyes.x-.0015*brow;
      cut.y+=.0026*brow*(eyes.w+side*mouth.y*.36)-lid*(.0011*eyes.x+squint*.003);

      float pursed=max(.71*breath.x,breath.y);
      float smile=(mouth.x-.36+.23*side*mouth.y)*(1.-pursed);
      float corner=bell((x-2.57)*.74)*bell((y-154.65)*.75)*face;
      float cheek=bell((x-3.87)*.46)*bell((y-157.46)*.4)*face;
      float lips=bell((y-154.4)*.69)*bell(x*.36)*face;
      float release=(.0019*mouth.z+.0031*breath.y)*(1.-breath.x);
      float drop=release*smoothstep(-2.,3.,q.z)*(1.-smoothstep(153.7,154.62,y));
      cut.y+=smile*(.0031*corner+.0027*cheek)+.0017*mouth.w*cheek-drop;
      cut.x+=side*(.0032*corner*smile+.0013*cheek*mouth.w);
      cut.z+=cheek*(.0011+.0016*mouth.w)+.0027*pursed*lips-.28*drop;
      cut.x*=1.-.137*pursed*lips;
    }else if(locks||surface==8.){
      // The waves, fine strands and scalp share the same parting and roots.
      float side=sign(rest.x);
      float part=smoothstep(1.59,1.75,rest.y);
      lengthBias=.024+.036*sin(portrait*1.41);
      float curl=.005;
      if(portrait==1.){lengthBias=-.039;curl=.012;}
      if(portrait==2.){lengthBias=.116;curl=.004;}
      if(portrait==3.){lengthBias=.038;curl=.017;}
      if(portrait==4.){lengthBias=.17;curl=.008;}
      if(portrait==5.){lengthBias=-.026;curl=.015;}
      if(portrait==6.){lengthBias=.086;curl=.013;}
      cut.x+=.018*part*part*sin(1.42*portrait-.42);
      if(surface==8.){
        // Sink the cap's first row into the scalp below the front locks.
        float roots=smoothstep(-.012,.03,rest.z)*(1.-smoothstep(0.,.21,coord.y));
        cut.z-=.0061*roots;
        cut.y+=.0013*sin(coord.x*101.)*roots;
      }else{
        float loose=1.-smoothstep(1.245,1.674,rest.y);
        float wave=(1.74-rest.y)*(28.+portrait*2.)+.5*side+portrait;
        cut.x+=loose*curl*sin(wave);
        cut.z+=loose*curl*cos(wave);
        cut.y+=loose*lengthBias;
        if(portrait==2.||portrait==4.)cut.z-=loose*smoothstep(.028,.12,rest.z)*.021;
        cut.z+=smoothstep(.03,.07,rest.z)*.035*loose;
        if(swept){
          // Relax the baked upturn between the nape and the ends.
          float drape=smoothstep(.58,.78,along);
          cut.y=mix(cut.y,1.441-.38*(along-.62)+loose*lengthBias,
                    .72*drape*(1.-.62*smoothstep(.88,1.,along)));
          cut.y-=.017*smoothstep(.82,1.,along)*(.45+.55*sin(lockId*3.71));
          cut.z=mix(cut.z,-.043-.125*smoothstep(.55,.93,along),.55*drape);
        }
        cut.x+=side*.009*smoothstep(1.52,1.59,rest.y)*(1.-smoothstep(1.615,1.68,rest.y));
        if(portrait==1.||portrait==4.||portrait==6.){cut.x=-cut.x;n.x=-n.x;}
      }
    }else if(surface==0.){
      // Shape the fitted panels in bind space. The hem still meets the waist.
      float inset=bell((rest.y-1.11)*14.)*(1.-smoothstep(.15,.20,abs(rest.x)));
      cut.x*=1.-inset*(.042+.021*sin(1.7*portrait));
      float cup=bell((abs(rest.x)-.071)*15.)*bell((rest.y-1.274)*15.)*smoothstep(.03,.113,rest.z);
      cut.z+=cup*(.009+.006*cos(2.4*portrait));
      cut.y+=.004*cup;
    }else if(surface==3.){
      // Continue the tapered thigh under the moving skirt on a deep bend.
      float rise=smoothstep(.673,.72,rest.y);
      vec2 axis=vec2(sign(rest.x)*.096,-.016);
      cut.xz-=(cut.xz-axis)*vec2(.13,.25)*rise;
      cut.y+=rise*.053;
      n.y*=1.-.94*rise;
    }else if(surface==2.){
      // A gathered hem, a bias-cut skirt and a flared skirt move differently.
      float hem=pow(1.-coord.y,3.);
      float flare=portrait==1.||portrait==5.?.16:portrait==4.?.095:.012;
      float pleat=cos(100.53*coord.x+motion.w*.56);
      cut.xz*=1.+hem*flare*(1.+.25*pleat);
      cut.x+=hem*(.004+.052*flare)*sin(phase*.5-.92);
      cut.y+=hem*((portrait==3.||portrait==6.)?.144*cut.x:-.008+.01*cos(portrait));
    }
    if(locks){
      // Follow the head down past the ears. Spread the transfer into the
      // chest over the length of the lock, across each whole cross section.
      float front=smoothstep(-.045,.085,rest.z);
      float chestFollow=mix(.36,portrait==2.?.25:.43,front);
      float drape=(1.-smoothstep(1.26,1.57,rest.y))*smoothstep(.32,.68,along)*chestFollow;
      skin=rig[5]*(1.-drape)+rig[3]*drape;
    }
    vec3 p=(skin*vec4(cut,1.)).xyz;
    float bend=motion.z*.013+strength*.008*cos(phase-.33);
    if(locks){
      float right=smoothstep(-.105,.105,cut.x);
      float front=smoothstep(-.144,.097,rest.z);
      vec3 mid=mix(mix(hairMid[0],hairMid[1],right),mix(hairMid[2],hairMid[3],right),front);
      vec3 tip=mix(mix(hairEnd[0],hairEnd[1],right),mix(hairEnd[2],hairEnd[3],right),front);
      float reach=smoothstep(.3,.56,along)*(1.-smoothstep(1.27,1.582,cut.y));
      float tail=1.-smoothstep(1.24,1.56,rest.y);
      vec3 sway=mix(mid,tip,tail)*reach*(portrait==4.?.8:1.);
      sway.y=sway.y*.46+dot(sway.xz,sway.xz)*1.4;
      float contact=smoothstep(.33,.64,along)*(1.-smoothstep(1.46,1.565,cut.y));
      p+=sway;
      if(backCurtain){
        // Below the nape, the drape hangs down even when the head pitches
        // far forward. Keep transverse movement from the guides.
        float nape=(rig[5]*vec4(cut.x,1.55,-.155,1.)).y;
        float fall=nape-.96*max(0.,1.55-cut.y);
        float lift=p.y-fall;
        p.y-=.40*(lift+sqrt(lift*lift+.00009))*smoothstep(.39,.8,along);
        contact=smoothstep(.22,.54,along);
      }
      if(swept){
        float side=sign(cut.x);
        vec3 lag=mix(hairMid[0],hairMid[1],step(0.,side));
        p+=shoulderDrape(side,lengthBias,lag)*smoothstep(.34,.81,along);
      }else if(!shortFlyaways){
        p=drapeHair(p,cut,contact,backCurtain?1.:0.);
      }
    }
    p.y-=bend*smoothstep(.19,.89,rest.y);
    p.z+=bend*1.1*exp(-pow(abs(rest.y-.47)*7.,2.));
    if(surface==0.){
      p+=roundArm(mat3(skin),cut);
      p.z+=.003*motion.w*smoothstep(1.1,1.28,rest.y);
    }
    // Approximate contact shadows from the animated head, palms and forearms
    // in the same local space as the skin. No screen-space history required.
    occlusion=0.;
    if(surface<=1. && rest.y>1.){
      vec3 head=(rig[5]*vec4(0.,1.581,-.018,1.)).xyz;
      vec3 left=(rig[13]*vec4(.564,1.006,.052,1.)).xyz;
      vec3 right=(rig[26]*vec4(-.564,1.006,.052,1.)).xyz;
      vec3 a=p-left,b=p-right;
      float hand=exp(-106.*dot(a,a))+exp(-106.*dot(b,b));
      vec3 chin=p-head+vec3(0.,.105,.007);
      occlusion=.27*hand*(1.-smoothstep(.396,.505,abs(rest.x)))
                 +.265*exp(-78.*dot(chin,chin))*(1.-smoothstep(1.492,1.528,rest.y));
    }
    local=p;
    vec4 world=modelMatrix*vec4(p,1.);
    vP=world.xyz;vN=mat3(modelMatrix)*mat3(skin)*n;
    gl_Position=projectionMatrix*viewMatrix*world;
  }`;

export const costumeFragment = `
  uniform sampler2D atlas;
  uniform vec2 breath;
  uniform vec4 eyes,mouth;
  uniform vec3 sun,warm,haze,stageKey;
  uniform float night,arrival,portrait,colourway;
  uniform vec4 pupils,lipFit,motion;
  varying vec3 vN,vP,local,rest;
  varying vec2 coord;
  varying float type,occlusion;
  float bell(float v){return exp(-v*v);}
  float skinHash(vec2 p){
    vec3 h=fract(p.xyx*vec3(.1031,.103,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  float skinNoise(vec2 p){
    vec2 i=floor(p),u=fract(p);
    u=u*u*(3.-2.*u);
    return mix(mix(skinHash(i),skinHash(i+vec2(1,0)),u.x),
               mix(skinHash(i+vec2(0,1)),skinHash(i+vec2(1)),u.x),u.y);
  }
  float lace(vec2 p) {
    float a=sin(p.x*1.4+sin(p.y*1.7)), b=sin(p.y*2.+cos(p.x*1.48));
    float l=1.-smoothstep(.15,.55,abs(a*b-.18));
    return mix(l,.57,clamp(fwidth(p.x)*.39,0.,1.));
  }
  // All lengths below are in centimetres on the unposed costume.
  float stitch(float distanceFromEdge,float radius){
    float px=clamp(.57*fwidth(distanceFromEdge),.026,1.9);
    return 1.-smoothstep(-px,px,abs(distanceFromEdge)-radius);
  }
  float filigree(vec2 p){
    float az=atan(p.y,p.x);
    float r=length(p);
    float rim=stitch(r-2.85-.24*cos(12.*az),.064);
    float petals=stitch(r-1.65-.82*cos(6.*az),.089);
    float core=stitch(r-.46,.1);
    return max(rim,max(petals,core))*(1.-smoothstep(.29,.72,fwidth(r)));
  }
  bool tights(){
    return portrait==1.||portrait==3.||portrait==5.;
  }
  // U runs once around each leg. Integer repeats meet at the front seam.
  vec3 hosiery(vec3 base,vec3 suit,vec3 accent,float y,float view){
    float u=coord.x;
    float density=portrait==0.||portrait==4.?.36:portrait==5.?.39:.52;
    vec3 silk=portrait==5.?vec3(.068,.032,.019):mix(vec3(.029,.019,.032),suit,.094);
    vec3 leg=mix(silk,base,density*mix(.28,1.,smoothstep(.04,.94,view)));
    float seam=stitch((u-.5)*38.,.13);
    leg*=1.-.7*seam;
    if(portrait==1.||portrait==6.){
      // Attenuate the weave as the projected diamonds approach a pixel.
      vec2 grid=vec2(u*19.,y*.54);
      vec2 thread=vec2(grid.x+grid.y,grid.x-grid.y);
      float fade=1.-smoothstep(.13,.5,max(fwidth(thread.x),fwidth(thread.y)));
      vec2 dist=abs(fract(thread+.5)-.5);
      float net=1.-smoothstep(.02,.104,min(dist.x,dist.y));
      leg=mix(leg,silk,mix(.16,net,fade)*.9);
    }else if(portrait==3.){
      vec2 tile=vec2(u*12.,y/2.95);
      tile.x+=.5*mod(floor(tile.y),2.);
      float dotMask=1.-smoothstep(.057,.12,length(fract(tile)-.5));
      leg=mix(leg,silk,.9*dotMask*(1.-smoothstep(.13,.48,fwidth(tile.y))));
    }
    float shade=1.-.19*smoothstep(60.,67.,y)-.47*smoothstep(65.,71.6,y);
    // Tights continue under the skirt without a bare strip or a lace top.
    if(tights())return leg*shade;
    float phase=u*6.2831853;
    float h=68.16+.63*cos(1.92*portrait)-y;
    float scallop=.39*cos(10.*phase)+.11*cos(20.*phase);
    float feather=clamp(.55*fwidth(y),.03,1.);
    float worn=smoothstep(-feather,feather,h+scallop);
    float depth=portrait==2.?4.1:5.22;
    float laceBand=1.-smoothstep(depth-feather,depth+feather,h-.64*scallop);
    float edge=max(stitch(h-.44+scallop,.24),stitch(h-depth+.4-.64*scallop,.23));
    float motif=lace(vec2(u*45.,h*1.6));
    float floral=.5+.5*cos(10.*phase+1.44*sin(1.23*h));
    vec3 braid=mix(silk,base,.043+.37*motif*floral);
    braid=mix(braid,silk*.47,.88*edge);
    float satin=stitch(h-1.26,.27);
    braid=mix(braid,suit*.55,satin*.82);
    float stud=stitch(h-1.26,.145)*smoothstep(.74,.97,cos(18.*phase));
    braid+=accent*stud*.61;
    return mix(base,mix(leg,braid,laceBand),worn)*shade;
  }
  vec3 pigment(){
    if(portrait==0.)return vec3(.62,.033,.098);
    if(portrait==1.)return vec3(.028,.298,.249);
    if(portrait==2.)return vec3(.081,.058,.099);
    if(portrait==3.)return vec3(.383,.062,.215);
    if(portrait==4.)return vec3(.116,.175,.44);
    if(portrait==5.)return vec3(.85,.587,.354);
    return vec3(.31,.031,.085);
  }
  vec3 dye(){
    if(portrait==0.)return vec3(.146,.079,.053);
    if(portrait==1.)return vec3(.38,.209,.111);
    if(portrait==2.)return vec3(.088,.056,.049);
    if(portrait==3.)return vec3(.21,.105,.061);
    if(portrait==4.)return vec3(.166,.072,.036);
    if(portrait==5.)return vec3(.445,.267,.154);
    return vec3(.35,.133,.062);
  }
  // Correct the small head roll and off-centre mouth in each photograph.
  // Leave the upper and lower face independently attached to the rig.
  vec3 portraitColor(vec3 q,vec3 tone,vec3 V){
    float x=abs(q.x),y=q.y,z=q.z;
    vec2 across=pupils.zw-pupils.xy;
    vec2 center=(pupils.xy+pupils.zw)*.5;
    float slope=across.y/across.x;
    float dx=x-3.07,dy=y-161.1;
    float lip=y-154.4;
    float jaw=1.-smoothstep(154.5,160.8,y);
    float cheek=smoothstep(4.05,6.65,x);
    float mouthZone=bell(lip*.49)*bell(x*.225);
    float pixels=across.x/6.14;
    float column=mix(center.x,lipFit.x,jaw);
    float du=q.x*mix(pixels,lipFit.z/2.71,mouthZone)*(1.-.068*cheek);
    float dv=-dy*(lipFit.y-center.y)/6.7;
    // Keep the corners of a relaxed mouth below the photographed smile.
    // Avoid a second painted opening on top of the original lip seam.
    float corner=smoothstep(.6,3.04,x);
    dv-=lipFit.w*.41*corner*bell(lip*.6);
    vec2 px=vec2(column+du,center.y+dv+slope*du);
    vec2 texel=1./vec2(textureSize(atlas,0));
    float sid=sign(q.x);
    float yy=dy-.106*dx;
    float eyeZone=bell(dx*.62)*bell(yy*1.03);
    px.y+=.15*yy*eyeZone*pixels;
    float irisShift=bell(dx*.96)*bell(yy*1.77);
    vec2 gaze=eyes.yz;
    float blink=eyes.x;
    vec2 sampleAt=px+vec2(-gaze.x,gaze.y)*pixels*irisShift;
    vec3 face=texture2D(atlas,sampleAt*texel,-.25).rgb;
    // The eye opening stays still as the iris moves underneath it.
    float aa=clamp(.42*fwidth(yy),.026,.19);
    float span=sqrt(max(0.,1.-dx*dx*.426));
    float upper=.57*span-.041;
    float lower=-.46*span-.01;
    float lid=mix(upper,lower+.107*span,blink)-(.071*mouth.w+.036*breath.x)*span;
    float rim=(1.-smoothstep(1.22,1.66,abs(dx)))*smoothstep(2.,3.25,z);
    float overlap=smoothstep(.33,1.,blink)*(.31*span+.102);
    float cover=smoothstep(lid-aa-overlap,lid+aa-overlap,yy)*(1.-smoothstep(.73,1.14,yy));
    // Carry photographed skin down from the fold, rather than stretching
    // the pupil or painting a flat patch over the closed eye.
    vec2 skinPx=vec2(px.x,center.y+slope*du-24.-(yy-.33)*6.);
    vec3 crease=texture2D(atlas,skinPx*texel).rgb;
    vec3 under=texture2D(atlas,vec2(px.x,center.y+slope*du+24.)*texel).rgb;
    vec3 eyelid=mix(under,crease,.53)*vec3(1.,.945,.907);
    eyelid*=.84+.23*bell((yy-.165)*2.1)-.083*bell((yy-.66)*6.);
    face=mix(face,eyelid,cover*rim*smoothstep(0.,.24,blink));
    float lash=1.-smoothstep(.049,.099+aa,abs(yy-lid));
    face=mix(face,vec3(.088,.049,.043),lash*rim*(.06+.81*blink));
    float open=smoothstep(lower-aa,lower+aa,yy)*(1.-smoothstep(lid-aa,lid+aa,yy))*(1.-blink);
    float iris=q.x-sid*3.07-gaze.x;
    float shine=bell((iris+.19-.08*V.x)*8.2)*bell((yy-.17-gaze.y)*9.3);
    face+=vec3(.35,.38,.42)*shine*open;
    float mask=smoothstep(-.4,2.1,z)*smoothstep(150.9,151.88,y)*(1.-smoothstep(5.22,6.74,x));
    vec3 c=mix(tone,face,mask);
    float release=max(breath.y,.26*mouth.z)*(1.-breath.x);
    float gap=1.-smoothstep(.02,.068+.172*release,abs(lip)+.089*x*x);
    c=mix(c,vec3(.18,.059,.055),gap*mask*release);
    c+=breath.x*vec3(.07,.025,.009)*mouthZone;
    c+=vec3(.028,-.006,.002)*bell((x-3.93)*.56)*bell((y-158.13)*.53)*mask*(.53+.47*mouth.w);
    float hairline=167.86+.25*cos(q.x*.84)-.051*x*x+.14*sin(q.x*1.1+portrait);
    float strand=skinNoise(vec2(q.x*11.+q.y*.59,q.y*1.24));
    float scalp=max(smoothstep(hairline-.46,hairline+1.4,y+.53*(strand-.5)),
                    smoothstep(149.,160.,y)*(1.-smoothstep(-6.5,-2.,z)));
    c=mix(c,dye()*(.56+.23*strand),scalp);
    return c;
  }
  void main(){
    vec3 N=normalize(vN),V=normalize(cameraPosition-vP);
    if(type>1.5 && dot(N,V)<0.)N=-N;
    vec3 q=rest*100.;
    float x=abs(q.x),y=q.y,z=q.z;
    vec3 suit=pigment(), gold=vec3(.87,.56,.235);
    if(colourway==1.)suit=mix(suit,vec3(.116,.059,.316),.64);
    if(colourway==2.)suit=mix(vec3(.016,.017,.032),suit,.21);
    if(colourway==3.)suit=mix(suit,vec3(.86,.61,.41),.76);
    if(colourway==4.)suit=mix(suit,vec3(.015,.254,.266),.75);
    if(portrait==2.||portrait==4.)gold=vec3(.71,.81,.94);
    vec3 c=vec3(0.);
    vec3 tone=vec3(.709,.448,.325);
    if(portrait==2.||portrait==3.)tone*=vec3(.915,.899,.838);
    if(portrait==5.||portrait==6.)tone*=vec3(1.065,1.123,1.14);
    float shine=.032,hardness=24.,skin=0.,metal=0.,hair=0.;
    float satin=portrait==2.||portrait==5.?.23:portrait==0.||portrait==3.?.079:.13;
    if(type<.5 || (type<1.5 && y<146.66)) {
      if(x<23.&&y<100.5)discard;
      // Each front has its own neckline and strap route. The back is cut
      // separately so the plunge never wraps around a turning shoulder.
      float front=smoothstep(-4.2,3.9,z);
      float arm=smoothstep(15.96,16.56,x);
      float vx=sqrt(q.x*q.x+.15);
      float cup=bell((x-7.9)*.245);
      float plunge=bell(x*.309);
      float cut=130.6+3.46*cup-10.74*plunge;
      float strap=10.4-.125*(y-130.);
      float width=.61;
      if(portrait==1.){
        cut=min(134.7,118.9+2.32*vx);
        strap=9.35-.306*(y-131.);
        width=1.38;
      }else if(portrait==2.){
        cut=132.8+.51*q.x+2.9*cup-11.65*bell((q.x+.73)*.275);
        width=-1.;
        arm=smoothstep(20.3,20.8,x);
      }else if(portrait==3.){
        cut=min(134.,120.1+1.36*vx+.098*vx*vx);
        strap=10.94-.374*(y-130.);
        width=1.18;
      }else if(portrait==4.){
        cut=131.6+2.65*cup-9.78*bell(x*.327);
        width=-1.;
        arm=smoothstep(16.7,17.25,x);
      }else if(portrait==5.){
        cut=min(134.3+.23*x,118.45+2.12*vx);
        width=.46;
      }else if(portrait==6.){
        cut=133.1+.52*q.x+2.4*cup-12.4*bell((q.x-.55)*.32);
        arm=smoothstep(19.2,19.6,x);
        width=-1.;
      }
      float backCut=125.1+.25*x;
      if(portrait==2.||portrait==6.)backCut=132.1+.58*q.x;
      cut=mix(backCut,cut,front);
      float under=115.3+.66*cos(x*.43);
      if(portrait==1.)under=113.5+.26*x;
      if(portrait==2.)under=95.;
      if(portrait==3.)under=113.88+.06*x;
      if(portrait==4.)under=116.75+.21*x;
      if(portrait==5.)under=110.35+.53*x;
      if(portrait==6.)under=114.1-.29*q.x;
      float crop=y-under;
      float d=cut-y;
      float aa=clamp(.58*max(fwidth(d),fwidth(crop)),.055,1.3);
      float cloth=(1.-arm)*smoothstep(-aa,aa,d)*smoothstep(-aa,aa,crop);
      float band=stitch(x-strap,max(0.,width))*smoothstep(124.,127.,y);
      if(width<0.)band=0.;
      if(portrait==1.||portrait==3.)band=max(band,smoothstep(143.,144.3,y)*(1.-smoothstep(4.5,6.6,x)));
      else band*=1.-smoothstep(145.2,145.8,y);
      float glove=portrait==2.||portrait==4.?smoothstep(32.,33.,x):0.;
      float cuff=(stitch(x-33.12,.29)+.64*stitch(x-34.11,.12))*glove;
      cloth=max(cloth,max(band,glove));
      // Centre the piping across the edge even along a steep neckline.
      float slope=clamp(fwidth(d)/max(.04,fwidth(y)+fwidth(q.x)),.68,3.6);
      float hem=d/slope;
      float scallop=.22*cos(3.21*q.x+.96*y);
      float trim=(1.-arm)*(1.-band)*stitch(hem-.39+scallop,.62);
      float binding=stitch(crop-.46,.18)*(1.-arm);
      float frill=stitch(crop+.14+.27*cos(q.x*3.1),.59);
      trim=max(trim,(1.-arm)*frill);
      float rib=stitch(x-6.3-.13*(y-120.),.29);
      float drape=1.+(.069*cos(y*1.66+.23*x)+.035*sin(2.55*y+.4*q.x))*bell((y-113.)*.12);
      vec3 fabric=suit*drape*(1.+.21*rib);
      if(portrait==0.||portrait==4.||portrait==2.){
        float bone=stitch(x-2.65-.15*crop,.15)+stitch(x-10.8,.14);
        fabric+=gold*.27*bone*(1.-smoothstep(119.,125.,y));
      }
      if(portrait==1.||portrait==5.)fabric*=1.+.115*cos(y*1.95-.73*x);
      if(portrait==2.)fabric*=.49+.51*lace(vec2(q.x*2.7,y*2.8));
      if(portrait==6.)fabric*=1.+.14*cos(.92*y-.98*q.x);
      float channel=bell(x*.67)*bell((y-126.)*.20);
      tone*=1.-front*(.38*channel+.115*bell(x*.32)*bell((y-124.)*.14));
      float ink=filigree(vec2(q.x+(portrait==4.?-20.:20.),y-134.)*.93);
      if(portrait==1.||portrait==4.||portrait==6.)tone=mix(tone,vec3(.057,.03,.051),ink*.85*smoothstep(-6.,-1.,z));
      float abdomen=bell((y-111.)*.12)*(1.-arm)*front;
      float navel=bell(q.x*1.83)*bell((y-107.05)*1.37);
      tone*=1.-abdomen*(.074*bell(x*.72)+.09*bell((x-6.4)*.31)+.48*navel);
      tone*=1.-.122*bell((y-117.8)*.29)*front;
      tone*=1.-.153*bell((y-138.+.38*x)*1.1)*bell((x-7.)*.2)*front;
      float clavicle=bell((y-138.62+.19*x)*.82)*bell((x-7.)*.214)*front;
      float underArm=bell((x-16.15)*.48)*bell((y-129.)*.19);
      float bicep=bell((x-27.)*.17)*bell((y-132.)*.36);
      float shadow=bell((x-9.)*.23)*bell((y-138.1)*.142)*front;
      tone*=1.-.26*underArm-.116*clavicle-.134*shadow+.041*bicep;
      tone*=1.-.083*bell((x-34.5)*.4)*bell((y-119.9)*.26);
      tone*=1.-.112*bell((x-51.)*.72);
      tone*=1.-.072*bell((y-105.)*.61)*front;
      tone+=vec3(.033,.022,.015)*bell((y-112.3)*.214)*bell((x-4.1)*.38)*front;
      tone*=1.-.09*bell((y-143.5)*.32)*bell((x-3.)*.28)*(1.-smoothstep(144.,146.66,y));
      tone+=vec3(.039,.032,.028)*bell((y-136.85+.36*x)*1.15)*front;
      fabric=mix(fabric,suit*.38,glove);
      float edge=stitch(hem-.32,.155)*(1.-arm)*(1.-band);
      c=mix(tone,fabric,cloth);
      vec3 piping=mix(vec3(.018,.012,.027),suit,.21+.27*lace(vec2(q.x*2.6,y*1.54)));
      c=mix(c,piping,trim*.96);
      c+=gold*(cuff+.68*edge+.065*band+.36*binding);
      float dropY=portrait==5.||portrait==1.?130.3:134.2;
      float necklace=stitch(y-dropY-.85*vx-.025*x*x,.114)*front*(1.-smoothstep(5.8,7.2,x));
      float stem=stitch(x,.082)*smoothstep(dropY-4.1,dropY-3.8,y)*(1.-smoothstep(dropY,dropY+.28,y));
      float gem=x+.5*abs(y-dropY+4.4);
      float pendant=(1.-smoothstep(.64,.88,gem))*front;
      float choker=stitch(y-144.85-.027*x*x,.77)*(1.-smoothstep(7.,8.,x));
      if(portrait==0.||portrait==4.||portrait==6.){
        c=mix(c,suit*.38,choker);
        c+=choker*gold*(.72*stitch(y-145.36-.027*x*x,.095)+.6*stitch(length(vec2(q.x,y-144.84))-.42,.14)*smoothstep(-6.,-2.,z));
      }
      c=mix(c,gold,clamp(necklace+stem*front+pendant,0.,1.));
      c=mix(c,suit*.81+vec3(.07,.061,.048),pendant*(1.-smoothstep(.33,.56,gem)));
      skin=(1.-cloth)*(1.-trim);
      if(tights()){
        // The narrow waistband just clears the skirt as the torso twists.
        float waist=103.64+.24*cos(q.x*.27)-y;
        float elastic=(1.-arm)*smoothstep(-.13,.13,waist);
        c=mix(c,vec3(.037,.022,.032)+suit*.076+.084*stitch(waist-.36,.09),elastic);
        skin*=1.-elastic;
      }
      if(type>0.5 && y>145.87 && band>.01)c=mix(c,gold,bell((y-146.28)*5.)*band);
      shine=mix(.039,satin,cloth)+.45*necklace;
      hardness=42.;
      if(type<.5 && x>49.){
        // Skin UVs carry nail beds and joint occlusion, including the thumb.
        float nail=smoothstep(.13,.74,coord.x)*(1.-glove);
        float pad=(1.-smoothstep(89.,101.,y))*smoothstep(51.,56.,x);
        c*=1.-.21*coord.y;
        c+=vec3(.045,-.019,-.012)*pad*(1.-glove);
        c=mix(c,mix(vec3(.67,.338,.287),suit,.32),nail);
        shine+=.19*nail;
        hardness+=29.*nail;
      }
    }else if(type<1.5){
      c=portraitColor(q,tone,V);
      skin=1.;
      shine=(.016+.044*bell((y-153.98)*2.3)*bell(x*.47))*(1.-coord.x);
      hardness=54.;
    }else if(type<2.5){
      float fold=.88+.093*cos(y*.94+q.x*.21+sin(.16*q.x))+.035*cos(y*1.73+q.x*.61);
      float belt=1.-smoothstep(.72,1.05,abs(y-101.36));
      vec3 skirt=vec3(.052,.045,.058);
      if(portrait==1.)skirt=vec3(.047,.088,.09);
      if(portrait==3.)skirt=vec3(.29,.094,.21);
      if(portrait==4.)skirt=vec3(.08,.106,.177);
      if(portrait==5.)skirt=vec3(.138,.072,.054);
      if(portrait==6.)skirt=suit*.81;
      if(colourway==1. || colourway==4.)skirt=mix(vec3(.048,.038,.057),suit,.36);
      if(colourway==2. || colourway==3.)skirt=vec3(.048,.037,.053);
      c=skirt*fold*(.77+.24*smoothstep(69.45,72.,y));
      c+=.026*bell((y-70.)*2.);
      c*=.98+.09*sin(y*.85+3.*sin(q.x*.12)+motion.w*.21)*smoothstep(94.,101.,y);
      c=mix(c,vec3(.05,.037,.036),belt*.84);
      float buckle=bell((length(vec2(q.x*.49,(y-101.35)*1.1))-1.18)*5.)*smoothstep(6.,8.,z);
      c+=gold*(.18*bell((y-102.18)*4.)+.91*buckle);
      float chain=y-96.7-.014*q.x*q.x-.17*q.x;
      float drop=bell(chain*2.51)+.75*bell((chain+2.42+.088*q.x)*2.91);
      if(portrait==0.||portrait==3.||portrait==5.)c+=gold*drop*(.61+.28*cos(q.x*4.3))*smoothstep(-5.,3.,z);
      float hemline=y-69.7;
      float laceEdge=1.-smoothstep(2.2,2.52,hemline+.44*cos(coord.x*125.6637));
      if(portrait==0.||portrait==2.||portrait==4.){
        c=mix(c,skirt*.28+suit*.23*lace(vec2(coord.x*101.,y)),laceEdge);
      }else{
        float folds=cos(113.097*coord.x+motion.w*.38);
        c*=1.+.165*folds*(1.-smoothstep(72.,99.,y));
      }
      float scallops=cos(50.2655*coord.x);
      c+=gold*(.42*stitch(hemline-2.04-.45*scallops,.12)+.26*stitch(hemline-.15,.095));
      c*=1.-.27*bell((y-100.34)*2.);
      shine=.09+.46*satin+.53*buckle;hardness=38.;
    }else if(type<3.5){
      c=hosiery(tone,suit,gold,y,clamp(abs(dot(N,V)),0.,1.));
      shine=.035;hardness=33.;
    }else if(type<4.5){
      c=mix(vec3(.048,.031,.047),suit,.24);
      vec3 r=reflect(-V,N);
      c+=vec3(.24,.22,.21)*pow(max(0.,1.-abs(r.y-.51)),21.);
      c+=vec3(.13,.135,.18)*pow(max(0.,1.-abs(r.x+.25)),26.);
      if(y<.83&&z<1.65)c=vec3(.35,.051,.041);
      shine=.38;hardness=85.;
    }else if(type>5.5&&type<6.5){
      c=gold;shine=.85;hardness=76.;metal=1.;
    }else{
      // Packed U identifies a lock and the azimuth around its cross section.
      // Fade both strand bands at the pixel footprint to keep moving hair quiet.
      float lockId=type>7.5?0.:floor(coord.x*256.);
      float u=type>7.5?coord.x*560.:(fract(coord.x*256.)-.05)*69.81317;
      float tint=sin(lockId*15.719+portrait*.37);
      float ph=u+1.12*sin(coord.y*13.+tint*2.);
      float span=fwidth(ph);
      float fiber=1.+.152*cos(ph)*(1.-smoothstep(.84,3.8,span))
                    +.102*sin(3.*ph)*(1.-smoothstep(.32,1.25,span));
      float bundle=.91+.144*tint+.085*sin(.3*ph+coord.y*3.)*(1.-smoothstep(3.,11.,span));
      vec3 baseDye=dye()*vec3(1.+.047*tint,1.,1.-.058*tint);
      c=baseDye*fiber*bundle*(.84+.19*smoothstep(-1.,6.,z)+.12*smoothstep(143.,165.,y));
      float roots=smoothstep(164.,169.,y)*smoothstep(-2.,3.,z);
      float parting=type>7.5?1.-smoothstep(.01,.23,coord.y):.21;
      c*=1.-.41*roots*parting;
      hair=1.;
      shine=.011;
    }
    vec3 key=normalize(vec3(-.57,.72,V.z*.76));
    vec3 back=normalize(vec3(.58,.65,-V.z*.8));
    vec3 light=vec3(1.,.823,.652),blue=vec3(.48,.68,1.);
    float wrap=max(0.,.26+.74*dot(N,key));
    float direct=max(0.,dot(N,sun));
    float rim=pow(1.-clamp(dot(V,N),0.,1.),3.);
    vec3 L=vec3(.45,.46,.51)+(.12+.12*N.y)*vec3(1.,.93,.89)
      +light*(.63+.08*motion.y)*wrap+blue*.38*max(0.,dot(N,back))
      +warm*direct*(.29-.19*night);
    L=mix(L,.72*L+vec3(.254,.276,.294),skin);
    if(type<.5){
      L*=.93+.064*smoothstep(-.8,.63,dot(N,normalize(vec3(.48,.62,.52))));
      L+=.097*vec3(.53,.71,1.)*pow(max(0.,dot(N,back)),4.);
    }
    vec3 surfaceLight=vec3(0.);
    if(skin>.001){
      // Soft warm key through the glass, blue window light on the shadow side.
      // Widen the red lobe so thin edges transmit more warmth than the forehead.
      float ndl=dot(N,key);
      float view=clamp(dot(N,V),0.,1.);
      float through=pow(1.-view,2.)*max(0.,dot(N,back));
      vec3 scatter=vec3(.114,.038,.019)*bell((ndl+.21)*2.1)+vec3(.124,.049,.026)*through;
      vec3 fill=vec3(.403,.417,.477)+blue*.27*max(0.,dot(N,back));
      vec3 soft=fill+vec3(1.,.865,.746)*(.16+.51*max(0.,.27+.73*ndl))
        +.091*N.y+warm*(.21-.11*night)*direct+scatter;
      float faceArea=smoothstep(149.,153.,y);
      float temple=smoothstep(3.77,6.51,x)*faceArea;
      float neck=bell((y-146.7)*.255)*bell(x*.215);
      soft*=1.-.096*temple-.066*neck;
      L=mix(L,soft,skin);
      // Bind-space mottling and fine relief stay on the skin through a turn.
      vec2 uv=vec2(q.x+.52*q.z,q.y+.34*q.z);
      float footprint=length(fwidth(uv));
      float relief=1.-smoothstep(.15,.43,footprint);
      float variation=skinNoise(uv*1.17+portrait)-.5;
      float grain=(skinNoise(uv*9.41)-.5)*relief;
      float flush=bell((x-34.9)*.31)+bell((y-129.)*.39)*bell((x-19.)*.19);
      c+=skin*(vec3(.036,.024,.016)*variation+vec3(.043,.029,.026)*grain+
           vec3(.022,-.005,-.014)*flush);
      float gloss=dot(N,normalize(key+V));
      float cheekbone=bell((x-4.1)*.52)*bell((y-159.7)*.81);
      float oil=.025+.046*cheekbone+.031*bell(x*.69)*bell((y-159.)*.45)
        +.031*bell((y-137.8)*.45)*bell((x-14.)*.15);
      surfaceLight=skin*(light*oil*pow(max(0.,gloss),23.)*(1.+grain*.57)+
        blue*(.044+.024*night)*pow(max(0.,dot(N,normalize(back+V))),16.));
    }
    vec3 color=(c*L+surfaceLight)*(1.-occlusion);
    color+=c*vec3(.18,.13,.09)*max(0.,dot(N,stageKey))*(.5+.5*night);

    color+=skin*vec3(.052,.014,.003)*max(0.,-dot(N,key));
    color+=shine*light*pow(max(0.,dot(N,normalize(key+V))),hardness);
    color+=shine*blue*.88*pow(max(0.,dot(N,normalize(back+V))),hardness*.62);
    float edge=max(0.,dot(N,back));
    color+=rim*(.25+.35*metal-.14*skin-.13*hair)*(light*.37+blue*edge);
    color+=(1.-skin*.62)*(.06*edge*edge*blue+.05*light*pow(max(0.,dot(N,normalize(vec3(-.84,.5,-.3*V.z)))),4.));
    if(hair>.5){
      float across=coord.x*256.;
      vec3 T=dFdx(vP)*dFdy(across)-dFdy(vP)*dFdx(across);
      T*=inversesqrt(max(1.e-19,dot(T,T)));
      vec3 H=normalize(V+key);
      float fiber=abs(dot(T,H));
      float gloss=bell((fiber-.078)*8.)*.27+bell((fiber-.24)*4.3)*.18;
      if(type>7.5)gloss*=smoothstep(.01,.23,coord.y);
      color+=gloss*(.21+.79*wrap)*(.48*dye()+.24*light);
      color+=blue*.063*bell((abs(dot(T,normalize(V+back)))-.16)*5.6)*edge;
    }
    if(type>.5 && type<1.5){
      // The portrait already contains soft studio illumination. Preserve
      // its midtones, letting the actual room light describe the silhouette.
      float portraitArea=smoothstep(.15,3.8,z)*smoothstep(149.9,153.,y)
                *(1.-smoothstep(4.5,6.45,x))*(1.-smoothstep(166.,168.6,y));
      vec3 neutral=vec3(1.,.996,1.022);
      vec3 keyLight=mix(neutral,L,.54);
      vec3 lit=(c*keyLight+.25*surfaceLight)*(1.-occlusion);
      color=mix(color,lit,portraitArea);
      color*=1.-.26*bell((y-150.32)*1.02)*(1.-smoothstep(.83,3.8,z));
    }
    color*=.76+.24*smoothstep(.0,.21,local.y);
    color=mix(color,haze,1.-exp(-.0038*max(0.,length(vP-cameraPosition)-29.)));
    gl_FragColor=vec4(color,arrival);
  }`;
