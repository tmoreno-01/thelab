// Lightweight bounded stereo rendering in a dedicated worker, no PlayCanvas/DOM dependency.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),sm=x=>{x=clamp(x);return x*x*(3-2*x)},TAU=Math.PI*2;
const rnd=n=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
export function synthesize(score,samples){
 const atmosphere=clamp(score.mix?.atmosphere??.8,0,1.5),activity=clamp(score.mix?.activity??.9,0,1.5),resonance=clamp(score.mix?.resonance??.8,0,1.5);const rate=32000,n=Math.round(score.duration*rate),l=new Float32Array(n),r=new Float32Array(n);
 const read=(s,x)=>{const a=s.data,p=((x%a.length)+a.length)%a.length,i=Math.floor(p);return a[i]+(a[(i+1)%a.length]-a[i])*(p-i);};
 function grain(s,offset,start,length,speed,pan,gain,lowpass){
  const lg=Math.sqrt((1-pan)*.5)*gain,rg=Math.sqrt((1+pan)*.5)*gain;let lp=0;
  for(let k=0;k<length;k++){const i=start+k;if(i<0||i>=n)continue;const x=read(s,offset+k*speed*s.rate/rate);lp+=lowpass*(x-lp);const v=lp*Math.sin(Math.PI*k/Math.max(1,length-1))**2;l[i]+=v*lg;r[i]+=v*rg;}
 }
 for(const [j,e] of score.events.entries()){
  const {kind,time,duration,frequency:f,ch}=e,sample=samples.length?samples[j%samples.length]:null;
  const start=Math.max(0,Math.round(time*rate)),end=Math.min(n,Math.round((time+duration)*rate)),lg=Math.sqrt((1-e.pan)*.5),rg=Math.sqrt((1+e.pan)*.5);
  const chord=[1,1.4983,1.8877,2.2449];let p=0,p2=0;
  for(let i=start;i<end;i++){
   const age=i/rate-time,u=age/duration,env=sm(u/.19)*(1-sm((u-.69)/.31)),flutter=.6+.4*Math.sin(age*(.42+ch[1])+.8);
   p+=TAU*f*(1+.0025*Math.sin(age*.82))/rate;p2+=TAU*f*1.004/rate;
   const low=Math.sin(p*.5)*.47,high=Math.sin(p+Math.sin(p*.5)*.28)*.32+Math.sin(p2*chord[kind%4])*.19;
   const phrase=.35+.65*Math.pow(Math.sin(Math.PI*clamp((i/rate%18)/18)),2);const v=(low+high)*env*.012*atmosphere*flutter*phrase;l[i]+=v*lg;r[i]+=v*rg;
  }
  // Measured event envelopes stretch source textures; short grains add fine movement.
  if(sample){const hop=[.29,.13,.39,.071,.19][kind];for(let t=Math.max(0,time),k=0;t<Math.min(score.duration,time+duration);t+=hop,k++){
   const seed=rnd(j*197+k*61),u=(t-time)/duration,env=sm(u/.16)*(1-sm((u-.73)/.27)),length=Math.round(rate*(.19+ch[0]*.48+seed*.29)),speed=(seed>.86?-1:1)*(.13+.55*ch[3]+.40*seed),pan=clamp(e.pan+(seed-.5)*.8,-.9,.9);
   grain(sample,(e.seed*.6+seed*.22)*sample.data.length+(t-time)*sample.rate*.08,Math.round(t*rate),length,speed,pan,env*.085*activity,.009+.16*ch[1]);
  }}
  // Cap note count and duration; resonator frequencies stay bounded for the output sample rate.
  for(const note of e.notes){
   const start=Math.max(0,Math.floor(note.time*rate)),end=Math.min(n,Math.ceil((note.time+Math.min(1.45,note.duration+.45))*rate));
   if(end<=start)continue;
   const f=clamp(note.f,28,2600),lg=Math.sqrt((1-note.pan)*.5),rg=Math.sqrt((1+note.pan)*.5),decay=.9983+note.strength*.0011,c1=2*Math.cos(TAU*f/rate)*decay,c2=2*Math.cos(TAU*f*1.502/rate)*decay;
   let y1=0,y2=0,z1=0,z2=0,lp=0,phase=0,rng=Math.floor(note.seed*4294967295)>>>0;
   for(let i=start;i<end;i++){const t=i/rate-note.time,env=sm(t/.024)*Math.exp(-t/(.16+note.duration*.34));
    rng=(Math.imul(rng,1664525)+1013904223)>>>0;const raw=sample?read(sample,note.seed*sample.data.length+t*sample.rate*.72):(rng/4294967296*2-1)*.13;
    lp+=.07*(raw-lp);const x=(raw-lp)*Math.exp(-t*15)*.0014,yn=c1*y1-decay*decay*y2+x,zn=c2*z1-decay*decay*z2+x;y2=y1;y1=yn;z2=z1;z1=zn;phase+=TAU*f/rate;
    const v=(Math.tanh(yn)*.035+Math.tanh(zn)*.025+Math.sin(phase+.45*Math.exp(-t*4)*Math.sin(phase*2.01))*.007*env)*note.strength*resonance;l[i]+=v*lg;r[i]+=v*rg;
   }
  }
 }
 // Long evolving beds: incommensurate, overlapping, reverse and pitched field fragments.
 if(samples.length)for(let time=0,j=0;time<score.duration;time+=.54,j++){
  const e=score.events.reduce((best,q)=>Math.abs(q.time-time)<Math.abs(best.time-time)?q:best,score.events[0]),sample=samples[j%samples.length],seed=rnd(j*173+13);
  if(!e)continue;const ch=e.ch,pan=(seed-.5)*1.55,len=Math.round(rate*(1.05+ch[0]*.9)),speed=(seed>.63?-1:1)*(.12+.18*ch[3]);
  grain(sample,(seed*.7+ch[1]*.2)*sample.data.length,Math.round(time*rate),len,speed,pan,(.028+.018*ch[0])*atmosphere,.008+ch[1]*.017);
 }
 // Composed gestures: asymmetric rhythmic fragments, filtered sub impacts and rising
 // inharmonic spectral textures. Timing and spectral shape inherit measured event channels.
 for(const [j,e] of score.events.entries()){
  const sample=samples.length?samples[j%samples.length]:null,ch=e.ch,seed=e.seed;
  const phrase=(j%7===0?1.0:j%7===3?.65:.26),f=clamp(e.frequency*.5,38,150);
  const steps=[0,.19,.48,.81,1.36,1.72,2.47];for(let k=0;k<steps.length;k++){
   if(rnd(j*79+k*13)>.50+ch[1]*.35)continue;
   const onset=e.time+steps[k]*(.75+.55*ch[3]),start=Math.round(onset*rate),duration=.07+.15*ch[1]+.09*rnd(k*73+j),length=Math.round(rate*duration),pan=clamp(e.pan+(rnd(k*17+j*51)-.5)*1.1,-.9,.9);
   if(sample)grain(sample,(seed*.6+rnd(k*19+j)*.23)*sample.data.length,start,length,(k%3===0?-1:1)*(1.25+ch[3]*1.8),pan,activity*.10*phrase,.12+.22*ch[1]);
   let phase=0;for(let i=Math.max(0,start);i<Math.min(n,start+length);i++){const t=i/rate-onset,env=sm(t/.006)*Math.exp(-t/(duration*.24));phase+=TAU*f*(1.7+2.2*Math.exp(-t*26))/rate;
    const v=(Math.sin(phase)*.65+Math.sin(phase*2.013)*.22)*env*.042*phrase*activity;l[i]+=v*Math.sqrt((1-pan)*.5);r[i]+=v*Math.sqrt((1+pan)*.5);}
  }
  if(j%5===0||j%7===3){
   const start=Math.max(0,Math.round(e.time*rate)),end=Math.min(n,Math.round((e.time+3.2)*rate));let phase=0,rng=Math.floor(seed*4294967295)>>>0,lp=0;
   for(let i=start;i<end;i++){const t=i/rate-e.time,env=sm(t/.30)*Math.exp(-t/1.1);phase+=TAU*(f*.66+f*.34*Math.exp(-t*3))/rate;rng=(Math.imul(rng,1664525)+1013904223)>>>0;const raw=sample?read(sample,seed*sample.data.length+t*sample.rate*.22):rng/4294967296*2-1;lp+=.012*(raw-lp);
    const v=(Math.sin(phase)*.027+Math.sin(phase*1.502+Math.sin(t*2.7)*1.3)*.013+lp*.075)*env*activity;l[i]+=v*.78;r[i]+=v*.68;}
  }
 }
 // Fixed-memory diffuse reverb; no per-sample array allocation, no huge graph cloning.
 const d0=new Float32Array(Math.round(rate*.131)),d1=new Float32Array(Math.round(rate*.193)),d2=new Float32Array(Math.round(rate*.277)),d3=new Float32Array(Math.round(rate*.367));
 let h0=0,h1=0,h2=0,h3=0,f0=0,f1=0,f2=0,f3=0,peak=0;
 for(let i=0;i<n;i++){const a=l[i],b=r[i],o0=d0[h0],o1=d1[h1],o2=d2[h2],o3=d3[h3],mean=(o0+o1+o2+o3)*.5;
  f0=.66*f0+.34*(o0-mean);f1=.66*f1+.34*(o1-mean);f2=.66*f2+.34*(o2-mean);f3=.66*f3+.34*(o3-mean);
  d0[h0]=a*.18+f0*.84;d1[h1]=b*.18+f1*.84;d2[h2]=b*.17+f2*.84;d3[h3]=a*.17+f3*.84;
  h0=(h0+1)%d0.length;h1=(h1+1)%d1.length;h2=(h2+1)%d2.length;h3=(h3+1)%d3.length;
  const fade=sm(i/rate/.8)*(1-sm((i/rate-score.duration+2.6)/2.6));l[i]=Math.tanh((a+.45*o0+.28*o2)*1.8)*fade;r[i]=Math.tanh((b+.45*o1+.28*o3)*1.8)*fade;peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
 }
 const gain=peak>1e-5?Math.min(4,.80/peak):1;for(let i=0;i<n;i++){l[i]*=gain;r[i]*=gain;}
 return {rate,l,r};
}
if(typeof self!=='undefined'&&typeof self.postMessage==='function')self.onmessage=({data})=>{try{const result=synthesize(data.score,data.samples);self.postMessage(result,[result.l.buffer,result.r.buffer]);}catch(e){self.postMessage({error:e.message});}};
