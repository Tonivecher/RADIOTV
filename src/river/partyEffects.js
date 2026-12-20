import * as T from 'three';
import { Batch } from './coach.js';

// A single draw for the whole bar. The glass centre is also the grip point.
function highballs(count) {
  const b = new Batch();
  const cylinder = new T.CylinderGeometry(1, 1, 1, 18),
    glass = new T.CylinderGeometry(0.051, 0.039, 0.159, 18);
  const lip = new T.TorusGeometry(0.051, 0.003, 6, 24);
  b.add(glass, 0, 0.001, 0, 1, 1, 1, 0xffffff, 1);
  b.add(cylinder, 0, -0.083, 0, 0.041, 0.013, 0.041, 0xc3e6ee);
  b.add(lip, 0, 0.085, 0, 1, 1, 1, 0xecffff, 0, [Math.PI * 0.5, 0, 0]);
  for (let i = 0; i < 3; i++) {
    const a = 2.1 * i;
    b.box(
      0.023 * Math.cos(a),
      0.072 + 0.005 * i,
      0.023 * Math.sin(a),
      0.034,
      0.037,
      0.034,
      0xe0f3ff,
      0,
      [a, 0.57, a * 0.2]
    );
  }
  // Citrus wheel, pulp, mint and the tilted straw ending at (0,.207,-.063).
  b.add(cylinder, 0.041, 0.098, 0.019, 0.036, 0.009, 0.036, 0x88cd31, 0, [1.34, 0.4, 0]);
  b.add(cylinder, 0.041, 0.098, 0.019, 0.029, 0.012, 0.029, 0xe5f96b, 0, [1.34, 0.4, 0]);
  b.add(cylinder, -0.021, 0.096, 0.033, 0.014, 0.006, 0.034, 0x36b477, 0, [1.19, 0.67, 0]);
  b.add(cylinder, 0, 0.117, -0.032, 0.0047, 0.19, 0.0047, 0xffdac0, 0, [-0.332, 0, 0]);
  cylinder.dispose();
  glass.dispose();
  lip.dispose();
  const mesh = new T.InstancedMesh(
    b.geometry(),
    new T.ShaderMaterial({
      vertexShader: `
    attribute float kind;
    attribute vec3 base;
    varying vec3 color;
    void main(){
      vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);
      vec3 n=normalize(mat3(modelMatrix*instanceMatrix)*normal);
      vec3 v=normalize(cameraPosition-p.xyz);
      vec3 c=base;
      if(kind>.5){
        float id=mod(float(gl_InstanceID),3.);
        vec3 juice=id<1.?vec3(1.,.165,.038):id<2.?vec3(.035,.89,.76):vec3(1.,.08,.38);
        c=mix(juice,vec3(1.,.88,.41),smoothstep(-.037,.18,position.y));
      }
      float edge=pow(1.-abs(clamp(dot(n,v),-1.,1.)),2.);
      color=c*(.96+.36*n.y)+edge*vec3(.28,.39,.42)+.75*pow(max(0.,dot(n,normalize(vec3(.37,.99,.6)+v))),26.);
      gl_Position=projectionMatrix*viewMatrix*p;
    }`,
      fragmentShader: `varying vec3 color;
      void main(){gl_FragColor=vec4(color,1.);}`,
    }),
    count
  );
  mesh.name = 'Cocktails';
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const transform = new T.Matrix4();
  return {
    mesh,
    place(i, actor, point) {
      transform.makeTranslation(point.x, point.y, point.z).premultiply(actor.matrix);
      mesh.setMatrixAt(i, transform);
    },
  };
}

const foilDuration = 4.64;
const foilRange = 68;

// Two staggered fans of curled foil in the ship's local space.
function streamers() {
  const mesh = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1, 1, 6),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      forceSinglePass: true,
      uniforms: { age: { value: 0 }, rangeFade: { value: 0 } },
      vertexShader: `
      uniform float age;
      varying vec3 tint, foilNormal, toEye, toBar;
      varying float opacity, lampMix;
      float hash(float n) { return fract(sin(n*72.41)*3125.73); }
      void main() {
        float id = float(gl_InstanceID)+1.;
        float side = mod(id,2.)*2.-1.;
        float mass = hash(id), spread = hash(id+15.), dye = hash(id+64.);
        float delay = .21*hash(id+37.) + .12*(side+1.);
        float t = max(0., age-delay);
        float flight = t+0.095*(1.-exp(-7.*t))*(1.-side);
        float coast = 1.-exp(-flight*mix(1.76,1.44,mass));
        float gust = sin(2.3*t + id);
        vec3 centre = vec3(
          -16.9 - (2.1+6.6*spread)*coast - .38*flight,
          7.87 + (3.1+2.7*mass-.44*hash(id+74.))*coast - flight*(1.63+.69*hash(id+1.)),
          3.48*side + (hash(id+8.)-.57)*7.33*coast + (.38*gust+.19*sin(4.1*t))*coast
        );

        // Bend the centreline into an arc and twist its cross-section.
        float span = mix(.091,.146,mass);
        float bend = 1.65 + 1.3*spread + .38*sin(4.5*t+id);
        float phi = position.y*bend;
        float twist = .65+1.15*hash(id+24.);
        float skew = twist*position.y;
        vec3 across = vec3(cos(skew),0.,sin(skew));
        float w = position.x*mix(.023,.043,spread)*(1.-.52*pow(abs(2.*position.y),5.));
        vec3 strip = vec3(0.,sin(phi),1.-cos(phi))*span/bend + w*across;
        vec3 along = span*vec3(0.,cos(phi),sin(phi))
                   + w*twist*vec3(-sin(skew),0.,cos(skew));

        // A slower tumble for heavier strips, with two independent flutter axes.
        float roll = id + t*mix(8.4,3.2,mass) + .36*gust;
        float pitch = 2.*id + .7*sin(t*mix(5.8,2.1,mass)+id) + .38*t;
        float yaw = 3.*id + t*mix(-2.2,2.3,spread);
        float cr = cos(roll), sr = sin(roll), cp = cos(pitch), sp = sin(pitch);
        float cy = cos(yaw), sy = sin(yaw);
        vec3 axis = vec3(cy*cp,sy*cp,-sp);
        vec3 up = vec3(-sy,cy,0.);
        vec3 forward = cross(axis,up);
        mat3 tumble = mat3(axis,up*cr+forward*sr,forward*cr-up*sr);
        vec3 p = centre + tumble*strip;
        vec4 view = modelViewMatrix*vec4(p,1.);

        foilNormal = tumble*normalize(cross(across,along));
        toEye = transpose(mat3(modelViewMatrix))*(-view.xyz);
        toBar = vec3(-16.08,8.886,clamp(.64*p.z,-3.6,3.6))-p;
        lampMix = .5+.5*cos(p.z*2.18);
        tint = dye < .46 ? vec3(.90,.59,.22) :
          dye < .78 ? vec3(.21,.71,.76) : vec3(.87,.29,.43);
        opacity = smoothstep(0.,.18,t)
          * (1.-smoothstep(3.02+.31*mass,3.92+.20*mass,t))
          * smoothstep(5.67,6.42,centre.y)
          * smoothstep(1.65,3.8,-view.z);
        gl_Position = projectionMatrix*view;
      }
    `,
      fragmentShader: `
      uniform float rangeFade;
      varying vec3 tint, foilNormal, toEye, toBar;
      varying float opacity, lampMix;
      void main() {
        vec3 view = normalize(toEye);
        vec3 n = normalize(foilNormal);
        n *= dot(n,view) < 0. ? -1. : 1.;
        vec3 reflected = reflect(-view,n);
        float sky = smoothstep(-.29,.62,reflected.y);
        float softBox = pow(max(0.,dot(reflected,normalize(toBar))),7.);
        vec3 lamp = mix(vec3(.42,.77,1.),vec3(1.,.75,.41),lampMix);
        float grazing = 1.-max(0.,dot(n,view));
        vec3 metal = tint*mix(vec3(.43,.39,.36),vec3(.78,.87,.94),sky);
        metal += vec3(.10,.12,.14)*grazing*grazing;
        metal += mix(tint,lamp,.34)*softBox*.43;
        gl_FragColor = vec4(min(metal,vec3(.96)),opacity*rangeFade);
      }`,
    }),
    160
  );
  mesh.name = 'Stage foil';
  mesh.frustumCulled = false;
  return mesh;
}

export function partyEffects(group, count) {
  const drinks = highballs(count),
    foil = streamers();
  group.add(drinks.mesh, foil);
  return {
    place: drinks.place,
    update(beat, loaded, distance) {
      drinks.mesh.visible = loaded;
      if (loaded) drinks.mesh.instanceMatrix.needsUpdate = true;
      const age = T.MathUtils.euclideanModulo(beat + 2, 32) * 0.5;
      foil.visible = age > 0 && age < foilDuration && distance < foilRange;
      foil.material.uniforms.age.value = age;
      foil.material.uniforms.rangeFade.value = 1 - T.MathUtils.smoothstep(distance, 54, foilRange);
    },
    dispose() {
      for (const mesh of [drinks.mesh, foil]) {
        mesh.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
