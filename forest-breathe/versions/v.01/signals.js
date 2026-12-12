import * as THREE from './three/three.module.min.js';
import { COUNT, additive } from './woodland.js';

const random=Math.random;
const TAU=2*Math.PI;
const clamp=x=>Math.min(1,Math.max(0,x));

// Paths follow the roots, bark, and individual sprays of leaves. Every note
// chooses another branch and has its own travel time, colour and persistence.
const clearings=[
  [
    [[.14,.20],[.21,.31],[.228,.51],[.249,.74],[.38,.85]],
    [[.27,.58],[.34,.55],[.407,.49],[.48,.51],[.535,.47]],
    [[.383,.757],[.447,.813],[.50,.87],[.574,.82]],
    [[.54,.18],[.633,.251],[.68,.40],[.70,.62],[.765,.754]],
    [[.61,.27],[.72,.263],[.81,.327],[.90,.30]],
    [[.32,.214],[.403,.31],[.49,.284],[.535,.34]],
    [[.79,.57],[.82,.72],[.89,.74],[.945,.83]],
  ],
  [
    [[.12,.44],[.16,.56],[.16,.72],[.19,.85]],
    [[.30,.38],[.298,.56],[.336,.657],[.363,.744],[.396,.79]],
    [[.05,.25],[.14,.304],[.234,.364],[.323,.42],[.45,.49]],
    [[.43,.49],[.51,.521],[.63,.58],[.743,.626]],
    [[.43,.265],[.533,.245],[.582,.18],[.671,.24]],
    [[.666,.288],[.71,.36],[.798,.47],[.831,.68],[.85,.81]],
  ],
  [
    [[.5,.13],[.501,.32],[.483,.46],[.51,.62],[.49,.80]],
    [[.245,.31],[.329,.441],[.39,.485],[.46,.585],[.58,.649]],
    [[.645,.31],[.539,.428],[.47,.48],[.362,.64]],
    [[.395,.73],[.482,.825],[.563,.73],[.69,.516]],
  ],
];
const palettes=[
  [[.22,.82,1],[1,.61,.21],[.54,.92,1],[1,.76,.38]],
  [[1,.22,.11],[1,.52,.23],[.42,.43,1],[1,.42,.32]],
  [[.21,1,.72],[.86,1,.44],[.63,.75,1],[.12,.83,1]],
  [[.34,.67,1],[.73,.42,1],[1,.41,.32],[.49,1,.89]],
];

function buffer(capacity,points,u) {
  const geometry=new THREE.BufferGeometry();
  for(const name of ['position','ink']) geometry.setAttribute(name,
    new THREE.BufferAttribute(new Float32Array(capacity*3),3).setUsage(THREE.DynamicDrawUsage));
  const material=new THREE.ShaderMaterial({uniforms:u,...additive,
    vertexShader:`
      uniform float size;
      attribute vec3 ink;
      varying vec3 c;
      void main(){
        c=ink;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=4.2*size;
      }`,
    fragmentShader:`varying vec3 c;
      void main(){
        float v=${points?'exp(-18.*dot(gl_PointCoord-.5,gl_PointCoord-.5))':'1.'};
        gl_FragColor=vec4(c*v,1.);
      }`
  });
  const object=points?new THREE.Points(geometry,material):new THREE.LineSegments(geometry,material);
  object.frustumCulled=false;
  let i=0;
  return {
    object,
    put(p,c,energy){
      geometry.attributes.position.setXYZ(i,p.x,p.y,p.z);
      geometry.attributes.ink.setXYZ(i,c[0]*energy,c[1]*energy,c[2]*energy);
      i++;
    },
    flush(){
      geometry.setDrawRange(0,i);
      geometry.attributes.position.needsUpdate=geometry.attributes.ink.needsUpdate=true;
      i=0;
    }
  };
}

function pathAt(route,t){
  const x=clamp(t)*(route.length-1), j=Math.min(Math.floor(x),route.length-2);
  return route[j].map((value,k)=>value+(route[j+1][k]-value)*(x-j));
}

export function signals(scene,u,score) {
  const threads=buffer(4200,false,u), flecks=buffer(2300,true,u);
  scene.add(threads.object,flecks.object);
  const start=new THREE.Vector3(),end=start.clone(),point=start.clone();
  let events=[], next=0, seq=0, routes, view, palm, lastRoute;

  function strike(time,route,offset,colour,touched=false) {
    const origin=events.at(-1);
    const life=touched?5.8:5.4+random()*3.8;
    const event={
      route,offset,colour,time,life,touched,
      from:origin?[origin.x,origin.y]:null,
      energy:touched ? 1.31 : .78+.43*random(),
      direction:random()<.5?-1:1, seed:random()*TAU,
      twigs:Array.from({length:16},()=>[random()*TAU,.03+.112*random(),random()])
    };
    [event.x,event.y]=pathAt(route,offset);
    if(view.tree && !touched){
      event.x=.5+(event.x-.5)*u.treeScale.value;
      event.y=.5+(event.y-.5)*u.treeScale.value;
    }
    events.push(event);
    if(events.length>COUNT) events.shift();
    if(time>=0) score.signal(event.x,clamp(event.energy*.73));
  }

  function answer(time) {
    const palette=palettes[Math.floor(time/18)%palettes.length];
    const options=routes.map((_,i)=>i).filter(i=>i!==lastRoute);
    if(palm&&!view.tree){
      const centre=.5+.194*Math.sin(time*.103-1.4);
      options.sort((a,b)=>Math.abs(pathAt(routes[a],.46)[0]-centre)-Math.abs(pathAt(routes[b],.46)[0]-centre));
      options.length=2;
    }
    const idx=options[Math.floor(random()*options.length)];
    lastRoute=idx;
    const route=routes[idx];
    const bias=palm ? .46 : .36+random()*.37;
    strike(time,route,bias,palette[seq++%4]);
    next=time+1.08+random()*1.68+.62*Math.sin(.17*time);
  }

  function draw(event,t,idx) {
    const age=(t-event.time)/event.life;
    const {route,offset,direction,colour:c,seed,from,touched}=event;
    const travel=touched ? age : age*(.59+.19*Math.sin(seed))*direction;
    let [x,y]=pathAt(route,offset+travel);
    x+=.002*Math.sin(seed+t*2.4);
    y+=.003*Math.cos(seed+t*1.7);
    if(view.tree && !touched){
      x=.5+(x-.5)*u.treeScale.value;
      y=.5+(y-.5)*u.treeScale.value;
    }
    event.x=x; event.y=y;
    const rise=clamp(age*(touched?19:6.2));
    const energy=event.energy*rise*rise*(3-2*rise)*clamp((1-age)*1.8)**2*(.89+.11*Math.sin(seed+t*2.7));
    const depth=view.read(x,y);
    const dt=t-(event.last??t);
    event.last=t;
    event.depth=THREE.MathUtils.lerp(event.depth??depth,depth,1-Math.exp(-dt*18));
    u.source.value[idx].set(x,y,event.depth,energy);
    u.tint.value[idx].set(...c,age);
    view.project(x,y,end,.072,event.depth);

    // Transmit a bright tip along a pair of filaments between two sources.
    if(from && age<.62){
      view.project(...from,start,.09);
      const progress=age/.62;
      for(let k=0;k<2;k++){
        const bend=(.22+.23*Math.sin(seed))*(1-k*.36);
        for(let i=0;i<108;i++){
          const v=i/108;
          const head=progress*1.86-k*.08;
          const pulse=clamp((head-v)*4.)*clamp(1.-(head-v)*1.08);
          if(!pulse || (k && i%3===0))continue;
          const a=pulse*energy*(k ? .35 : .77);
          for(const f of [v,v+1/108]){
            point.lerpVectors(start,end,f);
            const curve=4.*f*(1-f);
            point.y+=curve*bend;
            point.z+=curve*(.4+k*.06);
            threads.put(point,c,a);
          }
          if(i%7===0 || Math.abs(head-v-.09)<.016) flecks.put(point,c,a*2.7);
        }
      }
    }
    // Local connections flicker in short, branching constellations. Bright
    // tips drift off their filaments and fall back with the next breath.
    for (const [a,r,h] of event.twigs) {
      const delta=(age*2.1+h)%1;
      const power=Math.sin(delta*Math.PI)**3*energy;
      const length=r*delta*(-end.z)*.83;
      const theta=a+.15*Math.sin(t+h*12.);
      point.copy(end);
      const sx=Math.cos(theta)*length, sy=Math.sin(theta)*length;
      point.x+=sx; point.y+=sy; point.z+=length*.36;
      if(h>.38) {
        threads.put(end,c,power*.52);
        threads.put(point,c,power*.19);
      }
      flecks.put(point,c,power*1.68);
      for(let j=0;j<10;j++){
        const s=j*.1;
        point.x=end.x+sx*s+Math.sin(j*4.65+h*40.+t)*.009*s;
        point.y=end.y+sy*s+Math.cos(j*3.67+h*10.+t)*.011*s;
        flecks.put(point,c,power*clamp(Math.sin(31.*h+j*8.4+2.*t))*.86);
      }
    }
  }

  return {
    reset(index,data,narrow){
      view=data;
      palm=narrow;
      lastRoute=-1;
      routes=clearings[index];
      events=[];
      seq=0;next=1.15;
      const [a,b,c]=(narrow?[[3,0,1],[3,2,1],[1,3,0]]:[[3,0,1],[5,2,1],[1,3,0]])[index];
      strike(-4.6,routes[a],.48,palettes[0][0]);
      strike(-2.5,routes[b],.57,palettes[0][1]);
      if(narrow)events.at(-1).direction=1;
      strike(-1.18,routes[c],.56,palettes[0][2]);
    },
    touch(time,x,y){
      const a=TAU*random();
      const target=[clamp(x+.18*Math.cos(a)),clamp(y+.34*Math.sin(a))];
      strike(time,[[x,y],[x,y],target],0,palettes[Math.floor(time/18)%4][seq++%4],true);
      next=time+1.13;
    },
    update(t){
      if(t>=next)answer(t);
      events=events.filter(e=>t-e.time<e.life);
      events.forEach((e,i)=>draw(e,t,i));
      for(let i=events.length;i<COUNT;i++) u.source.value[i].w=0;
      threads.flush();flecks.flush();
    }
  };
}
