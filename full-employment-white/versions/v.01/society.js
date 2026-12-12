// Positions are in metres on the floor. Positive y points towards the viewer.
(() => {
  'use strict';

  const TAU = 2 * Math.PI, LIMIT = 2400, PAPER = 395000;
  const { floor, cos, sin, atan2, sqrt, min, max, abs } = Math;
  const clamp = (v, a, b) => min(b, max(a, v));
  const cell = (x, y) => (floor(x) + 128) + (floor(y) + 128) * 256;
  const STEP = 1 / 24;

  // Each live impression occurs exactly once in a square-metre bin, and once
  // in a compact drawing list. Swapping the last entry keeps erasure O(1).
  class Paper {
    constructor() {
      this.cells = Array.from({ length: 256 * 256 }, () => []);
      this.live = [];
      this.data = new Float32Array(PAPER * 6);
      this.pool = [];
      this.count = this.made = this.removed = this.overprinted = 0;

    }

    stamp(x, y, angle, side, length, tread, pressure) {
      const bin = this.cells[cell(x, y)];
      // Saturated paper cannot hold infinitely many distinguishable layers.
      // Replace an existing layer of ink in that spot before adding a new one.
      if (bin.length >= 180 || this.count >= PAPER) {
        const old = bin.length >= 180 ? bin[this.made % bin.length] : this.live[this.made % PAPER];
        this.erase(old);
        this.overprinted++;
      }
      const i = this.count++, k = i * 6, data = this.data;
      const p = this.pool.pop() || {};
      p.x = x; p.y = y; p.i = i; p.bin = bin; p.slot = bin.length;
      bin.push(p);
      this.live.push(p);
      data[k] = x; data[k+1] = y;
      data[k+2] = cos(angle) * length; data[k+3] = sin(angle) * length;
      data[k+4] = tread; data[k+5] = side * pressure;
      this.made++;
      return p;
    }

    erase(p) {
      const bin = p.bin, end = bin.pop();
      if (end !== p) {
        bin[p.slot] = end;
        end.slot = p.slot;
      }
      const last = this.live.pop(), n = --this.count;
      if (last !== p) {
        this.data.copyWithin(6*p.i, 6*n, 6*n+6);
        this.live[p.i] = last;
        last.i = p.i;
      }
      this.pool.push(p);
      this.removed++;
    }

    wipe(x, y, radius, limit=Infinity) {
      const r2 = radius * radius;
      for (let j = floor(y-radius); j <= y+radius; j++) {
        for (let i = floor(x-radius); i <= x+radius; i++) {
          const bin = this.cells[cell(i, j)];
          for (let s = bin.length - 1; s >= 0; s--) {
            const p = bin[s], dx = p.x-x, dy = p.y-y;
            if (dx*dx + dy*dy <= r2) {
              this.erase(p);
              if (!--limit) return;
            }
          }
        }
      }
    }
  }

  class Society {
    constructor(seed) {
      this.seed = seed >>> 0;
      this.paper = new Paper();
      this.paper.stamp(0, 0, -1.24, -1, .38, 0, 1);
      this.people = [];
      this.neighbours = new Int32Array(256*256);
      this.elapsed = this.ticks = this.payroll = this.teams = 0;
      this.radius = 2.7;
      this.centre = 0;
      this.jobs = 0;
      this.phase = this.random()*TAU;
      this.outposts = Array.from({length: 7}, (_, i) => ({
        x:0, y:0, angle: i*TAU/7 + (this.random()-.5)*.6, drift: this.random()*TAU
      }));
    }

    random() {
      this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
      return this.seed / 4294967296;
    }

    // Most hiring concentrates around a few moving depots. Couriers sent
    // further afield draw long threads between the dense areas of activity.
    hire() {
      const id = this.people.length, size = .90 + .19*this.random();
      const sector = floor(this.random()*7), door = this.outposts[sector];
      const offset = this.random()*TAU, spread = sqrt(this.random())*this.radius*.13;
      const first = !id;
      const x = first ? -2.32 : door.x + spread*cos(offset);
      const y = first ? -.46 : door.y + spread*sin(offset);
      const role = this.random();
      const w = {
        id, x, y, size, sector, link:0, tx:0, ty:0, vx:0, vy:0,
        a: atan2(-y,-x), speed: first ? 1.03 : 1.24 + this.random()*.65,
        walk: first ? -.34 : this.random()*1.12,
        age:0, deadline:0, distance:100, rest:0, work:0, timer:0,
        curl: (this.random() < .5 ? -1 : 1) * (.15+this.random()*.8),
        bend: this.random() * TAU, style: this.random()<.47 ? 1 : 0,
        print: floor(this.random()*8), opacity: .74+this.random()*.26,
        scrub: id>3 && role<.36, buffer: id>47 && role>.92,
        leader:null, lane:0, team:false, jobs:0, lowered:false
      };
      // A foreperson and two followers are hired together over three vacancies.
      if (id>=21 && id%29 < 3) {
        w.team = true;
        w.scrub = w.buffer = false;
        if (id%29 === 0) this.teams++;
        else {
          const l = w.leader = this.people[id-id%29];
          w.lane = id%29 === 1 ? 1 : -1;
          w.x = l.x - cos(l.a) - w.lane*sin(l.a);
          w.y = l.y - sin(l.a) + w.lane*cos(l.a);
          w.sector = l.sector;
          w.a = l.a;
        }
      }
      this.people.push(w);
      if (first) {
        w.deadline = 5;
        w.size = 1;
        w.style = 0;
      } else {
        this.assign(w);
        if (!w.leader) w.a = atan2(w.ty-w.y,w.tx-w.x);
      }
    }

    assign(w) {
      const r = this.radius;
      // Crews cross the painting together. Some lone workers chase an old
      // print on the other side. The rest choose from a local sample of jobs.
      const far = w.team || this.random() < .22;
      const preferred = far ? min(28, r*1.05) : min(14, 4.3 + r*.24);
      const live = this.paper.live;
      const returning = w.jobs%2===1 && !w.team && w.id%6!==0;
      const door = this.outposts[w.sector];
      let best = Infinity;
      for (let i=0; i<min(live.length, returning ? 26 : 14); i++) {
        const p = live[floor(this.random()*live.length)];
        const dx = p.x-w.x, dy = p.y-w.y;
        const d = sqrt(dx*dx+dy*dy);
        const distance = abs(d - preferred*(.7+this.random()*.84));
        const local = Math.hypot(p.x-door.x,p.y-door.y);
        const score = (returning ? local : distance) + (d<2 ? 10 : 0);
        if (score < best) { w.tx = p.x; w.ty = p.y; best = score; }
      }
      w.curl = (this.random()<.42 ? -1 : 1)*w.curl;
      w.distance = 1000;
      w.deadline = 4.2 + Math.hypot(w.tx-w.x,w.ty-w.y)*1.55;
      w.timer = 0;
    }

    separate() {
      const grid = this.neighbours, people = this.people;
      grid.fill(0);
      for (const w of people) {
        w.vx = 0; w.vy = 0;
        const b = cell(w.x, w.y);
        for (let j = b-256; j <= b+256; j+=256) {
          for (let i=j-1; i<=j+1; i++) {
            for (let k = grid[i]; k; ) {
              const p = people[k-1];
              k = p.link;
              const dx = w.x-p.x, dy = w.y-p.y, d2 = dx*dx+dy*dy;
              if (d2 >= .92) continue;
              const strength = (.96/sqrt(.00001+d2)-1)*2.6;
              w.vx += dx*strength; w.vy += dy*strength;
              p.vx -= dx*strength; p.vy -= dy*strength;
            }
          }
        }
        w.link = grid[b];
        grid[b] = w.id+1;
      }
    }

    stepWorker(w) {
      const dt = STEP;
      w.age += dt;
      w.timer += dt;
      w.deadline -= dt;
      if (w.rest > 0) {
        w.rest -= dt;
        if (w.rest<=0) this.assign(w);
        else {
          if (w.scrub && this.ticks%4===0) {
            const phase = w.timer*14*TAU/8;
            const reach = (.8+.14*cos(phase))*w.size, side = -.152+.08*sin(phase);
            this.paper.wipe(w.x+cos(w.a)*reach-sin(w.a)*side, w.y+sin(w.a)*reach+cos(w.a)*side, .21);
          }
          return;
        }
      }
      if (w.leader) {
        const l = w.leader, u = cos(l.a), v = sin(l.a);
        w.tx = l.x + .25*u - w.lane*v*.93;
        w.ty = l.y + .25*v + w.lane*u*.93;
      }
      const dx = w.tx-w.x, dy = w.ty-w.y;
      const d = sqrt(dx*dx+dy*dy);
      const first = w.id===0 && w.jobs===0;
      const curve = first || w.leader ? 0 : w.curl * min(1,max(0,(d-1.4)*.36)) *
        (1.27*sin(w.timer*.87+w.bend)+.63);
      const aim = atan2(dy,dx)+curve;
      const correction = atan2(sin(aim-w.a),cos(aim-w.a));
      const turn = (w.team ? 1.0 : d<2.6 ? 2.65 : 1.65) * dt;
      w.a += clamp(correction, -turn, turn);
      const u = cos(w.a), v = sin(w.a);
      const speed = (w.leader ? w.leader.speed*clamp(d-.2,.3,1.6) : w.speed) *
        (1 - .39*min(1,abs(correction))) * (w.work>0 && !w.team ? .57 : 1);
      const shift = w.leader ? .35 : .76;
      const sx = (u*speed + shift*w.vx)*dt, sy = (v*speed + shift*w.vy)*dt;
      w.x = clamp(w.x+sx,-120,120);
      w.y = clamp(w.y+sy,-120,120);
      // Crossing each half-cycle deposits the shoe that just touched down.
      const old = floor(w.walk/.56);
      w.walk += sqrt(sx*sx+sy*sy)/w.size;
      const foot = floor(w.walk/.56);
      if (foot!==old) {
        const side = (foot&1) ? -1 : 1;
        const lean = .093*side, front = .28;
        this.paper.stamp(w.x+w.size*(u*front-v*lean), w.y+w.size*(v*front+u*lean),
          w.a+side*.078+(this.random()-.5)*.1, side, .406*w.size,
          w.print, w.opacity*(.84+.16*this.random()));
      }
      if (w.work>0) w.work -= dt;
      const near = d < (w.scrub ? .89 : 1.19)*w.size && abs(correction)<.62;
      if (!w.leader && w.work<=0 && (near || w.deadline<=0 || (w.distance<1.6 && d>w.distance))) {
        w.jobs++; this.jobs++;
        if (w.scrub && near) {
          w.rest = 1.1+this.random()*1.7;
          w.timer = 0;
          return;
        }
        // The first pass clears the original impression after exactly two
        // steps. A solo cleaner must lower the blade again at the next job.
        w.lowered = false;
        w.work = first ? .36 : .22 + this.random()*.42;
        this.assign(w);
      }
      w.distance = d;
      const active = (w.work>0 && !w.lowered) || (w.team && (w.leader||w).timer%8 < 1.7) ||
        (w.buffer && w.timer%7 < 1.2);
      if (active && (first || this.ticks%2===0)) {
        const reach = (w.buffer ? .92 : 1.08) * w.size;
        this.paper.wipe(w.x+u*reach, w.y+v*reach, (w.buffer ? .34 : .49)*w.size, w.team || w.buffer ? Infinity : 1);
        if (!w.team && !w.buffer) w.lowered = true;
      }
    }

    tick() {
      this.elapsed = ++this.ticks * STEP;
      const n = this.people.length;
      if (this.elapsed < 1.05) return;
      // The backlog finances a new hire. Recruitment is rate limited by the
      // size of the existing staff, then levels off at venue capacity.
      if (!n) this.hire();
      if (this.jobs && this.paper.count > n && n<LIMIT) {
        this.payroll += STEP * min(48, .52 + .063*n, .23*this.paper.count);
        while (this.payroll>=1 && this.people.length<LIMIT) {
          this.hire();
          this.payroll--;
        }
      }
      const t = this.elapsed;
      this.radius = 2.7 + 1.37*sqrt(max(0,n-1));
      this.centre = -.21 * this.radius * min(1,n/40);
      const r = this.radius;
      for (let i=0; i<this.outposts.length; i++) {
        const p = this.outposts[i], a = p.angle + .32*sin(t*.067+p.drift);
        const d = r*(.77+.22*sin(t*.047+p.drift+this.phase));
        p.x = this.centre + d*cos(a)*(cos(a)>0 ? 1.55 : .96);
        p.y = d*sin(a)*.85;
      }
      if (this.ticks%3===0) this.separate();
      for (const w of this.people) this.stepWorker(w);
    }
  }
  window.Employment = {Society, STEP, LIMIT};
})();
