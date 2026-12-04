import { CLIPTokenizer } from "https://esm.sh/@huggingface/transformers@4.2.0?bundle";
import { env, InferenceSession, Tensor } from "https://esm.sh/onnxruntime-web@1.29.0/webgpu?bundle";
const REVISION="14cff72356365c3586ee38a2237332525889b69c";
const MODEL_ROOT="https://huggingface.co/utkucoban/NanoDiffuser/resolve/"+REVISION+"/";
const ASSET_SIZES={
 "manifest.json":679,
 "tokenizer/tokenizer.json":3642073,
 "tokenizer/tokenizer_config.json":391,
 "text_encoder_q4.onnx":165192,
 "text_encoder_q4.onnx.data":66276792,
 "unet_mixed_q4q8.onnx":58597136,
 "unet_mixed_q4q8.onnx.data":269300480,
 "vae_decoder_fp16.onnx":29879,
 "vae_decoder_fp16.onnx.data":2441088
};
const TOTAL_BYTES=Object.values(ASSET_SIZES).reduce((a,b)=>a+b,0);
const LATENT_SHAPE=[1,4,64,64],TOKEN_COUNT=77,IMAGE_SIZE=512;
let assets=null,loading=null;
const sessions=new Map();let retainSessions=true;
function progress(message,pct){self.postMessage({type:"progress",message,pct:pct===undefined?null:pct});}
async function loadAssets(){
 let cache=null;try{cache=await caches.open("lifeafterlogic-inheritance-v04-"+REVISION);}catch{}
 const files=new Map(),entries=Object.entries(ASSET_SIZES),counts=new Map();let next=0,lastPct=-1;
 function report(path,n){counts.set(path,n);const pct=Math.floor([...counts.values()].reduce((a,b)=>a+b,0)/TOTAL_BYTES*100);if(pct!==lastPct){lastPct=pct;progress("Loading model assets",pct);}}
 async function download(path,size){
  const url=new URL(path,MODEL_ROOT).href;let blob;
  try{const cached=await cache?.match(url);blob=await cached?.blob();if(blob?.size!==size){blob=undefined;if(cached)await cache.delete(url);}}catch{}
  if(!blob){const r=await fetch(url);if(!r.ok||!r.body)throw Error("Download failed: "+path+" ("+r.status+")");const reader=r.body.getReader(),parts=[];let received=0;
   try{for(;;){const {value,done}=await reader.read();if(done)break;received+=value.byteLength;if(received>size)throw Error("Unexpected file size: "+path);parts.push(value);report(path,received);}}finally{try{reader.releaseLock();}catch{}}
   blob=new Blob(parts);if(blob.size!==size)throw Error("Incomplete download: "+path);
   try{await cache?.put(url,new Response(blob));}catch{}
  }
  files.set(path,blob);report(path,size);
 }
 async function lane(){while(next<entries.length){const [path,size]=entries[next++];await download(path,size);}}
 await Promise.all([lane(),lane(),lane()]);
 const readJson=async path=>JSON.parse(await files.get(path).text());
 return {files,manifest:await readJson("manifest.json"),tokenizer:new CLIPTokenizer(await readJson("tokenizer/tokenizer.json"),await readJson("tokenizer/tokenizer_config.json"))};
}
async function clearSessions(){for(const s of sessions.values())try{await s.release();}catch{}sessions.clear();}
async function runModel(files,name,inputs,outputName,shape){
 let session=null,outputs=null;
 async function acquire(){
  if(sessions.has(name))return sessions.get(name);
  const s=await InferenceSession.create(new Uint8Array(await files.get(name).arrayBuffer()),{
   executionProviders:[{name:"webgpu",preferredLayout:"NCHW"}],graphOptimizationLevel:"all",
   externalData:[{path:name+".data",data:files.get(name+".data")}]
  });
  if(retainSessions)sessions.set(name,s);
  return s;
 }
 try{
  try{session=await acquire();outputs=await session.run(inputs);}
  catch(err){
   if(!retainSessions)throw err;
   retainSessions=false;await clearSessions();session=null;
   progress("GPU memory fallback: sequential sessions",null);
   session=await acquire();outputs=await session.run(inputs);
  }
  const output=outputs[outputName];
  if(!output||output.dims.join(",")!==shape.join(","))throw Error("Unexpected "+outputName+" tensor");
  const data=await output.getData();
  return Float32Array.from(output.type==="float16"&&data instanceof Uint16Array?new Float16Array(data.buffer,data.byteOffset,data.length):data);
 }finally{
  for(const t of Object.values(inputs))try{t.dispose();}catch{}
  for(const t of Object.values(outputs||{}))try{t.dispose();}catch{}
  if(session&&!retainSessions)try{await session.release();}catch{}
 }
}
function randomGenerator(seed){
 let state=seed>>>0;
 return function(){state=(state+0x6D2B79F5)|0;let t=Math.imul(state^(state>>>15),1|state);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296;};
}
function gaussianNoise(length,seed){
 const random=randomGenerator(seed),noise=new Float32Array(length);
 for(let i=0;i<length;i+=2){const u=Math.max(1e-8,random()),v=random(),radius=Math.sqrt(-2*Math.log(u)),angle=2*Math.PI*v;noise[i]=radius*Math.cos(angle);noise[i+1]=radius*Math.sin(angle);}
 return noise;
}
function halfTensor(values,shape){return new Tensor("float16",Float16Array.from(values),shape);}
async function initialize(){
 progress("Checking WebGPU support",0);
 if(typeof Float16Array!=="function")throw new Error("This browser does not support Float16Array. Try an up-to-date version of Chrome or Edge.");
 if(!navigator.gpu)throw new Error("WebGPU is unavailable in this browser. Try current Chrome or Edge with hardware acceleration enabled.");
 const adapter=await navigator.gpu.requestAdapter({powerPreference:"high-performance"});
 if(!adapter)throw new Error("No compatible WebGPU adapter was found.");
 if(!adapter.features.has("shader-f16"))throw new Error("This GPU does not support shader-f16, which NanoDiffuser requires.");
 env.wasm.numThreads=1;
 env.wasm.wasmPaths={wasm:"https://cdn.jsdelivr.net/npm/onnxruntime-web@1.29.0/dist/ort-wasm-simd-threaded.asyncify.wasm"};
 env.webgpu.powerPreference="high-performance";
 progress("Preparing local diffusion model",0);
 assets=await loadAssets();
 progress("Model ready",100);
}

const L=4*64*64, F=16, SMALL=64;
let dna=null,ancestors=[],embedding=null,embedCache=new Map(),lastPixels=null,stepNo=0;
const lerp=(a,b,t)=>a+(b-a)*t,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function resetLineage(){dna=null;ancestors=[];embedding=null;lastPixels=null;stepNo=0;}
function inheritNoise(seed,amount){
 const random=randomGenerator(seed^0x9e3779b9),fresh=gaussianNoise(L,seed);
 if(!dna){dna=fresh;ancestors.push(dna.slice());return dna;}
 const next=new Float32Array(L),old=ancestors.length>2&&stepNo%5===0?ancestors[Math.floor(random()*Math.max(1,ancestors.length-2))]:null;
 const cx=random()*64,cy=random()*64,r=12+random()*21;
 const a=clamp(amount,.045,.31);
 for(let i=0;i<L;i++){
  const x=i%64,y=Math.floor(i/64)%64;
  const dx=Math.min(Math.abs(x-cx),64-Math.abs(x-cx)),dy=Math.min(Math.abs(y-cy),64-Math.abs(y-cy));
  const m=old?.[i]!==undefined?.13*Math.exp(-(dx*dx+dy*dy)/(2*r*r)):0;
  const k=Math.sqrt(1-a*a);
  next[i]=k*(dna[i]*(1-m)+ (old?old[i]*m:0))/Math.sqrt((1-m)*(1-m)+m*m)+a*fresh[i];
 }
 let mean=0,sq=0;for(const v of next)mean+=v;mean/=L;for(const v of next)sq+=(v-mean)**2;const scale=Math.sqrt(sq/L)||1;for(let i=0;i<L;i++)next[i]=(next[i]-mean)/scale;
 dna=next;if(stepNo%4===0){ancestors.push(dna.slice());if(ancestors.length>14)ancestors.splice(1+Math.floor(random()*12),1);}
 return dna;
}
async function encode(prompt){
 if(embedCache.has(prompt))return embedCache.get(prompt);
 const {files,manifest,tokenizer}=assets,ids=tokenizer([prompt],{padding:"max_length",truncation:true,max_length:TOKEN_COUNT}).input_ids;
 const result=await runModel(files,manifest.models.textEncoder,{input_ids:new Tensor("int32",Int32Array.from(ids.data,Number),[1,TOKEN_COUNT])},"encoder_hidden_states",[1,TOKEN_COUNT,768]);
 embedCache.set(prompt,result);if(embedCache.size>20)embedCache.delete(embedCache.keys().next().value);return result;
}
function luminance(rgba){
 const out=new Float32Array(SMALL*SMALL);
 for(let y=0;y<SMALL;y++)for(let x=0;x<SMALL;x++){let sum=0;for(let dy=0;dy<8;dy+=2)for(let dx=0;dx<8;dx+=2){const i=((y*8+dy)*512+x*8+dx)*4;sum+=rgba[i]*.299+rgba[i+1]*.587+rgba[i+2]*.114;}out[y*SMALL+x]=sum/16;}
 return out;
}
function flow(a,b){
 const out=new Uint8Array(F*F*4),get=(im,x,y)=>im[clamp(y,0,SMALL-1)*SMALL+clamp(x,0,SMALL-1)];
 for(let gy=0;gy<F;gy++)for(let gx=0;gx<F;gx++){
  const x=gx*4+2,y=gy*4+2;let best=Infinity,bx=0,by=0,zero=0;
  for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
   let cost=0;for(let py=-3;py<=3;py+=2)for(let px=-3;px<=3;px+=2){const av=get(a,x+px,y+py)-get(a,x,y)*.35,bv=get(b,x+dx+px,y+dy+py)-get(b,x+dx,y+dy)*.35;cost+=Math.abs(av-bv);}
   if(!dx&&!dy)zero=cost;cost+=(dx*dx+dy*dy)*2.2;if(cost<best){best=cost;bx=dx;by=dy;}
  }
  const confidence=clamp((zero-best)/(zero+20),0,1),i=(gy*F+gx)*4;
  out[i]=Math.round(128+bx*24*confidence);out[i+1]=Math.round(128-by*24*confidence);out[i+2]=Math.round(confidence*255);out[i+3]=255;
 }
 return out;
}

async function generate(prompt,seed,amount){
 const {files,manifest,tokenizer}=assets;
 progress("Encoding visual lineage",null);
 const scheduler=manifest.scheduler,models=manifest.models;
 const target=await encode(prompt);
 if(!embedding)embedding=target.slice();else{const alpha=.18+amount*.16;for(let i=0;i<embedding.length;i++)embedding[i]=lerp(embedding[i],target[i],alpha);}
 const embeddings=embedding;
 progress("Generating new image",null);
 stepNo++;const initial=inheritNoise(seed,amount).map(value=>value*scheduler.initNoiseSigma);
 const prediction=await runModel(files,models.unet,{
  sample:halfTensor(initial.map(value=>value*scheduler.modelInputScale),LATENT_SHAPE),
  timestep:new Tensor("float32",Float32Array.of(scheduler.timestep),[1]),
  encoder_hidden_states:halfTensor(embeddings,[1,TOKEN_COUNT,768])
 },"noise_pred",LATENT_SHAPE);
 const latent=initial.map((value,index)=>scheduler.sampleCoefficient*value+scheduler.outputCoefficient*prediction[index]);
 progress("Decoding image",null);
 const decoded=await runModel(files,models.decoder,{latent:halfTensor(latent,LATENT_SHAPE)},"image",[1,3,IMAGE_SIZE,IMAGE_SIZE]);
 const pixels=IMAGE_SIZE*IMAGE_SIZE,rgba=new Uint8ClampedArray(pixels*4);
 for(let i=0;i<pixels;i++){rgba[i*4]=Math.round(Math.max(0,Math.min(1,decoded[i]))*255);rgba[i*4+1]=Math.round(Math.max(0,Math.min(1,decoded[i+pixels]))*255);rgba[i*4+2]=Math.round(Math.max(0,Math.min(1,decoded[i+pixels*2]))*255);rgba[i*4+3]=255;}
 const canvas=new OffscreenCanvas(IMAGE_SIZE,IMAGE_SIZE),context=canvas.getContext("2d");
 context.putImageData(new ImageData(rgba,IMAGE_SIZE,IMAGE_SIZE),0,0);
 const next=luminance(rgba),forward=lastPixels?flow(lastPixels,next):null,backward=lastPixels?flow(next,lastPixels):null;lastPixels=next;
 return {blob:await canvas.convertToBlob({type:"image/png"}),forward,backward,ancestors:ancestors.length,retained:retainSessions};
}
let queue=Promise.resolve();
self.onmessage=event=>{
 const data=event.data;
 queue=queue.then(async()=>{
  if(data.type==="init"){if(!loading)loading=initialize().catch(error=>{assets=null;loading=null;throw error;});await loading;self.postMessage({type:"ready"});return;}
  if(data.type==="reset"){resetLineage();return;}
  if(data.type==="generate"){if(!assets)throw Error("The model is not loaded.");const started=performance.now();const result=await generate(data.prompt,data.seed>>>0,Math.max(.045,Math.min(.31,Number(data.amount)||.14)));self.postMessage({type:"result",...result,ms:performance.now()-started,seed:data.seed});return;}
 }).catch(error=>self.postMessage({type:"error",message:error&&error.message?error.message:String(error)}));
};
