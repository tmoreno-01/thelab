// Run with node full-employment-white/tests/shift.cjs
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const current = join(__dirname, '..'), archive = join(current, 'versions', 'v.01');
const read = (root,file) => readFileSync(join(root,file),'utf8');
assert.equal(createHash('sha256').update(read(archive,'source.html')).digest('hex'),
  'b8c8e2e5b16e19825a576921f6d63dcb7d12793de1aa3e9e144a301da5c9e0cb');
const html = read(archive,'index.html');
const links = html.match(/<nav aria-label="Versions">([\s\S]*?)<\/nav>/)[1];
assert.deepEqual([...links.matchAll(/<a href="([^"]+)"( aria-current="page")?/g)]
  .map(([,href,active])=>[href,!!active]), [
    ['../../../full-employment/versions/v.01/',false],
    ['../../../full-employment-white/versions/v.01/',true],
    ['../../../full-employment/versions/v.02/',false]
  ]);

const window = {};
runInNewContext(read(archive,'society.js'), {window});
const {Society, LIMIT, STEP} = window.Employment;
for (const seed of [481, 7124, 0x80000000]) {
  const run = new Society(seed), paper = run.paper;
  assert.equal(paper.count,1);
  assert.equal(run.people.length,0);
  for(let i=0; i<4/STEP && !paper.removed; i++) run.tick();
  assert.equal(run.people.length,1);
  assert.equal(paper.made,3);
  assert.equal(paper.removed,1);
  assert.equal(paper.count,2);
  // An unbroken shift should keep finding work and develop new methods.
  let scrubbed = false;
  while(run.elapsed < (seed===481 ? 200 : 40)) {
    run.tick();
    if(!scrubbed) scrubbed = run.people.some(p=>p.rest>0);
  }
  assert.ok(scrubbed && run.people.some(p=>p.buffer));
  assert.ok(run.people.some(p=>p.leader) && run.teams>0);
  if(seed===481) {
    assert.equal(run.people.length,LIMIT);
    assert.ok(paper.count>50000 && paper.removed>50000);
  }
  assert.equal(paper.count, paper.live.length);
  assert.equal(paper.count, paper.made-paper.removed);
  assert.equal(paper.count, paper.cells.reduce((n,c)=>n+c.length,0));
  for (const [index,p] of paper.live.entries()) {
    assert.equal(p.i,index);
    assert.equal(p.bin[p.slot],p);
    assert.equal(Math.fround(p.x),paper.data[index*6]);
    assert.equal(Math.fround(p.y),paper.data[index*6+1]);
    assert.ok(Number.isFinite(p.x+p.y));
  }
  console.log('Seed',seed,'—',run.people.length,'cleaners,',paper.count,'footprints,',run.teams,'teams');
}
