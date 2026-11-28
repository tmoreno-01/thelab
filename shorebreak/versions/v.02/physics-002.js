// Shorebreak 01 — damped shallow-wave field, obstacle boundaries and advected foam.
// Independent of rendering. Units are metres and seconds.
export const NX=144, NZ=96, DX=.2, X0=-14.4, Z0=-9.6, DT=1/60;
export const ROCKS=[
 {x:-.9,z:-.45,rx:1.48,ry:1.67,rz:1.13,y:.43,angle:.34,seed:2.7},
 {x:1.05,z:.52,rx:1.13,ry:1.25,rz:1.33,y:.25,angle:-.62,seed:4.4},
 {x:-.28,z:1.7,rx:.87,ry:.87,rz:.79,y:.12,angle:.8,seed:8.2},
 {x:2.55,z:-.88,rx:.83,ry:.96,rz:.73,y:.12,angle:.2,seed:7.1},
 {x:.71,z:-2.0,rx:.66,ry:.72,rz:.83,y:.06,angle:-.4,seed:9.5},
 {x:-2.35,z:1.22,rx:.53,ry:.52,rz:.65,y:.02,angle:.45,seed:3.1}
];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function solid(x,z,r,margin=0){
 const c=Math.cos(r.angle),s=Math.sin(r.angle),a=x-r.x,b=z-r.z;
 return ((c*a-s*b)/(r.rx*.88+margin))**2+((s*a+c*b)/(r.rz*.88+margin))**2<1;
}
export class Ocean {
 constructor(){
  this.h=new Float32Array(NX*NZ);this.v=new Float32Array(NX*NZ);
  this.next=new Float32Array(NX*NZ);this.nv=new Float32Array(NX*NZ);
  this.foam=new Float32Array(NX*NZ);this.nf=new Float32Array(NX*NZ);
  this.mask=new Uint8Array(NX*NZ);this.rim=new Uint8Array(NX*NZ);
  this.tex=new Float32Array(NX*NZ*4);this.t=0;this.strength=1.35;this.impacts=[];
  for(let j=0;j<NZ;j++)for(let i=0;i<NX;i++){
   const x=X0+(i+.5)*DX,z=Z0+(j+.5)*DX,k=j*NX+i;
   this.mask[k]=ROCKS.some(r=>solid(x,z,r))?1:0;
   this.rim[k]=!this.mask[k]&&ROCKS.some(r=>solid(x,z,r,.33))?1:0;
   const q=(x+5.2+.45*Math.sin(z*.6))/1.12;
   if(!this.mask[k]){this.h[k]=1.20*Math.exp(-q*q);this.v[k]=4.4*2*q/1.12*this.h[k];}
  }
 }
 step(dt=DT){
  this.t+=dt;const {h,v,next,nv,mask,rim,foam,nf}=this, c2=4.4**2, kappa=c2/(DX*DX), damp=.22;
  this.impacts.length=0;
  const phase=((this.t+2.4)%6.3)/6.3, pulse=Math.exp(-(((phase-.22)/.085)**2)),trough=Math.exp(-(((phase-.43)/.14)**2));
  for(let j=0;j<NZ;j++)for(let i=0;i<NX;i++){
   const k=j*NX+i;if(mask[k]){next[k]=nv[k]=nf[k]=0;continue;}
   const a=i>0&&!mask[k-1]?h[k-1]:h[k],b=i<NX-1&&!mask[k+1]?h[k+1]:h[k],
    d=j>0&&!mask[k-NX]?h[k-NX]:h[k],e=j<NZ-1&&!mask[k+NX]?h[k+NX]:h[k];
   const lap=a+b+d+e-4*h[k],edge=Math.min(NX-1-i,j,NZ-1-j),
    absorb=edge<9?(1-edge/9)**2*5:0;
   let vel=(v[k]+dt*(kappa*lap-damp*v[k]))*Math.exp(-absorb*dt);
   let height=h[k]+dt*vel;
   if(i<3){const z=Z0+(j+.5)*DX,amp=1.26+.18*Math.cos(z*.6+this.t*.5),target=this.strength*amp*(pulse-.36*trough)+.06*Math.sin(z*.9+this.t*2);height+=(target-height)*(.62-i*.16);vel*=.55;}
   if(edge<2){height*=.95;vel*=.92;}
   height=clamp(height,-1.2,2.1);next[k]=height;nv[k]=vel;
   const slope=Math.hypot(b-a,e-d)/(2*DX);
   const breakage=clamp((slope-.19)*1.6,0,1)*clamp((height+.24)*2.3,0,1);
   const strike=rim[k]?clamp((Math.abs(vel)*.32+slope*.6+height*.6-.32),0,1):0;
   // Foam persists and drifts with the incoming surge, then dissipates.
   const adv=i>0&&!mask[k-1]?foam[k-1]:foam[k];
   const spread=(foam[k]+(j>0?foam[k-NX]:0)+(j<NZ-1?foam[k+NX]:0))/3;
   nf[k]=clamp((foam[k]*.91+adv*.065+spread*.025)*Math.exp(-dt*.42)+dt*(breakage*3.5+strike*7.2),0,1);
   if(strike>.23&&height>-.04&&vel>-.95)this.impacts.push({x:X0+(i+.5)*DX,z:Z0+(j+.5)*DX,y:height,power:strike});
  }
  this.h=next;this.next=h;this.v=nv;this.nv=v;this.foam=nf;this.nf=foam;
 }
 pack(){for(let k=0;k<this.h.length;k++){let q=k*4;this.tex[q]=this.h[k];this.tex[q+1]=this.foam[k];this.tex[q+2]=this.mask[k];this.tex[q+3]=this.v[k];}return this.tex;}
 sample(x,z){const i=clamp(Math.floor((x-X0)/DX),0,NX-1),j=clamp(Math.floor((z-Z0)/DX),0,NZ-1);return this.h[j*NX+i];}
}
