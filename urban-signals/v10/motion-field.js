// Motion readings of a real film. Values are measured in image coordinates, not metres.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function measure(prev,now,w,h){
 const out=[];if(!prev||prev.length!==now.length)return out;
 for(let y=8;y<h-8;y+=7)for(let x=8;x<w-8;x+=7){
  let diff=0,texture=0,lum=0;
  for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){const p=(y+j)*w+x+i;diff+=Math.abs(now[p]-prev[p]);lum+=now[p];texture+=Math.abs(now[p]-now[p+1])+Math.abs(now[p]-now[p+w])}
  diff/=25;texture/=50;lum/=25;if(diff<9||texture<5)continue;
  let best=Infinity,dx=0,dy=0;
  for(let v=-4;v<=4;v++)for(let u=-4;u<=4;u++){
   let error=0;for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++)error+=Math.abs(now[(y+j)*w+x+i]-prev[(y+j-v)*w+x+i-u]);
   error+=Math.hypot(u,v)*2;if(error<best){best=error;dx=u;dy=v}
  }
  if(!dx&&!dy||best/25>diff*.92)continue;
  out.push({x:x/w,y:y/h,dx:dx/w,dy:dy/h,strength:clamp(diff/42,0,1),lum:lum/255,confidence:clamp(1-best/(diff*25),0,1)})
 }
 // Remove common-mode motion (e.g. camera drift), then keep the measured residuals.
 if(out.length>12&&Math.max(...out.map(p=>p.x))-Math.min(...out.map(p=>p.x))>.72&&Math.max(...out.map(p=>p.y))-Math.min(...out.map(p=>p.y))>.65){const med=k=>out.map(p=>p[k]).sort((a,b)=>a-b)[Math.floor(out.length/2)];const dx=med('dx'),dy=med('dy');if(Math.hypot(dx*w,dy*h)>.7)for(const p of out){p.dx-=dx;p.dy-=dy}}
 return out.filter(p=>Math.hypot(p.dx*w,p.dy*h)>.8).sort((a,b)=>b.strength*b.confidence-a.strength*a.confidence).slice(0,160)
}
export class MotionField{
 constructor(video){
  this.video=video;this.w=224;this.h=126;this.canvas=document.createElement('canvas');this.canvas.width=this.w;this.canvas.height=this.h;this.ctx=this.canvas.getContext('2d',{willReadFrequently:true});this.prev=null;this.samples=[];this.last=-1;this.lastNote=-1;this.events=0;this.error=null
 }
 reset(){this.prev=null;this.samples=[];this.last=-1;this.lastNote=-1}
 read(t){
  if(this.video.readyState<2||this.video.seeking||Math.abs(this.video.currentTime-this.last)<.095)return;
  try{
   this.ctx.drawImage(this.video,0,0,this.w,this.h);const rgba=this.ctx.getImageData(0,0,this.w,this.h).data,gray=new Uint8Array(this.w*this.h);
   for(let i=0;i<gray.length;i++)gray[i]=.2126*rgba[i*4]+.7152*rgba[i*4+1]+.0722*rgba[i*4+2];
   if(Math.abs(this.video.currentTime-this.last)>.65)this.prev=null;
   const flow=measure(this.prev,gray,this.w,this.h);this.prev=gray;this.last=this.video.currentTime;
   this.samples=this.samples.filter(p=>t-p.at<1.6);
   for(const p of flow)this.samples.push({...p,at:t});if(this.samples.length>1250)this.samples.splice(0,this.samples.length-1250);
   return flow
  }catch(e){this.error=e.message;this.samples=[]}
 }
 draw(ctx,w,h,t,alpha,flow,note){
  const aspect=this.video.videoWidth/this.video.videoHeight||16/9,scale=Math.max(w/aspect,h),vw=scale*aspect,vh=scale,ox=(w-vw)/2,oy=(h-vh)*.70;
  ctx.globalCompositeOperation='lighter';
  for(const p of this.samples){
   const age=t-p.at,k=alpha*p.strength*p.confidence*Math.max(0,1-age/1.6);if(k<.025)continue;
   const x=ox+p.x*vw,y=oy+p.y*vh,dx=p.dx*vw,dy=p.dy*vh;
   const c=p.lum>.55?'236,187,116':'158,219,224';ctx.strokeStyle='rgba('+c+','+k*.78+')';ctx.lineWidth=.65;
   ctx.beginPath();ctx.moveTo(x-dx*1.8,y-dy*1.8);ctx.lineTo(x,y);ctx.stroke();
   ctx.fillStyle='rgba('+c+','+k+')';ctx.fillRect(x-1,y-1,2,2);
   if(p.strength>.7&&age<.4){ctx.beginPath();ctx.arc(x,y,2+age*8,0,Math.PI*2);ctx.stroke()}
  }
  ctx.globalCompositeOperation='source-over';
  if(flow?.length&&t-this.lastNote>.36){const p=flow[0];this.lastNote=t;this.events++;note(p)}
 }
}
export function motionNote(instrument,p,voices){
 if(instrument.muted||!instrument.ac||instrument.ac.state!=='running')return;
 const ac=instrument.ac,now=ac.currentTime,osc=ac.createOscillator(),g=ac.createGain(),pan=ac.createStereoPanner(),f=220*2**([0,2,3,7,9,12,14,15][Math.min(7,Math.floor((1-p.y)*8))]/12);
 osc.type='sine';osc.frequency.setValueAtTime(f,now);osc.frequency.exponentialRampToValueAtTime(f*(1+Math.min(.07,Math.hypot(p.dx,p.dy))),now+.4);
 g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(.022+.045*p.strength,now+.075);g.gain.exponentialRampToValueAtTime(.0001,now+1.8);pan.pan.value=clamp(p.x*2-1,-.9,.9);osc.connect(g);g.connect(pan);pan.connect(ac.destination);osc.start();osc.stop(now+1.9);voices.add(osc);osc.onended=()=>{voices.delete(osc);osc.disconnect();g.disconnect();pan.disconnect()}
}
