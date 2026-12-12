import { journey } from './scene.js';
import { Score } from './score.js';

const get=id=>document.getElementById(id);
const canvas=document.querySelector('canvas'), stage=get('stage');
const dialog=document.querySelector('dialog');
const score=new Score();
let app;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let playing=!reduce, sound=false, hideTimer;
function controls(){
  clearTimeout(hideTimer);
  stage.classList.remove('quiet');
  if(playing) hideTimer=setTimeout(()=>stage.classList.add('quiet'),3200);
}
function playback(){
  if(app)app.playing=playing;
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
  if(dialog.open||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='Escape' && stage.classList.contains('theatre')){
    stage.classList.remove('theatre');fullscreen();
  }
  if(e.key===' ' && e.target.closest('button,a'))return;
  if(e.key==='ArrowUp'||e.key==='ArrowDown'){
    e.preventDefault();
    app?.move(e.key==='ArrowUp' ? .029 : -.029);
    return;
  }
  const id=({' ':'play',m:'audio',p:'points',f:'expand'})[e.key.toLowerCase()];
  if(id&&!e.repeat){e.preventDefault();get(id).click();}
});
stage.addEventListener('pointermove',controls);
stage.addEventListener('pointerdown',controls);
document.addEventListener('visibilitychange',playback);

let rate=0, dots=false, drag;
const speeds=[1,1.5,2,.5];
get('speed').onclick=()=>{
  rate=(rate+1)%speeds.length;
  app.speed=speeds[rate];
  get('speed').textContent=speeds[rate]+'×';
};
get('points').onclick=()=>{
  dots=!dots;
  app.dots=dots;
  get('points').setAttribute('aria-pressed',String(dots));
};
canvas.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||!app)return;
  canvas.setPointerCapture(e.pointerId);
  drag={x:e.clientX,y:e.clientY,look:false};
};
canvas.onpointermove=e=>{
  if(!drag||!e.isPrimary)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(Math.hypot(dx,dy)>6)drag.look=true;
  if(drag.look)app.aim(-dx/Math.min(300,innerWidth*.48),dy/240);
};
canvas.onpointerup=e=>{
  if(!drag||!e.isPrimary)return;
  if(!drag.look){
    if(!playing){playing=true;playback();}
    app.touch(e.clientX,e.clientY);
  }
  drag=null;
  app.aim(0,0);
};
canvas.onpointercancel=()=>{drag=null;app?.aim(0,0);};
canvas.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey)return;
  e.preventDefault();
  app?.move(Math.max(-.045,Math.min(.045,e.deltaY*(e.deltaMode===1 ? .002 : .000123))));
},{passive:false});
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();message('Restoring the forest…',0);});
canvas.addEventListener('webglcontextrestored',()=>{app?.resize();message('');});

let loaded=false;
function loadError(error){
  console.error(error);
  if(loaded){
    message('Some fine detail could not load. Reload to retry.');
  }else{
    for(const id of ['points','speed','play','audio'])get(id).disabled=true;
    message('The forest needs WebGL 2 and its 3D scan. Check your connection and graphics settings, then reload.',0);
  }
}
try{
  app=journey(canvas,score);
  playback();
  await app.start((count,total)=>{
    loaded=true;
    canvas.dataset.gaussians=count;
    canvas.dataset.total=total;
  },loadError);
  message('');
}catch(error){loadError(error);}
