// Grade Separation — an authored 90-second film, not a live simulation.
// Geometry, choreography, cameras and score are original to this experiment.
export const LENGTH=90;
export const chapters=[[0,"01 / Surface"],[14,"02 / Displacement"],[32,"03 / Underpass"],[49,"04 / Interchange"],[68,"05 / Reassembly"],[83,"06 / Afterimage"]];
export async function makeFilm(canvas,{offline=false}={}){
const T=await import(offline?"/node_modules/three/build/three.module.js":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js");
const TAU=Math.PI*2,cl=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),sm=v=>{v=cl(v);return v*v*(3-2*v)},mix=(a,b,t)=>a+(b-a)*t;
let seed=41261;function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296} const rr=(a,b)=>mix(a,b,rnd()),pick=a=>a[Math.floor(rnd()*a.length)];
const R=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:offline});R.setPixelRatio(1);R.setSize(1280,720,false);R.outputColorSpace=T.SRGBColorSpace;R.toneMapping=T.ACESFilmicToneMapping;R.toneMappingExposure=1.09;R.shadowMap.enabled=true;R.shadowMap.type=T.PCFSoftShadowMap;
const scene=new T.Scene();scene.background=new T.Color(0x020304);const cam=new T.PerspectiveCamera(39,16/9,.15,390);
const hemi=new T.HemisphereLight(0xc9d5e5,0x2e2724,1.22);scene.add(hemi);
const key=new T.DirectionalLight(0xffe2b6,3.05);key.position.set(-55,90,32);key.castShadow=true;key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-64,right:64,top:64,bottom:-64,near:1,far:220});key.shadow.normalBias=.09;key.shadow.bias=-.00008;scene.add(key,key.target);
const rim=new T.DirectionalLight(0x9acbe9,1.25);rim.position.set(44,18,-68);scene.add(rim);const fill=new T.DirectionalLight(0xe7eefb,.25);fill.position.set(15,-40,30);scene.add(fill);
function texture(kind){
 const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d'),im=ctx.createImageData(512,512);
 for(let y=0;y<512;y++)for(let x=0;x<512;x++){let i=4*(y*512+x);let broad=Math.sin(x*.018+Math.sin(y*.02)*2)*Math.sin(y*.021+x*.003),v=(kind==='road'?116:169)+broad*13+rr(-20,20);if(kind==='road')v+=Math.sin(y*.044)*4-((x%127<7)?5:0);else v+=Math.sin(x*.14)*2;if(rnd()<.019)v-=rr(10,40);im.data[i]=v;im.data[i+1]=v*.99;im.data[i+2]=v*.96;im.data[i+3]=255}
 ctx.putImageData(im,0,0);ctx.globalAlpha=.19;for(let i=0;i<1200;i++){ctx.fillStyle=rnd()<.5?'#1d2022':'#d5d4c9';ctx.fillRect(rr(0,512),rr(0,512),rr(.3,2.4),rr(.4,4))}ctx.globalAlpha=1;
 const tx=new T.CanvasTexture(c);tx.wrapS=tx.wrapT=T.RepeatWrapping;tx.colorSpace=T.SRGBColorSpace;tx.anisotropy=Math.min(8,R.capabilities.getMaxAnisotropy());return tx;
}
const roadTex=texture('road'),conTex=texture('concrete');
const M=(c,rough=.8,metal=0,map=null)=>new T.MeshStandardMaterial({color:c,roughness:rough,metalness:metal,map});
const mats={road:M(0x676968,.97,0,roadTex),concrete:M(0xbcb6a6,.92,0,conTex),dark:M(0x43494c,.91,0,conTex),wall:M(0xc2b9a5,.84,0,conTex),glass:M(0x253c45,.27,.38),frame:M(0x555b5a,.78,.15),metal:M(0x8c9290,.44,.45),white:M(0xd4d4c4,.82),amber:M(0xb09552,.74),black:M(0x161b1d,.9),roof:M(0x666c6b,.85,0,conTex),green:M(0x546259,.91),light:new T.MeshStandardMaterial({color:0xe6e0c0,emissive:0xffce7c,emissiveIntensity:.8}),red:new T.MeshStandardMaterial({color:0x911e14,emissive:0xea3414,emissiveIntensity:.85})};
const boxGeo=new T.BoxGeometry(1,1,1),o=new T.Object3D(),col=new T.Color();
class Batch{
 constructor(){this.items=new Map()}
 box(mat,x,y,z,w,h,d,ry=0,rx=0,color=null){if(Math.min(w,h,d)<=0)return;let a=this.items.get(mat)||[];a.push([x,y,z,w,h,d,ry,rx,color]);this.items.set(mat,a)}
 finish(g){for(const [mat,a] of this.items){const m=new T.InstancedMesh(boxGeo,mat,a.length);a.forEach((v,i)=>{o.position.set(...v.slice(0,3));o.scale.set(...v.slice(3,6));o.rotation.set(v[7],v[6],0);o.updateMatrix();m.setMatrixAt(i,o.matrix);if(v[8]!==null)m.setColorAt(i,col.set(v[8]));else m.setColorAt(i,col.set(0xffffff))});m.instanceMatrix.needsUpdate=true;m.castShadow=mat!==mats.white&&mat!==mats.amber&&mat!==mats.light&&mat!==mats.red;m.receiveShadow=true;g.add(m)}}
}
function mesh(g,geo,mat,x=0,y=0,z=0){const m=new T.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;g.add(m);return m}
const world=new T.Group();scene.add(world);
function path(points){return new T.CatmullRomCurve3(points.map(p=>new T.Vector3(p[0],p[2]||0,p[1])),false,'centripetal')}
function line(x0,z0,x1,z1){return path([[x0,z0],[mix(x0,x1,.33),mix(z0,z1,.33)],[mix(x0,x1,.67),mix(z0,z1,.67)],[x1,z1]])}
function sample(c,u,off=0){let p=c.getPointAt(cl(u)),v=c.getTangentAt(cl(u));return {x:p.x+v.z*off,y:p.y,z:p.z-v.x*off,a:Math.atan2(v.x,v.z)}}
function strip(g,c,lo,hi,y,mat,steps=140,side=false){
 const pos=[],uv=[],ind=[];let len=c.getLength();for(let i=0;i<=steps;i++){let u=i/steps,a=sample(c,u,lo),b=sample(c,u,hi);pos.push(a.x,a.y+y,a.z,b.x,b.y+y+(side?-.8:0),b.z);uv.push(lo/5,u*len/5,hi/5,u*len/5);if(i<steps){let j=i*2;ind.push(j,j+2,j+1,j+1,j+2,j+3)}}
 const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(ind);geo.computeVertexNormals();const m=mesh(g,geo,mat);m.material.side=T.DoubleSide;return m;
}
const vehicles=[],panels=[];
const paint=[0xe2e4df,0x9caaa7,0x303a41,0x7c7972,0xbfb9aa,0x784532,0x59756d,0x464b50,0xc6b064,0x6d3540];
function car(truck=false){
 const g=new T.Group(),b=new Batch(),c=pick(paint),w=truck?1.9:1.72,l=truck?5.8:3.65,h=truck?2.1:1.16;
 const body=M(c,.31,.22); // tapered body with sloped hood and shoulders
 const s=new T.Shape();s.moveTo(-l*.5,.38);s.lineTo(-l*.48,.66);s.lineTo(-l*.20,.73);s.lineTo(-l*.07,truck?h:1.30);s.lineTo(l*.23,truck?h:1.26);s.lineTo(l*.36,.80);s.lineTo(l*.50,.65);s.lineTo(l*.50,.37);s.closePath();
 const geo=new T.ExtrudeGeometry(s,{depth:w*.86,bevelEnabled:true,bevelSize:.07,bevelThickness:.07,bevelSegments:1,steps:1,curveSegments:1});geo.translate(0,0,-w*.43);geo.rotateY(-Math.PI/2);mesh(g,geo,body);
 if(truck){b.box(mats.roof,0,1.54,-.65,w*.96,1.58,l*.56);b.box(mats.frame,0,.67,l*.44,w*.75,.2,.10)}
 else{b.box(mats.glass,0,1.10,.66,w*.76,.34,.58,0,-.64);b.box(mats.glass,0,1.12,-.70,w*.74,.31,.45,0,.64);for(const x of [-w*.44,w*.44]){b.box(mats.glass,x,1.08,0,.035,.28,1.25);b.box(mats.frame,x,1.08,.09,.055,.31,.065);b.box(body,x,.81,.63,.22,.13,.27)}}
 for(const x of [-w*.48,w*.48])for(const z of [-l*.31,l*.32]){let m=mesh(g,new T.CylinderGeometry(.31,.31,.21,10),mats.black,x,.33,z);m.rotation.z=Math.PI/2;let hub=mesh(g,new T.CylinderGeometry(.14,.14,.225,8),mats.metal,x,.33,z);hub.rotation.z=Math.PI/2}
 for(const x of [-w*.31,w*.31]){b.box(mats.light,x,.66,l*.49,.38,.14,.075);b.box(mats.red,x,.63,-l*.49,.36,.11,.075)}
 b.box(mats.black,0,.43,l*.5,w*.47,.12,.06);b.box(mats.white,0,.47,-l*.502,.31,.095,.035);b.finish(g);return g;
}
function roadway(g,c,{width=9.2,lanes=3,count=6,rail=true,traffic=true}={}){
 const half=width/2,b=new Batch(),len=c.getLength();strip(g,c,-half,half,0,mats.road);strip(g,c,-half,half,-.82,mats.dark);
 for(const sign of [-1,1]){let edge=sign*half;strip(g,c,edge-.19,edge+.19,.14,mats.concrete);strip(g,c,edge,edge,-.01,mats.concrete,140,true);
 if(rail){strip(g,c,edge-.11,edge+.11,.69,mats.metal);for(let d=1;d<len;d+=2.45){let p=sample(c,d/len,edge);b.box(mats.metal,p.x,p.y+.34,p.z,.105,.7,.105,p.a)}}
 strip(g,c,edge*.89-.035,edge*.89+.035,.018,mats.white)}
 for(let k=1;k<lanes;k++){let off=-half+k*width/lanes;for(let d=2;d<len-2;d+=5.8){let p=sample(c,d/len,off);b.box(k===1&&lanes===4?mats.amber:mats.white,p.x,p.y+.021,p.z,.10,.022,2.6,p.a)}}
 // road joints, storm drains, lane arrows, reflector pairs and structural ribs
 for(let d=4;d<len-3;d+=13){let p=sample(c,d/len);b.box(mats.dark,p.x,p.y+.025,p.z,width*.96,.03,.085,p.a);b.box(mats.concrete,p.x,p.y-1.03,p.z,width+.35,.38,.55,p.a);for(let s of [-1,1]){let q=sample(c,d/len,s*(half-.45));b.box(mats.black,q.x,q.y+.025,q.z,.40,.025,.63,q.a);b.box(mats.amber,q.x,q.y+.12,q.z,.13,.13,.11,q.a)}}
 for(let d=10;d<len-8;d+=28){let p=sample(c,d/len,-width*.24);b.box(mats.white,p.x,p.y+.024,p.z,.13,.02,2.2,p.a);for(let s of [-1,1])b.box(mats.white,p.x+s*Math.cos(p.a)*.24+Math.sin(p.a)*.63,p.y+.025,p.z-s*Math.sin(p.a)*.24+Math.cos(p.a)*.63,.11,.02,.86,p.a+s*.54)}
 if(traffic){for(let j=0;j<count;j++){let lane=j%lanes,dir=lane===0?-1:1,off=-half+(lane+.5)*width/lanes,model=car(j%9===0);g.add(model);vehicles.push({model,c,off,dir,phase:(j/count+.13*lane)%1,speed:rr(3.0,5.6)/len})}}
 b.finish(g);return len;
}
function building(b,x,z,w,d,h,style=0){
 const wall=style===1?0xb2b8ae:style===2?0xc4a785:0xe0d9c9,roof=style===2?0x857568:0x9da4a1,levels=Math.max(2,Math.floor(h/2.35)),step=h/levels;
 b.box(mats.wall,x,h/2,z,w,h,d,0,0,wall);b.box(mats.roof,x,h+.11,z,w+.14,.22,d+.14,0,0,roof);
 for(let a=0;a<4;a++){const ang=a*Math.PI/2,ca=Math.cos(ang),sa=Math.sin(ang),fw=a%2?d:w,fd=a%2?w:d;const face=(mat,u,v,q,ww,hh,dd,c=null)=>b.box(mat,x+ca*u+sa*(fd/2+q),v,z-sa*u+ca*(fd/2+q),ww,hh,dd,ang,0,c);
 const n=Math.max(2,Math.round(fw/1.55)),spacing=fw/n;
 for(let j=0;j<levels;j++){let y=(j+.54)*step;face(mats.concrete,0,j*step+.11,.055,fw,.18,.24,wall);
 for(let k=0;k<n;k++){let u=(k+.5)*spacing-fw/2,ww=spacing*.66,hh=step*.57;
 face(mats.dark,u,y,.012,ww+.10,hh+.10,.055);
 face(rnd()<.055?mats.light:mats.glass,u,y,.045,ww,hh,.06);
 face(mats.frame,u,y,.087,.052,hh,.055);
 face(mats.concrete,u,y-hh*.5-.06,.13,ww+.22,.11,.32,wall);
 if(style===1&&j%2===0&&k%3===0){face(mats.concrete,u,j*step+.18,.44,spacing*.94,.16,.88,wall);face(mats.metal,u,j*step+.66,.84,spacing*.92,.055,.06);for(let v=0;v<5;v++)face(mats.metal,u+(v-2)*spacing*.20,j*step+.43,.84,.035,.45,.035)}
 if(rnd()<.08){face(mats.roof,u+ww*.33,y-hh*.45,.24,.36,.26,.38);face(mats.dark,u+ww*.33,y-hh*.45,.44,.27,.14,.04)}
 }}
 for(let k=0;k<n;k++){let u=(k+.5)*spacing-fw/2;if(style===2||k%3===0)face(mats.concrete,u-spacing*.49,h*.5,.12,.16,h,.30,wall)}
 face(mats.wall,0,h+.39,.015,fw,.58,.16,wall);}
 for(let j=0;j<Math.ceil(w*d/14);j++){let u=x+rr(-w*.36,w*.36),v=z+rr(-d*.35,d*.35),hh=rr(.26,.85);b.box(mats.roof,u,h+.25+hh*.5,v,rr(.48,1.5),hh,rr(.5,1.35));b.box(mats.dark,u,h+.29+hh,v,.48,.07,.48)}
 if(rnd()<.7){let u=x+rr(-w*.3,w*.3),v=z+rr(-d*.3,d*.3);b.box(mats.metal,u,h+1.14,v,.07,2,.07);b.box(mats.metal,u,h+1.85,v,1.1,.07,.08)}
}
function streetFurniture(b,x,z,a=0){b.box(mats.dark,x,.09,z,.58,.18,.58,a);b.box(mats.metal,x,2.55,z,.075,5.1,.075,a);b.box(mats.metal,x+Math.cos(a)*.55,5.04,z-Math.sin(a)*.55,1.15,.075,.075,a);b.box(mats.light,x+Math.cos(a)*1.02,4.98,z-Math.sin(a)*1.02,.40,.12,.17,a)}
function slab(g,w,d){const b=new Batch();b.box(mats.concrete,0,-.85,0,w,1.52,d);b.box(mats.dark,0,-1.70,0,w*.94,.33,d*.94);for(let k=-w/2+1;k<w/2;k+=2.25)b.box(mats.dark,k,-1.92,0,.28,.34,d*.94);b.finish(g)}
function cityPanel(id){
 const g=new T.Group();slab(g,39,24);roadway(g,line(-19.5,0,19.5,0),{width:8.4,lanes:3,count:5,rail:false});
 const b=new Batch();for(let s of [-1,1]){b.box(mats.concrete,0,.03,s*5.15,38,0.20,1.78);b.box(mats.dark,0,.16,s*6.0,38,.19,.2);
 let x=-19;for(let j=0;j<5;j++){let w=rr(5.8,7.05),d=rr(4.8,5.45),h=rr(5.7,17.0);building(b,x+w/2,s*9,w,d,h,(j+id)%3);x+=7.55}
 for(let x=-17;x<19;x+=9)streetFurniture(b,x,s*5.15,s>0?0:Math.PI);
 for(let x=-18;x<18;x+=6){b.box(mats.black,x,.17,s*5.15,.55,.12,.38);b.box(mats.metal,x,.5,s*5.45,.075,.74,.075)}}
 for(let x=-2.6;x<2.7;x+=.65)b.box(mats.white,x,.025,0,.34,.027,7.6);
 b.finish(g);return g;
}
function highwayPanel(id){const g=new T.Group();const c=path([[-32,-9],[-22,-9],[-8,-7],[6,0],[20,7],[32,7]]);roadway(g,c,{width:10.4,lanes:4,count:8});
 const b=new Batch();for(let d=8;d<c.getLength()-5;d+=12){let p=sample(c,d/c.getLength());for(let s of [-1,1]){let q=sample(c,d/c.getLength(),s*2.9);b.box(mats.concrete,q.x,q.y-2.7,q.z,1.0,4,1.1,q.a);b.box(mats.dark,q.x,q.y-4.82,q.z,1.8,.35,1.8,q.a)}b.box(mats.concrete,p.x,p.y-1.44,p.z,10.1,.75,1.2,p.a);let q=sample(c,d/c.getLength(),-5.65);streetFurniture(b,q.x,q.z,q.a)}
 b.finish(g);return g}
function ringPanel(id){const g=new T.Group(),pts=[];const rad=16+id*2;for(let i=0;i<=24;i++){let a=-Math.PI*.96+i/24*Math.PI*1.92;pts.push([rad*Math.cos(a),rad*Math.sin(a)])}
 roadway(g,path(pts),{width:7.5,lanes:2,count:9});
 const b=new Batch();for(let a=-2.7;a<2.85;a+=.54){let x=rad*Math.cos(a),z=rad*Math.sin(a);b.box(mats.concrete,x,-2.0,z,1.45,3.5,1.45,a);b.box(mats.dark,x,-3.8,z,2.4,.38,2.4,a);if(id%2===0)streetFurniture(b,(rad+4.1)*Math.cos(a),(rad+4.1)*Math.sin(a),-a)}
 b.finish(g);return g}
function add(g,type,i){world.add(g);panels.push({g,type,i})}
for(let i=0;i<5;i++)add(cityPanel(i),'city',i);
for(let i=0;i<7;i++)add(highwayPanel(i),'highway',i);
for(let i=0;i<4;i++)add(ringPanel(i),'ring',i);
// Suspended inspection shaft: individual architectural shelves leave the central void open.
const shaft=new T.Group();for(let i=0;i<10;i++){let g=new T.Group(),b=new Batch();const y=0;for(let k=0;k<4;k++){let a=k*Math.PI/2;for(let j=0;j<5;j++){let u=(j-2)*3.0,x=Math.cos(a)*u+Math.sin(a)*12,z=-Math.sin(a)*u+Math.cos(a)*12;let h=rr(2.0,3.5);b.box(mats.wall,x,h*.5,z,2.9,h,4.5,a,0,pick([0xd6d2c4,0xa6a9a3,0xb3a89a]));let xx=x-Math.sin(a)*2.27,zz=z-Math.cos(a)*2.27;b.box(mats.glass,xx,h*.57,zz,1.95,1.25,.08,a);b.box(mats.frame,xx,h*.57,zz,.065,1.25,.11,a)}
 b.box(mats.concrete,Math.sin(a)*12,-.48,Math.cos(a)*12,26.2,.9,5.0,a);b.box(mats.dark,Math.sin(a)*9.45,.12,Math.cos(a)*9.45,26,.20,.20,a)}
 b.finish(g);g.position.y=-i*4.4;shaft.add(g)}world.add(shaft);
function pose(g,x,y,z,yaw=0,pitch=0,roll=0){g.position.set(x,y,z);g.rotation.set(pitch,yaw,roll,'YXZ')}
function view(pos,target,fov){cam.position.set(...pos);cam.up.set(0,1,0);cam.lookAt(...target);cam.fov=fov;cam.updateProjectionMatrix()}
function orbit(a,r,h,target=[0,0,0],fov=38){view([target[0]+Math.sin(a)*r,target[1]+h,target[2]+Math.cos(a)*r],target,fov)}
function draw(time){
 let t=cl(time,0,LENGTH),u;world.rotation.set(0,0,0);shaft.visible=false;for(const p of panels)p.g.visible=false;
 for(const v of vehicles){let q=((v.phase+t*v.speed*v.dir)%1+1)%1;const p=sample(v.c,q,v.off);v.model.position.set(p.x,p.y+.03,p.z);v.model.rotation.y=p.a+(v.dir<0?Math.PI:0);let sc=sm(q/.035)*sm((1-q)/.035);v.model.scale.setScalar(Math.max(.001,sc))}
 key.intensity=3.05;rim.intensity=1.25;R.toneMappingExposure=1.09;
 if(t<14){
 u=sm(t/14);const p=panels[0];p.g.visible=true;pose(p.g,0,0,0);for(let j=1;j<3;j++){let g=panels[j].g;g.visible=true;pose(g,(j-1.5)*42,-17-j*4,(-1)**j*17,Math.PI*.5)}
 view([mix(-9,24,u),mix(9,71,u),mix(15,47,u)],[mix(4,0,u),mix(1,-3,u),0],mix(43,36,u));
 }else if(t<32){
 u=(t-14)/18;for(const p of panels.filter(p=>p.type==='highway')){let i=p.i,delay=sm((u-.035*i)/.82),spread=sm(u*1.8);p.g.visible=true;pose(p.g,Math.sin(i*.82)*8*spread,-i*5.1,Math.cos(i*.78)*8*spread,i*.095+delay*(i-3)*.24,delay*(i%2?.17:-.12),delay*(i-3)*.052)}
 if(u<.48){orbit(mix(-.85,-.25,sm(u/.48)),mix(72,61,sm(u/.48)),mix(61,40,sm(u/.48)),[0,-15,0],35)}else{let v=sm((u-.48)/.52);view([mix(32,12,v),mix(8,1,v),mix(25,10,v)],[mix(-10,-7,v),-13,0],46)}
 }else if(t<49){
 u=(t-32)/17;shaft.visible=true;pose(shaft,0,0,0,0);for(let i=0;i<shaft.children.length;i++){let g=shaft.children[i],q=sm((u-.015*i)/.75);g.rotation.y=(i%2?1:-1)*q*.17;g.position.x=Math.sin(i*.8)*q*.9;g.position.z=Math.cos(i*.8)*q*.9}
 const g=panels[5].g;g.visible=true;pose(g,0,4,0,Math.PI*.5);
 view([mix(4,.8,sm(u)),mix(28,-19,sm(u)),mix(7,1.4,sm(u))],[0,mix(-14,-38,u),0],mix(52,69,sm(u)));
 key.intensity=2.55;rim.intensity=1.8;
 }else if(t<68){
 u=(t-49)/19;for(const p of panels.filter(p=>p.type==='ring')){let i=p.i,q=sm((u-i*.06)/.78);p.g.visible=true;pose(p.g,0,(i-1.5)*8.5,0,i*.69+q*(i%2?-.82:.89),.10+q*(i%2?.29:-.25),q*(i-1.5)*.11)}
 for(let i=0;i<3;i++){let g=panels[i].g;g.visible=true;pose(g,Math.sin(i*TAU/3+u*.9)*37,-12+i*3,Math.cos(i*TAU/3+u*.9)*37,i*TAU/3+u*.9,.18)}
 if(u<.56){orbit(mix(.2,1.5,sm(u/.56)),mix(72,62,sm(u/.56)),mix(52,31,sm(u/.56)),[0,0,0],40)}else{let v=sm((u-.56)/.44);orbit(mix(1.9,3.1,v),mix(31,24,v),mix(9,4,v),[0,0,0],54)}
 }else if(t<83){
 u=(t-68)/15;for(const p of panels.filter(p=>p.type==='city')){let i=p.i,q=sm((u-i*.055)/.76),a=(i-2)*.20*(1-q);p.g.visible=true;pose(p.g,(i-2)*mix(24,7,q),(i-2)*mix(-14,-20,q),Math.sin(i*1.1)*mix(15,1.4,q),i*.19*(1-q),a,-.16*(i-2)*(1-q))}
 orbit(mix(2.3,3.20,sm(u)),mix(110,128,sm(u)),mix(32,45,sm(u)),[0,0,0],48);
 }else{
 u=(t-83)/7;let g=panels[0].g;g.visible=true;pose(g,0,0,0,0);view([mix(-2,0,u),mix(30,94,sm(u)),mix(5,.01,u)],[0,0,0],35);
 }
 R.render(scene,cam);
 return t;
}
function size(w,h){R.setSize(w,h,false)}
return {draw,size,dispose:()=>R.dispose()};
}
