/* Rheon 0.5 CPU worker: simulation is independent of the rendering thread.
 * One step in flight, packed transferable output recycled by the caller. */
let engine,bodies=[],generation=0;
const send=(m,transfer=[])=>self.postMessage(m,transfer);
self.onmessage=e=>{const m=e.data;try{
 if(m.type==='init'){generation=m.generation;if(!engine){importScripts(m.engineURL);engine=self.Rheon}bodies=m.bodies.map(b=>engine.createBody(b.positions,b.tetrahedra,b.surface));send({type:'ready',generation});return}
 if(m.type!=='step'||m.generation!==generation)return;
 const start=performance.now(),inputs=m.inputs;
 for(let i=0;i<bodies.length;i++){const b=bodies[i],j=i*5;b.goal=inputs[j];b.ax=inputs[j+1];b.ay=inputs[j+2];b.az=inputs[j+3];b.charge=inputs[j+4]}
 const contacts=engine.step(bodies,m.dt,m.options),length=bodies.reduce((n,b)=>n+b.pos.length+5,0);
 const output=m.output&&m.output.byteLength===length*4?new Float32Array(m.output):new Float32Array(length);let at=0;
 for(const b of bodies){output.set(b.pos,at);at+=b.pos.length;output.set([b.center[0],b.center[1],b.center[2],b.bound,b.measured],at);at+=5}
 send({type:'step',generation,contacts,ms:performance.now()-start,output:output.buffer},[output.buffer]);
 }catch(err){send({type:'error',generation,message:err?.message||String(err)})}};
