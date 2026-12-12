// node --test tests/motion.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Colony, capacity } from '../versions/v.02-1/abyss/ecosystem.js'
import { families } from '../versions/v.02-1/abyss/anatomy.js'

const scene = (seed, aspect=16/9, density=1) => new Colony(seed, aspect, density, () => {})
const order = c => c.bodies.filter(Boolean).map(b => b.family)

test('each opening draws from the complete collection before repeating', () => {
  const openings = new Set()
  for(let seed=0; seed<128; seed++){
    const c = scene(seed)
    const kinds = order(c)
    assert.equal(kinds.length,34)
    assert.equal(new Set(kinds.slice(0,families.length)).size,families.length)
    assert(kinds.every(i=>families[i]))
    openings.add(kinds.slice(0,7).join(','))
    assert(c.data.every(Number.isFinite))
  }
  assert.equal(openings.size,128)
})

test('replay matches for a fixed sequence of time steps', () => {
  const a=scene(72), b=scene(72)
  for(let i=0;i<1000;i++){
    const dt=i%2?1/24:1/60
    a.update(dt)
    b.update(dt)
  }
  assert.deepEqual(a.data,b.data)
  assert.deepEqual(a.camera,b.camera)
  assert.deepEqual(order(a),order(b))
})

for(const aspect of [16/9,.46]){
  test('density, turnover and travelling fronts at aspect '+aspect.toFixed(2),()=>{
    const c=scene(31721,aspect,1.4)
    const modes = new Set()
    const original=new Set(c.bodies)
    assert.equal(order(c).length,capacity)
    for(let frame=0; frame<9000; frame++){
      if(frame===480)c.density=.4
      if(frame===1200){
        assert(order(c).length<=16)
        c.density=1.4
      }
      c.update(1/24)
      for(const w of c.ripples)modes.add(w.mode)
      assert(c.camera.every(Number.isFinite))
      assert(c.data.every(Number.isFinite))
      assert(c.ripples.length<=4)
      assert(c.bodies.length===capacity)
    }
    assert.equal(modes.size,3)
    assert(c.births>=capacity)
    assert(c.contacts>0)
    assert(order(c).length>30)
    assert(c.bodies.every(b=>!b||!original.has(b)))
  })
}
