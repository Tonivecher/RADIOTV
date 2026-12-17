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

// Two small fans of foil, carried aft by the slipstream. The phrase clock
// freezes with the scene. The wave of foil ends before the next cue.
function streamers() {
  const mesh = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { age: { value: 0 } },
      vertexShader: `
      uniform float age;
      varying vec3 color;
      float hash(float n){return fract(sin(n*72.41)*3125.73);}
      void main(){
        float id=float(gl_InstanceID)+1.;
        float side=mod(id,2.)*2.-1.;
        float k=hash(id),w=hash(id+15.);
        float t=max(0.,age-.19*hash(id+37.)-.16*side);
        float speed=1.-exp(-t*1.6);
        float angle=id+9.*t+2.*w;
        vec3 p=vec3(-16.9-(2.1+6.6*w)*speed-.38*t,
                     7.87+(3.1+2.7*k)*speed-t*(1.55+.7*hash(id+1.)),
                     3.48*side+(hash(id+8.)-.57)*7.33*speed+.34*sin(3.*t+id));
        float flutter=sin(angle+t*k*11.);
        float size=smoothstep(.0,.32,t)*(1.-smoothstep(3.21,4.35,t))*smoothstep(5.27,5.86,p.y);
        vec2 f=position.xy*vec2(.035,.104)*size*(1.+k*.174);
        p+=vec3(cos(angle)*f.x-sin(angle)*f.y,flutter*(sin(angle)*f.x+cos(angle)*f.y),cos(id+t*9.)*f.y);
        color=mix(vec3(1.,.73,.28),mix(vec3(.23,.96,1.),vec3(1.,.27,.46),step(.74,w)),step(.47,w))*(.6+.77*abs(flutter));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
      fragmentShader: `varying vec3 color;
      void main(){gl_FragColor=vec4(color,1.);}`,
    }),
    192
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
      const age = ((beat + 2) % 32) * 0.5;
      foil.visible = age < 4.64 && distance < 68;
      foil.material.uniforms.age.value = age;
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
