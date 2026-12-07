import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';

const out='batch-output',tmp='batch-input',runtime='batch-render/runtime';
await fs.mkdir(out,{recursive:true});
await fs.mkdir(tmp,{recursive:true});
await fs.cp('structural-drift/v20',runtime,{recursive:true});

// The old worker removed 23% of the source into a full-frame, soft underlay.
// Keep every source Gaussian in the foreground collage instead.
const workerPath=runtime+'/regroup-worker.js';
let worker=await fs.readFile(workerPath,'utf8');
const splitHook='if(data){const split=splitSource(data,options.seed);source=split.remaining;coverage=split.coverage;}';
if(!worker.includes(splitHook))throw Error('Source-underlay split hook not found');
worker=worker.replace(splitHook,'if(data){source=data;coverage=null;}');
await fs.writeFile(workerPath,worker);

let renderSource=await fs.readFile(runtime+'/render.js','utf8');
for(const [a,b] of [
 ['uniform vec2 uOrbitPan;','uniform vec2 uOrbitPan;\nuniform float uBatchMask;'],
 ['collageColor=vec4(aColor.rgb*uCoverageTone*mix(.93,1.0,h.z),','collageColor=vec4(mix(aColor.rgb*uCoverageTone*mix(.93,1.0,h.z),vec3(0.),uBatchMask),'],
 ['collageColor=vec4(architecturalColor,','collageColor=vec4(mix(architecturalColor,vec3(sdMacro),uBatchMask),']
]){
 if(!renderSource.includes(a))throw Error('Macro-screening shader hook not found: '+a);
 renderSource=renderSource.replace(a,b);
}
await fs.writeFile(runtime+'/render.js',renderSource);

const api=[
'window.sdBatch={async render(config,nextSeed,atTime){',
' if(!ready||loading||regrouping)throw Error("Not ready");',
' playing=false;state.error=null;',
' for(const [k,value] of Object.entries(config)){const el=$(k);if(!el)throw Error("Missing control "+k);el.value=String(value);el.dispatchEvent(new Event("input"));el.dispatchEvent(new Event("change"));}',
' resetCamera();seed=nextSeed;time=atTime;mutation=0;qualityPending=false;',
' await regroupMaterial();if(state.error)throw Error(state.error);playing=false;time=atTime;',
' const maskUniform=gl.getUniformLocation(program,"uBatchMask");if(maskUniform===null)throw Error("Macro visibility mask missing");',
' gl.useProgram(program);gl.uniform1f(maskUniform,0);frame();gl.finish();if(gl.getError()!==gl.NO_ERROR)throw Error("WebGL error");',
' const out=document.createElement("canvas");out.width=canvas.width;out.height=canvas.height;const ctx=out.getContext("2d",{alpha:false});ctx.fillStyle="#000";ctx.fillRect(0,0,out.width,out.height);ctx.filter=grade();ctx.drawImage(canvas,0,0);',
' const png=out.toDataURL("image/png").split(",")[1];',
' gl.uniform1f(maskUniform,1);frame();gl.finish();',
' const m=document.createElement("canvas");m.width=160;m.height=106;const mc=m.getContext("2d",{alpha:false});mc.drawImage(canvas,0,0,160,106);const px=mc.getImageData(0,0,160,106).data;',
' let occupied=0,mean=0;for(let i=0;i<px.length;i+=4){occupied+=+(px[i]>=100);mean+=px[i]/255;}',
' gl.uniform1f(maskUniform,0);dirty=true;',
' return {png,metadata:{seed,time,macroCoverage:occupied/(px.length/4),macroContribution:mean/(px.length/4),controls:Object.fromEntries([...document.querySelectorAll("input[type=range],select")].map(e=>[e.id,e.value])),state:{...state}}};',
'}};'
].join('\n');
await fs.appendFile(runtime+'/engine.js','\n'+api+'\n');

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

const groupSets=[
 [
  {label:'pompeii-classical-forms',members:['pompeii','caracalla','columnKrater','philosopher']},
  {label:'ani-armour-relief',members:['ani','lionHelmet','japaneseArmour','henryShield']},
  {label:'bronze-stone-furniture',members:['victory','oldWoman','armchair','lubaStool']}
 ],
 [
  {label:'xiaoxitian-sculpture-forms',members:['xiaoxitian','kouros','augustus','bronzeBoy']},
  {label:'van-castle-vessels',members:['vanCastle','amphora','bellKrater','censer']},
  {label:'decorative-idols-and-ceramics',members:['ewer','eyeIdol','beaker','oinochoe']}
 ],
 [
  {label:'garden-train-organic-structures',members:['train','garden','treehill','stump']},
  {label:'armour-and-marble-forms',members:['burgonet','armet','caligula','ptolemaicHead']},
  {label:'terracotta-and-sculpture',members:['voluteKrater','columnKrater2','seatedFemale','lionRelief']}
 ]
];

const recipes=[
 {name:'monumental-plates',settings:{world:3,mode:16,scaleFamily:2,densityFamily:0,artStyle:1,negativeSpace:.035,anchorCount:3,heroScale:.64,macroReserve:.76,macroCount:3,macroScale:1.18,materialMode:7,grid:7,materialMembers:10500,merge:.36,locality:.98,separation:.18,diversity:.68,crossFusion:.18,hierarchy:.99,structure:.99,abstraction:.12,materialVisibility:.78,worldContrast:.92,territorySplit:.58,compositionBias:-.12,featureScale:3.2,macroContrast:1.45,spread:1.05,cohesion:.93,randomness:.9,extremes:.42,regions:.82,regionalScale:.88,motionDiversity:.78,compositionVariation:.82,scaleRange:.85,blurAmount:.035,blurVariation:.3,heroBlur:.015,debrisBlur:.18,blurShield:1,clarityBias:.99,footprint:.56,splatLimit:.13,streakControl:.94,densitySupport:.88,pointVariation:.55,detailClarity:.99,architectureBias:.99,coverage:.995}},
 {name:'diagonal-shattered',settings:{world:9,mode:19,scaleFamily:3,densityFamily:0,artStyle:3,negativeSpace:.055,anchorCount:5,heroScale:.5,macroReserve:.66,macroCount:4,macroScale:1.08,materialMode:8,grid:11,materialMembers:5600,merge:.52,locality:.9,separation:.32,diversity:.82,crossFusion:.38,hierarchy:.96,structure:.97,abstraction:.28,materialVisibility:.88,worldContrast:.88,territorySplit:.74,compositionBias:.22,featureScale:4.1,macroContrast:1.7,spread:1.2,cohesion:.88,randomness:1.2,extremes:.72,regions:.95,regionalScale:1.08,motionDiversity:1.05,compositionVariation:1.15,scaleRange:1.35,blurAmount:.055,blurVariation:.48,heroBlur:.025,debrisBlur:.26,blurShield:.99,clarityBias:.97,footprint:.62,splatLimit:.18,streakControl:.9,densitySupport:.86,pointVariation:.72,detailClarity:.98,architectureBias:.96,coverage:.99}},
 {name:'intersecting-planes',settings:{world:14,mode:28,scaleFamily:2,densityFamily:1,artStyle:1,negativeSpace:.06,anchorCount:4,heroScale:.56,macroReserve:.7,macroCount:4,macroScale:1.12,materialMode:9,grid:9,materialMembers:8200,merge:.42,locality:.96,separation:.22,diversity:.72,crossFusion:.28,hierarchy:.99,structure:.99,abstraction:.18,materialVisibility:.82,worldContrast:.9,territorySplit:.64,compositionBias:-.08,featureScale:3.6,macroContrast:1.6,spread:.92,cohesion:.95,randomness:.88,extremes:.5,regions:.72,regionalScale:1.02,motionDiversity:.86,compositionVariation:.9,scaleRange:.9,blurAmount:.03,blurVariation:.34,heroBlur:.01,debrisBlur:.2,blurShield:1,clarityBias:.99,footprint:.52,splatLimit:.12,streakControl:.96,densitySupport:.9,pointVariation:.58,detailClarity:1,architectureBias:1,coverage:.995}},
 {name:'ruined-perspectives',settings:{world:18,mode:21,scaleFamily:3,densityFamily:0,artStyle:3,negativeSpace:.08,anchorCount:5,heroScale:.57,macroReserve:.68,macroCount:5,macroScale:1.16,materialMode:8,grid:12,materialMembers:4800,merge:.6,locality:.84,separation:.38,diversity:.96,crossFusion:.58,hierarchy:.97,structure:.96,abstraction:.34,materialVisibility:.86,worldContrast:.94,territorySplit:.72,compositionBias:.16,featureScale:4.4,macroContrast:1.8,spread:1.22,cohesion:.84,randomness:1.32,extremes:.78,regions:1.02,regionalScale:1.18,motionDiversity:1.12,compositionVariation:1.25,scaleRange:1.5,blurAmount:.07,blurVariation:.56,heroBlur:.035,debrisBlur:.3,blurShield:.98,clarityBias:.95,footprint:.72,splatLimit:.22,streakControl:.86,densitySupport:.8,pointVariation:.8,detailClarity:.96,architectureBias:.95,coverage:.985}},
 {name:'geological-cross-section',settings:{world:10,mode:24,scaleFamily:2,densityFamily:0,artStyle:1,negativeSpace:.045,anchorCount:5,heroScale:.59,macroReserve:.74,macroCount:3,macroScale:1.19,materialMode:7,grid:7,materialMembers:11500,merge:.34,locality:.99,separation:.16,diversity:.62,crossFusion:.16,hierarchy:1,structure:1,abstraction:.15,materialVisibility:.8,worldContrast:.86,territorySplit:.52,compositionBias:-.22,featureScale:3.1,macroContrast:1.35,spread:1.08,cohesion:.96,randomness:.82,extremes:.34,regions:.76,regionalScale:.92,motionDiversity:.72,compositionVariation:.82,scaleRange:.75,blurAmount:.025,blurVariation:.25,heroBlur:.01,debrisBlur:.16,blurShield:1,clarityBias:1,footprint:.5,splatLimit:.1,streakControl:.97,densitySupport:.92,pointVariation:.48,detailClarity:1,architectureBias:1,coverage:.995}},
 {name:'fractured-city',settings:{world:13,mode:25,scaleFamily:2,densityFamily:1,artStyle:3,negativeSpace:.09,anchorCount:6,heroScale:.49,macroReserve:.64,macroCount:5,macroScale:1.08,materialMode:8,grid:13,materialMembers:4600,merge:.66,locality:.82,separation:.42,diversity:1.02,crossFusion:.68,hierarchy:.95,structure:.96,abstraction:.3,materialVisibility:.9,worldContrast:.92,territorySplit:.8,compositionBias:.28,featureScale:4.2,macroContrast:1.72,spread:1.3,cohesion:.82,randomness:1.35,extremes:.8,regions:1.08,regionalScale:1.2,motionDiversity:1.18,compositionVariation:1.3,scaleRange:1.55,blurAmount:.06,blurVariation:.52,heroBlur:.025,debrisBlur:.28,blurShield:.98,clarityBias:.96,footprint:.68,splatLimit:.2,streakControl:.88,densitySupport:.84,pointVariation:.76,detailClarity:.97,architectureBias:.96,coverage:.99}},
 {name:'corner-cascade',settings:{world:15,mode:26,scaleFamily:3,densityFamily:0,artStyle:1,negativeSpace:.035,anchorCount:3,heroScale:.66,macroReserve:.77,macroCount:3,macroScale:1.2,materialMode:7,grid:8,materialMembers:9800,merge:.32,locality:.98,separation:.18,diversity:.66,crossFusion:.22,hierarchy:1,structure:.99,abstraction:.2,materialVisibility:.82,worldContrast:.9,territorySplit:.66,compositionBias:.2,featureScale:3.8,macroContrast:1.52,spread:1.1,cohesion:.94,randomness:1.02,extremes:.6,regions:.88,regionalScale:1.08,motionDiversity:.92,compositionVariation:1.02,scaleRange:1.25,blurAmount:.04,blurVariation:.36,heroBlur:.015,debrisBlur:.2,blurShield:1,clarityBias:.99,footprint:.56,splatLimit:.14,streakControl:.94,densitySupport:.9,pointVariation:.6,detailClarity:.99,architectureBias:.99,coverage:.995}},
 {name:'spiral-fracture',settings:{world:16,mode:23,scaleFamily:2,densityFamily:1,artStyle:3,negativeSpace:.07,anchorCount:5,heroScale:.53,macroReserve:.67,macroCount:4,macroScale:1.1,materialMode:9,grid:10,materialMembers:6500,merge:.5,locality:.9,separation:.3,diversity:.88,crossFusion:.46,hierarchy:.97,structure:.97,abstraction:.29,materialVisibility:.88,worldContrast:.93,territorySplit:.7,compositionBias:-.18,featureScale:4.3,macroContrast:1.72,spread:1.16,cohesion:.86,randomness:1.24,extremes:.74,regions:.96,regionalScale:1.15,motionDiversity:1.1,compositionVariation:1.2,scaleRange:1.4,blurAmount:.06,blurVariation:.5,heroBlur:.03,debrisBlur:.28,blurShield:.99,clarityBias:.96,footprint:.66,splatLimit:.18,streakControl:.9,densitySupport:.84,pointVariation:.76,detailClarity:.97,architectureBias:.97,coverage:.99}},
 {name:'compression-nucleus',settings:{world:3,mode:20,scaleFamily:2,densityFamily:0,artStyle:1,negativeSpace:.025,anchorCount:2,heroScale:.7,macroReserve:.78,macroCount:2,macroScale:1.2,materialMode:7,grid:6,materialMembers:13000,merge:.38,locality:1,separation:.14,diversity:.6,crossFusion:.14,hierarchy:1,structure:1,abstraction:.1,materialVisibility:.75,worldContrast:.86,territorySplit:.46,compositionBias:0,featureScale:2.8,macroContrast:1.32,spread:.9,cohesion:.97,randomness:.75,extremes:.28,regions:.65,regionalScale:.82,motionDiversity:.68,compositionVariation:.74,scaleRange:.62,blurAmount:.02,blurVariation:.22,heroBlur:.008,debrisBlur:.14,blurShield:1,clarityBias:1,footprint:.46,splatLimit:.08,streakControl:.98,densitySupport:.94,pointVariation:.45,detailClarity:1,architectureBias:1,coverage:1}},
 {name:'peripheral-structures',settings:{world:13,mode:21,scaleFamily:3,densityFamily:0,artStyle:3,negativeSpace:.065,anchorCount:5,heroScale:.58,macroReserve:.69,macroCount:5,macroScale:1.15,materialMode:8,grid:12,materialMembers:5200,merge:.58,locality:.86,separation:.36,diversity:.94,crossFusion:.56,hierarchy:.97,structure:.97,abstraction:.31,materialVisibility:.88,worldContrast:.94,territorySplit:.76,compositionBias:.3,featureScale:4.5,macroContrast:1.82,spread:1.28,cohesion:.84,randomness:1.3,extremes:.78,regions:1.04,regionalScale:1.16,motionDiversity:1.12,compositionVariation:1.26,scaleRange:1.48,blurAmount:.055,blurVariation:.48,heroBlur:.025,debrisBlur:.25,blurShield:.99,clarityBias:.96,footprint:.64,splatLimit:.18,streakControl:.91,densitySupport:.85,pointVariation:.74,detailClarity:.97,architectureBias:.97,coverage:.99}},
 {name:'split-territories',settings:{world:10,mode:22,scaleFamily:2,densityFamily:1,artStyle:1,negativeSpace:.11,anchorCount:4,heroScale:.51,macroReserve:.64,macroCount:4,macroScale:1.06,materialMode:8,grid:13,materialMembers:4200,merge:.62,locality:.82,separation:.44,diversity:1.02,crossFusion:.72,hierarchy:.94,structure:.95,abstraction:.28,materialVisibility:.9,worldContrast:.92,territorySplit:.86,compositionBias:-.26,featureScale:4.1,macroContrast:1.62,spread:1.34,cohesion:.8,randomness:1.4,extremes:.82,regions:1.12,regionalScale:1.22,motionDiversity:1.2,compositionVariation:1.32,scaleRange:1.6,blurAmount:.065,blurVariation:.52,heroBlur:.03,debrisBlur:.3,blurShield:.98,clarityBias:.95,footprint:.7,splatLimit:.21,streakControl:.87,densitySupport:.82,pointVariation:.8,detailClarity:.96,architectureBias:.95,coverage:.985}},
 {name:'interlocking-relics',settings:{world:14,mode:18,scaleFamily:2,densityFamily:0,artStyle:3,negativeSpace:.045,anchorCount:6,heroScale:.47,macroReserve:.66,macroCount:5,macroScale:1.08,materialMode:7,grid:9,materialMembers:9000,merge:.4,locality:.97,separation:.2,diversity:.72,crossFusion:.3,hierarchy:.99,structure:.99,abstraction:.22,materialVisibility:.84,worldContrast:.9,territorySplit:.62,compositionBias:.1,featureScale:3.5,macroContrast:1.48,spread:1.02,cohesion:.92,randomness:1.04,extremes:.56,regions:.84,regionalScale:1.04,motionDiversity:.9,compositionVariation:.96,scaleRange:1.12,blurAmount:.04,blurVariation:.34,heroBlur:.015,debrisBlur:.19,blurShield:1,clarityBias:.98,footprint:.55,splatLimit:.13,streakControl:.95,densitySupport:.9,pointVariation:.62,detailClarity:.99,architectureBias:.99,coverage:.995}}
];

const baseSettings={
 quality:'900000',resolution:'1800',aspect:'3:2',
 motionFamily:0,layoutStrength:.98,direction:0,
 opacity:1,pulse:.35,smear:.025,rotation:.35,scale:.78,stretch:.12,echo:.18,lift:0,speed:.8,
 spatialDepth:.22,seedStyle:.82,grade:0,contrast:1.12,brightness:1,saturation:1,
 size:1,spread:1.02,cohesion:.9,memory:.1,chaos:.36,randomness:1,extremes:.55,regions:.85,regionalScale:1,motionDiversity:.9,compositionVariation:.95,scaleRange:1.05,transitionTime:.7
};

const shard=Number(process.env.SHARD||0);
const groups=groupSets[shard];
if(!groups)throw Error('Invalid shard '+shard);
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
page.on('pageerror',e=>note('PAGE ERROR '+e.message));
page.on('console',m=>{if(m.type()==='error')note('BROWSER ERROR '+m.text().slice(0,500));});
let seq=shard*1000;
async function renderSet(items,indices,label,hybrid=false){
 items=items.filter(Boolean);
 if(!items.length||items.length>12){note('SKIP INVALID GROUP '+label+' · '+items.length+' files');return;}
 try{
  await page.goto('http://127.0.0.1:8765/'+runtime+'/',{waitUntil:'load'});
  await page.waitForFunction(()=>!!window.sdBatch);
  await page.evaluate(()=>{
   for(const [id,value] of Object.entries({quality:'900000',resolution:'1800',aspect:'3:2'})){
    const el=document.getElementById(id);if(!el)throw Error('Missing batch option '+id);
    el.value=value;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'));
   }
  });
  await page.locator('#file').setInputFiles(items.map(s=>s.file));
  await page.waitForFunction(()=>window.structuralDriftState?.ready||window.structuralDriftState?.error,null,{timeout:180000});
  const state=await page.evaluate(()=>window.structuralDriftState);
  if(state.error||!state.ready)throw Error(state.error||'Load failed');
  note('LOADED '+label+' · '+items.map(s=>s.name).join('+')+' · '+state.count+' Gaussians');
  await page.evaluate(()=>{const p=document.querySelector('#play');if(p&&p.textContent.trim()==='Pause')p.click();});
 }catch(e){note('LOAD FAILED '+label+' '+e.message);await persist();return;}
 for(const i of indices){
  const recipe=recipes[i];
  const config={...baseSettings,...recipe.settings};
  if(hybrid){
   const fusion=[.58,.78,.42,.88][i%4],merge=[.58,.72,.42,.8][i%4],mode=[8,9,7,8][i%4];
   config.crossFusion=fusion;config.merge=merge;config.materialMode=mode;
   config.locality=[.84,.78,.97,.72][i%4];config.diversity=Math.max(config.diversity||.7,.82);
   config.macroReserve=Math.max(config.macroReserve||.6,.62);config.macroCount=Math.max(3,config.macroCount||3);
   config.materialVisibility=Math.max(config.materialVisibility||.8,.82);
  }
  const seed=300001+(++seq)*7919,atTime=18+(seq*19)%83;
  const title=String(seq).padStart(3,'0')+'_'+label+'_'+recipe.name;
  try{
   const v=await page.evaluate(async ({config,seed,atTime})=>window.sdBatch.render(config,seed,atTime),{config,seed,atTime});
   const png=Buffer.from(v.png,'base64');
   if(png.length<30000)throw Error('Suspiciously empty render');
   if(!Number.isFinite(v.metadata.macroCoverage))throw Error('Macro coverage metric missing');
   await fs.writeFile(out+'/'+title+'.png',png);
   results.push({file:title+'.png',label,recipe:recipe.name,hybrid,sources:items.map(({file,...s})=>s),...v.metadata});
   note('RENDERED '+title+' · macro '+v.metadata.macroCoverage.toFixed(3));
  }catch(e){note('RENDER FAILED '+title+' '+e.message);}
  await persist();
 }
}
for(let i=0;i<groups.length;i++){
 const g=groups[i],items=g.members.map(k=>assetMap.get(k)).filter(Boolean);
 if(items.length>=2)await renderSet(items,[0,1,2,3,4,5,6,7],g.label,false);
}
for(let i=0;i<groups.length;i++){
 const a=groups[i],b=groups[(i+1)%groups.length];
 const items=[...new Set([...a.members,...b.members].map(k=>assetMap.get(k)).filter(Boolean))];
 if(items.length>=4&&items.length<=12)await renderSet(items,[8,9,10,11],a.label+'-x-'+b.label,true);
}
await browser.close();
await persist();
if(!results.length)throw Error('No rendered stills');
