import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
const out='batch-output',tmp='batch-input',runtime='batch-render/runtime';
await fs.mkdir(out,{recursive:true});await fs.mkdir(tmp,{recursive:true});
await fs.cp('structural-drift/v20',runtime,{recursive:true});
let renderSource=await fs.readFile(runtime+'/render.js','utf8');
for(const [a,b] of [["uniform vec2 uOrbitPan;","uniform vec2 uOrbitPan;\nuniform float uBatchMask;"],["collageColor=vec4(aColor.rgb*uCoverageTone*mix(.93,1.0,h.z),","collageColor=vec4(mix(aColor.rgb*uCoverageTone*mix(.93,1.0,h.z),vec3(0.),uBatchMask),"],["collageColor=vec4(architecturalColor,","collageColor=vec4(mix(architecturalColor,vec3(sdMacro),uBatchMask),"]]){if(!renderSource.includes(a))throw Error('Mask hook not found');renderSource=renderSource.replace(a,b);}
await fs.writeFile(runtime+'/render.js',renderSource);
await fs.appendFile(runtime+'/engine.js',"\nwindow.sdBatch={async render(config,nextSeed,atTime){\n if(!ready||loading||regrouping)throw Error('Not ready');\n playing=false;state.error=null;\n for(const [k,value] of Object.entries(config)){const el=$(k);if(!el)throw Error('Missing '+k);el.value=String(value);el.dispatchEvent(new Event('input'));}\n resetCamera();seed=nextSeed;time=atTime;mutation=0;qualityPending=false;await regroupMaterial();\n if(state.error)throw Error(state.error);playing=false;time=atTime;\n const maskUniform=gl.getUniformLocation(program,'uBatchMask');if(maskUniform===null)throw Error('Macro visibility mask missing');\n gl.useProgram(program);gl.uniform1f(maskUniform,0);frame();gl.finish();if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');\n const out=document.createElement('canvas');out.width=canvas.width;out.height=canvas.height;const ctx=out.getContext('2d',{alpha:false});ctx.fillStyle='#000';ctx.fillRect(0,0,out.width,out.height);ctx.filter=grade();ctx.drawImage(canvas,0,0);\n const png=out.toDataURL('image/png').split(',')[1];\n // Same geometry, same blending, actual foreground alpha. White = reserved macro contribution.\n gl.uniform1f(maskUniform,1);frame();gl.finish();\n const m=document.createElement('canvas');m.width=160;m.height=106;const mc=m.getContext('2d',{alpha:false});mc.drawImage(canvas,0,0,160,106);const px=mc.getImageData(0,0,160,106).data;\n let occupied=0,mean=0;for(let i=0;i<px.length;i+=4){occupied+=+(px[i]>=100);mean+=px[i]/255;}\n const macroCoverage=occupied/(px.length/4),macroContribution=mean/(px.length/4);\n gl.uniform1f(maskUniform,0);dirty=true;\n return {png,metadata:{seed,time,macroCoverage,macroContribution,controls:Object.fromEntries([...document.querySelectorAll('input[type=range],select')].map(e=>[e.id,e.value])),state:{...state}}};\n}};");
const shard=Number(process.env.SHARD||0);
const sceneShards=[
 [['train','https://huggingface.co/cakewalk/splat-data/resolve/main/train.splat'],['garden','https://huggingface.co/cakewalk/splat-data/resolve/main/garden.splat'],['playroom','https://huggingface.co/datasets/Voxel51/gaussian_splatting/resolve/main/FO_dataset/playroom/point_cloud/iteration_30000/point_cloud.ply'],['museum','https://huggingface.co/datasets/Carsamba/gaussian-splats/resolve/main/museum1.splat']],
 [['truck','https://huggingface.co/cakewalk/splat-data/resolve/main/truck.splat'],['bicycle','https://huggingface.co/cakewalk/splat-data/resolve/main/bicycle.splat'],['drjohnson','https://huggingface.co/datasets/Voxel51/gaussian_splatting/resolve/main/FO_dataset/drjohnson/point_cloud/iteration_30000/point_cloud.ply'],['room','https://huggingface.co/datasets/Carsamba/gaussian-splats/resolve/main/room_cleaned_slightly.splat']],
 [['treehill','https://huggingface.co/cakewalk/splat-data/resolve/main/treehill.splat'],['stump','https://huggingface.co/cakewalk/splat-data/resolve/main/stump.splat'],['living-room','https://huggingface.co/cakewalk/splat-data/resolve/main/room.splat'],['corner','https://huggingface.co/datasets/Harrywang203018/3dgs-plys/resolve/main/corner.ply'],['iphone-room','https://huggingface.co/datasets/Carsamba/gaussian-splats/resolve/main/iPhone_room_120.splat']]
];
const scenes=sceneShards[shard],padilla=[['plant'],['academic_tarot_cards'],['textile_ball']][shard],objects=[];
const sources=[],results=[],logs=[];
const note=s=>{console.log(s);logs.push(s)};
async function persist(){for(const [name,obj] of Object.entries({sources,manifest:results,log:logs}))await fs.writeFile(out+'/'+name+'.json',JSON.stringify(obj,null,2));}
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});

async function valid(file){const f=await fs.open(file,'r');try{const b=Buffer.alloc(65536);await f.read(b,0,b.length,0);const h=b.toString('ascii').split('end_header')[0];return h.startsWith('ply')&&h.includes('binary_little_endian')&&['f_dc_0','scale_0','rot_0','opacity'].every(x=>h.includes('property float '+x));}finally{await f.close();}}
async function convert(file,name){const dest=tmp+'/'+name+'-normalized.ply';if(file.endsWith('.ply')&&await valid(file)){if(file!==dest)await fs.copyFile(file,dest);return dest}execFileSync('npx',['--no-install','splat-transform',file,dest],{timeout:240000,stdio:'inherit'});if(!await valid(dest))throw Error('Not standard Gaussian PLY');return dest;}
async function get(url,file){execFileSync('curl',['-fL','--retry','1','--max-time','180','-o',file,url],{timeout:220000,stdio:'inherit'});if((await fs.stat(file)).size<1024)throw Error('Pointer or empty file');return file;}
async function add(fn){try{const s=await fn();sources.push(s);note('SOURCE READY '+s.name)}catch(e){note('SOURCE FAILED '+e.message)}await persist()}
// Direct binary files avoid the failed download-dialog automation.
for(const [name,url] of scenes)await add(async()=>{
 const ext=path.extname(url),file=tmp+'/'+name+'-download'+ext;
 return {name,url,author:url.includes('cakewalk')?'Dataset mirror: cakewalk; original capture credits Mip-NeRF 360 / Tanks and Temples as applicable':url.includes('Carsamba')?'Dataset mirror: Carsamba':'Dataset mirror: '+url.split('/')[4],license:'Research/test use only pending verification of original capture rights',kind:'scene',file:await convert(await get(url,file),name)};
});
for(const name of padilla)await add(async()=>{const url='https://raw.githubusercontent.com/marcelpadilla/splats/main/data/'+name+'/'+name+'.splat';return {name,url,author:'Marcel Padilla',license:'CC BY 4.0',kind:'captured object',file:await convert(await get(url,tmp+'/'+name+'.splat'),name)}});
for(const name of objects)await add(async()=>{const url='https://media.githubusercontent.com/media/raymondyfei/SharedTestModels/main/'+name+'.ply';return {name,url,author:'SharedTestModels contributors',license:'CC0 1.0',kind:'object splat',file:await convert(await get(url,tmp+'/'+name+'.ply'),name)}});
if(!sources.length){await browser.close();throw Error('No new sources downloaded');}
const recipes=[
 ['monolithic',14,7,8,16000,.20,.56,3,2.7,1.6,.99,.06,.22,1,1.20,.42,.40,.66,2,1.10],
 ['broken-architecture',13,8,14,5400,.38,.42,5,2.2,1.7,.96,.17,.38,0,1.10,.40,.48,.55,4,.91],
 ['huge-crop',3,7,10,22000,.25,.58,3,2.6,1.4,.99,.04,.21,1,1.15,.44,.38,.72,2,1.20],
 ['diagonal-plates',9,8,12,7000,.42,.48,5,2.3,1.8,.96,.14,.45,1,1.13,.42,.46,.58,4,.98],
 ['split-territories',10,8,16,4500,.36,.36,6,2.0,1.5,.94,.25,.46,5,1.08,.38,.52,.50,5,.82],
 ['intersecting-planes',16,9,14,5500,.45,.45,5,2.1,1.6,.96,.18,.30,3,1.14,.42,.42,.62,3,1.04],
 ['macro-collision',15,8,18,3500,.74,.42,6,2.1,1.8,.93,.25,.62,5,1.09,.40,.48,.47,5,.90],
 ['ruined-perspectives',18,8,9,13000,.27,.55,4,2.5,1.65,.98,.09,.36,1,1.19,.43,.43,.64,3,1.13]
];
const keys=['world','materialMode','grid','materialMembers','merge','heroScale','anchorCount','intactScale','size','structure','abstraction','rotation','artStyle','footprint','splatLimit','streakControl','macroReserve','macroCount','macroScale'];
const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>note('PAGE ERROR '+e.message));page.on('console',m=>{if(m.type()==='error')note('BROWSER ERROR '+m.text().slice(0,500));});
let seq=shard*1000;
async function renderSet(items,indices){
 try{await page.goto('http://127.0.0.1:8765/'+runtime+'/',{waitUntil:'load'});await page.waitForFunction(()=>!!window.sdBatch);
 await page.evaluate(()=>{for(const [id,value] of Object.entries({quality:'900000',resolution:'1800',aspect:'3:2'})){const el=document.getElementById(id);if(!el)throw Error('Missing batch control '+id);el.value=value;if(el.value!==value)throw Error('Invalid batch option '+id+'='+value);el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'));}});await page.locator('#file').setInputFiles(items.map(s=>s.file));await page.waitForFunction(()=>window.structuralDriftState?.ready||window.structuralDriftState?.error,null,{timeout:180000});const state=await page.evaluate(()=>window.structuralDriftState);if(state.error||!state.ready)throw Error(state.error||'Load failed');note('LOADED '+items.map(s=>s.name).join('+')+' · '+state.count+' Gaussians');
 await page.evaluate(()=>{const p=document.querySelector('#play');if(p.textContent.trim()==='Pause')p.click()});
 }catch(e){note('LOAD FAILED '+items.map(s=>s.name).join('+')+' '+e.message);await persist();return}
 for(const i of indices){const [family,...r]=recipes[i],config={coverage:.98,materialVisibility:.78,blurAmount:.13,blurVariation:.72,heroBlur:.10,debrisBlur:.55,blurShield:.97,clarityBias:.92,sharpness:.98,densitySupport:.83,pointVariation:.74,architectureBias:.90,coverageTone:1,opacity:1,smear:.025,stretch:.12,locality:.85,diversity:.8,crossFusion:0,...Object.fromEntries(keys.map((k,j)=>[k,r[j]]))};if(items.length>1){config.materialMode=8;config.crossFusion=.38+(i%3)*.22;config.macroReserve=Math.max(.55,config.macroReserve);}
 const seed=100003+seq*7919,atTime=18+(seq*19)%83,title=String(++seq).padStart(3,'0')+'_'+items.map(s=>s.name).join('+')+'_'+family;
 try{const v=await page.evaluate(async ({config,seed,atTime})=>window.sdBatch.render(config,seed,atTime),{config,seed,atTime});const png=Buffer.from(v.png,'base64');if(png.length<30000)throw Error('Suspiciously empty render');if(!Number.isFinite(v.metadata.macroCoverage)||v.metadata.macroCoverage<.18){note('LOW MACRO COVERAGE '+title+' '+v.metadata.macroCoverage);}await fs.writeFile(out+'/'+title+'.png',png);results.push({file:title+'.png',family,sources:items.map(({file,...s})=>s),...v.metadata});note('RENDERED '+title);}catch(e){note('RENDER FAILED '+title+' '+e.message)}await persist();}
}
// Prioritise spatial scenes, use objects only in hybrid compositions.
const viable=[];
for(const s of sources.filter(s=>s.kind==='scene')){const before=results.length;await renderSet([s],[3,2]);if(results.length>before)viable.push(s);}
if(!viable.length){await browser.close();await persist();throw Error('All scene smoke renders failed');}
for(const s of viable)await renderSet([s],[0,1,4,5,6,7]);
const extras=sources.filter(s=>s.kind!=='scene');
for(let i=0;i<viable.length;i++){const a=viable[i],b=viable[(i+1)%viable.length],extra=extras[i%Math.max(1,extras.length)];const items=[...new Set([a,b,extra].filter(Boolean))];if(items.length>1)await renderSet(items,[0,3,5,7]);}
await browser.close();await persist();if(!results.length)throw Error('No rendered stills');
