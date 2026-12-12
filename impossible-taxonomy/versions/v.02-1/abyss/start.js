const $=id=>document.getElementById(id)
const stage=$('stage'),canvas=$('art'),notice=$('notice')
const quality=$('quality'),speed=$('speed'),density=$('density')
const params=new URLSearchParams(location.search)
let ocean,halted=false,paused=false,dirty=true,scale=1
let last=0,start=0,frames=0,fps=0,slow=0,fast=0
function fail(error){
  console.error(error)
  if(halted)return
  halted=true
  notice.hidden=false
  notice.textContent=error.message||'WebGPU could not initialise.'
  const archive=document.querySelector('a.version[href*="v.25/"]').cloneNode(true)
  archive.textContent='Open v.25 in WebGL 2'
  notice.append(archive)
}
function resize(){
  const {width:w,height:h}=stage.getBoundingClientRect()
  const mode=quality.value
  const budget={auto:3200000,eco:921600,full:2073600,ultra:8294400}[mode]
  const ratio=mode==='auto'?Math.min(devicePixelRatio,Math.sqrt(budget/(w*h)))*scale:
    Math.min(mode==='ultra'?4:2,Math.sqrt(budget/(w*h)))
  const factor=Math.min(4096/Math.max(w,h),ratio)
  ocean.size(Math.max(1,Math.round(w*factor)),Math.max(1,Math.round(h*factor)))
  dirty=false
}
const fresh=()=>crypto.getRandomValues(new Uint32Array(1))[0]
function regrow(seed){
  if(!ocean)return
  if(dirty)resize()
  ocean.regenerate(seed,+density.value)
  last=0;start=0;frames=0
  $('status').textContent='Seed '+seed
  dirty=true
}
function pause(){
  paused=!paused
  $('pause').querySelector('span').textContent=paused?'Play':'Pause'
  $('playIcon').setAttribute('d',paused?'M4 2L13 8 4 14Z':'M5 2v12M11 2v12')
  last=start=frames=0
  if(ocean)$('status').textContent='Seed '+ocean.colony.seed+(paused?' · Paused':'')
}
async function expand(){
  if(document.fullscreenElement)return document.exitFullscreen()
  if(!stage.classList.contains('expanded')&&stage.requestFullscreen){
    try{await stage.requestFullscreen();return}catch{}
  }
  stage.classList.toggle('expanded')
}
$('pause').onclick=pause
$('seed').onclick=()=>regrow(fresh())
$('full').onclick=expand
stage.ondblclick=expand
stage.onclick=()=>{if(stage.classList.contains('expanded'))stage.classList.remove('expanded')}
window.addEventListener('keydown',e=>{
  if(e.repeat||e.ctrlKey||e.metaKey||e.altKey)return
  if(!document.fullscreenElement&&!stage.classList.contains('expanded')&&
    (e.target.matches('input,select')||e.key===' '&&e.target.matches('button,a')))return
  if(e.key==='Escape')stage.classList.remove('expanded')
  if(e.key===' '){e.preventDefault();pause()}
  if(e.key.toLowerCase()==='f')expand()
  if(e.key.toLowerCase()==='r')regrow(fresh())
})
new ResizeObserver(()=>{dirty=true}).observe(stage)
quality.onchange=()=>{scale=1;dirty=true;slow=fast=0}
density.oninput=()=>{if(ocean)ocean.colony.density=+density.value}
document.addEventListener('visibilitychange',()=>{last=start=frames=0})
function frame(now){
  if(halted)return
  if(document.hidden||(paused&&!dirty)){requestAnimationFrame(frame);return}
  try{
    if(dirty)resize()
    const dt=last&&!paused?Math.min((now-last)*.001*Number(speed.value),.052):0
    last=now
    ocean.draw(dt,quality.value==='eco'?0:scale)
    notice.hidden=true
    if(!start)start=now
    else frames++
    if(now-start>=1800){
      fps=1000*frames/(now-start)
      $('status').textContent='Seed '+ocean.colony.seed+' · '+Math.round(fps)+' fps'
      if(quality.value==='auto'){
        slow=fps<32?slow+1:0
        fast=fps>53?fast+1:0
        if(slow>=2&&scale>.59){scale=Math.max(.58,scale*.87);dirty=true;slow=0}
        if(fast>=4&&scale<1){scale=Math.min(1,scale+.06);dirty=true;fast=0}
      }
      start=now;frames=0
    }
    requestAnimationFrame(frame)
  }catch(error){fail(error)}
}
try{
  if(!navigator.gpu)throw Error('WebGPU is unavailable. Use a current browser with hardware acceleration.')
  const {openOcean}=await import('./ocean.js')
  ocean=await openOcean(canvas,fail)
  if(['eco','full','ultra'].includes(params.get('quality')))quality.value=params.get('quality')
  regrow(params.has('seed')?Number(params.get('seed'))>>>0:fresh())
  window.taxonomy={stats:()=>({...ocean.stats(),fps,paused,scale})}
  requestAnimationFrame(frame)
}catch(error){fail(error)}
