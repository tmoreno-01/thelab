import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
const $=id=>document.getElementById(id),canvas=$('city'),over=$('signals'),ctx=over.getContext('2d'),stage=$('stage');
const SRC='https://willeastcott.github.io/splat-walk/scene/lod-meta.json';
const RAW='https://raw.githubusercontent.com/willeastcott/splat-walk/main/public/scene/lod-meta.json';
const TAU=Math.PI*2,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
let seed=92173;function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const range=(a,b)=>mix(a,b,random()),pick=a=>a[Math.floor(random()*a.length)];
const mobile=matchMedia('(pointer:coarse)').matches;
let app,device,camera,container,actors=[],points=[],loaded=false,t=0,last=0,frame=0,w=1,h=1,dpr=1,dirty=true,progress=0,assetChoice='';
let events=[],encounters=new Map(),samples=0,crossings=0,flow=new Float32Array(48*36),lastTrace=0;
const floorTable=[[14,1.09],[23,1.1],[27,1.0],[29,.96],[32,.91],[36,.91]];
const routeTable=[[12,1.61],[17,1.82],[20.6,1.5],[23.4,1.13],[26,1.55],[28.4,2.15],[30.5,2.15]];
function interp(tab,z){if(z<=tab[0][0])return tab[0][1];for(let i=1;i<tab.length;i++){let a=tab[i-1],b=tab[i];if(z<=b[0])return mix(a[1],b[1],(z-a[0])/(b[0]-a[0]))}return tab.at(-1)[1]}
const ground=z=>interp(floorTable,z),route=z=>-interp(routeTable,z);
const palette=['#272b2a','#514d42','#b0a393','#3a4d50','#6e493b','#263848','#888780','#3b3b40','#8e6f46'];
function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)}
function addPoint(a,part,x,y,z,s,color,alpha=.88){points.push({a,part,x,y,z,s,color,alpha})}
function ellipsoid(a,part,center,radii,count,col,size){for(let i=0;i<count;i++){
 const yy=range(-1,1),theta=range(0,TAU),r=Math.sqrt(1-yy*yy),shade=clamp(.76+.20*yy+.09*Math.cos(theta)+range(-.09,.09),.48,1.13);
 addPoint(a,part,center[0]+r*Math.cos(theta)*radii[0],center[1]+yy*radii[1],center[2]+r*Math.sin(theta)*radii[2],size*range(.78,1.28),col.map(v=>clamp(v*shade,0,1)),range(.76,.98))
}}
function limb(a,part,len,r0,r1,count,col,size){for(let i=0;i<count;i++){const u=random(),ang=range(0,TAU),r=mix(r0,r1,u),shade=.68+.28*(.5+.5*Math.cos(ang))+range(-.08,.08);addPoint(a,part,Math.cos(ang)*r,-u*len,Math.sin(ang)*r,size*range(.82,1.22),col.map(v=>clamp(v*shade,0,1)))}}
function pedestrian(i){
 const a={id:i+1,kind:'pedestrian',dir:i%3===0?-1:1,z:range(13.8,29.5),x:0,y:0,heading:0,speed:range(.72,1.32),actual:0,dist:0,phase:range(0,TAU),height:range(.93,1.08),lane:range(.10,.29),pause:0,wait:range(5,24),trail:[],color:pick(palette)};
 a.x=route(a.z)+(a.dir>0?1:-1)*a.lane;a.y=ground(a.z);a.heading=a.dir>0?0:Math.PI;actors.push(a);
 const jacket=rgb(a.color),pants=rgb(pick(['#25292b','#4f5049','#343b46','#47423b'])),skin=rgb(pick(['#c2a084','#956d55','#e0bfa6','#765342'])),hair=rgb(pick(['#302c27','#594334','#a18b6d','#242522'])),shoe=rgb('#292b2a');
 const factor=mobile?.65:1, n=v=>Math.floor(v*factor);
 ellipsoid(a,'body',[0,1.25,0],[.205,.29,.13],n(390),jacket,.021);
 ellipsoid(a,'body',[0,.99,0],[.17,.13,.13],n(130),pants,.022);
 ellipsoid(a,'head',[0,1.62,0],[.092,.125,.097],n(180),skin,.014);
 ellipsoid(a,'head',[0,1.685,-.017],[.097,.075,.099],n(115),hair,.014);
 ellipsoid(a,'head',[0,1.58,.083],[.028,.028,.027],n(25),skin,.012);
 for(const side of ['L','R']){
  limb(a,'thigh'+side,.42,.085,.061,n(145),pants,.018);
  limb(a,'shin'+side,.42,.063,.044,n(115),pants,.017);
  ellipsoid(a,'foot'+side,[0,-.015,.06],[.067,.052,.13],n(80),shoe,.017);
  limb(a,'arm'+side,.31,.066,.05,n(110),jacket,.017);
  limb(a,'fore'+side,.26,.048,.036,n(85),jacket,.016);
  ellipsoid(a,'hand'+side,[0,-.025,0],[.042,.064,.035],n(45),skin,.014);
 }
 if(i%4===0)ellipsoid(a,'body',[0,1.26,-.17],[.16,.22,.095],n(140),rgb('#343b37'),.023);
 return a
}
function car(i){
 const a={id:90+i,kind:'vehicle',dir:i%2?-1:1,z:31.8+i*.75,x:0,y:0,heading:Math.PI/2,speed:2.0+i*.35,actual:0,dist:0,trail:[],phase:0,height:1.35,delay:i*9};actors.push(a);
 const col=rgb(i%2?'#89908c':'#555c5c'),glass=rgb('#343e40'),rubber=rgb('#242625'),metal=rgb('#969994');
 // Surface sampling, not solid primitives: body, glass, wheels, lamps.
 ellipsoid(a,'car',[0,.63,0],[.79,.43,1.85],900,col,.048);
 ellipsoid(a,'car',[0,1.00,-.15],[.65,.43,1.02],480,glass,.044);
 ellipsoid(a,'car',[0,1.31,-.15],[.55,.08,.73],260,col,.036);
 for(const x of [-.73,.73])for(const z of [-1.18,1.18]){
  ellipsoid(a,'car',[x,.28,z],[.14,.30,.30],170,rubber,.033);
  ellipsoid(a,'car',[x*1.10,.28,z],[.035,.16,.16],65,metal,.022)
 }
 for(const x of [-.58,.58]){
  ellipsoid(a,'car',[x,.66,1.67],[.15,.07,.10],55,rgb('#ddd6b8'),.029);
  ellipsoid(a,'car',[x,.66,-1.67],[.16,.07,.08],55,rgb('#963f32'),.029)
 }
 return a
}
function setupActors(){for(let i=0;i<(mobile?10:17);i++)pedestrian(i);car(0);car(1)}
function pose(a){
 if(a.kind==='vehicle')return {car:[0,0,0,0]};
 const stride=Math.min(1,a.actual/.85),p=a.phase,bob=Math.sin(p*2)*.022*stride,lean=.05*stride;
 const out={body:[0,bob,0,-lean],head:[0,bob,0,-lean*.35]};
 for(const [side,sign] of [['L',-1],['R',1]]){
  const phi=p+(sign===1?Math.PI:0),th=Math.sin(phi)*.48*stride,knee=-Math.max(0,-Math.cos(phi))*.68*stride,shin=th+knee;
  const hx=sign*.10,hy=.86+bob,hz=0;
  const ky=hy-.42*Math.cos(th),kz=hz-.42*Math.sin(th),fy=ky-.42*Math.cos(shin),fz=kz-.42*Math.sin(shin);
  out['thigh'+side]=[hx,hy,hz,th];out['shin'+side]=[hx,ky,kz,shin];out['foot'+side]=[hx,Math.max(.075,fy),fz,0];
  const arm=-Math.sin(phi)*.38*stride,fore=arm-.13-.12*stride,sx=sign*.225,sy=1.43+bob,sz=0;
  const ey=sy-.31*Math.cos(arm),ez=sz-.31*Math.sin(arm);
  out['arm'+side]=[sx,sy,sz,arm];out['fore'+side]=[sx,ey,ez,fore];out['hand'+side]=[sx,ey-.26*Math.cos(fore),ez-.26*Math.sin(fore),fore]
 }
 return out
}
function setupGaussians(){
 setupActors();
 const format=pc.GSplatFormat.createSimpleFormat(device);
 container=new pc.GSplatContainer(device,points.length,format);
 const tex=container.getTexture('dataColor'),data=tex.lock(),half=pc.FloatPacking.float2Half;
 for(let i=0;i<points.length;i++){const p=points[i],j=i*4;data[j]=half(p.color[0]);data[j+1]=half(p.color[1]);data[j+2]=half(p.color[2]);data[j+3]=half(p.alpha)}
 tex.unlock();
 container.aabb=new pc.BoundingBox(new pc.Vec3(-1.5,2,24),new pc.Vec3(18,5,18));
 updateGaussians();
 const entity=new pc.Entity('synthetic population');entity.addComponent('gsplat',{resource:container,unified:true});app.root.addChild(entity);
}
function updateGaussians(){
 const tex=container.getTexture('dataCenter'),data=tex.lock(),centers=container.centers;
 for(const a of actors){a.pose=pose(a);a.cs=Math.cos(a.heading);a.sn=Math.sin(a.heading)}
 for(let i=0;i<points.length;i++){const p=points[i],a=p.a,b=a.pose[p.part],c=Math.cos(b[3]),s=Math.sin(b[3]);
 const x=p.x+b[0],y=p.y*c-p.z*s+b[1],z=p.y*s+p.z*c+b[2],wx=a.x+x*a.cs+z*a.sn,wy=a.y+y*(a.kind==='pedestrian'?a.height:1),wz=a.z-x*a.sn+z*a.cs,j=i*4,k=i*3;
 data[j]=wx;data[j+1]=wy;data[j+2]=wz;data[j+3]=p.s;
 centers[k]=wx;centers[k+1]=wy;centers[k+2]=wz
 }
 tex.unlock();container.update(points.length,true)
}
function emit(kind,a,b=null){events.push({kind,a,b,t,x:a.x,z:a.z});if(events.length>12)events.shift()}
function simulate(dt){
 for(const a of actors){
  if(a.kind==='vehicle'){
   const prev=a.x,cycle=25+a.id%2*7,u=((t+a.delay)%cycle)/cycle;
   a.x=a.dir>0?mix(-13,8,u):mix(8,-13,u);a.y=ground(a.z)-.06;a.heading=a.dir>0?Math.PI/2:-Math.PI/2;a.actual=21/cycle;
   if(Math.abs(a.x-prev)>8)a.trail=[];
   a.dist+=a.actual*dt;continue
  }
  a.wait-=dt;if(a.wait<0&&a.pause<=0){a.pause=range(.8,3.0);a.wait=range(9,30);emit('DWELL',a)}
  a.pause=Math.max(0,a.pause-dt);
  let target=a.pause>0?0:a.speed,lateral=a.dir>0?a.lane:-a.lane;
  for(const b of actors){if(b===a||b.kind!=='pedestrian')continue;const dz=(b.z-a.z)*a.dir;if(dz>0&&dz<1.15&&Math.abs(a.x-b.x)<.48){target=Math.min(target,b.dir===a.dir?Math.max(.25,b.actual*.9):a.speed*.65);lateral+=a.dir>0?.18:-.18}}
  a.actual=mix(a.actual,target,1-Math.exp(-dt*3.2));a.z+=a.dir*a.actual*dt;a.phase+=dt*(1.0+a.actual*3.8);a.dist+=a.actual*dt;
  a.x=mix(a.x,route(a.z)+clamp(lateral,-.42,.42)+.025*Math.sin(t*.6+a.id),1-Math.exp(-dt*2.6));a.y=ground(a.z);
  if(a.z>32.4||a.z<12.8){a.z=a.dir>0?12.8:32.4;a.x=route(a.z)+lateral;a.trail=[];crossings++}
  a.heading=a.dir>0?0:Math.PI;
 }
 if(t-lastTrace>.15){
  lastTrace=t;for(let k=0;k<flow.length;k++)flow[k]*=.995;
  for(const a of actors){
   if(a.kind==='vehicle'&&Math.abs(a.x)>7)continue;
   a.trail.push([a.x,a.y+.025,a.z,t]);while(a.trail.length>85)a.trail.shift();
   const ix=clamp(Math.floor((a.x+8)/16*48),0,47),iz=clamp(Math.floor((a.z-12)/24*36),0,35);flow[iz*48+ix]+=a.kind==='pedestrian'?.15:.08;samples++
  }
  for(let i=0;i<actors.length;i++)for(let j=i+1;j<actors.length;j++){
   const a=actors[i],b=actors[j];if(a.kind!=='pedestrian'||b.kind!=='pedestrian')continue;
   const key=a.id+':'+b.id,d=Math.hypot(a.x-b.x,a.z-b.z),old=encounters.get(key);
   if(d<1.25){if(!old){encounters.set(key,{a,b,start:t,last:t,d});emit('ENCOUNTER',a,b)}else{old.last=t;old.d=d}}
   else if(old&&t-old.last>1.8)encounters.delete(key)
  }
 }
}
const vec=new pc.Vec3(),screen=new pc.Vec3();
function proj(x,y,z){vec.set(x,y,z);camera.camera.worldToScreen(vec,screen);return [screen.x,screen.y,screen.z]}
function visible(p){return p[2]>0&&p[0]>-80&&p[0]<w+80&&p[1]>-50&&p[1]<h+50}
function line(a,b,col,width=.7){if(a[2]<=0||b[2]<=0)return;ctx.strokeStyle=col;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke()}
function mark(x,y,r,col){ctx.strokeStyle=col;ctx.lineWidth=.7;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.stroke()}
const mono=(size=9)=>size+'px "IBM Plex Mono",monospace';
function text(s,x,y,col='#e7e8da',size=9){ctx.font=mono(size);ctx.fillStyle=col;ctx.fillText(s,x,y)}
function label(a,p,placed,index){
 const isCar=a.kind==='vehicle',id=(isCar?'V':'P')+String(a.id).padStart(2,'0'),c=isCar?'#f2b67b':'#dbe8bf';
 const v=isCar?a.actual:a.actual,detail=(a.pause>0?'DWELL':v.toFixed(2)+' m/s')+'  /  '+a.dist.toFixed(1)+' m';
 const ww=124,hh=29;let x=p[0]+(index%2===0?21:-ww-21),y=p[1]-24;
 x=clamp(x,12,w-ww-12);y=clamp(y,62,h-hh-64);
 for(let k=0;k<6;k++){if(!placed.some(r=>x<r.x+ww+5&&x+ww+5>r.x&&y<r.y+hh+5&&y+hh+5>r.y))break;y+=hh+8}
 if(y+hh>h-48||placed.some(r=>x<r.x+ww+5&&x+ww+5>r.x&&y<r.y+hh+5&&y+hh+5>r.y))return;
 placed.push({x,y});const end=[x>p[0]?x:x+ww,y+12,1],bend=[mix(p[0],end[0],.48),end[1],1];
 line(p,bend,c,.65);line(bend,end,c,.65);ctx.fillStyle='rgba(14,19,16,.64)';ctx.fillRect(x,y,ww,hh);ctx.fillStyle=c;ctx.fillRect(x,y,2,hh);
 text(id+'  '+(isCar?'VEHICLE':'PEDESTRIAN'),x+7,y+11,c,8);text(detail,x+7,y+23,'#f1f2e8',8)
}
function box(a,alpha){
 const isCar=a.kind==='vehicle',rw=isCar?.86:.25,rz=isCar?1.92:.21,ht=isCar?1.48:1.78*a.height;
 const c=Math.cos(a.heading),s=Math.sin(a.heading),p=[];
 for(let y=0;y<2;y++)for(const [x,z] of [[-rw,-rz],[rw,-rz],[rw,rz],[-rw,rz]])p.push(proj(a.x+x*c+z*s,a.y+y*ht,a.z-x*s+z*c));
 const col=isCar?'rgba(245,186,119,'+alpha+')':'rgba(229,242,204,'+alpha+')';
 for(const [i,j] of [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]])line(p[i],p[j],col,.65);
 const top=proj(a.x,a.y+ht,a.z);if(visible(top)){ctx.fillStyle=col;ctx.fillRect(top[0]-1.4,top[1]-1.4,2.8,2.8)}return top
}
function draw(){
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);if(!loaded)return;
 const period=t%45,mode=period<15?0:period<30?1:2,blend=.5+.5*Math.sin(t*.12);const green='#dcebc5';
 // ground memory: repeated routes slowly accumulate into a persistent filament lattice.
 if(mode!==0)for(let z=0;z<36;z++)for(let x=0;x<48;x++){
  const v=flow[z*48+x];if(v<.16)continue;let wx=-8+(x+.5)*16/48,wz=12+(z+.5)*24/36,p=proj(wx,ground(wz)+.018,wz);
  if(!visible(p))continue;const a=clamp(v*.075,.015,.34);ctx.fillStyle='rgba(223,230,169,'+a+')';ctx.fillRect(p[0]-1,p[1]-1,2,2);
  if(x<47&&flow[z*48+x+1]>.16)line(p,proj(wx+16/48,ground(wz)+.018,wz),'rgba(209,231,174,'+a*.6+')',.55);
  if(z<35&&flow[(z+1)*48+x]>.16)line(p,proj(wx,ground(wz+24/36)+.018,wz+24/36),'rgba(209,231,174,'+a*.6+')',.55)
 }
 for(const a of actors){
  const color=a.kind==='vehicle'?'245,186,119':'215,234,184';
  for(let i=1;i<a.trail.length;i++){const p=a.trail[i-1],q=a.trail[i],age=t-q[3],al=Math.max(0,1-age/13)*(mode===0?.27:.68);if(Math.hypot(p[0]-q[0],p[2]-q[2])>1.5)continue;line(proj(...p.slice(0,3)),proj(...q.slice(0,3)),'rgba('+color+','+al+')',mode===1?1.15:.75)}
  const base=proj(a.x,a.y+.025,a.z);if(visible(base)&&a.pause>0){for(let j=0;j<2;j++){let phase=(t*.33+j*.5)%1;mark(base[0],base[1],3+phase*13,'rgba(220,234,178,'+(.55*(1-phase))+')')}}
 }
 if(mode===2)for(const e of encounters.values()){
  const a=proj(e.a.x,e.a.y+1.1,e.a.z),b=proj(e.b.x,e.b.y+1.1,e.b.z);
  if(!visible(a)||!visible(b))continue;let q=clamp(1-(t-e.last)/1.8,0,1);ctx.setLineDash([2,4]);line(a,b,'rgba(239,222,159,'+(.75*q)+')',.8);ctx.setLineDash([]);
  let u=(t*.52)%1,x=mix(a[0],b[0],u),y=mix(a[1],b[1],u);ctx.fillStyle='#f3e7b6';ctx.fillRect(x-1,y-1,2,2);
  if(e.d<.85)text(e.d.toFixed(2)+' m',mix(a[0],b[0],.5)+4,mix(a[1],b[1],.5)-5,'#e6ddae',8)
 }
 const placed=[],candidates=[];
 for(const a of actors){
  if(a.kind==='vehicle'&&Math.abs(a.x)>8)continue;
  const p=proj(a.x,a.y+(a.kind==='vehicle'?1.48:1.78),a.z);if(!visible(p))continue;
  const base=proj(a.x,a.y,a.z);if(Math.abs(base[1]-p[1])<10)continue;
  box(a,mode===0?.67:mode===1?.31:.47);
  if(a.kind==='vehicle'||a.pause>0||(a.id+Math.floor(t/6))%4===0)candidates.push({a,p})
 }
 candidates.sort((a,b)=>b.p[1]-a.p[1]).slice(0,mobile?3:7).forEach((r,i)=>label(r.a,r.p,placed,i));
 // Quiet typographic register: the numbers are computed from the simulation.
 const active=actors.filter(a=>a.kind==='pedestrian').length,avg=actors.filter(a=>a.kind==='pedestrian').reduce((s,a)=>s+a.actual,0)/active;
 $('chapter').textContent=['01 / PRESENCE','02 / RESIDUE','03 / ENCOUNTER'][mode];
 $('readout').textContent=String(active).padStart(2,'0')+' ENTITIES   /   '+avg.toFixed(2)+' m/s MEAN   /   '+encounters.size+' RELATIONS';
 $('clock').textContent=String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0')+'  /  '+String(crossings).padStart(3,'0')+' PASSAGES';
 $('event').textContent=events.length&&t-events.at(-1).t<4?events.at(-1).kind+' / P'+String(events.at(-1).a.id).padStart(2,'0'):'SPATIAL MEMORY / '+samples.toLocaleString('en-GB')+' SAMPLES';
}
function resize(){
 const b=stage.getBoundingClientRect();w=Math.max(1,b.width);h=Math.max(1,b.height);dpr=Math.min(devicePixelRatio||1,2);
 device.maxPixelRatio=Math.min(dpr,2,2160/h);app.resizeCanvas(Math.round(w),Math.round(h));
 over.width=Math.round(w*dpr);over.height=Math.round(h*dpr);app.renderNextFrame=true
}
function loadScene(url){return new Promise((resolve,reject)=>{
 const asset=new pc.Asset('Artillery Passage','gsplat',{url});
 const timer=setTimeout(()=>reject(new Error('Scene index download timed out')),18000);
 asset.on('error',e=>{clearTimeout(timer);reject(e)});asset.ready(()=>{clearTimeout(timer);resolve(asset)});app.assets.add(asset);app.assets.load(asset)
})}
async function boot(){
 try{
  device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,powerPreference:'high-performance'});
  const opt=new pc.AppOptions();opt.graphicsDevice=device;opt.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opt.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
  app=new pc.AppBase(canvas);app.init(opt);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_AUTO);
  app.scene.gsplat.radialSorting=true;app.scene.gsplat.splatBudget=0;app.scene.gsplat.lodUnderfillLimit=0;
  camera=new pc.Entity('fixed camera');camera.addComponent('camera',{clearColor:new pc.Color(.17,.19,.18),fov:55,nearClip:.12,farClip:180,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(camera);
  camera.setPosition(-2.1,5.8,36.6);camera.lookAt(-2.0,1.7,26.1);
  resize();new ResizeObserver(resize).observe(stage);app.start();
  $('loadingText').textContent='Streaming photographic reconstruction';
  let asset;try{asset=await loadScene(RAW);assetChoice=RAW}catch{asset=await loadScene(SRC);assetChoice=SRC}
  const splat=new pc.Entity('Artillery Passage');splat.addComponent('gsplat',{asset,unified:true});splat.setLocalEulerAngles(0,0,180);app.root.addChild(splat);
  let settled=0,initialized=false;
  const ready=()=>{if(initialized)return;initialized=true;try{setupGaussians();loaded=true;$('loading').hidden=true;$('register').hidden=false;app.on('update',update)}catch(e){fail(e)}};
  app.systems.gsplat.on('frame:ready',(cam,layer,isReady,loading)=>{
   if(initialized||cam!==camera.camera.camera&&cam!==camera.camera)return;
   progress=Math.max(progress,loading||0);if(progress)$('loadingText').textContent='Streaming photographic reconstruction · '+Math.max(0,progress-loading)+' / '+progress;
   settled=isReady&&loading===0?settled+1:0;if(settled>=8)ready()
  });
  // Keep the capture visible if the renderer doesn't emit readiness on this device.
  setTimeout(()=>{if(!initialized){$('loadingText').textContent='Scene chunks are still loading. The moving layer will start when the capture is ready.';$('retry').hidden=false}},25000);
 }catch(e){fail(e)}
}
function update(dt){if(document.hidden)return;dt=Math.min(.075,dt);t+=dt;simulate(dt);frame+=dt;if(frame>=1/30){frame=0;updateGaussians();draw()}}
function fail(e){console.error(e);$('loading').hidden=false;$('loadingTitle').textContent='Scene could not initialise';$('loadingText').textContent=e?.message||String(e);$('retry').hidden=false}
window.addEventListener('unhandledrejection',e=>{if(!loaded)fail(e.reason)});
$('retry').onclick=()=>location.reload();
boot();