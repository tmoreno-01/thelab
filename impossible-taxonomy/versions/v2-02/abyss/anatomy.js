// Geometry is grown once per genotype. Each skin vertex carries the time, position
// and skeletal attachment of its bud as well as its mature material coordinates.
export const families = ['Surge', 'Switchback', 'Flare', 'Rococo',
                         'Loops', 'Reel', 'Strange attractor', 'Lacuna', 'Effervescence',
                         'Tumble', 'Orrery', 'Arabesque', 'Brushstroke', 'Flounce',
                         'Labyrinth', 'Sherbet', 'Marzipan', 'Colonnade',
                         'Carousel', 'Tumbler', 'Concertina', 'Millefiori',
                         'Pinwheel', 'Bellows', 'Promenade', 'Parasol'];
const [FILM, FIBRE, GEL, NACRE, VEIN, PEARL] = [0,2,3,4,7,8];
const {sin, cos, PI, sqrt, abs, floor, max, min, hypot} = Math;
const tau = PI * 2, X = [1,0,0], Y = [0,1,0], Z = [0,0,1], O = [0,0,0];
const clamp = x => min(1, max(0, x));
const add = (a,b,s=1) => [a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2]];
const sub = (a,b) => add(a,b,-1);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = a => {const k=1/(hypot(...a)||1); return [a[0]*k,a[1]*k,a[2]*k];};
const mix = (a,b,t) => add(a,sub(b,a),t);
const point = i => [i,i,1,0];
const closest = q => {
  const k=q[3]%1,j=1-q[2]-k;
  return k>max(j,q[2]) ? floor(q[3]) : q[2]>j ? q[0] : q[1];
};
const at = (v,t,u) => typeof v==='function' ? v(t,u) : v;
const bulge = t => sqrt(max(.00001, 4*t*(1-t)));
const tangent = (f,t) => unit(sub(f(min(1,t+.001)),f(max(0,t-.001))));

// A linear skin develops elbows at the cage nodes. A local quadratic B-spline
// has a continuous derivative and still fits in three bones. The outer pair of
// control points is clamped to the end of the limb.
function spline(ids,f){
  const n=ids.length-1;
  if(f<.5)return [ids[0],ids[1],1-f,0];
  if(f>n-.5)return [ids[n-1],ids[n],n-f,0];
  const j=min(n-1,floor(f+.5)),d=f-j;
  return [ids[j-1],ids[j],.5*(.5-d)**2,ids[j+1]+.5*(.5+d)**2];
}

// Barycentric interpolation on a deforming strip. A shared diagonal avoids
// discontinuities in the skin when the support on one side advances a segment.
function bridge(a,b,s) {
  const t = 1-a[2];
  if (s+t<=1) return [a[0],a[1],1-s-t,b[0]+min(s,.99995)];
  return [b[0],b[1],1-t,a[1]+min(1-s,.99995)];
}

// Compose two reversible folds on different axes at construction time.
// Each stage is a continuous shear with unit determinant. Transform the
// attachment points and constraint network along with the surface and
// apply the inverse transpose to its normals. Derivatives are bounded
// so a short edge cannot be stretched to a needle by a high frequency.
function styleShape(nodes,vertices,genes){
  for(let i=0;i<2;i++){
    const code=min(11,floor(12*genes[2*i]));
    const axis=(code+i)%3, other=(axis+1+(code>=6?1:0))%3;
    const mode=code%6;
    const phase=genes[5+i]*tau;
    const freq=[1.8,2.6,3.5,4.9,6.1,8.3][mode];
    const strength=(genes[2*i+1]-.5)*(1.08+.81*genes[7-i]);
    const amplitude=strength/freq;
    const start=sin(phase);
    for(const n of nodes)n.rest[other]+=amplitude*(sin(freq*n.rest[axis]+phase)-start);
    for(let k=0;k<vertices.length;k+=20){
      const t=vertices[k+axis]*freq+phase;
      vertices[k+other]+=amplitude*(sin(t)-start);
      vertices[k+12+other]+=amplitude*(sin(vertices[k+12+axis]*freq+phase)-start);
      vertices[k+4+axis]-=strength*cos(t)*vertices[k+4+other];
      const x=vertices[k+4],y=vertices[k+5],z=vertices[k+6],inv=1/sqrt(x*x+y*y+z*z);
      vertices[k+4]=x*inv;vertices[k+5]=y*inv;vertices[k+6]=z*inv;
    }
  }
}

export function grow(family,random,genes,lod=0) {
  const detail = (a,b,c) => lod===0 ? a : lod===1 ? b : c;
  const range = (lo,hi) => lo + (hi-lo)*random();
  const [g0,g1,g2,g3,g4,g5,g6,g7] = genes;
  const phi = tau*g5, chirality = g6<.5 ? 1 : -1;
  const nodes=[], links=[], tets=[];
  let vertices = new Float32Array(20*detail(110000,36000,10000));
  let indices = new Uint32Array(vertices.length*6/20), count=0, index=0;
  const node = (rest,radius,stiffness,phase,growth=0) => {
    nodes.push({rest:rest.slice(),radius:min(.18,radius),stiffness,phase,growth});
    return nodes.length-1;
  };
  const link = (a,b,k) => { if(a!==b) links.push([a,b,k]); };

  // Parallel transport keeps ribs aligned through curls and changes in pitch.
  function frame(path,t,hint=X) {
    const w=tangent(path,t);
    if(abs(dot(w,hint))>.995) hint=abs(w[2])<.8 ? Z : Y;
    const v=unit(cross(w,hint));
    return [unit(cross(v,w)),v];
  }

  // A core is a chain of triangular prisms subdivided into tetrahedra. Each
  // segment also has a central tendon, so outgrowths can share its deformation.
  function spine(path,radius,n,k,twist=0) {
    const ids=[], rows=[];
    let hint=X;
    for(let i=0;i<=n;i++){
      const t=i/n,p=path(t),r=max(.023,at(radius,t)),wave=t*6+phi;
      const id=node(p,.46*r,k,wave);
      const [x,y]=frame(path,t,hint); hint=x;
      const tips=[];
      for(let j=0;j<3;j++){
        const a=tau*j/3+twist*t;
        const tip=add(add(p,x,r*cos(a)*.77),y,r*sin(a)*.77);
        tips.push(node(tip,r*.28,k*.89,wave+.4*cos(a)));
      }
      for(let j=0;j<3;j++){
        const a=tips[j],b=tips[(j+1)%3];
        link(id,a,k); link(a,b,k);
        if(i){
          const c=rows[i-1][j],d=rows[i-1][(j+1)%3];
          link(c,a,k); link(d,a,k*.78); link(c,id,k*.82);
          tets.push([ids[i-1],c,d,id],[id,c,d,a],[id,d,a,b]);
        }
      }
      if(i) link(id,ids[i-1],k);
      if(i>1) link(id,ids[i-2],k*.6);
      ids.push(id); rows.push(tips);
    }
    const bind=t=>spline(ids,n*clamp(t));
    bind.linear=t => {
      const f=clamp(t)*n,i=min(n-1,floor(f));
      return [ids[i],ids[i+1],1+i-f,0];
    };
    return bind;
  }

  // Soft side chains carry bending constraints over every other joint.
  function limb(path,root,n,r,k,birth=0) {
    const ids=[closest(root)],phase=nodes[ids[0]].phase+range(-.4,.4);
    for(let i=1;i<=n;i++){
      const t=i/n;
      const id=node(path(t),r*(1-.7*t),k*(1-.27*t),phase+t*(3+g0*4),birth);
      link(id,ids[i-1],k);
      if(i>1) link(id,ids[i-2],k*.57);
      else if(root[0]!==root[1]) link(id,root[0]===ids[0]?root[1]:root[0],k*.75);
      ids.push(id);
    }
    return t=>{
      const f=clamp(t)*n;
      if(f>=.5)return spline(ids,f);
      // At a graft retain both strongest parent weights, smoothly transferring
      // the lesser one to the nearest support as the first section emerges.
      const k=root[3]%1, a=root[2], b=1-a-k;
      const useK=k>min(a,b) && ids[0]!==floor(root[3]);
      const secondary=useK ? floor(root[3]) : ids[0]===root[0] ? root[1] : root[0];
      const s=(useK ? k : ids[0]===root[0] ? b : a)*(1-2*f)**2;
      return [ids[0],secondary,1-f-s,ids[1]+f];
    };
  }

  function reserve(n,m){
    if((count+n)*20>vertices.length) {
      const next=new Float32Array(max((count+n)*20,vertices.length*2));
      next.set(vertices); vertices=next;
    }
    if(index+m>indices.length) {
      const next=new Uint32Array(max(index+m,indices.length*2));
      next.set(indices); indices=next;
    }
  }
  // Grid vertices use a duplicated seam in material space. Normal differences
  // wrap across it so grazing light has no seam. UV.y follows the growth axis.
  function patch(nx,ny,position,kind,bind,opt={}) {
    const {thick=.46,dye=.4,birth=0,anchor=O,root=0,wrap=false,aspect=1,flip=false}=opt;
    const start=count, stride=nx+1;
    // A moving attachment collapses a whole cross-section onto its local
    // rail. It inherits the interpolated displacement of the rail.
    const moving=typeof anchor==='function';
    reserve(stride*(ny+1),6*nx*ny);
    for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++){
      const u=x/nx,v=y/ny,p=position(u,v),q=at(bind,v,u);
      const off=count++*20;
      vertices[off]=p[0]; vertices[off+1]=p[1]; vertices[off+2]=p[2];
      vertices[off+3]=kind;
      vertices[off+7]=clamp(at(thick,v,u));
      vertices[off+8]=u; vertices[off+9]=(opt.mapV?opt.mapV(v):v)*aspect;
      vertices[off+10]=clamp(at(dye,v,u));
      vertices[off+11]=min(.85,max(0,at(birth,v,u)));
      const origin=moving?anchor(v,u):anchor;
      vertices[off+12]=origin[0]; vertices[off+13]=origin[1]; vertices[off+14]=origin[2];
      vertices[off+15]=moving?q[0]:root;
      vertices[off+16]=q[0]; vertices[off+17]=q[1]; vertices[off+19]=q[3]||0;
      // Round the packed joint first, then keep all three weights in range.
      vertices[off+18]=max(0,min(q[2],1-vertices[off+19]%1));
    }
    for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++){
      const i=start+y*stride+x, off=i*20;
      const a=x===0 ? (wrap ? off+(nx-1)*20 : off) : off-20;
      const b=x===nx ? (wrap ? off-(nx-1)*20 : off) : off+20;
      const c=y===0 ? off : off-stride*20, d=y===ny ? off : off+stride*20;
      const ux=vertices[b]-vertices[a],uy=vertices[b+1]-vertices[a+1],uz=vertices[b+2]-vertices[a+2];
      const vx=vertices[d]-vertices[c],vy=vertices[d+1]-vertices[c+1],vz=vertices[d+2]-vertices[c+2];
      const px=uy*vz-uz*vy,py=uz*vx-ux*vz,pz=ux*vy-uy*vx;
      const length=sqrt(px*px+py*py+pz*pz);
      const w=(flip?-1:1)/(length||1);
      vertices[off+4]=px*w; vertices[off+5]=py*w; vertices[off+6]=length?pz*w:1;
      if(x===nx||y===ny)continue;
      indices[index++]=i; indices[index++]=i+1; indices[index++]=i+stride;
      indices[index++]=i+1; indices[index++]=i+stride+1; indices[index++]=i+stride;
    }
  }
  function tube(path,radius,kind,bind,nx,ny,opt={}){
    const {stretch=1,spin=0}=opt;
    // Resolve projected curvature, not just the length of the centre line.
    // Add an ellipsoidal end to each open section. Duplicate the cap pole in
    // UV, and project its normals along the endpoint tangent to avoid a seam.
    const width=max(at(radius,.25,0),at(radius,.5,0),at(radius,.75,0))
    const rounded=opt.oval||width>.011
    const sides=width>.044?detail(32,19,11):width>.023?detail(22,14,9):
      width>.011?detail(14,9,6):width>.006?detail(7,6,4):detail(5,4,3)
    nx=max(nx,opt.oval?min(sides,detail(15,10,6)):sides)
    ny=max(ny,opt.oval?detail(13,8,5):rounded?detail(17,10,6):detail(6,4,3))
    if(ny>23&&lod<2)ny=Math.ceil(ny*(width>.023?1.24:1.1))
    const cap=opt.oval?0:width>.029?detail(7,5,4):rounded?detail(5,4,3):detail(2,2,1)
    const rows=ny+cap*2,start=count
    const curve=t=>clamp((t*rows-cap)/ny)
    const axisA=tangent(path,0),axisB=tangent(path,1)
    const stretchUV=v=>(v*rows-cap)/ny
    let x=opt.hint||X,y,prev=-1,p;
    const threads = 3 + floor(4*g7)
    const sculpt = nx>8 && ny>15 && kind!==7 && kind!==6
    patch(nx,rows,(u,v)=>{
      const t=curve(v)
      if(prev!==t){
        [x,y]=frame(path,t,x);
        prev=t; p=path(t);
      }
      const a=u*tau+spin*t;
      const base=at(radius,t,u);
      let r=base;
      if(sculpt) {
        const flow=threads*u*tau+chirality*7*t+phi+.66*sin(t*13)
        const flutes=cos(flow)*.049 + .027*sin(16*t+phi+u*tau*3)
        const ply=.022*cos(t*tau*min(19,ny*.31)+flow*.5+u*PI*(threads%2))
        r*=1+flutes+ply
      }
      const over=v*rows-cap-t*ny
      const angle=cap?over/cap*PI*.5:0
      const centre=abs(over)<1e-6?p:add(p,t<.5?axisA:axisB,at(radius,t,0)*sin(angle))
      r*=cos(angle)
      return add(add(centre,x,r*cos(a)),y,r*sin(a)*at(stretch,t));
    },kind,(v,u)=>at(bind,curve(v),u),{...opt,wrap:true,mapV:stretchUV,
      dye:(v,u)=>at(opt.dye??.4,curve(v),u),thick:(v,u)=>at(opt.thick??.46,curve(v),u),
      anchor:typeof opt.anchor==='function'?(v,u)=>opt.anchor(curve(v),u):opt.anchor,
      birth:(v,u)=>at(opt.birth??0,curve(v),u)})
    if(cap||opt.oval)for(const j of [0,rows]){
      const normal=j?axisB:axisA.map(x=>-x)
      for(let i=0;i<=nx;i++)vertices.set(normal,20*(start+j*(nx+1)+i)+4)
    }
  }
  // An ovoid with polar sampling concentrated at its rounded tips.
  function bead(p,r,kind,bind,opt={}){
    const {axis=Y,length=1,nx=detail(11,8,5),ny=detail(9,6,3)}=opt;
    const dir=unit(axis);
    tube(t=>add(p,dir,-r*length*cos(PI*t)),
      t=>r*sin(PI*t),kind,bind,nx,ny,{...opt,oval:true});
  }
  function bud(anchor,skin,birth) {
    return {anchor,root:closest(skin),birth};
  }

  // A pleated transverse profile is carried along a parallel transported
  // frame. Its two hems share exactly the same curve as the interior sheet.
  function veil(path,width,skin,nx,ny,opts={}) {
    const {twist=1.2,offset=0,pleats=3,hem=0,arch=.28,hint=X}=opts;
    const frames=[];
    let x=hint;
    for(let i=0;i<=ny;i++){
      const [u,v]=frame(path,i/ny,x);
      frames.push([u,v]); x=u;
    }
    const edge=(u,t)=>{
      const f=clamp(t)*ny,i=min(ny-1,floor(f)),s=f-i;
      const e=mix(frames[i][0],frames[i+1][0],s);
      const b=mix(frames[i][1],frames[i+1][1],s);
      const a=offset+twist*t+.26*sin(4*t+phi);
      const d=2*u-1, w=at(width,t);
      const h=arch*(1-d*d)+.10*cos(pleats*tau*u+3*t)+.093*sin(17*t+d)*d*d;
      return add(add(path(t),e,w*(cos(a)*d-sin(a)*h)),b,w*(sin(a)*d+cos(a)*h));
    };
    patch(nx,ny,edge,FILM,skin,{thick:(v,u)=>.32+.19*cos(tau*pleats*u+3*v),
      dye:(v,u)=>.14+.24*v+.42*(2*u-1)**2,...opts});
    if(hem>0)for(const side of [0,1]){
      tube(t=>edge(side,t),t=>hem*(.22+.78*bulge(t)),FIBRE,skin,
        detail(5,4,3),ny,{...opts,dye:.81,aspect:5});
    }
  }

  // Forms are independent grammars over the same flexible frame.
  function mantle(){
    // A long roll of batiste opens into overlapping, unequally gathered
    // pleats. Both selvedges have independent longitudinal tension.
    const n=detail(29,21,13),twist=chirality*(3.2+g1*4.4);
    const axis=t=>[2.34*(t-.5)+.13*sin(7*t+phi),.37*sin(5.6*t+phi)+.31*(t-.48),
      .22*cos(7*t+g6)+.14*sin(4*t+phi)];
    const core=spine(axis,t=>.066+.08*bulge(t),n,.44,1.25);
    const sails=(u,t,layer=0)=>{
      const end=sqrt(clamp(1-(max(0,abs(t-.5)-.423)/.077)**2))
      const x=(2*u-1)*end,a=twist*(t-.51)+.63*sin(7*t+phi);
      const edge=abs(x),f=1.7*x+t*(4.2+g3*4)+.26*sin(8*t+x);
      const ripple=.11*sin(tau*f)+.036*sin(2*tau*f+3*x);
      const spread=(.19+.81*bulge(t)**1.26)*(.41+.21*g0+.16*sin(5*t+phi));
      const sweep=spread*(x+.14*sin(2*x+7*t));
      const roll=spread*(.37*sin(4.5*x+10*t)+.18*sin(8*x-7*t)+.31*layer);
      const lift=roll+.15*sin(6*t+2*x)*x*x+edge*ripple;
      return add(axis(t),[.11*x*cos(6*t+phi)+.059*edge*sin(3*x+9*t),
        sweep*cos(a)-lift*sin(a),sweep*sin(a)+lift*cos(a)]);
    };
    const rails=[];
    for(const u of [0,1]){
      const ids=[];
      for(let j=0;j<=n;j++){
        const t=j/n,id=node(sails(u,t),.034,.29,phi+6.4*t+u);
        ids.push(id);link(id,closest(core(t)),.41);
        if(j)link(id,ids[j-1],.46);
        if(j>1)link(id,ids[j-2],.23);
      }
      rails.push(ids);
    }
    const bind=(t,u)=>{
      const i=min(n-1,floor(t*n)),q=core.linear(t),e=rails[u<.5?0:1];
      const weights=bridge(q,[e[i],e[i+1],q[2]],abs(2*u-1));
      weights[2]=clamp(weights[2]);
      return weights;
    };
    const rows=detail(194,113,60);
    patch(detail(70,36,18),rows,(u,v)=>sails(u,v),1,bind,
      {thick:(v,u)=>.32+.24*cos(8*u+v*6),dye:(v,u)=>.32+.21*sin(11*u+3*v),aspect:2});
    patch(detail(53,26,12),rows,(u,v)=>sails(u,v,1),FILM,bind,
      {thick:.42,dye:(v,u)=>.59+.32*sin(6*u-v*5),aspect:2});
    for(const side of [0,1]){
      const hem=t=>sails(side,t);
      tube(hem,t=>(side?.029:.019)*(.57+.74*bulge(t)),side?2:4,t=>bind(t,side),
        detail(13,8,5),rows,{dye:side?.14:.77,aspect:6});
      tube(t=>sails(side,t,1),.009,2,t=>bind(t,side),detail(7,4,3),rows,{dye:.83,aspect:8});
    }
    // A padded fold crosses over the fabric, parting from it along the bias.
    const bias=t=>.48+.16*sin(5*t+phi);
    const cord=t=>{
      const a=twist*(t-.51)+.63*sin(7*t+phi);
      return add(sails(bias(t),t),[0,sin(a),-cos(a)],.053*bulge(t));
    };
    tube(cord,t=>.023+.063*bulge(t)**2,2,t=>bind(t,bias(t)),detail(28,14,8),detail(111,59,27),
      {stretch:.69,spin:3.1,dye:.51,aspect:4});
    const loops=detail(12,8,4);
    for(let j=0;j<loops;j++){
      const t=range(.08,.90),side=j%3?1:0,p=sails(side,t),q=bind(t,side);
      const len=range(.19,.51),angle=range(3.8,7.2),start=range(.16,.77);
      const path=v=>add(p,[len*v*(t>.5?-1:1),len*.44*(sin(angle*v+phi)-sin(phi)),
        .11*sin(7*v)+len*.33*v]);
      const skin=limb(path,q,6,.015,.18,start);
      const life=bud(p,q,start);
      veil(path,v=>.058*bulge(v)*(.59+.25*sin(v*17)),skin,
        detail(11,6,3),detail(38,21,10),{...life,twist:chirality*3.4,aspect:4});
      const hairs=detail(9,5,2);
      for(let k=0;k<hairs;k++){
        const bend=range(-.069,.069),d=range(-.064,.064);
        const strand=v=>add(path(v),[0,bend*v+.018*sin(7*v),d*sin(3*v)]);
        tube(strand,v=>.0046*(1-.9*v*v),k%3?6:2,skin,detail(4,3,3),detail(31,16,7),
          {...life,dye:.74+.24*k/hairs,aspect:6});
      }
    }
  }

  function lantern(){
    // Two long rails arc over a third, carrying bowed rungs that roll from
    // the far side of the frame to the near side along the turn.
    const n=detail(28,21,13),bias=chirality*(2.1+g6*2.8);
    const axis=t=>[2.22*(t-.5)+.17*sin(7*t+g3),.35*sin(4.7*t+phi)+.39*(t-.5),
      .28*cos(6*t+phi)];
    const core=spine(axis,t=>.085+.066*bulge(t),n,.52,1.57);
    const rung=(v,t)=>{
      const a=bias*(t-.45)+.39*sin(t*9+phi);
      const r=.159+(.17+.14*g2)*bulge(t)**.84*(.80+.29*sin(8*t+phi));
      const sweep=PI*(v-.5)*(.89+.28*g4);
      const y=r*sin(sweep),z=r*(1.08*cos(sweep)-.38);
      return add(axis(t),[.12*sin(PI*v)*cos(6*t+phi)+.128*(v-.5),
        y*cos(a)-z*sin(a),y*sin(a)+z*cos(a)]);
    };
    const sides=[];
    for(const side of [0,1]){
      const rail=t=>rung(side,t),ids=[];
      for(let j=0;j<=n;j++){
        const t=j/n,id=node(rail(t),.04,.41,phi+t*7+side);
        ids.push(id);link(id,closest(core(t)),.47);
        if(j)link(id,ids[j-1],.46);
        if(j>1)link(id,ids[j-2],.34);
      }
      sides.push(ids);
      tube(rail,t=>(side?.046:.065)*(.42+.73*bulge(t)),side?1:2,
        t=>spline(ids,t*n),detail(22,13,8),detail(134,75,36),{dye:side?.75:.16,aspect:6});
    }
    const tie=(t,u)=>{
      const i=min(n-1,floor(t*n)),w=1+i-t*n;
      const pair=s=>[sides[s][i],sides[s][i+1],w];
      const q=bridge(pair(0),pair(1),u);q[2]=clamp(q[2]);return q;
    };
    const ribs=detail(29,21,18)+floor(g0*detail(10,5,3));
    for(let j=0;j<ribs;j++){
      const t=(j+range(.43,.57))/ribs,start=j%4?.08+.73*(j%2?t:1-t):0;
      const r=min((.010+.015*bulge(t))*range(.78,1.02),(.95+.51*cos(7*t+g3))/ribs);
      const path=v=>rung(v,t),life=start?bud(path(0),tie(t,0),start):{};
      tube(path,v=>r*(.75+.25*cos(6*v+4*t)),j%9?2:4,v=>tie(t,v),
        detail(14,9,6),detail(48,25,12),{...life,dye:.18+.39*t+.15*sin(j*.32),aspect:4});
    }
    const strands=detail(7,5,3);
    for(let j=0;j<strands;j++){
      // Route cables along the open underside of the ruled arch.
      const f=j/strands,slip=range(-.027,.027);
      const cord=t=>{
        const a=bias*(t-.45)+.39*sin(t*9+phi);
        const b=tau*f+.31*sin(5*t+phi);
        const y=.18*sin(b),z=-.29+.12*cos(b)+slip;
        return add(axis(t),[0,y*cos(a)-z*sin(a),y*sin(a)+z*cos(a)]);
      };
      const r=j===0?.061:j===1?.031:range(.006,.021);
      tube(cord,t=>r*(.51+.59*bulge(t)),j%3?1:4,core,
        detail(14,8,4),detail(104,56,33),{dye:.13+.81*f,aspect:6});
    }
    const curls=detail(9,6,3);
    for(let j=0;j<curls;j++){
      const t=range(.12,.88),side=j%3?1:0,p=rung(side,t),q=tie(t,side);
      const a=range(4.4,7.4),start=range(.17,.73),r=range(.092,.18);
      const loop=v=>add(p,[r*sin(a*v)+v*.14,-r*(1-cos(a*v)),.13*sin(4*v)]);
      const skin=limb(loop,q,7,.017,.22,start);
      for(let k=0;k<detail(5,3,2);k++){
        const h=range(-.07,.073),d=range(-.079,.069);
        tube(v=>add(loop(v),[h*sin(5*v),v*d,.051*sin(v*(k+1))]),
          v=>(k?.004:.014)*(1-.81*v),k?6:2,skin,detail(5,4,3),detail(37,20,10),
          {...bud(p,q,start),dye:.87,aspect:4});
      }
    }
  }

  // Pulses travel down a sheaf of strings. The central curve carries a
  // procession of little glass lights on independent sweeping trajectories.
  function colony(){
    const arc=t=>[2.18*(t-.5),.32*sin(5*t+phi)+.12*cos(9*t+g0),.27*sin(6*t+g1)]
    const core=spine(arc,.082,29,.52,3)
    const turns=chirality*(.16+g4*.46)
    const f=detail(178,77,27)
    for(let j=0;j<f;j++){
      const pos=range(.03,.97),origin=arc(pos)
      const span=range(.14,.68)*(.55+.76*bulge(pos))
      const heading=pos*7.8+phi+range(-.44,.44)
      const pitch=range(-.8,.86)
      const skew=range(-.32,.36)
      const arcAngle=t=>heading+turns*2.81*t+.23*sin(7*t+pos*13)
      const stalk=t=>add(origin,[span*(pitch*t+.33*sin(4*t)*sin(heading)),
        span*t*cos(arcAngle(t)),span*t*sin(arcAngle(t))+skew*t*t])
      const birth=j%5?.065+.72*pos+.055*sin(heading):0
      const q=core(pos)
      const life=birth?bud(origin,q,birth):{}
      const b=j<22?limb(stalk,q,5,.007,.25,birth):q
      const dye=clamp(.17+.63*pos+range(-.16,.18)),size=range(.004,.020)*(.71+.9*g2)
      tube(stalk,t=>size*(.62-.37*t),j%7===0?7:6,b,detail(5,4,3),detail(24,16,8),
           {...life,aspect:5,dye:t=>dye*.54+.39*t})
      const next=typeof b==='function'?b(1):b
      const hl=range(1.12,2.5)
      bead(stalk(1),size*range(1.4,2.65),j%7===0?PEARL:4,next,
        {...life,axis:tangent(stalk,1),length:hl,nx:detail(9,6,4),ny:detail(8,5,3),dye})
    }
    for(let j=0;j<detail(11,7,4);j++){
      const a=j*2.4,s=range(.012,.041),slope=range(.23,.61)
      const cable=t=>add(arc(t),[.034*cos(9*t+a),slope*sin(t*4+a)*bulge(t),.16*cos(7*t+a)])
      tube(cable,t=>s*bulge(t)**.54,j%3===0?1:FIBRE,core,detail(12,8,5),detail(114,65,33),
        {dye:t=>.48+.46*sin(t*5+a),aspect:7})
    }
  }

  function fan(){
    // A chenille line carries a second, looser thread. Small coils wind
    // independently round both, occasionally doubling back across the braid.
    const axis=t=>[2.42*(t-.5),.25*sin(5.7*t+phi)+.24*(t-.4),
      .23*cos(6*t+g7)+.13*sin(12*t+phi)];
    const core=spine(axis,t=>.046+.048*bulge(t),22,.41,1.9);
    const winding=(t,s)=>{
      const a=7*t+phi+s*tau/3;
      const r=.154+.048*sin(6*t+g4)+.033*s;
      return add(axis(t),[.032*sin(7*t),r*cos(a),r*sin(a)]);
    };
    for(let j=0;j<3;j++){
      const r=[.036+.026*g1,.021+.013*g2,.012][j];
      const strand=t=>winding(t,j);
      tube(strand,(t,u)=>r*(.7+.47*bulge(t)+.045*sin(6*tau*u+t*47)),j===1?5:j===0?1:2,
        core,detail(21,13,7),detail(147,84,42),{dye:.15+.27*j,aspect:6});
    }
    const clusters=detail(15,11,8)+floor(3*g3);
    for(let j=0;j<clusters;j++){
      const t=(j+range(.11,.91))/clusters,side=j%3,q=core(t),p=winding(t,side);
      const start=j%3===0?range(.17,.77):0,life=start?bud(p,q,start):{};
      const a=7*t+phi+side*tau/3+range(-.25,.25);
      const dir=unit([range(-.18,.18),cos(a),sin(a)]);
      const lateral=unit(cross(dir,X)),up=cross(dir,lateral);
      const size=range(.32,.72)*(.61+.47*bulge(t));
      const turns=range(.87,2.54)*tau*chirality,reach=range(.16,.32);
      const coil=v=>{
        const angle=turns*v,amplitude=size*reach*(.55+.45*sin(v*PI));
        return add(add(add(p,dir,size*v*(.96+.044*cos(v*5))),
          lateral,amplitude*sin(angle)),up,amplitude*(1-cos(angle)));
      };
      const skin=limb(coil,q,8,.025,.18,start);
      const r=range(.014,.034),thread=j%4===0?5:j%4===1?4:2;
      tube(coil,v=>r*(1-.70*v*v+.11*cos(v*15)),thread,skin,detail(13,8,5),detail(68,39,17),
        {...life,dye:range(.36,.94),aspect:5});
      // A thinner parallel thread falls away from the main sweep in loops.
      const loose=v=>add(add(coil(v),lateral,.072*sin(turns*v)),up,-.072*cos(turns*v));
      tube(loose,v=>.008*(1-.78*v),j%8===0?7:2,skin,detail(7,5,3),detail(57,33,14),
        {...life,dye:.80,aspect:7});
      const bend=range(-.9,.81),len=range(.077,.19),base=coil(1);
      const crown=v=>add(add(base,dir,len*v),lateral,len*bend*v*v);
      const support=skin(1),radius=range(.025,.058);
      tube(crown,(v,u)=>radius*bulge(v)*(.85+.17*sin(5*tau*u+v*14)),5,support,
        detail(15,9,5),detail(19,10,5),{...life,dye:.67,thick:.51});
      const curls=detail(8,5,2),whiskers=detail(19,11,4);
      for(let k=0;k<curls;k++){
        const v=range(.21,.98),root=coil(v),q=skin(v),s=k%2?1:-1;
        const h=range(.05,.14),turn=range(4.8,8.8);
        const hook=u=>add(add(add(root,lateral,h*s*(1-cos(turn*u))*.46),
          dir,h*(u+.41*sin(turn*u))),up,s*.063*u);
        tube(hook,u=>.0077*(1-.77*u),k%3?5:1,q,detail(5,4,3),detail(29,15,7),
          {...life,dye:.81,aspect:3});
      }
      for(let k=0;k<whiskers;k++){
        const b=range(.25,.98),root=crown(b),a=range(0,tau);
        const curl=range(2,6),h=range(.025,.11);
        const wisp=u=>add(add(add(root,dir,h*u),lateral,h*u*cos(a+curl*u)),up,h*u*sin(a+curl*u));
        tube(wisp,u=>.0049*(1-.92*u),6,support,3,detail(11,7,4),{...life,dye:.87,aspect:4});
      }
    }
    // Fine pile follows the material frame of the long strand.
    const hairs=detail(273,113,44);
    for(let i=0;i<hairs;i++){
      const t=random(),a=range(0,tau),p=winding(t,1),q=core(t);
      const r=(.021+.013*g2)*(.74+.45*bulge(t));
      const h=range(.010,.042);
      const tuft=v=>add(p,[.021*v,(r+h*v)*cos(a+.42*v),(r+h*v)*sin(a+.42*v)]);
      tube(tuft,v=>.0038*(1-.84*v),6,q,3,detail(5,3,2),
        {...bud(p,q,range(.17,.74)),dye:.56,aspect:2});
    }
  }

  // The main fold follows a crooked path around a large open aperture. Small
  // decorative loops are threaded over the larger sweep at different rates.
  function helix(){
    const turns=1.03+.52*g7
    const path=t=>{
      const a=turns*tau*t+phi
      const r=.41+.23*t+.18*cos(2*a+g4)+.08*cos(3*a-phi)
      return [r*cos(a)+.64*(t-.5),r*sin(a)*(.86+.31*g0),.099*sin(3*a+g1)+.81*(t-.5)]
    }
    const core=spine(path,.117,40,.61,2.4)
    const radius=t=>(.079+.051*g1)*(.83+.21*cos(13*t+phi))*bulge(t)**.52
    tube(path,(t,u)=>radius(t)*(1+.047*cos(tau*4*u+22*t)),1,core,detail(34,18,10),detail(203,103,60),
      {dye:t=>.46+.46*sin(6*t+phi),aspect:5})
    const n=detail(29,18,8)
    for(let i=0;i<n;i++){
      const t=(i+.5)/n,angle=t*15+phi+.24*cos(t*9)
      const q=core(t),p=path(t),r=radius(t)
      const [x,y]=frame(path,t,Z)
      const a=add(add(O,x,cos(angle)),y,sin(angle))
      const b=add(add(O,x,-sin(angle)),y,cos(angle))
      const twist=range(-.51,.51),len=range(.16,.45)*(.71+.54*g4)
      const echo=chirality*range(1,3.3)
      const base=add(p,a,r*.58)
      const loop=v=>add(add(add(base,a,len*(v+.036*sin(tau*v*echo))),
        b,.093*sin(tau*v*echo)*bulge(v)),tangent(path,t),twist*v*.37+.059*(cos(v*echo*tau)-1))
      const birth=i%4===0?range(.19,.77):0,life=birth?bud(base,q,birth):{}
      const skin=i%3===2?limb(loop,q,7,.021,.35,birth):q
      const w=range(.012,.043)
      tube(loop,s=>w*(.41+.67*bulge(s))*(1-.53*s),i%3===1?5:2,skin,
        detail(11,7,4),detail(63,36,16),{...life,dye:s=>clamp(g0*.28+.68*s),aspect:5})
    }
    for(let j=0;j<detail(13,6,3);j++){
      const a=j*2.4,turn=range(3,16)
      const strand=t=>add(path(t),[.19*cos(a+t*turn),.16*sin(a+t*turn),.17*sin(9*t+a)])
      tube(strand,t=>.007*bulge(t),j%4===0?7:6,core,detail(5,4,3),detail(157,72,30),{dye:j%3*.42,aspect:5})
    }
  }

  // Long ribbons of coloured elastic. Some remain tightly braided, others
  // peel away. Whorls are drawn in a moving frame along individual strands.
  function swimmer(){
    const arc=t=>[2.45*(t-.5),.29*sin(5*t+phi)+.19*cos(9*t),.23*cos(6*t+phi)]
    const core=spine(arc,.107,29,.54)
    const groups=detail(14,10,5)+floor(4*g7),turns=chirality*(3+g4*8)
    for(let i=0;i<groups;i++){
      // Preserve angular ordering through the twist. Alternate lanes
      // carry the heaviest yarns so they have room for their winding.
      const a=tau*i/groups,pitch=turns+range(-.035,.035)
      const freq=range(5,7)
      const d=(i%2?.235:.408)+range(-.018,.018),swell=range(.06,.14)
      const path=t=>{
        const theta=a+pitch*t+.46*sin(4*t+phi)
        const r=d*(.96+swell*sin(freq*t+phi)+.088*sin(9*t))
        return add(arc(t),[.038*cos(8*t),r*sin(theta),r*cos(theta)])
      }
      const w=range(.016,i%2?.044:.059),birth=i%5===2?range(.18,.75):0
      const life=birth?bud(path(.48),core(.48),birth):{}
      const bind=i<7?limb(path,core(0),17,w*.6,.3,birth):core
      const col=range(0,.65)
      const radius=t=>w*(.72+.29*sin(9*t+a))*(.37+.62*bulge(t))
      tube(path,radius,[2,1,4,3,5][i%5],bind,detail(17,10,6),detail(112,61,34),
        {...life,stretch:.54+.34*g2,spin:turns,dye:t=>col+.33*sin(t*5+a),aspect:6})
      if(i%3===0){
        const loops=detail(13,8,5),amount=range(.017,.042)
        const curl=t=>{
          const [x,y]=frame(path,t,Y)
          const ang=loops*t*tau
          const h=radius(t)*1.11+.008+amount*bulge(t)
          return add(add(path(t),x,h*cos(ang)),y,h*sin(ang))
        }
        tube(curl,t=>.009*(.29+.71*bulge(t)),i%2?FIBRE:1,bind,detail(7,5,3),detail(289,119,57),
          {...life,dye:t=>.91-.41*t,aspect:7})
      }
    }
  }

  // Follow a chaotic flow, then transport soft cords and fragile outlines
  // along it. Changing the integration interval changes the entire gesture.
  function threadfin(){
    const points=[]
    const a=8+g1*6,b=2.1+.92*g3,c=25+g5*8
    let x=range(-7,7),y=range(2,7),z=range(12,24)
    const end=floor(272+208*g4)
    for(let k=0;k<end+140;k++){
      const u=a*(y-x),v=x*(c-z)-y,w=x*y-b*z
      x+=u*.004;y+=v*.004;z+=w*.004
      if(k>=140)points.push([x*.035,y*.017,(z-25)*.025])
    }
    const avg=points.reduce((p,q)=>add(p,q,1/points.length),[0,0,0])
    const radius=max(.18,...points.map(p=>hypot(...sub(p,avg))))
    const path=t=>{
      const f=clamp(t)*(points.length-1), i=min(points.length-2,floor(f))
      return add(O,sub(mix(points[i],points[i+1],f-i),avg),1.04/radius)
    }
    const core=spine(path,.047,detail(48,36,21),.54,2.4)
    const wires=detail(17,11,6)+floor(g0*3)
    for(let i=0;i<wires;i++){
      const off=tau*i/wires,span=range(.4,1.),start=range(0,1-span)
      const amount=range(.056,.30),wave=range(7,15)*chirality
      const strand=t=>{
        const u=start+t*span
        const r=amount*(.43+.77*bulge(t))
        return add(path(u),[r*sin(off+u*wave),r*cos(off+u*wave),r*sin(off+5*u)])
      }
      const q=t=>core(start+t*span)
      const life=i%4?{anchor:t=>path(start+t*span),birth:t=>.06+.64*(start+t*span)+.13*i/wires}:{}
      const ny=detail(231,104,56),w=range(.007,.041)
      const mat=[6,2,4,1,5,2][i%6]
      if(i%6===1)veil(strand,t=>.067*bulge(t),q,detail(11,6,3),ny,
        {...life,twist:6+2*g7,offset:off,pleats:2,hem:0,aspect:4})
      else tube(strand,t=>w*(.29+.72*bulge(t))*(.83+.17*cos(19*t+off)),
        mat,q,detail(11,7,4),ny,{...life,dye:t=>clamp(i/wires+.21*sin(t*7+phi)),aspect:5})
    }
  }

  function laceCloud(){
    // Clip the Voronoi diagram against a disc, then fold the whole chart
    // through space. Quadratic corners make adjacent rings touch softly.
    const count=detail(69,41,21)+floor(g7*detail(13,5,3));
    const sites=[];
    for(let j=0;j<count;j++){
      const a=j*2.399963+phi+range(-.11,.11),r=sqrt((j+.5)/count)*range(.89,1.04);
      sites.push([r*cos(a),r*sin(a)]);
    }
    const rim=Array.from({length:32},(_,j)=>[cos(tau*j/32),sin(tau*j/32)]);
    const form=(x,y,h=0)=>{
      const a=chirality*(1.12+g4*1.17)*x+.38*sin(5*y+phi);
      const k=.74+.27*sin(x*4.3+phi)+.11*cos(9*y-4*x);
      const rise=.29*sin(4*x+phi)+.12*cos(6*y+3*x)+.12*sin(9*x-5*y+g0);
      return [x*1.05+.23*y*y*cos(4*x+phi),k*y*cos(a)-h*sin(a)+.24*sin(3*x+g1*5),
        rise+k*y*sin(a)+h*cos(a)];
    };
    const n=20,core=spine(t=>form(2*t-1,0),.10,n,.39,2);
    const rims=[];
    for(const side of [-1,1]){
      const ids=[];
      for(let j=0;j<=n;j++){
        const t=j/n,id=node(form(2*t-1,side*bulge(t)),.035,.31,6*t+side);
        link(id,closest(core(t)),.35);
        if(j)link(id,ids[j-1],.45);
        if(j>1)link(id,ids[j-2],.21);
        ids.push(id);
      }
      rims.push(ids);
    }
    function skin(x,y){
      const t=clamp(.5+.5*x),q=core.linear(t),j=min(n-1,floor(t*n)),e=rims[y<0?0:1];
      return bridge(q,[e[j],e[j+1],q[2]],clamp(abs(y)/bulge(t)));
    }
    for(let j=0;j<count;j++){
      const site=sites[j],sx=site[0],sy=site[1];
      let cell=rim;
      for(const peer of sites){
        if(peer===site)continue;
        const dx=peer[0]-sx,dy=peer[1]-sy;
        const edge=(dx*(peer[0]+sx)+dy*(peer[1]+sy))*.5;
        const next=[];
        for(let i=0;i<cell.length;i++){
          const a=cell[i],b=cell[(i+1)%cell.length];
          const da=dx*a[0]+dy*a[1]-edge,db=dx*b[0]+dy*b[1]-edge;
          if(da<=0)next.push(a);
          if((da<=0)!==(db<=0)){
            const t=da/(da-db);
            next.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
          }
        }
        cell=next;
      }
      if(cell.length<3)continue;
      const m=cell.length,k=range(.33,.72),puff=range(.024,.089);
      const ring=(u,v)=>{
        const f=u*m,i=floor(f),t=f-i;
        const a=cell[i%m],b=cell[(i+1)%m],c=cell[(i+2)%m];
        const l=.5*(1-t)**2,r=.5*t*t,w=1-l-r;
        const s=1-(1-k)*(.5-.5*cos(PI*v));
        const x=sx+s*(a[0]*l+b[0]*w+c[0]*r-sx);
        const y=sy+s*(a[1]*l+b[1]*w+c[1]*r-sy);
        return [x,y,puff*sin(PI*v)];
      };
      const at=(u,v)=>form(...ring(u,v)),tint=range(.14,.84);
      const segments=detail(40,23,13),depth=detail(10,7,5);
      patch(segments,depth,at,j%7===2?3:2,(v,u)=>skin(...ring(u,v)),
        {wrap:true,dye:v=>tint*.68+.32*v,thick:.64});
      const mouth=u=>at(u,1);
      tube(mouth,.0068+g6*.0038,j%9?4:7,u=>skin(...ring(u,1)),detail(6,4,3),segments,
        {dye:.87,aspect:3});
      if(j%3===1){
        const p=mouth(.25),q=skin(...ring(.25,1)),birth=range(.17,.77);
        const pane=(u,v)=>mix(mouth(u),form(sx,sy,-.13),v);
        patch(segments,detail(6,4,2),pane,0,(v,u)=>skin(...ring(u,1)),
          {...bud(p,q,birth),wrap:true,dye:.85,thick:.21});
      }
    }
  }

  function froth(){
    // Start with a staggered curl. Successive generations of smaller
    // bubbles take unoccupied tangent positions on an earlier generation.
    const axis=t=>[1.65*(t-.5)+.17*sin(5*t+phi),.38*sin(6.4*t+phi),
      .33*cos(5.4*t+.81*phi)+.12*sin(12*t)];
    const core=spine(axis,t=>.19+.14*bulge(t),15,.42,2);
    const bubbles=[];
    // Resolve the seed pearls against every neighbour before adding the
    // smaller generations. Neck lengths follow the residual spaces.
    const centres=Array.from({length:10},(_,i)=>axis((i+.5)/10));
    for(let j=0;j<10;j++){
      const t=(j+.5)/10,p=centres[j];
      let r=range(.16,.23);
      for(let k=0;k<centres.length;k++)if(k!==j)
        r=min(r,.481*hypot(...sub(p,centres[k])));
      bubbles.push({p,r,q:core(t),level:0,life:{}});
      if(j){
        const a=bubbles[j-1],d=hypot(...sub(p,a.p));
        const start=.76*a.r/d,end=1-.76*r/d;
        tube(v=>mix(a.p,p,start+(end-start)*v),v=>min(r,a.r)*(.33+.12*cos(tau*v)),3,
          v=>core(t-(1-start-v*(end-start))*.1),detail(14,8,5),detail(16,9,5),
          {dye:.63,thick:.48});
      }
    }
    for(let level=1;level<=3;level++){
      const population=bubbles.length;
      const quota=[0,detail(32,22,11),detail(63,36,18),detail(110,50,22)][level];
      for(let j=0;j<quota;j++){
        for(let attempt=0;attempt<14;attempt++){
          const a=bubbles[floor(random()*population)];
          const az=range(0,tau),h=range(-1,1),d=sqrt(1-h*h);
          const r=range(.68,1.28)*[0,.12,.073,.035][level]*(.86+.37*g1);
          const p=add(a.p,[d*cos(az),d*sin(az),h],.988*(a.r+r));
          if(hypot(...p)>1.31-r || bubbles.some(b=>{
            const x=p[0]-b.p[0],y=p[1]-b.p[1],z=p[2]-b.p[2];
            return x*x+y*y+z*z < (a===b?.94:1.075)*(r+b.r)**2;
          }))continue;
          const birth=level===1&&j%2?0:level*.217+range(.012,.061);
          const life=birth?bud(a.p,a.q,birth):{};
          let q=a.q;
          if(level<3){
            const id=node(p,r*.88,.41,phi+az,birth);
            link(id,closest(a.q),.67);
            link(id,closest(core(clamp(p[0]/1.65+.5))),.36);
            q=point(id);
          }
          bubbles.push({p,r,q,level,life});
          break;
        }
      }
    }
    for(let i=0;i<bubbles.length;i++){
      const {p,r,q,level,life}=bubbles[i];
      const nx=[detail(46,26,14),detail(29,17,10),detail(15,9,5),detail(10,6,4)][level];
      const ny=[detail(32,18,10),detail(21,12,7),detail(10,6,4),detail(7,4,3)][level];
      const mat=level===0?(i%2?3:8):[8,3,4,5,8,2,3][floor(random()*7)];
      const elongation=range(.953,1.02);
      bead(p,r,mat,q,{...life,nx,ny,length:elongation,dye:range(.12,.94),
        stretch:range(.955,1.018),thick:.38+.1*level,axis:[sin(i*3),1,cos(i+phi)]});
      if(level<2 && i%2===0){
        const a=i+phi;
        const ring=t=>add(p,[r*cos(t*tau)*1.045,r*1.045*sin(t*tau)*sin(a),r*1.045*sin(t*tau)*cos(a)]);
        tube(ring,r*.052,i%7?2:7,q,detail(6,4,3),detail(38,21,10),{...life,dye:.73,aspect:5});
      }
    }
  }

  function pillow(){
    // Interlocked inflatable toroids. Their centres slip out of plane while
    // the section rotates, puckers and expands between oblique seams.
    for(let h=0;h<2;h++){
      const scale=h?.69+.16*g1:.89;
      const rot=h?.72+.79*g0:.09+.54*g2;
      const offset=h?.43:-.29;
      const orbit=(t,r=0,z=0)=>{
        const a=t*tau+phi;
        const b=a+.14*sin(2*a+g3);
        const radius=scale*(.644+.117*sin(3*a+phi)+.077*cos(2*a+g7))+r;
        const ux=cos(b)*radius,uy=sin(b)*radius;
        const uz=z+.213*sin(2*a+phi+h)+.068*sin(5*a);
        return [ux+offset,uy*cos(rot)-uz*sin(rot),uz*cos(rot)+uy*sin(rot)];
      };
      const axis=t=>orbit(t),n=detail(27,21,13);
      const core=spine(axis,.17,n,.38,3.4);
      const ids=Array.from({length:n},(_,j)=>closest(core(j/n)));
      ids.push(ids[0]);
      link(ids[0],ids[n-1],.68);
      link(ids[1],ids[n-1],.45);
      const skin=t=>spline(ids,clamp(t)*n);
      const slices=detail(170,96,46),panels=4+floor(g6*9)+h;
      const ring=(u,t)=>{
        const angle=tau*t;
        const a=tau*u+angle*chirality+.42*sin(3*angle+phi);
        const seam=.5+.5*cos(panels*angle+tau*u+.77*sin(3*angle));
        const rise=.78+.28*sin(2*angle+g7)+.132*cos(angle*3+phi);
        const r=scale*(.242+.056*g2)*rise*(1-.18*seam**7+.13*cos(3*a+2*angle)+.038*sin(6*a-7*angle));
        return orbit(t,cos(a)*r,sin(a)*r*(1.01+.24*sin(3*angle)));
      };
      patch(detail(99,49,24),slices,ring,h?1:2,skin,{wrap:true,thick:.74,aspect:3,
        dye:(v,u)=>.46+.32*cos(v*tau*2+tau*u+.8*sin(6*v))});
      for(let j=0;j<3;j++){
        const line=t=>ring(j/3+.031*sin(5*t*tau+phi),t);
        tube(line,j?.007:.011,j===0?4:2,skin,detail(6,4,3),slices,
          {dye:.67+j*.13,aspect:7});
      }
      const cuffs=detail(14,8,4);
      for(let j=0;j<cuffs;j++){
        const t=(j+range(.19,.81))/cuffs;
        const band=v=>ring(v,t+.012*sin(tau*v+phi));
        const life=bud(band(.5),skin(t),range(.18,.76));
        const w=range(.004,.014);
        tube(band,w,j%5===0?7:5,v=>skin(clamp(t+.012*sin(tau*v+phi))),
          detail(7,4,3),detail(51,25,12),{...life,dye:range(.41,.94),aspect:4});
      }
      if(h){
        const strip=t=>orbit(t,.372,.13*sin(t*tau*5));
        veil(strip,t=>.084+.044*sin(4*t*tau+phi),skin,
          detail(17,9,5),slices,{twist:chirality*tau,pleats:3,aspect:4});
      }
    }
  }

  function mobile(){
    // A kinetic construction. Skew axes, partial turns, eccentric bands
    // and independently supported counterweights break the repeated orbit.
    const axis=t=>[.94*(t-.5),.36*sin(6*t+phi),.27*cos(7*t+phi*.7)];
    const core=spine(axis,.12,13,.52,1.7);
    const bands=detail(17,12,8)+floor(g4*detail(4,3,2));
    for(let i=0;i<bands;i++){
      // Keep each orbit on its own eccentric shell. A shared smooth warp
      // preserves negative space at crossings even for opposite inclinations.
      const t=(i+.51)/bands,q=core(t);
      const gap=1.04/bands;
      const lean=1.13*sin(t*5+phi)+range(-.59,.59);
      const yaw=t*(3.46+4*g0)+.67*cos(i)+phi;
      const x=[cos(yaw),sin(yaw),0],y=[-sin(yaw)*cos(lean),cos(yaw)*cos(lean),sin(lean)];
      const z=cross(x,y);
      const radius=.17+t*1.04;
      const shape=range(.74,1.14),phase=range(0,tau);
      const sweep=i%3?1:range(.43,.88),pitch=i%3?0:range(-.23,.23);
      const orbit=(v,offset=0,lift=0)=>{
        const a=v*tau*sweep+phase,b=a+.091*sin(3*a+phi);
        const vec=add(add(add(O,x,cos(b)),y,shape*sin(b)),z,
          pitch*(v-.5)+.126*sin(2*a+phi)+lift);
        const [u,w,d]=add(O,unit(vec),radius+offset);
        return [u+.068*sin(3*w+phi),w*.91+.037*sin(3*d),d+.055*cos(4*u+g7)];
      };
      const start=0,life={};
      const ids=[],steps=detail(7,6,4);
      for(let k=0;k<=steps;k++){
        if(!pitch&&k===steps){ids.push(ids[0]);break;}
        const id=node(orbit(k/steps),.022,.55,phi+t*6+k*.38,start);
        link(id,closest(q),.46);
        ids.push(id);
      }
      for(let k=1;k<ids.length;k++){
        link(ids[k-1],ids[k],.82);
        if(k>1)link(ids[k-2],ids[k],.56);
      }
      const skin=v=>spline(ids,v*steps);
      const gauge=gap*range(.17,i%2?.27:.21),style=i%5,rows=detail(111,61,34);
      const width=v=>gauge*(.93+.28*sin(3*v*tau+phi));
      const path=v=>orbit(v);
      tube(path,width,[7,1,4,2,3][style],skin,detail(13,8,5),rows,
        {...life,dye:range(.16,.94),stretch:style===0?.37:1.13,spin:chirality*tau,aspect:6,hint:z});
      if(i%2===0){
        const second=v=>orbit(v,gap*.41);
        tube(second,.0058,i%4===0?7:4,skin,detail(5,4,3),rows,
          {...life,dye:.67,aspect:7});
        for(const u of [.14,.6,.92]){
          tube(a=>mix(path(u),second(u),a),.004,4,skin(u),4,4,{dye:.61});
        }
      }
      if(i%3===0){
        const v=range(.04,.92);
        const anchor=orbit(v),r=gap*.39,span=range(.13,.31)/radius;
        const flourish=bud(anchor,skin(v),range(.18,.73));
        const end=orbit(v,0,span);
        const stop=max(.2,1-r*.81/hypot(...sub(end,anchor)));
        tube(u=>orbit(v,0,span*stop*u),.006,7,skin(v),detail(8,5,3),detail(12,7,4),
          {...flourish,dye:.55});
        bead(end,r,i%2?3:4,skin(v),{...flourish,axis:z,length:1.13,dye:.83,
          nx:detail(18,11,6),ny:detail(14,8,4)});
      }
      if(i%5===2){
        patch(detail(9,5,3),rows,(u,v)=>orbit(v,0,-.107*u*(1+.31*sin(v*tau*3))),0,skin,
          {...life,aspect:6,dye:.41,thick:.24});
      }
    }
  }

  // A torn pinwheel. Each scroll is integrated from its turning rate, so the
  // silk winds back on itself without a centre seam or a common radial hub.
  function arabesque(){
    const seam=t=>[.28*(t-.5),.091*sin(5*t+phi),.46*(t-.5)+.037*cos(8*t)];
    const core=spine(seam,.051,10,.54,.8);
    const count=5+floor(3.99*g0),sweep=3.39+2.61*g3;
    const steps=86;
    for(let j=0;j<count;j++){
      const f=(j+.47)/count,root=seam(f),q=core(f);
      const a=phi+sweep*(f-.5)+range(-.14,.14);
      const turn=chirality*range(4.54,7.7),tilt=range(-.32,.32);
      const distance=range(1.23,1.72)*(.83+.19*cos(3*f+phi));
      const pitch=range(.09,.21),offset=range(0,tau),curl=range(.27,.56);
      const width=(.087+.084*g1)*range(.69,1.12);
      const centre=[root],axes=[];
      for(let i=0;i<=steps;i++){
        const t=i/steps,b=a+turn*(.104*t+.896*t**(2.6+1.3*g7));
        const lift=tilt+pitch*cos(5*t+offset);
        const dir=unit([cos(b),sin(b),lift]);
        const side=[-sin(b),cos(b),0];
        const normal=cross(dir,side);
        const roll=.48*sin(6*t+offset)+chirality*(.23+curl)*t*tau*.43;
        axes.push([add(add(O,side,cos(roll)),normal,sin(roll)),
          add(add(O,normal,cos(roll)),side,-sin(roll))]);
        centre.push(add(centre[i],dir,distance*(1-.21*t)/steps));
      }
      const sample=(t,k)=>{
        const h=clamp(t)*steps,i=min(steps-1,floor(h));
        return k<0?mix(centre[i],centre[i+1],h-i):mix(axes[i][k],axes[i+1][k],h-i);
      };
      const arc=t=>sample(t,-1);
      const birth=j%3===1?range(.19,.70):0;
      const life=birth?bud(root,q,birth):{};
      const skin=limb(arc,q,detail(16,12,8),.044,.36,birth);
      const pleats=6+floor(5*g2);
      const ribbon=(u,t)=>{
        const x=2*u-1,phase=pleats*tau*t+offset+.88*x+.7*sin(9*t);
        const r=width*bulge(t)**1.38*(1.39-.85*t);
        const w=r*x*(1+.14*x*sin(phase));
        const h=r*(.34*(1-x*x)+x*x*(.22*cos(phase)+.11*sin(2*phase)));
        return add(add(arc(t),sample(t,0),w),sample(t,1),h);
      };
      const rows=detail(78,47,25);
      patch(detail(23,11,6),rows,ribbon,j%3===2?0:2,skin,
        {...life,dye:(t,u)=>.035+.62*t+.29*u*u+.11*cos(a),thick:.37,aspect:4});
      for(const edge of [0,1]){
        const path=t=>ribbon(edge,t);
        tube(path,t=>(edge?.009:.004)*(.14+.86*bulge(t)),edge?1:6,skin,
          detail(6,4,3),rows,{...life,dye:t=>.21+.66*t+.18*edge,aspect:6});
      }
      // An offset skirt unfolds beneath the leading edge.
      const lower=(u,t)=>add(add(ribbon(u,t),sample(t,1),-.091*u*bulge(t)),
        sample(t,0),.048*u*bulge(t)*sin(8*t+offset));
      patch(detail(11,7,3),rows,lower,0,skin,
        {...life,dye:(t,u)=>.91-.68*t+.093*u,aspect:5,thick:.27});
      for(let k=0;k<detail(13,6,2);k++){
        const t=range(.23,.86),p=ribbon(1,t),s=skin(t);
        const h=range(.022,.077),spin=range(4.3,7.8);
        const curl=v=>add(add(add(p,sample(t,0),h*(1-cos(spin*v))),
          sample(t,1),h*sin(spin*v)),tangent(arc,t),v*.079);
        tube(curl,v=>.0051*(1-.72*v),6,s,3,detail(27,14,7),
          {...life,dye:.73+.19*cos(offset),aspect:3});
      }
    }
  }

  // A single broad calligraphic gesture. Split the brush at changes in
  // pressure, leave dry gaps, then regather its filaments in the return stroke.
  function brushstroke(){
    const knots=[[-.98,-.23-.19*g0,.17],[-1.17,-.39-.13*g0,.09],[-1.22,-.055,.03],
      [-.83,.17,-.09],[-.47,.51+.32*g1,-.15],
      [-.14+.22*g2,.54,-.27],[-.33,.13,-.12],[-.69+.16*g3,-.11,.16],
      [-.19,-.18,.28],[.28,.29+.23*g7,.07],[.69+.19*g2,.29,-.18],
      [.46,-.16,-.27],[.32,-.51-.26*g1,-.058],[.71,-.59,.22],[1.11,-.19,.19],
      [1.18,.24+.26*g3,.16],[.97,.18+.17*g3,.07]];
    for(let i=0;i<knots.length;i++){
      const p=knots[i];
      p[0]+=.074*cos(i*1.7+phi);
      p[1]=chirality*(p[1]+.093*sin(i*1.8+phi));
      p[2]+=.12*cos(i*.82+phi);
    }
    function script(t){
      const h=clamp(t)*(knots.length-1),i=min(knots.length-2,floor(h)),s=h-i;
      const p=knots[max(0,i-1)],a=knots[i],b=knots[i+1],q=knots[min(i+2,knots.length-1)];
      const m=s*s*(3-2*s);
      return add(add(mix(a,b,m),sub(b,p),.5*s*(1-s)**2),sub(q,a),-.5*s*s*(1-s));
    }
    const spineSkin=spine(script,.048,detail(43,32,22),.53,1.7);
    // Transport once per stroke. All dry hairs use the same evolving basis.
    const n=288,frames=[];
    let hint=Z;
    for(let i=0;i<=n;i++){
      const t=i/n,[b,x]=frame(script,t,hint);
      hint=b;
      const a=.76*sin(t*11+phi)+.7*cos(6*t+g2);
      frames.push([script(t),add(add(O,x,cos(a)),b,sin(a)),add(add(O,b,cos(a)),x,-sin(a))]);
    }
    const trace=(t,x,z)=>{
      const f=clamp(t)*n,i=min(n-1,floor(f)),s=f-i;
      const pressure=.53+.33*sin(12*t+phi)+.13*cos(21*t+g1);
      const spread=(.083+.15*g4)*(.3+pressure)*(.63+.49*bulge(t));
      const side=k=>add(add(frames[k][0],frames[k][1],x*spread),frames[k][2],z*spread);
      return mix(side(i),side(i+1),s);
    };
    const hairs=detail(122,48,16)+floor(g7*detail(17,8,4));
    const locks=4+floor(3*g0);
    for(let i=0;i<hairs;i++){
      const group=i%locks,w=group/(locks-1),gap=w*2-1;
      const phase=tau*w+phi,skew=range(-.18,.18),air=range(.03,.31);
      const turns=range(5,13),slip=range(0,tau),thin=i>=locks;
      const begin=thin?range(0,.24):.007*i,end=thin?range(.76,1):1-.006*i;
      const progress=u=>begin+(end-begin)*u;
      const path=u=>{
        const t=progress(u);
        const sweep=(.72*gap+.38*sin(9*t+phase)+skew)*(.74+.49*cos(t*9+phi));
        const loose=air*(.36+1.6*(1-bulge(u)));
        return trace(t,sweep+loose*sin(turns*t+slip),
          .56*cos(7*t+phase)+loose*cos(turns*t+slip));
      };
      const bind=u=>spineSkin(progress(u));
      const life=i%8===3?bud(path(0),bind(0),range(.11,.71)):{};
      const thickness=thin?range(.0027,.0058):range(.013,.029);
      const radius=u=>thickness*(.16+.87*bulge(u)**1.42);
      const shade=range(-.069,.048);
      tube(path,radius,thin?6:group%2?2:1,bind,detail(5,4,3),
        thin?detail(78,57,35):detail(179,106,65),
        {...life,dye:u=>.06+.47*w+.38*progress(u)+shade,aspect:8});
    }
  }

  // A deep scalloped ruff, cut into many folds. Each tier opens in its own
  // plane on a curved drawstring. Its pinched ends disappear into the gather.
  function flounce(){
    const bow=t=>[1.57*(t-.5)+.12*sin(4*t+phi),
      (.81+.27*g1)*(t-.5)**2*2.1-.16+.16*cos(7*t+phi),
      .26*sin(5*t+phi)+.16*(t-.5)];
    const core=spine(bow,.082,detail(26,20,14),.55,2);
    tube(bow,t=>.027+.037*bulge(t),1,core,detail(16,9,5),detail(94,51,30),
      {dye:t=>.91-.81*t,aspect:5});
    const tiers=detail(18,13,8)+floor(4*g0);
    const sweep=chirality*(1.17+1.77*g2);
    const size=.36+.17*g7;
    for(let j=0;j<tiers;j++){
      const f=(j+.48)/tiers,p=bow(f),base=core(f),d=tangent(bow,f);
      const [x,y]=frame(bow,f,Y);
      const angle=phi+sweep*(f-.5)+.45*sin(f*7)+range(-.13,.13);
      const breadth=range(3.55,5.04),count=6+floor(3*g4),shift=range(-.8,.8);
      const length=size*(.49+.61*bulge(f))*range(.84,1.13);
      const face=(u,t)=>{
        const a=angle+(t-.5)*breadth;
        const b=tau*count*t+shift+u*.59+.35*sin(8*t+phi);
        const cut=bulge(t)**.87;
        const r=length*u*cut*(.99+.086*sin(b)*u+.093*cos(2*a+f*3));
        const tuck=.10*length*u*u*cut*(cos(b)+.23*cos(2*b+u));
        const rise=length*u*cut*(.45*u-.23+.08*sin(3*a+f*5));
        return add(add(add(p,x,r*cos(a)),y,r*sin(a)),d,rise+tuck);
      };
      const birth=j%5===3?range(.18,.74):0;
      const life=birth?bud(p,base,birth):{};
      const skin=limb(u=>face(u,.5),base,detail(5,4,3),.019,.26,birth);
      const cut=(u,t)=>face(.036+.964*u,t);
      const rows=detail(59,38,23);
      const shade=.11+.18*sin(4*f+phi)+.35*f;
      patch(detail(15,9,5),rows,cut,j%4===1?0:1,(t,u)=>skin(.036+.964*u),
        {...life,thick:.43,dye:(t,u)=>shade+.47*u+.12*cos(t*7+phi),aspect:3});
      const lip=t=>face(1,t);
      tube(lip,t=>(.005+.004*bulge(t)),j%3===2?5:2,skin(1),detail(7,5,3),rows,
        {...life,dye:t=>.91-.34*f+.093*sin(t*8),aspect:5});
      // A floating line of gauze sits just inside the ruffled crest.
      const under=(u,t)=>add(face(.72+.25*u,t),d,-.038*bulge(t)*(1+.3*u));
      patch(detail(6,4,2),rows,under,0,(t,u)=>skin(.72+.25*u),
        {...life,dye:(t,u)=>.68+.21*u-.19*f,thick:.29,aspect:5});
      for(let k=0;k<detail(8,4,2);k++){
        const t=range(.08,.92),a=angle+(t-.5)*breadth;
        const dir=add(add(O,x,cos(a)),y,sin(a));
        const hook=range(3.8,6.49),height=range(.024,.067),start=lip(t);
        const curl=v=>add(add(start,dir,height*(.38*v+sin(hook*v))),
          d,.43*height*(1-cos(hook*v)));
        tube(curl,v=>.0039*(1-.64*v),6,skin(1),3,detail(24,13,7),
          {...life,dye:.96-.44*f,aspect:3});
      }
    }
  }

  // A dual vertex on each cut lattice cube. Every edge on which the field
  // changes sign links four such vertices. This lets the number and layout of
  // tunnels change without stitching together intersecting primitive meshes.
  function sugarSurface(field,kind){
    const n=detail(57,32,29),stride=n+1,slab=stride*stride,span=2.34,step=span/n;
    const value=new Float32Array(slab*stride),id=new Int32Array(value.length);
    const at=i=>step*i-span*.5;
    let index3=0;
    for(let k=0;k<=n;k++)for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
      value[index3++]=field(at(i),at(j),at(k));
    }
    const backbone=t=>[1.83*(t-.5),.121*sin(t*6+phi),.12*cos(7*t+phi)];
    const core=spine(backbone,t=>.14+.22*bulge(t),21,.44,2);
    const corners=[0,1,stride,stride+1,slab,slab+1,slab+stride,slab+stride+1];
    const pairs=[0,1,2,3,4,5,6,7,0,2,1,3,4,6,5,7,0,4,1,5,2,6,3,7];
    const d=new Float32Array(8);
    function vertex(x,y,z,nx,ny,nz){
      const norm=hypot(nx,ny,nz);
      const t=clamp(.5+x/1.86),q=core(t);
      const a=count++,o=20*a;
      vertices[o]=x;vertices[o+1]=y;vertices[o+2]=z;vertices[o+3]=kind;
      vertices[o+4]=norm?nx/norm:0;vertices[o+5]=norm?ny/norm:0;
      vertices[o+6]=norm?nz/norm:1;vertices[o+7]=.54+.18*sin(6*y+phi);
      vertices[o+8]=1.26*(x+.41*z);vertices[o+9]=1.26*(y-.32*z);
      vertices[o+10]=.44+.26*sin(5*x+3*y+phi)+.14*cos(7*z-4*x);
      // Unfold the outer rolls in sequence while retaining a closed mesh.
      vertices[o+11]=min(.77,.69*max(0,2.1*abs(x)-.81));
      vertices[o+12]=x;vertices[o+13]=.71*y;vertices[o+14]=.68*z;
      vertices[o+15]=closest(q);
      vertices[o+16]=q[0];vertices[o+17]=q[1];vertices[o+18]=q[2];vertices[o+19]=q[3];
      return a;
    }
    // Hermite edge midpoints follow both tangent planes. The subdivision
    // uses the same positions and normals on either side of a shared edge.
    function middle(a,b){
      const i=a*20,j=b*20,v=vertices;
      const x=v[j]-v[i],y=v[j+1]-v[i+1],z=v[j+2]-v[i+2];
      const di=(x*v[i+4]+y*v[i+5]+z*v[i+6])*.125;
      const dj=(x*v[j+4]+y*v[j+5]+z*v[j+6])*.125;
      return vertex((v[i]+v[j])*.5+(v[j+4]*dj-v[i+4]*di),
        (v[i+1]+v[j+1])*.5+(v[j+5]*dj-v[i+5]*di),
        (v[i+2]+v[j+2])*.5+(v[j+6]*dj-v[i+6]*di),
        v[i+4]+v[j+4],v[i+5]+v[j+5],v[i+6]+v[j+6]);
    }
    function quad(a,b,c,e){
      indices[index++]=a;indices[index++]=b;indices[index++]=c;
      indices[index++]=a;indices[index++]=c;indices[index++]=e;
    }
    function face(a,b,c,e,flip){
      if(flip){const t=e;e=b;b=t;}
      if(lod===2){quad(a,b,c,e);return;}
      reserve(5,24);
      const ab=middle(a,b),bc=middle(b,c),ce=middle(c,e),ea=middle(e,a),p=middle(ab,ce);
      quad(a,ab,p,ea);quad(ab,b,bc,p);quad(p,bc,c,ce);quad(ea,p,ce,e);
    }
    for(let k=0;k<n;k++)for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const p=k*slab+j*stride+i;
      const first=value[p]<0;
      let cut=false;
      for(let a=1;a<8;a++)if((value[p+corners[a]]<0)!==first){cut=true;break;}
      if(!cut)continue;
      for(let a=0;a<8;a++)d[a]=value[p+corners[a]];
      let x=0,y=0,z=0,weight=0;
      for(let a=0;a<24;a+=2){
        const b=pairs[a],c=pairs[a+1];
        if((d[b]<0)===(d[c]<0))continue;
        const f=d[b]/(d[b]-d[c]);
        x+=a<8?f:b&1;y+=a>=8&&a<16?f:(b>>1)&1;z+=a>=16?f:b>>2;
        weight++;
      }
      x=at(i+x/weight);y=at(j+y/weight);z=at(k+z/weight);
      const h=step*.19;
      const nx=field(x+h,y,z)-field(x-h,y,z);
      const ny=field(x,y+h,z)-field(x,y-h,z);
      const nz=field(x,y,z+h)-field(x,y,z-h);
      reserve(1,18);
      const a=vertex(x,y,z,nx,ny,nz);id[p]=a;
      if((d[1]<0)!==first&&j&&k)face(a,id[p-stride],id[p-stride-slab],id[p-slab],!first);
      if((d[2]<0)!==first&&i&&k)face(a,id[p-slab],id[p-slab-1],id[p-1],!first);
      if((d[4]<0)!==first&&i&&j)face(a,id[p-1],id[p-1-stride],id[p-stride],!first);
    }
  }

  function labyrinth(){
    // Interpolate between two triply periodic surfaces and crop the result
    // with an eccentric soft boundary. The saddle connections bifurcate.
    const freq=range(5.3,7.9)+2.04*g7,tilt=range(.08,.78);
    const horizontal=g4>.5?1.33:.91,vertical=1.13+g6*.47;
    const shell=.54+.37*g1,wall=-.19+.35*g0;
    const scale=detail(1,.92,.76);
    sugarSurface((x,y,z)=>{
      const envelope=horizontal*x*x+vertical*y*y+(1.28+g3)*z*z;
      if(envelope>1.28)return .39;
      const a=freq*scale*(x+.12*sin(3*y+phi));
      const b=freq*scale*(y+.15*cos(4*z+phi))*.94;
      const c=freq*scale*(z+.18*sin(x*3+g3))*.84;
      const ca=cos(a),cb=cos(b),cc=cos(c);
      const g=sin(a)*cb+sin(b)*cc+sin(c)*ca;
      const level=g*(1-tilt)+tilt*(ca+cb+cc)+.16*(g2-.5)-wall;
      const bounds=(envelope-shell+.15*cos(3*x-4*y+phi)*sin(5*z+phi))*3;
      return .5*(level+bounds+sqrt((level-bounds)**2+.071));
    },[1,2,4][floor(random()*3)]);
  }

  function sherbet(){
    // Carve skew passages in a rolled solid. A channel can graze the
    // outside, become a pocket, or pass entirely through the opposite face.
    const slots=3+floor(g0*6.99),channels=[];
    for(let i=0;i<slots;i++){
      const a=i*2.39996+phi,r=i===0?.03:range(.33,.67);
      const x=cos(a)*r,y=sin(a)*r;
      const u=range(-.43,.43),v=range(-.41,.41);
      channels.push([x,y,u,v,range(.13,.25),random()<.32?range(-.22,.17):-1]);
    }
    const folds=2+floor(g1*4),tilt=chirality*range(.36,1.09);
    sugarSurface((x,y,z)=>{
      if(x*x+y*y+z*z>1.27)return .22;
      const a=tilt*x,b=cos(a)*y+sin(a)*z,c=cos(a)*z-sin(a)*y;
      const u=x+.08*sin(6*b+phi),v=b+.11*sin(4*x+phi);
      const body=u*u+v*v*(1.19+g3*.63)+c*c*(1.56+g7*.66);
      let f=body-.79+.105*sin(folds*4*x+phi)*cos(5*v)+.13*sin(3*v+phi);
      for(let i=0;i<slots;i++){
        const s=channels[i],dx=x-s[0]-c*s[2],dy=b-s[1]-c*s[3];
        const hole=min((s[4]*s[4]-dx*dx-dy*dy)*3.5,c-s[5]);
        const h=max(.143-abs(hole-f),0);
        f=max(f,hole)+h*h/.572;
      }
      return f;
    },[2,3,4,5][floor(random()*4)]);
  }

  function marzipan(){
    // Several intertwining helicoids share one soft axis. Every blade
    // occupies its own angular sector, even when the pitch changes sign.
    const n=23,leaves=2+floor(g1*3.99),twist=chirality*tau*(.61+1.77*g2);
    const spinePath=t=>[2.12*(t-.5),.24*sin(6*t+phi),.16*cos(7*t+g2)];
    const core=spine(spinePath,.139,n,.52,1.24);
    tube(spinePath,t=>.094+.056*bulge(t),4,core,detail(24,13,7),detail(87,46,21),
      {aspect:3,dye:.62});
    const steps=detail(169,88,46);
    const width=detail(floor(216/leaves),floor(110/leaves),floor(44/leaves));
    for(let j=0;j<leaves;j++){
      const phase=j*tau/leaves+phi,folds=range(3.3,9.4),offset=range(0,tau);
      const radius=range(.52,.87),roll=range(.28,1.12),swing=range(-.35,.35);
      const form=(u,t)=>{
        const angle=phase+twist*t+g4*.49*sin(8*t+phi)+roll*u*.63;
        const rim=radius*(.31+.61*bulge(t))*(1+.13*cos(t*tau*folds+offset));
        const d=.061+u*rim;
        const tuck=.071*sin(13*t-3*u+offset)+.066*cos(t*tau*folds+offset)*u*u;
        const a=angle+tuck+swing*u*u;
        return add(spinePath(t),[.018*sin(8*u+phase)*bulge(t),d*cos(a),d*sin(a)]);
      };
      const rail=[];
      for(let h=0;h<=n;h++){
        const t=h/n,id=node(form(1,t),.042,.26,t*6+phase);
        rail.push(id);link(id,closest(core(t)),.47);
        if(h>0)link(id,rail[h-1],.53);
        if(h>1)link(id,rail[h-2],.24);
      }
      const bind=(v,u)=>{
        const a=core.linear(v),i=min(n-1,floor(n*v));
        return bridge(a,[rail[i],rail[i+1],a[2]],u);
      };
      patch(width,steps,form,[2,1,3,4,2][j],bind,{thick:(v,u)=>.75-.51*u,
        dye:(v,u)=>.28+.48*u+.17*cos(7*v+offset),aspect:4});
      for(const u of [.79,1]){
        tube(t=>form(u,t),u===1?.019:.005,u===1?4:6,t=>bind(t,u),
          detail(6,4,3),steps,{dye:.87,aspect:7});
      }
      const seams=detail(15,10,5);
      for(let i=0;i<seams;i++){
        const t=(i+range(.24,.76))/seams,line=u=>form(u,t);
        tube(line,.0059,i%6===0?7:2,u=>bind(t,u),detail(5,4,3),detail(23,14,8),
          {...bud(line(0),bind(t,0),range(.12,.78)),dye:.82,aspect:3});
      }
    }
  }

  function colonnade(){
    // A saddle of revolution with irregular necks, interrupted galleries,
    // twisting glass lintels, and fine glazed seams along the cut edges.
    const steps=21,rows=2+floor(4.99*g0),cols=5+floor(8.99*g2);
    const axis=t=>[.29*sin(4*t+phi),1.72*(t-.5),.18*cos(6*t+phi)];
    const core=spine(axis,t=>.11+.13*abs(t-.5),steps,.57,3.3);
    const neck=.29+.42*g7,twist=chirality*(.86+3.6*g4);
    const lobes=2+floor(g1*4),wave=1+floor(2.99*g3);
    const field=(u,t,d=0)=>{
      const a=tau*u+twist*t+.31*sin(7*t+phi);
      const r=.28+.19*g6+.35*(1-cos((t-neck)*wave*PI))*.63;
      const radius=r*(1+.16*cos(lobes*a+2*t)+.094*sin(3*a-4*t+phi))+d;
      return add(axis(t),[radius*cos(a),.061*cos(a*2+phi),radius*sin(a)*(.74+.37*g2)]);
    };
    const divisions=detail(157,84,42);
    for(let j=0;j<=rows;j++){
      const t=j/rows;
      tube(u=>field(u,t),.021+(j===0||j===rows?.026:0),j%2?2:4,core(t),
        detail(12,7,4),divisions,{dye:.68,aspect:8});
    }
    const w=max(4,floor(detail(218,103,53)/cols));
    const h=max(5,floor(detail(195,94,48)/rows));
    for(let i=0;i<cols;i++){
      const u=i/cols;
      const support=t=>field(u,t);
      tube(support,.016,2,core,detail(9,5,3),detail(113,61,29),{dye:.25+.51*u,aspect:6});
      for(let j=0;j<rows;j++){
        const a=j/rows,b=(j+1)/rows;
        const tilt=range(.11,.41),mode=random();
        const repeat=range(.76,1.51),tint=range(.14,.87);
        const arch=(s,v)=>{
          const t=a+v*(b-a);
          const opening=mode<.43?tilt*bulge(v):0;
          return field(u+(s*(1-opening*2)+opening)/cols,t,.042*sin(s*PI)*sin(v*PI*repeat));
        };
        const attach=v=>core(a+v*(b-a));
        if(mode>.28){
          patch(w,h,arch,mode>.79?3:mode>.53?1:0,attach,
            {dye:(v,s)=>tint+.18*sin((s+v)*PI),thick:v=>.57+.19*sin(v*6)});
        }else{
          const bridge=s=>field(u+s/cols,a+(b-a)*(.29+.26*sin(PI*s)));
          tube(bridge,.012,j%2?2:4,s=>core(a+(b-a)*(.29+.26*sin(PI*s))),
            detail(7,4,3),detail(22,12,7),{dye:.86});
        }
        if(mode<.43||j===i%rows){
          const path=v=>arch(.5,v);
          tube(path,.0065,mode<.37?2:7,attach,detail(6,4,3),h,
            {...bud(path(0),attach(0),range(.18,.76)),dye:.85,aspect:3});
        }
      }
    }
  }

  // Lathe an asymmetric toy from a stack of independently shaped shoulders.
  // Y increases strictly, even where two bulbs pull the waist almost closed.
  function carousel(){
    const n=1+floor(3.99*g0),lobes=3+floor(8.99*g1);
    const length=1.28+.78*g2,spin=chirality*(.28+g3*3.1);
    const axis=t=>[.094*sin(4*t+phi),length*(t-.5),.077*cos(5*t+phi)];
    const core=spine(axis,.108,detail(32,23,14),.71,.85);
    const lead=floor(g4*(n-.01));
    const shoulders=Array.from({length:n},(_,j)=>({
      t:(j+range(.32,.68))/n,
      wide:range(.185,.302)/n,
      size:j===lead?.42+.19*g7:range(.093,.37)
    }));
    function profile(t){
      let r=.061+.086*g1;
      for(const shoulder of shoulders){
        const f=(t-shoulder.t)/shoulder.wide;
        r+=shoulder.size*Math.exp(-f*f);
      }
      return r*bulge(t)**.69;
    }
    const surface=(u,t,extra=0)=>{
      const a=tau*u+spin*t+phi;
      const ripple=cos(tau*lobes*u+.46*sin(t*14));
      const r=profile(t)*(1+(.042+.144*g6)*ripple+.022*cos(2*tau*lobes*u))+extra;
      return add(axis(t),[r*cos(a),0,r*sin(a)]);
    };
    const ceramic=g7<.34?4:g7<.72?2:3;
    const dye=(t,u)=>.46+.32*cos(t*tau*n+phi+.73*sin(tau*u*3+4*t))+.18*cos(u*tau*lobes);
    patch(detail(136,71,39),detail(147,84,43),surface,ceramic,core,
      {wrap:true,dye,thick:t=>.24+.82*profile(t),aspect:1.7});
    for(let k=0;k<lobes;k++){
      const u=(k+.5)/lobes;
      const vein=v=>surface(u,.028+.944*v,.002);
      tube(vein,v=>.003+.007*bulge(v),k%4===1?7:2,v=>core(.028+.944*v),
        detail(7,5,3),detail(103,59,33),{dye:v=>.92-.71*v,aspect:7});
    }
    for(const [j,s] of shoulders.entries()){
      const q=core(s.t);
      const edge=u=>surface(u,s.t,.008);
      tube(edge,.009+(j===lead?.009:0),j===lead?4:7,q,detail(10,6,4),detail(153,83,46),
        {oval:true,dye:.23+.57*j/n,aspect:5});
      const repeats=lobes*(s.size>.39?2:1);
      for(let k=0;k<repeats;k++){
        const u=k/repeats,p=surface(u,s.t,.018);
        const r=min(.037,s.size*1.03/repeats,.053/n);
        bead(p,r,k%3?8:4,q,{...bud(p,q,.12+.59*k/repeats),axis:Y,
          length:1.31,dye:.13+.76*k/repeats,nx:detail(10,6,4),ny:detail(8,5,3)});
      }
    }
    for(const t of [0,1])bead(axis(t),.042+.023*g0,8,core(t),{dye:t,length:1.6});
  }

  // A soft rolling gear. The tooth envelope expands only outwards, so even
  // steep, densely interleaved flutes never run back through the aperture.
  function tumbler(){
    const teeth=5+floor(13.99*g0),harmonic=2+floor(3.99*g1);
    const n=detail(44,32,22),aspect=.6+.64*g3;
    const ring=u=>{
      const a=tau*u;
      return .57+.091*cos(harmonic*a+phi)+.063*sin(2*a+.23);
    };
    const depth=u=>(.046+.19*g6)*sin(tau*u*harmonic+phi)+.078*cos(3*tau*u);
    const project=(u,r,z)=>[r*cos(tau*u),aspect*r*sin(tau*u),z];
    const line=u=>project(u,ring(u),depth(u));
    // Use a single support at the seam. The last span interpolates back
    // to the first control node instead of duplicating it.
    const path=t=>line(t*n/(n+1));
    const core=spine(path,.098,n,.65,.77);
    const left=closest(core(0)),right=closest(core(1));
    link(left,right,.79);link(left,closest(core(1-1/n)),.58);
    link(right,closest(core(1/n)),.58);
    const skin=u=>{
      const f=clamp(u)*(n+1);
      return f<n?core(f/n):[right,left,1+n-f,0];
    };
    const small=.083+.082*g4;
    const profile=(u,v,extra=0)=>{
      const a=tau*u,b=tau*v,signal=.5+.5*cos(teeth*a+phi+.7*(1-cos(b)));
      const pulse=signal**(.93+.94*g7)*(.085+.11*g2);
      const rim=small*(1+.18*cos(3*b+chirality*5*a));
      const radius=ring(u)+(rim+extra)*cos(b)+pulse*max(0,cos(b))**2;
      return project(u,radius,depth(u)+(small+extra)*sin(b)*(.69+.72*g1));
    };
    patch(detail(242,131,72),detail(57,30,16),profile,g4<.38?3:1,
      (v,u)=>skin(u),{wrap:true,dye:(v,u)=>.46+.26*cos(v*tau*3+u*tau*5)+.21*sin(u*tau*teeth),
      thick:(v,u)=>.51+.17*sin(tau*u*harmonic)});
    for(let j=0;j<detail(7,5,3);j++){
      const v=.072+j*.137;
      tube(u=>profile(u,v,.004),j%3===0?.013:.006,j===1?7:2,skin,
        detail(8,6,4),detail(212,116,62),{oval:true,dye:.12+.12*j,aspect:8});
    }
    for(let j=0;j<teeth;j++){
      const u=((j-g5)/teeth+1)%1;
      const q=skin(u),p=profile(u,.25,.009);
      const start=.16+.57*(j%4)/4;
      const r=min(.052,small*.44,.64/teeth);
      bead(p,r,j%3===2?4:8,q,{...bud(p,q,start),axis:Z,length:1.27,
        dye:.83-.65*j/teeth,nx:detail(14,8,5),ny:detail(11,7,4)});
      const edge=v=>profile(u,v,.004);
      tube(edge,.0058,6,q,detail(5,4,3),detail(49,23,12),{oval:true,dye:.81,aspect:4});
    }
  }

  // A plissé fan. Each gore occupies a separate angular sector. Short
  // scalloped overlays leave a second rank of windows between the silk ribs.
  function concertina(){
    const panels=7+floor(14.99*g0),span=1.38+4.01*g1;
    const twist=chirality*(.19+.58*g4);
    const scale=.83+.17*g7,offset=span<3.1?-.415:-.061;
    const shape=(u,t,z=0)=>{
      const ripple=cos(tau*u*panels);
      const width=scale*(.71+.14*cos(3*u*PI+phi)+.106*sin(9*u+g2))+
        (.06+.12*g2)*(.5-.5*ripple);
      const r=.174+t*width,a=(u-.5)*span+twist*(r-.48);
      const crease=(.027+.105*g3)*(.28+.72*t)*ripple;
      return [r*sin(a),r*cos(a)+offset, .19*sin(2*a+phi)+crease+.23*t*(t-.6)*chirality+z];
    };
    const core=spine(u=>shape(u,0),.046,panels,.52,.62);
    const ribs=[],steps=detail(6,5,4);
    for(let j=0;j<=panels;j++){
      const u=j/panels,path=t=>shape(u,t);
      const ids=[closest(core(u))];
      for(let i=1;i<=steps;i++){
        const id=node(path(i/steps),.021,.49,phi+u*4+i*.41);
        link(id,ids[i-1],.52);
        if(i>1)link(id,ids[i-2],.29);
        if(j)link(id,ribs[j-1][i],.41);
        ids.push(id);
      }
      ribs.push(ids);
      const skin=t=>{
        const h=clamp(t)*steps,i=min(steps-1,floor(h));
        return [ids[i],ids[i+1],1+i-h,0];
      };
      tube(path,t=>(.009+.006*g7)*(.67+.33*bulge(t)),j%5?2:7,skin,
        detail(8,6,4),detail(42,23,12),{aspect:6,dye:t=>.72-.41*t});
      const tip=path(1),end=skin(1);
      bead(tip,.017+.013*g2,8,end,{...bud(tip,end,range(.15,.72)),
        axis:tangent(path,1),length:1.42,dye:.94});
    }
    for(let j=0;j<panels;j++){
      const sector=x=>(j+x)/panels;
      // Both ends use identical neighbouring support at a sewn boundary.
      const bind=(t,x)=>{
        const h=clamp(t)*steps,i=min(steps-1,floor(h));
        const pair=s=>[ribs[s][i],ribs[s][i+1],1+i-h];
        return bridge(pair(j),pair(j+1),x);
      };
      const colour=(t,x)=>.14+.68*t+.13*cos(4*t+phi+j*.53)+.08*sin(x*PI);
      const width=detail(16,10,5);
      patch(width,detail(34,21,12),(x,t)=>shape(sector(x),t),j%4===1?0:2,bind,
        {dye:colour,thick:t=>.64-.35*t,aspect:4});
      const rows=2+floor(g6*2.99);
      for(let k=0;k<rows;k++){
        const panel=(x,s)=>{
          const t=.16+.69*(k+.12+.75*s)/rows;
          const d=.429*(2*x-1)*bulge(s)**.74;
          return shape(sector(.5+d),t,.012+.061*bulge(x)*bulge(s));
        };
        const support=(s,x)=>bind(.16+.69*(k+.12+.75*s)/rows,.5+.429*(2*x-1)*bulge(s)**.74);
        patch(detail(11,6,3),detail(17,10,5),panel,(j+k)%3?3:4,support,
          {dye:s=>.91-.65*(k+s)/rows,thick:.39});
      }
      tube(x=>shape(sector(x),1),.008,5,x=>bind(1,x),detail(6,5,3),detail(24,14,8),
        {dye:.94,aspect:3});
    }
    tube(u=>shape(u,0),.022,4,core,detail(12,7,4),detail(168,95,47),{dye:.12,aspect:6});
  }

  // Slices of millefiori glass threaded on a curving satin cord. The slices
  // occupy disjoint x intervals. Their number, outline, depth and spin vary.
  function millefiori(){
    const stacks=4+floor(g0*9.99),length=1.54+.67*g4;
    const lobes=3+floor(7.99*g2),slope=chirality*(.87+5.9*g7);
    const tilt=chirality*(.23+.59*g2);
    const forward=[cos(tilt),0,sin(tilt)],side=[-sin(tilt),0,cos(tilt)];
    const axis=t=>add(add(add(O,forward,length*(t-.5)),Y,(.12+.18*g3)*sin(5.8*t+phi)),
      side,.19*cos(4.6*t+phi));
    const core=spine(axis,.084,detail(29,21,14),.54,1.7);
    tube(axis,t=>.048+.011*cos(t*17),2,core,detail(23,12,7),detail(143,76,34),
      {dye:t=>.17+.69*t,aspect:5});
    for(let j=0;j<stacks;j++){
      const f=(j+.5)/stacks,q=core(f),phase=slope*f+phi;
      const radius=(.23+.27*bulge(f)+.115*cos(11*f+phi))*range(.84,1.14);
      const span=.42*length/stacks;
      const count=(j%3===1&&g1>.5)?max(2,lobes-2):lobes;
      const amplitude=.06+.19*g6;
      const polar=(u,v,extra=0)=>{
        const a=tau*u+phase+.14*sin(tau*v),b=tau*v;
        const shape=1+amplitude*cos(count*a+phase)+.061*sin(2*a+g3);
        const r=.087+(.5+.5*cos(b))*(radius*shape-.087)+extra*cos(b);
        const origin=axis(f+(span+extra)*sin(b)/length);
        return add(add(origin,Y,r*cos(a)),side,r*sin(a));
      };
      const skin=v=>core(f+span*sin(tau*v)/length);
      // Unroll alternate glass sleeves from opposite ends of the cord.
      const open=j%3===1?0:.074+.68*(j%2?f:1-f);
      const inward=v=>axis(f+span*sin(tau*v)/length);
      patch(detail(99,58,28),detail(33,19,9),polar,[3,4,2,1][(j+floor(g1*3))%4],skin,
        {anchor:inward,birth:open,wrap:true,dye:(v,u)=>.41+.32*cos(v*tau*2+u*tau*count+phase)+.22*f,thick:.47});
      const rolled=u=>polar(u,0,.004);
      tube(rolled,.008,j%3===1?7:2,q,detail(6,4,3),detail(94,54,30),
        {anchor:()=>axis(f),birth:open,oval:true,dye:.15+.72*f,aspect:6});
      const face=j<stacks*.5?.75:.25;
      const dots=min(count,detail(10,7,3));
      for(let k=0;k<dots;k++){
        const u=((k/count-phase/tau)+1)%1;
        const p=polar(u,face,.001),r=min(span*.119,.031,.16*radius);
        const start=open||.14+.63*((k+j)%dots)/dots;
        bead(p,r,k%2?8:4,skin(face),{...bud(open?inward(face):p,skin(face),start),axis:forward,length:1.18,
          dye:.15+.75*k/dots,nx:detail(10,6,4),ny:detail(8,5,3)});
      }
    }
  }

  // A rolled, quilted tape. Every turn lives in its own radial interval.
  // The reveal travels along the spiral. Rather than dragging the tip
  // through earlier turns, each section opens out from the rolled seam.
  function pinwheel(){
    const turns=1.21+2.36*g0, pitch=.87/turns, folds=7+floor(12*g1);
    const heading=t=>phi+chirality*turns*tau*t;
    const place=(t,d,h)=>{
      const a=heading(t),r=.142+.87*t+d;
      return [r*cos(a),r*sin(a)*(.78+.31*g4),h+.14*sin(a+phi)+.14*cos(8*t+g2)];
    };
    const seam=t=>place(t,0,0);
    const skin=spine(seam,.042,detail(54,39,28),.64,1.6);
    const sweep=t=>max(0,.86*t-.044+.025*sin(t*11+phi));
    const life={anchor:seam,birth:sweep};
    const rows=detail(312,172,87);
    const tape=(u,t)=>{
      const a=tau*u, scallop=cos(t*tau*folds+.46*cos(a)+phi);
      const end=sqrt(clamp(1-(max(0,abs(t-.5)-.475)/.025)**2));
      const width=min(.139,pitch*.285)*(.84+.13*sin(13*t+phi)+.07*scallop);
      const height=(.16+.26*g3)*(.5+.65*t+.21*cos(9*t+phi)+.105*scallop);
      const roll=cos(a)*width+.073*pitch*sin(a)*sin(12*t);
      return place(t,end*roll,end*height*sin(a));
    };
    tube(seam,t=>.014+.012*t,2,skin,detail(13,8,5),rows,
      {dye:t=>.27+.44*t,aspect:11});
    patch(detail(67,36,18),rows,tape,g2<.36?3:1,skin,
      {...life,wrap:true,flip:chirality>0,aspect:7,thick:.66,
       dye:(t,u)=>.47+.28*cos(t*tau*folds+phi)+.23*sin(u*3*tau+8*t)});
    const seams=detail(7,5,3);
    for(let j=0;j<seams;j++){
      const u=(j+.26)/seams;
      const thread=t=>tape(u+.013*sin(t*tau*folds+u*7),t);
      tube(thread,t=>(j%3?.0056:.011)*bulge(t)**.47,j===2?7:j%2?4:2,skin,
        detail(7,5,3),rows,{...life,dye:.14+.77*u,aspect:9});
    }
    // A run of embossed rings, including the underside of the tape.
    for(let j=0;j<folds;j++){
      const t=(j+.47)/folds;
      tube(u=>tape(u,t),.0065,j%4?5:4,skin(t),detail(6,4,3),detail(57,28,13),
        {anchor:()=>seam(t),birth:sweep(t),oval:true,dye:.79,aspect:4});
    }
  }

  // A hollow accordion of rounded toric folds. Each axial slice has one
  // radius per angle. Its stocking stays continuous as the individual
  // chambers inflate from the narrow lining, first at alternating ends.
  function bellows(){
    const cells=5+floor(8.99*g0),lobes=2+floor(5.99*g4);
    const length=1.62+.66*g3,rot=chirality*(1.2+4.75*g2);
    const axis=t=>[.245*sin(5.5*t+phi),length*(t-.5),.17*cos(7*t+phi)];
    const core=spine(axis,.082,detail(36,24,17),.58,1.53);
    const stage=t=>{
      const p=g5<.33?abs(2*t-1):g5<.67?t:1-t;
      return max(0,.84*p-.04+.035*sin(t*tau*cells));
    };
    const section=(u,t,closed=false)=>{
      const a=u*tau+rot*t;
      const fold=.5-.5*cos(t*tau*cells);
      const width=(.33+.23*g1)*(.5+.51*bulge(t)+.2*cos(8*t+phi));
      const flute=1+.13*cos(a*lobes+phi-rot*t)+.056*sin(2*a+7*t);
      const r=.069+(closed?0:(.062+width*fold**(.64+.71*g6))*flute);
      return add(axis(t),[r*cos(a),0,r*sin(a)]);
    };
    const rows=detail(20,12,7)*cells;
    const shape=(u,t)=>section(u,t);
    patch(detail(98,53,27),rows,shape,g7<.24?3:2,core,
      {wrap:true,flip:true,birth:stage,anchor:(t,u)=>section(u,t,true),aspect:2,
       thick:t=>.56+.23*cos(t*tau*cells),dye:(t,u)=>.51+.29*sin(t*tau*cells)+.2*cos(tau*u*lobes)});
    for(let i=0;i<=cells;i++){
      const t=i/cells;
      // A bound waist and two fine rows of piping around each crest.
      for(const [j,shift] of [0,.43,.56].entries()){
        if(i===cells&&j)continue;
        const v=t+shift/cells;
        const line=u=>shape(u,v);
        tube(line,j?.0052:min(.014,.08/cells),j===2?4:j?6:1,core(v),
          detail(7,5,3),detail(83,47,23),{oval:true,anchor:u=>section(u,v,true),
            birth:stage(v),aspect:5,dye:.18+.32*j});
      }
      if(i===cells)continue;
      const v=(i+.5)/cells;
      const repeats=detail(lobes,lobes,2);
      for(let j=0;j<repeats;j++){
        const u=(j+.5)/repeats,p=shape(u,v);
        const size=min(length/cells*.056,.021);
        bead(p,size,i%3?8:4,core(v),{axis:sub(p,axis(v)),length:1.55,
          anchor:()=>section(u,v,true),birth:stage(v),dye:.76});
      }
    }
  }

  // A continuous rounded racetrack with individually opening scrolls.
  // Each projects out from the rail into its own half-plane, including
  // both the gauze along the scroll and its padded leading edge.
  function promenade(){
    const loops=15+floor(17.99*g0),height=.31+.23*g1;
    const rail=(t,d=0,z=0)=>{
      const a=t*tau;
      return [(.97+d)*cos(a),(height+d)*sin(a),z+.176*sin(2*a+phi)+.093*cos(3*a+phi)];
    };
    const n=detail(38,31,24),path=t=>rail(t);
    const core=spine(t=>path(t*(n-1)/n),.043,n-1,.62,.84);
    const first=closest(core(0)),last=closest(core(1));
    link(first,last,.8);link(first,closest(core(1-1/(n-1))),.55);
    link(last,closest(core(1/(n-1))),.55);
    const skin=t=>t*n<n-1?core(t*n/(n-1)):[last,first,n-t*n,0];
    tube(path,.04,2,skin,detail(23,14,8),detail(194,92,56),
      {dye:t=>.38+.25*cos(t*tau*4),aspect:6});
    tube(t=>rail(t,-.082),.012,4,skin,detail(11,7,4),detail(184,87,43),{aspect:8,dye:.75});
    for(let i=0;i<loops;i++){
      const t=(i+.5)/loops,q=skin(t),p=path(t);
      const a=t*tau;
      const sign=i%2===0?1:-1;
      const span=(.34+.21*g4)*(.65+.38*sin(a+phi)**2+.23*cos(a*5));
      const rad=.077+span*.34,angle=4.8+g3*2.84;
      const shift=sign*(.91+.18*cos(a*3+phi));
      const lift=chirality*(.14+.46*g6);
      const width=min(.075,.31*rad,(height+.43*sin(a)**2)*2.1/loops);
      const start=i%6===0?0:.054+.76*(g2>.5?t:.5-.5*cos(3*a+phi));
      const scroll=(v,x=0)=>{
        const b=angle*v, r=rad*(1-.6*v);
        const d=rad-r*cos(b);
        const z=lift*d+shift*r*sin(b);
        return add(rail(t,d,z),[-sin(a),cos(a),0],width*x*bulge(v));
      };
      const line=v=>scroll(v);
      const bind=limb(line,q,detail(3,3,2),.014,.47,start);
      const life=bud(p,q,start);
      const side=(u,v)=>scroll(v,2*u-1);
      patch(detail(8,6,3),detail(39,20,8),side,i%3?0:3,bind,
        {...life,aspect:4,thick:.56,dye:(v,u)=>.13+.54*v+.27*u});
      for(const x of [-1,1]){
        tube(v=>scroll(v,x),v=>width*(.12+.19*bulge(v)),x<0?1:4,bind,
          detail(8,5,3),detail(41,21,8),{...life,aspect:5,dye:v=>.32+.58*v});
      }
      bead(line(1),width*.63,8,bind(1),{...life,axis:tangent(line,1),length:1.3,dye:.94});
      tube(v=>rail(t,-.082*v),.009,2,q,5,6,{dye:.32});
    }
  }

  // Suspended ruffs with a swept, spiralling hem. Radial pleats preserve
  // their angular ordering and separate tiers never exchange height.
  function parasol(){
    const tiers=2+floor(2.99*g0),waves=6+floor(11.99*g2);
    const pitch=1.12/tiers,torque=chirality*(.34+.79*g1);
    const axis=t=>[.14*sin(5*t+phi),1.12*(t-.5),.12*cos(6*t+phi)];
    const core=spine(axis,.064,22,.61,1.7);
    tube(axis,.057,2,core,detail(22,11,6),detail(96,55,27),{aspect:5,dye:.46});
    for(let j=0;j<tiers;j++){
      const f=(j+.5)/tiers,origin=axis(f),q=core(f);
      const radius=(.69+.32*g4)*(.82+.17*sin(phi+j*1.4));
      const phase=phi+j*1.37,spin=j%2?torque:-torque;
      const stage=(u,v)=>{
        const a=tau*u+spin*v+phase;
        return .055+.25*j/(tiers-1)+.52*(.5-.5*cos(a*(1+floor(g7*2.99))));
      };
      const piece=(u,v,closed=false)=>{
        const angle=u*tau+spin*v;
        const ruffle=cos(waves*angle+phase-1.32*spin*v);
        const scallop=.91+.075*ruffle+.093*sin(3*angle+phase);
        const r=.047+(closed?0:radius*v*scallop);
        const h=closed?0:pitch*v*(.19*ruffle+.12*sin(2*angle+phase)+.079*v);
        return add(origin,[r*cos(angle),h,r*sin(angle)]);
      };
      const face=(u,v)=>piece(u,v);
      const angleCount=detail(148,82,44);
      patch(angleCount,detail(37,21,10),face,(j+floor(g5*3))%2?1:3,q,
        {anchor:(v,u)=>piece(u,v,true),birth:(v,u)=>stage(u,v),
         wrap:true,dye:(v,u)=>.45+.21*cos(waves*tau*u+phase)+.29*v,thick:v=>.78-.43*v});
      for(const v of (lod===2?[1]:[.6,.91,1])){
        const life={birth:u=>stage(u,v),anchor:u=>piece(u,v,true)};
        tube(u=>face(u,v),v===1?.017:.006,v===1?5:v>.8?4:2,q,
          detail(8,5,3),angleCount,{...life,oval:true,dye:.12+.77*v,aspect:7});
      }
      for(let k=0;k<waves;k++){
        const u=(k+.5)/waves;
        const spoke=v=>face(u,v);
        tube(spoke,v=>.003+.008*bulge(v),k%5===0?7:2,q,
          detail(7,5,3),detail(42,22,11),{birth:v=>stage(u,v),anchor:v=>piece(u,v,true),
            dye:v=>.61-.39*v,aspect:4});
        const p=spoke(1);
        bead(p,.022,8,q,{birth:stage(u,1),anchor:()=>piece(u,1,true),
          axis:tangent(spoke,1),length:1.42,dye:.9});
      }
    }
  }

  [mantle, lantern, colony, fan, helix, swimmer, threadfin,
   laceCloud, froth, pillow, mobile, arabesque, brushstroke, flounce,
   labyrinth, sherbet, marzipan, colonnade, carousel, tumbler, concertina, millefiori,
   pinwheel, bellows, promenade, parasol][family]();
  styleShape(nodes,vertices.subarray(0,count*20),genes);
  return {nodes,links,tets,vertices:vertices.subarray(0,count*20),indices:indices.subarray(0,index)};
}
