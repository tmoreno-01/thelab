/* Impossible Taxonomy v.11 — persistent developmental anatomy. */
(function(global){
"use strict";
const T=global.THREE,V=T.Vector3,TAU=Math.PI*2,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)},v=(x=0,y=0,z=0)=>new V(x,y,z);
function rng(seed){let s=seed>>>0;return()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296}}
const palettes=[["#b7c442","#536c28","#f2e6a0"],["#d46c9e","#572343","#f5b2ca"],["#77b8bc","#245365","#c9e8d9"],["#c3a276","#6d4632","#f3d6b4"],["#8d81c2","#39325f","#d5c8e6"],["#a6c1a3","#345c54","#e4e6c9"]];
const colorSets=palettes.map(p=>p.map(c=>new T.Color(c)));
function field(p,t,phase){return v(Math.sin(p.y*.72+p.z*.36+t*.13+phase),Math.sin(p.z*.82-p.x*.43+t*.17+phase*1.7),Math.cos(p.x*.51+p.y*.55-t*.11+phase))}
function deform(p,t,phase){const f=field(p,t,phase);return p.clone().addScaledVector(f,.20+.12*Math.sin(t*.12+phase)).add(v(.16*Math.sin(t*.22+p.y*.6),.12*Math.sin(t*.19+p.x*.5),0))}
function frame(dir){let n=v(0,0,1).addScaledVector(dir,-dir.z);if(n.lengthSq()<.03)n=v(0,1,0).addScaledVector(dir,-dir.y);n.normalize();return [n,new V().crossVectors(dir,n).normalize()]}
class Builder{
 constructor(cap=360000){this.cap=cap;this.p=new Float32Array(cap*3);this.n=new Float32Array(cap*3);this.c=new Float32Array(cap*3);this.ix=new Uint32Array(cap*6);this.g=new T.BufferGeometry();for(const [name,a] of [["position",this.p],["normal",this.n],["color",this.c]])this.g.setAttribute(name,new T.BufferAttribute(a,3).setUsage(T.DynamicDrawUsage));this.g.setIndex(new T.BufferAttribute(this.ix,1).setUsage(T.DynamicDrawUsage));this.reset()}
 reset(){this.nv=0;this.ni=0}
 vert(p,n,c){let i=this.nv++*3;this.p[i]=p.x;this.p[i+1]=p.y;this.p[i+2]=p.z;this.n[i]=n.x;this.n[i+1]=n.y;this.n[i+2]=n.z;this.c[i]=c.r;this.c[i+1]=c.g;this.c[i+2]=c.b}
 tri(a,b,c){this.ix[this.ni++]=a;this.ix[this.ni++]=b;this.ix[this.ni++]=c}
 tube(points,radii,colors,sides=9,flute=0,phase=0){const count=points.length;if(count<2||this.nv+count*sides>=this.cap||this.ni+(count-1)*sides*6>=this.ix.length)return;let start=this.nv,normal=null;
 for(let j=0;j<count;j++){let d=points[Math.min(count-1,j+1)].clone().sub(points[Math.max(0,j-1)]).normalize();if(d.lengthSq()<.1)d.set(1,0,0);if(normal){normal.addScaledVector(d,-normal.dot(d));if(normal.lengthSq()<.02)normal=frame(d)[0];else normal.normalize()}else normal=frame(d)[0];const b=new V().crossVectors(d,normal).normalize(),r=Math.max(.0004,radii[j]),c=Array.isArray(colors)?colors[j]:colors;
 for(let k=0;k<sides;k++){const a=k*TAU/sides,radial=normal.clone().multiplyScalar(Math.cos(a)).addScaledVector(b,Math.sin(a)),ridge=1+flute*Math.cos(a*3+j*.35+phase);const col=c.clone().multiplyScalar(1-.12*flute+.13*flute*Math.cos(a*3+j*.35+phase));this.vert(points[j].clone().addScaledVector(radial,r*ridge),radial,col)}
 if(j)for(let k=0;k<sides;k++){let a=start+(j-1)*sides+k,b0=start+(j-1)*sides+(k+1)%sides,c0=a+sides,d0=b0+sides;this.tri(a,b0,c0);this.tri(b0,d0,c0)}}
 }
 sheet(rows,cols,fn,colfn){if(this.nv+rows*cols>=this.cap||this.ni+(rows-1)*(cols-1)*6>=this.ix.length)return;let start=this.nv;for(let j=0;j<rows;j++)for(let k=0;k<cols;k++){let u=j/(rows-1),w=k/(cols-1),p=fn(u,w),a=fn(clamp(u+.003,0,1),w).sub(fn(clamp(u-.003,0,1),w)),b=fn(u,clamp(w+.003,0,1)).sub(fn(u,clamp(w-.003,0,1))),n=a.cross(b).normalize();if(n.lengthSq()<.1)n.set(0,0,1);this.vert(p,n,colfn(u,w));if(j&&k){let i=start+j*cols+k;this.tri(i-cols-1,i-1,i-cols);this.tri(i-cols,i-1,i)}}}
 finish(){this.g.setDrawRange(0,this.ni);for(const a of Object.values(this.g.attributes)){a.updateRange.offset=0;a.updateRange.count=this.nv*3;a.needsUpdate=true}this.g.index.updateRange.offset=0;this.g.index.updateRange.count=this.ni;this.g.index.needsUpdate=true}
}
function curve(points,r0,r1,build,col,sides=8,flute=.12){build.tube(points,points.map((_,i)=>mix(r0,r1,Math.pow(i/(points.length-1),.8))),col,sides,flute)}
class World{
 constructor(seed){this.seed=seed;this.rand=rng(seed);this.t=0;this.births=0;this.losses=0;this.turnover=0;this.arms=[];for(let i=0;i<13;i++){let a=this.newArm(i);this.arms.push(a)}for(let k=0;k<520;k++)this.step(.05,true)}
 newArm(i){let r=this.rand,side=i%2===0?1:-1,layer=i%3,phase=r()*TAU;let root=v(side*(5.8+r()*2.1),(r()-.5)*5.1,-2.4+layer*1.65+(r()-.5)*.6);let target=v(-side*(1.2+r()*5.3),(r()-.5)*5.2,root.z+(r()-.5)*1.7);if(i%5===0){root.set((r()-.5)*9,-3.8,root.z);target.set((r()-.5)*10,3.3,root.z+.5)}let d=target.clone().sub(root).normalize();return {i,root,target,d,phase,points:[root.clone()],age:0,acc:0,mode:"grow",hold:3+r()*8,max:43+Math.floor(r()*32),rate:2.7+r()*2.4,step:.14+r()*.06,kind:i%5,palette:Math.floor(r()*colorSets.length),width:.42+r()*.73,thick:.055+r()*.065,curve: .65+r()*.65,branches:[],delay:r()*4,life:0}}
 step(dt,warm=false){this.t+=dt;for(let i=0;i<this.arms.length;i++){let a=this.arms[i];a.age+=dt;if(a.age<a.delay)continue;a.life+=dt;
 if(a.mode==="grow"){a.acc+=dt*a.rate;while(a.acc>=1&&a.points.length<a.max){a.acc--;let p=a.points[a.points.length-1],f=field(p,this.t,a.phase),goal=a.target.clone().sub(p).normalize(),d=a.d.clone().multiplyScalar(.80).addScaledVector(goal,.12).addScaledVector(f,.16*a.curve);if(Math.abs(p.y)>3.4)d.y-=Math.sign(p.y)*.27;if(Math.abs(p.x)>8.2)d.x-=Math.sign(p.x)*.3;d.normalize();a.d.copy(d);let next=p.clone().addScaledVector(d,a.step);a.points.push(next);this.births++;let j=a.points.length-1;if(j>3&&j% (a.kind===1?3:4)===0){let r=this.rand;a.branches.push({j,side:r()<.5?-1:1,born:this.t,len:.45+r()*1.05,angle:(r()-.5)*1.1,phase:r()*TAU,kind:Math.floor(r()*3),rate:.13+r()*.22})}}
 if(a.points.length>=a.max){a.mode="hold";a.life=0}}
 else if(a.mode==="hold"&&a.life>a.hold){a.mode="retreat";a.life=0;a.acc=0}
 else if(a.mode==="retreat"){a.acc+=dt*(a.rate*.8+1);while(a.acc>=1&&a.points.length>1){a.acc--;a.points.pop();this.losses++}if(a.points.length===1){this.arms[i]=this.newArm(i);this.turnover++}}}}
 geometry(solid,film,density=1){solid.reset();film.reset();let t=this.t;for(let a of this.arms){if(a.points.length<3)continue;if(a.i>=Math.round(13*density))continue;const cols=colorSets[a.palette],p=a.points.map(q=>deform(q,t,a.phase)),n=p.length;const tang=[],norm=[],bin=[];for(let j=0;j<n;j++){let d=p[Math.min(n-1,j+1)].clone().sub(p[Math.max(0,j-1)]).normalize();let [nn,bb]=frame(d);let twist=.6*Math.sin(j*.095+a.phase)+.32*Math.sin(t*.18+j*.13);nn.applyAxisAngle(d,twist);bb.crossVectors(d,nn).normalize();tang.push(d);norm.push(nn);bin.push(bb)}
 const radii=p.map((_,j)=>a.thick*(.62+.38*Math.sin(Math.PI*j/Math.max(1,a.max-1)))*smooth((n-j)/5)*(.85+.15*Math.sin(j*.5+a.phase)));
 const spineCol=p.map((_,j)=>cols[0].clone().lerp(cols[1],.22+.16*Math.sin(j*.11+a.phase)));
 solid.tube(p,radii,spineCol,12,.17,a.phase);
 const edge=(j,side)=>{let w=a.width*(.40+.60*Math.sin(Math.PI*clamp(j/a.max,0,1)))*smooth((n-j)/7);w*=.76+.24*Math.sin(j*.19+a.phase);return p[j].clone().addScaledVector(bin[j],side*w).addScaledVector(norm[j],.22*w*Math.sin(j*.27+a.phase))};
 if(a.kind===0||a.kind===2||a.kind===4){let side=a.kind===2?-1:1;let rail=p.map((_,j)=>edge(j,side));curve(rail,a.thick*.48,.009,solid,cols[0],9,.14);if(a.kind===4)curve(p.map((_,j)=>edge(j,-side)),a.thick*.33,.007,solid,cols[2],8,.12);
 for(let j=3;j<n-2;j+=a.kind===2?2:3){let end=edge(j,side),rib=[];for(let k=0;k<=10;k++){let u=k/10;rib.push(p[j].clone().lerp(end,u).addScaledVector(tang[j],Math.sin(Math.PI*u)*(.15+.13*Math.sin(j*.4+a.phase))).addScaledVector(norm[j],Math.sin(Math.PI*u)*a.width*.27))}curve(rib,a.thick*.28,.009,solid,cols[0].clone().lerp(cols[2],.15),8,.12);
 if(a.kind===4){let e=edge(j,-side),rr=[];for(let k=0;k<=8;k++){let u=k/8;rr.push(p[j].clone().lerp(e,u).addScaledVector(tang[j],-.23*Math.sin(Math.PI*u)).addScaledVector(norm[j],.12*Math.sin(Math.PI*u)))}curve(rr,a.thick*.23,.007,solid,cols[2],7,.12)}
 if(j+3<n&&j%2===0){let link=[];for(let k=0;k<=5;k++){let u=k/5;link.push(p[j].clone().lerp(edge(j+3,side),u).addScaledVector(norm[j],.09*Math.sin(Math.PI*u)))}curve(link,.012,.007,solid,cols[1].clone().lerp(cols[0],.55),6,.08)}}
 // Partial membranes develop behind the advancing tip; leave irregular openings.
 if(a.kind!==0&&n>10){for(let j=4;j<n-5;j+=7){if(Math.sin(j*1.7+a.phase)<-.55)continue;let end=Math.min(n-3,j+6),side2=a.kind===4&&j%2===0?-side:side;let fn=(u,w)=>{let q=mix(j,end,u),lo=Math.floor(q),hi=Math.min(n-1,lo+1),f=q-lo,base=p[lo].clone().lerp(p[hi],f),e=edge(lo,side2).lerp(edge(hi,side2),f),sc=.72+.28*Math.sin(Math.PI*u);return base.lerp(e,w*sc).addScaledVector(norm[lo],Math.sin(Math.PI*w)*(.13+.04*Math.sin(u*TAU*3+t*.3+a.phase)))};film.sheet(13,9,fn,(u,w)=>cols[2].clone().lerp(cols[0],.25+.45*w));}}
 }
 if(a.kind===3){for(let s=0;s<3;s++){let strand=p.map((q,j)=>{let theta=j*.19+s*TAU/3+a.phase+t*.09,r=(.11+.09*Math.sin(j*.12+a.phase))*smooth((n-j)/6);return q.clone().addScaledVector(norm[j],Math.cos(theta)*r).addScaledVector(bin[j],Math.sin(theta)*r)});curve(strand,.034,.004,solid,cols[s%3],9,.16)}}
 for(let b of a.branches){let j=b.j;if(j>=n-1)continue;let age=t-b.born,g=smooth(age*b.rate),tip=smooth((n-j)/5),len=b.len*g*tip;if(len<.045)continue;let dir=bin[j].clone().multiplyScalar(b.side).addScaledVector(tang[j],.35+b.angle).addScaledVector(norm[j],.25*Math.sin(b.phase)).normalize(),bend=norm[j].clone().multiplyScalar(.28*Math.sin(b.phase)+.18*Math.sin(t*.19+b.phase)),pts=[];let count=11;for(let k=0;k<count;k++){let u=k/(count-1);pts.push(p[j].clone().addScaledVector(dir,len*u).addScaledVector(bend,len*Math.sin(Math.PI*u)).addScaledVector(tang[j],len*.36*u*u).addScaledVector(norm[j],len*.09*Math.sin(u*TAU+b.phase+t*.2)*u))}
 curve(pts,a.thick*.34,.003,solid,cols[0].clone().lerp(cols[2],.3),9,.16);
 if(g>.35){for(let k=3;k<10;k+=b.kind===0?1:2){let u=k/10,sg=k%2===0?1:-1,fl=len*(.17+.16*Math.sin(Math.PI*u))*smooth((g-.35)*2)*(.8+.2*Math.sin(k*2.2+b.phase));if(fl<.025)continue;let fdir=norm[j].clone().multiplyScalar(sg).addScaledVector(dir,.45).addScaledVector(tang[j],.3).normalize(),fp=[];for(let h=0;h<=5;h++){let w=h/5;fp.push(pts[k].clone().addScaledVector(fdir,fl*w).addScaledVector(dir,fl*.3*w*w))}curve(fp,.012,.0015,solid,cols[2].clone().lerp(cols[0],.45),6,.08);
 if(b.kind===0&&g>.75){for(let h=2;h<=4;h++){let q=fp[h],tiny=fl*.32*(1-h/7),sg2=h%2?1:-1;curve([q,q.clone().addScaledVector(bin[j],tiny*.55*sg2).addScaledVector(fdir,tiny*.4),q.clone().addScaledVector(bin[j],tiny*sg2).addScaledVector(fdir,tiny*.7)],.005,.0009,solid,cols[2],5,0)}}}}
 if(b.kind===2&&g>.55&&len>.3){let fn=(u,w)=>{let q=u*10,lo=Math.floor(q),hi=Math.min(10,lo+1),base=pts[lo].clone().lerp(pts[hi],q-lo);return base.addScaledVector(norm[j],Math.sin(Math.PI*u)*len*.22*w).addScaledVector(tang[j],Math.sin(Math.PI*u)*len*.12*w*w)};film.sheet(12,6,fn,()=>cols[2].clone().lerp(cols[0],.35))}
 }}
 solid.finish();film.finish();return {vertices:solid.nv+film.nv,triangles:(solid.ni+film.ni)/3,segments:this.arms.reduce((s,a)=>s+a.points.length,0),births:this.births,losses:this.losses,turnover:this.turnover}}
}
function start(){
 const $=id=>document.getElementById(id),stage=$("stage"),canvas=$("art"),err=$("error"),status=$("status");
 let renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:"high-performance"});renderer.setClearColor(0x000000,1);renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.86;renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(39,1,.1,100);camera.position.set(0,0,13.4);camera.lookAt(0,0,0);
 // A studio environment with broad luminous panels, used for indirect specular illumination.
 const studio=new T.Scene();studio.background=new T.Color(0x080b10);
 function panel(x,y,z,w,h,c,power){let m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(power),side:T.DoubleSide}));m.position.set(x,y,z);m.lookAt(0,0,0);studio.add(m)}
 panel(-4,5,4,6,3,0xffe8c5,3.1);panel(4,1,-4,3,6,0x82caff,2.4);panel(0,-4,2,6,2,0xc99ad0,.65);panel(0,3,-5,5,2,0xe3eaff,1.7);
 const pmrem=new T.PMREMGenerator(renderer),env=pmrem.fromScene(studio,.08);scene.environment=env.texture;pmrem.dispose();studio.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose()}});
 const key=new T.DirectionalLight(0xffe6c4,2.45);key.position.set(-5,7,7);key.castShadow=true;key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-10,right:10,top:7,bottom:-7,near:.5,far:30});key.shadow.normalBias=.018;key.shadow.bias=-.00012;scene.add(key,key.target);
 const rim=new T.DirectionalLight(0x8ac9ff,2.15);rim.position.set(5,3,-6);scene.add(rim);
 const fill=new T.DirectionalLight(0xd9a5c9,.38);fill.position.set(1,-5,4);scene.add(fill);scene.add(new T.HemisphereLight(0xb5cde2,0x20131d,.25));
 const solid=new Builder(260000),film=new Builder(65000);
 const mat=new T.MeshPhysicalMaterial({vertexColors:true,roughness:.43,metalness:.06,clearcoat:.13,clearcoatRoughness:.47,envMapIntensity:.65,side:T.DoubleSide});
 const veil=new T.MeshPhysicalMaterial({vertexColors:true,roughness:.56,metalness:0,transparent:true,opacity:.30,depthWrite:false,side:T.DoubleSide,envMapIntensity:.72,clearcoat:.08});
 const a=new T.Mesh(solid.g,mat),b=new T.Mesh(film.g,veil);a.castShadow=true;a.receiveShadow=true;b.receiveShadow=true;a.frustumCulled=b.frustumCulled=false;b.renderOrder=2;scene.add(a,b);
 let seed=7213,world=new World(seed),paused=false,expanded=false,last=performance.now(),acc=0,geo=0,frames=0,fps=0,report=last,stats=world.geometry(solid,film,1),scale=1;
 function resize(){let w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;let q=$("quality").value;scale=q==="auto"?Math.min(1,1920/w):Number(q);renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5)*scale);renderer.setSize(w,h,false);camera.aspect=w/h;camera.position.z=Math.max(13.4,17/(2*Math.tan(camera.fov*Math.PI/360)*camera.aspect));camera.updateProjectionMatrix()}
 new ResizeObserver(resize).observe(stage);$("quality").onchange=resize;resize();
 $("pause").onclick=()=>{paused=!paused;$("pause").textContent=paused?"Play":"Pause"};$("seed").onclick=()=>{seed=(Math.random()*4294967295)>>>0;world=new World(seed);stats=world.geometry(solid,film,+$("density").value);acc=0};$("density").oninput=()=>{stats=world.geometry(solid,film,+$("density").value)};
 $("full").onclick=async()=>{if(document.fullscreenElement){await document.exitFullscreen();return}if(expanded){stage.classList.remove("expanded");expanded=false;return}try{if(!stage.requestFullscreen)throw Error();await stage.requestFullscreen()}catch{expanded=true;stage.classList.add("expanded");stage.onclick=()=>{if(expanded){expanded=false;stage.classList.remove("expanded")}}}};
 function loop(now){requestAnimationFrame(loop);let dt=Math.min(.08,(now-last)/1000);last=now;if(!paused){acc+=dt*+$("activity").value;while(acc>=.025){world.step(.025);acc-=.025}geo+=dt;if(geo>=1/30){stats=world.geometry(solid,film,+$("density").value);geo=0}}
 let t=world.t;camera.position.x=.24*Math.sin(t*.075);camera.position.y=.15*Math.sin(t*.093);camera.lookAt(0,0,0);renderer.render(scene,camera);frames++;if(now-report>1000){fps=Math.round(frames*1000/(now-report));frames=0;report=now;status.textContent=canvas.width+" × "+canvas.height+" / "+fps+" fps / "+stats.segments+" living segments / "+seed}}
 canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();err.hidden=false;err.textContent="Graphics context lost. Reload the page to restart."});err.hidden=true;requestAnimationFrame(loop);
}
global.Taxonomy11={World,Builder,start};
})(globalThis);
