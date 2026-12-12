import * as THREE from './three/three.module.min.js';
import { air, grove, relief, uniforms } from './woodland.js';
import { beech } from './beech.js';
import { lens } from './lens.js';
import { signals } from './signals.js';
import { Score } from './score.js';

const get=id=>document.getElementById(id);
const canvas=document.querySelector('canvas'), stage=get('stage');
const dialog=document.querySelector('dialog');
const score=new Score();
const titles=['The clearing','The nurse log','Wytham'];
const lengths=[83,76,50];
const small=matchMedia('(pointer: coarse)').matches || innerWidth<700;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let playing=!reduce, sound=false, hideTimer;
function controls(){
  clearTimeout(hideTimer);
  stage.classList.remove('quiet');
  if(playing) hideTimer=setTimeout(()=>stage.classList.add('quiet'),3200);
}
function playback(){
  get('play').classList.toggle('active',!playing);
  get('play').title=(playing?'Pause':'Play')+' (Space)';
  get('play').setAttribute('aria-label',playing?'Pause':'Play');
  get('audio').classList.toggle('active',sound);
  get('audio').setAttribute('aria-pressed',String(sound));
  get('audio').title='Turn sound '+(sound?'off':'on')+' (M)';
  if(sound && playing && !document.hidden) {
    score.start().catch(()=>{
      sound=false;
      playback();
      message('Audio is unavailable in this browser.');
    });
  } else score.stop();
  controls();
}
let statusTimer;
function message(s,delay=3300){
  clearTimeout(statusTimer);
  get('status').textContent=s;
  if(delay)statusTimer=setTimeout(()=>get('status').textContent='',delay);
}

function fullscreen(){
  const expanded=!!document.fullscreenElement || stage.classList.contains('theatre');
  stage.classList.toggle('immersive',expanded);
  get('expand').classList.toggle('active',expanded);
  get('expand').setAttribute('aria-label',(expanded?'Exit':'Enter')+' fullscreen');
  controls();
}
get('expand').onclick=async()=>{
  get('expand').blur();
  try {
    if(document.fullscreenElement)await document.exitFullscreen();
    else if(stage.requestFullscreen && document.fullscreenEnabled)await stage.requestFullscreen();
    else stage.classList.toggle('theatre');
  } catch {stage.classList.toggle('theatre');}
  fullscreen();
};
document.addEventListener('fullscreenchange',fullscreen);
get('play').onclick=()=>{playing=!playing;playback();};
get('audio').onclick=()=>{
  sound=!sound;
  if(sound)playing=true;
  playback();
};
get('about').onclick=()=>dialog.showModal();
dialog.onclick=e=>{
  const b=dialog.getBoundingClientRect();
  if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close();
};
addEventListener('keydown',e=>{
  if(dialog.open||e.metaKey||e.ctrlKey||e.altKey||e.repeat)return;
  if(e.key==='Escape' && stage.classList.contains('theatre')){
    stage.classList.remove('theatre');fullscreen();
  }
  if(e.key===' ' && e.target.closest('button,a'))return;
  const id=({' ':'play','m':'audio','f':'expand','arrowleft':'prev','arrowright':'next'})[e.key.toLowerCase()];
  if(id){e.preventDefault();get(id).click();}
});
stage.addEventListener('pointermove',controls);
stage.addEventListener('pointerdown',controls);

async function start(){
  const renderer=new THREE.WebGLRenderer({canvas,antialias:false,alpha:false,powerPreference:'high-performance'});
  renderer.setClearColor(0x030607);
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(40,1,.1,17);
  const u=uniforms(), forest=relief(u,small), airLayer=air(u,small);
  scene.add(forest,airLayer);
  const optics=lens(renderer);
  const notes=signals(scene,u,score);
  const assets=[], loaders=[()=>grove('glade'),()=>grove('cedar'),()=>beech(u,small)];
  function load(i){
    if(!assets[i])assets[i]=loaders[i]().catch(e=>{assets[i]=null;throw e;});
    return assets[i];
  }

  let view, current=0, target=0, transition=null, pending=false;
  let age=0,t=0,flow=0,then=0,aspect,density=1,dirty=true;
  let reveal=0,slow=0,fast=0;
  const pointer=new THREE.Vector2(), drift=new THREE.Vector2();
  const cursor=new THREE.Vector3();
  const isPortrait=()=>aspect<1.13;
  function resize(){
    const {clientWidth:w,clientHeight:h}=stage;
    aspect=w/h;
    const ratio=Math.min(devicePixelRatio,2,Math.sqrt((small?1250000:2750000)/(w*h)))*density;
    const W=Math.round(w*ratio), H=Math.round(h*ratio);
    renderer.setSize(W,H,false);
    optics.resize(W,H);
    u.size.value=Math.min(2.2,H/860);
    camera.aspect=aspect;
    camera.fov=2*THREE.MathUtils.radToDeg(Math.atan(.383*Math.min(1,2/aspect)));
    camera.updateProjectionMatrix();
    dirty=true;
  }
  resize();
  addEventListener('resize',resize);

  function enter(index,data){
    if(view?.tree)scene.remove(view.tree);
    view=data;
    current=target=index;
    transition=null;
    age=0;
    forest.visible=!view.tree;
    if(view.tree)scene.add(view.tree);
    else {
      u.albedo.value=view.colour;
      u.depthMap.value=view.depth;
    }
    reveal=0;
    u.treeScale.value=Math.min(1,aspect/1.09,2.2/aspect);
    notes.reset(index,data,isPortrait());
    get('number').textContent='0'+(index+1);
    get('location').textContent=titles[index];
    message('');
    dirty=true;
  }
  let request=0;
  async function go(index,manual=false){
    const id=++request;
    target=(index+3)%3;
    pending=true;
    transition=null;
    if(manual)message('Loading '+titles[target].toLowerCase()+'…',0);
    try{
      const data=await load(target);
      if(id!==request)return;
      if(!playing || reduce)enter(target,data);
      else {
        transition={start:t,duration:manual ? .54 : 4.2,data,index:target};
        message('');
      }
    }catch(e){
      if(id===request){
        target=current;
        message('This view could not load. Select the arrow to retry.');
        age=0;
      }
    }finally{if(id===request)pending=false;}
  }
  get('next').onclick=()=>go(target+1,true);
  get('prev').onclick=()=>go(target-1,true);

  const ray=new THREE.Raycaster();
  function coords(e){
    const area=canvas.getBoundingClientRect();
    pointer.set(2*(e.clientX-area.left)/area.width-1,1-2*(e.clientY-area.top)/area.height);
  }
  canvas.onpointermove=coords;
  canvas.onpointerleave=()=>pointer.set(0,0);
  canvas.onpointerdown=e=>{
    if(!view || e.button!==0)return;
    coords(e);
    ray.setFromCamera(pointer,camera);
    let z=4.65,x,y;
    // Reproject through the breathing camera to find the touched surface.
    for(let i=0;i<4;i++){
      ray.ray.at((-z-camera.position.z)/ray.ray.direction.z,cursor);
      x=.5+cursor.x/(1.64*z); y=.5+cursor.y/(.82*z);
      z=view.tree?5:3.6/(.45+1.05*view.read(x,y));
    }
    if(!playing){playing=true;playback();}
    notes.touch(age,x,y);
  };
  function frame(dt){
    t+=dt;
    age+=dt;
    if(age>lengths[current]&&!pending&&!transition)go(current+1);
    let fade=1;
    if(transition){
      const p=(t-transition.start)/transition.duration;
      fade=1-THREE.MathUtils.smoothstep(p,0,.5);
      if(p>=.5) {
        const {index,data,duration}=transition;
        enter(index,data);
        reveal=duration/2;
      }
    }
    if(reveal>0){
      fade=THREE.MathUtils.smoothstep(age,0,reveal);
      if(age>=reveal)reveal=0;
    }
    const tide=.5+.5*Math.sin(t*.58+.73*Math.sin(.154*t)+.83);
    flow+=dt*(.64+.78*tide);
    const pass=(age+8.4)%23;
    u.wave.value=Math.floor((age+8.4)/23)%2 ? 1.55-pass*.126 : -.34+pass*.126;
    u.time.value=t;
    u.tide.value=tide;
    u.flow.value=flow;
    drift.lerp(pointer,1-Math.exp(-dt*1.54));
    camera.position.set(.057*Math.sin(t*.154)+drift.x*.049,.019*Math.sin(t*.232)+drift.y*.028,-.058*tide);
    camera.lookAt(0,0,-4.9);
    // A narrow window follows the two main trees, instead of cropping out
    // both trunks. Film offset is a shift of the camera's optical axis.
    const portraitPan=THREE.MathUtils.smoothstep(1.52-aspect,0,1.02);
    const pan=view.tree?0:portraitPan*(.194*Math.sin(age*.103-1.4)+drift.x*.028);
    camera.filmOffset=camera.getFilmWidth()*1.64*pan;
    camera.updateProjectionMatrix();
    if(view.tree){
      const scale=.108*Math.min(1,aspect/1.09,2.2/aspect);
      u.treeScale.value=scale/.108;
      view.tree.scale.setScalar(scale);
      view.tree.position.y=-12.4*scale;
      view.tree.rotation.y=.7854+age*.043+drift.x*.21;
    }
    notes.update(age);
    optics.render(scene,camera,t,fade);
  }

  function tick(now){
    if(document.hidden)return;
    const duration=then?(now-then)/1000:0;
    then=now;
    if(!playing&&!dirty&&!transition&&!reveal)return;
    if(!playing)reveal=0;
    if(!playing&&transition){
      enter(transition.index,transition.data);
      reveal=0;
    }
    frame(playing?Math.min(duration,.10):0);
    dirty=false;
    // Let expensive frames during compilation pass before tuning resolution.
    if(playing&&age>2){
      slow=duration>.043?slow+1:Math.max(0,slow-2);
      fast=duration<.022?fast+1:0;
      if(slow>25 && density>.69){density*=.86;slow=0;resize();}
      if(fast>270 && density<1){density=Math.min(1,density/.86);fast=0;resize();}
    }
  }
  document.addEventListener('visibilitychange',()=>{then=0;playback();});
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();message('Restoring the forest…',0);});
  canvas.addEventListener('webglcontextrestored',()=>{resize();message('');});
  enter(0,await load(0));
  playback();
  renderer.setAnimationLoop(tick);
  // Let the first view paint before fetching the other clearing and scan.
  if(!navigator.connection?.saveData){
    setTimeout(()=>load(1).catch(()=>{}),2500);
    setTimeout(()=>load(2).catch(()=>{}),14000);
  }
}

start().catch(error=>{
  console.error(error);
  for(const id of ['prev','next','play','audio'])get(id).disabled=true;
  message('The live forest needs WebGL 2 and its woodland files. Check your connection and graphics settings, then reload.',0);
});
