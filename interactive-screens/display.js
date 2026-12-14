/* Shared display format control. Fixed simulation spaces are fitted without distortion. */
(()=>{'use strict';const stage=document.getElementById('stage');if(!stage)return;
const key=document.body.dataset.artwork;if(!key)return;
const soft=key==='soft-contact',pressure=key==='pressure-field',responsive=stage.hasAttribute('data-responsive-frame'),fixed=!soft&&!pressure&&!responsive;
const nativeAspect=key==='nobody-lives-forever'?4:3;
let mode='3',lastAspect=0;
if(fixed||pressure||responsive)stage.dataset.fixedFrame='';
let tools=soft?stage.querySelector('.display-tools'):stage.querySelector('.screen-format');
if(!tools&&!soft){tools=document.createElement('div');tools.className='screen-format';tools.setAttribute('role','group');tools.setAttribute('aria-label','Display format');for(const [value,name] of [['3','3:1'],['4','4:1'],['fill','Fill display']]){const b=document.createElement('button');b.type='button';b.dataset.screenFormat=value;b.textContent=name;b.setAttribute('aria-pressed',String(value==='3'));tools.append(b)}stage.append(tools)}
const buttons=tools?Array.from(tools.querySelectorAll('button')):[];
function viewportRatio(){return Math.max(.2,window.innerWidth/Math.max(1,window.innerHeight))}
function update(){
 if(soft){mode=stage.dataset.format||'3'}else{
 const a=mode==='fill'?viewportRatio():+mode;if(Math.abs(a-lastAspect)>.0001){stage.style.setProperty('--aspect',String(a));lastAspect=a}
 if(stage.dataset.screenMode!==mode)stage.dataset.screenMode=mode;
 }
 const w=stage.clientWidth,h=stage.clientHeight;if(w<1||h<1)return;
 // Leave a minimum settings area while scrolling on short displays, without shrinking the stage.
 const sticky=Math.min(0,window.innerHeight-145-h);stage.style.setProperty('--stage-sticky-top',sticky+'px');
 if(fixed||pressure||responsive){
 const aspect=mode==='fill'?w/h:+mode,frameW=Math.min(w,h*aspect),frameH=frameW/aspect;
 const fitW=pressure||responsive?frameW:Math.min(frameW,frameH*nativeAspect),fitH=pressure||responsive?frameH:fitW/nativeAspect;
 stage.style.setProperty('--content-width',fitW+'px');stage.style.setProperty('--content-height',fitH+'px');
 }
}
if(!soft)for(const button of buttons)button.addEventListener('click',()=>{mode=button.dataset.screenFormat;for(const b of buttons)b.setAttribute('aria-pressed',String(b===button));update()});
else for(const button of buttons)button.addEventListener('click',()=>requestAnimationFrame(update));
new ResizeObserver(update).observe(stage);window.addEventListener('resize',update);document.addEventListener('fullscreenchange',()=>requestAnimationFrame(update));
update();
})();
/* Normalise ordinary slider labels only. Preserve custom dials, IDs, handlers and controls. */
(()=>{for(const input of document.querySelectorAll('.controls input[type=range],.strand-controls input[type=range]')){
const label=input.parentElement;if(label?.tagName!=='LABEL'||input.classList.contains('sr-range')||label.classList.contains('ui-range'))continue;
const others=Array.from(label.children).filter(e=>e!==input);if(others.some(e=>!['SPAN','OUTPUT'].includes(e.tagName)))continue;
const header=document.createElement('span');header.className='ui-range-title';const directText=Array.from(label.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ').trim();
if(others.length===1&&others[0].tagName==='SPAN'&&!others[0].id&&!directText){const existing=others[0];existing.classList.add('ui-range-title');label.classList.add('ui-range');continue;}
const name=document.createElement('span');name.textContent=directText;header.append(name);for(const n of Array.from(label.childNodes))if(n.nodeType===3)n.remove();for(const e of others){if(e.tagName==='SPAN'&&!e.id&&!e.querySelector('output,[id]')&&!name.textContent){name.textContent=e.textContent;e.remove()}else header.append(e)}
label.insertBefore(header,input);label.classList.add('ui-range');
}})();