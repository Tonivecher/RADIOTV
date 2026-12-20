import * as T from 'three';

export const linerBelowWater = [-1.4, -32.8, 37.5, 7.53, 3.8, 21];
export const linerAtWater = [0.17, -33.5, 39.6, 8.35, 3.5, 22];

// Clockwise in plan, from the port quarter around the stem.
export function linerPerimeter(a, b, r, corner, bow) {
  const p = [];
  function arc(x, z, rx, rz, start, n) {
    for (let j = 0; j <= n; j++) {
      const u = start + (j * Math.PI) / (2 * n);
      p.push([x + rx * Math.cos(u), z + rz * Math.sin(u)]);
    }
  }
  arc(a + corner, -r + corner, corner, corner, Math.PI, 7);
  arc(b - bow, 0, bow, r, -Math.PI / 2, 18);
  arc(b - bow, 0, bow, r, 0, 18);
  arc(a + corner, r - corner, corner, corner, Math.PI / 2, 7);
  p.splice(27, 1);
  return p;
}

export const trafficHullSize = [[46, 8.7], [28, 6.6]];
export const trafficLowerHull = { lengthInset: 0.12, beamInset: 0.3, bottom: -1.2, depth: 1.56 };
const trafficRake = 0.19;
export const trafficSheer = (u) => 0.51 * Math.max(0, u) ** 4;

export function trafficHullPoint(x, z, half, depth, v) {
  return [
    x - trafficRake * depth * (1 - v) * (x / half),
    z * (0.95 + 0.05 * v),
  ];
}

export function trafficHullShape(length, beam) {
  const shape = new T.Shape();
  const half = length / 2, z = beam / 2;
  shape.moveTo(-half + 0.34, -z);
  shape.lineTo(half * 0.45, -z);
  shape.bezierCurveTo(half * 0.83, -z, half * 0.98, -z * 0.24, half, 0);
  shape.bezierCurveTo(half * 0.98, z * 0.24, half * 0.83, z, half * 0.45, z);
  shape.lineTo(-half + 0.34, z);
  shape.quadraticCurveTo(-half, z, -half, z * 0.84);
  shape.lineTo(-half, -z * 0.84);
  shape.quadraticCurveTo(-half, -z, -half + 0.34, -z);
  return shape;
}

export function shipWaterlines() {
  const lerp = T.MathUtils.lerp;
  const [lowY, ...low] = linerBelowWater;
  const [highY, ...high] = linerAtWater;
  const linerBottom = linerPerimeter(...low), linerTop = linerPerimeter(...high);
  const w = -lowY / (highY - lowY);
  const liner = linerBottom.map(([x, z], i) => [
    lerp(x, linerTop[i][0], w), lerp(z, linerTop[i][1], w),
  ]);
  const { lengthInset, beamInset, bottom, depth } = trafficLowerHull;
  const traffic = trafficHullSize.map(([length, beam]) => {
    const half = (length - lengthInset) / 2;
    return trafficHullShape(half * 2, beam - beamInset).getPoints(9).map(({ x, y }) =>
      trafficHullPoint(x, y, half, depth, (-bottom - trafficSheer(x / half)) / depth)
    );
  });
  return [...traffic, liner];
}

const texWidth = 256, hullRows = 64;
const decode = [-3, 10];
// [speed, bow lift, bow reach, foam]. The slower liner has a wide swell and
// two weak propeller races. The launch has a steeper bow and a single jet.
const profiles = [
  [6.15, 0.25, 10.1, 0.81],
  [7.3, 0.31, 6.3, 0.94],
  [2.41, 0.19, 19.4, 0.76],
];
const waterlines = shipWaterlines();
const bounds = waterlines.map((points) => {
  const xs = points.map(p => p[0]);
  const beam = Math.max(...points.map(p => Math.abs(p[1])));
  return [Math.min(...xs), Math.max(...xs), beam];
});
const margin = 7;

export function shipContourTexture() {
  // Distance and outward normal to the model's calm-water section. Sampling
  // the same contour at vertices and fragments keeps the crest on the hull.
  const bytes = new Uint8Array(texWidth * hullRows * waterlines.length * 4);
  const pack = (x) => Math.round(255 * Math.max(0, Math.min(1, x)));
  for (let h = 0; h < waterlines.length; h++) {
    const [aft, bow, beam] = bounds[h], points = waterlines[h];
    const sides = points.flatMap(([x, z], i) => {
      const [u, v] = points[(i + 1) % points.length];
      const dx = u - x, dz = v - z, len2 = dx * dx + dz * dz;
      return len2 > 1e-10 ? [{ x, z, dx, dz, len2 }] : [];
    });
    for (let j = 0; j < hullRows; j++) {
      const z = (j + 0.5) * (beam + margin) / hullRows;
      for (let i = 0; i < texWidth; i++) {
        const x = aft - margin + (i + 0.5) * (bow - aft + 2 * margin) / texWidth;
        let inside = false, best = Infinity, nx = 0, nz = 0;
        for (const edge of sides) {
          const ax = x - edge.x, az = z - edge.z;
          if ((az < 0) !== (az < edge.dz) && ax < edge.dx * az / edge.dz) inside = !inside;
          const t = Math.max(0, Math.min(1, (ax * edge.dx + az * edge.dz) / edge.len2));
          const ex = ax - t * edge.dx, ez = az - t * edge.dz;
          const d2 = ex * ex + ez * ez;
          if (d2 < best) {
            best = d2;
            nx = ex;
            nz = ez;
          }
        }
        const d = Math.sqrt(best) * (inside ? -1 : 1);
        const k = ((h * hullRows + j) * texWidth + i) * 4;
        bytes[k] = pack((d - decode[0]) / decode[1]);
        bytes[k + 1] = pack(0.5 + 0.5 * nx / (d || 1));
        bytes[k + 2] = pack(0.5 + 0.5 * nz / (d || 1));
        bytes[k + 3] = 255;
      }
    }
  }
  const texture = new T.DataTexture(bytes, texWidth, hullRows * waterlines.length);
  texture.name = 'Ship waterline contours';
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const glsl = (v) => Number.isInteger(v) ? v.toFixed(1) : v.toFixed(6);
export const shipSurface = `
  uniform vec4 ships[3];
  uniform sampler2D shipContours;
  const vec3 hullBounds[3]=vec3[3](${bounds.map(b => `vec3(${b.map(glsl)})`)});
  const vec4 hullProfiles[3]=vec4[3](${profiles.map(b => `vec4(${b.map(glsl)})`)});
  vec2 shipLocal(vec2 p,vec4 hull){
    return (p-hull.xy)*hull.z;
  }
  bool nearHull(vec2 q,vec3 hull){
    return q.x>hull.x-${glsl(margin)} && q.x<hull.y+${glsl(margin)} &&
      abs(q.y)<hull.z+${glsl(margin)};
  }
  vec3 hullContour(vec2 q,vec3 hull,int index){
    vec2 uv=vec2((q.x-hull.x+${glsl(margin)})/(hull.y-hull.x+${glsl(2 * margin)}),
      abs(q.y)/(hull.z+${glsl(margin)}));
    uv.y=(float(index)+clamp(uv.y,.5/${glsl(hullRows)},1.-.5/${glsl(hullRows)}))/3.;
    vec3 surface=texture2D(shipContours,uv).rgb;
    // The texture stores one side. Reflect the gradient around the keel.
    return vec3(surface.r*${glsl(decode[1])}+${glsl(decode[0])},
      surface.g*2.-1.,(surface.b*2.-1.)*(2.*smoothstep(-.2,.2,q.y)-1.));
  }
  float bowPressure(vec2 q,vec3 contour,vec3 hull,vec4 profile){
    float shoulder=smoothstep(hull.y-profile.z,hull.y-.8,q.x);
    return max(shoulder,.26*smoothstep(hull.x-1.,hull.x+4.,q.x))*
      (1.-.79*max(0.,-contour.y));
  }
  vec2 bowWave(vec2 q,vec3 contour,vec3 hull,vec4 profile){
    float d=contour.x;
    float pressure=bowPressure(q,contour,hull,profile);
    float phase=q.x*.8+q.y*.94-time*2.7;
    // Lift and release. The crest broadens towards the stem.
    float width=mix(.76,1.26,pressure);
    float u=(d-.52-.12*sin(phase))/width;
    float v=(d-2.46)/1.53;
    float crest=exp(-.65*u*u), trough=.31*exp(-.68*v*v);
    float strength=profile.y*pressure;
    float fade=1.-smoothstep(4.,6.,d);
    return strength*fade*vec2(crest-trough,-1.3*u*crest/width+1.36*v*trough/1.53);
  }
  float shipLift(vec2 p,float d){
    if(d>=115.)return 0.;
    float height=0.;
    for(int i=0;i<3;i++){
      vec4 ship=ships[i];
      vec2 q=shipLocal(p,ship);
      vec3 hull=hullBounds[i];
      if(ship.z!=0. && nearHull(q,hull)){
        vec3 contour=hullContour(q,hull,i);
        height+=bowWave(q,contour,hull,hullProfiles[i]).x;
      }
    }
    return height*(1.-smoothstep(57.,115.,d));
  }
`;

export const shipWash = `
  void shipWater(vec2 p,float d,vec3 fine,vec3 broad,
      inout vec2 ripple,out float shade,out float foam,out float churn){
    shade=foam=churn=0.;
    float view=1.-smoothstep(140.,440.,d);
    for(int i=0;i<3;i++){
      vec4 ship=ships[i];
      vec2 q=shipLocal(p,ship);
      vec3 hull=hullBounds[i];
      vec4 profile=hullProfiles[i];
      float aft=hull.x-q.x;
      float cross=abs(q.y);
      if(ship.z==0. || view<=0. || q.x>hull.y+7. || aft>151. || cross>49.)continue;
      if(nearHull(q,hull)){
        vec3 contour=hullContour(q,hull,i);
        float edge=contour.x, side=bowPressure(q,contour,hull,profile);
        float variation=sin(q.x*.68+q.y*1.2-time*2.4+broad.z*2.7);
        vec2 bow=bowWave(q,contour,hull,profile);
        float flow=exp(-1.06*abs(edge-2.1-.27*broad.z))*sin(edge*3.4+q.x*.47-time*2.05);
        ripple-=contour.yz*(bow.y*9.+.47*flow*side)*ship.z*view;
        shade+=.29*(1.-smoothstep(-.2,1.4,edge))*view;
        float scatter=smoothstep(-.22,.39,1.2*fine.z+.68*broad.z+.19*variation);
        float crest=.35+.44*side+.39*broad.z+.12*variation;
        float wash=1.-smoothstep(.08,.99+side*.51,abs(edge-crest-.35*fine.z));
        foam+=wash*(.19+.81*scatter)*profile.w*(.16+.75*side)*view;
        churn+=view*side*(.39*wash+.18*max(0.,flow));
      }
      if(aft< -1. || cross>hull.z+max(0.,aft)*.25+6.)continue;
      float age=max(0.,aft)/profile.x;
      float life=1.-smoothstep(i==2?14.:9.,i==2?33.:21.,age);
      if(life<=0.)continue;
      float born=smoothstep(-.8,2.4,aft);
      float drift=.71*sin(aft*.11+q.y*.12+time*.49)+broad.z*1.63;
      float lateral=q.y+drift*(.46+.039*aft);
      float widthGrowth=i==1?.093:.055;
      float wakeWidth=mix(hull.z*.43,hull.z*.7,smoothstep(0.,14.,aft))+widthGrowth*aft;
      float envelope=1.-smoothstep(.19,1.31,abs(lateral)/wakeWidth);
      if(i==2){
        float twin=abs(abs(lateral)-(3.15+.04*aft));
        envelope=max(envelope*.62,(1.-smoothstep(.1,2.15+.045*aft,twin))*.95);
      }
      // The x frequencies complete a whole number of periods in 3200 m.
      // The ship moves past the froth it leaves in the river.
      float stream=p.x*ship.z;
      vec2 uv=vec2(stream*.1475+time*.041,lateral*.192+float(i)*.27);
      float cells=layer(uv).z;
      float patches=layer(vec2(stream*.02375-time*.018,lateral*.078)+vec2(.17,time*.013)).z;
      float coverage=smoothstep(-.34,.29,patches+.3*broad.z);
      float grains=texture2D(ripples,vec2(stream*.0625+time*.034,lateral*.094)).a;
      float flakes=smoothstep(.035,.46,.74*cells+.43*fine.z+.86*(grains-.5));
      float bubbles=born*life*view*envelope;
      float fresh=1.-smoothstep(3.,16.,aft);
      float aeration=i==1?.87+.29*fresh:.77;
      churn+=bubbles*(.46+.33*coverage);
      foam+=bubbles*profile.w*(.075+aeration*flakes)*(.26+.74*coverage);
      float fan=cross-(hull.z*.68+max(0.,aft)*.195)-drift*.55;
      float train=exp(-abs(fan)/(.99+max(0.,aft)*.029))*sin(fan*2.2+aft*.415-time*1.28);
      ripple+=view*born*life*(vec2(-.30,sign(q.y))*train*.47+
        bubbles*vec2(cells*.29,patches*.43))*ship.z;
    }
  }
`;

export const wetHullPaint = `
  vec2 wetHull(vec3 local,float height,float stem,float scale){
    float bow=smoothstep(.55,1.,local.x/stem);
    float stream=sin(local.x*1.15+local.z*.82+time*2.3);
    float cross=sin(local.x*2.13-local.z*.61+time*1.57+stream*.7);
    float wash=(.085+.13*bow)*scale;
    float water=height-wash*(.8+.65*stream+.25*cross);
    float wet=1.-smoothstep(.055,mix(.68,1.06,bow)*scale,water);
    float reflection=(.5+.25*stream+.16*cross)*wet;
    return vec2(wet,reflection);
  }
`;
