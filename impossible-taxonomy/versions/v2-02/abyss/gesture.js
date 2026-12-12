// Four independent processes share a body. Travel has inertia, unfolding
// and scale are spring tracks, torsion and squeeze have a second clock,
// and pressure runs in either direction down the local material axis.
const {abs,cos,sin,exp,hypot,PI}=Math
const sign=(r)=>r()<.5?-1:1
const limit=(x,a,b)=>Math.min(b,Math.max(a,x))
const ease=x=>{x=limit(x,0,1);return x*x*(3-2*x)}
const sample=(a,r)=>a[Math.floor(r()*a.length)]
const opposite=(x,r)=>abs(x)>.13?-Math.sign(x):sign(r)

// A semi-implicit damped spring. Goals can reverse before a stroke finishes.
// Retaining momentum at the switch gives a short overshoot and recovery.
function track(value){return {value,v:0}}
function chase(s,goal,dt,w,z=.75){
  const f=dt*w,k=1+2*z*f+f*f
  s.v=(s.v+f*w*(goal-s.value))/k
  return s.value+=dt*s.v
}
export function beginGesture(b,r,t=0){
  const axis=[0,0,0,0,0,1,1,0,0,1,1,0,0,0,1,0,2,1,1,2,0,2,2,0,0,1][b.family]??0
  const g=b.gesture={
    r, axis:((r()<.73?axis:Math.floor(r()*3))+.5)/3,
    growth:track(.38+.57*r()),scale:track(.81+.27*r()),
    extension:track(r()-.5),twist:track(r()-.5),bend:track(r()-.5),pinch:track(r()-.5),
    tumble:track(0),spin:track(b.spin),surge:track(0),
    opening:null,knot:null,pressure:null,travel:null,changes:0
  }
  // Stagger the initial phases without marching the simulation forward.
  for(const key of ['opening','knot','pressure'])start(b,key,t-r()*.72)
  return g
}
function start(b,key,t){
  const g=b.gesture,r=g.r,prev=g[key],dir=sign(r)
  const turn=prev&&r()<.64?-prev.dir:dir
  if(key==='opening'){
    const open=prev?(prev.goal<.57||r()<.19):g.growth.value<.68
    const goal=open?.85+.15*r():.12+.29*r()
    const time=.86+3.65*r()**1.55
    // Some shapes put on volume as their folds close, like concertinas.
    const expand=r()<.23?!open:open
    g.opening={t,time,goal,dir,target:expand?1.03+.23*r():.58+.3*r(),
      reach:dir*(.43+.57*r()),kick:r()<.4?.21*r():0, lag:r()*.26}
  }else if(key==='knot'){
    const time=1.1+3.76*r()**1.45
    const mode=sample(['bend','ring','twist','pinch','snap','roll'],r)
    const twist=turn*(mode==='twist'||mode==='snap'?.84+.16*r():.2+.6*r())
    g.knot={t,time,dir:turn,mode,twist,
      bend:sign(r)*(mode==='bend'?.99:r()*.86),pinch:dir*(mode==='pinch'?.97:.19+.57*r()),
      spin:turn*(mode==='roll'?.63+.35*r():.05+.25*r()),tumble:dir*(.08+.26*r())}
  }else{
    const time=1.+r()**1.5*3.9
    g.pressure={t,time,dir:turn,power:dir*(.5+.5*r()),width:.23+.42*r(),pause:.08+1.67*r()}
  }
  g.changes++
}

export function form(b,t,dt,wave,ebb,data,i){
  const g=b.gesture
  for(const key of ['opening','knot','pressure']){
    const v=g[key]
    if(t-v.t>=v.time+(v.pause||0))start(b,key,t)
  }
  const a=g.opening,k=g.knot,q=g.pressure
  const u=limit((t-a.t)/a.time,0,1),v=limit((t-k.t)/k.time,0,1)
  const f=limit((t-q.t)/q.time,0,1)
  const kick=a.kick*ease(u/.29)*(1-ease((u-.36)/.45))
  const fast=3.45/a.time+1.3
  const press=q.power*ease(f/.19)*ease((1-f)/.21)
  const pulse=chase(g.surge,b.burst,dt,11,.82)
  // Timing offsets separate the lifting of the folds from the swelling
  // of the main surface. The immediate response is to incoming pressure.
  const grown=chase(g.growth,a.goal+wave*.28+kick+b.hold,dt,fast*1.27,.61)
  const size=chase(g.scale,a.target+kick*.64-wave*.078,dt,fast*1.2,.68)
  const reach=chase(g.extension,a.reach+.19*wave,dt,fast*(u<a.lag?.41:1.65),.65)
  const rate=(k.mode==='snap'?8.6:2.42+3.5/k.time)
  const roll=chase(g.twist,k.twist+wave*.39,dt,rate,.55)
  const bend=chase(g.bend,k.bend+wave*.38,dt,rate*(v<.22?.59:1.18),.73)
  const pinch=chase(g.pinch,k.pinch-.28*press-.17*b.stress,dt,rate*.83,.64)
  b.spin=chase(g.spin,k.spin*(b.state==="swirl"?1.62:b.state==="suspension"?.15:1),dt,3.4)
  b.tumble=chase(g.tumble,k.tumble,dt,3.05)
  b.scale=b.size*(.001+.999*ease(b.age/b.growTime))*(1-ebb)*limit(size,.48,1.34)
  b.extension=limit(grown,.105,1.04)
  data[i+8]=b.maturity*b.extension*(1-ebb)
  data[i+9]=limit(.17+.56*b.pulse+.21*b.stress+.37*abs(wave)+.23*abs(press),0,1)
  data[i+19]=limit(.5+.38*bend+.16*(b.fold-.5),0,1)
  data[i+23]=limit(pulse,0,1)
  data[i+24]=limit(reach,-1,1)
  data[i+25]=limit(roll,-1,1)
  data[i+26]=limit(bend,-1,1)
  data[i+27]=limit(pinch,-1,1)
  data[i+28]=press
  data[i+29]=q.dir*(3.2*f-1.6)
  data[i+30]=q.width
  data[i+31]=g.axis
}

// Pick a passage relative to the lens and the current heading. Steering
// seeks a moving target. Contacts, acceleration limits and crossing currents
// can pull the shape away from its route. A new route starts wherever it is.
const paths=['sweep','climb','approach','tide','dive','skate','whirl','hang','slant','slalom']
function passage(b,t,camera,aspect){
  const g=b.gesture,r=g.r
  const h=limit((camera[2]-b.z)*.367,1.5,8)
  const x=(b.x-camera[0])/(h*aspect),y=(b.y-camera[1])/h
  const prev=g.travel?.mode
  let mode=sample(paths,r)
  if(mode===prev)mode=sample(paths,r)
  if(abs(x)>1.18||abs(y)>1.22)mode=abs(x)>abs(y)?'sweep':'climb'
  if(b.z<-12&&r()<.52)mode='approach'
  if(b.z>1.6&&r()<.45)mode='dive'
  const sx=opposite(x,r),sy=opposite(y,r)
  let nx=sx*(.36+.64*r()),ny=sy*(.36+.68*r())
  let z=[-.35,-3.8,-9][b.lod]+(r()-.5)*3.35
  let arc=sign(r)*(.11+.35*r()),speed=.85+.88*r(),turns=1
  switch(mode){
    case 'sweep': nx=sx*(.96+.39*r());ny=(r()-.5)*1.18;speed+=.57;break
    case 'climb': ny=sy*(1+.45*r());nx=(r()-.5)*1.39;speed+=.31;break
    case 'dive': z=Math.max(-14,b.z-3.1-4.6*r());arc*=.63;break
    case 'approach':
      z=b.lod===2?-3.75-.9*r():1.15+.98*r()
      nx*=.58;ny*=.68;speed+=.33;break
    case 'tide': nx=x*.61+sx*.19;ny=sy*.96;arc*=1.41;break
    case 'whirl': nx=limit(x*.23,-.6,.6);ny=y*.22;arc=sign(r)*(.47+.19*r());turns=2;break
    case 'slalom': turns=2;arc*=.85;break
    case 'skate': nx=sx*.93;ny=.7*y;speed=2.06+.92*r();arc*=.35;break
    case 'hang': nx=x*.65;ny=y*.65;z=b.z+(r()-.5)*1.7;speed=.36;arc*=.39;break
  }
  if(b.lod===2)z=Math.min(z,-3.4)
  const w=.367*(7.25-z)
  const dx=nx*w*aspect+camera[0]-b.x,dy=ny*w+camera[1]-b.y,dz=z-b.z
  const dist=hypot(dx,dy,dz)
  const time=limit(dist/(speed*(.91+.086*h)),2.7,8.7)
  const n=Math.max(.1,hypot(dx,dy))
  g.travel={mode,t,time,dx,dy,dz,x:b.x,y:b.y,z:b.z,arc:arc*Math.min(4.4,h),turns,
    px:-dy/n,py:dx/n,depth:(r()-.5)*Math.min(3.3,h),responsive:1.2+.74*r()}
}
export function steer(b,t,camera,aspect){
  const g=b.gesture
  if(!g.travel||t>=g.travel.t+g.travel.time)passage(b,t,camera,aspect)
  const path=g.travel,u=limit((t-path.t)/path.time,0,1)
  const p=.46*u+.54*ease(u)
  const dp=(.46+3.24*u*(1-u))/path.time
  const angle=PI*path.turns*u
  const arc=path.arc*sin(angle)
  const da=path.arc*PI*path.turns*cos(angle)/path.time
  const lift=path.depth*sin(PI*u)
  const dl=path.depth*PI*cos(PI*u)/path.time
  const x=path.x+path.dx*p+path.px*arc-b.x
  const y=path.y+path.dy*p+path.py*arc-b.y
  const z=path.z+path.dz*p+lift-b.z
  const vx=path.dx*dp+path.px*da,vy=path.dy*dp+path.py*da,vz=path.dz*dp+dl
  const k=path.responsive
  const fx=(vx-b.vx)*k+x*1.1,fy=(vy-b.vy)*k+y*1.1,fz=(vz-b.vz)*k+z*.92
  const cap=Math.min(1,(3.9+.86*b.lod)/Math.max(.01,hypot(fx,fy,fz)))
  return [fx*cap,fy*cap,fz*cap]
}
