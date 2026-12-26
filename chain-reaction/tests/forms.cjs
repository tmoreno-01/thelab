// Run with node tests/forms.cjs. Sample the shipping rest cages without WebGPU.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const html = fs.readFileSync(path.join(__dirname, '../versions/v.47/source.html'), 'utf8')
const values = {formMix:.72, sculptural:.65, complexity:.85, lobes:.65, asymmetry:.4, waist:.45, twist:.4, glob:.5, elongation:1, thickness:1}
const $ = id => ({value:values[id]})
let seed = 93
const random = () => (seed = (Math.imul(seed, 1664525)+1013904223)>>>0)/2**32
const math = Object.assign(Object.create(Math), {random})
const {formPicker, cage} = new Function('$', 'Math',
  html.slice(html.indexOf('const PI=Math.PI'), html.indexOf('let bodies=[]')) +
  html.slice(html.indexOf('function formPicker'), html.indexOf('function structureFor')) +
  'return {formPicker,cage}'
)($, math)
const choices = html.match(/<select id="shapeFamily">([\s\S]*?)<\/select>/)[1]
for (const [,family] of choices.matchAll(/option value="([^"]+)/g)) {
  values.shapeFamily = family
  const pick = formPicker(.85)
  const pool = new Set(Array.from({length:47}, () => pick()))
  assert([...pool].every(Number.isInteger), family)
  if (family==='experimental') assert.equal(pool.size, 47)
  if (family==='balanced') assert(pool.size>=18 && [...pool].some(id => id>=49))
  if (family==='sea') assert.deepEqual([...pool].sort(), [49,50,51,52,53])
}
for (const fine of [false,true]) for (let kind=33; kind<=53; kind++) {
  for (let trial=0; trial<18; trial++) {
    for (const key of ['glob','asymmetry','waist','lobes','twist']) {
      values[key] = trial===0 ? 1 : trial===1 ? 0 : random()
    }
    const data = cage(kind,.15,[.45,.2,-.02],random()*6.28,0,fine)
    assert(data.positions.every(Number.isFinite))
    assert(data.mass.every(x => x>0))
    assert.equal(data.n, fine?162:42)
    const local = i => Array.from(data.positions.slice(i*3,i*3+3),(x,k)=>x-data.center[k])
    for (let j=0; j<data.surface.length; j+=3) {
      const A=local(data.surface[j]), B=local(data.surface[j+1]), C=local(data.surface[j+2])
      const det = A[0]*(B[1]*C[2]-B[2]*C[1]) + A[1]*(B[2]*C[0]-B[0]*C[2]) + A[2]*(B[0]*C[1]-B[1]*C[0])
      assert(det>1e-12, 'Inverted or degenerate rest cell in form '+kind)
    }
  }
}
console.log('All families and 756 new rest cages passed')
