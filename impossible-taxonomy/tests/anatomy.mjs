// node --test impossible-taxonomy/tests/anatomy.mjs
// ANATOMY_CASES=50 expands this into a 3,300-mesh sweep.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grow, families } from '../versions/v.02-1/abyss/anatomy.js';

const samples = Number(process.env.ANATOMY_CASES || 5);
assert(Number.isSafeInteger(samples) && samples >= 3);

function make(family, lod, sample) {
  let seed = (1 + families.length * lod + family) * 65537 + sample;
  const random = () => ((seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 4294967296);
  // Mutation can clamp any inherited trait to either endpoint.
  const genes = Array.from({length:8}, () => sample < 2 ? sample : random());
  return grow(family, random, genes, lod);
}

function validate({nodes,links,tets,vertices,indices}) {
  const valid = i => Number.isInteger(i) && i >= 0 && i < nodes.length;
  assert(nodes.length > 0 && nodes.length <= 256);
  assert(links.length > 0 && links.length <= 1536);
  assert(tets.length > 0 && tets.length <= 768);
  for (const {rest,radius,stiffness,phase,growth} of nodes) {
    assert([...rest,radius,stiffness,phase,growth].every(Number.isFinite));
    assert(radius > 0 && radius <= .18 && stiffness > 0 && stiffness <= 1);
    assert(growth >= 0 && growth <= .85);
  }
  for (const [a,b,stiffness] of links) {
    assert(valid(a) && valid(b) && a !== b);
    assert(stiffness > 0 && stiffness <= 1);
  }
  for (const tet of tets) {
    assert(tet.length === 4 && tet.every(valid) && new Set(tet).size === 4);
    const [a,b,c,d] = tet.map(i => nodes[i].rest);
    const [u,v,w] = [b,c,d].map(p => p.map((x,i) => x-a[i]));
    const volume6 = u[0]*(v[1]*w[2]-v[2]*w[1]) +
                    u[1]*(v[2]*w[0]-v[0]*w[2]) +
                    u[2]*(v[0]*w[1]-v[1]*w[0]);
    assert(Math.abs(volume6) > 1e-12);
  }

  const v = vertices;
  assert(v instanceof Float32Array && v.length > 0 && v.length % 20 === 0);
  assert(v.every(Number.isFinite));
  let buds = 0;
  for (let i=0; i<v.length; i+=20) {
    assert(Number.isInteger(v[i+3]) && v[i+3] >= 0 && v[i+3] <= 8);
    assert(Math.abs(Math.hypot(v[i+4],v[i+5],v[i+6])-1) < 1e-5);
    assert(v[i+7] >= 0 && v[i+7] <= 1 && v[i+10] >= 0 && v[i+10] <= 1);
    assert(v[i+11] >= 0 && v[i+11] <= .85001);
    if (v[i+11] > 0) buds++;
    const k = Math.floor(v[i+19]);
    // The fractional part of the third bone index stores its weight.
    assert(valid(v[i+15]) && valid(v[i+16]) && valid(v[i+17]) && valid(k));
    assert(v[i+18] >= 0 && v[i+18] + (v[i+19]-k) <= 1.00001);
  }
  assert(buds > 0 && buds < v.length/20);
  assert(indices instanceof Uint32Array && indices.length > 0 && indices.length % 3 === 0);
  assert(indices.every(i => i < v.length/20));
}

families.forEach((name,family) => test(name, t => {
  for (let lod=0; lod<3; lod++) {
    let low=Infinity, high=0;
    for (let sample=0; sample<samples; sample++) {
      const mesh = make(family,lod,sample);
      validate(mesh);
      if (sample === 2) assert.deepEqual(mesh, make(family,lod,sample));
      low = Math.min(low,mesh.vertices.length/20);
      high = Math.max(high,mesh.vertices.length/20);
    }
    t.diagnostic('LOD '+lod+' generated '+low+'–'+high+' vertices per shape');
  }
}));
