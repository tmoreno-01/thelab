// Run offline with node full-employment/tests/london.cjs
const assert = require('node:assert/strict');
global.window = global;
require('../versions/v.02/london.js');
require('../versions/v.02/society.js');
const {Society, LIMIT} = Employment;

const rows = London.names.map((station,i) => `20261205,LU,${station},${i},100`);
assert.deepEqual(London.readDays(rows.slice(1).join('\n')), {});
assert.deepEqual(London.readDays(rows.join('\r\n')), {'2026-12-05': rows.map((_,i) => i+100)});

const now = Date.parse('2026-12-12T14:00:00Z');
const reading = (value, time = now) => ({
  dataAvailable: true, timeUtc: new Date(time).toISOString(), percentageOfBaseline: value
});
const midnight = Date.parse('2027-06-10T23:00:00Z'); // London is on summer time.
assert.equal(London.fresh(reading(.4, midnight - 1000), midnight), false);
assert.equal(London.fresh(reading(.4, midnight), midnight), true);
assert.equal(London.fresh(reading(.4, now + 1000), now), false);

const samples = [
  reading(.5), reading(0), reading(.25), reading(.8, now - 30 * 60000),
  {...reading(.6), dataAvailable:false}, reading(null), reading(-1), null
];
const live = London.score(now, samples);
assert.equal(live.live, true);
assert.equal(live.active, 3);
assert.equal(live.date, '2026-12-05'); // most recent published Saturday
const [a,b,c] = live.taps;
assert.equal(live.volume, a+b+c); // zero crowding is measured, missing data isn't
assert.deepEqual(live.weights, [2*a/(2*a+c), 0, c/(2*a+c), 0, 0, 0, 0, 0]);
assert.equal(London.score(now + 31*60000, samples).live, false);
assert.equal(London.score(0, Array(8).fill(null)).date, '2026-11-18');
const quiet = London.score(now, samples, '2026-11-22');
const busy = London.score(now, samples, '2026-12-03');
assert.equal(quiet.live, false);
assert.equal(quiet.volume, quiet.taps.reduce((n,t) => n+t, 0));
assert.notDeepEqual(quiet.weights, busy.weights);

const shift = new Society(quiet, null, 42);
const capacity = shift.capacity;
shift.setSignal(busy);
assert.ok(shift.capacity > capacity && shift.capacity <= LIMIT);
const {paper, people} = shift;
assert.equal(people.length, 0);
assert.equal(paper.count, 1);
while (!paper.removed && shift.elapsed < 4) shift.tick();
assert.equal(people.length, 1);
assert.deepEqual([paper.made, paper.removed, paper.count], [3, 1, 2]);
assert.ok(paper.live.every(p => p.x !== 0 || p.y !== 0));

while (shift.elapsed < 90) shift.tick();
assert.equal(people.length, shift.capacity);
assert.ok(shift.teams > 0 && people.some(w => w.leader));
assert.deepEqual(new Set(people.map(w => w.rest > 0 ? 2 : w.role)), new Set([0,1,2,3,4,5]));
assert.ok(people.every(w => Number.isFinite(w.x+w.y+w.a+w.phase)));
assert.equal(paper.count, paper.made - paper.removed);
assert.equal(paper.count, paper.live.length);
assert.ok(paper.live.every((p,i) => p.i === i && p.bin[p.slot] === p));
console.log('London readings, dated replays, opening, crews and footprint accounting passed.');
