// Urban Signals v.12 — a measured spatial score and a composed 60-second sound field.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t;
const SCALE=[0,2,3,7,9,12,14,17,19,21];
const ROOT=50; // D3: a restrained Dorian centre, not a literal data-to-note mapping.

export function compose(points,voxel=.085){
  if(points.length<60)throw Error('Not enough measured surface cells');
  const depths=points.map(p=>p.depth).sort((a,b)=>a-b);
  const heights=points.map(p=>p.y).sort((a,b)=>a-b);
  const laterals=points.map(p=>p.lateral).sort((a,b)=>a-b);
  const d0=laterals[Math.floor(laterals.length*.025)],d1=laterals[Math.floor(laterals.length*.975)];
  const z0=depths[Math.floor(depths.length*.025)],z1=depths[Math.floor(depths.length*.975)];
  const y0=heights[Math.floor(heights.length*.025)],y1=heights[Math.floor(heights.length*.975)];
  const x0=d0,x1=d1;
  const dRange=Math.max(.01,d1-d0),yRange=Math.max(.01,y1-y0),xRange=Math.max(.01,x1-x0);
  const events=[],slices=[],sliceCount=27;
  const covered=new Set();
  for(let i=0;i<sliceCount;i++){
    const lo=d0+dRange*i/sliceCount,hi=d0+dRange*(i+1)/sliceCount;
    const section=points.filter(p=>p.lateral>=lo&&(p.lateral<hi||i===sliceCount-1));
    const groups=[[],[],[]];
    for(const p of section){
      const band=clamp(Math.floor((p.y-y0)/yRange*3),0,2);
      groups[band].push(p);
    }
    const fraction=(i+.5)/sliceCount;let low=0,high=1;
    for(let j=0;j<18;j++){const m=(low+high)*.5;if(m*m*(3-2*m)<fraction)low=m;else high=m;}
    const time=4+((low+high)*.5)*47;
    const slice={time,lateral:(lo+hi)*.5,count:section.length,events:[]};
    for(let band=0;band<3;band++){
      const g=groups[band];if(g.length<5)continue;
      const cells=new Map();
      for(const p of g){
        const ix=Math.floor(p.lateral/voxel),iy=Math.floor(p.y/voxel),key=ix+','+iy;
        const old=cells.get(key);if(!old||p.a>old.a)cells.set(key,p);
      }
      const area=Math.max(voxel*voxel,cells.size*voxel*voxel);
      const mean=(fn)=>g.reduce((s,p)=>s+fn(p),0)/g.length;
      const center=[mean(p=>p.x),mean(p=>p.y),mean(p=>p.z)];
      const anchor=g.reduce((best,p)=>{
        const a=(p.x-center[0])**2+(p.y-center[1])**2+(p.z-center[2])**2;
        const b=(best.x-center[0])**2+(best.y-center[1])**2+(best.z-center[2])**2;
        return a<b?p:best;
      },g[0]);
      const normalY=mean(p=>Math.abs(p.basis.minor[1]));
      const anis=mean(p=>p.anis),scale=mean(p=>p.s),opacity=mean(p=>p.a),luminance=mean(p=>p.lum);
      const density=g.length/area;
      const boundary=[];
      for(const [key,p] of cells){
        const [ix,iy]=key.split(',').map(Number);
        if(!cells.has((ix+1)+','+iy)||!cells.has((ix-1)+','+iy)||!cells.has(ix+','+(iy+1))||!cells.has(ix+','+(iy-1)))boundary.push(p);
      }
      const height=clamp((center[1]-y0)/yRange,0,1);
      const degree=clamp(Math.round(height*9),0,9);
      const orientation=normalY>.72?1:normalY<.30?2:0;
      const midi=ROOT+SCALE[degree]+(band===0?-12:band===2?12:0);
      const velocity=clamp((.022+Math.log1p(density)*.0055)*(.65+.35*opacity),.028,.105);
      const duration=clamp(1.8+Math.sqrt(area)*.8,2.0,5.0);
      const pan=clamp(((anchor.lateral-x0)/xRange)*1.7-.85,-.82,.82);
      const e={id:events.length,time:time+band*.13,band,shape:orientation,midi,velocity,duration,area,density,count:g.length,opacity,anis,scale,luminance,normalY,center,anchor,boundary,members:g,pan,lateral:(lo+hi)*.5};
      events.push(e);slice.events.push(e);for(const p of g)covered.add(p);
    }
    slices.push(slice);
  }
  // A final, quieter return pass revisits high-density cells in reverse depth order.
  const returnPoints=points.filter(p=>p.n>=4).sort((a,b)=>b.lateral-a.lateral);
  for(let i=0;i<Math.min(18,returnPoints.length);i++){
    const p=returnPoints[Math.floor(i/18*(returnPoints.length-1))];
    const time=52+i*.36;
    events.push({id:events.length,time,band:1,shape:0,midi:ROOT+SCALE[(i*3)%SCALE.length]+12,
      velocity:.018+p.weight*.018,duration:2.2,area:voxel*voxel*p.n,density:p.n,
      count:p.n,opacity:p.a,anis:p.anis,scale:p.s,luminance:p.lum,normalY:Math.abs(p.basis.minor[1]),
      center:[p.x,p.y,p.z],anchor:p,boundary:[p],members:[p],pan:clamp((p.lateral-x0)/xRange*1.6-.8,-.8,.8),lateral:p.lateral});
  }
  events.sort((a,b)=>a.time-b.time);
  events.forEach((e,i)=>e.id=i);
  return {events,slices,ranges:{depth:[z0,z1],height:[y0,y1],lateral:[d0,d1]},covered:covered.size};
}

export function energy(e,t){
  const age=t-e.time;if(age<0||age>e.duration)return 0;
  const attack=clamp(age/.22,0,1);
  const release=Math.pow(Math.max(0,1-age/e.duration),1.8);
  return attack*release;
}

export class Instrument{
  constructor(score){this.score=score;this.buffer=null;this.ac=null;this.source=null;this.muted=true;this.pending=null}
  async prepare(){
    if(this.buffer)return this.buffer;
    if(!this.pending)this.pending=this.bake().then(b=>this.buffer=b).finally(()=>this.pending=null);
    return this.pending;
  }
  async bake(){
    const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
    if(!Offline)throw Error('Offline audio unavailable');
    const rate=44100,ac=new Offline(2,rate*60,rate);
    const master=ac.createGain(),dry=ac.createGain(),wet=ac.createGain(),reverb=ac.createConvolver();
    const delay=ac.createDelay(1.2),feedback=ac.createGain(),delayGain=ac.createGain();
    master.gain.value=.78;dry.gain.value=.78;wet.gain.value=.32;
    delay.delayTime.value=.37;feedback.gain.value=.19;delayGain.gain.value=.12;
    const ir=ac.createBuffer(2,rate*5,rate);let seed=81271;
    for(let c=0;c<2;c++){
      const d=ir.getChannelData(c);
      for(let i=0;i<d.length;i++){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const x=i/d.length;d[i]=(seed/4294967296*2-1)*Math.pow(1-x,4.5)*Math.min(1,x*100);
      }
    }
    reverb.buffer=ir;
    dry.connect(master);wet.connect(master);master.connect(ac.destination);
    delay.connect(delayGain);delayGain.connect(wet);delay.connect(feedback);feedback.connect(delay);
    const bus=ac.createGain();bus.gain.value=.62;bus.connect(dry);bus.connect(reverb);reverb.connect(wet);bus.connect(delay);
    // Quiet, slow harmonic bed: the city has a musical centre before individual
    // measurements begin to articulate it.
    const chords=[
      {at:0,notes:[50,57,60,64]},
      {at:15,notes:[46,53,57,60]},
      {at:30,notes:[43,50,53,57]},
      {at:45,notes:[45,52,55,59]}
    ];
    for(let ci=0;ci<chords.length;ci++){
      const c=chords[ci],end=ci===chords.length-1?60:chords[ci+1].at+1.2;
      c.notes.forEach((m,j)=>{
        const o=ac.createOscillator(),g=ac.createGain(),filter=ac.createBiquadFilter(),pan=ac.createStereoPanner();
        o.type=j===0?'sine':'triangle';o.frequency.value=440*2**((m-69)/12)*(j===3?1.002:1);
        filter.type='lowpass';filter.frequency.value=520+j*170;filter.Q.value=.35;
        pan.pan.value=(j-1.5)*.23;g.gain.setValueAtTime(.0001,c.at);
        g.gain.linearRampToValueAtTime(.012/(j+1),c.at+3.8);
        g.gain.setValueAtTime(.012/(j+1),Math.max(c.at+3.8,end-2));
        g.gain.linearRampToValueAtTime(.0001,end);
        o.connect(g);g.connect(filter);filter.connect(pan);pan.connect(bus);o.start(c.at);o.stop(end+.05);
      });
    }
    // Filtered noise gives the score a very low urban air layer, not a beat loop.
    const noise=ac.createBuffer(1,rate*60,rate),nd=noise.getChannelData(0);
    for(let i=0;i<nd.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;nd[i]=(seed/4294967296*2-1)*.22}
    const ns=ac.createBufferSource(),nf=ac.createBiquadFilter(),ng=ac.createGain();
    ns.buffer=noise;nf.type='lowpass';nf.frequency.value=480;ng.gain.value=.012;
    ns.connect(nf);nf.connect(ng);ng.connect(bus);ns.start(0);ns.stop(60);
    // Each spatial event becomes a restrained, harmonically related gesture.
    for(const e of this.score.events){
      const now=e.time,frequency=440*2**((e.midi-69)/12),gain=ac.createGain(),pan=ac.createStereoPanner(),filter=ac.createBiquadFilter();
      filter.type='lowpass';filter.frequency.value=520+e.luminance*1450+e.anis*75;filter.Q.value=.35;
      pan.pan.value=e.pan;gain.gain.setValueAtTime(.0001,now);
      const attack=e.shape===1?.16:e.shape===2?.30:.24,release=e.duration+.55;
      gain.gain.exponentialRampToValueAtTime(Math.max(.0002,e.velocity),now+attack);
      gain.gain.exponentialRampToValueAtTime(.0001,now+release);
      const ratios=e.shape===1?[1,2.01,3.02]:e.shape===2?[1,1.5,2.01]:[1,2,2.997];
      ratios.forEach((ratio,i)=>{
        const osc=ac.createOscillator(),part=ac.createGain();
        osc.type=e.shape===2?'sine':i===0?'triangle':'sine';
        osc.frequency.value=frequency*ratio;
        part.gain.value=i===0?1:i===1?.19:.075;
        osc.connect(part);part.connect(gain);osc.start(now);osc.stop(now+release+.08);
      });
      gain.connect(filter);filter.connect(pan);pan.connect(bus);
    }
    master.gain.setValueAtTime(.78,57);master.gain.linearRampToValueAtTime(0,60);
    return ac.startRendering();
  }
  async enable(){
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Audio unavailable');
    if(!this.ac)this.ac=new AC();await this.ac.resume();await this.prepare();this.muted=false;
  }
  pause(){if(this.source){const s=this.source;this.source=null;try{s.stop()}catch{}s.disconnect()}}
  playFrom(t){
    this.pause();if(this.muted||!this.ac||!this.buffer||t>=60)return;
    const s=this.ac.createBufferSource();s.buffer=this.buffer;s.connect(this.ac.destination);this.source=s;
    s.onended=()=>{if(this.source===s)this.source=null;s.disconnect()};
    s.start(0,Math.max(0,t));
  }
  finish(){this.pause()}
}
