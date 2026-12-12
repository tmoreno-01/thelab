'use strict';

// Coordinates are in paint-space. The visible field is 24 by 9 and
// z increases towards the viewer. One row per stroke feeds both cameras.
const maxStrokes=164, slices=108, ribs=70, rowCount=slices+1;
const score=new Float32Array(maxStrokes*rowCount*12);
const strokes=[], currents=[], eddies=[];
const {sin,cos,abs,exp,sqrt,min,max,PI}=Math;
const tau=2*PI;
const mix=(a,b,f)=>a+(b-a)*f;
const clamp=(x,low,high)=>min(high,max(low,x));
const bell=x=>exp(-x*x);
let random, broadCount, clock, nextWhorl, nextSurge, surge, lastTime;

function randomSource(seed) {
  let x=seed|0;
  return ()=>{
    x=(Math.imul(x,1664525)+1013904223)|0;
    return (x>>>0)/4294967296;
  };
}
const range=(a,b)=>mix(a,b,random());
const pick=a=>a[Math.floor(random()*a.length)];
const sign=()=>random()<.5?-1:1;

// A vortex has a finite lifetime. The core drifts, pulling its neighbours
// into a turn. Two opposing cores produce a jet between them.
function whirl(t,x,y,radius,spin,life,vx,vy) {
  eddies.push({t,x,y,radius,spin,life,vx,vy});
}
function weather(t) {
  if(t>=nextWhorl) {
    const x=range(2,22),y=range(.5,8.5),r=range(1.45,3.6);
    const a=random()*tau,s=range(.22,.68);
    const spin=sign()*range(1.45,2.9);
    whirl(t,x,y,r,spin,range(5,11),s*cos(a),s*sin(a));
    if(random()<.48) whirl(t,x+r*sin(a),y-r*cos(a),r*.81,-spin,range(4,8),s*cos(a),s*sin(a));
    nextWhorl=t+range(1.1,2.55);
  }
  if(t>=nextSurge) {
    const a=range(-.74,.74)+(random()<.5?PI:0);
    surge={x:range(7,17),y:range(2,7),dx:cos(a),dy:sin(a),t,life:range(4,7),power:range(2.3,3.75)};
    nextSurge=t+surge.life+range(1,5);
  }
  for(let i=eddies.length-1;i>=0;i--){
    const e=eddies[i],age=t-e.t;
    if(age>=e.life) {eddies.splice(i,1);continue;}
    e.cx=e.x+age*e.vx;
    e.cy=e.y+age*e.vy;
    e.strength=e.spin*sin(PI*max(0,age/e.life));
  }
}

// Sample shared velocity and lift at every joint. Two depth layers
// travel in different directions. All depths feel the same local eddies.
let fx,fy,fz;
function field(x,y,z,t) {
  fx=.48*sin(y*1.16+.36*t)+.37*sin(.53*y-.22*t+z);
  fy=.54*cos(x*.72-.43*t)+.31*sin(.28*x+.81*y+.22*t);
  fz=.46*sin(.64*x+.6*y-.61*t);
  for(let i=0;i<eddies.length;i++){
    const e=eddies[i];
    const dx=(x-e.cx)/e.radius,dy=(y-e.cy)/e.radius;
    const rr=dx*dx+dy*dy;
    if(rr>6) continue;
    const k=e.strength*exp(-rr);
    fx-=dy*k*1.9;
    fy+=dx*k*1.9;
    fz+=k*(.54-rr)*.8;
  }
  const p=surge,u=(t-p.t)/p.life;
  if(u<1){
    const x0=x-p.x,y0=y-p.y;
    const a=x0*p.dx+y0*p.dy, b=y0*p.dx-x0*p.dy;
    const k=p.power*sin(PI*u)*bell((a-(u-.5)*20)/5)*bell(b/3.5);
    fx+=k*(p.dx-p.dy*b*.31);
    fy+=k*(p.dy+p.dx*b*.31);
    fz+=k*b*.36;
  }
}

// Dragging entrains the paint in the direction of travel. A tap makes
// the surrounding currents roll over one another.
function stir(x,y,dx,dy) {
  const length=sqrt(dx*dx+dy*dy);
  if(length>.08){
    const k=min(1.8,1/length);
    whirl(clock,x-dy*k,y+dx*k,1.64,3.6,1.7,dx*k,dy*k);
    whirl(clock,x+dy*k,y-dx*k,1.64,-3.6,1.7,dx*k,dy*k);
  } else {
    whirl(clock,x,y,2.46,sign()*5,3.5,range(-.36,.36),range(-.3,.3));
  }
  if(eddies.length>32) eddies.splice(0,eddies.length-32);
}

const colours=[0,1,1,2,3,3,4,5,6,6,7,7,8];
const companions=[[3,8,6],[5,7,4],[6,4,3],[0,6,8],[7,2,6],[1,7,2],[3,2,8],[4,5,1],[3,6,0]];

function brush(colour,width) {
  return {colour,width,seed:range(.01,41),phase:random()*tau,tempo:range(.46,1.22),
    roll:range(.35,1.1),head:range(.08,1.12),tail:range(.03,.93),turn:sign()};
}
function current(index,big) {
  const width=big ? range(.67,1.39) : range(.26,.72);
  const length=big ? range(7.3,13.8) : range(4.15,8.85);
  const links=big ? 21 : 15;
  const x=1+22*((.5+index*.61803399)%1), y=range(.15,8.85);
  const z=range(-1.25,2.9);
  const angle=random()*tau, curve=range(-.24,.24);
  const speed=range(1.04,1.97)*(big ? 1.06 : 1.15);
  // Seed with curved, evenly spaced joints before the warm-up.
  const joints=[];
  let px=x,py=y;
  for(let i=0;i<=links;i++){
    joints.push({x:px,y:py,z:z+.4*sin(i*.25+angle),pressure:0,lift:0});
    px-=cos(angle-i*curve)*length/links;
    py-=sin(angle-i*curve)*length/links;
  }
  const b=brush(pick(colours),width);
  return {...b,joints,links,rest:length/links,angle,speed,pace:speed,
    depth:z,turnRate:0,swirl:range(-.8,.8),nextTurn:range(-3,1),
    breath:range(.33,.69)*sign(),preferred:random()*tau};
}

function compose(seed) {
  random=randomSource(seed);
  let count=96+Math.floor(random()*(maxStrokes-95));
  if(count===strokes.length) count=count===maxStrokes?96:count+1;
  strokes.length=currents.length=eddies.length=0;
  // Long, slow countercurrents cover the field beneath the free strokes.
  for(let i=0;i<6;i++)
    strokes.push({...brush([7,3,0,7,8,3][i],2.28),band:i,turn:i%2?1:-1});
  const large=24+Math.floor(random()*9);
  const independent=large+19+Math.floor(random()*10);
  for(let i=0;i<independent;i++){
    const b=current(i,i<large);
    currents.push(b);
    strokes.push(b);
  }
  broadCount=large+6;
  // Smaller streaks follow segments of a moving path. Each can wind to
  // the far side, separate from the parent and return on the near side.
  while(strokes.length<count){
    const parent=pick(currents), span=range(.27,.89);
    const b=brush(random()<.76?pick(companions[parent.colour]):pick(colours),
      range(.1,.4)*(.4+parent.width*.85));
    strokes.push({...b,parent,span,offset:range(0,1-span),
      winding:range(1.7,5.65)*sign(),radius:parent.width*range(.76,1.47)+.18});
  }
  nextWhorl=nextSurge=clock=-4;
  lastTime=0;
  for(let i=0;i<100;i++) step(.04);
}


// A spatial hash keeps interaction local. Each entry is a small section
// of another brush, with its direction, depth and thickness.
const grid=Array.from({length:18*11},()=>[]);
const col=x=>clamp(Math.floor(x/2)+3,1,16);
const row=y=>clamp(Math.floor(y/2)+3,1,9);
function neighbours() {
  for(const bin of grid) bin.length=0;
  for(const b of currents){
    const p=b.joints;
    for(let i=0;i<b.links;i+=2){
      const a=p[i],c=p[i+1];
      a.owner=b;
      a.sx=a.x; a.sy=a.y; a.sz=a.z;
      a.tx=(a.x-c.x)/b.rest; a.ty=(a.y-c.y)/b.rest;
      grid[row(a.y)*18+col(a.x)].push(a);
    }
  }
}

function forces(b,j,leading,dt) {
  field(j.x,j.y,j.z,clock);
  const centre=col(j.x)+18*row(j.y);
  let pressure=0,px=0,py=0,pz=0;
  for(let r=centre-18;r<=centre+18;r+=18) for(let n=r-1;n<=r+1;n++){
    const bin=grid[n];
    for(let k=0;k<bin.length;k++){
      const other=bin[k];
      if(other.owner===b) continue;
      const x=j.x-other.sx,y=j.y-other.sy;
      const radius=.46+.8*(b.width+other.owner.width);
      const distance=x*x+y*y;
      if(distance>=radius*radius) continue;
      const z=j.z-other.sz;
      const overlap=1-distance/(radius*radius);
      const weight=overlap*overlap/(1+z*z);
      pressure+=weight;
      // At a crossing, separate in depth and deflect sideways. The
      // moving flanks of a wide stroke also draw nearby tips along.
      px+=weight*x;
      py+=weight*y;
      pz+=weight*z/(abs(z)+.18);
      if(leading){
        const follow=weight*.51*other.owner.width;
        fx+=follow*other.tx; fy+=follow*other.ty;
      }
    }
  }
  const factor=1/(1+.31*pressure);
  fx+=px*factor*1.37; fy+=py*factor*1.37;
  fz+=pz*factor*1.65;
  j.pressure=mix(j.pressure,pressure*factor,1-exp(-dt*6));
}

function advance(b,dt) {
  const head=b.joints[0];
  if(clock>=b.nextTurn){
    b.swirl=range(-.94,.94);
    b.nextTurn=clock+range(1.15,4.6);
    b.preferred+=range(-2.2,2.2);
    b.targetPace=b.speed*range(.61,1.58);
    b.depth=range(-.36,4.25);
  }
  forces(b,head,true,dt);
  // Bend before reaching a boundary, without reflecting, teleporting
  // or wrapping. A stroke may travel outside the visible crop mid-turn.
  const bank=(v,limit)=>max(0,1.65-v)-max(0,1.65+v-limit);
  const pullX=1.58*bank(head.x,24);
  const pullY=1.51*bank(head.y,9);
  const vx=fx+pullX+.86*cos(b.preferred);
  const vy=fy+pullY+.86*sin(b.preferred);
  const c=cos(b.angle),s=sin(b.angle);
  const error=Math.atan2(vy*c-vx*s,vx*c+vy*s);
  const spin=b.swirl+.42*sin(clock*b.tempo+b.phase);
  const limit=clamp(.75*b.pace/(b.width+.46),.67,1.78)+.24*min(2,abs(pullX)+abs(pullY));
  const rate=clamp(error*1.13+spin/(1+abs(pullX)+abs(pullY)),-limit,limit);
  b.turnRate=mix(b.turnRate,rate,1-exp(-dt*3.2));
  b.angle+=dt*b.turnRate;
  const carried=clamp(.38*(fx*c+fy*s),-.47,1.18);
  // The passage of a current leaves a quieter region behind it.
  // Each brush also gathers and releases at its own rate.
  const wave=sin(head.x*.39-head.y*.35+clock*.67);
  const breath=sin(b.breath*clock+b.phase);
  const tempo=.86+.25*wave+.19*breath;
  const pace=(b.targetPace||b.speed)*tempo+carried-.065*abs(b.turnRate);
  b.pace=mix(b.pace,clamp(pace,.41,3.9),1-exp(-dt*1.63));
  head.x+=dt*b.pace*cos(b.angle);
  head.y+=dt*b.pace*sin(b.angle);
  head.lift=mix(head.lift,.65*(b.depth-head.z)+fz,1-exp(-dt*2.5));
  head.z=clamp(head.z+dt*head.lift,-2.65,4.4);

  // The paint behind the leading edge drifts in the field before
  // each link is pulled taut. This lets a fold travel down the body
  // and lets an eddy catch the middle of an already painted stroke.
  const p=b.joints;
  for(let i=1;i<=b.links;i++){
    const a=p[i-1],j=p[i];
    forces(b,j,false,dt);
    const drag=.46+.16*i/b.links;
    const dx=j.x-a.x+dt*drag*fx,dy=j.y-a.y+dt*drag*fy;
    const tx=i>1 ? (a.x-p[i-2].x)/b.rest : -cos(b.angle);
    const ty=i>1 ? (a.y-p[i-2].y)/b.rest : -sin(b.angle);
    const turn=Math.atan2(dy*tx-dx*ty,dx*tx+dy*ty);
    const limit=b.rest/(.6+.57*b.width);
    const bend=clamp(turn,-limit,limit)*exp(-dt*.8);
    const ca=cos(bend),sa=sin(bend);
    const rx=ca*tx-sa*ty,ry=ca*ty+sa*tx;
    // Transport tension down the body with a finite speed. Limit the
    // correction at a sharp bend rather than snapping the whole tail.
    const length=b.rest/max(.65,sqrt(rx*rx+ry*ry));
    const px=a.x+rx*length,py=a.y+ry*length;
    const mx=px-j.x,my=py-j.y;
    const gain=min(1,dt*4.65/max(.0001,sqrt(mx*mx+my*my)));
    j.x+=mx*gain; j.y+=my*gain;
    const travel=min(dt*b.pace/b.rest,1);
    j.lift=mix(j.lift,fz*.82-.24*j.z+.24*b.depth,1-exp(-dt*3));
    j.z=clamp(j.z+clamp(j.lift*dt+travel*(a.z-j.z),-dt*3,dt*3),-2.65,4.55);
  }
}

function step(dt) {
  clock+=dt;
  weather(clock);
  neighbours();
  for(const b of currents) advance(b,dt);
}

// Sample the same cubic spline for a stroke and its companions. Adjacent
// sections share their tangent even when the rope folds sharply.
function ribbon(b,start) {
  const current=b.parent||b;
  const p=current.joints;
  const time=clock*b.tempo, phase=time+b.phase;
  const slip=b.parent ? .4*(1-b.span)*sin(phase*.42) : 0;
  const from=b.parent ? b.offset*.55+.225*(1-b.span)+slip*.52 : 0;
  const span=b.span||1;
  const roll=sin(phase*.58);
  let offset=start;
  for(let j=0;j<=slices;j++,offset+=12){
    const u=j/slices;
    let x,y,z,width,angle;
    if(b.band!==undefined){
      // These traverse the whole screen behind the free-moving folds.
      const along=(u-.5)*39;
      const drift=along*b.turn+clock*.91;
      x=12+along+sin(phase*.26)*2;
      y=b.band*1.87-.25+1.04*sin(drift*.53+b.phase)+.48*sin(drift*.98-time*.73);
      z=-3.35+.59*cos(drift*.59+phase*.56);
      angle=.58*sin(drift*.46+phase*.32);
      width=b.width*(1+.18*cos(drift*.84));
    }else{
      const t=(from+u*span)*current.links;
      const i=min(current.links-1,Math.floor(t)),v=t-i;
      const a=p[max(0,i-1)],c=p[i],d=p[i+1],e=p[min(i+2,current.links)];
      const w0=(1-v)**3/6, w1=(4-6*v*v+3*v*v*v)/6;
      const w3=v*v*v/6, w2=1-w0-w1-w3;
      x=w0*a.x+w1*c.x+w2*d.x+w3*e.x;
      y=w0*a.y+w1*c.y+w2*d.y+w3*e.y;
      z=w0*a.z+w1*c.z+w2*d.z+w3*e.z;
      const squeeze=w0*a.pressure+w1*c.pressure+w2*d.pressure+w3*e.pressure;
      if(b.parent){
        const w=phase*.62+b.winding*u;
        const r=b.radius*(.91+.32*sin(u*7.-phase*.69));
        const k0=(1-v)*(1-v),k1=1+2*v*(1-v),k2=v*v;
        const dx=k0*(c.x-a.x)+k1*(d.x-c.x)+k2*(e.x-d.x);
        const dy=k0*(c.y-a.y)+k1*(d.y-c.y)+k2*(e.y-d.y);
        const side=r*cos(w)/max(current.rest*1.96,sqrt(dx*dx+dy*dy));
        x-=dy*side; y+=dx*side;
        z+=r*sin(w)*1.04;
      }
      z+=.47*sin(phase*.76-u*7.2)+.28*sin(4*u-phase*.51);
      const belly=min(1,4*u,4*(1-u));
      const taper=mix(u<.5?b.head:b.tail,1,belly*(2-belly));
      width=b.width*taper*(1+.27*sin(u*10.4-phase)+.19*cos(4*u+phase*.34))/
        (1+.13*squeeze);
      angle=b.roll*(.86*cos(phase*.66-u*6.6)+.53*sin(u*10.4+phase*.54))+
        .32*roll+current.turnRate*.27*(1-u);
    }
    score[offset]=x; score[offset+1]=y; score[offset+2]=z;
    score[offset+3]=width; score[offset+4]=angle;
  }
  // The frame is taken from the final path, including the satellite
  // motion, so twisting light and pigment stay attached to the paint.
  for(let j=0;j<=slices;j++){
    const at=start+j*12;
    const l=j===0 ? at : at-12;
    const r=j===slices ? at : at+12;
    const dx=score[r]-score[l],dy=score[r+1]-score[l+1];
    const inv=1/max(.004,sqrt(dx*dx+dy*dy));
    score[at+5]=-dy*inv; score[at+6]=dx*inv;
  }
  score[start+7]=b.seed; score[start+8]=b.colour; score[start+9]=roll;
}

function animate(time) {
  const elapsed=time-lastTime;
  const n=Math.ceil(elapsed*48);
  for(let i=0;i<n;i++) step(elapsed/n);
  lastTime=time;
  for(let i=0;i<strokes.length;i++) ribbon(strokes[i],i*rowCount*12);
}
