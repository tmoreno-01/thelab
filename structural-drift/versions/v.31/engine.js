import {clamp,hash,bounds} from './core.js';
import {vertex,fragment} from './render.js';
function gcd(a,b){while(b){let c=a%b;a=b;b=c}return a}
function permutation(seed,count){const n=Math.max(1,count);let a=1+((seed>>>0)%127);while(gcd(a,n)!==1)a=a%127+1;return [a,((Math.imul(seed,1664525)+1013904223)>>>0)%n]}
function zoomAround(cx,cy,z,next,x,y){const a=.5/next;return [Math.max(a,Math.min(1-a,cx+(x-.5)*(1/z-1/next))),Math.max(a,Math.min(1-a,cy+(y-.5)*(1/z-1/next)))]}
const $=id=>document.getElementById(id),v=id=>+$(id).value,canvas=$('view'),state=window.structuralDriftState={ready:false,frames:0,error:null};
let sourceFiles=[],sourceNames=[],sourceTotal=1;
let materialWorker=null,materialRequest=0,sourceCached=false,sourceRejected=0,regrouping=false;
let coverageVao=null,coverageBuffer=null,coverageCount=0,coverageGroups=0;
let mutation=0,mutationUndo=null,qualityPending=false;
let explore=false,orbitYaw=0,orbitPitch=0,orbitDistance=2.6,orbitPanX=0,orbitPanY=0;
let gl,program,vao,buffer,uniforms={},count=0,groupCount=0,sourceCount=0,fill=1.45,coverageCheck=0,ready=false,loading=false,playing=false,time=16,seed=73,lastFile,az=.66,el=.22,zoom=4.6,panX=0,panY=0,drag=null,original=false,last=0,lastDraw=0,frameDt=1/60,morph=0,morphTarget=0,press=null,dirty=true,viewZoom=1,viewX=.5,viewY=.5,perm=[1,0],pointers=new Map(),pinch=null,fullRenderOverride=false;
const status=s=>$('status').textContent=s;
async function header(file){
 const bytes=new Uint8Array(await file.slice(0,65536).arrayBuffer()),txt=new TextDecoder().decode(bytes),m=/end_header\r?\n/.exec(txt);
 if(!m)throw Error('PLY header missing');const off=m.index+m[0].length,h=txt.slice(0,off);
 if(!/format binary_little_endian 1.0/.test(h))throw Error('Use an uncompressed binary little-endian Gaussian PLY, not a compressed PLY or point-cloud-only file.');
 const vertex=/element vertex (\d+)\r?\n([\s\S]*?)(?=element |end_header)/.exec(h);
 if(!vertex||/element (?!vertex )/.test(h))throw Error('Expected vertex-only Gaussian PLY');
 const props=[...vertex[2].matchAll(/^property (\w+) (\w+)\r?$/gm)];if(!props.length||props.some(p=>!['float','float32'].includes(p[1])))throw Error('Expected float Gaussian properties');
 const names=props.map(p=>p[2]),required=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
 if(!required.every(n=>names.includes(n)))throw Error('This PLY does not contain Gaussian colour, opacity, scale and rotation.');
 const count=+vertex[1],stride=names.length*4;if(!count||off+count*stride>file.size)throw Error('Incomplete PLY');
 const offsets=Object.fromEntries(names.map((n,i)=>[n,i*4]));return {count,stride,off,names,offsets};
}

async function readFile(file,limit=v('quality'),parsed=null){
 const h=parsed||await header(file),o=h.offsets,chunk=Math.max(1,Math.floor(8*1024*1024/h.stride)),sample=[],ss=Math.max(1,Math.floor(h.count/65000)),pAt=(d,k)=>[d.getFloat32(k+o.x,true),d.getFloat32(k+o.y,true),d.getFloat32(k+o.z,true)];
 for(let i=0;i<h.count;i+=chunk){const n=Math.min(chunk,h.count-i),d=new DataView(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer());for(let j=(ss-i%ss)%ss;j<n;j+=ss){const p=pAt(d,j*h.stride);if(p.every(Number.isFinite))sample.push(p)}status('Measuring source '+Math.round(100*(i+n)/h.count)+'%')}
 const b=bounds(sample),step=Math.max(1,Math.ceil(h.count/Math.max(1,limit))),out=new Float32Array(Math.ceil(h.count/step)*14);let kOut=0,rejected=0;
 for(let i=0;i<h.count;i+=chunk){const n=Math.min(chunk,h.count-i),d=new DataView(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer());
 for(let j=(step-i%step)%step;j<n;j+=step){const k=j*h.stride,p=pAt(d,k),get=n=>d.getFloat32(k+o[n],true),rgb=[0,1,2].map(a=>get('f_dc_'+a)),sc=[0,1,2].map(a=>get('scale_'+a)),q=[1,2,3,0].map(a=>get('rot_'+a)),opacity=get('opacity');if(![...p,...rgb,...sc,...q,opacity].every(Number.isFinite)||!p.every((x,a)=>x>=b.lo[a]&&x<=b.hi[a])){rejected++;continue}
 const norm=Math.hypot(...q);out.set([...p.map((x,a)=>(x-b.c[a])/b.r),...rgb.map(x=>clamp(.5+.2820947918*x)),1/(1+Math.exp(-clamp(opacity,-30,30))),...sc.map(x=>clamp(Math.exp(clamp(x,-40,40))/b.r,1e-6,.3)),...(norm>1e-8?q.map(x=>x/norm):[0,0,0,1])],kOut);kOut+=14;}
 status('Reading original Gaussian records '+Math.round(100*(i+n)/h.count)+'%');}
 if(!kOut)throw Error('No valid records');return {data:out.subarray(0,kOut),source:h.count,count:kOut/14,rejected};
}
function allocateBudget(sizes,total,equal=true){
 const sum=sizes.reduce((a,b)=>a+b,0),budget=Math.min(sum,total),out=sizes.map(()=>0);
 let left=budget;
 while(left>0){const active=sizes.map((n,i)=>i).filter(i=>out[i]<sizes[i]);if(!active.length)break;
 const denom=equal?active.length:active.reduce((s,i)=>s+sizes[i]-out[i],0);
 const before=left;
 for(const i of active){const share=equal?1:sizes[i]-out[i];const take=Math.min(left,sizes[i]-out[i],Math.max(1,Math.floor(before*share/denom)));out[i]+=take;left-=take;if(!left)break;}
 }return out;
}
async function readSources(files){
 if(!files.length||files.length>12)throw Error('Choose between 1 and 12 uncompressed Gaussian PLY files.');
 const headers=[];for(const file of files)headers.push(await header(file));
 const limit=files.length>1?Math.min(v('quality'),4000000):v('quality');
 const quotas=allocateBudget(headers.map(h=>h.count),limit,$('mixBalance').value==='equal');
 const combined=new Float32Array(quotas.reduce((a,b)=>a+b,0)*15);
 let at=0,rejected=0,source=0;const stats=[];
 for(let i=0;i<files.length;i++){
   status('Reading scan '+(i+1)+' / '+files.length+' — '+files[i].name);
   const d=await readFile(files[i],quotas[i],headers[i]);source+=d.source;rejected+=d.rejected;
   for(let j=0;j<d.data.length;j+=14){combined.set(d.data.subarray(j,j+14),at);combined[at+14]=i;at+=15;}
   stats.push({name:files[i].name,count:d.count,source:d.source});
 }
 sourceTotal=files.length;sourceNames=stats.map(s=>s.name);
 $('sourceReadout').textContent=stats.map(s=>s.name+' · '+s.count.toLocaleString()).join(' | ');
 state.sources=stats;
 return {data:combined.subarray(0,at),source,rejected,count:at/15};
}
function compile(kind,src){const s=gl.createShader(kind);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const log=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error('Shader compilation: '+log)}return s}
function setup(data,coverage=null){
 gl??=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});if(!gl)throw Error('WebGL2 unavailable');
 if(!program){const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment);program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Shader link: '+gl.getProgramInfoLog(program));gl.deleteShader(vs);gl.deleteShader(fs);for(const n of ['Eye','Right','Up','Forward','Resolution','Fov','Time','Seed','Grid','Spread','Cohesion','Memory','Rotation','Scale','Stretch','Lift','Echo','Chaos','Size','Opacity','CompositionFamily','FamilyStrength','BrushScale','SweepStrength','ExcavationDepth','AnchorPresence','MaterialVariance','ColourSeparation','RegionalContrast','QuietRegions','PainterlyFlow','ColourCohesion','EdgeDissolve','OpacityHierarchy','FieldFill','HeroOpacity','MediumOpacity','FineOpacity','Mode','Original','Pulse','Coverage','Layer','Count','Smear','GroupCount','Fill','Sharpness','ViewCenter','ViewZoom','Permutation','Randomness','Extremes','Regions','RegionalScale','MotionDiversity','CompositionVariation','ScaleRange','Morph','LayoutStrength','FeatureScale','MacroContrast','Direction','ScaleFamily','DensityFamily','MotionFamily','NegativeSpace','AnchorCount','TerritorySplit','CompositionBias','World','MaterialVisibility','HeroScale','IntactScale','WorldContrast','CoveragePass','CoverageCount','CoverageTone','CoverageGroups','Explore','OrbitYaw','OrbitPitch','OrbitDistance','OrbitPan','SpatialDepth','SeedStyle','Hierarchy','Structure','Abstraction','Style','Mutation','Architecture','DetailClarity','BlurAmount','BlurVariation','HeroBlur','DebrisBlur','BlurShield','ClarityBias','SourceTotal','OriginalSource','Footprint','SplatLimit','StreakControl','DensitySupport','PointVariation','MacroScale','MacroCount'])uniforms[n]=gl.getUniformLocation(program,'u'+n);}
 if(buffer)gl.deleteBuffer(buffer);if(vao)gl.deleteVertexArray(vao);vao=gl.createVertexArray();buffer=gl.createBuffer();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);if(gl.getError()!==gl.NO_ERROR)throw Error('GPU buffer allocation failed; try lower density.');
 for(const [loc,n,offset] of [[0,3,0],[1,4,12],[2,3,28],[3,4,40],[4,4,56],[5,2,72],[6,4,80],[7,4,96],[8,1,112],[9,1,116],[10,1,120]]){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,n,gl.FLOAT,false,124,offset);gl.vertexAttribDivisor(loc,1)}gl.bindVertexArray(null);
 if(coverage){
   coverageCount=coverage.count;coverageGroups=coverage.groups;
   if(coverageVao)gl.deleteVertexArray(coverageVao);if(coverageBuffer)gl.deleteBuffer(coverageBuffer);
   coverageVao=gl.createVertexArray();coverageBuffer=gl.createBuffer();gl.bindVertexArray(coverageVao);gl.bindBuffer(gl.ARRAY_BUFFER,coverageBuffer);gl.bufferData(gl.ARRAY_BUFFER,coverage.data,gl.STATIC_DRAW);
   if(gl.getError()!==gl.NO_ERROR)throw Error('Coverage fragment buffer allocation failed; try lower Gaussian density.');
   for(const [loc,n,offset] of [[0,3,0],[1,4,12],[2,3,28],[3,4,40],[4,4,56],[5,2,72],[9,1,80]]){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,n,gl.FLOAT,false,84,offset);gl.vertexAttribDivisor(loc,1)}gl.bindVertexArray(null);
 }
 gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);resize();
}
function grade(){const mode=v('grade'),looks=['','saturate(.65) sepia(.10) hue-rotate(12deg)','saturate(.20) sepia(.18)','grayscale(1)','saturate(1.35)'];return looks[mode]+' contrast('+v('contrast')+') brightness('+v('brightness')+') saturate('+v('saturation')+')'}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]}
function norm(a){const d=Math.hypot(...a)||1;return a.map(x=>x/d)}
function cameraBasis(){const a=az+(v('autoOrbit')?time*.016:0),y=clamp(el,-1.48,1.48),target=[panX,panY,0],eye=[panX+zoom*Math.cos(y)*Math.sin(a),panY-zoom*Math.sin(y),zoom*Math.cos(y)*Math.cos(a)],forward=norm(target.map((x,i)=>x-eye[i])),right=norm(cross(forward,[0,-1,0])),up=norm(cross(right,forward));return {eye,right,up,forward}}
function frame(){if(!ready||!gl||gl.isContextLost())return;gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(program);gl.bindVertexArray(vao);const cam=cameraBasis();for(const [k,a] of Object.entries(cam))gl.uniform3fv(uniforms[k[0].toUpperCase()+k.slice(1)],a);gl.uniform2f(uniforms.Resolution,canvas.width,canvas.height);gl.uniform2f(uniforms.ViewCenter,viewX,viewY);gl.uniform2f(uniforms.Permutation,perm[0],perm[1]);gl.uniform2f(uniforms.OrbitPan,orbitPanX,orbitPanY);
 const vals={Fov:v('fov')*Math.PI/180,Time:time,Seed:seed%10000,Grid:v('grid'),Spread:v('spread'),Cohesion:v('cohesion'),Memory:v('memory'),Rotation:v('rotation'),Scale:v('scale'),Stretch:v('stretch'),Lift:v('lift'),Echo:v('echo'),Chaos:v('chaos'),Size:v('size'),Opacity:v('opacity'),CompositionFamily:v('compositionFamily'),FamilyStrength:v('familyStrength'),BrushScale:v('brushScale'),SweepStrength:v('sweepStrength'),ExcavationDepth:v('excavationDepth'),AnchorPresence:v('anchorPresence'),MaterialVariance:v('materialVariance'),ColourSeparation:v('colourSeparation'),RegionalContrast:v('regionalContrast'),QuietRegions:v('quietRegions'),PainterlyFlow:v('painterlyFlow'),ColourCohesion:v('colourCohesion'),EdgeDissolve:v('edgeDissolve'),OpacityHierarchy:v('opacityHierarchy'),FieldFill:v('fieldFill'),HeroOpacity:v('heroOpacity'),MediumOpacity:v('mediumOpacity'),FineOpacity:v('fineOpacity'),Mode:v('mode'),Original:original?1:0,Pulse:v('pulse'),Coverage:v('coverage'),Layer:0,Count:count,Smear:v('smear'),GroupCount:groupCount,Fill:fill,Sharpness:v('sharpness'),ViewZoom:viewZoom,Randomness:v('randomness'),Extremes:v('extremes'),Regions:v('regions'),RegionalScale:v('regionalScale'),MotionDiversity:v('motionDiversity'),CompositionVariation:v('compositionVariation'),ScaleRange:v('scaleRange'),Morph:morph,LayoutStrength:v('layoutStrength'),FeatureScale:v('featureScale'),MacroContrast:v('macroContrast'),Direction:v('direction'),ScaleFamily:v('scaleFamily'),DensityFamily:v('densityFamily'),MotionFamily:v('motionFamily'),NegativeSpace:v('negativeSpace'),AnchorCount:v('anchorCount'),TerritorySplit:v('territorySplit'),CompositionBias:v('compositionBias'),World:v('world'),MaterialVisibility:v('materialVisibility'),HeroScale:v('heroScale'),IntactScale:v('intactScale'),WorldContrast:v('worldContrast'),CoveragePass:0,CoverageCount:coverageCount,CoverageTone:v('coverageTone'),CoverageGroups:coverageGroups,Explore:explore?1:0,OrbitYaw:orbitYaw,OrbitPitch:orbitPitch,OrbitDistance:orbitDistance,SpatialDepth:v('spatialDepth'),SeedStyle:v('seedStyle'),Hierarchy:v('hierarchy'),Structure:v('structure'),Abstraction:v('abstraction'),Style:v('artStyle'),Mutation:mutation,Architecture:v('architectureBias'),DetailClarity:v('detailClarity'),BlurAmount:v('blurAmount'),BlurVariation:v('blurVariation'),HeroBlur:v('heroBlur'),DebrisBlur:v('debrisBlur'),BlurShield:v('blurShield'),ClarityBias:v('clarityBias'),SourceTotal:sourceTotal,OriginalSource:v('originalSource'),Footprint:v('footprint'),SplatLimit:v('splatLimit'),StreakControl:v('streakControl'),DensitySupport:v('densitySupport'),PointVariation:v('pointVariation'),MacroScale:v('macroScale'),MacroCount:state.macroCount||0};for(const [k,x] of Object.entries(vals))gl.uniform1f(uniforms[k],x);
 gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);const fastPreview=$('fastPreview').checked&&!fullRenderOverride;
 if(coverageCount>0&&coverageVao&&morph<.00001){gl.bindVertexArray(coverageVao);if(!fastPreview&&v('fieldFill')>.001){gl.uniform1f(uniforms.CoveragePass,2);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,coverageCount);}if(!fastPreview&&v('sweepStrength')>.001){gl.uniform1f(uniforms.CoveragePass,3);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,coverageCount);}gl.uniform1f(uniforms.CoveragePass,1);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,coverageCount);}
 gl.uniform1f(uniforms.CoveragePass,0);gl.bindVertexArray(vao);
 if(morph<.00001){for(const layer of (fastPreview?[2,1]:[3,2,1])){gl.uniform1f(uniforms.Layer,layer);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);}}else{gl.uniform1f(uniforms.Layer,0);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);}
 gl.bindVertexArray(null);canvas.style.filter=grade();$('clock').textContent=time.toFixed(2)+' s · seed '+seed;dirty=false;state.frames++;state.time=time;state.seed=seed;state.fullFrame=morph===0;state.morph=morph;state.layers=morph<.00001?(fastPreview?['source detail','medium structures','anchor structures']:['underpainting','painterly sweep','source detail','fine residue','medium structures','anchor structures']):['source reconstruction'];$('coverageReadout').textContent=morph===1?'Original scan':morph>0?'Reassembling / dispersing':'Layered source material · '+coverageGroups.toLocaleString()+' fine fragments';state.view={zoom:viewZoom,x:viewX,y:viewY,explore,yaw:orbitYaw,pitch:orbitPitch,distance:orbitDistance,pan:[orbitPanX,orbitPanY]};}
function tick(now){const raw=last?Math.max(0,Math.min(.06,(now-last)/1000)):1/60;last=now;frameDt+=(raw-frameDt)*.18;if(ready){if(playing&&morph===0&&morphTarget===0){time+=frameDt*v('speed');if(explore&&v('autoOrbit'))orbitYaw+=frameDt*.12;dirty=true}if(morph!==morphTarget){const step=frameDt/Math.max(.5,v('transitionTime'));morph=morphTarget>morph?Math.min(morphTarget,morph+step):Math.max(morphTarget,morph-step);original=morph===1;dirty=true;}const animating=playing||morph!==morphTarget;if(dirty&&!regrouping&&(!animating||now-lastDraw>=1000/24)){frame();lastDraw=now;}}requestAnimationFrame(tick)}
async function load(files){if(loading||regrouping)return;files=Array.isArray(files)?files:[files];if(!files.length||files.length>12){status('Choose 1–12 PLY files');return;}sourceFiles=files.slice();loading=true;ready=false;playing=false;lastFile=files;state.ready=false;state.error=null;canvas.hidden=true;$('prompt').hidden=false;$('file').disabled=$('replaceFiles').disabled=$('addFiles').disabled=$('demo').disabled=$('rebuild').disabled=$('recombine').disabled=true;for(const k of ['play','save','random','randomLook','structuredSeed','abstractSeed','mutate','original'])$(k).disabled=true;
 try{sourceCached=false;if(materialWorker){materialWorker.terminate();materialWorker=null;}const d=await readSources(files);$('originalSource').replaceChildren(new Option('All sources',-1),...sourceNames.map((name,i)=>new Option(name,i)));status('Assembling source material…');const grouped=await requestMaterial(d.data);sourceCached=true;sourceRejected=d.rejected;count=grouped.count;groupCount=grouped.groups;perm=permutation(seed,groupCount);resetView();sourceCount=d.source;resetCamera();fill=1.45;coverageCheck=0;canvas.hidden=false;setup(grouped.data,grouped.coverage);ready=true;original=false;morph=morphTarget=0;playing=false;time=16;az=.66;el=.22;zoom=4.6;panX=panY=0;$('prompt').hidden=true;$('play').textContent='Play';$('original').textContent='Reassemble sources';for(const k of ['play','save','random','randomLook','structuredSeed','abstractSeed','mutate','original','rebuild','recombine'])$(k).disabled=false;Object.assign(state,{ready:true,count:count+coverageCount,source:sourceCount,rejected:d.rejected,groups:groupCount,hybrids:grouped.hybrids,patches:grouped.patches,maxGroup:grouped.maxGroup});updateMaterialReadout(grouped);status((count+coverageCount).toLocaleString()+' real Gaussians / '+groupCount.toLocaleString()+' source fragments · '+grouped.hybrids.toLocaleString()+' hybrid structures · no generated background · '+d.rejected.toLocaleString()+' sampled outliers omitted');frame()}
 catch(e){ready=false;state.error=e.message;canvas.hidden=true;$('prompt').hidden=false;status('Load failed: '+e.message);console.error(e)}finally{loading=false;$('file').disabled=$('replaceFiles').disabled=$('addFiles').disabled=$('demo').disabled=false;$('rebuild').disabled=!lastFile;$('recombine').disabled=!sourceCached}}
function resize(){const [w,h]=document.fullscreenElement===$('stage')?[window.innerWidth,window.innerHeight]:$('aspect').value.split(':').map(Number),requested=v('resolution'),width=!fullRenderOverride&&$('fastPreview').checked?Math.min(requested,1200):requested;$('stage').style.aspectRatio=w+'/'+h;canvas.style.setProperty('--ratio',w/h);canvas.width=width;canvas.height=Math.round(width*h/w);dirty=true}
function toggle(){if(regrouping)return;playing=!playing;$('play').textContent=playing?'Pause':'Play';dirty=true}
function still(){if(!ready||regrouping)return;playing=false;$('play').textContent='Play';fullRenderOverride=true;resize();dirty=true;frame();const out=document.createElement('canvas');out.width=canvas.width;out.height=canvas.height;const ctx=out.getContext('2d',{alpha:false});ctx.fillStyle='#000';ctx.fillRect(0,0,out.width,out.height);if('filter' in ctx)ctx.filter=grade();ctx.drawImage(canvas,0,0);fullRenderOverride=false;resize();dirty=true;frame();out.toBlob(blob=>{if(!blob){status('PNG export failed');return}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='structural-drift-v29-'+seed+'-'+time.toFixed(2)+'s.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)},'image/png')}
function diagnostic(){
 const names=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'],rows=[];
 for(let k=0;k<32000;k++){const a=hash(k*3+2)*Math.PI*2,b=hash(k*3+3)*2-1,r=.65+.24*Math.cos(a*4+b*7),x=Math.cos(a)*r,y=b*.9,z=Math.sin(a)*r;const tint=[.42+.35*Math.sin(a*2),.37+.30*Math.cos(a+b*4),.46+.31*Math.sin(a*3+b)];rows.push(x,y,z,...tint.map(c=>(c-.5)/.2820947918),3.2,Math.log(.018),Math.log(.011),Math.log(.021),1,0,0,0)}
 const h='ply\nformat binary_little_endian 1.0\nelement vertex '+rows.length/names.length+'\n'+names.map(n=>'property float '+n).join('\n')+'\nend_header\n';return new File([h,new Float32Array(rows)],'synthetic-diagnostic.ply');
}

$('file').onchange=()=>{const files=Array.from($('file').files);$('file').value='';if(files.length)load(files)};$('replaceFiles').onchange=()=>{const files=Array.from($('replaceFiles').files);$('replaceFiles').value='';if(files.length)load(files)};$('addFiles').onchange=()=>{const add=Array.from($('addFiles').files);$('addFiles').value='';if(add.length)load(sourceFiles.concat(add))};$('demo').onclick=()=>load(diagnostic());$('rebuild').onclick=()=>{if(lastFile)load(lastFile)};$('recombine').onclick=()=>regroupMaterial();$('play').onclick=toggle;$('save').onclick=still;$('random').onclick=seedAction;$('randomLook').onclick=()=>randomLook();$('structuredSeed').onclick=()=>randomLook(true);$('abstractSeed').onclick=()=>randomLook(false);$('mutate').onclick=mutateLook;$('undoMutate').onclick=undoMutation;$('resetView').onclick=resetCamera;$('explore').onclick=()=>{explore=!explore;syncExplore();};$('viewZoom').addEventListener('input',()=>setViewZoom(v('viewZoom'),.5,.5));$('original').onclick=toggleMorph;$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();
$('reset').onclick=()=>{if(regrouping||loading)return;for(const el of document.querySelectorAll('input[type=range]')){el.value=el.defaultValue;el.dispatchEvent(new Event('input'))}$('mode').value='16';$('world').value='24';$('compositionFamily').value='1';$('artStyle').value='1';mutation=0;mutationUndo=null;$('undoMutate').disabled=true;$('materialMode').value='8';$('sourceBias').value='0';$('scaleFamily').value='2';$('densityFamily').value='1';$('motionFamily').value='4';updateFamilyReadout();$('grade').value='0';$('grid').value='12';az=.66;el=.22;zoom=4.6;panX=panY=0;time=16;seed=73;perm=permutation(seed,groupCount);resetView();original=false;morph=morphTarget=0;fill=1.45;coverageCheck=0;$('original').textContent='Reassemble sources';dirty=true;if(sourceCached)regroupMaterial()};
$('aspect').onchange=$('resolution').onchange=resize;$('fastPreview').addEventListener('change',()=>{resize();dirty=true;});document.addEventListener('fullscreenchange',resize);window.addEventListener('resize',()=>{if(document.fullscreenElement===$('stage'))resize()});resize();
function syncView(){const a=.5/viewZoom;viewX=clamp(viewX,a,1-a);viewY=clamp(viewY,a,1-a);$('viewZoom').value=String(viewZoom);$('zoomReadout').textContent=viewZoom.toFixed(2)+'×';dirty=true}
function resetView(){viewZoom=1;viewX=viewY=.5;syncView()}
function syncExplore(){$('explore').textContent=explore?'Return to flat view':'Explore in 3D';$('explore').setAttribute('aria-pressed',String(explore));dirty=true;}
function resetCamera(){explore=false;orbitYaw=orbitPitch=orbitPanX=orbitPanY=0;orbitDistance=2.6;az=.66;el=.22;zoom=4.6;panX=panY=0;resetView();syncExplore();}
function setViewZoom(next,x,y){next=clamp(next,1,16);[viewX,viewY]=zoomAround(viewX,viewY,viewZoom,next,x,y);viewZoom=next;syncView()}
function canvasPoint(x,y){const r=canvas.getBoundingClientRect();return [clamp((x-r.left)/Math.max(1,r.width)),clamp(1-(y-r.top)/Math.max(1,r.height))]}
function toggleMorph(){if(!ready||regrouping)return;morphTarget=morphTarget===1?0:1;$('original').textContent=morphTarget===1?'Return to abstraction':'Reassemble sources';dirty=true}
const LOOKS=[
 {name:'Monolith / negative space',mode:16,kind:0,family:1,scaleFamily:2,densityFamily:1,motionFamily:4,size:[1.08,1.48],negativeSpace:[.30,.48]},
 {name:'Faultline',mode:22,kind:1,family:6,scaleFamily:2,densityFamily:1,motionFamily:4,size:[1.02,1.46],negativeSpace:[.34,.54]},
 {name:'Suspended fragments',mode:20,kind:2,family:1,scaleFamily:2,densityFamily:2,motionFamily:1,size:[.92,1.36],negativeSpace:[.36,.58]},
 {name:'Chromatic strata',mode:17,kind:3,family:4,scaleFamily:1,densityFamily:1,motionFamily:3,size:[.90,1.32],negativeSpace:[.26,.46]},
 {name:'Folded relics',mode:24,kind:4,family:3,scaleFamily:2,densityFamily:1,motionFamily:4,size:[.98,1.42],negativeSpace:[.30,.52]},
 {name:'Archipelago',mode:18,kind:5,family:6,scaleFamily:2,densityFamily:0,motionFamily:2,size:[.94,1.38],negativeSpace:[.42,.64]}
];
let lookBag=[],lastLook=-1;
function chooseDistant(bag,last,rand,profiles){
 if(!bag.length)for(let i=0;i<profiles.length;i++)bag.push(i);
 const previous=last<0?null:profiles[last];
 const candidates=bag.map(i=>{const p=profiles[i];let score=rand()*1.4;if(previous){score+=p.kind!==previous.kind?4:0;score+=p.scaleFamily!==previous.scaleFamily?2:0;score+=p.densityFamily!==previous.densityFamily?2:0;score+=p.motionFamily!==previous.motionFamily?1.4:0;if(i===last)score-=50;}return {i,score}});
 candidates.sort((a,b)=>b.score-a.score);const i=candidates[0].i;bag.splice(bag.indexOf(i),1);return i;
}
function randomLook(preference=null){
 if(!ready||regrouping)return;
 mutation=0;mutationUndo=null;$('undoMutate').disabled=true;
 const rand=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
 const pick=(lo,hi)=>lo+(hi-lo)*rand();
 const set=(k,val)=>{const el=$(k);el.value=String(val);el.dispatchEvent(new Event('input'))};
 const setRange=(k,r)=>set(k,pick(...r));
 const different=(k,n)=>{const cur=v(k);return (cur+1+Math.floor(rand()*(n-1)))%n};
 const locked={layout:$('lockLayout').checked,scale:$('lockScale').checked,density:$('lockDensity').checked,motion:$('lockMotion').checked};
 const idx=chooseDistant(lookBag,lastLook,rand,LOOKS);lastLook=idx;const p=LOOKS[idx];
 if(!locked.layout){set('mode',p.mode);set('compositionFamily',p.family);setRange('layoutStrength',[.92,1]);setRange('featureScale',[.7,4.8]);setRange('direction',p.kind===0?[-15,15]:[-55,55]);setRange('territorySplit',[.05,.98]);setRange('compositionBias',[-.8,.8]);setRange('macroContrast',[.5,1.8]);setRange('familyStrength',[.82,1]);setRange('materialVariance',[.58,.88]);setRange('sweepStrength',[.36,.78]);setRange('excavationDepth',[.34,.78]);setRange('anchorPresence',[.82,.98]);setRange('colourSeparation',[.52,.84]);}
 if(!locked.scale){set('scaleFamily',locked.layout?different('scaleFamily',4):p.scaleFamily);setRange('size',p.size);set('anchorCount',Math.floor(pick(2,10)));setRange('scaleRange',[.2,2.7]);setRange('extremes',p.scaleFamily>=2?[.65,1.5]:[.05,.65]);setRange('scale',[.7,1]);}
 if(!locked.density){set('densityFamily',locked.layout?different('densityFamily',4):p.densityFamily);setRange('negativeSpace',p.negativeSpace);setRange('coverage',[.90,1]);set('opacity',1);}
 if(!locked.motion){set('motionFamily',locked.layout?different('motionFamily',5):p.motionFamily);for(const [k,r] of Object.entries({regions:[.15,1.05],motionDiversity:[.3,1.4],pulse:[.15,.8],spread:[.45,1.5],cohesion:[.4,.95],randomness:[.35,1.65],rotation:[.12,.75],stretch:[.05,.55],smear:[.01,.14],chaos:[.18,1.15],speed:[.35,1.1],regionalScale:[.15,1.1],compositionVariation:[.1,.8]}))setRange(k,r);}
 if(!locked.scale&&!locked.density)setRange('sharpness',[.83,1]);
 $('lookReadout').textContent=$('mode').selectedOptions[0].textContent+' · '+$('scaleFamily').selectedOptions[0].textContent+' · '+$('densityFamily').selectedOptions[0].textContent;
 applyWorld(rand,locked,preference);resetCamera();newSeed(false,preference,locked.layout);
}
const WORLDS=[{"name":"Mineral grain","world":1,"material":0,"grid":[92,128],"members":[8,24],"merge":[0,0.08],"detail":[0.85,1],"hero":[0.04,0.08],"anchors":[1,2],"size":[0.65,1.2],"coverage":[0.92,1]},{"name":"Intact architectural plates","world":2,"material":7,"grid":[8,16],"members":[3000,12000],"merge":[0.35,0.8],"detail":[0.04,0.23],"hero":[0.14,0.26],"anchors":[4,10],"size":[0.8,1.1],"coverage":[0.2,0.5]},{"name":"Monumental source relic","world":3,"material":7,"grid":[5,9],"members":[8000,24000],"merge":[0.4,0.85],"detail":[0.04,0.19],"hero":[0.36,0.68],"anchors":[1,3],"size":[0.45,0.85],"coverage":[0.2,0.5]},{"name":"Hybrid grafts","world":4,"material":2,"grid":[10,28],"members":[450,2500],"merge":[0.85,1],"detail":[0.45,0.85],"hero":[0.13,0.25],"anchors":[4,10],"size":[0.8,1.6],"coverage":[0.65,0.95]},{"name":"Stratified ribbons","world":5,"material":9,"grid":[12,28],"members":[1000,6000],"merge":[0.45,0.85],"detail":[0.3,0.7],"hero":[0.09,0.17],"anchors":[3,7],"size":[0.7,1.2],"coverage":[0.5,0.8]},{"name":"Islands of material","world":6,"material":6,"grid":[18,48],"members":[120,1200],"merge":[0.7,1],"detail":[0.06,0.26],"hero":[0.11,0.24],"anchors":[3,8],"size":[0.65,1.1],"coverage":[0.3,0.65]},{"name":"Source-neighbourhood mosaic","world":7,"material":8,"grid":[10,25],"members":[1200,7500],"merge":[0.25,0.7],"detail":[0.8,1],"hero":[0.15,0.23],"anchors":[4,9],"size":[0.85,1.35],"coverage":[0.8,1]},{"name":"Sparse suspended relics","world":8,"material":3,"grid":[18,42],"members":[300,2200],"merge":[0.65,0.98],"detail":[0.015,0.12],"hero":[0.13,0.32],"anchors":[2,5],"size":[0.35,0.7],"coverage":[0.1,0.35]},{"name":"Diagonal shattered plates","world":9,"material":8,"grid":[9,19],"members":[1600,10000],"merge":[0.2,0.65],"detail":[0.65,0.95],"hero":[0.19,0.39],"anchors":[4,9],"size":[1.1,1.8],"coverage":[0.85,1]},{"name":"Macro / micro territories","world":10,"material":7,"grid":[8,22],"members":[900,12000],"merge":[0.15,0.6],"detail":[0.75,1],"hero":[0.18,0.4],"anchors":[2,6],"size":[0.9,1.9],"coverage":[0.8,1]},{"name":"Spiral remnants","world":11,"material":9,"grid":[14,32],"members":[600,4800],"merge":[0.45,0.95],"detail":[0.5,0.9],"hero":[0.13,0.28],"anchors":[3,8],"size":[0.9,1.6],"coverage":[0.8,1]},{"name":"Dense composite collision","world":12,"material":2,"grid":[8,24],"members":[350,3500],"merge":[0.9,1],"detail":[0.8,1],"hero":[0.22,0.48],"anchors":[5,11],"size":[1.2,2.25],"coverage":[0.9,1]},{"name":"Fractured city","world":13,"material":8,"grid":[8,20],"members":[1800,9800],"merge":[0.18,0.56],"detail":[0.72,1],"hero":[0.22,0.48],"anchors":[3,7],"size":[1.15,2.1],"coverage":[0.88,1]},{"name":"Intersecting monuments","world":14,"material":7,"grid":[6,14],"members":[3500,20000],"merge":[0.25,0.72],"detail":[0.7,0.95],"hero":[0.35,0.65],"anchors":[2,5],"size":[1.1,2.25],"coverage":[0.9,1]},{"name":"Architectural avalanche","world":15,"material":2,"grid":[10,25],"members":[350,3600],"merge":[0.75,1],"detail":[0.85,1],"hero":[0.2,0.44],"anchors":[5,11],"size":[1.25,2.3],"coverage":[0.9,1]},{"name":"Interference planes","world":16,"material":9,"grid":[9,28],"members":[1200,8500],"merge":[0.3,0.83],"detail":[0.65,0.95],"hero":[0.18,0.36],"anchors":[3,8],"size":[0.9,1.9],"coverage":[0.85,1]},{"name":"Chromatic fracture","world":17,"material":3,"grid":[14,42],"members":[200,2400],"merge":[0.6,0.98],"detail":[0.8,1],"hero":[0.13,0.35],"anchors":[4,10],"size":[0.95,2],"coverage":[0.88,1]},{"name":"Ruined perspectives","world":18,"material":8,"grid":[7,19],"members":[2000,14000],"merge":[0.12,0.6],"detail":[0.7,1],"hero":[0.25,0.56],"anchors":[3,8],"size":[1.1,2.1],"coverage":[0.9,1]},
{"name":"Monumental cut-outs","world":19,"material":7,"grid":[7,16],"members":[2200,11000],"merge":[0.18,0.52],"detail":[0.42,0.78],"hero":[0.30,0.56],"anchors":[2,5],"size":[1.0,1.8],"coverage":[0.78,0.96]},
{"name":"Suspended facades","world":20,"material":8,"grid":[8,18],"members":[1300,7200],"merge":[0.20,0.58],"detail":[0.56,0.88],"hero":[0.24,0.46],"anchors":[3,6],"size":[0.95,1.65],"coverage":[0.82,0.98]},
{"name":"Tectonic cross-section","world":21,"material":7,"grid":[6,15],"members":[2400,11500],"merge":[0.14,0.46],"detail":[0.48,0.82],"hero":[0.30,0.54],"anchors":[3,6],"size":[1.05,1.9],"coverage":[0.84,1]},
{"name":"Layered structural collision","world":22,"material":8,"grid":[8,20],"members":[1500,7800],"merge":[0.25,0.64],"detail":[0.60,0.92],"hero":[0.23,0.45],"anchors":[3,7],"size":[0.95,1.75],"coverage":[0.82,0.98]},
{"name":"Broken atrium","world":23,"material":7,"grid":[7,17],"members":[1900,9000],"merge":[0.16,0.50],"detail":[0.46,0.82],"hero":[0.28,0.52],"anchors":[2,5],"size":[1.0,1.85],"coverage":[0.80,0.98]},{"name":"Monumental excavation","world":24,"material":8,"grid":[9,16],"members":[1500,3600],"merge":[0.16,0.38],"detail":[0.72,0.94],"hero":[0.36,0.58],"anchors":[2,4],"size":[1.0,1.55],"coverage":[0.88,0.98]},{"name":"Tectonic collision","world":25,"material":8,"grid":[9,18],"members":[1600,3900],"merge":[0.20,0.46],"detail":[0.68,0.92],"hero":[0.32,0.56],"anchors":[3,5],"size":[1.0,1.55],"coverage":[0.86,0.98]},{"name":"Suspended facade","world":26,"material":7,"grid":[8,16],"members":[1800,4200],"merge":[0.16,0.42],"detail":[0.74,0.96],"hero":[0.30,0.52],"anchors":[3,5],"size":[0.95,1.5],"coverage":[0.82,0.96]},{"name":"Colour territories","world":27,"material":8,"grid":[10,20],"members":[1400,3200],"merge":[0.22,0.52],"detail":[0.76,0.96],"hero":[0.24,0.46],"anchors":[3,6],"size":[0.92,1.5],"coverage":[0.88,0.99]},{"name":"Ruined wall","world":28,"material":9,"grid":[8,17],"members":[1600,3800],"merge":[0.16,0.42],"detail":[0.68,0.92],"hero":[0.32,0.56],"anchors":[3,5],"size":[1.0,1.6],"coverage":[0.84,0.97]},{"name":"Dense relic field","world":29,"material":8,"grid":[10,22],"members":[1200,3000],"merge":[0.20,0.48],"detail":[0.72,0.94],"hero":[0.26,0.48],"anchors":[4,7],"size":[0.95,1.5],"coverage":[0.92,1.0]},
 {"name":"Monolith / negative space","world":30,"material":7,"grid":[7,12],"members":[2400,9000],"merge":[.12,.32],"detail":[.54,.78],"hero":[.48,.68],"anchors":[2,3],"size":[1.08,1.58],"coverage":[.90,.98]},
 {"name":"Faultline","world":31,"material":7,"grid":[8,15],"members":[1800,6500],"merge":[.14,.36],"detail":[.50,.80],"hero":[.40,.60],"anchors":[2,4],"size":[1.02,1.52],"coverage":[.86,.96]},
 {"name":"Suspended fragments","world":32,"material":8,"grid":[8,16],"members":[1400,5600],"merge":[.18,.42],"detail":[.62,.88],"hero":[.32,.52],"anchors":[3,5],"size":[.92,1.42],"coverage":[.80,.94]},
 {"name":"Chromatic strata","world":33,"material":9,"grid":[9,18],"members":[1500,5800],"merge":[.16,.38],"detail":[.56,.82],"hero":[.34,.56],"anchors":[2,4],"size":[.96,1.48],"coverage":[.82,.96]},
 {"name":"Folded relics","world":34,"material":8,"grid":[9,17],"members":[1400,5200],"merge":[.20,.44],"detail":[.52,.80],"hero":[.36,.58],"anchors":[2,4],"size":[.98,1.48],"coverage":[.78,.94]},
 {"name":"Archipelago","world":35,"material":7,"grid":[8,15],"members":[1600,6000],"merge":[.16,.40],"detail":[.46,.76],"hero":[.42,.62],"anchors":[3,5],"size":[.94,1.48],"coverage":[.72,.92]}];
let worldBag=[],lastWorld=-1;
function compositionScore(p){const large=(p.hero[0]+p.hero[1])/2,detail=(p.detail[0]+p.detail[1])/2,structure=[7,8,9].includes(p.material)?1:p.material===2?.78:.35;const occupancy=(p.coverage[0]+p.coverage[1])*.5;return .29*structure+.21*detail+.20*Math.min(1,large/.25)+.09*Math.min(1,p.anchors[1]/7)+.21*occupancy+(p.world>=30?.52:p.world>=24?.24:0);}
function structuralRecipe(p){return [2,3,7,9,10,13,14,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35].includes(p.world)}
function chooseWorld(bag,last,rand,worlds,bias=.78,architecture=.86,override=null){
 const wantStructure=override===null?rand()<architecture:override;
 const curated=wantStructure&&architecture>.72?worlds.map((p,i)=>i).filter(i=>worlds[i].world>=30&&i!==last):[];
  const pool=curated.length?curated:worlds.map((p,i)=>i).filter(i=>structuralRecipe(worlds[i])===wantStructure&&i!==last);
 const candidates=pool.length?pool:worlds.map((p,i)=>i).filter(i=>i!==last);
 const previous=worlds[last];
 const recent=bag.slice(-4);
 const weighted=candidates.map(i=>{const p=worlds[i];const novelty=previous?Math.abs(p.hero[0]-previous.hero[0])*2+(p.material!==previous.material?.6:0)+Math.abs(p.grid[0]-previous.grid[0])*.025:0;return {i,score:Math.log(Math.max(1e-9,rand()))+bias*compositionScore(p)*2.1+novelty-([6,7,8].includes(p.world)?1.15:0)-(recent.includes(i)?1.7:0)}});
 weighted.sort((a,b)=>b.score-a.score);const i=weighted[0].i;bag.push(i);if(bag.length>4)bag.shift();return i;
}
function mutateLook(){
 if(!ready||regrouping||loading||morphTarget!==0)return;
 const rand=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
 const amount=v('mutateAmount'),preserve=$('protectMutation').checked,keys=preserve?['quietRegions','colourCohesion','edgeDissolve','painterlyFlow']:['familyStrength','brushScale','regionalContrast','quietRegions','colourCohesion','edgeDissolve','painterlyFlow','heroScale','hierarchy','structure','abstraction','seedStyle','compositionBias','rotation','stretch','regionalScale','size'];
 mutationUndo={mutation,time,values:Object.fromEntries(keys.map(k=>[k,$(k).value]))};
 const locked={layout:$('lockLayout').checked,scale:$('lockScale').checked,motion:$('lockMotion').checked};
 const skip=k=>($('lockDensity').checked&&['quietRegions','colourCohesion','edgeDissolve','regionalContrast'].includes(k))||locked.layout&&['familyStrength','painterlyFlow','brushScale'].includes(k)||locked.layout&&['compositionBias','seedStyle'].includes(k)||locked.scale&&['heroScale','hierarchy','structure','size','abstraction','regionalScale'].includes(k)||locked.motion&&['rotation','stretch'].includes(k);
 for(const k of keys){if(skip(k))continue;const el=$(k),lo=+el.min,hi=+el.max;el.value=String(clamp(+el.value+(rand()-.5)*(hi-lo)*amount*.45,lo,hi));el.dispatchEvent(new Event('input'));}
 if(!locked.layout)mutation=clamp(mutation+(rand()-.5)*amount*1.4,-1,1);
 if(!locked.motion&&!preserve)time+=amount*(rand()-.5)*10;
 $('undoMutate').disabled=false;dirty=true;status('Mutated current composition · original grouping and seed retained');
}
function undoMutation(){if(!mutationUndo||regrouping)return;for(const [k,val] of Object.entries(mutationUndo.values)){$(k).value=val;$(k).dispatchEvent(new Event('input'));}mutation=mutationUndo.mutation;time=mutationUndo.time;mutationUndo=null;$('undoMutate').disabled=true;dirty=true;}
function seedAction(){if(!ready||regrouping)return;if($('radicalSeeds').checked)randomLook();else newSeed()}
function applyWorld(rand,locked,preference=null){
 const i=chooseWorld(worldBag,lastWorld,rand,WORLDS,v('qualityBias'),v('architectureBias'),preference);lastWorld=i;const p=WORLDS[i],structured=structuralRecipe(p);
 const set=(k,val)=>{const el=$(k);el.value=String(val);el.dispatchEvent(new Event('input'))};
 const pick=r=>r[0]+(r[1]-r[0])*rand();
 if(!locked.layout){set('world',p.world);set('seedStyle',rand());set('direction',-180+rand()*360);}
 if(!locked.scale){set('hierarchy',.58+rand()*.42);set('structure',structured?.82+rand()*.18:.3+rand()*.6);set('abstraction',rand()*(structured?.30:.85));set('heroScale',Math.min(.72,pick(p.hero)*(structured?1.18:1.08)));set('macroScale',p.world>=30?.34+rand()*.16:structured?.40+rand()*.34:.28+rand()*.26);set('anchorCount',Math.round(pick(p.anchors)));set('size',pick(p.size));set('intactScale',.95+rand()*1.35);}
 if(!locked.density){set('artStyle',rand()<v('clarityBias')?[0,1,1,5][Math.floor(rand()*4)]:structured?[0,1,1,5][Math.floor(rand()*4)]:Math.floor(rand()*6));set('materialVisibility',Math.max(p.world>=30?.58:.72,pick(p.detail)));set('coverage',Math.max(.9,pick(p.coverage)));set('negativeSpace',p.world>=30?.30+rand()*.24:structured?.08+rand()*.18:.18+rand()*.30);set('worldContrast',.72+rand()*.28);set('coverageTone',.96+rand()*.04);set('regionalContrast',structured?.86+rand()*.13:.72+rand()*.24);set('quietRegions',p.world>=30?.92+rand()*.07:structured?.74+rand()*.18:.72+rand()*.22);set('colourCohesion',structured?.22+rand()*.34:.30+rand()*.42);set('edgeDissolve',structured?.18+rand()*.26:.32+rand()*.36);set('brushScale',p.world>=30?.28+rand()*.22:structured?.48+rand()*.32:.4+rand()*.48);set('painterlyFlow',p.world>=30?.28+rand()*.24:structured?.55+rand()*.3:.5+rand()*.4);set('fieldFill',p.world>=30?.06+rand()*.10:structured?.20+rand()*.16:.30+rand()*.18);set('sweepStrength',p.world>=30?.03+rand()*.10:structured?.14+rand()*.16:.22+rand()*.18);set('excavationDepth',p.world>=30?.32+rand()*.30:structured?.44+rand()*.34:.32+rand()*.45);set('anchorPresence',p.world>=30?.94+rand()*.06:structured?.86+rand()*.14:.65+rand()*.28);set('colourSeparation',structured?.52+rand()*.30:.4+rand()*.4);set('opacityHierarchy',structured?.9+rand()*.09:.78+rand()*.18);set('mediumOpacity',p.world>=30?.64+rand()*.16:structured?.68+rand()*.18:.58+rand()*.24);set('fineOpacity',p.world>=30?.08+rand()*.12:structured?.24+rand()*.14:.32+rand()*.18);set('blurAmount',structured?.04+rand()*.09:.08+rand()*.2);set('heroBlur',structured?.01+rand()*.05:.05+rand()*.1);set('debrisBlur',structured?.08+rand()*.13:.12+rand()*.22);}
 if(!$('lockMaterial').checked){qualityPending=v('qualityBias')>.6&&structured;set('macroReserve',p.world>=30?.30+rand()*.10:structured?.38+rand()*.16:.14+rand()*.20);set('macroCount',structured?2+Math.floor(rand()*3):1+Math.floor(rand()*3));set('materialMode',p.material);set('grid',Math.round(pick(p.grid)));set('materialMembers',Math.round(pick(p.members)));set('merge',pick(p.merge));set('locality',p.material===7?.95:p.material===8?.8:.15+rand()*.4);set('separation',p.material===7?0:.12+rand()*.8);set('diversity',p.material===7?.3:.5+rand());set('sourceBias',Math.floor(rand()*8));set('emphasis',.15+rand()*.8);}
 if(!locked.motion){const c=v('clarityBias');if(structured){set('smear',.01+rand()*.055*(1-c*.7));set('stretch',.04+rand()*.20*(1-c*.5));set('rotation',.18+rand()*.46);}else{set('smear',v('smear')*(1-c*.8));set('stretch',v('stretch')*(1-c*.45));}}
 if(!locked.scale){const c=v('clarityBias');set('sharpness',Math.max(v('sharpness'),.82+.18*c));set('abstraction',v('abstraction')*(1-c*.55));if(structured){set('sharpness',Math.max(v('sharpness'),.88+rand()*.12));set('intactScale',1.15+rand()*1.35);}}
 $('lookReadout').textContent=$('world').selectedOptions[0].textContent+' · '+$('materialMode').selectedOptions[0].textContent;
}
const MATERIALS=[
 {name:'Micro shards',grid:[96,128],members:[12,32],merge:[0,.16],diversity:[.1,.5],locality:[.8,1],separation:[.1,.35]},
 {name:'Mixed structural masses',grid:[12,30],members:[220,900],merge:[.15,.55],diversity:[.85,1.5],locality:[.3,.8],separation:[.1,.5]},
 {name:'Cross-region hybrids',grid:[28,65],members:[48,200],merge:[.65,.98],diversity:[.65,1.4],locality:[0,.25],separation:[.2,.75]},
 {name:'Chromatic composites',grid:[30,78],members:[36,150],merge:[.6,.95],diversity:[.35,1.2],locality:[.05,.6],separation:[.15,.65]},
 {name:'Height territories',grid:[32,90],members:[96,400],merge:[.35,.9],diversity:[.5,1.2],locality:[.15,.65],separation:[.25,.8]},
 {name:'Strip grafts',grid:[24,65],members:[90,420],merge:[.45,.95],diversity:[.5,1.45],locality:[.15,.65],separation:[.3,1]},
 {name:'Disconnected relics',grid:[14,44],members:[120,600],merge:[.7,1],diversity:[.75,1.5],locality:[.05,.4],separation:[.6,1]}
];
let materialBag=[],lastMaterial=-1;
function randomMaterial(rand){
 if(!materialBag.length){materialBag=Array.from({length:MATERIALS.length},(_,i)=>i);for(let i=materialBag.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[materialBag[i],materialBag[j]]=[materialBag[j],materialBag[i]]}if(materialBag.at(-1)===lastMaterial)[materialBag[0],materialBag[materialBag.length-1]]=[materialBag[materialBag.length-1],materialBag[0]];}
 const idx=materialBag.pop();lastMaterial=idx;const p=MATERIALS[idx];
 const set=(k,x)=>{const el=$(k);el.value=String(x);el.dispatchEvent(new Event('input'))};
 const pick=r=>r[0]+(r[1]-r[0])*rand();
 set('materialMode',idx);set('grid',Math.round(pick(p.grid)));set('materialMembers',Math.round(pick(p.members)));
 for(const k of ['merge','diversity','locality','separation'])set(k,pick(p[k]));
 set('sourceBias',Math.floor(rand()*8));set('emphasis',.25+rand()*.95);
}
function materialOptions(){return {macroReserve:v('macroReserve'),macroCount:v('macroCount'),fusion:v('crossFusion'),quality:qualityPending?v('qualityBias'):0,retention:[7,8,9].includes(v('materialMode'))?v('architectureBias'):0,mode:v('materialMode'),grid:v('grid'),members:v('materialMembers'),merge:v('merge'),diversity:v('diversity'),locality:v('locality'),separation:v('separation'),bias:v('sourceBias'),emphasis:v('emphasis'),seed}}
function requestMaterial(data=null){
 if(!materialWorker)materialWorker=new Worker(new URL('./regroup-worker.js',import.meta.url),{type:'module'});
 const id=++materialRequest,options=materialOptions();
 return new Promise((resolve,reject)=>{
  materialWorker.onmessage=e=>{if(e.data.id!==id)return;materialWorker.onmessage=null;materialWorker.onerror=null;e.data.error?reject(Error(e.data.error)):resolve(e.data.result)};
  materialWorker.onerror=e=>{materialWorker.terminate();materialWorker=null;sourceCached=false;reject(Error(e.message||'Material worker failed'))};
  materialWorker.postMessage({id,data,options},data?[data.buffer]:[]);
 });
}
function updateMaterialReadout(g){state.macroCount=g.macroCount||0;state.macroShare=g.macroShare||0;$('materialReadout').textContent=$('materialMode').selectedOptions[0].textContent+' · '+g.groups.toLocaleString()+' fragments · '+g.hybrids.toLocaleString()+' hybrids · '+(g.intact||0).toLocaleString()+' intact · largest '+g.maxGroup.toLocaleString()+' Gaussians · '+Math.round((g.coherentShare||0)*100)+'% coherent material · '+(g.crossGroups||0)+' cross-scan groups · '+state.macroCount+' large preserved regions · '+Math.round(state.macroShare*100)+'% main material reserved';}
async function regroupMaterial(){
 if(!ready||!sourceCached||loading||regrouping)return;
 regrouping=true;const wasPlaying=playing;playing=false;const buttons=['file','replaceFiles','addFiles','demo','rebuild','recombine','random','randomLook','structuredSeed','abstractSeed','mutate','save','play','original','reset'];for(const k of buttons)$(k).disabled=true;
 status('Recombining cached source material…');
 try{const g=await requestMaterial();qualityPending=false;setup(g.data);count=g.count;groupCount=g.groups;perm=permutation(seed,groupCount);original=false;morph=morphTarget=0;Object.assign(state,{count:count+coverageCount,groups:groupCount,hybrids:g.hybrids,patches:g.patches,maxGroup:g.maxGroup});updateMaterialReadout(g);status((count+coverageCount).toLocaleString()+' real Gaussians / '+g.groups.toLocaleString()+' composite fragments · source cached · no generated background');dirty=true;}
 catch(e){qualityPending=false;state.error=e.message;status('Regroup failed: '+e.message+' — reload the PLY if needed');console.error(e);}
 finally{regrouping=false;playing=wasPlaying;for(const k of buttons)$(k).disabled=false;$('recombine').disabled=!sourceCached;$('play').textContent=playing?'Pause':'Play';dirty=true;}
}
const FAMILY_NAMES=['Structural','Painterly','Geological','Chromatic','Eroded','Collisional'];
function currentFamily(s=seed){return v('compositionFamily')||1+(s%10000)%6;}
function updateFamilyReadout(){$('lookReadout').textContent=FAMILY_NAMES[currentFamily()-1]+' · '+$('world').selectedOptions[0].textContent;}
function newSeed(force=false,preference=null,keepFamily=false){
 if(!ready||loading||regrouping)return;
 mutation=0;mutationUndo=null;$('undoMutate').disabled=true;
 let next;const previous=currentFamily(),allowed=preference===true?[1,3,6]:preference===false?[2,4,5]:[1,2,3,4,5,6];
 do{next=crypto.getRandomValues(new Uint32Array(1))[0]%1000000}while(next===seed||(!v('compositionFamily')&&(keepFamily?currentFamily(next)!==previous:(!allowed.includes(currentFamily(next))||currentFamily(next)===previous))));
 seed=next;
 if(!$('radicalSeeds').checked&&!$('lockLayout').checked){const worlds=[30,31,32,33,34,35];$('compositionFamily').value='0';$('world').value=String(worlds[Math.floor(hash(seed)*worlds.length)]);}
 updateFamilyReadout();perm=permutation(seed,groupCount);time=16+hash(seed)*90;original=false;morph=morphTarget=0;fill=1.45;coverageCheck=0;$('original').textContent='Reassemble sources';dirty=true;
 if(sourceCached&&(force===true||($('rebuildOnSeed').checked&&!$('lockMaterial').checked)))regroupMaterial();
 else status('New composition · seed '+seed+' · cached source grouping retained for instant response');
}
canvas.addEventListener('pointerdown',e=>{if(pointers.size===0&&e.button===0)press={id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now()};else press=null;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===2||e.button===1};if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={dist:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),x:(a.x+b.x)/2,y:(a.y+b.y)/2}}});
canvas.addEventListener('pointermove',e=>{if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>5)press=null;if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const r=canvas.getBoundingClientRect();
 if(pointers.size===2&&pinch&&!original){const [a,b]=[...pointers.values()],d=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),x=(a.x+b.x)/2,y=(a.y+b.y)/2;if(explore){orbitDistance=clamp(orbitDistance*pinch.dist/d,.7,10);orbitPanX+=(x-pinch.x)/Math.max(1,r.width);orbitPanY-=(y-pinch.y)/Math.max(1,r.height);pinch={dist:d,x,y};dirty=true;return;}const [px,py]=canvasPoint(pinch.x,pinch.y);setViewZoom(viewZoom*d/pinch.dist,px,py);viewX-=(x-pinch.x)/Math.max(1,r.width)/viewZoom;viewY+=(y-pinch.y)/Math.max(1,r.height)/viewZoom;syncView();pinch={dist:d,x,y};return}
 if(!drag||pointers.size!==1)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;if(explore&&!original){if(drag.pan){orbitPanX+=dx/Math.max(1,r.width);orbitPanY-=dy/Math.max(1,r.height);}else{orbitYaw+=dx*.007;orbitPitch=clamp(orbitPitch+dy*.007,-1.48,1.48);}dirty=true;}else if(!original){viewX-=dx/Math.max(1,r.width)/viewZoom;viewY+=dy/Math.max(1,r.height)/viewZoom;syncView()}else if(drag.pan){panX-=dx*.003*zoom;panY-=dy*.003*zoom}else{az-=dx*.008;el=clamp(el+dy*.008,-1.48,1.48)}dirty=true});
for(const n of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(n,e=>{if(e.type==='pointerup'&&press&&press.id===e.pointerId&&pointers.size===1&&performance.now()-press.at<450){toggleMorph()}press=null;pointers.delete(e.pointerId);pinch=null;const a=[...pointers.values()][0];drag=a?{...a,pan:false}:null});
canvas.addEventListener('contextmenu',e=>e.preventDefault());canvas.addEventListener('wheel',e=>{e.preventDefault();if(original){zoom=clamp(zoom*Math.exp(e.deltaY*.001),.5,18);dirty=true}else if(explore){orbitDistance=clamp(orbitDistance*Math.exp(e.deltaY*.001),.7,10);dirty=true;}else{const [x,y]=canvasPoint(e.clientX,e.clientY);setViewZoom(viewZoom*Math.exp(-e.deltaY*.0015),x,y)}},{passive:false});
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;playing=false;status('GPU context lost. Reload with lower Gaussian density.');state.error='context lost'});document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){playing=false;$('play').textContent='Play'}});window.addEventListener('keydown',e=>{if(!ready||regrouping||['INPUT','SELECT','BUTTON','TEXTAREA'].includes(document.activeElement?.tagName))return;if(e.code==='Space'){e.preventDefault();toggle()}if(e.key.toLowerCase()==='s')still();if(e.key.toLowerCase()==='r')randomLook();if(e.key.toLowerCase()==='n')seedAction();if(e.key.toLowerCase()==='m')mutateLook()});
const GAUSSIAN_PRESETS={crisp:{footprint:.72,splatLimit:.16,streakControl:.82,densitySupport:.46,pointVariation:.46},balanced:{footprint:.90,splatLimit:.28,streakControl:.64,densitySupport:.65,pointVariation:.58},painterly:{footprint:1.14,splatLimit:.62,streakControl:.20,densitySupport:.82,pointVariation:.76}};
const SOFTNESS_PRESETS={"crisp":{"blurAmount":0.16,"blurVariation":0.48,"heroBlur":0.12,"debrisBlur":0.4,"blurShield":0.98,"clarityBias":0.96,"sharpness":0.99,"detailClarity":0.95,"smear":0.015},"balanced":{"blurAmount":0.34,"blurVariation":0.68,"heroBlur":0.22,"debrisBlur":0.65,"blurShield":0.94,"clarityBias":0.82,"sharpness":0.96,"detailClarity":0.9,"smear":0.03},"painterly":{"blurAmount":0.76,"blurVariation":0.85,"heroBlur":0.55,"debrisBlur":0.95,"blurShield":0.72,"clarityBias":0.25,"sharpness":0.76,"detailClarity":0.64,"smear":0.13}};
for(const button of document.querySelectorAll('[data-softness]'))button.addEventListener('click',()=>{for(const [key,value] of Object.entries({...SOFTNESS_PRESETS[button.dataset.softness],...GAUSSIAN_PRESETS[button.dataset.softness]})){const el=$(key);el.value=String(value);el.dispatchEvent(new Event('input'));}dirty=true;});
for(const el of document.querySelectorAll('input[type=range],select')){const out=el.parentElement.querySelector('output'),update=()=>{if(out)out.textContent=el.tagName==='SELECT'?(el.selectedOptions[0]?.textContent||''):Number(el.value).toFixed(Number(el.step)>=1?0:2);dirty=true};el.addEventListener('input',update);el.addEventListener('change',update);update()}requestAnimationFrame(tick);

for(const id of ['mode','scaleFamily','densityFamily','motionFamily','compositionFamily','world'])$(id).addEventListener('change',()=>{updateFamilyReadout();dirty=true});
updateFamilyReadout();

const V29_BASE_ART={familyStrength:.98,materialVariance:.60,colourSeparation:.82,fieldFill:.08,sweepStrength:.04,excavationDepth:.42,anchorPresence:.98,brushScale:.34,regionalContrast:.98,quietRegions:.96,painterlyFlow:.35,colourCohesion:.44,edgeDissolve:.17,opacityHierarchy:.98,heroOpacity:1,mediumOpacity:.72,fineOpacity:.14,macroScale:.42,architectureBias:.99,detailClarity:1,hierarchy:.98,structure:.99,abstraction:.10,qualityBias:.98,materialVisibility:.74,heroScale:.52,intactScale:1.24,worldContrast:.98,negativeSpace:.42,anchorCount:3,territorySplit:.56,layoutStrength:.99,featureScale:2.2,macroContrast:1.28,direction:-8,sharpness:1,size:1.10,opacity:1,spread:.78,cohesion:.92,randomness:.60,extremes:.72,regions:.72,regionalScale:.46,compositionVariation:.52,scaleRange:.72,footprint:.76,splatLimit:.15,streakControl:.92,densitySupport:.40,pointVariation:.36,blurAmount:.025,blurVariation:.24,heroBlur:.01,debrisBlur:.09,blurShield:.999,clarityBias:1,smear:.01,stretch:.07,rotation:.18,seedStyle:.70};
const ART_PRESETS={
 monumental:{...V29_BASE_ART,compositionFamily:1,world:30,mode:16,scaleFamily:2,densityFamily:1,motionFamily:4,negativeSpace:.42,anchorCount:2,heroScale:.54,macroScale:.42,direction:-12},
 tectonic:{...V29_BASE_ART,compositionFamily:6,world:31,mode:22,scaleFamily:2,densityFamily:1,motionFamily:4,negativeSpace:.40,anchorCount:3,heroScale:.52,macroScale:.44,direction:24,materialVariance:.64},
 suspended:{...V29_BASE_ART,compositionFamily:1,world:32,mode:20,scaleFamily:2,densityFamily:2,motionFamily:1,negativeSpace:.48,anchorCount:4,heroScale:.50,macroScale:.40,direction:-6,fineOpacity:.12},
 territories:{...V29_BASE_ART,compositionFamily:4,world:33,mode:17,scaleFamily:1,densityFamily:1,motionFamily:3,negativeSpace:.36,anchorCount:3,heroScale:.48,macroScale:.40,direction:0,colourSeparation:.94,colourCohesion:.72},
 ruined:{...V29_BASE_ART,compositionFamily:3,world:34,mode:24,scaleFamily:2,densityFamily:1,motionFamily:4,negativeSpace:.42,anchorCount:3,heroScale:.52,macroScale:.44,direction:-8,excavationDepth:.56},
 dense:{...V29_BASE_ART,compositionFamily:6,world:35,mode:18,scaleFamily:2,densityFamily:0,motionFamily:2,negativeSpace:.30,anchorCount:4,heroScale:.50,macroScale:.42,direction:12,fineOpacity:.20}
};
const ART_REBUILD_KEYS=new Set(['materialMode','grid','materialMembers','merge','locality','separation','diversity','macroReserve','macroCount','sourceBias','emphasis']);
for(const b of document.querySelectorAll('[data-art]'))b.addEventListener('click',()=>{
 const settings=b.dataset.art==='reset'?ART_PRESETS.monumental:ART_PRESETS[b.dataset.art];
 if(!settings)return;
 let needsRebuild=false;
 for(const [id,value] of Object.entries(settings)){
  const el=$(id);if(!el)continue;
  el.value=String(value);el.dispatchEvent(new Event('input'));
  if(ART_REBUILD_KEYS.has(id))needsRebuild=true;
 }
 updateFamilyReadout();
 $('lookReadout').textContent=$('world').selectedOptions[0].textContent+' · '+$('materialMode').selectedOptions[0].textContent;
 if(needsRebuild&&sourceCached)regroupMaterial();else dirty=true;
});