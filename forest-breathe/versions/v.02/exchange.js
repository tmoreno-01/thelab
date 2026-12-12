import * as THREE from '../v.01/three/three.module.min.js';

const {clamp,smoothstep}=THREE.MathUtils;
const point=()=>new THREE.Vector3();
const random=Math.random;
const aqua=[.19,.85,1],fire=[1,.44,.128],dew=[.62,.94,1],fern=[.49,1,.54],lilac=[.65,.46,1];
const palettes=[[aqua,fire,dew,fire],[lilac,[1,.16,.07],dew,aqua],[fern,[1,.72,.19],aqua,dew]];
// Locations of vertical concentrations of measured centres above the path.
// These guide the search. All endpoints, including the leaves between
// trunks, are snapped to actual Gaussian IDs when a pulse is launched.
const trunks=[
  [.882,.08,-.278],[1.311,.53,-2.943],[-1.58,.77,.20],[-3.37,1.68,-.10],
  [-.014,1.42,-6.817],[-4.108,1.53,-1.68],[-4.39,1.26,-5.43],[-7.71,2.53,-4.73],
  [-9.407,3.25,-5.777],[-5.892,1.8,-9.778],[-11.169,3.95,-6.615],
  [-8.981,2.88,-10.805],[-9.095,3.02,-12.95],[-12.37,4.21,-11.15],[-11.8,4.15,-12.94]
].map(([x,y,z])=>new THREE.Vector3(x,y,z));

// The leading level contains the most visible Gaussians. Build a spatial
// index over these once, shared by hit testing, light paths and the score.
function canopy(cloud) {
  const count=327680, cells=new Map(), cursor=point();
  const key=(x,y,z)=>x+1024*y+1048576*z;
  const cell=v=>Math.floor(v*4);
  const x=new Float32Array(count),y=new Float32Array(count),z=new Float32Array(count);
  const idList=new Int32Array(count);
  for(let i=0;i<count;i++){
    cloud.centre(i,cursor);
    x[i]=cursor.x;y[i]=cursor.y;z[i]=cursor.z;
    const k=key(cell(x[i]),cell(y[i]),cell(z[i]));
    idList[i]=cells.get(k)??-1;
    cells.set(k,i);
  }

  function near(p,r=.34) {
    const found=[];
    for(let a=cell(p.x-r);a<=cell(p.x+r);a++)
      for(let b=cell(p.y-r);b<=cell(p.y+r);b++)
        for(let c=cell(p.z-r);c<=cell(p.z+r);c++){
          for(let i=cells.get(key(a,b,c))??-1;i>=0;i=idList[i]){
            const d=(p.x-x[i])**2+(p.y-y[i])**2+(p.z-z[i])**2;
            if(d<r*r)found.push({i,d});
          }
        }
    return found.sort((a,b)=>a.d-b.d).map(f=>f.i);
  }

  // A cone through the selected pixel finds the nearest coherent surface.
  // Penalise isolated low-opacity floaters along the line of sight.
  function raycast(origin,dir) {
    let best=-1, cost=Infinity;
    for(let i=0;i<count;i++){
      const dx=x[i]-origin.x,dy=y[i]-origin.y,dz=z[i]-origin.z;
      const along=dx*dir.x+dy*dir.y+dz*dir.z;
      if(along<.51||along>23)continue;
      const off=(dx*dx+dy*dy+dz*dz)/(along*along)-1;
      const score=off+.000069*along+.00013*(1-(cloud.data[4*i+3]>>>24)/255);
      if(score<cost){best=i;cost=score;}
    }
    return best;
  }
  return {near,raycast};
}

// Thin gossamer connections run between sampled centres, in scene space.
// The actual grains and illumination are rendered inside the splat shader.
function veins(scene) {
  const geo=new THREE.BufferGeometry();
  for(const key of ['position','color'])geo.setAttribute(key,
    new THREE.BufferAttribute(new Float32Array(4096*3),3).setUsage(THREE.DynamicDrawUsage));
  const filaments=new THREE.LineSegments(geo,new THREE.LineBasicMaterial({
    vertexColors:true,blending:THREE.AdditiveBlending,transparent:true,
    depthWrite:false,depthTest:false
  }));
  filaments.frustumCulled=false;
  filaments.renderOrder=2;
  scene.add(filaments);
  let n=0;
  return {
    put(p,c,gain){
      geo.attributes.position.setXYZ(n,p.x,p.y,p.z);
      geo.attributes.color.setXYZ(n,c[0]*gain,c[1]*gain,c[2]*gain);n++;
    },
    draw(){
      geo.setDrawRange(0,n);
      geo.attributes.position.needsUpdate=geo.attributes.color.needsUpdate=true;
      n=0;
    }
  };
}

export function exchange(cloud,scene,u,score) {
  const lines=veins(scene);
  const direction=point(), cursor=point(), projected=point();
  const events=[];
  let map, next=0, serial=0, prior=-1, lastT=0, lap=0;
  function sample(camera,x,y){
    direction.set(x,y,.1).unproject(camera).sub(camera.position).normalize();
    return map.raycast(camera.position,direction);
  }

  function launch(t,idx,tint,camera,user=false) {
    if(idx<0)return;
    const root=cloud.centre(idx,point());
    const near=map.near(root,.41);
    const branches=[];
    // Fan out from a splat to its local neighbours. Audio pitch and decay
    // use the same area's density, colour and position.
    for(let k=0;k<Math.min(27,near.length-1);k++){
      const id=near[Math.floor((.20+.80*random())*near.length)];
      const leaf=cloud.centre(id,point());
      const around=map.near(leaf,.12);
      const tip=cloud.centre(around[Math.floor(random()*around.length)]??id,point());
      branches.push({leaf,tip,seed:random()});
    }
    const previous=events.at(-1);
    const colour=cloud.data[idx*4+3];
    const leafTone=((colour>>>8)&255)/225;
    const weight=clamp(Math.log2(near.length+1)/10,0,1);
    const life=user?5:3.55+2.4*weight+random();
    const event={root,branches,t,life,tint,weight,idx,user,seed:random(),
      from:previous?previous.root:null};
    events.push(event);
    if(events.length>6)events.shift();
    projected.copy(root).project(camera);
    if(t>=lastT-.01)score.signal(clamp((projected.x+1)/2,0,1),weight,leafTone);
  }

  function answer(t,camera,station) {
    let id=-1;
    if(serial%3!==2){
      const candidates=[];
      for(let i=0;i<trunks.length;i++){
        if(i===prior)continue;
        cursor.copy(trunks[i]);
        const ahead=-(cursor.x+cursor.z)*Math.SQRT1_2-station;
        if(ahead<1.85||ahead>9.5)continue;
        cursor.y+=.12+random()*1.7;
        projected.copy(cursor).project(camera);
        if(Math.abs(projected.x)>.76||Math.abs(projected.y)>.70)continue;
        const side=projected.x*(serial%2?1:-1);
        candidates.push({p:cursor.clone(),i,priority:random()-.08*ahead+.47*side});
      }
      candidates.sort((a,b)=>b.priority-a.priority);
      for(const candidate of candidates){
        const keys=map.near(candidate.p,.46);
        if(keys.length<3)continue;
        // If the candidate is occluded, light the intervening leaf instead.
        projected.copy(candidate.p).project(camera);
        const surface=sample(camera,projected.x,projected.y);
        id=keys[0];
        if(surface>=0 && cloud.centre(surface,cursor).distanceTo(camera.position)+.58 <
            candidate.p.distanceTo(camera.position)) id=surface;
        prior=candidate.i;
        break;
      }
    }
    if(id<0)id=sample(camera,(serial%2?1:-1)*(.10+.56*random()),serial%3===2?-.28-.37*random():random()*.8-.27);
    const palette=palettes[(lap+Math.floor(t/16.1))%palettes.length];
    launch(t,id,palette[serial++%4],camera);
    next=t+1.04+random()*.82;
  }

  function animate(e,i,t,camera){
    const age=clamp((t-e.t)/e.life,0,1);
    const attack=smoothstep(age,0,e.user ? .055 : .185);
    const strength=attack*(1-smoothstep(age,.32,1))*(e.user?1.55:1.04+.32*e.weight);
    // Keep the light on the bark. A wave travels through the volume away
    // from this exact centre while its local branches exchange pulses.
    u.pulse.value[i].set(e.root.x,e.root.y,e.root.z,strength);
    u.colour.value[i].set(...e.tint,age*(1.19+e.weight*.9));
    const z=e.root.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const power=strength*smoothstep(-z,.75,1.8)*(1.-u.dots.value*.62);
    if(power<=.002)return;
    if(e.from&&age<.55&&cursor.copy(e.from).applyMatrix4(camera.matrixWorldInverse).z<-.62){
      const head=age*3.12;
      for(let s=0;s<88;s++){
        const v=s/88;
        const gain=clamp(1.-Math.abs(head-v-.22)*2.34,0,1)*power;
        if(gain<.01)continue;
        for(let k=0;k<=1;k++){
          const a=(s+k)/88;
          cursor.lerpVectors(e.from,e.root,a);
          cursor.y+=a*(1.-a)*(.27+e.seed);
          lines.put(cursor,e.tint,gain*(s%5===0 ? .74 : .34));
        }
      }
    }
    for(const {leaf,tip,seed} of e.branches){
      const beat=(age*1.62+seed)%1;
      const gain=Math.sin(beat*Math.PI)**5*power;
      if(gain<.006)continue;
      cursor.lerpVectors(e.root,leaf,smoothstep(beat,0,.5));
      lines.put(e.root,e.tint,.37*gain);
      lines.put(cursor,e.tint,.76*gain);
      if(beat>.5){
        lines.put(leaf,e.tint,.77*gain);
        cursor.lerpVectors(leaf,tip,(beat-.5)*2);
        lines.put(cursor,e.tint,.29*gain);
      }
    }
  }

  return {
    update(t,station,camera,pass){
      lap=pass;
      if(!map)map=canopy(cloud);
      if(!events.length){
        launch(t-3.05,sample(camera,.07,.07),dew,camera);
        launch(t-1.95,sample(camera,-.5,-.06),aqua,camera);
        const first=station< -2?map.near(point().set(.89,.94,-.28),.28)[0]:null;
        launch(t-1.13,first??sample(camera,.36,.1),fire,camera);
        next=t+1.1;
      }
      if(t>=next)answer(t,camera,station);
      while(events.length&&events[0].t+events[0].life<t)events.shift();
      events.forEach((e,i)=>animate(e,i,t,camera));
      for(let i=events.length;i<6;i++)u.pulse.value[i].w=0;
      lines.draw();
      lastT=t;
    },
    pick(t,ray,camera){
      if(!map)return;
      launch(t,map.raycast(ray.origin,ray.direction),palettes[lap%3][serial++%4],camera,true);
      next=t+.85;
    },
    reset(){events.length=0;prior=-1;}
  };
}
