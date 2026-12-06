import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
const out='batch-output',tmp='batch-input',runtime='batch-render/runtime';
await fs.mkdir(out,{recursive:true});await fs.mkdir(tmp,{recursive:true});
await fs.cp('structural-drift/v19',runtime,{recursive:true});await fs.appendFile(runtime+'/engine.js',"\nwindow.sdBatch={async render(config,nextSeed,atTime){\n if(!ready||loading||regrouping)throw Error('Not ready');\n playing=false;state.error=null;\n for(const [k,value] of Object.entries(config)){const el=$(k);if(!el)throw Error('Missing '+k);el.value=String(value);el.dispatchEvent(new Event('input'));}\n resetCamera();seed=nextSeed;time=atTime;mutation=0;qualityPending=false;await regroupMaterial();\n if(state.error)throw Error(state.error);playing=false;time=atTime;frame();gl.finish();\n if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');\n const out=document.createElement('canvas');out.width=canvas.width;out.height=canvas.height;const ctx=out.getContext('2d',{alpha:false});ctx.fillStyle='#000';ctx.fillRect(0,0,out.width,out.height);ctx.filter=grade();ctx.drawImage(canvas,0,0);\n return {png:out.toDataURL('image/png').split(',')[1],metadata:{seed,time,controls:Object.fromEntries([...document.querySelectorAll('input[type=range],select')].map(e=>[e.id,e.value])),state:{...state}}};\n}};");
const scenes=[['pantheon','dac6e508','artfletch'],['topsham','e49fcd4e','nbvs'],['enger-tower','a6595e39'],['apartment','e0c6defe'],['grocery','ef96e1e6','transkatgirl'],['a-room','3e754ea2'],['summer-evening','da5e322a'],['straat','21918a3e','catokersten'],['fish-quay','1f699eb8']];
const padilla=['plant','textile_ball','academic_tarot_cards'];
const objects=['seashell','scarf','adobe_backpack','sparkling_water','a_cute_cat_float32'];
const sources=[],results=[],logs=[];
const note=s=>{console.log(s);logs.push(s)};
async function persist(){for(const [name,obj] of Object.entries({sources,manifest:results,log:logs}))await fs.writeFile(out+'/'+name+'.json',JSON.stringify(obj,null,2));}
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const dl=await browser.newContext({acceptDownloads:true});
async function valid(file){const f=await fs.open(file,'r');try{const b=Buffer.alloc(65536);await f.read(b,0,b.length,0);const h=b.toString('ascii').split('end_header')[0];return h.startsWith('ply')&&h.includes('binary_little_endian')&&['f_dc_0','scale_0','rot_0','opacity'].every(x=>h.includes('property float '+x));}finally{await f.close();}}
async function convert(file,name){const dest=tmp+'/'+name+'.ply';if(file.endsWith('.ply')&&await valid(file)){if(file!==dest)await fs.copyFile(file,dest);return dest}execFileSync('npx',['--no-install','splat-transform',file,dest],{timeout:180000,stdio:'inherit'});if(!await valid(dest))throw Error('Not standard Gaussian PLY');return dest;}
async function get(url,file){execFileSync('curl',['-fL','--retry','1','--max-time','100','-o',file,url],{timeout:140000,stdio:'inherit'});if((await fs.stat(file)).size<1024)throw Error('Pointer or empty file');return file;}
async function add(fn){try{const s=await fn();sources.push(s);note('SOURCE READY '+s.name)}catch(e){note('SOURCE FAILED '+e.message)}await persist()}
for(const [name,id,knownAuthor] of scenes){if(sources.length>=8)break;await add(async()=>{
 const page=await dl.newPage(),url='https://superspl.at/scene/'+id;
 try{await page.goto(url,{waitUntil:'domcontentloaded',timeout:35000});const btn=page.getByRole('button',{name:/^download/i}).first();await btn.waitFor({timeout:15000});const event=page.waitForEvent('download',{timeout:65000}).catch(()=>null);await btn.click();
 const ply=page.getByRole('button',{name:/ply/i}).first(),original=page.getByRole('button',{name:/source file|download source|original file/i}).first();await page.waitForTimeout(400);
 if(await ply.isVisible().catch(()=>false))await ply.click();else if(await original.isVisible().catch(()=>false))await original.click();else{const link=page.getByRole('link',{name:/download.*ply|^ply/i}).first();if(await link.isVisible().catch(()=>false))await link.click()}
 const d=await event;if(!d)throw Error('No public download for '+name);const ext=path.extname(d.suggestedFilename()).toLowerCase();if(!['.ply','.sog','.splat','.spz','.ksplat'].includes(ext))throw Error('Unsupported '+ext);
 const file=tmp+'/'+name+'-download'+ext;await d.saveAs(file);const author=knownAuthor||await page.locator('a[href*="/user"]').first().innerText().catch(()=>null);if(!author)throw Error('Unknown author');
 return {name,url,author,license:'CC BY 4.0',kind:name==='apartment'?'virtual scene':'scene',file:await convert(file,name)};
 }finally{await page.close()}
});}
for(const name of padilla)await add(async()=>{const url='https://raw.githubusercontent.com/marcelpadilla/splats/main/data/'+name+'/'+name+'.splat';return {name,url,author:'Marcel Padilla',license:'CC BY 4.0',kind:'captured object',file:await convert(await get(url,tmp+'/'+name+'.splat'),name)}});
for(const name of objects)await add(async()=>{const url='https://media.githubusercontent.com/media/raymondyfei/SharedTestModels/main/'+name+'.ply';return {name,url,author:'SharedTestModels contributors',license:'CC0 1.0',kind:'object splat',file:await convert(await get(url,tmp+'/'+name+'.ply'),name)}});
await dl.close();if(!sources.length){await browser.close();throw Error('No new sources downloaded');}
const recipes=[
 ['monuments',14,7,10,13000,.38,.56,3,2.3,1.45,.99,.08,.25,1,1.03,.26,.76],
 ['fractured-city',13,8,20,2600,.37,.28,7,1.6,1.5,.94,.22,.43,0,.98,.28,.66],
 ['micro-mosaic',1,0,96,18,.02,.06,2,1.2,1.45,.58,.12,.55,1,.84,.18,.85],
 ['diagonal-plates',9,8,12,5300,.42,.38,5,2.2,1.8,.95,.18,.45,1,1.06,.3,.75],
 ['colour-collision',17,3,30,190,.84,.22,8,1.4,1.45,.58,.48,.66,5,.99,.24,.65],
 ['strata',5,9,24,1400,.54,.17,4,1.6,1.35,.8,.31,.3,3,.92,.27,.72],
 ['avalanche',15,2,16,750,.93,.37,8,1.8,2,.62,.41,.62,5,1.1,.32,.6],
 ['ruined-perspectives',18,8,9,9000,.27,.49,4,2.4,1.65,.98,.1,.38,1,1.05,.28,.76]
];
const keys=['world','materialMode','grid','materialMembers','merge','heroScale','anchorCount','intactScale','size','structure','abstraction','rotation','artStyle','footprint','splatLimit','streakControl'];
const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>note('PAGE ERROR '+e.message));
let seq=0;
async function renderSet(items,indices){
 try{await page.goto('http://127.0.0.1:8765/'+runtime+'/',{waitUntil:'load'});await page.waitForFunction(()=>!!window.sdBatch);
 await page.selectOption('#quality','300000');await page.selectOption('#resolution','1800');await page.selectOption('#aspect','3:2');await page.locator('#file').setInputFiles(items.map(s=>s.file));await page.waitForFunction(()=>window.structuralDriftState?.ready||window.structuralDriftState?.error,null,{timeout:180000});const state=await page.evaluate(()=>window.structuralDriftState);if(state.error||!state.ready)throw Error(state.error||'Load failed');
 await page.evaluate(()=>{const p=document.querySelector('#play');if(p.textContent.trim()==='Pause')p.click()});
 }catch(e){note('LOAD FAILED '+items.map(s=>s.name).join('+')+' '+e.message);await persist();return}
 for(const i of indices){const [family,...r]=recipes[i],config={coverage:.98,materialVisibility:.94,blurAmount:.20,blurVariation:.72,heroBlur:.10,debrisBlur:.55,blurShield:.97,clarityBias:.92,sharpness:.98,densitySupport:.94,pointVariation:.74,architectureBias:.90,coverageTone:1,opacity:1,smear:.025,stretch:.12,locality:.85,diversity:.8,crossFusion:0,...Object.fromEntries(keys.map((k,j)=>[k,r[j]]))};if(items.length>1){config.materialMode=i%2===0?8:2;config.crossFusion=.68+(i%3)*.15;}
 const seed=100003+seq*7919,atTime=18+(seq*19)%83,title=String(++seq).padStart(3,'0')+'_'+items.map(s=>s.name).join('+')+'_'+family;
 try{const v=await page.evaluate(async ({config,seed,atTime})=>window.sdBatch.render(config,seed,atTime),{config,seed,atTime});const png=Buffer.from(v.png,'base64');if(png.length<30000)throw Error('Suspiciously empty render');await fs.writeFile(out+'/'+title+'.png',png);results.push({file:title+'.png',family,sources:items.map(({file,...s})=>s),...v.metadata});note('RENDERED '+title);}catch(e){note('RENDER FAILED '+title+' '+e.message)}await persist();}
}
for(const s of sources)await renderSet([s],[0,1,2,3,4,5,6,7]);
const scenePool=sources.filter(s=>s.kind==='scene'||s.kind==='virtual scene'),pool=scenePool.length?scenePool:sources;
if(sources.length>1)for(let i=0;i<6;i++){const items=[...new Set([pool[i%pool.length],sources[(i*3+1)%sources.length],sources[(i*5+2)%sources.length]])];if(items.length>1)await renderSet(items,[1,3,4,6]);}
await browser.close();await persist();if(!results.length)throw Error('No rendered stills');
