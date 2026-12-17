export const costumeVertex = `
  attribute vec4 weights,joints;
  attribute float surface;
  uniform mat4 rig[42];
  uniform vec4 motion,reaction;
  uniform float portrait;
  uniform vec3 hairMid[4],hairEnd[4];
  uniform vec2 breath;
  varying vec3 vN,vP,local,rest;
  varying float type;
  varying vec2 coord;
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
    float loose=0.;
    if(surface==1.){
      // A restrained smile lifts the corners of the lips and the cheeks.
      float mouth=exp(-pow(abs(rest.y-1.544)*59.,2.))*smoothstep(.032,.048,rest.z);
      cut.y+=mouth*smoothstep(.002,.024,abs(rest.x))*(.0017+.0019*reaction.y);
      float purse=max(.55*breath.x,breath.y);
      cut.x*=1.+(.028*reaction.y-.115*purse)*mouth;
      cut.z+=.003*mouth*purse;
      cut.y-=.0026*breath.y*mouth*(1.-smoothstep(1.531,1.545,rest.y));
      cut.x*=1.+.04*sin(1.7*portrait)*smoothstep(1.49,1.56,rest.y);
    }else if(surface==5.||surface>=7.){
      // The waves, fine strands and scalp share the same parting and roots.
      float side=sign(rest.x);
      float part=smoothstep(1.59,1.75,rest.y);
      float lengthBias=.024+.036*sin(portrait*1.41);
      float curl=.005;
      if(portrait==1.){lengthBias=-.039;curl=.012;}
      if(portrait==2.){lengthBias=.116;curl=.004;}
      if(portrait==3.){lengthBias=.038;curl=.017;}
      if(portrait==4.){lengthBias=.17;curl=.008;}
      if(portrait==5.){lengthBias=-.026;curl=.015;}
      if(portrait==6.){lengthBias=.086;curl=.013;}
      cut.x+=.018*part*part*sin(1.42*portrait-.42);
      if(surface==8.){
        cut.y+=.0015*sin(coord.x*101.)*smoothstep(.01,.06,rest.z);
      }else{
        loose=1.-smoothstep(1.245,1.674,rest.y);
        float wave=(1.74-rest.y)*(28.+portrait*2.)+.5*side+portrait;
        cut.x+=loose*curl*sin(wave);
        cut.z+=loose*curl*cos(wave);
        cut.y+=loose*lengthBias;
        if(portrait==2.||portrait==4.)cut.z-=loose*smoothstep(.028,.12,rest.z)*.021;
        cut.z+=smoothstep(.03,.07,rest.z)*.035*loose;
        cut.x+=side*.009*smoothstep(1.52,1.59,rest.y)*(1.-smoothstep(1.615,1.68,rest.y));
        if(portrait==1.||portrait==4.||portrait==6.){cut.x=-cut.x;n.x=-n.x;}
      }
    }else if(surface==2.){
      // A gathered hem, a bias-cut skirt and a flared skirt move differently.
      float hem=pow(1.-coord.y,3.);
      float flare=portrait==1.||portrait==5.?.16:portrait==4.?.095:.012;
      float pleat=cos(100.53*coord.x+motion.w*.56);
      cut.xz*=1.+hem*flare*(1.+.25*pleat);
      cut.x+=hem*(.004+.052*flare)*sin(phase*.5-.92);
      cut.y+=hem*((portrait==3.||portrait==6.)?.144*cut.x:-.008+.01*cos(portrait));
    }
    vec3 p=(skin*vec4(cut,1.)).xyz;
    float bend=motion.z*.013+strength*.008*cos(phase-.33);
    p.y-=bend*smoothstep(.19,.89,rest.y);
    p.z+=bend*1.1*exp(-pow(abs(rest.y-.47)*7.,2.));
    if(loose>0.){
      // A section belongs to the front or back curtain. Blend through the
      // parting. Vary flexibility per lock without detaching its roots.
      float lockId=floor(coord.x*256.);
      float flex=sin(lockId*19.17+portrait);
      float right=smoothstep(-.044,.044,cut.x);
      float front=smoothstep(-.112,.033,rest.z);
      vec3 mid=mix(mix(hairMid[0],hairMid[1],right),mix(hairMid[2],hairMid[3],right),front);
      vec3 tip=mix(mix(hairEnd[0],hairEnd[1],right),mix(hairEnd[2],hairEnd[3],right),front);
      float free=1.-smoothstep(1.39,1.591,rest.y);
      float tail=1.-smoothstep(1.235,1.46+.025*flex,rest.y);
      vec3 sway=mix(mid,tip,tail);
      sway*=free*(1.+.19*flex+.24*step(6.5,surface))*(portrait==4.?.76:1.);
      // The shoulders stop the front locks from cutting through the chest.
      sway.z=mix(sway.z,max(-.009,sway.z),front);
      sway.y=sway.y*.37+dot(sway.xz,sway.xz)*1.31;
      sway.x+=free*tail*.13*sin(8.*coord.y+flex*3.)*length(tip-mid);
      p+=sway;
    }
    if(surface==0.){
      // Restore volume lost to linear skinning when the wrist twists.
      vec3 arm=cut-vec3(sign(rest.x)*.5244,1.063,.0306);
      float r=length(arm);
      vec3 rolled=mat3(skin)*arm;
      p+=rolled*clamp(r/max(.0001,length(rolled))-1.,0.,.65)*(1.-smoothstep(.015,.083,r));
      p.z+=.003*motion.w*smoothstep(1.1,1.28,rest.y);
    }
    local=p;
    vec4 world=modelMatrix*vec4(p,1.);
    vP=world.xyz;vN=mat3(modelMatrix)*mat3(skin)*n;
    gl_Position=projectionMatrix*viewMatrix*world;
  }`;

export const costumeFragment = `
  uniform sampler2D atlas;
  uniform vec2 breath;
  uniform vec3 sun,warm,haze;
  uniform float night,arrival,portrait;
  uniform vec4 features,motion,reaction;
  varying vec3 vN,vP,local,rest;
  varying vec2 coord;
  varying float type;
  float bell(float v){return exp(-v*v);}
  float lace(vec2 p) {
    float a=sin(p.x*1.4+sin(p.y*1.7)), b=sin(p.y*2.+cos(p.x*1.48));
    float l=1.-smoothstep(.15,.55,abs(a*b-.18));
    return mix(l,.57,clamp(fwidth(p.x)*.39,0.,1.));
  }
  vec3 pigment(){
    if(portrait==0.)return vec3(.51,.031,.087);
    if(portrait==1.)return vec3(.043,.224,.205);
    if(portrait==2.)return vec3(.076,.056,.079);
    if(portrait==3.)return vec3(.255,.062,.17);
    if(portrait==4.)return vec3(.122,.158,.365);
    if(portrait==5.)return vec3(.77,.49,.264);
    return vec3(.186,.034,.057);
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
  // Eye centre and pupil separation are fitted individually. Project in bind
  // space so features stay attached to the skin during turns and expressions.
  vec3 portraitColor(vec3 q,vec3 tone,vec3 V){
    float x=abs(q.x),y=q.y,z=q.z;
    float cheek=smoothstep(4.5,6.45,x);
    float eyeX=x-3.07,eyeY=y-161.08;
    float lid=bell(eyeX*.53)*bell(eyeY*.97);
    float gaze=sin(motion.x*.039+reaction.w)*.087;
    float row=features.y+(161.08-y)*(features.w-features.y)/6.92;
    float slope=portrait==0.||portrait==1.?-.045:-.019;
    vec2 px=vec2(features.x+sign(q.x)*(x-.68*cheek-gaze*lid)*features.z/6.14,row+slope*q.x*22.);
    // Sample the upper lid as it sweeps down over the iris.
    float fold=1.-smoothstep(.008,.21,abs(eyeY+.76*reaction.x));
    float blink=reaction.x*lid;
    px.y-=30.*blink;
    px.y+=reaction.y*2.15*bell((y-154.38)*.61)*smoothstep(.6,2.8,x);
    vec3 face=texture2D(atlas,px/vec2(1774.,887.)).rgb;
    face*=1.-.44*fold*blink;
    float jaw=smoothstep(149.95,151.75,y);
    float photo=smoothstep(-1.,1.95,z)*jaw*(1.-smoothstep(5.43,7.04,x));
    vec3 base=tone;
    vec3 c=mix(base,face,photo*(1.-.16*cheek));
    float lip=bell((y-154.38)*3.32)*bell(x*1.12)*photo;
    c=mix(c,vec3(.112,.038,.043),.78*breath.y*lip);
    c+=breath.x*vec3(.072,.019,.004)*bell((y-154.)*.28)*bell(x*.24)*photo;
    c*=1.-.23*bell((y-149.7)*.34);
    float hairline=167.46+.33*cos(q.x*.84)-.051*x*x+.29*sin(q.x*1.1+portrait)+.11*sin(q.x*8.6);
    float scalp=max(smoothstep(hairline,hairline+1.6,y),smoothstep(149.,160.,y)*(1.-smoothstep(-6.5,-2.,z)));
    float roots=.7+.11*cos(q.x*9.+q.y*.38)+.126*cos(q.x*4.73+q.y*2.);
    c=mix(c,dye()*roots,scalp);
    c*=1.-.086*bell((y-166.44+.084*x*x)*.87);
    // Wet line and corneal catch light, clipped by the lids.
    float glint=bell((eyeX+sign(q.x)*(.15-.15*V.x-gaze))*9.)*bell((eyeY-.18)*12.);
    c+=vec3(.69,.77,.84)*glint*(1.-reaction.x)*photo;
    return c;
  }
  void main(){
    vec3 N=normalize(vN),V=normalize(cameraPosition-vP);
    if(dot(N,V)<0.)N=-N;
    vec3 q=rest*100.;
    float x=abs(q.x),y=q.y,z=q.z;
    vec3 suit=pigment(), gold=vec3(.87,.56,.235);
    vec3 c=vec3(0.);
    vec3 tone=vec3(.709,.448,.325);
    if(portrait==2.||portrait==3.)tone*=vec3(.915,.899,.838);
    if(portrait==5.||portrait==6.)tone*=vec3(1.065,1.123,1.14);
    float shine=.032,hardness=24.,skin=0.,metal=0.,hair=0.;
    float satin=portrait==2.||portrait==5.?.23:portrait==0.||portrait==3.?.079:.13;
    if(type<.5 || (type<1.5 && y<146.66)) {
      if(x<23.&&y<100.5)discard;
      // Sleeveless sweetheart, halter, one-shoulder, velvet glove and satin cuts.
      float front=smoothstep(-6.,2.,z);
      float arm=smoothstep(15.96,16.56,x);
      float cut=130.6+3.29*bell((x-7.5)*.24)-4.*(1.-front);
      float strap=10.4-.125*(y-130.);
      float width=.65;
      if(portrait==1.){strap=9.36-.276*(y-130.);width=1.86;cut+=1.;}
      if(portrait==2.||portrait==6.)width=-1.;
      if(portrait==3.){cut=125.4+.41*x+1.6*front;strap=10.95-.34*(y-130.);width=1.5;}
      if(portrait==2.){cut=135.1+.44*q.x;arm=smoothstep(20.3,20.8,x);}
      if(portrait==4.){cut=133.8+.16*x;width=-1.;arm=smoothstep(16.7,17.25,x);}
      if(portrait==5.){cut+=.32*x-1.;width=.57;}
      if(portrait==6.){cut=134.+.515*q.x;arm=smoothstep(19.2,19.6,x);}
      float under=116.2+1.06*cos(x*.43);
      if(portrait==1.)under=120.-.25*x;
      if(portrait==2.)under=95.;
      if(portrait==3.)under=116.32+1.1*cos(x*.3);
      if(portrait==4.)under=118.8;
      if(portrait==5.)under=111.6+.54*x;
      if(portrait==6.)under=116.-.29*q.x;
      float crop=y-under;
      float d=cut-y;
      float aa=max(.18,.58*max(fwidth(d),fwidth(crop)));
      float cloth=(1.-arm)*smoothstep(-aa,aa,d)*smoothstep(-aa,aa,crop);
      float band=(1.-smoothstep(width-aa,width+aa,abs(x-strap)))*smoothstep(128.,132.,y);
      if(width<0.)band=0.;
      if(portrait==1.||portrait==3.)band=max(band,smoothstep(143.,144.3,y)*(1.-smoothstep(4.5,6.6,x)));
      else band*=1.-smoothstep(145.2,145.8,y);
      float glove=portrait==2.||portrait==4.?smoothstep(32.,33.,x):0.;
      float cuff=bell((x-33.12)*2.8)*glove;
      cloth=max(cloth,max(band,glove));
      float hem=d+1.57+.26*cos(q.x*3.1);
      float trim=(1.-smoothstep(1.69,1.96,hem))*smoothstep(-.09,.13,hem)*(1.-arm);
      float binding=bell((crop-.56)*1.34)*(1.-arm);
      float scallop=crop+1.88+.25*cos(q.x*4.);
      float frill=(1.-smoothstep(1.7,2.1,scallop))*smoothstep(-.13,.14,scallop);
      trim=max(trim,(1.-arm)*frill);
      float rib=bell((x-6.3-.13*(y-120.))*2.4);
      float drape=1.+(.069*cos(y*1.66+.23*x)+.035*sin(2.55*y+.4*q.x))*bell((y-113.)*.12);
      vec3 fabric=suit*drape*(1.+.23*rib);
      if(portrait==0.||portrait==4.){
        float bone=bell((x-2.65-.15*crop)*3.4)+bell((x-10.8)*3.2);
        fabric+=gold*.17*bone*(1.-smoothstep(119.,125.,y));
      }
      if(portrait==1.||portrait==5.)fabric*=1.+.083*cos(y*1.95-.73*x);
      if(portrait==2.)fabric*=.49+.51*lace(vec2(q.x*2.7,y*2.8));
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
      tone*=1.-.17*bell((y-145.)*.18)*bell((x-3.)*.28);
      tone+=vec3(.039,.032,.028)*bell((y-136.85+.36*x)*1.15)*front;
      fabric=mix(fabric,suit*.38,glove);
      float edge=bell((d-.18)*3.2)*(1.-arm);
      c=mix(tone,fabric,cloth);
      c=mix(c,vec3(.049,.024,.036)+.19*lace(vec2(q.x*2.6,hem*1.54)),trim*.94);
      c+=gold*(cuff+.24*edge+.065*band+.16*binding);
      float necklace=bell((y-137.2-.098*x*x)*3.7)*front*(1.-smoothstep(6.6,8.7,x));
      float pendant=(1.-smoothstep(.15,.46,x+.47*abs(y-136.8)))*front;
      c=mix(c,gold,clamp(necklace+pendant,0.,1.));
      skin=(1.-cloth)*(1.-trim);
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
      shine=.022+.049*bell((y-154.12)*1.6)*bell(x*.47);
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
      c=skirt*fold*(.77+.24*smoothstep(69.45,72.,y));
      c+=.026*bell((y-70.)*2.);
      c*=.98+.09*sin(y*.85+3.*sin(q.x*.12)+motion.w*.21)*smoothstep(94.,101.,y);
      c=mix(c,vec3(.05,.037,.036),belt*.84);
      float buckle=bell((length(vec2(q.x*.49,(y-101.35)*1.1))-1.18)*5.)*smoothstep(6.,8.,z);
      c+=gold*(.18*bell((y-102.18)*4.)+.91*buckle);
      float chain=y-96.7-.014*q.x*q.x-.17*q.x;
      float drop=bell(chain*2.51)+.75*bell((chain+2.42+.088*q.x)*2.91);
      if(portrait==0.||portrait==3.||portrait==5.)c+=gold*drop*(.61+.28*cos(q.x*4.3))*smoothstep(-5.,3.,z);
      c*=1.-.27*bell((y-100.34)*2.);
      shine=.09+.46*satin+.53*buckle;hardness=38.;
    }else if(type<3.5){
      float h=y-62.8+.82*sin(reaction.w)-.53*sin(q.x*.74)+.25*sin(q.x*3.6+z*.24);
      float detail=lace(vec2((coord.x+.5)*42.,h));
      float border=smoothstep(-.18,.3,h);
      vec3 leg=tone*(.61+.15*max(0.,N.y));
      c=mix(leg*(.83-.34*pow(max(0.,1.-abs(dot(N,V))),1.18)),leg*(.19+.57*detail),border);
      c*=1.-.54*exp(-abs(h-.44)*4.);
      c*=1.-.39*smoothstep(67.,71.,y);
      c=mix(c,suit*.66,smoothstep(69.46,71.,y));
      shine=.044;hardness=30.;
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
      vec3 pigment=dye()*vec3(1.+.047*tint,1.,1.-.058*tint);
      c=pigment*fiber*bundle*(.84+.19*smoothstep(-1.,6.,z)+.12*smoothstep(143.,165.,y));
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
    vec3 color=c*L;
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
      color+=gloss*(.21+.79*wrap)*(.48*dye()+.24*light);
      color+=blue*.063*bell((abs(dot(T,normalize(V+back)))-.16)*5.6)*edge;
    }
    color*=.76+.24*smoothstep(.0,.21,local.y);
    color=mix(color,haze,1.-exp(-.0038*max(0.,length(vP-cameraPosition)-29.)));
    gl_FragColor=vec4(color,arrival);
  }`;
