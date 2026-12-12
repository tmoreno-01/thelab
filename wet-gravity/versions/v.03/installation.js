'use strict';

const canvas=document.querySelector('canvas');
const main=document.querySelector('main');
const pause=document.querySelector('#pause');
const shuffle=document.querySelector('#shuffle');
const fullscreen=document.querySelector('#fullscreen');
const leave=document.querySelector('#leave');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const entropy=()=>crypto.getRandomValues(new Uint32Array(1))[0];

let paused=reduced.matches;
let projection=false, portrait=false;
let time=0, lastFrame=0, request=0, wakeTimer;
let view=[12,4.5,1,1];
let draw, scale=1;
const params=new URLSearchParams(location.search);
compose(params.has('seed') ? Number(params.get('seed')) : entropy());

function renderer(gl) {
  const tex=gl.TEXTURE_2D;
  function program(vs,fs,units) {
    const program=gl.createProgram();
    for (const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    for(const [name,unit] of Object.entries(units)) gl.uniform1i(gl.getUniformLocation(program,name),unit);
    return program;
  }
  function texture(unit,filter=gl.LINEAR,wrap=gl.CLAMP_TO_EDGE) {
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(tex,gl.createTexture());
    gl.texParameteri(tex,gl.TEXTURE_MAG_FILTER,filter===gl.NEAREST?filter:gl.LINEAR);
    gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,filter);
    gl.texParameteri(tex,gl.TEXTURE_WRAP_S,wrap);
    gl.texParameteri(tex,gl.TEXTURE_WRAP_T,wrap);
    return gl.getParameter(gl.TEXTURE_BINDING_2D);
  }
  const relief=program(paintVertex,paintFragment,{spines:0,textureNoise:1,oils:2});
  const shadows=program(shadowVertex,shadowFragment,{spines:0,textureNoise:1});
  const finish=program(screenVertex,screenFragment,{paint:3,depthMap:4,shadowMap:5});
  const wallView=gl.getUniformLocation(relief,'view');
  const camera=gl.getUniformLocation(finish,'view');
  const portraitView=gl.getUniformLocation(relief,'portrait');
  const portraitFinish=gl.getUniformLocation(finish,'portrait');

  gl.useProgram(relief);
  texture(0,gl.NEAREST);
  gl.texImage2D(tex,0,gl.RGBA32F,rowCount*3,maxStrokes,0,gl.RGBA,gl.FLOAT,null);
  const noiseBytes=new Uint8Array(256*256*4);
  const rng=randomSource(5432);
  for(let i=0;i<noiseBytes.length;i++) noiseBytes[i]=rng()*256;
  texture(1,gl.LINEAR_MIPMAP_LINEAR,gl.REPEAT);
  gl.texImage2D(tex,0,gl.RGBA,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,noiseBytes);
  gl.generateMipmap(tex);
  texture(2,gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(tex,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,loadBrush());
  gl.generateMipmap(tex);
  const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
  if(aniso) gl.texParameterf(tex,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));

  const light=gl.createFramebuffer();
  const shadow=texture(5,gl.NEAREST);
  gl.texImage2D(tex,0,gl.DEPTH_COMPONENT24,2048,1408,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,light);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,tex,shadow,0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  const layer=gl.createFramebuffer();
  const paint=texture(3);
  const depth=texture(4,gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER,layer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,tex,paint,0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,tex,depth,0);
  function mesh(slices,ribs) {
    const indices=new Uint16Array(slices*ribs*6);
    for(let i=0,k=0;i<slices;i++) for(let j=0;j<ribs;j++){
      const a=i*(ribs+1)+j,b=a+ribs+1;
      indices[k++]=a; indices[k++]=b; indices[k++]=a+1;
      indices[k++]=b; indices[k++]=b+1; indices[k++]=a+1;
    }
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    return {buffer,slices,ribs,count:indices.length};
  }
  const broad=mesh(slices,ribs),fine=mesh(54,32),lightMesh=mesh(36,24);
  function painter(program) {
    const divisions=gl.getUniformLocation(program,'divisions');
    const first=gl.getUniformLocation(program,'firstStroke');
    function batch(mesh,start,count) {
      gl.uniform2f(divisions,mesh.slices,mesh.ribs);
      gl.uniform1i(first,start);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,mesh.buffer);
      gl.drawElementsInstanced(gl.TRIANGLES,mesh.count,gl.UNSIGNED_SHORT,0,count);
    }
    return ()=>{
      batch(scale<.8?lightMesh:fine,broadCount,strokes.length-broadCount);
      batch(scale<.8?fine:broad,0,broadCount);
    };
  }
  const paintScene=painter(relief),castShadows=painter(shadows);
  let width=0,rows=0;
  return function render(){
    const w=main.clientWidth,h=main.clientHeight;
    if(!w || !h || gl.isContextLost()) return;
    const ratio=scale*Math.min(devicePixelRatio,Math.sqrt(8400000/(w*h)));
    const W=Math.round(w*ratio),H=Math.round(h*ratio);
    // Turn the entire wall for vertical displays so the density survives.
    portrait=h>w*1.2;
    const aspect=portrait ? h/w : w/h;
    const worldH=Math.min(8.94,23.6*1.04/aspect);
    const worldW=Math.min(23.6,worldH*aspect*1.14);
    view=[12,4.5,2/worldW,2/worldH];
    if(width!==W||rows!==H) {
      canvas.width=width=W; canvas.height=rows=H;
      gl.bindFramebuffer(gl.FRAMEBUFFER,layer);
      gl.activeTexture(gl.TEXTURE3);
      gl.texImage2D(tex,0,gl.RGBA8,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.activeTexture(gl.TEXTURE4);
      gl.texImage2D(tex,0,gl.DEPTH_COMPONENT24,W,H,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Cannot allocate the relief buffer');
    }
    animate(time);
    gl.activeTexture(gl.TEXTURE0);
    gl.texSubImage2D(tex,0,0,0,3*rowCount,strokes.length,gl.RGBA,gl.FLOAT,score);
    gl.enable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,light);
    gl.viewport(0,0,2048,1408);
    gl.useProgram(shadows);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    castShadows();
    gl.bindFramebuffer(gl.FRAMEBUFFER,layer);
    gl.viewport(0,0,W,H);
    gl.useProgram(relief);
    gl.uniform4fv(wallView,view);
    gl.uniform1i(portraitView,portrait);
    gl.clearColor(.079,.068,.061,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    paintScene();
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(finish);
    gl.uniform4fv(camera,view);
    gl.uniform1i(portraitFinish,portrait);
    gl.drawArrays(gl.TRIANGLES,0,3);
  };
}

function schedule() {
  if(!request && !document.hidden && draw) request=requestAnimationFrame(frame);
}
// Prefer native resolution. Only reduce the backing buffer on displays
// that cannot sustain fluid playback, with a longer recovery window.
let elapsed=0, frames=0;
function pace(delta) {
  elapsed+=Math.min(130,delta);
  frames++;
  if(elapsed<2400) return;
  const fps=1000*frames/elapsed;
  if(fps<38) scale=Math.max(.55,scale-.12);
  else if(fps>56) scale=Math.min(1,scale+.04);
  elapsed=frames=0;
}
function frame(now) {
  request=0;
  if(!draw) return;
  if (!paused && lastFrame) {
    pace(now-lastFrame);
    time+=Math.min(.066,(now-lastFrame)/1000);
  }
  lastFrame=now;
  draw();
  if (!paused) schedule();
}
function setPaused(value) {
  paused=value;
  const label=value?'Play':'Pause';
  pause.querySelector('span').textContent=label;
  pause.classList.toggle('paused',value);
  pause.setAttribute('aria-label',label);
  pause.title=label+' (Space)';
  lastFrame=0;
  schedule();
}
function recompose() {
  compose(entropy());
  lastTouch=-1;
  lastFrame=time=0;
  schedule();
}
function wake() {
  document.body.classList.add('wake');
  clearTimeout(wakeTimer);
  wakeTimer=setTimeout(()=>document.body.classList.remove('wake'),projection?1300:2700);
}
function project(value) {
  projection=value;
  document.body.classList.toggle('project',value);
  leave.hidden=!value;
  wake();
  schedule();
}
async function toggleView(){
  if(projection){
    if(document.fullscreenElement) await document.exitFullscreen();
    project(false);
  }else{
    project(true);
    try { await document.documentElement.requestFullscreen?.(); }
    catch { /* Keep the borderless view on browsers without native fullscreen. */ }
  }
}
let lastTouch=-1, previousX=0, previousY=0;
function touch(e) {
  if(paused || (e.type==='pointermove' && (!e.buttons || time-lastTouch<.14))) return;
  const b=canvas.getBoundingClientRect();
  const u=(e.clientX-b.left)*2/b.width-1;
  const v=1-(e.clientY-b.top)*2/b.height;
  const x=view[0]+(portrait ? -v : u)/view[2];
  const y=view[1]+(portrait ? u : v)/view[3];
  const drag=e.type==='pointermove' && lastTouch>=0;
  stir(x,y,drag ? x-previousX : 0,drag ? y-previousY : 0);
  previousX=x; previousY=y;
  lastTouch=time;
}
canvas.addEventListener('pointerdown',touch);
canvas.addEventListener('pointermove',touch);
canvas.addEventListener('dblclick',toggleView);
window.addEventListener('pointermove',wake);
window.addEventListener('click',event=>{
  if(event.detail && event.target.closest('button')) document.activeElement.blur();
  wake();
});
wake();
window.addEventListener('pointerdown',wake);
pause.addEventListener('click',()=>setPaused(!paused));
shuffle.addEventListener('click',recompose);
fullscreen.addEventListener('click',toggleView);
leave.addEventListener('click',toggleView);
document.addEventListener('fullscreenchange',()=>project(!!document.fullscreenElement));
document.addEventListener('visibilitychange',()=>{lastFrame=0;schedule()});
reduced.addEventListener('change',()=>setPaused(reduced.matches));
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||e.repeat) return;
  if(e.key==='Escape' && projection && !document.fullscreenElement) project(false);
  if(e.code==='KeyF') toggleView();
  if(!draw) return;
  if(e.code==='Space'&&!e.target.closest('button,a')){
    e.preventDefault();
    setPaused(!paused);
  }
  if(e.code==='KeyR') recompose();
});
new ResizeObserver(schedule).observe(main);
function launch() {
  try {
    const gl=canvas.getContext('webgl2',{antialias:false,alpha:false,depth:false});
    if(!gl) throw Error('WebGL 2 is unavailable');
    draw=renderer(gl);
    draw();
    setPaused(paused);
  }catch(error){
    console.warn(error);
    draw=null;
    pause.hidden=shuffle.hidden=canvas.hidden=true;
    document.querySelector('#fallback').hidden=false;
    main.style.backgroundImage='url(./preview.webp)';
  }
}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();cancelAnimationFrame(request);request=0;draw=null;});
canvas.addEventListener('webglcontextrestored',launch);
launch();
