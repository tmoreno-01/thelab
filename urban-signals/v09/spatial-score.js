// Spatial score: a deterministic score of measurement events, not a beat detector.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t;
const quantile=(a,q)=>a[Math.floor((a.length-1)*q)];
const SCALE=[0,2,3,7,9,12,14,15,19,21];
export const palette=['184,224,213','232,190,109','155,190,234'];
export function compose(points,axis,voxel=.115){
 if(points.length<60)throw Error('Not enough measured surface cells');
 const x=p=>p.x*axis[0]+p.z*axis[2],y=p=>p.y;
 const ranges=[x,y].map(fn=>{const s=points.map(fn).sort((a,b)=>a-b);return [quantile(s,.025),quantile(s,.975)]});
 const yr=Math.max(.01,ranges[1][1]-ranges[1][0]),events=[],slices=[];
 // Sweep the architecture across the frame, then read its height, then return.
 // Each measurement is a union of occupied cells in a thin cross-section.
 const movements=[{start:3,end:23,axis:0,reverse:false,n:23},{start:24,end:42,axis:1,reverse:false,n:23},{start:43,end:55,axis:0,reverse:true,n:16}];
 const set=new Set();
 for(const m of movements){
  const [lo,hi]=ranges[m.axis],step=(hi-lo)/m.n,read=m.axis===0?x:y;
  for(let i=0;i<m.n;i++){
   const k=m.reverse?m.n-1-i:i,low=lo+k*step,high=low+step;
   const members=points.filter(p=>read(p)>=low&&read(p)<high);
   const time=mix(m.start,m.end,i/m.n);
   const other=m.axis===0?y:x;
   // Separate cross-section components by the orthogonal dimension, so the sound
   // has distinct low, middle and high spatial voices.
   const [ol,oh]=ranges[1-m.axis],span=Math.max(.01,oh-ol);
   const groups=[[],[],[]];
   for(const p of members)groups[clamp(Math.floor((other(p)-ol)/span*3),0,2)].push(p);
   const slice={time,axis:m.axis,low,high,count:members.length,events:[]};slices.push(slice);
   for(let band=0;band<3;band++){
    const g=groups[band];if(g.length<5)continue;
    const occupied=new Set(g.map(p=>m.axis===0?Math.floor(p.y/voxel)+','+Math.floor((p.x*axis[2]-p.z*axis[0])/voxel):p.ijk[0]+','+p.ijk[2]));
    const area=occupied.size*voxel*voxel;
    const n=g.reduce((a,p)=>a+p.n,0),opacity=g.reduce((a,p)=>a+p.a,0)/g.length,anis=g.reduce((a,p)=>a+p.anis,0)/g.length;
    const height=g.reduce((a,p)=>a+p.y,0)/g.length,meanScale=g.reduce((a,p)=>a+p.s,0)/g.length;
    const luminance=g.reduce((a,p)=>a+(p.lum??.5),0)/g.length;
    const center=[g.reduce((a,p)=>a+p.x,0)/g.length,height,g.reduce((a,p)=>a+p.z,0)/g.length];
    const anchor=g.reduce((a,p)=>((p.x-center[0])**2+(p.y-center[1])**2+(p.z-center[2])**2)<((a.x-center[0])**2+(a.y-center[1])**2+(a.z-center[2])**2)?p:a,g[0]);
    const shape=anis>2.4?1:meanScale>.045?2:0;
    const pitch=clamp(Math.round((height-ranges[1][0])/yr*9),0,9);
    const midi=38+SCALE[pitch]+(shape===0?12:shape===1?24:0);
    const velocity=clamp(.024+Math.log1p(n)*.008,.035,.115)*(.55+.45*opacity);
    const duration=clamp(1.4+Math.sqrt(area)*1.1,1.7,5.4);
    const e={time:time+band*.14,band,shape,midi,velocity,duration,area,n,opacity,anis,meanScale,luminance,center,anchor,axis:m.axis,low,high,pan:clamp((x(anchor)-ranges[0][0])/Math.max(.01,ranges[0][1]-ranges[0][0])*2-1,-.85,.85),members:g};
    e.id=events.length;events.push(e);slice.events.push(e);
    for(const p of g){(p.events??=[]).push(e.id);set.add(p)}
   }
  }
 }
 events.sort((a,b)=>a.time-b.time);
 // IDs refer to event objects before sorting; store references for efficient drawing.
 const lookup=new Map(events.map(e=>[e.id,e]));
 for(const p of points)p.events=(p.events||[]).map(id=>lookup.get(id));
 return {events,slices,ranges,covered:set.size};
}
export function energy(e,t){
 const age=t-e.time;if(age<0||age>e.duration)return 0;
 return Math.min(1,age/.12)*Math.pow(Math.max(0,1-age/e.duration),1.6);
}
export class Instrument{
 constructor(score){this.score=score;this.buffer=null;this.ac=null;this.source=null;this.muted=true;this.pending=null}
 async prepare(){if(this.buffer)return this.buffer;if(!this.pending)this.pending=this.bake().then(b=>this.buffer=b).finally(()=>this.pending=null);return this.pending}
 async bake(){
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;if(!Offline)throw Error('Offline audio unavailable');
  const rate=44100,ac=new Offline(2,rate*60,rate),bus=ac.createGain(),master=ac.createGain(),dry=ac.createGain(),wet=ac.createGain(),rev=ac.createConvolver(),comp=ac.createDynamicsCompressor();
  bus.gain.value=.64;master.gain.value=.72;dry.gain.value=.8;wet.gain.value=.48;comp.threshold.value=-16;comp.ratio.value=3;
  const ir=ac.createBuffer(2,rate*4,rate);let seed=7245;
  for(let c=0;c<2;c++){const d=ir.getChannelData(c);for(let i=0;i<d.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const u=i/d.length;d[i]=(seed/4294967296*2-1)*Math.pow(1-u,4)*Math.min(1,u*90)}}
  rev.buffer=ir;bus.connect(dry);dry.connect(comp);bus.connect(rev);rev.connect(wet);wet.connect(comp);comp.connect(master);master.connect(ac.destination);
  master.gain.setValueAtTime(.72,58);master.gain.linearRampToValueAtTime(0,60);
  for(const e of this.score.events){
   const now=e.time,f=440*2**((e.midi-69)/12),g=ac.createGain(),pan=ac.createStereoPanner(),filter=ac.createBiquadFilter();
   filter.type='lowpass';filter.frequency.value=650+e.luminance*2400+e.anis*160;pan.pan.value=e.pan;g.connect(filter);filter.connect(pan);pan.connect(bus);
   const attack=[.18,.045,.28][e.shape],release=e.duration+.65;
   g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(e.velocity,now+attack);g.gain.exponentialRampToValueAtTime(.0001,now+release);
   const ratios=e.shape===1?[1,2.003,3.01]:e.shape===2?[1,1.5,2]:[1,2,3];
   ratios.forEach((ratio,i)=>{const o=ac.createOscillator(),part=ac.createGain();o.type='sine';o.frequency.value=f*ratio;part.gain.value=i===0?1:.10/i;o.connect(part);part.connect(g);o.start(now);o.stop(now+release+.08)});
  }return ac.startRendering()
 }
 async enable(){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Audio unavailable');if(!this.ac)this.ac=new AC();await this.ac.resume();await this.prepare();this.muted=false}
 pause(){if(this.source){const s=this.source;this.source=null;try{s.stop()}catch{}s.disconnect()}}
 playFrom(t){this.pause();if(this.muted||!this.ac||!this.buffer||t>=60)return;const s=this.ac.createBufferSource();s.buffer=this.buffer;s.connect(this.ac.destination);this.source=s;s.onended=()=>{if(this.source===s)this.source=null;s.disconnect()};s.start(0,Math.max(0,t))}
 finish(){this.pause()}
}