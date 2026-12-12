// A rumour consists of one moving copy and the memories left at each stop.
// Traces and pointer positions use garden coordinates (positive Y is up).
function makeRumour(leaf,heads,width,height,seed,history) {
  const {sin,cos,min,max,hypot,PI}=Math;
  const tau=2*PI, steps=64, beat=2.72;
  const clamp=x=>max(0,min(x,1));
  const smooth=x=>clamp(x)**2*(3-2*clamp(x));
  const mix=(x,y,t)=>x+(y-x)*t;
  const arc=(a,r)=>[r*cos(a),r*sin(a)];
  const sum=(a,b)=>[a[0]+b[0],a[1]+b[1]];
  const blend=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];
  const turn=([x,y],a)=>[x*cos(a)-y*sin(a),x*sin(a)+y*cos(a)];
  const len=([x,y])=>hypot(x,y);
  const times=(v,k)=>[v[0]*k,v[1]*k];
  const sample=(path,f)=>{
    const i=clamp(f)*(path.length-1);
    return blend(path[Math.floor(i)],path[Math.ceil(i)],i%1);
  };
  function normalise(path){
    const origin=path[0];
    const local=path.map(([x,y])=>[x-origin[0],y-origin[1]]);
    const radius=max(.00001,...local.map(len));
    return local.map(v=>times(v,1/radius));
  }
  // Resample by distance. A long pause of the hand cannot occupy a whole copy.
  function equalise(raw){
    const lengths=[0];
    for(let i=1;i<raw.length;i++){
      lengths.push(lengths[i-1]+hypot(raw[i][0]-raw[i-1][0],raw[i][1]-raw[i-1][1]));
    }
    if(lengths.at(-1)<14)return handwriting(0);
    let j=1;
    return normalise(Array.from({length:steps},(_,i)=>{
      const d=lengths.at(-1)*i/(steps-1);
      while(j<raw.length-1 && lengths[j]<d)j++;
      return blend(raw[j-1],raw[j],(d-lengths[j-1])/max(.0001,lengths[j]-lengths[j-1]));
    }));
  }
  function handwriting(k){
    return normalise(Array.from({length:steps},(_,i)=>{
      const u=i/(steps-1),a=u*tau;
      return turn(k===0?[sin(a),.51*sin(2*a+.34)]:
        k===1?arc(1.53*a,.17+.83*u):[.85*sin(2*a),.75*sin(a+.6)],.47);
    }));
  }
  // Each species misreads a different property. Every transformation reads
  // only the preceding copy. The original is kept purely for comparison.
  function copy(path,plant,generation){
    const a=plant.phase+.73*generation;
    const altered=path.map((p,i)=>{
      const t=i/(steps-1),u=t*tau;
      const prev=path[max(0,i-3)],next=path[min(steps-1,i+3)];
      const d=blend(p,blend(prev,next,.5),.44);
      switch(plant.opening){
        case 0: return turn(d,.82*sin(u+a)+.24);                  // fold
        case 1: return blend(d,sample(path,t*.63),.42);         // lag
        case 2: return sum(d,arc(2*u+a,.22*sin(PI*t)));         // scatter
        case 3: return [d[0]+.4*d[1],d[1]*-.85];                // reflect
        case 4: return turn(d,1.21*t-.32);                       // wind
        default:return blend(d,path[steps-1-i],.28);            // answer backwards
      }
    });
    // A little hand tremor changes with each retelling. Cap length and scale
    // so even a single straight stroke can survive an overnight installation.
    return normalise(altered.map((p,i)=>{
      const t=i/(steps-1);
      return turn(sum(p,arc(tau*t+a,.113*sin(PI*t))),.23*sin(a));
    }));
  }
  let source,trace,holder,next,number,started,stroke=null;
  // Small flowers echo their nearest large neighbour a little later. Only
  // the large flowers can change the line or choose the next destination.
  const echoes=new Map(heads.map(id=>[id,[]]));
  for(const f of leaf){
    if(f.opening<0 || f.focus===2)continue;
    let best=Infinity,main;
    for(const id of heads){
      const p=leaf[id].p,d=hypot(f.p[0]-p[0],f.p[1]-p[1]);
      if(d<best){best=d;main=id;}
    }
    echoes.get(main).push({f,delay:min(1.6,best/410)});
  }
  const visited=new Map();
  const layer=document.getElementById('thread'),pen=layer.getContext('2d');
  const readout=document.getElementById('edition');
  const W=layer.width,H=layer.height;
  const magnify=W/width;
  function glyph(path){
    const x=path.map(p=>p[0]),y=path.map(p=>p[1]);
    const X=(min(...x)+max(...x))/2,Y=(min(...y)+max(...y))/2;
    const zoom=min(48/(max(...x)-min(...x)||.001),29/(max(...y)-min(...y)||.001));
    return path.map(([a,b])=>[(28+(a-X)*zoom).toFixed(2),(18-(b-Y)*zoom).toFixed(2)].join(',')).join(' ');
  }
  function report(){
    document.querySelector('#original').setAttribute('points',glyph(source));
    document.querySelector('#copy').setAttribute('points',glyph(trace));
    readout.textContent=number?'Copy '+String(number).padStart(2,'0'):'Source';
  }
  function choose(){
    // The last sweep points to the next listener. An unvisited flower
    // eventually outweighs direction, keeping the whole garden in play.
    const sweep=blend(trace[steps-1],trace[steps-4],.35);
    const v=sum(sweep,times(trace[steps-14],-1));
    let best=Infinity,chosen;
    for(const id of heads){
      if(id===holder)continue;
      const a=leaf[id].p,b=leaf[holder].p;
      const age=number-(visited.get(id)??-3);
      const dx=a[0]-b[0],dy=a[1]-b[1];
      const d=hypot(dx,dy);
      const alignment=(dx*v[0]+dy*v[1])/max(.001,d*len(v));
      const score=(d+93)*(1-.53*alignment)/(1+.24*age)**1.67+(age<=2?width*2:0);
      if(score<best){chosen=id;best=score;}
    }
    return chosen;
  }
  function learn(id,path,when){
    const f=leaf[id];
    f.former=f.memory;
    f.memory=path;
    f.learned=when;
    for(const {f:echo,delay} of echoes.get(id)){
      echo.pending={path,when:when+delay};
    }
    visited.set(id,number);
    holder=id;
    next=choose();
    report();
  }
  function nearest(x,y){
    return heads.reduce((best,id)=>{
      const f=leaf[id];
      const distance=hypot(x-f.p[0]-f.shift[0],y-f.p[1]-f.shift[1])/Math.sqrt(f.bend);
      return distance<best.distance?{distance,id}:best;
    },{distance:Infinity}).id;
  }

  for(const [i,f] of leaf.entries()){
    f.shift=[0,0];
    f.lag=[0,0];
    f.memory=handwriting(i%3);
    f.former=f.memory;
    f.gesture=[0,0];
    f.learned=-8-f.phase;
  }
  source=history?.source||handwriting(seed%3);
  trace=history?.trace||source;
  number=history?.number||0;
  started=history?.started??-.21;
  if(history) heads.forEach((id,i)=>{
    if(history.memories[i])Object.assign(leaf[id],history.memories[i]);
    if(history.visits[i]!=null)visited.set(id,history.visits[i]);
  });
  learn(heads[history?.index]??heads[0],trace,started);
  function advance(now){
    if(stroke)return;
    while(now>=started+beat){
      started+=beat;
      number++;
      trace=copy(trace,leaf[next],number);
      learn(next,trace,started);
    }
  }
  function begin(x,y) {
    stroke={points:[[x,y]],id:nearest(x,y)};
  }
  function move(x,y) {
    if(!stroke)return;
    const a=stroke.points.at(-1);
    if(hypot(a[0]-x,a[1]-y)>1.7){
      stroke.points.push([x,y]);
      if(stroke.points.length>2048)stroke.points=stroke.points.filter((_,i)=>i%2===0);
    }
  }
  function end(clock) {
    if(!stroke)return;
    source=equalise(stroke.points);
    trace=source;
    number=0;visited.clear();
    started=clock;
    learn(stroke.id,source,started);
    stroke=null;
  }
  function cancel(){stroke=null;}
  function snapshot(){
    return {source,trace,number,started,index:heads.indexOf(holder),
      memories:heads.map(id=>({memory:leaf[id].memory,learned:leaf[id].learned})),
      visits:heads.map(id=>visited.get(id))};
  }

  function animate(now,dt,state){
    advance(now);
    const progress=clamp((now-started)/beat);
    const flight=smooth((progress-.68)/.32);
    const active=stroke?.id??holder;
    const ease=1-Math.exp(-dt*10);
    for(let i=0;i<leaf.length;i++){
      const f=leaf[i],k=i*80,[x,y]=f.p;
      const t=now*f.tempo+f.phase;
      const breeze=sin(now*.69-y*.004)+.62*sin(now*.47+x*.006);
      if(f.opening<0){
        state[k+8]=breeze*21+11*sin(t*.74);
        state[k+9]=13*cos(t*.78+y*.008);
        state[k+10]=.08*sin(t*.98);
        continue;
      }
      if(f.pending && now>=f.pending.when){
        f.former=f.memory;
        f.memory=f.pending.path;
        f.learned=f.pending.when;
        f.pending=null;
      }
      const age=now-f.learned;
      const reciting=age>=0 && age<beat;
      const heat=stroke && active===i?1:reciting?(f.focus===2?1:.48)*sin(PI*clamp(age/beat))**.7:0;
      const cycle=.5-.5*cos(t*.95+.85);
      const index=reciting?smooth(age/(beat*.68)):cycle;
      const weight=reciting?1-smooth((age/beat-.7)/.3):0;
      let gesture=blend(sample(f.memory,cycle),sample(f.memory,index),weight);
      if(stroke?.id===i){
        const start=stroke.points[0],end=stroke.points.at(-1);
        const dir=[end[0]-start[0],end[1]-start[1]];
        gesture=times(dir,1/max(f.bend*.81,len(dir)));
      }
      // The tip trails the stem, including across the seam between memories.
      f.gesture=blend(f.gesture,gesture,ease);
      gesture=f.gesture;
      const amplitude=(.315+.46*heat)*f.bend;
      const shift=sum(times(gesture,amplitude),[
        12*breeze+.18*f.bend*sin(t*.75+.3),
        .18*f.bend*cos(.64*t)+8*sin(t*.89+x*.01)
      ]);
      if(f.focus===2){
        const margin=.41*f.bend;
        shift[0]=max(margin-x,min(width-margin-x,shift[0]));
        shift[1]=max(margin-y,min(height-margin-y,shift[1]));
      }
      f.shift=blend(f.shift,shift,ease);
      f.lag=blend(f.lag,f.shift,1-Math.exp(-dt*3.7));
      state[k+8]=f.shift[0];state[k+9]=f.shift[1];
      state[k+10]=.32*sin(.81*t)+.46*gesture[1]-.31*heat;
      state[k+11]=heat;
      state[k+12]=f.lag[0];state[k+13]=f.lag[1];
      state[k+14]=t*.94+.74*gesture[0];
      state[k+15]=.37*sin(t*.7)+.42*gesture[0]+.27*heat;
      // A spatial copy too. Sixteen samples along the remembered stroke
      // shape every petal between the core and its outer edge.
      const gain=smooth(age/.81);
      for(let j=0;j<16;j++){
        const at=Math.round(j*(steps-1)/15);
        const old=f.former[at],fresh=f.memory[at];
        state[k+16+4*j]=mix(old[0],fresh[0],gain);
        state[k+17+4*j]=mix(old[1],fresh[1],gain);
      }
    }
    paint(progress,flight);
  }

  function drawPath(points,alpha,glow){
    if(points.length<2 || alpha<.005)return;
    pen.beginPath();
    for(const [x,y] of points)pen.lineTo(x,y);
    pen.globalAlpha=alpha;
    pen.strokeStyle='#4a160875';
    pen.lineWidth=4.6;
    pen.stroke();
    pen.lineWidth=2.15;
    pen.shadowColor='#ffb320';pen.shadowBlur=glow?8:0;
    pen.strokeStyle='#fff394';pen.stroke();
    pen.shadowBlur=0;
  }
  function light(p,r,alpha){
    const [x,y]=p;
    pen.globalAlpha=alpha;
    const g=pen.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,'#fffde0');g.addColorStop(.15,'#fff3a3');
    g.addColorStop(.29,'#ffbd3977');g.addColorStop(1,'#ff8c0b00');
    pen.fillStyle=g;pen.fillRect(x-r,y-r,2*r,2*r);
  }
  function paint(progress,flight){
    pen.setTransform(1,0,0,1,0,0);
    pen.clearRect(0,0,W,H);
    pen.setTransform(magnify,0,0,-H/height,0,H);
    pen.lineCap=pen.lineJoin='round';
    if(stroke){
      drawPath(stroke.points,.98,true);
      light(stroke.points.at(-1),19,1);
      return;
    }
    const sender=leaf[holder],receiver=leaf[next];
    const b=sum(receiver.p,receiver.shift);
    const origin=sum(sender.p,times(sender.shift,mix(1,.18,smooth(progress/.2))));
    const radius=min(sender.bend*.64,origin[0]-8,origin[1]-8,width-origin[0]-8,height-origin[1]-8);
    const path=trace.map(v=>sum(origin,times(v,max(26,radius))));
    const count=Math.floor(smooth(progress/.68)*(steps-1));
    drawPath(path.slice(0,count+1),.91*(1-flight),true);
    light(sample(path,smooth(progress/.68)),36,1-flight);
    if(progress<.68)return;
    const start=path.at(-1);
    const mid=blend(start,b,.5);
    const curve=[max(36,min(width-36,mid[0]+(start[1]-b[1])*.46)),
                 max(36,min(height-36,mid[1]+(b[0]-start[0])*.46))];
    const point=t=>blend(blend(start,curve,t),blend(curve,b,t),t);
    const tail=Array.from({length:39},(_,i)=>point(flight*i/38));
    drawPath(tail,1-smooth((flight-.7)/.3),true);
    for(let j=1;j<=12;j++){
      const s=flight-j*.019;
      if(s>0)light(sum(point(s),arc(j*2.399,j*.84)),6*(1-j/15),.79*(1-flight));
    }
    light(point(flight),51,1.);
  }
  return {animate,begin,move,end,cancel,snapshot};
}
