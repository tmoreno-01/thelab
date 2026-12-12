import * as THREE from '../v.01/three/three.module.min.js';
import { lens } from './lens.js';
import { splats } from './splats.js';
import { exchange } from './exchange.js';

const clamp=THREE.MathUtils.clamp, smooth=THREE.MathUtils.smoothstep;
const step=Math.SQRT1_2;
// Progress is distance along the trail's diagonal in scan coordinates. The
// lateral and vertical samples follow the actual turns and rise of the soil.
const path=new THREE.CatmullRomCurve3([
  [-6,.53,-.75],[-4,.41,-.55],[-2,.10,-.21],[0,-.13,.01],[2,-.14,.49],
  [4,-.24,1.08],[6,-.39,1.29],[8,-.84,1.48],[10,-.95,1.94],
  [12,-.88,2.57],[14,-.60,3.10],[16,-.36,3.53],[18,-.41,4.17],
  [20,-.38,4.68]
].map(p=>new THREE.Vector3(...p)) ,false,'catmullrom',.50);
function onPath(u,height,side,out) {
  const v=path.getPoint((u+6)/26,out);
  return out.set((v.y+side-v.x)*step,v.z+height,(-v.x-v.y-side)*step);
}

export function journey(canvas,score) {
  const size=new THREE.Vector2();
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(54,1,.05,92);
  const renderer=new THREE.WebGLRenderer({canvas,antialias:false,alpha:false,powerPreference:'high-performance'});
  renderer.setClearColor(0x060f18);
  const small=matchMedia('(pointer:coarse)').matches||innerWidth<720;
  const optics=lens(renderer);
  const u={
    time:{value:0}, resolution:{value:size}, density:{value:1}, dots:{value:0},
    breath:{value:0},passage:{value:0},
    pulse:{value:Array.from({length:6},()=>new THREE.Vector4(0,0,0,0))},
    colour:{value:Array.from({length:6},()=>new THREE.Vector4(0,0,0,0))}
  };
  let dirty=true;
  const cloud=splats(scene,u,small,()=>dirty=true);
  const lights=exchange(cloud,scene,u,score);
  let t=0, progress=0, speed=1, lap=0, targetDots=0,then=0;
  let playing=!matchMedia('(prefers-reduced-motion: reduce)').matches, started=false;
  let width=0,height=0;
  const look=new THREE.Vector3(), course=new THREE.Vector2(), gaze=new THREE.Vector2();
  const aim=new THREE.Vector2(),ray=new THREE.Raycaster();
  let ratio=1, slow=0;
  const resize=()=>{
    width=Math.max(1,canvas.clientWidth);height=Math.max(1,canvas.clientHeight);
    const scale=ratio*Math.min(devicePixelRatio,2,Math.sqrt((small?1180000:2270000)/(width*height)));
    size.set(Math.round(width*scale),Math.round(height*scale));
    renderer.setSize(size.x,size.y,false);
    optics.resize(size.x,size.y);
    camera.aspect=width/height;
    camera.fov=clamp(THREE.MathUtils.radToDeg(2*Math.atan(.78/camera.aspect)),37,66);
    camera.updateProjectionMatrix();
    dirty=true;
  };
  addEventListener('resize',resize);
  resize();

  function pose(dt){
    const h=.764+.048*Math.sin(t*.47)+.050*Math.sin(lap*2.2);
    const slide=.086*Math.sin(t*.31+lap*1.6);
    const station=-4.2+progress*17.05;
    onPath(station,h,slide,camera.position);
    onPath(station+3.7,h+.015,slide*.41,look);
    gaze.lerp(course,1.-Math.exp(-dt*3.7));
    look.x+=gaze.x*1.35;
    look.z-=gaze.x*1.35;
    look.y+=gaze.y*1.1+.065*Math.cos(t*.42);
    camera.lookAt(look);
    camera.updateMatrixWorld();
    return station;
  }

  const prepare=()=>{
    pose(0);
    cloud.sort(camera);
    dirty=true;
  };
  const move=delta=>{
    const next=clamp(progress+delta,.002,.976);
    if(Math.abs(progress-next)>.08)lights.reset();
    progress=next;
    prepare();
  };
  function touch(x,y){
    aim.set(2*x/width-1,1-2*y/height);
    ray.setFromCamera(aim,camera);
    lights.pick(t,ray.ray,camera);
    dirty=true;
  }

  function tick(now){
    if(document.hidden||!started)return;
    const dt=then?Math.min(.12,(now-then)/1000):0;
    then=now;
    if(!playing&&!dirty&&Math.abs(targetDots-u.dots.value)<.002&&gaze.distanceToSquared(course)<1e-6)return;
    const advance=playing?dt:0;
    t+=advance;
    progress+=advance*speed/37;
    if(progress>=1){
      progress-=1;
      lap++;
      cloud.reset();
      lights.reset();
    }
    const station=pose(dt);
    cloud.sort(camera);
    u.time.value=t;
    u.breath.value=.5+.5*Math.sin(t*.57+.85*Math.cos(t*.172));
    u.passage.value=station+12.-((t+3.)%10.6)*1.55;
    u.dots.value+=(targetDots-u.dots.value)*(1-Math.exp(-dt*6.3));
    lights.update(t,station,camera,lap);
    const fade=(lap===0?1:smooth(progress,0,.034))*(1.-smooth(progress,.969,1));
    optics.render(scene,camera,t,fade);
    dirty=false;
    if(playing&&t>2&&ratio>.70){
      slow=dt>.049?slow+1:Math.max(0,slow-2);
      if(slow>26){ratio*=.86;slow=0;resize();}
    }
  }
  document.addEventListener('visibilitychange',()=>{then=0;});
  return {
    async start(onProgress,fail){
      cloud.load((n,total)=>{prepare();onProgress(n,total);}).catch(fail);
      await cloud.started;
      started=true;
      renderer.setAnimationLoop(tick);
    },
    get playing(){return playing;},
    set playing(value){playing=value;then=0;dirty=true;},
    set speed(value){speed=value;},
    set dots(value){targetDots=Number(value);dirty=true;},
    aim(x,y){course.set(clamp(x,-1,1),clamp(y,-1,1));dirty=true;},
    move,touch,resize
  };
}
