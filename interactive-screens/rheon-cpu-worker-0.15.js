/* Rheon 0.15 CPU worker. Runs the same post-volume final collision solve as the main engine. */
importScripts('./rheon-0.15.js?v=1');
let bodies=[],generation=0;
self.onmessage=e=>{const m=e.data;try{
 if(m.type==='init'){generation=m.generation;bodies=m.bodies.map(b=>Rheon.configureInflation(Rheon.createBody(b.positions,b.tetrahedra,b.surface),{scale:b.scale,structure:b.structure}));self.postMessage({type:'ready',generation});return}
 if(m.type!=='step'||m.generation!==generation)return;
 const start=performance.now(),inputs=m.inputs;
 for(let i=0;i<bodies.length;i++){const b=bodies[i],j=i*5;b.goal=inputs[j];b.ax=inputs[j+1];b.ay=inputs[j+2];b.az=inputs[j+3];b.charge=inputs[j+4]}
 const contacts=Rheon.step(bodies,m.dt,m.options),length=bodies.reduce((n,b)=>n+b.pos.length+5,0);
 const out=m.output&&m.output.byteLength===length*4?new Float32Array(m.output):new Float32Array(length);let at=0;
 for(const b of bodies){out.set(b.pos,at);at+=b.pos.length;out.set([b.center[0],b.center[1],b.center[2],b.bound,b.measured],at);at+=5}
 self.postMessage({type:'step',generation,contacts,ms:performance.now()-start,output:out.buffer},[out.buffer]);
 }catch(err){self.postMessage({type:'error',generation,message:err?.message||String(err)})}};
