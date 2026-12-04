// A score derived from scan occupancy, simulated rainfall and moving agents.
// No live weather or captured dynamic traffic is implied.
const TAU=Math.PI*2,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
let seed=72153;
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const between=(a,b)=>mix(a,b,rand());
export class UrbanScore{
 constructor(nodes,ground){
  this.ground=ground;this.nodes=nodes;this.drops=[];this.impacts=[];this.filaments=[];this.acc=0;this.time=0;this.audio=null;this.lastNote=-10;this.hits=0;
  for(const n of nodes){
   const vol=Math.max(.025,n.e[0]*n.e[1]*n.e[2]),density=Math.log1p(n.n/vol);
   n.weight=clamp(density/11,.15,1);n.phase=rand()*TAU;
   const count=Math.min(44,Math.max(7,Math.round(n.weight*36)));
   for(let i=0;i<count;i++){
    const p=n.p.map((v,j)=>v+between(-.46,.46)*n.e[j]);
    if(p[1]<ground(p[2])-.15)continue;
    this.filaments.push({p,phase:rand()*TAU,weight:n.weight,tint:p[1]>2.5?'207,193,117':'140,220,225'});
   }
  }
 }
 async toggle(){
  if(!this.audio){
   const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Web Audio unavailable');
   const ac=new C(),bus=ac.createGain(),dry=ac.createGain(),delay=ac.createDelay(2),fb=ac.createGain(),wet=ac.createGain(),filter=ac.createBiquadFilter();
   bus.gain.value=.19;dry.gain.value=.8;delay.delayTime.value=.43;fb.gain.value=.29;wet.gain.value=.35;filter.type='lowpass';filter.frequency.value=2100;
   bus.connect(dry);dry.connect(ac.destination);bus.connect(delay);delay.connect(filter);filter.connect(fb);fb.connect(delay);filter.connect(wet);wet.connect(ac.destination);
   const drone=ac.createOscillator(),drone2=ac.createOscillator(),dg=ac.createGain(),df=ac.createBiquadFilter();drone.type='sine';drone2.type='triangle';drone.frequency.value=55;drone2.frequency.value=82.41;dg.gain.value=.035;df.type='lowpass';df.frequency.value=260;drone.connect(dg);drone2.connect(dg);dg.connect(df);df.connect(bus);drone.start();drone2.start();
   this.audio={ac,bus,drone,drone2,dg,df};
  }
  const ac=this.audio.ac;if(ac.state==='running'){await ac.suspend();return false}await ac.resume();return true
 }
 note(x,z,energy,kind='rain'){
  const a=this.audio;if(!a||a.ac.state!=='running'||this.time-this.lastNote<(kind==='rain'?.10:.03))return;
  this.lastNote=this.time;const now=a.ac.currentTime,notes=[0,3,5,7,10,12,15,17,19],degree=Math.floor(Math.abs(z*2.1+x*3.7))%notes.length;
  const freq=110*2**((notes[degree]+(kind==='rain'?12:0))/12),o=a.ac.createOscillator(),g=a.ac.createGain(),p=a.ac.createStereoPanner();
  o.type=kind==='rain'?'sine':'triangle';o.frequency.setValueAtTime(freq*(kind==='rain'?1.08:1),now);o.frequency.exponentialRampToValueAtTime(freq,now+.22);
  const amp=kind==='rain'?.013+.025*energy:.055;g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(amp,now+.018);g.gain.exponentialRampToValueAtTime(.0001,now+(kind==='rain'?.65:2.5));
  p.pan.value=clamp((x+2)/4,-.9,.9);o.connect(g);g.connect(p);p.connect(a.bus);o.start(now);o.stop(now+3);o.onended=()=>{o.disconnect();g.disconnect();p.disconnect()}
 }
 update(dt,t,agents,exchanges){
  this.time=t;
  // Weather cycle is authored, not presented as observed weather.
  this.rain=.13+.87*smooth((Math.sin(t/58-.7)+1)*.5);
  this.acc+=dt*(12+100*this.rain);
  while(this.acc>=1){
   this.acc--;const z=between(17.8,34.2),x=-1.8+between(-2.2,2.2),g=this.ground(z);
   if(this.drops.length<340)this.drops.push({x,z,y:g+between(2.0,5.1),v:between(3.5,6.5),g,phase:rand(),size:between(.022,.065)});
  }
  for(let i=this.drops.length-1;i>=0;i--){
   const d=this.drops[i];d.y-=d.v*dt;d.x+=dt*.1;
   if(d.y<=d.g){
    let energy=.25+.55*d.phase;this.hits++;this.impacts.push({x:d.x,z:d.z,y:d.g+.035,at:t,energy,phase:rand()*TAU});if(this.impacts.length>300)this.impacts.shift();
    if(rand()<.22)this.note(d.x,d.z,energy);
    this.drops.splice(i,1)
   }
  }
  this.impacts=this.impacts.filter(d=>t-d.at<3.3);
  if(this.audio?.ac.state==='running'){
   const a=this.audio,now=a.ac.currentTime,mean=agents.reduce((v,b)=>v+b.speedNow,0)/Math.max(1,agents.length);
   a.df.frequency.setTargetAtTime(140+this.rain*450+mean*100,now,.7);a.dg.gain.setTargetAtTime(.024+this.rain*.025,now,.9);
   if(exchanges!==(this.exchanges||0)&&agents.length){const b=agents[0];this.note(b.x,b.z,.7,'exchange')}
  }
  this.exchanges=exchanges;
 }
 draw({ctx,project,stroke,pixel,bloom,groundP,h,t}){
  const rain=this.rain||0;
  // Luminous constellations sampled within the actual scan's leaf bounds.
  for(let i=0;i<this.filaments.length;i++){
   const f=this.filaments[i],p=project(...f.p),v=.5+.5*Math.sin(t*.43+f.phase+f.p[2]*.21),a=f.weight*(.1+.28*v*v);
   pixel(p,f.tint,a,i%11===0?1.45:.7);
   if(i%13===0){const q=project(f.p[0]+.055,f.p[1],f.p[2]);stroke(p,q,f.tint,a*.8,.6);if(v>.94)bloom(p,4.8,f.tint,a*.24)}
  }
  // Falling rain meets the ground in many independent, expanding wavefronts.
  for(const d of this.drops){
   const p=project(d.x,d.y,d.z),q=project(d.x-.015,d.y+.20+d.phase*.13,d.z);
   stroke(p,q,'161,201,225',.10+rain*.22,.55);
   if(d.phase>.95)pixel(p,'221,239,246',.7,1.15)
  }
  for(const d of this.impacts){
   const age=t-d.at,fade=Math.exp(-age*1.5),r=.025+age*(.27+.31*d.energy),c=d.phase>3?'224,207,133':'148,220,231',p=groundP(d.x,d.z,.035);
   if(age<.20)bloom(p,4+13*d.energy,c,fade*.31);
   const rings=d.energy>.55?2:1;
   for(let k=0;k<rings;k++){
    const rad=Math.max(.008,r-k*.075);let prev=null;
    for(let i=0;i<=24;i++){
     const a=i/24*TAU,q=groundP(d.x+Math.cos(a)*rad,d.z+Math.sin(a)*rad,.032);
     if(prev)stroke(prev,q,c,fade*d.energy*(k===0?.63:.22),.52);
     if(i%8===0&&k===0)pixel(q,c,fade*d.energy*.6,.8);prev=q
    }
   }
   if(age<.30){
    for(let i=0;i<4;i++){const a=i*TAU/4+d.phase,q=project(d.x+Math.cos(a)*age*.28,d.y+Math.sin(age/.30*Math.PI)*.12,d.z+Math.sin(a)*age*.28);pixel(q,c,fade*.7,1)}
   }
  }
 }
}
