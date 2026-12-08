import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';

const out='batch-output',tmp='batch-input',runtime='batch-render/runtime';
await fs.mkdir(out,{recursive:true});
await fs.mkdir(tmp,{recursive:true});

await fs.cp('structural-drift/v26',runtime,{recursive:true});
await fs.appendFile(runtime+'/engine.js',`
window.sdBatch={async render(config,nextSeed,atTime){
 if(!ready||loading||regrouping)throw Error("Not ready");playing=false;state.error=null;
 for(const [k,value] of Object.entries(config)){const el=$(k);if(!el)throw Error("Missing control "+k);el.value=String(value);el.dispatchEvent(new Event("input"));el.dispatchEvent(new Event("change"));}
 resetCamera();seed=nextSeed;time=atTime;mutation=0;qualityPending=false;
 await regroupMaterial();if(state.error)throw Error(state.error);playing=false;time=atTime;frame();gl.finish();if(gl.getError()!==gl.NO_ERROR)throw Error("WebGL error");
 const out=document.createElement("canvas");out.width=canvas.width;out.height=canvas.height;const ctx=out.getContext("2d",{alpha:false});ctx.fillStyle="#000";ctx.fillRect(0,0,out.width,out.height);ctx.filter=grade();ctx.drawImage(canvas,0,0);
 const dataUrl=out.toDataURL("image/webp",.88);if(!dataUrl.startsWith("data:image/webp"))throw Error("WebP encoding unavailable");return {webp:dataUrl.split(",")[1],metadata:{seed,time,controls:Object.fromEntries([...document.querySelectorAll("input[type=range],select")].map(e=>[e.id,e.value])),state:{...state}}};
}};
`);
const metBase='https://huggingface.co/datasets/cfahlgren1/met-splats-ply/resolve/main/splats32k/';
const funesBase='https://huggingface.co/datasets/FUNESWORLD/3dgs-cultural-heritage/resolve/main/scenes/';
const cake='https://huggingface.co/cakewalk/splat-data/resolve/main/';
const assetDefs={
 pompeii:{name:'pompeii',url:funesBase+'pompeii.sog',author:'FUNES.WORLD Cultural Heritage Team',license:'CC BY-NC 4.0 — non-commercial only',kind:'3DGS heritage environment',record:'https://funes.world/apps/pompeii'},
 ani:{name:'ani-ruins',url:funesBase+'ani.sog',author:'FUNES.WORLD Cultural Heritage Team',license:'CC BY-NC 4.0 — non-commercial only',kind:'3DGS heritage environment',record:'https://funes.world/apps/ani'},
 xiaoxitian:{name:'xiaoxitian-hanging-sculptures',url:funesBase+'the-hanging-sculptures-of-the-xiaoxitian.sog',author:'FUNES.WORLD Cultural Heritage Team',license:'CC BY-NC 4.0 — non-commercial only',kind:'3DGS heritage environment',record:'https://funes.world/apps/the-hanging-sculptures-of-the-xiaoxitian'},
 vanCastle:{name:'van-castle',url:funesBase+'van-castle.sog',author:'FUNES.WORLD Cultural Heritage Team',license:'CC BY-NC 4.0 — non-commercial only',kind:'3DGS heritage environment',record:'https://funes.world/apps/van-castle'},
 caracalla:{name:'caracalla-marble-head',url:metBase+'253592.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/253592',note:'32,768 Gaussians; unseen backside is inferred, not scanned'},
 columnKrater:{name:'attic-column-krater',url:metBase+'253349.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/253349',note:'32,768 Gaussians; unseen backside is inferred, not scanned'},
 philosopher:{name:'philosopher-lamp-stand',url:metBase+'248466.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/248466'},
 lionHelmet:{name:'lion-head-sallet',url:metBase+'22860.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/22860'},
 japaneseArmour:{name:'japanese-gusoku-armour',url:metBase+'22521.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/22521'},
 henryShield:{name:'henry-ii-shield',url:metBase+'23948.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/23948'},
 victory:{name:'victory-sculpture',url:metBase+'12019.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/12019'},
 oldWoman:{name:'old-woman-marble-statue',url:metBase+'248132.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/248132'},
 armchair:{name:'spindle-back-armchair',url:metBase+'200.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/200'},
 lubaStool:{name:'luba-royal-stool',url:metBase+'314034.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/314034'},
 kouros:{name:'kouros-marble-statue',url:metBase+'253370.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/253370'},
 augustus:{name:'augustus-marble-head',url:metBase+'247993.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/247993'},
 bronzeBoy:{name:'bronze-aristocratic-boy',url:metBase+'248891.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/248891'},
 amphora:{name:'terracotta-neck-amphora',url:metBase+'250551.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/250551'},
 bellKrater:{name:'terracotta-bell-krater',url:metBase+'252973.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/252973'},
 censer:{name:'xantil-ceramic-censer',url:metBase+'309861.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/309861'},
 ewer:{name:'burghley-ewer',url:metBase+'199404.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/199404'},
 eyeIdol:{name:'eye-idol',url:metBase+'324155.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/324155'},
 beaker:{name:'electrum-beaker-birds',url:metBase+'327427.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/327427'},
 oinochoe:{name:'terracotta-oinochoe',url:metBase+'251935.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/251935'},
 burgonet:{name:'burgonet-helmet',url:metBase+'22634.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/22634'},
 armet:{name:'armet-helmet',url:metBase+'24686.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/24686'},
 caligula:{name:'caligula-marble-bust',url:metBase+'248851.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/248851'},
 ptolemaicHead:{name:'ptolemaic-marble-head',url:metBase+'257603.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/257603'},
 voluteKrater:{name:'terracotta-volute-krater',url:metBase+'247964.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/247964'},
 columnKrater2:{name:'south-italian-column-krater',url:metBase+'254649.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/254649'},
 seatedFemale:{name:'seated-female-sculpture',url:metBase+'327066.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/327066'},
 lionRelief:{name:'assyrian-lion-carving',url:metBase+'325562.ply',author:'cfahlgren1/met-splats-ply; The Met Open Access',license:'CC0 1.0',kind:'single-photo reconstructed museum object',record:'https://www.metmuseum.org/art/collection/search/325562'},
 train:{name:'train',url:cake+'train.splat',author:'Mip-NeRF 360 / cakewalk dataset mirror',license:'Original dataset licence not independently verified — research/testing only',kind:'captured environment'},
 garden:{name:'garden',url:cake+'garden.splat',author:'Mip-NeRF 360 / cakewalk dataset mirror',license:'Original dataset licence not independently verified — research/testing only',kind:'captured environment'},
 treehill:{name:'treehill',url:cake+'treehill.splat',author:'Mip-NeRF 360 / cakewalk dataset mirror',license:'Original dataset licence not independently verified — research/testing only',kind:'captured environment'},
 stump:{name:'stump',url:cake+'stump.splat',author:'Mip-NeRF 360 / cakewalk dataset mirror',license:'Original dataset licence not independently verified — research/testing only',kind:'captured environment'}
};


const shard=Number(process.env.SHARD||0);
let rng=(0x987c11+shard*10191)>>>0;
const rand=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng>>>0)/4294967296};
const range=(a,b)=>a+(b-a)*rand(),pick=a=>a[Math.floor(rand()*a.length)];
const shuffle=a=>{const b=[...a];for(let j=b.length-1;j>0;j--){const i=Math.floor(rand()*(j+1));[b[j],b[i]]=[b[i],b[j]];}return b;};
const objects=Object.keys(assetDefs).filter(k=>assetDefs[k].license==='CC0 1.0');
const environments=[['pompeii'],['ani'],['xiaoxitian'],['vanCastle'],[],[]][shard]||[];
const keys=[...environments,...shuffle(objects).slice(0,12)];
const groups=[{label:'mixed-source-pool',members:keys}];
const recipes=[
 ['monumental-fragments',1,19,7,[.40,.67],[.46,.76],[6,13],[5000,16000],[.12,.42],[.52,.85]],
 ['broad-painterly-sweeps',2,5,8,[.20,.45],[.22,.48],[12,28],[600,4500],[.85,1],[.82,1]],
 ['geological-strata',3,21,9,[.25,.54],[.23,.55],[10,23],[1200,6000],[.35,.75],[.48,.85]],
 ['chromatic-territories',4,17,2,[.09,.30],[.07,.27],[18,48],[120,1100],[.65,1],[.75,.96]],
 ['eroded-relics',5,18,8,[.25,.58],[.23,.5],[8,20],[1700,7500],[.68,1],[.72,.98]],
 ['tectonic-collisions',6,22,7,[.35,.68],[.38,.68],[6,17],[2800,12500],[.15,.55],[.4,.8]],
 ['micro-pigment',4,1,0,[.05,.16],[0,.08],[65,110],[14,75],[.5,.9],[.35,.72]],
 ['one-form-dissolving',5,3,7,[.55,.72],[.48,.78],[5,10],[6500,22000],[.65,.95],[.7,.96]],
 ['diagonal-painterly-fields',2,9,8,[.25,.46],[.15,.37],[14,36],[300,2400],[.93,1],[.8,1]]
];
const outSources=[],results=[],logs=[];
const note=s=>{console.log(s);logs.push(s);};
async function persist(){
 for(const [name,obj] of Object.entries({sources:outSources,manifest:results,log:logs}))await fs.writeFile(out+'/'+name+'.json',JSON.stringify(obj,null,2));
}
async function valid(file){
 const f=await fs.open(file,'r');
 try{const b=Buffer.alloc(65536);await f.read(b,0,b.length,0);const h=b.toString('ascii').split('end_header')[0];return h.startsWith('ply')&&h.includes('binary_little_endian')&&['f_dc_0','scale_0','rot_0','opacity'].every(x=>h.includes('property float '+x));}
 finally{await f.close();}
}
async function convert(file,name){
 const dest=tmp+'/'+name+'-normalized.ply';
 if(file.endsWith('.ply')&&await valid(file)){if(file!==dest)await fs.copyFile(file,dest);return dest;}
 execFileSync('npx',['--no-install','splat-transform',file,dest],{timeout:240000,stdio:'inherit'});
 if(!await valid(dest))throw Error('Not standard Gaussian PLY after conversion');
 return dest;
}
async function get(url,file){
 execFileSync('curl',['-fL','--retry','2','--max-time','180','-o',file,url],{timeout:220000,stdio:'inherit'});
 if((await fs.stat(file)).size<1024)throw Error('Pointer or empty file');
 return file;
}
const assetMap=new Map();
for(const key of [...new Set(groups.flatMap(g=>g.members))]){
 const def=assetDefs[key];
 if(!def){note('UNKNOWN SOURCE '+key);continue;}
 try{
  const ext=path.extname(new URL(def.url).pathname);
  const raw=await get(def.url,tmp+'/'+def.name+'-download'+ext);
  const file=await convert(raw,def.name);
  const item={...def,file};
  assetMap.set(key,item);outSources.push({...def});note('SOURCE READY '+def.name);
 }catch(e){note('SOURCE FAILED '+def.name+' '+e.message);}
 await persist();
}
if(!assetMap.size)throw Error('No sources downloaded successfully');


const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.on('pageerror',e=>note('PAGE ERROR '+e.message));page.on('console',m=>{if(m.type()==='error')note('BROWSER ERROR '+m.text().slice(0,500));});
let seq=shard*1000;const assets=[...assetMap.entries()],env=assets.filter(([k])=>environments.includes(k)),objs=assets.filter(([k])=>!environments.includes(k));
for(let g=0;g<4;g++){
 const mixed=shuffle(objs).slice(0,Math.min(objs.length,3+Math.floor(rand()*6)));
 const items=[...(g%2===0?env:[]),...mixed].map(x=>x[1]);if(items.length<2){note('Not enough sources for group '+g);continue;}const label='s'+shard+'-mix'+g;
 try{await page.goto('http://127.0.0.1:8765/'+runtime+'/',{waitUntil:'load'});await page.waitForFunction(()=>!!window.sdBatch);await page.evaluate(()=>{const el=document.getElementById('quality');el.value='900000';el.dispatchEvent(new Event('input'));});await page.locator('#file').setInputFiles(items.map(s=>s.file));await page.waitForFunction(()=>window.structuralDriftState?.ready||window.structuralDriftState?.error,null,{timeout:180000});const state=await page.evaluate(()=>window.structuralDriftState);if(state.error||!state.ready)throw Error(state.error||'Load failed');await page.evaluate(()=>{const p=document.querySelector('#play');if(p.textContent.trim()==='Pause')p.click()});note('LOADED '+label+' '+items.map(s=>s.name).join('+'));}
 catch(e){note('LOAD FAILED '+label+' '+e.message);await persist();continue;}
 for(const [name,f,world,material,hero,reserve,grid,members,brush,quiet] of shuffle(recipes)){
  const rr=a=>range(...a),seed=Math.floor(rand()*999999)+1,atTime=range(12,105);
  const config={quality:900000,resolution:1800,aspect:pick(['3:2','3:2','16:9','1:1','4:5','3:1']),compositionFamily:f,familyStrength:range(.76,1),brushScale:rr(brush),world,materialMode:material,heroScale:rr(hero),macroReserve:rr(reserve),macroCount:Math.round(range(2,6)),macroScale:range(.35,1.2),grid:Math.round(rr(grid)),materialMembers:Math.round(rr(members)),merge:range(.14,.84),crossFusion:range(.15,.9),locality:range(.4,1),separation:range(.05,.6),diversity:range(.45,1.4),structure:range(.62,1),hierarchy:range(.68,1),architectureBias:range(.45,.95),detailClarity:range(.82,1),regionalContrast:range(.78,1),quietRegions:rr(quiet),painterlyFlow:f===2?range(.88,1):range(.3,.88),colourCohesion:range(.18,.88),edgeDissolve:f===5?range(.85,1):range(.35,.85),fieldFill:range(.58,.88),sweepStrength:f===2?range(.78,1):range(.28,.84),excavationDepth:f===5?range(.68,.98):range(.18,.7),anchorPresence:f===1?range(.84,1):range(.38,.9),materialVariance:range(.62,1),colourSeparation:range(.24,.92),opacityHierarchy:range(.6,.95),heroOpacity:1,mediumOpacity:range(.58,.94),fineOpacity:range(.45,.85),coverage:range(.93,1),negativeSpace:range(.01,.06),materialVisibility:range(.68,1),worldContrast:range(.55,.98),direction:range(-180,180),rotation:range(.08,.8),seedStyle:rand(),blurAmount:range(.06,.4),heroBlur:range(.01,.12),debrisBlur:range(.25,.8),blurShield:range(.86,1),footprint:range(.65,1.05),splatLimit:range(.18,.48),streakControl:range(.35,.85),densitySupport:range(.65,.95),pointVariation:range(.12,.65),contrast:range(.94,1.26),brightness:range(.92,1.12),saturation:range(.78,1.35),grade:pick([0,0,0,1,2,3,4]),size:range(.72,1.5),smear:range(.02,.22),stretch:range(.08,.55),abstraction:range(.1,.88)};
  const title=String(++seq).padStart(4,'0')+'_'+label+'_'+name;
  try{const v=await page.evaluate(async ({config,seed,atTime})=>window.sdBatch.render(config,seed,atTime),{config,seed,atTime});const webp=Buffer.from(v.webp,'base64');if(webp.length<12000)throw Error('Suspiciously empty render');await fs.writeFile(out+'/'+title+'.webp',webp);results.push({file:title+'.webp',label,recipe:name,family:f,sources:items.map(({file,...s})=>s),...v.metadata});note('RENDERED '+title);}
  catch(e){note('RENDER FAILED '+title+' '+e.message);}await persist();
 }
}
await browser.close();await persist();if(!results.length)throw Error('No rendered stills');
