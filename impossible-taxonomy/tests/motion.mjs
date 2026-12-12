// node --test tests/motion.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Colony, capacity } from '../versions/v2-02/abyss/ecosystem.js'
import { families } from '../versions/v2-02/abyss/anatomy.js'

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

test('independent gesture clocks span all axes, with occasional rebounds', t => {
  const paths=new Set(), directions=new Set(), axes=new Set()
  const sums=[0,0,0,0,0]
  const max=[0,0,0,0,0], min=[0,0,0,0,0]
  let n=0,impacts=0,seconds=0
  for(const seed of [1927,72,12,31721,97,6654]){
    const c=scene(seed)
    for(let f=0;f<60*30;f++){
      c.update(1/30)
      for(const b of c.bodies)if(b && b.age>=9 && b.retire===Infinity){
        const j=b.slot*32
        assert(b.z<c.camera[2]-.43)
        paths.add(b.gesture.travel.mode)
        axes.add(b.gesture.axis)
        const xyz=[b.vx,b.vy,b.vz]
        for(let k=0;k<3;k++){
          sums[k]+=Math.abs(xyz[k])
          if(Math.abs(xyz[k])>1)directions.add(k+','+Math.sign(xyz[k]))
        }
        sums[3]+=Math.hypot(...xyz)
        if(b.prev)sums[4]+=30*Math.abs(b.scale-b.prev)/b.size
        b.prev=b.scale
        for(let k=0;k<5;k++){
          const v=c.data[j+24+k]
          max[k]=Math.max(v,max[k])
          min[k]=Math.min(v,min[k])
          assert(v>=-1 && v<=1)
        }
        n++
      }
    }
    seconds+=c.time
    impacts+=c.impacts
  }
  const rates=sums.map(s=>s/n)
  assert.equal(paths.size,10)
  assert.equal(axes.size,3)
  assert.equal(directions.size,6)
  assert(max.every(z=>z>.9) && min.every(z=>z<-.9))
  assert(rates[0]>.64 && rates[1]>.51 && rates[2]>.33 && rates[4]>.09)
  assert(impacts>0 && impacts/seconds<.16)
  t.diagnostic('Mean absolute x, y, z, speed and scale rate per second '+rates.map(x=>x.toFixed(4)).join(', ')+'. Rebounds '+impacts+' in '+Math.round(seconds)+'s.')
})
