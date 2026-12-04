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

const N=224,P=N*N,K=12,H=32,S=48,Q=S*S;
let rng=Math.random,epoch=0,gen=0,updates=0,state=null,archive=[],quiet=0,energy=20,phase=0,code=null,w1,b1,w2,b2;
const clamp=(x,a=0,b=255)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
function randomFor(s){return ()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
function latent(){return Array.from({length:4},()=>rng()*2-1);}
function seed(){
 const pal=[[12,21,28],[43,67,72],[116,150,140],[207,196,157],[226,216,184],[116,63,57]];
 const mode=Math.floor(rng()*4),a=rng()*6.283,cx=.25+rng()*.5,cy=.25+rng()*.5,freq=2+rng()*5,shift=rng()*6.283;
 const out=new Float32Array(P*3);for(let y=0;y<N;y++)for(let x=0;x<N;x++){const u=x/N-cx,v=y/N-cy,r=Math.hypot(u,v),t=Math.atan2(v,u),q=u*Math.cos(a)+v*Math.sin(a),j=-u*Math.sin(a)+v*Math.cos(a);let field;
 if(mode===0)field=Math.sin(23*r+3*Math.sin(t*3+shift)+7*q);
 else if(mode===1)field=Math.sin(freq*8*q+2*Math.sin(j*13+shift))+Math.cos(j*12+q*7);
 else if(mode===2)field=Math.sin((q*q-j*j)*40+6*r+shift)+Math.cos(18*j);
 else field=Math.sin(t*5+r*18+2*Math.sin(12*q))+Math.cos(17*r-8*j);
 let z=clamp((field*.28+.5)*(.7+.3*Math.cos(r*6)),0,1)*(pal.length-1),k=Math.min(pal.length-2,Math.floor(z)),p=z-k,i=y*N+x,grain=(rng()-.5)*8;for(let c=0;c<3;c++)out[c*P+i]=clamp(mix(pal[k][c],pal[k+1][c],p)+grain);}
 return out;
}
function features(x,y,z){const a=x*6.283,b=y*6.283;return [x*2-1,y*2-1,Math.sin(a),Math.cos(a),Math.sin(b),Math.cos(b),Math.sin(a*2+b),Math.cos(b*2-a),...z];}
function network(f,h,o){for(let j=0;j<H;j++){let v=b1[j];for(let k=0;k<K;k++)v+=w1[j*K+k]*f[k];h[j]=Math.tanh(v);}for(let c=0;c<3;c++){let v=b2[c];for(let j=0;j<H;j++)v+=w2[c*H+j]*h[j];o[c]=v;}}
function train(){
 if(!archive.length)return;
 const h=new Float32Array(H),o=new Float32Array(3),delta=new Float32Array(3),dh=new Float32Array(H),lr=.013;
 for(let n=0;n<640;n++){const a=archive[n%3===0?archive.length-1:Math.floor(rng()*archive.length)],x=Math.floor(rng()*N),y=Math.floor(rng()*N),i=y*N+x,f=features(x/(N-1),y/(N-1),a.z);network(f,h,o);
 for(let c=0;c<3;c++)delta[c]=clamp(o[c]-(a.data[c*P+i]/127.5-1),-2,2);
 for(let j=0;j<H;j++){let v=0;for(let c=0;c<3;c++)v+=delta[c]*w2[c*H+j];dh[j]=v*(1-h[j]*h[j]);}
 for(let c=0;c<3;c++){b2[c]-=lr*delta[c];for(let j=0;j<H;j++)w2[c*H+j]-=lr*delta[c]*h[j];}
 for(let j=0;j<H;j++){b1[j]-=lr*dh[j];for(let k=0;k<K;k++)w1[j*K+k]-=lr*dh[j]*f[k];}updates++;}
}
function recall(z){const h=new Float32Array(H),o=new Float32Array(3),data=new Float32Array(Q*3);for(let y=0;y<S;y++)for(let x=0;x<S;x++){network(features(x/(S-1),y/(S-1),z),h,o);for(let c=0;c<3;c++)data[c*Q+y*S+x]=clamp((o[c]+1)*127.5);}return data;}
function sample(b,c,x,y,size){x=(x%size+size)%size;y=(y%size+size)%size;const a=Math.floor(x),d=Math.floor(y),u=x-a,v=y-d,i=c*size*size,aa=(a+1)%size,dd=(d+1)%size;return mix(mix(b[i+d*size+a],b[i+d*size+aa],u),mix(b[i+dd*size+a],b[i+dd*size+aa],u),v);}
function novelty(a,b){let sum=0,n=0;for(let i=0;i<a.length;i+=97){sum+=Math.abs(a[i]-b[i]);n++;}return sum/n;}
function preserve(force=false){if(!archive.length||force||(gen%3===0&&archive.every(a=>novelty(state,a.data)>13))){archive.push({data:state.slice(),z:latent(),gen});if(archive.length>16)archive.splice(1+Math.floor(rng()*14),1);}}
function reset(d){epoch=d.epoch;rng=randomFor(d.seed);gen=0;updates=0;quiet=0;energy=20;phase=rng()*6.283;archive=[];code=latent();w1=Float32Array.from({length:K*H},()=> (rng()-.5)*.6);b1=new Float32Array(H);w2=Float32Array.from({length:H*3},()=> (rng()-.5)*.16);b2=new Float32Array(3);state=seed();preserve(true);train();}
function input(gain){const out=new Float32Array(P*3),old=archive[Math.floor(Math.pow(rng(),1.6)*archive.length)],other=archive[Math.floor(rng()*archive.length)],target=old.z.map((v,i)=>mix(v,other.z[i],.35));code=code.map((v,i)=>mix(v,target[i],.16));const learned=recall(code),fresh=quiet>=3||gen%17===10?seed():null;phase+=.16;const amp=gain*(5+Math.max(0,17-energy)*.7),a=phase,b=phase*.73,theta=.025*Math.sin(a),co=Math.cos(theta),si=Math.sin(theta);
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){const i=y*N+x,dx=x-N*.5,dy=y-N*.5,u=N*.5+co*dx-si*dy+amp*(Math.sin(y*.054+a)+.5*Math.cos((x+y)*.067-b)),v=N*.5+si*dx+co*dy+amp*(Math.cos(x*.051-b)+.5*Math.sin((x-y)*.081+a));const wave=.5+.5*Math.sin(x*.025+y*.017+a+1.4*Math.sin(y*.038-b)),m=clamp((wave-.28)*(.5+(quiet>=2?.27:0))*gain,0,.69),n=clamp(.08+(.5+.5*Math.cos(x*.034-y*.019+b))*.21*gain,0,.37),nov=fresh?(.5+.5*Math.sin(x*.019+y*.027+a))*.20*gain:0;
 for(let c=0;c<3;c++){let z=sample(state,c,u,v,N);z=mix(z,sample(old.data,c,x+N*.18*Math.sin(a),y+N*.18*Math.cos(b),N),m);z=mix(z,sample(learned,c,x*S/N,y*S/N,S),n);if(fresh)z=mix(z,fresh[c*P+i],clamp(nov,0,.35));out[c*P+i]=clamp(z+(rng()-.5)*3);}
 }return out;
}
let queue=Promise.resolve();
self.onmessage=e=>{const d=e.data;queue=queue.then(async()=>{if(d.type==='init'){await init();return;}if(d.type==='reset'){reset(d);return;}if(d.type!=='step'||d.epoch!==epoch||!state||!session)return;
const start=performance.now(),inp=input(Math.max(.5,Math.min(1.7,d.gain||1))),tensor=new ort.Tensor('float32',inp,[1,3,N,N]);let results,next;
try{results=await session.run({[session.inputNames[0]]:tensor});next=new Float32Array(results[session.outputNames[0]].data);}finally{tensor.dispose();if(results)for(const v of Object.values(results))v.dispose();}
if(next.length!==P*3||!Number.isFinite(next[0]))throw Error('Invalid output');
for(let i=0;i<next.length;i++)next[i]=clamp(Number.isFinite(next[i])?next[i]:state[i]);
const change=novelty(next,state);energy=mix(energy,change,.25);quiet=energy<14?quiet+1:0;state=next;gen++;preserve(gen%11===0);train();
const copy=state.slice();postMessage({type:'result',epoch,gen,updates,archive:archive.length,change,ms:performance.now()-start,buffer:copy.buffer},[copy.buffer]);
}).catch(err=>postMessage({type:'error',message:String(err.message||err)}));};
