// v.03: only the three hand-traced exits from the single locked-off ferry shot.
const edge=13/22, reelLength=12;
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const mix=(a,b,t)=>a+(b-a)*t;
const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
const prints={trunk:[12,1,.979,-1,.52],case:[12,1,.979,-1,.63],bonnet:[12,1,.979,-1,.5]};
const crossings = [
  [1.8,'trunk',1,.422,.751,0,[-.321,-.308,-.279,-.252,-.222,-.184,-.12,-.08,-.052,-.021,.014,.053,.098,.148,.195,.242,.287,.332]],
  [5.9,'case',1,.384,.74,4,[-.26,-.23,-.196,-.151,-.105,-.08,-.042,0,.048,.088,.119,.156,.203,.252,.304]],
  [7.5,'bonnet',1,.427,.738,9,[-.275,-.23,-.202,-.164,-.118,-.082,-.046,.01,.063,.094,.133,.169,.208,.25,.295,.335]]
];

function firstAudience(){return {time:0,film:0,nextId:1,cast:[],loops:0};}
function extent(w){return Math.max(1.8,...w.cast.map(a=>Math.abs(a.x)+.3));}
function align(a,w){
 const [start,kind,dir,feet,size,pose,positions]=crossings[a.track];
 const f=clamp((w.film-start)*10,0,positions.length-1);
 const n=Math.min(positions.length-2,Math.floor(f)),u=f-n;
 a.x=dir*(edge+mix(positions[n],positions[n+1],u));
 a.y=feet+.07*(f/(positions.length-1)-.5);
 a.size=size*(.963+.087*f/(positions.length-1));
 a.cycle=(pose+f+.01)/12;
 if(f>=positions.length-1){
   delete a.track;a.departTime=w.time;a.exitSpeed=(positions.at(-1)-positions.at(-2))*10;
   a.gait=10/12;a.targetSize=a.size*.82;
 }
}
function step(w,dt,filmTime){
 const wrap=w.film-filmTime>reelLength/2;
 if(!wrap&&filmTime<w.film)filmTime=w.film;
 // Never synthesise missed crossings during seeks or start with invented inhabitants.
 if(wrap)w.loops++;
 for(let track=0;track<crossings.length;track++){
   const [t,kind,dir]=crossings[track];
   if(wrap?t<=filmTime:t>w.film&&t<=filmTime){
     w.cast.push({id:w.nextId++,kind,dir,track,born:w.time,cycle:0,x:0,y:0,size:0,departSide:dir,loop:w.loops});
   }
 }
 w.film=filmTime;w.time+=dt;
 for(const a of w.cast){
   if(a.track!=null){align(a,w);continue;}
   const age=w.time-a.departTime,blend=ease(age/1.8);
   const stride=prints[a.kind][4];
   const gait=mix(a.gait,.67,blend);
   a.cycle+=gait*dt;
   a.x+=a.dir*dt*mix(a.exitSpeed,a.size*stride*gait,blend);
   const settle=ease((age-1)/3);
   a.size=mix(a.size,a.targetSize,1-Math.exp(-dt*.25*settle));
   // Ground stays level; no fake depth jumps, turning, or returning characters.
 }
 // Keep the panorama navigable and bounded; only people who actually exited can remain.
 w.cast=w.cast.filter(a=>a.track!=null||a.x<6.8);
}
