// node --test tests/clearance.mjs
// CLEARANCE_FRAMES=120 samples a full lifecycle, including recycling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { families, grow } from '../versions/v2-02/abyss/anatomy.js';
import { capacity, Colony } from '../versions/v2-02/abyss/ecosystem.js';
import { cellStride, clearances, clearanceWGSL } from '../versions/v2-02/abyss/clearance.js';
import { surfaceWGSL, pileWGSL } from '../versions/v2-02/abyss/radiance.js';
import { ornamentWGSL } from '../versions/v2-02/abyss/ornaments.js';

const frames = Number(process.env.CLEARANCE_FRAMES || 6);
const f = Math.fround;
const lanes = new Float32Array(4);

// Keep this float32 CPU mirror in sync with the GPU. Each triplet of
// vec4s stores the x, y and z components of four successive plane normals.
function compress(cells, slot, x, y, z) {
  lanes.fill(0);
  const start = slot * cellStride;
  for (let j = start; j < start + cellStride; j += 12) {
    for (let lane=0; lane<4; lane++) {
      const i = j + lane;
      const q = f(f(f(x*cells[i]) + f(y*cells[i+4])) + f(z*cells[i+8]));
      const t = Math.max(0, f(q - f(.6)));
      const t2 = f(t*t);
      lanes[lane] += f(t2*t2);
    }
  }
  const sum = f(f(lanes[0]+lanes[1]) + f(lanes[2]+lanes[3]));
  const e = f(Math.sqrt(f(Math.sqrt(sum))));
  const inv = f(1 / Math.sqrt(f(f(.16) + f(e*e))));
  return f(f(f(.6) + f(f(f(.4)*e)*inv)) / f(f(.6)+e));
}

test('clearance mirror matches shader layout and compression rule', () => {
  assert.equal(capacity, 48);
  assert.equal(cellStride, 3*capacity);
  const shader = clearanceWGSL.replace(/\s/g,'');
  for (const expression of [
    'structPlanes{x:vec4f,y:vec4f,z:vec4f}',
    'start=slot*12u;', 'for(varj=0u;j<12u;j++)', 'q=cells[start+j];',
    't=max(vec4f(0.),d.x*q.x+d.y*q.y+d.z*q.z-.6);',
    't2=t*t;sum+=t2*t2;', 'excess=sqrt(sqrt(dot(sum,vec4f(1.))));',
    'factor=(.6+.4*excess*inverseSqrt(.16+excess*excess))/(.6+excess);',
    'returnd*factor;'
  ]) assert.ok(shader.includes(expression), 'Check CPU mirror against WGSL: '+expression);
  for (const source of [surfaceWGSL, ornamentWGSL]) {
    assert.ok(source.includes(clearanceWGSL));
    assert.match(source, /b\.pose\.xyz\s*\+\s*compress\(/);
  }
  assert.match(pileWGSL, /compress\(basePos\+brush\*[^,]+,id\)/);
  assert.match(surfaceWGSL, /select\(0u,48u,old\)/);
});

test('a single pair approaches the bound and released slots stop compressing', () => {
  const cells=new Float32Array(capacity*cellStride);
  const bodies=new Array(capacity).fill(null);
  const last=capacity-1;
  bodies[0]={x:0,y:0,z:0,scale:.125};
  bodies[last]={x:1,y:0,z:0,scale:1.875};
  clearances(bodies,cells);
  const a=4096*compress(cells,0,4096,0,0);
  const b=4096*compress(cells,last,-4096,0,0);
  assert(Math.abs(a-.986/16)<1e-6 && Math.abs(b-.986*15/16)<1e-6);
  assert.equal(compress(cells,0,-4096,0,0),1);
  bodies[last]=null;
  clearances(bodies,cells);
  assert.equal(compress(cells,0,4096,0,0),1);
});

// Compute support independently from the packed planes. A projection of 1
// reaches the shared partition. Each body should stop by .986 of its share.
// Bounding all vertices also bounds their entire convex hull.
function verify(bodies, data, meshes, cells, stats) {
  clearances(bodies,cells);
  const live = bodies.filter(b => b?.scale > 0);
  const support = new Float64Array(capacity*capacity);
  for (const a of live) {
    const i = a.slot*32, base = a.slot*capacity;
    const x=data[i], y=data[i+1], z=data[i+2], scale=data[i+3];
    const planes = live.filter(b=>b!==a).map(b => {
      const j = b.slot*32;
      const dx=data[j]-x, dy=data[j+1]-y, dz=data[j+2]-z;
      const share = scale/(scale+data[j+3]);
      const distance2 = dx*dx+dy*dy+dz*dz;
      assert(distance2 > 1e-10, 'coincident centres');
      return {dx,dy,dz, share, distance2, index:base+b.slot};
    });
    function probe(u,v,w) {
      u=f(u); v=f(v); w=f(w);
      const k = compress(cells,a.slot,u,v,w);
      const px=f(x+f(k*u))-x, py=f(y+f(k*v))-y, pz=f(z+f(k*w))-z;
      for (const p of planes) {
        const s = (p.dx*px+p.dy*py+p.dz*pz)/p.distance2;
        support[p.index] = Math.max(support[p.index],s);
      }
      stats.points++;
    }
    // Attack every plane directly, including points thousands of times
    // farther than the available space and points near the soft shoulder.
    for (const p of planes) for (const r of [.55,1,4096]) {
      const k=p.share*r;
      probe(p.dx*k,p.dy*k,p.dz*k);
    }
    // Real mesh samples use the live quaternion and scale. Deliberately
    // omit the radial safety stop, cage displacement and growth animation.
    const mesh=meshes[a.slot];
    const qx=data[i+4], qy=data[i+5], qz=data[i+6], qw=data[i+7];
    const step=20*Math.ceil(mesh.length/(20*160));
    for(let j=0;j<mesh.length;j+=step) {
      const u=mesh[j],v=mesh[j+1],w=mesh[j+2];
      const tx=qw*u+qy*w-qz*v, ty=qw*v+qz*u-qx*w, tz=qw*w+qx*v-qy*u;
      probe(scale*(u+2*(qy*tz-qz*ty)),scale*(v+2*(qz*tx-qx*tz)),scale*(w+2*(qx*ty-qy*tx)));
    }
  }
  for (const a of live) for (const b of live) if (a.slot < b.slot) {
    const s = a.scale/(a.scale+b.scale);
    const left = support[a.slot*capacity+b.slot], right = support[b.slot*capacity+a.slot];
    // Absolute tolerance in fractions of centre distance covers rounding
    // of the translated world position, especially near retirement.
    assert(left < s && right < 1-s, 'vertex crossed shared plane');
    assert(left <= .986*s+2e-5 && right <= .986*(1-s)+2e-5, 'clearance lost');
    stats.minGap=Math.min(stats.minGap,1-left-right);
    stats.pairs++;
  }
}

test('all live pairs retain the inset gap under motion and extreme excursions', t => {
  assert(Number.isSafeInteger(frames) && frames>0);
  const meshes=[], seen=new Set();
  const world=new Colony(6654,16/9,1.5,(slot,family,random,genes,lod)=>{
    meshes[slot]=grow(family,random,genes,lod).vertices;
    seen.add(family);
  });
  assert.equal(seen.size,families.length);
  const cells=new Float32Array(cellStride*capacity);
  const stats={pairs:0,points:0,minGap:Infinity};
  for(let frame=0;frame<frames;frame++) {
    if(frame) for(let k=0;k<60;k++) world.update(1/30);
    verify(world.bodies,world.data,meshes,cells,stats);
  }
  assert(stats.pairs >= capacity*(capacity-1)/2);
  assert(stats.minGap >= .01396);
  t.diagnostic(`${seen.size} families, ${frames} snapshots, ${stats.pairs} pairs, ${stats.points} points, minimum gap ${(100*stats.minGap).toFixed(5)}% of centre distance`);
});

test('the diagonal guards the camera at full scale, including the final slot',()=>{
  const cells=new Float32Array(cellStride*capacity);
  const bodies=new Array(capacity).fill(null);
  for(let i=0;i<capacity;i++){
    bodies[i]={x:0,y:0,z:1.55,scale:4.6};
    clearances(bodies,cells,6.5);
    assert.equal(compress(cells,i,0,0,-64),1);
    assert.equal(compress(cells,i,0,0,2),1);
    const z=bodies[i].z+4096*compress(cells,i,0,0,4096);
    assert(z<=6.071 && z>6.06);
    bodies[i]=null;
  }
});
