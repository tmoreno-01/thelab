import {ornamentIndex,ornamentWGSL,perShape} from './ornaments.js'
import {clearances,cellStride} from './clearance.js'
import {Silk} from './silk.js'
import {Physics} from './physics.js'
import {grow,families} from './anatomy.js'
import {Colony,capacity} from './ecosystem.js'
import {surfaceWGSL,probeWGSL,pileWGSL} from './radiance.js'
import {opticsWGSL} from './optics.js'
import {planktonWGSL} from './plankton.js'
import {createAtlas} from './materials.js'

const hdr='rgba16float', depth='depth32float'
const blend={color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},
  alpha:{srcFactor:'one',dstFactor:'zero'}}
const vertex=[{arrayStride:80,attributes:Array.from({length:5},(_,shaderLocation)=>({
  format:'float32x4',shaderLocation,offset:shaderLocation*16
}))}]
const jitter=[[.5,.333],[.25,.667],[.75,.111],[.125,.444],[.625,.778],[.375,.222],[.875,.556],[.0625,.889]]
function attachment(view,clearValue){
  return {view,loadOp:clearValue?'clear':'load',storeOp:'store',clearValue}
}
function depthTarget(view,loadOp='clear'){
  return {view,depthLoadOp:loadOp,depthStoreOp:'store',depthClearValue:1}
}
function bind(device,program,index,...items){
  return device.createBindGroup({layout:program.getBindGroupLayout(index),
    entries:items.flatMap((resource,binding)=>resource?[{binding,resource:resource instanceof GPUBuffer?{buffer:resource}:resource}]:[])})
}
const solid={format:depth,depthCompare:'less',depthWriteEnabled:true}
const renderTarget=GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING
const readWrite=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC
function upload(device,data,usage){
  const b=device.createBuffer({size:data.byteLength,usage:usage|GPUBufferUsage.COPY_DST})
  device.queue.writeBuffer(b,0,data)
  return b
}
export async function openOcean(canvas,fail){
  if(!navigator.gpu)throw Error('WebGPU is unavailable. Use a current hardware-accelerated browser.')
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
  if(!adapter)throw Error('No WebGPU adapter is available. Enable hardware acceleration or try a different browser.')
  const device=await adapter.requestDevice()
  device.addEventListener('uncapturederror',e=>fail(e.error))
  device.lost.then(info=>fail(Error(info.message||'The GPU connection was lost. Reload to reconnect.')))
  const format=navigator.gpu.getPreferredCanvasFormat()
  const context=canvas.getContext('webgpu')
  context.configure({device,format,alphaMode:'opaque'})
  const module=(label,code)=>device.createShaderModule({label,code})
  const surface=module('woven surfaces',surfaceWGSL), optics=module('optics',opticsWGSL)
  const plankton=module('plankton',planktonWGSL), probes=module('irradiance',probeWGSL)
  function render(module,vs,fs,targets,depthStencil,buffers=[]){
    return device.createRenderPipelineAsync({
      label:fs,layout:'auto',vertex:{module,entryPoint:vs,buffers},
      fragment:{module,entryPoint:fs,targets},depthStencil
    })
  }
  const pending=Promise.all([
    render(surface,'lightView','reflectance',[{format:'rgba8unorm'}],solid,vertex),
    device.createComputePipelineAsync({layout:'auto',compute:{module:probes,entryPoint:'gather'}}),
    render(surface,'grow','shade',[{format:hdr},{format:hdr},{format:'rg16float'}],solid,vertex),
    render(surface,'grow','shade',[{format:hdr,blend},{format:hdr},{format:'rg16float'}],solid,vertex),
    render(plankton,'plankton','fleck',[{format:hdr,blend}],{...solid,depthWriteEnabled:false}),
    render(optics,'plane','resolve',[{format:hdr}]),
    render(optics,'plane','lens',[{format}]),
    render(optics,'plane','extract',[{format:hdr}]),
    render(optics,'plane','soften',[{format:hdr}]),
    render(module('miniatures',ornamentWGSL),'carve','enamel',[{format:hdr},{format:hdr},{format:'rg16float'}],solid),
    render(module('nap',pileWGSL),'strand','nap',[{format:hdr,blend}],{...solid,depthWriteEnabled:false}),
  ])
  const ocean=new Ocean(device,context)
  ocean.init(...await pending)
  return ocean
}

class Ocean {
  constructor(device,context){
    this.device=device
    this.context=context
    this.meshes=[]
    this.pending=new Map()
    try{
      this.worker=new Worker(new URL('./nursery.js',import.meta.url),{type:'module'})
      this.worker.onmessage=({data:{slot,genome,mesh}})=>{
        const request=this.pending.get(slot)
        if(request?.genome!==genome)return
        this.pending.delete(slot)
        if(this.colony.bodies[slot]?.genome===genome)this.uploadMesh(slot,request.genes,request.lod,mesh)
      }
      this.worker.onerror=e=>{
        e.preventDefault()
        this.worker.terminate()
        this.worker=null
        for(const job of this.pending.values()){
          if(this.colony.bodies[job.slot]?.genome===job.genome)job.fallback()
        }
        this.pending.clear()
      }
    }catch{this.worker=null}
    this.textures=[]
    this.uniforms=new Float32Array(24)
    const alloc=(size,usage)=>device.createBuffer({size,usage})
    this.frame=alloc(96,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST)
    this.bodies=alloc(capacity*128,readWrite)
    this.physics=new Physics(device,this.bodies,capacity,256)
    this.planes=new Float32Array(capacity*cellStride*2)
    this.cells=alloc(this.planes.byteLength,readWrite)
    this.silk=new Silk(device,this.frame,this.bodies,this.physics.offsets,capacity,this.cells)
    this.past=alloc(this.bodies.size,readWrite)
    this.previous=alloc(this.physics.offsets.size,readWrite)
    this.detail=createAtlas(device)
    this.linear=device.createSampler({minFilter:'linear',magFilter:'linear'})
    this.tile=device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',
      addressModeU:'repeat',addressModeV:'repeat',maxAnisotropy:2})
    this.test=device.createSampler({minFilter:'linear',magFilter:'linear',compare:'less-equal'})
    const map=format=>device.createTexture({format,size:[2048,2048],usage:renderTarget}).createView()
    this.shadows=map(depth)
    this.flux=map('rgba8unorm')
    this.fields=Array.from({length:4},()=>device.createTexture({size:[32,16,32],format:hdr,
      dimension:'3d',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.STORAGE_BINDING}).createView())
  }
  init(cast,gather,solidSurface,shade,snow,resolve,lens,extract,soften,ornaments,pile){
    Object.assign(this,{cast,gather,solidSurface,shade,snow,resolve,lens,extract,soften,ornaments,pile})
    const d=this.device
    const jewels=ornamentIndex()
    this.jewelMesh=upload(d,jewels,GPUBufferUsage.INDEX)
    this.jewelCount=jewels.length
    this.ornamentGroup=bind(d,ornaments,0,this.frame,this.bodies,null,null,null,null,null,null,null,this.cells)
    this.lightGroup=bind(d,cast,0,null,this.bodies,this.physics.offsets,null,this.previous,null,null,null,null,this.cells)
    this.gatherGroup=bind(d,gather,0,this.frame,this.shadows,this.flux,...this.fields)
    this.opaqueGroups=[
      bind(d,solidSurface,0,this.frame,this.bodies,this.physics.offsets,this.past,this.previous,null,null,null,null,this.cells),
      bind(d,solidSurface,1,this.detail.createView(),this.tile),
      bind(d,solidSurface,2,this.shadows,this.test,this.flux,this.linear,...this.fields)
    ]
    this.bodyGroup=bind(d,shade,0,this.frame,this.bodies,this.physics.offsets,this.past,this.previous,null,null,null,null,this.cells)
    this.materialGroup=bind(d,shade,1,this.detail.createView(),this.tile)
    this.fieldGroup=bind(d,shade,2,this.shadows,this.test,this.flux,this.linear,...this.fields)
    this.snowGroup=bind(d,snow,0,this.frame,this.bodies)
  }
  size(w,h){
    if(this.width===w&&this.height===h)return
    this.width=w
    this.height=h
    this.context.canvas.width=w
    this.context.canvas.height=h
    this.valid=false
    const d=this.device
    for(const t of this.textures)t.destroy()
    this.textures=[]
    const target=(format,factor=1)=>{
      const t=d.createTexture({format,size:[Math.ceil(w/factor),Math.ceil(h/factor)],usage:renderTarget})
      this.textures.push(t)
      return t.createView()
    }
    this.color=target(hdr)
    this.geometry=target(hdr)
    this.velocity=target('rg16float')
    this.depth=target(depth)
    this.history=[target(hdr),target(hdr)]
    this.resolveGroups=this.history.map(v=>bind(d,this.resolve,0,this.frame,this.linear,
      this.color,this.geometry,this.velocity,v,this.shadows,this.test))
    this.glow=[4,8,16,32].map(divisor=>target(hdr,divisor))
    this.extractGroups=this.history.map(v=>bind(d,this.extract,0,null,this.linear,v))
    this.softenGroups=this.glow.slice(0,3).map(v=>bind(d,this.soften,0,null,this.linear,v))
    this.lensGroups=this.history.map(v=>bind(d,this.lens,0,this.frame,this.linear,v,
      null,null,null,null,null,...this.glow))
  }
  install(slot,family,random,genes,lod,genome){
    const fallback=()=>this.uploadMesh(slot,genes,lod,grow(family,random,genes,lod))
    if(this.initial||!this.worker)return fallback()
    this.pending.set(slot,{slot,genome,genes,lod,fallback})
    this.worker.postMessage({slot,genome,family,genes,lod})
  }
  uploadMesh(slot,genes,lod,mesh){
    const {vertices,indices}=mesh
    const sorted=new Uint32Array(indices.length)
    let lo=0,hi=indices.length
    // Commit solid microstructures first so a skin can reveal the internal
    // branches. Partition only at birth. The vertex store never moves on CPU.
    for(let j=0;j<indices.length;j+=3){
      const kind=vertices[indices[j]*20+3]
      const clear=kind===0||kind===3
      const k=clear?(hi-=3):lo
      if(!clear)lo+=3
      sorted[k]=indices[j];sorted[k+1]=indices[j+1];sorted[k+2]=indices[j+2]
    }
    this.free(slot)
    this.physics.setBody(slot,mesh)
    const length=lod===2||genes[6]<.44?0:(.79+genes[3]*.92)
    this.silk.attach(slot,mesh.nodes[0].rest,length)
    const v=upload(this.device,vertices,GPUBufferUsage.VERTEX|GPUBufferUsage.STORAGE)
    const i=upload(this.device,sorted,GPUBufferUsage.INDEX|GPUBufferUsage.STORAGE)
    const pile=lod===2?null:bind(this.device,this.pile,0,this.frame,this.bodies,this.physics.offsets,
      null,this.previous,v,i,this.shadows,this.test,this.cells)
    this.meshes[slot]={v,i,pile,boundary:lo,count:indices.length,
      nodes:mesh.nodes.length,vertices:vertices.length/20}
  }
  free(slot){
    const mesh=this.meshes[slot]
    if(mesh){mesh.v.destroy();mesh.i.destroy();this.meshes[slot]=null}
  }
  regenerate(seed,density){
    this.meshes.forEach((_,i)=>this.free(i))
    this.pending.clear()
    this.initial=true
    this.colony=new Colony(seed,this.width/this.height,density,this.install.bind(this))
    this.initial=false
    this.valid=false
    this.number=0
  }
  draw(dt,quality){
    const colony=this.colony,cam=colony.camera
    const u=this.uniforms,device=this.device
    const w=this.width,h=this.height
    colony.aspect=w/h
    if(dt>0)colony.update(dt)
    u.copyWithin(8,0,4)
    u.set(cam)
    u.set([w,h,colony.time,w/h],4)
    u.copyWithin(14,12,14)
    const [jx,jy]=jitter[this.number%8]
    u.set([jx-.5,jy-.5],12)
    u.set([colony.tide/90,quality,1.03,colony.density,
      this.valid?1:0,this.number%1024,dt],16)
    // Keep a recycled slot out of the contact grid until its new cage arrives.
    for(const slot of this.pending.keys())colony.data[slot*32+3]=0
    const half=this.planes.length/2
    this.planes.copyWithin(half,0,half)
    clearances(colony.bodies,this.planes.subarray(0,half),colony.camera[2])
    if(!this.valid)this.planes.copyWithin(half,0,half)
    device.queue.writeBuffer(this.cells,0,this.planes)
    device.queue.writeBuffer(this.bodies,0,colony.data)
    device.queue.writeBuffer(this.frame,0,u)
    const encoder=device.createCommandEncoder()
    this.physics.step(encoder,dt,colony.time)
    if(dt>0||!this.number)this.silk.step(encoder)
    const visible=[],active=[]
    for(const [slot,mesh] of this.meshes.entries()){
      if(!mesh)continue
      const b=colony.bodies[slot]
      if(!b){this.free(slot);continue}
      active.push(b)
      const r=b.scale*1.98,limit=(cam[2]-b.z+r)*.367
      if(Math.abs(b.y-cam[1])<limit+r&&Math.abs(b.x-cam[0])<limit*w/h+r)visible.push(b)
    }
    visible.sort((a,b)=>a.z-b.z)
    this.visible=visible.length
    const draw=(pass,b,mode)=>{
      const m=this.meshes[b.slot]
      const start=mode===2?m.boundary:0,end=mode===1?m.boundary:m.count
      if(start===end)return
      pass.setVertexBuffer(0,m.v)
      pass.setIndexBuffer(m.i,'uint32')
      pass.drawIndexed(end-start,1,start,0,b.slot)
    }
    const pass=(label,colorAttachments,depthStencilAttachment)=>encoder.beginRenderPass({
      label,colorAttachments,depthStencilAttachment})
    const clear=[0,0,0,0]
    const light=pass('solar flux',[attachment(this.flux,clear)],depthTarget(this.shadows))
    light.setPipeline(this.cast)
    light.setBindGroup(0,this.lightGroup)
    for(const b of active)draw(light,b,0)
    light.end()
    const field=encoder.beginComputePass({label:'directional irradiance'})
    field.setPipeline(this.gather)
    field.setBindGroup(0,this.gatherGroup)
    field.dispatchWorkgroups(8,4,8)
    field.end()
    const full=(pipeline,group,view)=>{
      const screen=pass(pipeline.label,[attachment(view,clear)])
      screen.setPipeline(pipeline)
      screen.setBindGroup(0,group)
      screen.draw(3)
      screen.end()
    }
    const scene=pass('deformed surfaces',[attachment(this.color,clear),attachment(this.geometry,[0,0,0,25]),
      attachment(this.velocity,clear)],depthTarget(this.depth))
    // Opaque shading can discard hidden samples before the material work.
    scene.setPipeline(this.solidSurface)
    this.opaqueGroups.forEach((group,index)=>scene.setBindGroup(index,group))
    for(let j=visible.length-1;j>=0;j--)draw(scene,visible[j],1)
    scene.setPipeline(this.ornaments)
    scene.setBindGroup(0,this.ornamentGroup)
    scene.setIndexBuffer(this.jewelMesh,'uint16')
    scene.drawIndexed(this.jewelCount,capacity*perShape)
    scene.setPipeline(this.shade)
    scene.setBindGroup(0,this.bodyGroup)
    scene.setBindGroup(1,this.materialGroup)
    scene.setBindGroup(2,this.fieldGroup)
    for(const b of visible)draw(scene,b,2)
    scene.end()
    const snow=pass('floating details',[attachment(this.color)],depthTarget(this.depth,'load'))
    snow.setPipeline(this.pile)
    for(const b of visible){
      const m=this.meshes[b.slot]
      if(!m.pile||cam[2]-b.z>11.5)continue
      snow.setBindGroup(0,m.pile)
      const density=b.lod===0?.47:.25
      snow.draw(3*Math.floor(m.vertices*density),1,0,b.slot)
    }
    this.silk.render(snow)
    snow.setPipeline(this.snow)
    snow.setBindGroup(0,this.snowGroup)
    snow.draw(6,4320)
    snow.end()
    const even=this.number++%2
    full(this.resolve,this.resolveGroups[even],this.history[1-even])
    full(this.extract,this.extractGroups[1-even],this.glow[0])
    for(let i=0;i<3;i++)full(this.soften,this.softenGroups[i],this.glow[i+1])
    full(this.lens,this.lensGroups[1-even],this.context.getCurrentTexture().createView())
    encoder.copyBufferToBuffer(this.bodies,0,this.past,0,this.bodies.size)
    encoder.copyBufferToBuffer(this.physics.offsets,0,this.previous,0,this.previous.size)
    device.queue.submit([encoder.finish()])
    this.valid=true
  }
  stats(){
    const c=this.colony
    const sum=k=>this.meshes.reduce((a,m)=>a+(m?.[k]||0),0)
    return {seed:c.seed,time:c.time,frames:this.number,width:this.width,height:this.height,
      camera:c.camera.slice(),visible:this.visible,nodes:sum('nodes'),vertices:sum('vertices'),
      triangles:sum('count')/3,events:c.events,births:c.births,contacts:c.contacts,impacts:c.impacts,
      miniatures:c.bodies.filter(Boolean).length*perShape,
      families:c.bodies.filter(Boolean).map(b=>families[b.family]),finite:c.data.every(Number.isFinite)}
  }
}
