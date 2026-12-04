'use strict';
// Inference remains on the visitor's device. The remote hosts only serve static weights and runtime.
const CDN='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const MODEL='https://huggingface.co/onnxmodelzoo/udnie-9/resolve/main/udnie-9.onnx';
let session=null,provider='';
function status(message){postMessage({type:'status',message});}
async function init(){
 status('Loading browser inference runtime…');
 importScripts(CDN+'ort.webgpu.min.js');
 ort.env.wasm.wasmPaths=CDN;ort.env.wasm.numThreads=1;
 status('Downloading the compact 6.6 MB neural model…');
 const response=await fetch(MODEL,{cache:'default'});if(!response.ok)throw new Error('Model download failed ('+response.status+')');
 const model=new Uint8Array(await response.arrayBuffer());if(model.byteLength>10*1024*1024||model.byteLength<1000000)throw new Error('Unexpected model size');
 status('Initialising neural inference…');
 if(self.navigator.gpu){
  try{session=await ort.InferenceSession.create(model,{executionProviders:['webgpu','wasm'],graphOptimizationLevel:'all'});provider='GPU preferred';}catch(e){session=null;}
 }
 if(!session){session=await ort.InferenceSession.create(model,{executionProviders:['wasm'],graphOptimizationLevel:'all'});provider='WASM CPU';}
 // Smoke test the actual graph before announcing readiness.
 const x=new ort.Tensor('float32',new Float32Array(3*224*224).fill(100),[1,3,224,224]);
 let output;
 try{output=await session.run({[session.inputNames[0]]:x});}
 catch(e){if(provider==='WASM CPU')throw e;await session.release();session=await ort.InferenceSession.create(model,{executionProviders:['wasm'],graphOptimizationLevel:'all'});provider='WASM CPU';output=await session.run({[session.inputNames[0]]:x});}
 finally{x.dispose();}
 const out=output[session.outputNames[0]];if(!out||out.data.length!==3*224*224)throw new Error('Unsupported model dimensions');for(const v of Object.values(output))v.dispose();
 postMessage({type:'ready',provider});
}
self.onmessage=async e=>{const d=e.data;try{
 if(d.type==='init'){await init();return;}
 if(d.type==='infer'&&session){const start=performance.now();const tensor=new ort.Tensor('float32',new Float32Array(d.buffer),[1,3,224,224]);let results;
 try{results=await session.run({[session.inputNames[0]]:tensor});const out=results[session.outputNames[0]];const data=new Float32Array(out.data);postMessage({type:'result',epoch:d.epoch,ms:performance.now()-start,buffer:data.buffer},[data.buffer]);}finally{tensor.dispose();if(results)for(const v of Object.values(results))v.dispose();}
 }
}catch(err){postMessage({type:'error',message:err instanceof Error?err.message:String(err)});}};