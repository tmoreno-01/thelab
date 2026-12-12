import {beginGesture,steer,form} from './gesture.js'
// The water column. Distances are in adult mantle radii, time in seconds.
// A seed determines lineages, palettes, currents and local bursts of nutrients.
export const capacity = 48
export const clamp = (x,lo=0,hi=1) => Math.max(lo,Math.min(x,hi))
const {sin, cos, hypot, exp, PI} = Math, tau = 2*PI
const mix = (a,b,t) => a+(b-a)*t
const smooth = x => clamp(x)**2*(3-2*clamp(x))
export function randomFrom(seed) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0
    let z = Math.imul(seed ^ seed>>>15, 1|seed)
    z ^= z + Math.imul(z ^ z>>>7,61|z)
    return ((z ^ z>>>14)>>>0)/4294967296
  }
}
const dye = hex => [16,8,0].map(s=>((parseInt(hex,16)>>s & 255)/255)**2.2)
// Each pair is a ground pigment and a counterstain. Select a local chemistry for
// the whole population, then occasionally introgress a pair from a different one.
const reefs = [
  'd2fc0a:9dffaf ffab60:ff5179 e7deff:6a4bfe f8d800:feff90 e33298:ffb0dc 02ac88:50f3cf',
  'a6db04:ecff53 058fa7:9efebb ff6097:ffcaa5 7b22f0:f990fe f49526:ffec47 e35097:ffbea1',
  'ff5731:ffda83 ffcc1e:f2fe68 30dfb4:2755f2 f63586:ffbdb6 9266fc:a0e8ff a9e024:71d776',
  'ff5399:ff9681 ff9900:fdf57f 562bd5:b9a7ff d0fe11:f2ff85 53b1ee:94ffee e42c72:ff83cd',
  '8ae31c:099d86 8d54ed:f2aaf8 25cde8:beffe8 ffcc0d:fdfa4c fe895d:ff5289 6134ff:e47ad1'
].map(r=>r.split(' ').map(pair=>pair.split(':').map(dye)))
const baseSizes = [1,1,1.06,1.02,.97,1.06,1.03,1.09,.93,.92,1.03,1.06,.92,1.02,1.01,1,1,.99,1.1,.97,.94,.97,1,1.04,.97,1.02]
function orientation(data,i,x,y,z) {
  const a = cos(x/2), b = sin(x/2), c = cos(y/2), d = sin(y/2), e = cos(z/2), f = sin(z/2)
  data[i+4]=b*c*e-a*d*f; data[i+5]=a*d*e+b*c*f
  data[i+6]=a*c*f-b*d*e; data[i+7]=a*c*e+b*d*f
}
export class Colony {
  constructor(seed,aspect,density,build){
    this.seed=seed
    this.random=randomFrom(seed)
    this.reef=this.pick(reefs)
    this.build=build
    this.bodies=new Array(capacity).fill(null)
    this.data=new Float32Array(capacity*32)
    this.time=0
    this.births=0
    this.contacts=0
    this.impacts=0
    this.events=0
    this.camera=[0,0,7.25,7.25]
    this.focal=null
    this.aimAt=0
    this.tide=this.random()*90
    this.nutrients=[]
    this.bloomAt=0
    this.ripples=[]
    this.rippleAt=1.5
    this.recruitAt=1
    this.aspect=aspect
    this.density=density
    this.target=this.count()
    const kinds=[]
    for(let i=0;i<this.target;i++){
      if(!kinds.length) kinds.push(...baseSizes.keys())
      const layer=i<this.target*.20?0:i<this.target*.53?1:2
      this.spawn(i,layer,null,kinds.splice(Math.floor(this.random()*kinds.length),1)[0])
    }
    this.update(0)
  }
  pick(items){return items[Math.floor(this.random()*items.length)]}
  count(){return Math.round(clamp(this.density*34,12,capacity))}
  place(size,lod,first){
    // Best of several continuous samples. Only the first specimen is required
    // to start near the lens. The field extends outside all four edges.
    const r=this.random
    let chosen, best=-Infinity
    for(let n=0;n<32;n++){
      const z=first?-.62+r():[1.14-r()*3.7,-1.7-r()*5.2,-6.2-r()*8.5][lod]
      const h=(7.25-z)*.367
      const x=(r()*2-1)*h*this.aspect*(first?.51:1.25)
      const y=(r()*2-1)*h*(first?.36:1.32)
      let score=1.8
      for(const b of this.bodies) if(b){
        const q=(7.25-z)/(7.25-b.z)
        const gap=hypot(b.x-x,b.y-y,b.z-z)/(b.size+size)
        const separation=hypot(b.x*q-x,b.y*q-y)/(b.size*q+size)
        score=Math.min(score, gap*1.18, separation+.45+lod*.16)
      }
      score-=.18*(Math.abs(x/(h*this.aspect))+Math.abs(y/h))
      score+=r()*.15
      if(score>best){chosen=[x,y,z];best=score}
    }
    return chosen
  }
  // Start a new shape on an open side of its neighbour. Test a spiral
  // of candidate directions against the entire field, including depth.
  opening(parent,size,angle,lod){
    let best=-Infinity,choice
    for(let k=0;k<48;k++){
      const u=(k+.5)/24-1, a=angle+k*2.399963
      const r=(parent.scale*1.16+size*(.32+.52*(k%3)))*Math.sqrt(1-u*u)
      const x=parent.x+cos(a)*r,y=parent.y+sin(a)*r
      const z=parent.z+u*(parent.scale+size*.65)
      const h=.367*(7.25-z)
      let score=1.6
      for(const b of this.bodies)if(b&&b!==parent){
        score=Math.min(score,hypot(x-b.x,y-b.y,z-b.z)/(.02+b.scale+size*.51))
      }
      score-=.29*Math.max(0,Math.abs(x)/(h*this.aspect)-.95,Math.abs(y)/h-.95)
      score-=.12*Math.abs(z-[-.3,-4.4,-9.7][lod])+.7*Math.max(0,z+size-4.8)
      if(score>best){best=score;choice=[x,y,z]}
    }
    return choice
  }
  spawn(slot,lod,parent=null,family=null){
    const r=this.random
    // Preserve a motif briefly, then give rarer shapes room to reappear.
    const inherited=parent&&r()<.64&&this.bodies.filter(b=>b?.family===parent.family).length<4
    if(family===null){
      const pool=Array.from(baseSizes.keys())
      const rare=pool.filter(k=>this.bodies.filter(b=>b?.family===k&&!Number.isFinite(b.retire)).length<2)
      family=inherited?parent.family:this.pick(rare.length&&r()<.78?rare:pool)
    }
    const genes=Array.from({length:8},(_,i)=>inherited&&r()<.81?clamp(parent.genes[i]+(r()-.5)*.53):r())
    const size=[2.76+r()*1.12,1.68+r()*1.14,.75+r()*1.49][lod]*baseSizes[family]*(slot===0?1.09:1)
    const angle=r()*tau
    const [x,y,z]=parent?this.opening(parent,size,angle,lod):this.place(size,lod,slot===0)
    const palette=r()<.85?this.reef:this.pick(reefs)
    const used=this.bodies.filter(b=>b&&b.lod===lod).slice(-4)
    const distinct=palette.filter(p=>!used.some(b=>b.pigment===p))
    const pigment=inherited&&r()<.67?parent.pigment:this.pick(distinct.length?distinct:palette)
    const lifespan=(29+66*r())*(1.13-.13*lod)
    const age=parent||this.time>0?0:Math.max(8,lifespan*(.08+.85*r()))
    const b={slot,family,genes,pigment,genome:Math.floor(r()*4294967296),lod,size,x,y,z,angle,
      vx:cos(angle)*.16,vy:sin(angle)*.16,vz:(r()-.5)*.2,age,lifespan,
      maturity:parent?0:.78+.22*r(),rate:.09+r()*.12,scale:parent?0:size,
      pitch:(r()-.5)*1.23,yaw:(r()-.5)*1.22,roll:r()*tau,spin:(r()-.5)*.26,
      phase:r()*tau,freq:1.1+r()*2.85,drive:r(),burst:0,stress:0,hold:0,fold:r(),
      state:'drift',next:r()*1.5,retire:Infinity,host:parent,freeAt:this.time+4+r()*7,
      offset:r(),pulse:0}
    if(parent){this.births++;parent.burst=.93;parent.stress+=.2}
    const gestures=randomFrom(b.genome^0x4257ab9c)
    b.growTime=4+4*gestures()
    beginGesture(b,gestures,this.time)
    this.bodies[slot]=b
    this.build(slot,family,randomFrom(b.genome),genes,lod,b.genome)
  }
  // Colonies compete for transient nutrient plumes. A contraction can excite a
  // neighbour, but only after its refractory period.
  update(dt){
    const t=this.time+=dt, r=this.random, set=this.bodies, data=this.data
    this.target=this.count()
    if(t>=this.bloomAt){
      this.nutrients.push({x:(r()-.5)*8,y:(r()-.5)*5,z:1-9*r(),power:r()*.9+.22,until:t+6+r()*18})
      this.bloomAt=t+3+r()*14
    }
    this.nutrients=this.nutrients.filter(p=>p.until>t)
    // A passing front can gather, scatter or wind nearby shapes. Distance
    // delays each response so a single event travels across several layers.
    if(t>=this.rippleAt){
      const center=this.pick(set.filter(b=>b&&b.retire===Infinity))
      if(center){
        const mode=this.pick([-1,0,1])
        this.ripples.push({x:center.x,y:center.y,z:center.z,mode,start:t,
          turn:r()<.5?-1:1,speed:1.1+1.6*r(),width:1.6+1.9*r(),intensity:.52+.68*r()})
      }
      this.rippleAt=t+3.25+8*r()**2
    }
    this.ripples=this.ripples.filter(w=>t-w.start<13)
    const living=set.filter(b=>b&&b.retire===Infinity)
    for(let i=living.length-1;i>=this.target;i--) living[i].retire=t
    if(living.length<this.target&&t>=this.recruitAt){
      const slot=set.indexOf(null)
      if(slot>=0){
        const lod=[0,1,2].find(l=>living.filter(b=>b.lod<=l).length < this.target*[.20,.53,1][l])??2
        const parent=this.pick(living.filter(b=>b.maturity>.51&&!b.host&&Math.abs(b.lod-lod)<2))
        this.spawn(slot,lod,parent)
        this.recruitAt=t+.31+.78*r()
      }
    }
    for(const b of set)if(b){
      b.age+=dt
      if(b.age>b.lifespan&&b.retire===Infinity)b.retire=t
      if(t-b.retire>4.2){
        data.fill(0,b.slot*32,b.slot*32+32)
        set[b.slot]=null
        continue
      }
      const ebb=smooth((t-b.retire)/4.2)
      b.maturity=clamp(b.maturity+dt*b.rate*(1+b.stress))
      b.burst*=exp(-dt*1.85)
      b.stress*=exp(-dt*.9)
      if(t>=b.next){
        this.events++
        b.state=this.pick(['fan','coil','drift','forage','sprint','drift','bloom','eddy','glide','reverse','suspension','swirl'])
        b.drive=b.state==='drift'?.14:.3+.69*r()
        b.hold=b.state==='coil'?-.33:b.state==='bloom'?.28:0
        b.fold=b.state==='coil'?(r()<.5?0:1):r()
        b.angle+=(r()-.5)*4.5
        if(b.state==='reverse')b.angle+=PI
        if(b.state==='fan'){b.fold=1-b.fold;b.hold=.26}
        if(b.state==='suspension')b.drive=.03
        b.next=t+.7+r()*3.4
        b.burst=b.state==='sprint'?1:r()*.49
      }
      b.pulse=mix(b.pulse,b.drive,1-exp(-dt*1.35))
      const u=.17*t+this.tide
      let fx=.081*sin(.55*b.y+.24*b.z+u)+.045*cos(.7*b.z-.5*u)
      let fy=.076*cos(.4*b.x-.26*b.z-.71*u)+.017
      let fz=.054*sin(.33*b.x+b.y*.31+.46*u)
      if(b.state==='eddy'||b.state==='swirl')b.angle+=dt*(b.spin<0?-1:1)*(.35+.61*b.pulse)
      if(b.state==='glide')fz+=.35*cos(b.phase)
      if(b.state==='suspension'){fx-=b.vx*2.1;fy-=b.vy*2.1;fz-=b.vz*2.1}
      const thrust=(b.state==='eddy'?.31:.045)+.12*b.pulse+.68*b.burst
      fx+=cos(b.angle)*thrust
      fy+=sin(b.angle)*thrust
      for(const p of this.nutrients){
        const dx=p.x-b.x,dy=p.y-b.y,dz=p.z-b.z
        const k=p.power*(b.state==='forage'?1.2:.36)/(1+dx*dx+dy*dy+dz*dz)
        fx+=dx*k;fy+=dy*k;fz+=dz*k
      }
      let wave=0
      for(const w of this.ripples){
        const dx=b.x-w.x,dy=b.y-w.y,dz=b.z-w.z
        const d=hypot(dx,dy,dz), age=t-w.start
        const strength=w.intensity*smooth(age)*smooth((13-age)/3)*smooth(1-Math.abs(age*w.speed-d)/w.width)
        const k=strength/(d+1.25)
        const turn=w.turn*(w.mode===0?1.2:.33)
        fx+=(dx*w.mode-dy*turn)*k;fy+=(dy*w.mode+dx*turn)*k;fz+=dz*w.mode*k*.54
        wave+=strength*w.turn
      }
      if(b.host&&(t>b.freeAt||b.host.retire!==Infinity||set[b.host.slot]!==b.host)){
        b.host=null;b.burst=.92
      }
      const i=b.slot*32
      form(b,t,dt,wave,ebb,data,i)
      const [ax,ay,az]=steer(b,t,this.camera,this.aspect)
      fx+=ax;fy+=ay;fz+=az
      for(const c of set) if(c&&c!==b){
        const dx=b.x-c.x,dy=b.y-c.y,dz=b.z-c.z
        const d=hypot(dx,dy,dz)+.0001, rr=(b.scale+c.scale)*.76
        if(d>rr+2.8)continue
        const linked=b.host===c||c.host===b
        if(!linked&&d<rr*1.17&&b.stress<.1&&c.burst>.68){
          b.stress=.7;b.burst=.52
        }
        if(!linked&&d<rr*1.14&&b.scale<c.scale*.6&&t>b.freeAt+5&&!b.host&&!c.host&&r()<dt*.061){
          b.host=c;b.freeAt=t+4+9*r();this.contacts++
        }
        const overlap=rr*(linked?.89:1.05)-d
        const approach=((b.vx-c.vx)*dx+(b.vy-c.vy)*dy+(b.vz-c.vz)*dz)/d
        // Steer before the projected closest approach. A rare hard
        // approach can still exchange momentum at the inner envelope.
        const k=(Math.max(0,overlap)*8.6+(linked?Math.min(0,overlap)*.81:0)
          -Math.min(0,approach)*clamp(1.48-d/Math.max(.001,rr))*7.7)/d*(c.scale+.1)/(rr+.2)
        // Veer past one another before a head-on approach. Using a common
        // perpendicular for each pair gives opposite lateral responses.
        const side=linked?0:clamp(-approach,0,2.3)*clamp(1.65-d/Math.max(.001,rr))
          *(((b.slot+c.slot)%2)*2-1)*1.52/d
        fx+=dx*k+(dy-dz*.61)*side
        fy+=dy*k-(dx+dz*.45)*side
        fz+=dz*k+(dx*.61+dy*.45)*side
        if(b.family===c.family&&d<rr+1.5){
          fx+=(c.vx-b.vx)*.13;fy+=(c.vy-b.vy)*.13
        }
      }
      // Soft pressure at the edge of the habitat. No wraparound or screen slots.
      const h=(7.25-b.z)*.37
      fx-=Math.sign(b.x)*Math.max(0,Math.abs(b.x)-h*this.aspect*1.11)*.35
      fy-=Math.sign(b.y)*Math.max(0,Math.abs(b.y)-h*1.12)*.4
      // Layer is an origin, not a tether. Keep the coarsest meshes
      // behind the focal plane and reserve space in front of the lens.
      fz+=Math.max(0,-14-b.z)-Math.max(0,b.z-(b.lod===2?-3.2:2.6))*1.34
      fz-=Math.max(0,b.z+1.26*b.scale-4.98)*3.8
      const drag=exp(-dt*(.29+.063*b.size))
      b.vx=(b.vx+fx*dt)*drag;b.vy=(b.vy+fy*dt)*drag;b.vz=(b.vz+fz*dt)*drag
      const cap=Math.min(1,3.86/Math.max(.01,hypot(b.vx,b.vy,b.vz)))
      b.vx*=cap;b.vy*=cap;b.vz*=cap
      b.x+=b.vx*dt;b.y+=b.vy*dt;b.z+=b.vz*dt
      b.pitch+=dt*(.24*b.vy+.66*b.tumble+.09*sin(b.phase+u)-.063*b.pitch)
      b.yaw+=dt*(.31*b.vx+.38*b.tumble+.13*cos(b.phase+.7*u)-.065*b.yaw)
      b.roll+=dt*(b.spin+.13*b.vx+.23*data[i+23]+.48*wave)
      data[i]=b.x;data[i+1]=b.y;data[i+2]=b.z;data[i+3]=b.scale
      orientation(data,i,b.pitch,b.yaw,b.roll)
      data[i+10]=b.freq;data[i+11]=b.phase
      data.set(b.pigment[0],i+12);data[i+15]=b.offset
      data.set(b.pigment[1],i+16)
      data[i+20]=b.vx;data[i+21]=b.vy;data[i+22]=b.vz
    }
    // Resolve tight approaches symmetrically. This keeps the centres
    // distinct even during a scatter. Surface limits handle the outer folds.
    for(const b of set)if(b)for(let j=b.slot+1;j<set.length;j++){
      const c=set[j]
      if(!c)continue
      const gap=.49*(b.scale+c.scale)
      let x=c.x-b.x,y=c.y-b.y,z=c.z-b.z
      const d=hypot(x,y,z)
      if(d>=gap)continue
      if(d<1e-7){x=1;y=z=0}else{x/=d;y/=d;z/=d}
      const fraction=(.01+c.scale)/(.02+b.scale+c.scale)
      const v=(c.vx-b.vx)*x+(c.vy-b.vy)*y+(c.vz-b.vz)*z
      const bounce=Math.max(0,-v)*1.42
      if(v<-.18&&b.scale>.2&&c.scale>.2)this.impacts++
      for(const a of [b,c]){
        const w=a===b?-fraction:1-fraction
        const k=(gap-d)*w
        a.x+=k*x;a.y+=k*y;a.z+=k*z
        a.vx+=bounce*w*x;a.vy+=bounce*w*y;a.vz+=bounce*w*z
        const i=a.slot*32
        data[i]=a.x;data[i+1]=a.y;data[i+2]=a.z
        data[i+20]=a.vx;data[i+21]=a.vy;data[i+22]=a.vz
      }
    }
    if(t>=this.aimAt||!this.focal||this.focal.retire!==Infinity){
      const candidates=living.filter(b=>b.lod<2&&b.retire===Infinity&&b.scale>1&&b.z>-4&&Math.abs(b.x)<5*this.aspect&&Math.abs(b.y)<5)
      const alternate=candidates.filter(b=>b!==this.focal)
      this.focal=(!this.focal?candidates[0]:this.pick(alternate))??candidates[0]??living[0]
      this.aimAt=t+8+r()*19
      this.zoom=-.14+.94*r()
    }
    const camera=this.camera,b=this.focal
    if(!b)return
    const follow=1-exp(-dt*.23)
    camera[0]=mix(camera[0],clamp(b.x*.34,-1.4,1.4)+.41*sin(t*.17+this.tide),follow)
    camera[1]=mix(camera[1],clamp(b.y*.34,-.82,.82)+.26*sin(t*.196),follow)
    camera[2]=mix(camera[2],Math.max(7.25-this.zoom,b.z+b.scale*1.55),follow)
    camera[3]=mix(camera[3],camera[2]-clamp(b.z,-1.55,2.2),1-exp(-dt*.48))
  }
}
