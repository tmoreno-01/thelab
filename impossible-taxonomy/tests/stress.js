// Optional browser test. The art itself performs no readback or logging.
// Run from the experiment URL in Chrome with hardware acceleration.
// const {stress} = await import('./tests/stress.js')
// await stress(1927)  or  await stress(31721)
export async function stress(seed=1927){
  const {Physics}=await import('../versions/v2-02/abyss/physics.js')
  const {grow,families}=await import('../versions/v2-02/abyss/anatomy.js')
  const {Silk}=await import('../versions/v2-02/abyss/silk.js')
  const {cellStride,clearances}=await import('../versions/v2-02/abyss/clearance.js')
  const {surfaceWGSL}=await import('../versions/v2-02/abyss/radiance.js')
  if(families.length!==26) throw new Error('missing families')
  const {Colony,capacity}=await import('../versions/v2-02/abyss/ecosystem.js')
  const a=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  console.log('Adapter',a.info.vendor,a.info.architecture,a.info.isFallbackAdapter)
  const device=await a.requestDevice()
  const checkpoints=[]
  try {
    const errors=[]
    device.addEventListener('uncapturederror',e=>{errors.push(e.error.message);console.log(e.error.message)})
    const bodies=device.createBuffer({size:capacity*32*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
    device.pushErrorScope('validation')
    const physics=new Physics(device,bodies,capacity,256)
    const frame=device.createBuffer({size:96,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
    const uniforms=new Float32Array(24)
    const planes=new Float32Array(capacity*cellStride*2),half=planes.length/2
    const cells=device.createBuffer({size:planes.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
    const silk=new Silk(device,frame,bodies,physics.offsets,capacity,cells)
    // Append a test entry point which calls the original renderer's own skin()
    // function. Each sampled point must remain on the inside of all 47 planes.
    const perShape=2048
    const samples=device.createBuffer({size:80*capacity*perShape,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
    const distances=device.createBuffer({size:4*capacity*perShape,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})
    const audit=device.createComputePipeline({layout:'auto',compute:{entryPoint:'measurePlanes',module:device.createShaderModule({code:surfaceWGSL+`
  struct Specimen {rest:vec4f,n:vec4f,uv:vec4f,anchor:vec4f,joints:vec4f}
  @group(0) @binding(10) var<storage,read> spec:array<Specimen>;
  @group(0) @binding(11) var<storage,read_write> distances:array<f32>;
  @compute @workgroup_size(64)
  fn measurePlanes(@builtin(global_invocation_id) id:vec3u){
    let slot=id.x/${perShape}u;
    let vertex=spec[id.x];
    let b=bodies[slot];
    if(b.pose.w<=0. || vertex.n.w<0.){ distances[id.x]=-1.; return; }
    let surface=Input(vertex.rest,vertex.n,vertex.uv,vertex.anchor,vertex.joints,slot);
    let y=skin(surface,b,false)-b.pose.xyz;
    var nearest=vec4f(0.);
    for(var l=0u;l<12u;l++){
      let plane=cells[slot*12u+l];
      nearest=max(nearest,plane.x*y.x+plane.y*y.y+plane.z*y.z);
    }
    distances[id.x]=max(max(nearest.x,nearest.y),max(nearest.z,nearest.w));
  }
  `})}})
    const check=device.createBindGroup({layout:audit.getBindGroupLayout(0),entries:[
      [1,bodies],[2,physics.offsets],[4,physics.offsets],[9,cells],[10,samples],[11,distances]
    ].map(([binding,buffer])=>({binding,resource:{buffer}}))})
    const validation=await device.popErrorScope()
    if(validation) throw new Error(validation.message)
    const staging=device.createBuffer({size:physics.offsets.size+distances.size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
    const counts=new Array(capacity).fill(null)
    const builds=families.map(()=>[0,0,0]),sampled=families.map(()=>0),waves=new Map()
    let updates=0,maxRipple=0,checked=0,breaches=0,maximum=0,degenerate=0,minVolume=Infinity
    const colony=new Colony(seed,seed===1927?1.778:.46,1.4,(slot,...parameters)=>{
      const graph=grow(...parameters);graph.family=parameters[0]
      const [family,,genes,lod]=parameters
      builds[family][lod]++
      if(!graph.vertices.every(Number.isFinite)||!graph.indices.every(k=>k<graph.vertices.length/20)) throw Error('invalid mesh')
      silk.attach(slot,graph.nodes[0].rest,lod===2||genes[6]<.44?0:(.79+genes[3]*.92))
      counts[slot]={nodes:graph.nodes,links:graph.links,tets:graph.tets,family}
      physics.setBody(slot,graph)
      const count=graph.vertices.length/20
      const subset=new Float32Array(perShape*20).fill(-1)
      for(let j=0;j<Math.min(perShape,count);j++){
        const src=20*Math.floor(j*count/Math.min(perShape,count))
        subset.set(graph.vertices.subarray(src,src+20),j*20)
      }
      device.queue.writeBuffer(samples,slot*perShape*80,subset)
    })
    console.log('nodes',counts.map(c=>c?.nodes.length||0).reduce((a,b)=>a+b,0))
    async function step(dt,sample=false){
       colony.update(dt)
       updates++
       if(!colony.data.every(Number.isFinite)||!colony.camera.every(Number.isFinite)) throw Error('nonfinite CPU state')
       for(const w of colony.ripples) waves.set(w.start,w.mode)
       maxRipple=Math.max(maxRipple,colony.ripples.length)
       uniforms.set(colony.camera)
       uniforms.set([1920,1080,colony.time,colony.aspect],4)
       uniforms.set([colony.tide/90,1,1.03,colony.density,1,updates%1024,dt],16)
       planes.copyWithin(half,0,half)
       clearances(colony.bodies,planes.subarray(0,half),colony.camera[2])
       if(updates===1)planes.copyWithin(half,0,half)
       if(!planes.every(Number.isFinite))throw Error('nonfinite clearance planes')
       device.queue.writeBuffer(cells,0,planes)
       device.queue.writeBuffer(frame,0,uniforms)
       device.queue.writeBuffer(bodies,0,colony.data)
       const enc=device.createCommandEncoder();
       physics.step(enc,dt,colony.time);
       silk.step(enc);
       if(sample){
         const test=enc.beginComputePass()
         test.setPipeline(audit);test.setBindGroup(0,check);test.dispatchWorkgroups(capacity*perShape/64);test.end()
         enc.copyBufferToBuffer(physics.offsets,0,staging,0,physics.offsets.size)
         enc.copyBufferToBuffer(distances,0,staging,physics.offsets.size,distances.size)
       }
       device.queue.submit([enc.finish()])
       if(!sample)return
       await staging.mapAsync(GPUMapMode.READ)
       const state=new Float32Array(staging.getMappedRange())
       if(state.some(x=>!Number.isFinite(x))) throw new Error('nonfinite deformation')
       for(let j=physics.offsets.size/4;j<state.length;j++){
         const d=state[j]
         if(d<0)continue
         checked++
         if(d>1)breaches++
         maximum=Math.max(maximum,d)
       }
       const obs={count:0,rms:0,max:0,contacts:0,push:0,links:0,strain:0,tets:0,pressure:0,inverted:0};
       const volume=(a,b,c,d)=>{
         const u=b.map((x,i)=>x-a[i]),v=c.map((x,i)=>x-a[i]),w=d.map((x,i)=>x-a[i])
         return u[0]*(v[1]*w[2]-v[2]*w[1])+u[1]*(v[2]*w[0]-v[0]*w[2])+u[2]*(v[0]*w[1]-v[1]*w[0])
       }
       for(const [slot,c] of counts.entries()){
         if(!colony.data[slot*32+3])continue
         sampled[c.family]++
         const pos=c.nodes.map(({rest},i)=>{
           const k=(slot*256+i)*4
           const disp=Math.hypot(state[k],state[k+1],state[k+2])
           obs.max=Math.max(obs.max,disp)
           obs.rms+=disp**2
           obs.count++
           obs.contacts+=+(state[k+3]>0)
           obs.push=Math.max(obs.push,state[k+3])
           return rest.map((x,j)=>x+state[k+j])
         })
         const dist=(a,b)=>Math.hypot(...a.map((x,j)=>x-b[j]))
         for(const [i,j] of c.links) {
           const rest=dist(c.nodes[i].rest,c.nodes[j].rest)
           if(rest<1e-5)continue
           obs.strain+=Math.abs(dist(pos[i],pos[j])/rest-1)
           obs.links++
         }
         for(const t of c.tets) {
           const V=volume(...t.map(i=>c.nodes[i].rest))
           if(V===0){degenerate++;continue}
           minVolume=Math.min(minVolume,Math.abs(V))
           const ratio=volume(...t.map(i=>pos[i]))/V
           obs.pressure+=Math.abs(ratio-1)
           obs.inverted+=+(ratio<0)
           if(ratio<0)console.log('INV',c.family,families[c.family],V,ratio)
           obs.tets++
         }
       }
       obs.pressure/=obs.tets;obs.strain/=obs.links;obs.rms=Math.sqrt(obs.rms/obs.count)
       checkpoints.push(obs)
       staging.unmap()
    }
    await step(1/60,true)
    for(const dt of [1/60,1/30,1/24,1/120]) {

      for(let i=0;i<180;i++){
        await step(dt,i===179)
        if(i%16===0)await device.queue.onSubmittedWorkDone()
      }

    }


    for(let n=0;n<7200;n++){
      if(n===1500)colony.density=.6
      if(n===2700)colony.density=1.4
      await step(1/24,n%120===119)
      if(n%32===0)await device.queue.onSubmittedWorkDone()
    }
    const modes=[-1,0,1].map(k=>[...waves.values()].filter(x=>x===k).length)
    if(!sampled.every(n=>n>0)||!modes.every(n=>n>0)||errors.length)throw Error('insufficient coverage or GPU errors')
    const result={checkpoints,seed,updates,time:colony.time,births:colony.births,contacts:colony.contacts,impacts:colony.impacts,events:colony.events,checked,breaches,maximum,degenerate,minVolume,modes,maxRipple,builds,sampled,families}
    if(breaches || degenerate)throw Error(JSON.stringify(result))
    return result
  } finally {
    device.destroy()
  }
}
