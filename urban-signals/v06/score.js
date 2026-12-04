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
 // Original generative score: a quiet harmonic bed, spatial bell voices,
 // and rain/footfall transients. No samples or external music service.
 async toggle(){
  if(this.audio){const ac=this.audio.ac;if(ac.state==='running'){await ac.suspend();return false}await ac.resume();return true}
  const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Web Audio unavailable');
  const ac=new C(),bus=ac.createGain(),master=ac.createGain(),reverb=ac.createConvolver(),wet=ac.createGain(),dry=ac.createGain(),comp=ac.createDynamicsCompressor();
  master.gain.value=.65;bus.gain.value=.8;dry.gain.value=.65;wet.gain.value=.48;
  comp.threshold.value=-18;comp.ratio.value=3;comp.attack.value=.06;comp.release.value=.8;
  const ir=ac.createBuffer(2,Math.floor(ac.sampleRate*5.5),ac.sampleRate);
  let q=314159;for(let ch=0;ch<2;ch++){const data=ir.getChannelData(ch);for(let i=0;i<data.length;i++){q=(Math.imul(q,1664525)+1013904223)>>>0;const u=i/data.length;data[i]=(q/4294967296*2-1)*Math.pow(1-u,3.8)*Math.min(1,u*80)}}
  reverb.buffer=ir;bus.connect(dry);dry.connect(comp);bus.connect(reverb);reverb.connect(wet);wet.connect(comp);comp.connect(master);master.connect(ac.destination);
  const pad=ac.createGain(),filter=ac.createBiquadFilter(),voices=[];pad.gain.value=.0001;filter.type='lowpass';filter.frequency.value=520;filter.Q.value=.3;pad.connect(filter);filter.connect(bus);
  const chord=this.harmony(this.time);
  for(let i=0;i<5;i++){
   const gain=ac.createGain(),pan=ac.createStereoPanner();gain.gain.value=i===0?.16:.075;pan.pan.value=[0,-.55,.55,-.28,.28][i];gain.connect(pan);pan.connect(pad);
   const o=ac.createOscillator(),o2=ac.createOscillator(),g2=ac.createGain();o.type='sine';o2.type='triangle';o.frequency.value=chord[i];o2.frequency.value=chord[i];o2.detune.value=(i%2?1:-1)*4.5;g2.gain.value=.20;
   o.connect(gain);o2.connect(g2);g2.connect(gain);o.start();o2.start();voices.push({o,o2})
  }
  this.audio={ac,bus,master,pad,filter,voices,section:-1};
  await ac.resume();return true
 }
 harmony(t){
  // D minor / suspended ninth colours; common tones connect the movements.
  const chords=[[38,50,57,60,64],[34,50,57,60,65],[41,53,60,64,67],[36,48,55,62,65],[38,50,57,64,69],[38,50,57,60,64]];
  const k=Math.min(5,Math.floor(t/30));return chords[k].map(n=>440*2**((n-69)/12))
 }
 note(x,z,energy,kind='rain'){
  const a=this.audio;if(!a||a.ac.state!=='running'||this.time-this.lastNote<(kind==='rain'?.19:.07))return;
  this.lastNote=this.time;const ac=a.ac,now=ac.currentTime,notes=[0,3,5,7,10,12,15,17],root=this.harmony(this.time)[0]*4,degree=Math.floor(Math.abs(z*2.1+x*3.7))%notes.length;
  const freq=root*2**(notes[degree]/12)*(kind==='rain'?2:1),o=ac.createOscillator(),g=ac.createGain(),p=ac.createStereoPanner(),partial=ac.createOscillator(),pg=ac.createGain();
  o.type='sine';partial.type='sine';o.frequency.value=freq;partial.frequency.value=freq*(kind==='rain'?2.01:1.5);pg.gain.value=.13;
  const amp=kind==='rain'?.012+.017*energy:.07,dur=kind==='rain'?1.25:4.2;
  g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(amp,now+.045);g.gain.exponentialRampToValueAtTime(.0001,now+dur);
  p.pan.value=clamp((x+2)/3,-.8,.8);o.connect(g);partial.connect(pg);pg.connect(g);g.connect(p);p.connect(a.bus);o.start(now);partial.start(now);o.stop(now+dur+.1);partial.stop(now+dur+.1);o.onended=()=>{o.disconnect();partial.disconnect();pg.disconnect();g.disconnect();p.disconnect()}
 }
 finish(){if(this.audio){const a=this.audio;a.master.gain.setTargetAtTime(0,a.ac.currentTime,.6)}}
 update(dt,t,agents,exchanges){
  this.time=t;
  // Weather cycle is authored, not presented as observed weather.
  this.rain=.035+.965*smooth((t-67)/35)*(1-smooth((t-139)/31));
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
   const section=Math.min(5,Math.floor(t/30)),envelope=smooth(t/14)*(1-smooth((t-166)/14));
   if(section!==a.section){a.section=section;const chord=this.harmony(t);a.voices.forEach((v,i)=>{v.o.frequency.setTargetAtTime(chord[i],now,2.2);v.o2.frequency.setTargetAtTime(chord[i],now,2.4)})}
   a.filter.frequency.setTargetAtTime(350+this.rain*800+mean*85,now,.9);
   a.pad.gain.setTargetAtTime((.20+.12*this.rain)*envelope,now,1.2);
   a.master.gain.setTargetAtTime(.65*envelope,now,.6);
   if(exchanges!==(this.exchanges||0)&&agents.length){const b=agents[0];this.note(b.x,b.z,.7,'exchange')}
   if(t-(this.lastMelody??-8)>4.8+2*(1-this.rain)&&agents.length){const b=agents[Math.floor(t/7)%agents.length];this.note(b.x,b.z,.65,'walk');this.lastMelody=t}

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
