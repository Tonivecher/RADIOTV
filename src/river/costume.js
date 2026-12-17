export const costumeVertex = `
  attribute vec4 weights,joints;
  attribute float surface;
  uniform mat4 rig[32];
  uniform vec4 motion,reaction;
  uniform vec2 trail;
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
    vec3 p=(skin*vec4(rest,1.)).xyz;
    float phase=motion.x;
    float strength=.45+.55*motion.y;
    float bend=motion.z*.015+strength*.009*cos(phase-.33);
    p.y-=bend*smoothstep(.19,.89,rest.y);
    p.z+=bend*1.1*exp(-pow(abs(rest.y-.47)*7.,2.));
    if(surface==5.){
      // Long waves lag the skull and settle against the moving shoulders.
      float loose=1.-smoothstep(1.22,1.64,rest.y);
      p.x+=loose*(trail.x+strength*(.014*sin(phase*.5-2.9*loose+reaction.w)+.009*motion.w));
      p.z+=loose*(trail.y+.012*reaction.z+.008*sin(phase*.25-2.*loose));
      p.y+=loose*loose*(.042+.051*sin(reaction.w*1.41));
      p.y+=loose*.009*cos(phase-.8);
    }
    if(surface==2.)p.x+=.006*sin(phase*.5-.92)*pow(1.-coord.y,4.);
    if(surface==0.)p.z+=.003*motion.w*smoothstep(1.1,1.28,rest.y);
    local=p;
    vec4 world=modelMatrix*vec4(p,1.);
    vP=world.xyz;vN=mat3(modelMatrix)*mat3(skin)*n;
    gl_Position=projectionMatrix*viewMatrix*world;
  }`;

export const costumeFragment = `
  uniform sampler2D atlas;
  uniform vec3 sun,warm,haze;
  uniform float night,arrival,portrait;
  uniform vec4 motion,reaction;
  varying vec3 vN,vP,local,rest;
  varying vec2 coord;
  varying float type;
  vec3 reference(vec2 px) {
    return texture2D(atlas,(vec2(160.*portrait,512.)+clamp(px,vec2(2.),vec2(157.,291.)))/vec2(1024.,808.)).rgb;
  }
  float lace(vec2 p) {
    float a=sin(p.x*1.4+sin(p.y*1.7)), b=sin(p.y*2.+cos(p.x*1.48));
    float l=1.-smoothstep(.15,.55,abs(a*b-.18));
    return mix(l,.57,clamp(fwidth(p.x)*.39,0.,1.));
  }
  void main(){
    vec3 N=normalize(vN),V=normalize(cameraPosition-vP);
    if(dot(N,V)<0.)N=-N;
    vec3 q=rest*100.;
    float x=abs(q.x),y=q.y,z=q.z;
    vec3 suit=portrait<.5||portrait>4.5?vec3(.075,.124,.204):vec3(.072,.067,.078);
    if(portrait==1.)suit=vec3(.085,.103,.155);
    vec3 c=vec3(0.);
    vec2 blouseUV=vec2(80.+q.x*4.22,75.+(161.-y)*3.37);
    if(portrait==1.)blouseUV.x+=3.;
    if(portrait==2.)blouseUV.x-=3.;
    if(portrait==3.)blouseUV.x+=.6;
    if(portrait==4.)blouseUV.x-=3.;
    if(portrait==5.)blouseUV.x-=8.;
    vec3 silk=type<1.5 ? reference(blouseUV) : vec3(0.);
    vec3 tone=vec3(.692,.444,.319);
    if(portrait==1.||portrait==4.)tone*=vec3(1.,.945,.94);
    float shine=.032,hardness=24.,skin=0.,metal=0.,hair=0.;
    if(type<.5) {
      vec3 cloth=texture2D(atlas,vec2(coord.x*.5,(1.-coord.y)*512./808.)).rgb;
      float fabric=dot(cloth,vec3(.26,.65,.09));
      c=suit*(.41+fabric*3.6);
      if (x<23. && y<106.4) discard;
      float hand=step(.73,coord.y)*smoothstep(44.,50.,x);
      vec3 tanSkin=cloth*vec3(.82,.72,.68);
      c=mix(c,tanSkin,hand);
      skin=hand;
      // Photograph the blouse onto the convex front only; side and back use the tailored mesh.
      float front=smoothstep(-4.3,.52,z)*smoothstep(106.2,110.,y);
      float span=6.75+2.02*smoothstep(116.,137.,y)-3.*smoothstep(140.,146.,y);
      float opening=front*(1.-smoothstep(span-.66,span+.08,x));
      vec3 blouse=silk;
      float band=131.6+.53*x+.14*sin(q.x*3.9)-y;
      float edge=(1.-smoothstep(1.53,2.33,x))*smoothstep(-.16,.19,band)*(1.-smoothstep(2.1,3.43,band+.6*x));
      blouse=mix(blouse,vec3(.048,.026,.032)+.19*lace(vec2(q.x*2.,band)),edge*.88);
      blouse=mix(blouse,tone,.24*smoothstep(137.,144.,y));
      blouse*=.935+.065*cos((y+x*.34)*.78+.38*sin(x*.69));
      c=mix(c,blouse,opening);
      if(z>1.8&&y>109.&&x<15.){
        c+=.072*exp(-4.*abs(x-span-.65));
        c+=.044*exp(-.58*abs(x-span-1.6));
      }
    }else if(type<1.5){
      // Fit the photograph to the nose, eye sockets, cheekbones and jaw in bind space.
      vec2 eye=vec2(81.,76.);float sx=4.82,sy=4.6;
      if(portrait==1.){eye=vec2(76.,74.);sx=4.33;sy=4.32;}
      if(portrait==2.){eye=vec2(80.,71.);sx=4.52;sy=4.38;}
      if(portrait==3.){eye=vec2(81.,76.);sx=4.39;sy=4.42;}
      if(portrait==4.){eye=vec2(84.,75.);sx=4.71;sy=4.14;}
      if(portrait==5.){eye=vec2(88.,74.);sx=4.84;sy=4.25;}
      vec2 uv=eye+vec2(q.x*sx,(161.02-y)*sy);
      float lid=exp(-pow(abs((x-3.1)*.52),2.)-pow(abs((y-161.02)*.65),2.));
      uv.y-=7.4*lid*reaction.x;
      uv.y+=reaction.y*.97*exp(-pow(abs((y-154.38)*.61),2.))*smoothstep(.6,2.8,x);
      float jaw=smoothstep(149.82,151.8,y);
      float photo=smoothstep(-.7,2.8,z)*jaw*(1.-smoothstep(5.75,7.,x));
      vec3 base=tone*(.86+.12*smoothstep(148.,154.,y));
      base=mix(base,silk,(1.-smoothstep(138.5,145.,y))*smoothstep(-5.3,-1.7,z));
      base=mix(base,tone,(1.-smoothstep(145.,149.,y))*.19);
      vec3 face=reference(uv);
      face=mix(face,tone,.32*smoothstep(4.5,6.37,x));
      face=mix(face,tone,.45*(1.-smoothstep(149.6,151.84,y)));
      c=mix(base,face,photo);
      c*=1.-.21*exp(-.18*abs(y-149.7));
      c=mix(c,vec3(.077,.037,.025),max(smoothstep(164.,171.,y)*(1.-photo),smoothstep(150.,160.,y)*(1.-smoothstep(-6.5,-2.,z))));
      skin=1.;
      shine=.055;
    }else if(type<2.5){
      float fold=.89+.067*cos(y*.94+q.x*.21+sin(.16*q.x))+.025*cos(y*1.73+q.x*.61);
      c=suit.b>.16?suit*vec3(.82,.74,.72):vec3(.069,.06,.073);
      c*=fold*(.72+.3*smoothstep(69.45,72.,y));
      c+=.015*exp(-abs(y-70.)*3.);
      c*=1.-.29*smoothstep(105.4,106.34,y);
      c*=.98+.09*sin(y*.85+3.*sin(q.x*.12)+motion.w*.21)*smoothstep(94.,101.,y);
      c+=.019*exp(-abs(y-106.3)*5.);
      shine=.022;
    }else if(type<3.5){
      // Fine stocking weave and scalloped lace at the actual thigh surface.
      float h=y-64.3+.82*sin(reaction.w)-.53*sin(q.x*.74)+.25*sin(q.x*3.6+z*.24);
      float detail=lace(vec2((coord.x+.5)*42.,h));
      float border=smoothstep(-.18,.3,h);
      vec3 leg=vec3(.492,.301,.214)*(.84+.15*max(0.,N.y));
      c=mix(leg*(.83-.34*pow(max(0.,1.-abs(dot(N,V))),1.18)),leg*(.23+.46*detail),border);
      c*=1.-.54*exp(-abs(h-.44)*4.);
      c*=1.-.48*smoothstep(67.,71.,y);
      c=mix(c,suit*.66,smoothstep(68.86,69.97,y));
      shine=.044;hardness=30.;
    }else if(type<4.5){
      c=vec3(.048,.031,.047);
      vec3 r=reflect(-V,N);
      c+=vec3(.24,.22,.21)*pow(max(0.,1.-abs(r.y-.51)),21.);
      c+=vec3(.13,.135,.18)*pow(max(0.,1.-abs(r.x+.25)),26.);
      if(y<.83&&z<1.65)c=vec3(.35,.051,.041);
      shine=.38;hardness=85.;
    }else if(type<5.5){
      float u=coord.x*105.+.6*sin(coord.y*20.+q.x*1.37);
      float fiber=.95+.109*cos(u)+.052*sin(u*3.41);
      float strand=.84+.15*sin(u*.397+coord.y*3.)+.18*sin(u*.235+coord.y);
      vec3 tint=(portrait==1.||portrait==2.)?vec3(.326,.182,.103):vec3(.176,.096,.061);
      c=tint*fiber*strand*(.91+.14*cos((y+q.x)*.64));
      c*=.79+.18*smoothstep(-1.,6.,z)+.14*smoothstep(143.,165.,y);
      shine=.145;hardness=26.;hair=1.;
    }else{
      c=vec3(.94,.59,.22);shine=.85;hardness=76.;metal=1.;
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
    vec3 color=c*L;
    color+=skin*vec3(.052,.014,.003)*max(0.,-dot(N,key));
    color+=shine*light*pow(max(0.,dot(N,normalize(key+V))),hardness);
    color+=shine*blue*.88*pow(max(0.,dot(N,normalize(back+V))),hardness*.62);
    float edge=max(0.,dot(N,back));
    color+=rim*(.28+.19*hair+.35*metal)*(light*.37+blue*edge);
    color+=.067*edge*edge*blue+.059*light*pow(max(0.,dot(N,normalize(vec3(-.84,.5,-.3*V.z)))),4.);
    color+=hair*.072*vec3(1.,.72,.47)*pow(1.-abs(dot(N,normalize(key+V))-.5),5.);
    color*=.76+.24*smoothstep(.0,.21,local.y);
    color=mix(color,haze,1.-exp(-.0038*max(0.,length(vP-cameraPosition)-29.)));
    gl_FragColor=vec4(color,arrival);
  }`;
