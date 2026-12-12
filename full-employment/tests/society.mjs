// Run from any directory with node full-employment/tests/society.mjs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const load = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
const folder = 'versions/v.01/';
assert.equal(createHash('sha256').update(load(folder+'source.html')).digest('hex'),
  'ab7e69aff3b82488efa65d264d91b513dc613318d0865e1d66c42b6070119a7f');
assert.equal(load('index.html'),load('versions/v.02/source.html'));
const archive = load(folder+'index.html');
assert.match(archive, /<base href="\.\.\/\.\.\/">/);
const links = archive.match(/<nav aria-label="Versions">([\s\S]*?)<\/nav>/)[1];
assert.deepEqual([...links.matchAll(/<a href="([^"]+)"( aria-current="page")?/g)]
  .map(([,href,active])=>[href,!!active]), [
    ['../full-employment/versions/v.01/',true],
    ['../full-employment-white/versions/v.01/',false],
    ['../full-employment/versions/v.02/',false]
  ]);

const Society = runInNewContext(load(folder+'society.js')+'\nSociety');
const events = [];
const world = new Society(kind => {
  if (world.time < 4.5) events.push(kind);
});
function runTo(seconds) {
  while (world.time < seconds) world.advance(1/36);
}

assert.equal(world.marks.size,1);
runTo(3.12);
assert.equal(world.marks.size,3);
assert.equal(world.people.length,1);
runTo(4.45);
assert.deepEqual(events,['step','step','wipe']);
assert.equal(world.marks.size,2);
assert.ok(!world.marks.has(world.first));

runTo(54);
assert.equal(world.people.length,2400);
assert.ok(world.teams.some(t=>t.method===2));
runTo(98);
assert.equal(world.people.length,2400);
assert.ok(world.people.every(p=>Number.isFinite(p.x+p.y+p.angle+p.phase)));
assert.ok(world.teams.some(t=>t.method===3));
assert.ok(world.marks.size>world.people.length);
const grid = new Set(Array.from(world.cells.values()).flat());
assert.equal(grid.size,world.marks.size);
for (const mark of world.marks) {
  assert.ok(grid.has(mark));
  assert.ok(!mark.wiped && world.time-mark.born<=15);
}
console.log('Opening, recruitment, team strategies, long run and spatial index passed.');
