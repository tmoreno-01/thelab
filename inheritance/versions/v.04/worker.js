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
function progress(message,pct){self.postMessage({type:"progress",message,pct:pct===undefined?null:pct});}
async function loadAssets(){
 let cache=null;try{cache=await caches.open("lifeafterlogic-inheritance-v04-"+REVISION);}catch{}
 const files=new Map();let loaded=0,lastPct=-1;
 for(const [path,expectedSize] of Object.entries(ASSET_SIZES)){
  const url=new URL(path,MODEL_ROOT).href;let blob;
  try{const cached=await cache?.match(url);blob=await cached?.blob();if(blob?.size!==expectedSize){blob=undefined;if(cached)await cache.delete(url);}}catch{}
  const report=bytes=>{const pct=Math.floor((loaded+bytes)/TOTAL_BYTES*100);if(pct!==lastPct){progress("Downloading model assets",pct);lastPct=pct;}};
  if(!blob){
   const response=await fetch(url);if(!response.ok)throw new Error("Could not download model file "+path+" ("+response.status+").");
   if(!response.body)throw new Error("Streaming downloads are unavailable for "+path+".");
   const reader=response.body.getReader(),chunks=[];let received=0;
   try{for(;;){const part=await reader.read();if(part.done)break;received+=part.value.byteLength;if(received>expectedSize)throw new Error("Unexpected file size for "+path+".");chunks.push(part.value);report(received);}}finally{try{reader.releaseLock();}catch{}}
   blob=new Blob(chunks);if(blob.size!==expectedSize)throw new Error("The download of "+path+" was incomplete. Press Retry to try again.");
   try{await cache?.put(url,new Response(blob));}catch{}
  }
  report(blob.size);loaded+=blob.size;files.set(path,blob);
 }
 const readJson=async path=>JSON.parse(await files.get(path).text());
 const manifest=await readJson("manifest.json");
 const tokenizer=new CLIPTokenizer(await readJson("tokenizer/tokenizer.json"),await readJson("tokenizer/tokenizer_config.json"));
 return {files,manifest,tokenizer};
}
async function runModel(files,name,inputs,outputName,shape){
 let session=null,outputs=null;
 try{
  const graph=new Uint8Array(await files.get(name).arrayBuffer());
  session=await InferenceSession.create(graph,{
   executionProviders:[{name:"webgpu",preferredLayout:"NCHW"}],
   graphOptimizationLevel:"all",
   externalData:[{path:name+".data",data:files.get(name+".data")}]
  });
  outputs=await session.run(inputs);const output=outputs[outputName];
  if(!output||output.dims.join(",")!==shape.join(","))throw new Error("The model returned an unexpected "+outputName+" tensor.");
  const data=await output.getData();
  if(output.type==="float16"&&data instanceof Uint16Array)return Float32Array.from(new Float16Array(data.buffer,data.byteOffset,data.length));
  return Float32Array.from(data);
 }finally{
  for(const tensor of Object.values(inputs))try{tensor.dispose();}catch{}
  for(const tensor of Object.values(outputs||{}))try{tensor.dispose();}catch{}
  if(session)try{await session.release();}catch{}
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
async function generate(prompt,seed){
 const {files,manifest,tokenizer}=assets;
 progress("Encoding visual lineage",null);
 const scheduler=manifest.scheduler,models=manifest.models;
 const tokenized=tokenizer([prompt],{padding:"max_length",truncation:true,max_length:TOKEN_COUNT});
 const embeddings=await runModel(files,models.textEncoder,{
  input_ids:new Tensor("int32",Int32Array.from(tokenized.input_ids.data,Number),[1,TOKEN_COUNT])
 },"encoder_hidden_states",[1,TOKEN_COUNT,768]);
 progress("Generating new image",null);
 const initial=gaussianNoise(4*64*64,seed).map(value=>value*scheduler.initNoiseSigma);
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
 return canvas.convertToBlob({type:"image/webp",quality:0.94});
}
let queue=Promise.resolve();
self.onmessage=event=>{
 const data=event.data;
 queue=queue.then(async()=>{
  if(data.type==="init"){if(!loading)loading=initialize().catch(error=>{assets=null;loading=null;throw error;});await loading;self.postMessage({type:"ready"});return;}
  if(data.type==="generate"){if(!assets)throw new Error("The model is not loaded.");const started=performance.now();const blob=await generate(data.prompt,data.seed>>>0);self.postMessage({type:"result",blob,ms:performance.now()-started,seed:data.seed});return;}
 }).catch(error=>self.postMessage({type:"error",message:error&&error.message?error.message:String(error)}));
};
