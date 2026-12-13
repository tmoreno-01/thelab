/* Interactive Screens / NeDO strain guard v1.
   Per-body tetrahedral edge topology; no vertex welding, position resets or cross-body springs.
   Forces remain balanced and respect uniform inflation. */
(function(g){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function build(rest,tets,mass){
 const n=mass.length,seen=new Set(),ids=[],lengths=[],degree=new Uint16Array(n);
 for(let k=0;k<tets.length;k+=4)for(let a=0;a<4;a++)for(let b=a+1;b<4;b++){
  let i=tets[k+a],j=tets[k+b];if(i>j){let t=i;i=j;j=t}if(i===j||i<0||j>=n)continue;
  const key=i*n+j;if(seen.has(key))continue;seen.add(key);
  const l=Math.hypot(rest[i*3]-rest[j*3],rest[i*3+1]-rest[j*3+1],rest[i*3+2]-rest[j*3+2]);if(l<1e-7)continue;
  ids.push(i,j);lengths.push(l);degree[i]++;degree[j]++;
 }
 return {ids:Uint32Array.from(ids),lengths:Float32Array.from(lengths),degree,correction:new Float32Array(n*3),risk:new Float32Array(n),stress:0,peak:1};
}
function apply(state,p,v,mass,out,scale=1){
 const {ids,lengths,degree,correction:c,risk}=state;scale=clamp(Number.isFinite(scale)?scale:1,.35,3.3);c.fill(0);risk.fill(0);let peak=1;
 for(let e=0;e<lengths.length;e++){
  const a=ids[e*2],b=ids[e*2+1],i=a*3,j=b*3,x=p[j]-p[i],y=p[j+1]-p[i+1],z=p[j+2]-p[i+2],l=Math.hypot(x,y,z),rest=lengths[e]*scale;
  if(!Number.isFinite(l)||l<1e-8)continue;const ratio=l/rest;peak=Math.max(peak,ratio);if(ratio<1.38)continue;
  const w=clamp((ratio-1.38)/.55,0,1);risk[a]=Math.max(risk[a],w);risk[b]=Math.max(risk[b],w);
  const nx=x/l,ny=y/l,nz=z/l,rel=(v[j]-v[i])*nx+(v[j+1]-v[i+1])*ny+(v[j+2]-v[i+2])*nz;
  const ma=mass[a],mb=mass[b],reduced=ma*mb/Math.max(ma+mb,1e-12);
  const force=clamp((l-1.38*rest)*(650+1550*w)+Math.max(0,rel)*(12+28*w),0,75)*reduced/Math.sqrt(Math.max(1,degree[a],degree[b]));
  c[i]+=nx*force;c[i+1]+=ny*force;c[i+2]+=nz*force;c[j]-=nx*force;c[j+1]-=ny*force;c[j+2]-=nz*force;
 }
 state.peak=peak;state.stress=Math.max(clamp((peak-1.38)/.85,0,1),state.stress*.86);
 if(state.stress<.001)return state.stress;
 // Preserve net force and limit differential loading while a mesh is overstrained.
 let total=0,fx=0,fy=0,fz=0,maxA=1;
 for(let a=0;a<mass.length;a++){const i=a*3,m=mass[a];total+=m;fx+=out[i];fy+=out[i+1];fz+=out[i+2];maxA=Math.max(maxA,Math.hypot(c[i],c[i+1],c[i+2])/Math.max(m,1e-12)/65)}
 const inv=1/Math.max(total,1e-12),blend=.82*state.stress;fx*=inv;fy*=inv;fz*=inv;
 for(let a=0;a<mass.length;a++){const i=a*3,m=mass[a];out[i]=out[i]*(1-blend)+m*fx*blend+c[i]/maxA;out[i+1]=out[i+1]*(1-blend)+m*fy*blend+c[i+1]/maxA;out[i+2]=out[i+2]*(1-blend)+m*fz*blend+c[i+2]/maxA;}
 return state.stress;
}
g.InteractiveNedoGuard=Object.freeze({build,apply});
})(globalThis);