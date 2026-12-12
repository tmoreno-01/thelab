// New forms develop off the render thread. Transferring the two typed-array
// stores avoids copying their meshes, which can exceed 6 MB in close-up.
import {grow} from './anatomy.js'
import {randomFrom} from './ecosystem.js'

self.onmessage=({data})=>{
  const {family,genome,genes,lod,slot}=data
  const mesh=grow(family,randomFrom(genome),genes,lod)
  self.postMessage({slot,genome,mesh},[mesh.vertices.buffer,mesh.indices.buffer])
}
