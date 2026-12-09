export function clamp(v,a=0,b=1){return Math.max(a,Math.min(b,v))}
export function hash(n){const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
export function smooth(x){x=clamp(x);return x*x*(3-2*x)}
export function bounds(samples){
 if(samples.length<8)throw Error('Too few finite Gaussian positions');
 const axes=[0,1,2].map(j=>samples.map(p=>p[j]).sort((a,b)=>a-b)),quant=(a,p)=>a[Math.floor((a.length-1)*p)];
 const lo=axes.map(a=>quant(a,.005)),hi=axes.map(a=>quant(a,.995)),c=lo.map((v,i)=>(v+hi[i])*.5),r=Math.max(...hi.map((v,i)=>(v-lo[i])*.5));
 if(!Number.isFinite(r)||r<1e-9)throw Error('Degenerate capture bounds');
 return {c,r,lo:lo.map(v=>v-r*.12),hi:hi.map(v=>v+r*.12)};
}
export function cellKey(p,b,n){return p.map((v,i)=>clamp(Math.floor(((v-b.c[i])/b.r+1.12)/2.24*n),0,n-1)).join(':')}
export function pose(cell,t,o){
 const {p,id,mass,tint}=cell,seed=o.seed,rand=k=>hash(id*73.29+seed*13.13+k*97.4),tau=Math.PI*2;
 const a=rand(1)*tau,b=rand(2)*tau,c=rand(3)*tau,d=rand(4)*tau,rank=rand(5),family=Math.floor(rand(6)*5),u=t*.15,phase=u*.62+family*tau/5;
 const drift=[Math.sin(u*.75+a)+.35*Math.sin(u*.36+b),Math.sin(u*.61+b)+.25*Math.cos(u*.45+c),Math.cos(u*.69+c)+.3*Math.sin(u*.28+d)];
 const orbit=[Math.cos(phase)*(.6+.38*Math.sin(u*.23+a)),Math.sin(phase*.89)*.64,Math.sin(phase)*.78];
 const k=family*tau/5+u*.24,ring=rank*tau+u*.63;
 const ribbon=[Math.cos(ring)*(1.05+.32*Math.cos(3*ring+k)),Math.sin(3*ring+k)*.72,Math.sin(ring)*(1.05+.32*Math.cos(3*ring+k))];
 const bloom=[Math.cos(k+rank*2.7)*(.35+rank*1.22),Math.sin(rank*3.3+a)*(.48+rank*.65),Math.sin(k+rank*2.7)*(.35+rank*1.22)];
 const mode=o.mode,cycle=(Math.sin(t*.035)+1)*.5,transition=(Math.sin(t*.021+2)+1)*.5;
 const target=mode===1?ribbon:mode===2?bloom:mode===3?orbit:ribbon.map((v,j)=>v*(1-cycle)+bloom[j]*cycle*(1-transition)+orbit[j]*cycle*transition);
 const coh=o.cohesion,back=o.memory,spread=o.spread,weight=.65+.35*Math.sqrt(mass);
 const pos=p.map((v,j)=>v*(.14+.86*back)+spread*weight*(target[j]*coh+drift[j]*(1-coh)*.85+drift[j]*.20));
 pos[1]+=o.lift*spread*(.30+rank*.4);
 const rot=[Math.sin(u*.57+a)*85,Math.sin(u*.43+b)*115,Math.cos(u*.51+c)*95].map(v=>v*o.rotation);
 const variation=o.scale,breath=.85+.28*Math.sin(u*.56+d),s=(1-variation)+variation*(.48+rank*.95)*breath;
 const stretch=1+o.stretch*(.5+.5*Math.sin(u*.44+c))*.9;
 return {pos,rot,scale:[s*stretch,s/(Math.sqrt(stretch)),s/(Math.sqrt(stretch))]};
}