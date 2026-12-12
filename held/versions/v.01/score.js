// Each gesture is a pair of approaching contact patches. Times in seconds,
// centres in percent of the plate, radius in percent of its width, then
// seconds in contact and the path along which the two surfaces slide.
const movements = [
  {
    key: 'embrace', name: 'Embrace', duration: 18, decay: 2.65, scale: 1, portrait: 1.65,
    description: 'Two strangers cling to one another, a hand spread across a back.',
    gestures: [
      [0, 34, 65, 22, 3, 5, 7], [.55, 45, 37, 23, 3, 3, 2],
      [1.2, 52, 46, 25, 5, -1, -4], [2, 71, 20, 21, 3.7, 3, 4],
      [2.4, 24, 57, 22, 2, -6, -5], [3.6, 35, 45, 20, 2],
      [4.3, 43, 77, 16, 1.8, 3, 3], [5.9, 76, 27, 18, 2.8, -6, -11],
      [7.2, 46, 31, 22, 3.4, 2, 8], [8.2, 56, 48, 24, 3, -3, -3],
      [9.2, 38, 68, 25, 4, -4, 4], [10.1, 25, 58, 20, 2.7, -6, -5],
      [11, 38, 44, 19, 2], [11.8, 45, 74, 15, 1.8, 2, 7],
      [13, 52, 50, 16, 1.6]
    ]
  },
  {
    key: 'surge', name: 'Surge', duration: 14, decay: 1.15, scale: 1.23, portrait: 1.96,
    description: 'A crowd surges towards us. Hands bunch on shoulders.',
    gestures: [
      [0, 36, 29, 15, 1.5], [.5, 52, 35, 18, 1.9], [1, 25, 52, 22, 2, 8, 8],
      [1.7, 78, 62, 24, 2, -13, 5], [3.2, 16, 72, 22, 1.9],
      [4.6, 71, 28, 20, 1.2], [5.1, 49, 40, 22, 2, -10, 0],
      [6.2, 29, 56, 19, 2], [7, 78, 66, 25, 2.5, -13, 4],
      [8.4, 55, 79, 30, 1.7, -10, 6], [9, 27, 52, 18, 1.7],
      [10, 75, 62, 20, 1.5]
    ]
  },
  {
    key: 'lift', name: 'Overhead', duration: 19, decay: 3.1, scale: 1.14, portrait: 1.04,
    description: 'Many raised hands carry a person horizontally above the crowd.',
    gestures: [
      [0, 47, 43, 19, 3.5, -2, -8], [.9, 33, 39, 22, 4, 1, -8],
      [1.9, 15, 34, 20, 5, -3, -7], [2.6, 61, 39, 24, 3.5, 5, 0],
      [3.3, 79, 44, 18, 3, -5, -3], [4.3, 85, 42, 18, 3],
      [5.4, 22, 49, 23, 3, 0, 15], [6.5, 47, 42, 19, 2, 4, 16],
      [7.9, 73, 44, 17, 2.9, 8, -2], [8.6, 64, 40, 21, 2.8],
      [9.5, 49, 41, 23, 3.5], [10.3, 32, 35, 25, 3.6],
      [11, 14, 35, 23, 4, -2, -9], [12.8, 22, 59, 16, 2, -1, 8]
    ]
  },
  {
    key: 'struggle', name: 'Struggle', duration: 13, decay: 1.35, scale: 1, portrait: 1.12,
    description: 'Two people wrench apart. One holds a wrist, the other a fistful of cloth.',
    gestures: [
      [0, 56, 60, 21, .95, -9, -4], [.35, 67, 32, 24, 1.6, 9, -6],
      [.9, 42, 49, 23, 1.35, -10, -13], [1.5, 78, 57, 17, .85],
      [2.4, 66, 34, 29, .75, 3, -5], [3.1, 58, 61, 21, 1.4],
      [3.4, 42, 45, 24, 1, -10, -8], [4.3, 68, 30, 25, 1, 9, -6],
      [5.8, 55, 59, 22, .7], [6, 67, 33, 29, 1.5, 8, -7],
      [6.4, 42, 46, 29, 1.8, -8, -10], [7.4, 60, 60, 27, 1.55, 14, -1],
      [8.4, 69, 32, 29, 1.6, 5, -3], [9.1, 57, 60, 22, 1.7, -4, 1]
    ]
  },
  {
    key: 'dance', name: 'Dance', duration: 17, decay: .89, scale: 1.21, portrait: 1.94,
    description: 'Thousands dance together. Shoulders collide and arms rise out of the dark.',
    gestures: [
      [0, 42, 55, 17, 2], [.55, 52, 40, 19, 2.7], [1.1, 28, 53, 20, 1.6],
      [1.65, 65, 58, 21, 2], [2.75, 82, 49, 22, 2.5], [3.3, 19, 38, 21, 2],
      [4.4, 51, 39, 20, 2.4], [5.5, 47, 76, 21, 2], [6.6, 58, 25, 18, 1.8],
      [7.7, 43, 56, 20, 1.8], [8.25, 24, 44, 23, 2], [9.35, 76, 48, 25, 2],
      [10.45, 51, 38, 25, 2], [11, 42, 55, 20, 2.2], [12.1, 28, 50, 20, 2],
      [13.2, 52, 40, 19, 1.5]
    ]
  },
  {
    key: 'giant', name: 'Multitude', duration: 17, decay: 3.5, scale: 1.5, portrait: 1.65,
    description: 'The accumulated contact of thousands forms a single enormous face.',
    gestures: [] // No principal performer. Only crowd collisions can expose this plate.
  },
  {
    key: 'alone', name: 'Alone', duration: 18, decay: 2, scale: .83, portrait: 1.38,
    description: 'A solitary figure tries to hold on to a last impression and reaches towards us.',
    // The last person recedes. Repeated, smaller contacts at the outstretched palm.
    gestures: [
      [0, 69, 63, 18, 2.4], [.4, 54, 36, 23, 3], [1, 33, 60, 22, 2.4],
      [3.6, 33, 32, 17, 1.6, -2, 14], [4.8, 53, 35, 19, 1.5],
      [5.4, 67, 67, 16, 1.6], [6.9, 36, 57, 19, 1.4],
      [7.9, 53, 32, 15, 1.3], [8.3, 31, 34, 16, 1.25, 1, 14],
      [9.1, 32, 61, 18, 1.15], [10.1, 31, 58, 14, .85],
      [11.6, 26, 35, 9, .8], [11.85, 32, 29, 9, .9], [12.1, 39, 33, 8, .75],
      [13.4, 32, 58, 11, .8]
    ]
  }
];

const columns = 72, rows = 48;
// A jittered lattice keeps the neighbours of each dancer local. Positions
// oscillate around their resting sites in response to a passing wave.
class Population {
  constructor() {
    this.people = Array.from({ length: columns * rows }, (_, i) => ({
      u: i % columns + Math.random(), v: Math.floor(i / columns) + Math.random(),
      phase: Math.random() * Math.PI * 2, radius: .32 + Math.random() * .22,
      x: 0, y: 0
    }));
    this.lastBeat = -1;
  }
  move(key, time, dt, field, sound) {
    const dancing = key === 'dance', giant = key === 'giant';
    const beat = time * Math.PI * 2 / (dancing ? .55 : 3.8);
    for (const p of this.people) {
      const rhythm = beat - p.u * .14 - p.v * .22;
      p.x = p.u + .36 * Math.sin(rhythm + p.phase) + (giant ? 2.8 * Math.sin(rhythm * .33) : 0);
      p.y = p.v + .32 * Math.cos(rhythm + p.phase * .6) + (giant ? 2 * Math.cos(rhythm * .44) : 0);
    }
    let strongest = 0, pan = .5;
    for (let i = 0; i < this.people.length; i++) {
      const a = this.people[i];
      const y = a.y / rows, x = a.x / columns;
      // A front passes through the crowd. The giant forms from chin to brow.
      const wave = giant ? Math.min(1, time * .2 + y - .93)
        : dancing ? .5 + .5 * Math.cos(beat * .5 - y * 4 - x * 7)
        : .08 + .92 * Math.max(0, Math.cos(time * 1.56 - y * 6 - x * 2));
      if (wave <= 0) continue;
      // Each pair is tested once, against the neighbours to the right and below.
      for (let axis = 0; axis < 2; axis++) {
        if (!axis && i % columns === columns - 1) continue;
        const b = this.people[i + (axis ? columns : 1)];
        if (!b) continue;
        const dx = a.x - b.x, dy = a.y - b.y, reach = a.radius + b.radius;
        const overlap = 1 - (dx * dx + dy * dy) / (reach * reach);
        if (overlap <= 0) continue;
        const force = overlap * wave;
        field.press((a.x + b.x) / (2 * columns), (a.y + b.y) / (2 * rows),
          giant ? .043 : .028, force * dt * (giant ? .33 : .84));
        if (giant && Math.random() < force * dt * .13) {
          field.imprint(x, y, .85);
        }
        if (force > strongest) { strongest = force; pan = x; }
      }
    }
    const tick = Math.floor(time / (dancing ? .55 : .84));
    if (tick !== this.lastBeat && strongest > .3) {
      sound?.pulse(key, pan, strongest * .65);
      this.lastBeat = tick;
    }
  }
}

class Choreography {
  constructor(scene) {
    this.scene = scene;
    if (['surge', 'dance', 'giant'].includes(scene.key)) this.population = new Population();
    this.gestures = scene.gestures.map(([start, x, y, radius, span, dx = 0, dy = 0]) => ({
      start: start * (.985 + .03 * Math.random()), x, y, radius,
      span: span * (.94 + .12 * Math.random()), dx, dy, sounding: false
    }));
  }
  step(field, time, dt, sound, hands) {
    const { key, duration, decay } = this.scene;
    const remain = duration - time;
    field.fade(Math.exp(-dt * (1 / decay + Math.max(0, 2 - remain) * 1.65)));
    if (this.population && remain > (key === 'giant' ? 5 : 3)) {
      this.population.move(key, time, dt, field, sound);
    }
    for (const g of this.gestures) {
      const t = (time - g.start) / g.span;
      if (t <= 0 || t >= 1) continue;
      const pressure = Math.sin(Math.PI * t);
      const x = (g.x + g.dx * t) / 100, y = (g.y + g.dy * t) / 100;
      field.press(x, y, g.radius * .01 * (.45 + .65 * Math.sqrt(pressure)),
        pressure * dt * (key === 'struggle' ? 5.8 : 2.85));
      if (!g.sounding) {
        sound?.pulse(key, x, Math.min(1, g.radius / 23));
        g.sounding = true;
      }
    }
    for (const hand of hands) {
      field.press(hand.x, hand.y, .18, 6 * dt);
      if (time - hand.last > .7) {
        sound?.pulse(key, hand.x, .65);
        hand.last = time;
      }
    }
  }
}
