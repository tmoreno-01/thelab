/* Shorebreak 03: volumetric position-based liquid. No height field.
   Compact-support density constraints, spatial hashing, moving wave paddle,
   scanned-cliff height envelope, collision-driven whitewater. */
export const B={x0:-9.5,x1:8.2,z0:-5.2,z1:5.2,y0:-.87,y1:6};
const H=.295,S=.172,HH=H*H,DT=1/48;
const GX=Math.ceil((B.x1-B.x0)/H)+3,GY=Math.ceil((B.y1-B.y0)/H)+3,GZ=Math.ceil((B.z1-B.z0)/H)+3;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const kernel=d2=>{const q=1-d2/HH;return q>0?q*q*q:0};
let rest=0;
for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++)for(let z=-2;z<=2;z++)rest+=kernel(S*S*(x*x+y*y+z*z));
export class Liquid {
 constructor(terrain){
 this.terrain=terrain;this.t=0;this.force=1.15;
 const data=[];
 for(let z=B.z0+.14;z<B.z1;z+=S)for(let x=B.x0+.14;x<B.x1; x+=S)for(let y=B.y0+.13;y<.14;y+=S){
 if(y<this.floor(x,z)+.13)continue;
 data.push(x+(Math.random()-.5)*.027,y+(Math.random()-.5)*.027,z+(Math.random()-.5)*.027);
 }
 this.p=new Float32Array(data);this.n=this.p.length/3;this.q=new Float32Array(this.p);this.v=new Float32Array(data.length);this.delta=new Float32Array(data.length);this.lambda=new Float32Array(this.n);this.head=new Int32Array(GX*GY*GZ);this.link=new Int32Array(this.n);this.foam=new Float32Array(this.n);this.rho=new Float32Array(this.n);this.spray=[];this.sprayMax=65000;
 for(let i=0;i<this.n;i++){let k=i*3,x=this.p[k];this.v[k]=-Math.exp(-((x-3)**2)/7)*2.8;}
 }
 floor(x,z){
 const t=this.terrain;if(!t)return B.y0;
 const u=(x-t.x0)/t.dx,v=(z-t.z0)/t.dz,i=Math.floor(u),j=Math.floor(v);
 if(i<0||j<0||i>=t.w-1||j>=t.h-1)return B.y0;
 const a=t.y[j*t.w+i],b=t.y[j*t.w+i+1],c=t.y[(j+1)*t.w+i],d=t.y[(j+1)*t.w+i+1],f=u-i,g=v-j;
 return (a*(1-f)+b*f)*(1-g)+(c*(1-f)+d*f)*g;
 }
 collide(q,k,paddle){
 const x=q[k],y=q[k+1],z=q[k+2],r=.075;
 q[k]=clamp(x,B.x0+r,paddle-r);q[k+2]=clamp(z,B.z0+r,B.z1-r);
 q[k+1]=clamp(y,B.y0+r,B.y1-r);
 const f=this.floor(q[k],q[k+2]);
 if(q[k+1]<f+r){
  const a=this.floor(q[k]+.17,q[k+2])-this.floor(q[k]-.17,q[k+2]),b=this.floor(q[k],q[k+2]+.17)-this.floor(q[k],q[k+2]-.17);
  const gx=a/.34,gz=b/.34,d=f+r-q[k+1],s=1+gx*gx+gz*gz;
  q[k]-=clamp(d*gx/s,-.28,.28);q[k+2]-=clamp(d*gz/s,-.28,.28);q[k+1]+=clamp(d/s,0,.16);
  q[k]=clamp(q[k],B.x0+r,paddle-r);q[k+2]=clamp(q[k+2],B.z0+r,B.z1-r);
  q[k+1]=Math.max(q[k+1],B.y0+r);
 }
 }
 grid(){
 const q=this.q,head=this.head,link=this.link;head.fill(-1);
 for(let i=0;i<this.n;i++){const k=i*3,x=clamp(Math.floor((q[k]-B.x0)/H)+1,1,GX-2),y=clamp(Math.floor((q[k+1]-B.y0)/H)+1,1,GY-2),z=clamp(Math.floor((q[k+2]-B.z0)/H)+1,1,GZ-2),g=(z*GY+y)*GX+x;link[i]=head[g];head[g]=i;}
 }
 solve(pass){
 const {q,head,link,lambda,delta,rho,n}=this, inv=1/rest;
 for(let i=0;i<n;i++){
 const k=i*3,px=q[k],py=q[k+1],pz=q[k+2],ix=clamp(Math.floor((px-B.x0)/H)+1,1,GX-2),iy=clamp(Math.floor((py-B.y0)/H)+1,1,GY-2),iz=clamp(Math.floor((pz-B.z0)/H)+1,1,GZ-2);
 let den=1,gx=0,gy=0,gz=0,sum=0;
 for(let z=iz-1;z<=iz+1;z++)for(let y=iy-1;y<=iy+1;y++)for(let x=ix-1;x<=ix+1;x++)for(let j=head[(z*GY+y)*GX+x];j>=0;j=link[j]){
 if(j===i)continue;const a=j*3,dx=px-q[a],dy=py-q[a+1],dz=pz-q[a+2],d2=dx*dx+dy*dy+dz*dz;if(d2>=HH||d2<1e-10)continue;
 const w=1-d2/HH,g=-6*w*w/HH*inv;den+=w*w*w;const u=g*dx,v=g*dy,t=g*dz;gx+=u;gy+=v;gz+=t;sum+=u*u+v*v+t*t;
 }
 rho[i]=den*inv;lambda[i]=-Math.max(0,rho[i]-1)/(sum+gx*gx+gy*gy+gz*gz+2.4);
 }
 for(let i=0;i<n;i++){
 const k=i*3,px=q[k],py=q[k+1],pz=q[k+2],ix=clamp(Math.floor((px-B.x0)/H)+1,1,GX-2),iy=clamp(Math.floor((py-B.y0)/H)+1,1,GY-2),iz=clamp(Math.floor((pz-B.z0)/H)+1,1,GZ-2);
 let sx=0,sy=0,sz=0;
 for(let z=iz-1;z<=iz+1;z++)for(let y=iy-1;y<=iy+1;y++)for(let x=ix-1;x<=ix+1;x++)for(let j=head[(z*GY+y)*GX+x];j>=0;j=link[j]){
 if(j===i)continue;const a=j*3,dx=px-q[a],dy=py-q[a+1],dz=pz-q[a+2],d2=dx*dx+dy*dy+dz*dz;if(d2>=HH||d2<1e-10)continue;
 const w=1-d2/HH,sc=-.0018*Math.pow(w*w*w/.62,4),g=(lambda[i]+lambda[j]+sc)*(-6*w*w/HH)*inv;sx+=g*dx;sy+=g*dy;sz+=g*dz;
 }
 delta[k]=clamp(sx,-.048,.048);delta[k+1]=clamp(sy,-.048,.048);delta[k+2]=clamp(sz,-.048,.048);
 }
 }
 step(){
 const {p,q,v,delta,foam,n,rho}=this;this.t+=DT;
 const phase=(this.t+1.1)%6.4,stroke=Math.sin(Math.PI*clamp(phase/2.25,0,1))**2;
 const paddle=B.x1-2.55*this.force*stroke;
 for(let i=0;i<n;i++){
 const k=i*3;v[k]*=.996;v[k+1]=(v[k+1]-9.81*DT)*.996;v[k+2]*=.996;
 // Broad progressive swell forcing; the paddle displaces the full volume.
 if(p[k]>2&&phase<2.5)v[k]-=.19*this.force*stroke;
 q[k]=p[k]+v[k]*DT;q[k+1]=p[k+1]+v[k+1]*DT;q[k+2]=p[k+2]+v[k+2]*DT;this.collide(q,k,paddle);
 }
 for(let pass=0;pass<2;pass++){this.grid();this.solve(pass);for(let i=0;i<n;i++){const k=i*3;q[k]+=delta[k];q[k+1]+=delta[k+1];q[k+2]+=delta[k+2];this.collide(q,k,paddle);}}
 let hits=0;
 for(let i=0;i<n;i++){
 const k=i*3,ux=(q[k]-p[k])/DT,uy=(q[k+1]-p[k+1])/DT,uz=(q[k+2]-p[k+2])/DT;
 const dv=Math.hypot(ux-v[k],uy-v[k+1],uz-v[k+2]),speed=Math.hypot(ux,uy,uz),f=this.floor(q[k],q[k+2]),near=f>B.y0+.25&&q[k+1]<f+.52;
 v[k]=clamp(ux,-6.5,6.5);v[k+1]=clamp(uy,-6.5,5.2);v[k+2]=clamp(uz,-6.5,6.5);
 const air=rho[i]<.78,impact=near&&dv>1.1&&speed>.9,crest=air&&q[k+1]>.13&&speed>1.3;
 foam[i]=clamp(foam[i]*.985+(impact?.18:crest?.035:0),0,1);
 if(impact)hits++;
 if((impact||crest)&&this.spray.length<this.sprayMax&&Math.random()<(impact?.72:.065)){
 const amount=impact?8:2;
 for(let j=0;j<amount;j++){const life=.35+Math.random()*1.35;this.spray.push([q[k]+(Math.random()-.5)*.12,q[k+1]+.07,q[k+2]+(Math.random()-.5)*.12,ux*.52+(Math.random()-.5)*2.9,Math.max(.7,uy*.45)+Math.random()*(impact?3.9:1.3),uz*.55+(Math.random()-.5)*2.8,life,life,.0025+Math.random()**2*.0105]);}
 }
 p[k]=q[k];p[k+1]=q[k+1];p[k+2]=q[k+2];
 }
 let write=0;for(const a of this.spray){a[6]-=DT;if(a[6]<=0)continue;a[4]-=9.81*DT;a[0]+=a[3]*DT;a[1]+=a[4]*DT;a[2]+=a[5]*DT;if(a[1]<Math.max(-.10,this.floor(a[0],a[2])+.035)||a[0]<B.x0||a[0]>B.x1||Math.abs(a[2])>B.z1)continue;this.spray[write++]=a;}this.spray.length=write;this.hits=hits;
 }
 snapshot(){
 const data=new Float32Array(this.n*4),spray=new Float32Array(this.spray.length*5);
 for(let i=0;i<this.n;i++){let k=i*3,a=i*4;data[a]=this.p[k];data[a+1]=this.p[k+1];data[a+2]=this.p[k+2];data[a+3]=this.foam[i];}
 for(let i=0;i<this.spray.length;i++){let a=this.spray[i],j=i*5;spray[j]=a[0];spray[j+1]=a[1];spray[j+2]=a[2];spray[j+3]=a[8];spray[j+4]=Math.min(1,a[6]*3);}
 return{data,spray,t:this.t,hits:this.hits||0};
 }
}