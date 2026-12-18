import * as T from 'three';
import { buildLandmarks, skylineHeight } from './landmarks.js';

// Raw atlas channels: diffuse wall, specular glass, room lighting.
// Sampling a mip chain avoids flicker as individual floors go below one pixel.
function facadeAtlas(random) {
  const size = 2048,
    c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { alpha: false });
  const rect = (x, y, w, h, r, b = 0, e = 0) => {
    g.fillStyle = 'rgb(' + Math.floor(r) + ',' + Math.floor(b) + ',' + Math.floor(e) + ')';
    g.fillRect(x, y, w, h);
  };
  for (let k = 0; k < 16; k++) {
    const style = k % 4;
    g.save();
    g.translate((k % 4) * 512, Math.floor(k / 4) * 512);
    rect(0, 0, 512, 512, 132);
    const step = style === 0 ? 32 : 16;
    const office = style === 1 || style === 2;
    for (let i = 0; i < 512; i += 16) {
      const hall = random(),
        floor = office && hall < 0.13;
      const lights = (office ? 0.18 : 0.14) * (0.4 + random() * 1.25);
      for (let j = 0; j < 512; j += step) {
        const light = floor ? random() < 0.86 : random() < lights;
        const bright = light ? 93 + random() * 155 : 0;
        const recess = style === 3 && j % 96 === 0;
        const a = office ? 1 : style === 3 ? 3 : 5;
        let x = j + a,
          y = i + (office ? 1 : 3),
          w = step - 2 * a,
          h = office ? 13 : 10;
        if (!recess) {
          rect(j, i, step, 16, 100 + random() * 70);
          rect(j, i, step, 1, 69);
          if (style === 3) rect(j, i, 2, 16, 220);
          if (style === 0 && i % 48 === 0) rect(j, i + 14, step, 2, 215);
        } else rect(j, i, step, 16, 42);
        const reflection = 125 + random() * 124;
        rect(x - 1, y - 1, w + 1, h + 1, 19);
        rect(x, y, w, h, 7, reflection, bright);
        rect(x, y, w, 2, 9, reflection * 0.91, bright * 1.14);
        if (office || style === 0) {
          rect(x, y + h - 3, w, 3, 14, reflection * 0.8, bright * 0.4);
          rect(x + Math.floor(w * 0.5), y, 1, h, 65);
        }
        if (light) {
          rect(x + Math.floor(random() * w * 0.42), y + h - 5, 3, 5, 21, 39, bright * 0.14);
          if (random() < 0.37) rect(x, y + 1, w, 3, 115, 55, bright * 0.13);
        }
        if (style === 2) rect(j, i + 14, step, 1, 145, 116);
      }
    }
    g.restore();
  }
  const texture = new T.CanvasTexture(c);
  texture.anisotropy = 4;
  return texture;
}

// The shore repeats in whole city blocks, never individual vertices. A single
// anchor keeps each facade, its roof fixtures and lights together at the seam.
const bankProjection = `
attribute float station;
uniform float time,bank,distant;
float atSeam(float x){
  return smoothstep(655.,822.,abs(x-position.x+station-cameraPosition.x));
}
float onBank(vec4 data){
  if(data.w!=0.)return cameraPosition.x+mod(time*data.w+data.z+122.-bank,1664.)-832.;
  if(station< -15000.)return cameraPosition.x;
  if(station< -5000.)return cameraPosition.x-distant;
  return cameraPosition.x+mod(station-bank+832.,1664.)-832.-station;
}`;
const vertex = `
attribute vec4 info;
attribute vec3 tone;
varying vec3 vWorld,vFace,vTone;
varying vec4 vInfo;
varying vec2 vUV;
${bankProjection}
void main(){
  vec3 p=position;
  p.x+=onBank(info);
  vWorld=p;
  vFace=normal;
  vInfo=info;
  // Lose the silhouette in the distance before a whole lot wraps to the
  // other end of the river. Use the same bank offset in the mirror pass.
  if(info.x>2.5)vInfo.w=atSeam(p.x);
  vUV=uv;
  vTone=tone;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const fragment = `
uniform sampler2D facades;
uniform vec3 sun, warm, haze, zenith;
uniform float night,bank,lamps;
varying vec3 vWorld,vFace,vTone;
varying vec4 vInfo;
varying vec2 vUV;
void main(){
  vec3 toCam=cameraPosition-vWorld;
  float d=length(toCam);
  vec3 v=toCam/d;
  vec3 n=normalize(vFace);
  float side=max(0.,dot(n,sun));
  float lit=.45+.12*n.y+.19*n.x;
  vec3 sky=zenith*.35+vec3(.13,.16,.20);
  vec3 base=vTone*(sky*lit + warm*(.51-.22*night)*side);
  float alt=smoothstep(-6.,46.,vWorld.y);
  float directSun=pow(max(0.,dot(-v,sun)),8.);
  float backlight=pow(max(0.,dot(reflect(-v,n),sun)),28.);
  vec3 hazeColor=mix(haze*vec3(.75,.81,.94),haze,directSun*.82);
  float air=1.-exp(-.00092*max(0.,d-105.)*(1.15-.27*alt));
  if(vInfo.x>2.5){
    // Pale stone, brick and iron pick up diffuse sky on the shaded bank.
    // Floodlights follow the same twilight envelope as the quay.
    if(vInfo.w>0.){
      float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
      if(grain<vInfo.w)discard;
    }
    float flood=vInfo.y*lamps;
    base=vTone*(sky*(.81+.24*n.y+.27*n.x)+warm*side*.68+vec3(.16,.15,.13));
    base+=vTone*vec3(1.,.79,.54)*flood*(.84+.16*n.x);
    if(vInfo.z<0.){
      // Mortar courses resolve only in a close shot.
      float line=abs(fract(vWorld.y*1.6)-.5);
      base*=1.-.19*smoothstep(.35,.5,line)*(1.-smoothstep(.15,.55,fwidth(vWorld.y)));
    }else if(vInfo.z>0.){
      vec3 tiles=texture2D(facades,vUV).rgb;
      vec3 glass=mix(sky,hazeColor,.33+.21*n.x+.24*alt);
      glass+=warm*(.62*backlight+.035)*(1.-night);
      glass*=.82+.24*n.x+.18*alt;
      glass+=vInfo.z*vec3(.014,.032,.056)*(1.-night);
      base=mix(base*(.52+.67*tiles.r),glass*(.49+.43*vInfo.z),tiles.g);
      base+=tiles.b*vec3(.92,.8,.63)*(.07+.73*lamps);
    }
  }else if(vInfo.x>1.5){
    float rim=max(0.,dot(n,sun));
    base=vec3(.041,.062,.07)+vTone*(.16+.21*rim+.16*n.y);
  }else if(vInfo.x>.5){
    vec3 tiles=texture2D(facades,vUV).rgb;
    float glass=vInfo.y;
    float fresnel=pow(1.-clamp(dot(n,v),0.,1.),2.);
    vec3 coolSky=mix(sky,vec3(.32,.44,.55),.45-.36*night);
    vec3 spec=mix(coolSky,hazeColor,.17+.5*alt+.19*n.x);
    spec+=vec3(.04,.081,.13)*glass*(1.-n.x);
    float bands=.42+.055*sin(vWorld.y*.36+vInfo.z*18.)+.31*alt+.23*n.x;
    vec3 reflected=spec*(bands+.31*fresnel+.35*backlight);
    reflected+=warm*.43*backlight*(1.-.7*night);
    vec3 opaque=base*(.4+tiles.r*1.26);
    vec3 glazing=reflected*mix(.49,.97,glass);
    base=mix(opaque,glazing,tiles.g*.94);
    base*=.56+.44*smoothstep(-6.,17.,vWorld.y);
    base+=warm*(.06+.07*n.x)*glass*smoothstep(.72,1.,vInfo.z)*(.3+.7*alt)*(1.-night);
    vec3 interior=mix(vec3(1.,.68,.37),vec3(.86,.95,1.),float(vInfo.z>.69));
    // The buildings light up at slightly different levels of twilight.
    float lightOn=smoothstep(.04+vInfo.z*.41,.65+vInfo.z*.32,lamps);
    base+=interior*tiles.b*(.113+.81*lightOn+night*.54);
  }else if(vInfo.x<-.5){
    base=vTone;
  }else{
    base+=vTone*.062;
    if(vWorld.y< -5.8&&abs(abs(vWorld.z)-170.)<1.){
      // Downlights catch the seams in the stone quay wall.
      vec2 delta=vec2(mod(vWorld.x-cameraPosition.x+bank+742.,26.)-13.,vWorld.y+6.53);
      float ledge=smoothstep(.0,.45,-vWorld.y-5.8);
      float pool=exp(-dot(delta,delta*vec2(.078,.42)));
      base*=.63+.18*step(.14,fract(vWorld.y*1.65))+.12*step(.11,fract((vWorld.x-cameraPosition.x+bank)*.5));
      base+=lamps*pool*ledge*vec3(.3,.18,.076);
    }
  }
  base=mix(base,hazeColor,air*.95);
  gl_FragColor=vec4(base,1.);
}`;

const lightVertex = `
  attribute vec4 info;
  attribute vec3 tone;
  varying vec3 vLight;
  ${bankProjection}
  uniform float night,lamps;
  uniform float focal;
  void main(){
    vec3 p=position;
    p.x+=onBank(info);
    vec4 projected=projectionMatrix*viewMatrix*vec4(p,1.);
    float d=max(50.,projected.w);
    float span=info.x*focal/d;
    gl_PointSize=clamp(span,3.,42.);
    gl_Position=projected;
    vLight=tone*clamp(span/3.,.14,1.)*exp(-d*.00069)*(.12+.76*lamps+.42*night);
    if(info.y>0.)vLight*=1.-atSeam(p.x);
  }`;
const lightFragment = `
varying vec3 vLight;
void main(){
  vec2 q=gl_PointCoord*2.-1.;
  float r=dot(q,q);
  float a=exp(-r*72.)*1.37+exp(-r*7.)*.29+exp(-r*3.)*.075;
  gl_FragColor=vec4(vLight,min(a,1.));
}`;

export function createCity(scene, light) {
  let seed = 84651;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const range = (a, b) => a + (b - a) * random();
  const base = -5.84;
  const bronze = [0.71, 0.56, 0.45],
    slate = [0.36, 0.41, 0.49],
    dark = [0.14, 0.175, 0.205],
    gray = [0.56, 0.54, 0.56];
  const amber = [1, 0.64, 0.27],
    white = [0.87, 0.94, 1],
    red = [1, 0.15, 0.046];
  const pos = [],
    norm = [],
    uv = [],
    tone = [],
    info = [],
    indices = [],
    lp = [],
    lt = [],
    li = [];
  const stations = [],
    lightStations = [];
  function anchor(x = -10000) {
    while (stations.length < pos.length / 3) stations.push(x);
    while (lightStations.length < lp.length / 3) lightStations.push(x);
  }
  const facades = facadeAtlas(random);
  const uniforms = { ...light, facades: { value: facades }, focal: { value: 940 } };
  const lamp = (x, y, z, diameter, c = amber, phase = 0, speed = 0, landmark = 0) => {
    lp.push(x, y, z);
    lt.push(...c);
    li.push(diameter, landmark, phase, speed);
  };
  const wall = (x0, z0, x1, z1, y, h, c, style = -1, phase = 0, speed = 0) => {
    const start = pos.length / 3,
      dx = x1 - x0,
      dz = z1 - z0,
      w = Math.hypot(dx, dz);
    const tiles = style >= 0;
    const tile = tiles ? style + 4 * Math.floor(random() * 4) : 0;
    const ww = Math.min(501, w * (style === 0 ? 5.4 : 5.1)),
      hh = Math.min(501, Math.round(h / 3.6) * 16);
    const u = ((tile % 4) * 512 + 5 + Math.floor(random() * (502 - ww))) / 2048;
    const v =
      (Math.floor(tile / 4) * 512 + 5 + Math.floor((random() * (502 - hh)) / 16) * 16) / 2048;
    const glass = style === 1 || style === 2 ? 0.95 : 0.33;
    const k = tiles ? random() : phase;
    pos.push(x0, y, z0, x1, y, z1, x1, y + h, z1, x0, y + h, z0);
    for (let n = 0; n < 4; n++) {
      norm.push(-dz / w, 0, dx / w);
      tone.push(...c);
      info.push(tiles ? 1 : style + 1, glass, k, speed);
    }
    uv.push(u, v, u + ww / 2048, v, u + ww / 2048, v + hh / 2048, u, v + hh / 2048);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  };
  function block(x, y, z, w, h, d, c, style = -1, phase = 0, speed = 0) {
    // The camera can look back along either bank.
    wall(x - w / 2, z + d / 2, x + w / 2, z + d / 2, y, h, c, style, phase, speed);
    wall(x + w / 2, z + d / 2, x + w / 2, z - d / 2, y, h, c, style, phase, speed);
    wall(x - w / 2, z - d / 2, x - w / 2, z + d / 2, y, h, c, style, phase, speed);
    if (z > 0) wall(x + w / 2, z - d / 2, x - w / 2, z - d / 2, y, h, c, style, phase, speed);
    if (y + h > 7) return;
    const start = pos.length / 3;
    pos.push(
      x - w / 2,
      y + h,
      z + d / 2,
      x + w / 2,
      y + h,
      z + d / 2,
      x + w / 2,
      y + h,
      z - d / 2,
      x - w / 2,
      y + h,
      z - d / 2
    );
    for (let i = 0; i < 4; i++) {
      norm.push(0, 1, 0);
      tone.push(...c);
      info.push(0, 0, phase, speed);
      uv.push(0, 0);
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  function prism(x, y, z, r, h, sides, c, style = -1, angle = 0.28) {
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides + angle,
        b = ((i + 1) * Math.PI * 2) / sides + angle;
      wall(
        x + r * Math.cos(b),
        z + r * Math.sin(b),
        x + r * Math.cos(a),
        z + r * Math.sin(a),
        y,
        h,
        c,
        style
      );
    }
  }

  function district(x, z, w, h, d, repeat = false) {
    if (repeat) {
      h = skylineHeight(x, z, w, h, d);
      if (!h) return;
    }
    const c = [bronze, gray, slate, [0.67, 0.53, 0.42], [0.37, 0.35, 0.37]][
      Math.floor(random() * 5)
    ];
    const style = Math.floor(random() * 4);
    block(x, base, z, w, h, d, c, style);
    if (random() < 0.74) {
      block(x, base + h, z, w * 0.73, range(0.85, 3.8), d * 0.68, slate);
      if (random() < 0.5)
        block(x + w * 0.12, base + h + 1, z, w * 0.14, range(1.6, 4.6), d * 0.34, dark);
    }
    if (random() < 0.25) block(x + w * 0.33, base + h, z, 0.31, range(4, 11.5), 0.36, slate);
    if (random() < 0.29) block(x, base + h - 0.35, z, w + 0.6, 0.53, d + 0.5, gray);
    anchor(repeat ? x : undefined);
  }
  // Successive districts, with a bend at the far end of the river.
  for (let row = 0; row < 3; row++) {
    const r = 2240 - row * 450;
    for (let a = -1.52; a < 2.82; a += range(0.015, 0.029)) {
      let d = r + range(-92, 112);
      const high = 0.62 + 0.24 * Math.cos(9 * a) + 0.14 * Math.sin(16 * a);
      district(
        -d * Math.cos(a),
        -d * Math.sin(a),
        range(28, 66),
        range(34, 98) * high + 17,
        range(30, 60)
      );
    }
  }
  for (let row = 0; row < 6; row++) {
    const r = 730 + row * 79;
    for (let a = -1.36; a < 0.28; a += range(0.036, 0.073)) {
      const radius = r + range(-14, 38);
      district(
        -Math.cos(a) * radius,
        -Math.sin(a) * radius,
        range(27, 52),
        range(13, 52) + row * 4,
        range(20, 46)
      );
    }
    for (let x = -765; x < 899;) {
      const w = range(16, 54),
        z = -213 - row * 84 - range(0, 39);
      const h = 7 + row * 4 + range(3, 14 + row * 5.25);
      district(x, z, w, h, range(17, 34), true);
      x += w + range(2, 25);
    }
  }

  // Distant offices on the bend use parallax instead of the repeating bank.
  prism(-891, base, 113, 19.8, 82, 8, gray, 1);
  prism(-891, base + 82, 113, 20.2, 2.1, 8, slate);
  lamp(-891, base + 85, 113, 4.9, red);
  anchor();
  district(-861, 61, 44, 71, 37);

  // Append flat-shaded panels to the existing mesh. Both the main and
  // mirrored cameras see the same geometry, including the open arcades.
  const normal = new T.Vector3(),
    edge = new T.Vector3(),
    origin = new T.Vector3();
  function face([r, g, b, flood, glass = 0], ...points) {
    const start = pos.length / 3;
    origin.fromArray(points[0]);
    edge.fromArray(points[1]).sub(origin);
    normal.fromArray(points[2]).sub(origin);
    normal.crossVectors(edge, normal).normalize();
    const width = Math.min(484, edge.length() * (glass > 0.5 ? 19 : 14));
    const offset = Math.floor(Math.abs(origin.x * 17 + origin.z * 41) % (490 - width));
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      pos.push(...p);
      norm.push(normal.x, normal.y, normal.z);
      tone.push(r, g, b);
      info.push(3, flood, glass, 0);
      // One office tile, with floors aligned across adjacent stepped wings.
      uv.push(
        (522 + offset + (i === 1 || i === 2 ? width : 0)) / 2048,
        (520 + (p[1] - base) * 4.2) / 2048
      );
    }
    indices.push(start, start + 1, start + 2);
    if (points.length === 4) indices.push(start, start + 2, start + 3);
  }
  buildLandmarks({
    base,
    face,
    anchor,
    lamp: (x, y, z, size, color) => lamp(x, y, z, size, color, 0, 0, 1),
  });

  // Embankment, coping, service wall, access lights and waterside road.
  const quay = -170;
  block(-165, -19, quay - 128, 2190, 13.16, 256, slate);
  block(-165, -6.27, quay, 2190, 0.48, 0.58, gray);
  block(-165, -8.28, quay, 2190, 0.39, 0.39, dark);
  block(-165, -6.1, quay - 12, 2190, 0.38, 12.2, dark);
  anchor(-20000);
  block(-997, -19, 70, 485, 13.16, 540, slate);
  anchor();
  for (let x = -751; x < 913; x += 13) {
    block(x, -9.6, quay + 0.28, 0.57, 3.71, 0.55, dark);
    if (random() > 0.57) block(x, -6.16, quay + 0.16, 3.4, 0.28, 0.63, bronze);
    anchor(x);
  }
  for (let x = -729; x < 935; x += 26) {
    block(x, -5.8, quay - 1, 0.157, 6.1, 0.157, dark);
    block(x + 0.57, 0.23, quay - 1, 1.21, 0.19, 0.25, gray);
    lamp(x + 1.15, 0.22, quay - 0.85, 4.33, random() < 0.87 ? [1, 0.7, 0.39] : white);
    lamp(x, -6.42, quay + 0.44, 2.82, [1, 0.72, 0.44]);
    if (random() < 0.31) {
      block(x, base, quay - 18, 3.7, 2.71, 2.2, slate);
      block(x, base + 2.72, quay - 18, 4.6, 0.33, 3.4, dark);
    }
    anchor(x);
  }
  for (let i = 0; i < 54; i++) {
    const s = i % 2 ? 1 : -1,
      z = quay - 10 + 2 * s,
      phase = range(0, 1420),
      speed = s * (i % 3 ? 14 : 11),
      cx = 8;
    const car = [gray, slate, dark, bronze][i % 4];
    block(cx, -5.7, z, 4.33, 0.82, 1.92, car, -1, phase, speed);
    block(cx, -4.88, z, 2.8, 0.66, 1.62, slate, -1, phase, speed);
    lamp(cx + s * 2.18, -5.01, z + 0.78, 2.85, white, phase, speed);
    lamp(cx - s * 2.18, -5.01, z + 0.78, 2.25, red, phase, speed);
  }
  // Three low river launches, each following its own lane.
  // Match these positions to the small displacement wakes in river.js.
  for (const [phase, speed, z] of [
    [497, 5.4, -95],
    [858, -4.7, -68],
    [256, 6.2, -114],
  ]) {
    const sign = Math.sign(speed);
    function hull(x, y, dz, w, h, d, c, lit = false) {
      block(sign * x, y, z + dz, w, h, d, c, lit ? -2 : -1, phase, speed);
    }
    const deck = [0.93, 0.89, 0.76],
      waterline = [0.73, 0.27, 0.12];
    hull(-0.6, -9.69, 0, 14.4, 1.17, 4.46, slate);
    hull(-0.6, -9.41, 0, 14.5, 0.34, 4.49, waterline);
    for (let i = 0; i < 6; i++)
      hull(6.75 + i * 0.38, -9.52 + 0.08 * i, 0, 0.481, 1.08 - 0.04 * i, 4.29 - i * 0.63, slate);
    hull(0, -8.6, 0, 15, 0.36, 4.64, deck);
    hull(-0.75, -8.31, 0, 10.6, 1.45, 3.98, deck);
    hull(-0.95, -7.77, 0, 10.47, 0.97, 4.02, dark);
    for (let i = 0; i < 9; i++) {
      if (i !== 5)
        hull(-5.46 + i * 1.12, -7.69, 2.025, 0.94, 0.64, 0.04, [0.94, 0.704, 0.42], true);
      hull(-5.99 + i * 1.12, -7.77, 2.045, 0.061, 1, 0.08, gray);
    }
    hull(-1, -6.91, 0, 11.06, 0.27, 4.61, deck);
    hull(2.44, -6.66, 0, 3.47, 1.12, 3.13, gray);
    hull(2.5, -6.28, 0, 3.64, 0.74, 3.21, dark);
    hull(2.45, -5.57, 0, 3.99, 0.18, 3.69, deck);
    hull(2.19, -5.43, 0, 0.13, 1.85, 0.13, bronze);
    hull(-4.44, -6.7, 0, 1.21, 0.95, 1.73, slate);
    lamp(sign * 2.19, -3.56, z, 3.83, white, phase, speed);
    lamp(sign * 7.7, -8.2, z, 3.05, white, phase, speed);
    lamp(sign * -7.8, -8.41, z + 1.97, 2.71, red, phase, speed);
  }
  anchor();
  // The waterfront trees face the centre of the river bend.
  for (let x = -753; x < 911; x += range(4, 16)) {
    const z = quay - range(20, 29),
      h = range(4.2, 9.3),
      c = [0.145, 0.24 + random() * 0.14, 0.16];
    block(x, base, z, 0.47, h * 0.5, 0.47, dark);
    for (let i = 0; i < 6; i++) {
      const tx = x + range(-0.16, 0.16) * h,
        ty = base + h * range(0.48, 0.75),
        r = h * range(0.17, 0.33);
      const k = pos.length / 3;
      const tilt = 0.62,
        s = Math.sin(tilt),
        co = Math.cos(tilt);
      for (let j = 0; j <= 13; j++) {
        const a = j * 0.48332195,
          d = r * range(0.64, 1.26);
        pos.push(tx + d * Math.cos(a) * co, ty + d * Math.sin(a), z - d * Math.cos(a) * s);
        norm.push(Math.cos(a) * 0.37, Math.sin(a) * 0.55, 0.61);
        uv.push(0, 0);
        tone.push(...c);
        info.push(2, 0, 0, 0);
        if (j > 1) indices.push(k, k + j - 1, k + j);
      }
    }
    anchor(x);
  }
  // Ferry landings and service ladders along the shore.
  for (let i = 0; i < 10; i++) {
    const x = -690 + i * 166.4;
    block(x, -9.62, quay + 3.3, 36, 0.94, 6.6, dark);
    block(x, -8.7, quay + 3.3, 36, 0.15, 6.83, gray);
    for (let j = -2; j < 3; j++) {
      block(x + j * 8, -9.71, quay + 6.87, 0.55, 2.1, 0.54, slate);
      if (Math.abs(j) === 2) lamp(x + 8 * j, -7.42, quay + 6.87, 2.1, [0.71, 0.89, 1]);
    }
    anchor(x);
  }
  // The return along the north shore opens onto a denser skyline with
  // an illuminated ferry quay. Share the original atlas and draw calls.
  block(0, -19, 298, 1870, 13.16, 256, slate);
  block(0, -6.27, 170, 1870, 0.48, 0.58, gray);
  block(0, -8.28, 170, 1870, 0.39, 0.39, dark);
  anchor(-20000);
  for (let x = -819; x < 845; x += 26) {
    block(x, base, 171, 0.16, 6.1, 0.16, dark);
    block(x, 0.22, 170.6, 0.22, 0.14, 1.24, gray);
    lamp(x, 0.16, 169.92, 3.9, white);
    lamp(x, -6.42, 169.57, 3.4, amber);
    block(x, -9.6, 169.62, 0.46, 3.62, 0.6, dark);
    anchor(x);
  }
  for (let row = 0; row < 5; row++) {
    for (let x = -810; x < 830;) {
      const w = range(18, 53);
      const skyline = 0.62 + 0.38 * Math.sin(x * 0.037 + row * 0.24);
      district(
        x,
        212 + row * 75 + range(0, 29),
        w,
        range(13, 25 + row * 15) * skyline + row * 4,
        range(16, 34),
        true
      );
      x += w + range(4, 23);
    }
  }
  for (let row = 0; row < 3; row++) {
    for (let a = -1.54; a < 1.55; a += range(0.034, 0.058)) {
      const r = 980 + row * 172 + range(-52, 48);
      district(
        r * Math.cos(a),
        r * Math.sin(a),
        range(32, 57),
        range(18, 78) * (0.75 + 0.23 * Math.cos(a * 14)),
        range(24, 49)
      );
    }
  }
  block(1050, -20, 0, 400, 14.16, 660, slate);
  anchor();
  const geo = new T.BufferGeometry(),
    pts = new T.BufferGeometry();
  const attr = (geo, name, data, count) =>
    geo.setAttribute(name, new T.Float32BufferAttribute(data, count));
  attr(geo, 'station', stations, 1);
  attr(pts, 'station', lightStations, 1);
  attr(geo, 'position', pos, 3);
  attr(geo, 'normal', norm, 3);
  attr(geo, 'uv', uv, 2);
  attr(geo, 'tone', tone, 3);
  attr(geo, 'info', info, 4);
  geo.setIndex(indices);
  attr(pts, 'position', lp, 3);
  attr(pts, 'tone', lt, 3);
  attr(pts, 'info', li, 4);
  const city = new T.Mesh(
    geo,
    new T.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms })
  );
  const lamps = new T.Points(
    pts,
    new T.ShaderMaterial({
      vertexShader: lightVertex,
      fragmentShader: lightFragment,
      uniforms,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
  );
  city.frustumCulled = lamps.frustumCulled = false;
  scene.add(city, lamps);
  return {
    update(camera) {
      uniforms.focal.value = (900 * camera.projectionMatrix.elements[5]) / 2;
    },
    dispose() {
      scene.remove(city, lamps);
      geo.dispose();
      pts.dispose();
      facades.dispose();
      city.material.dispose();
      lamps.material.dispose();
    },
  };
}
