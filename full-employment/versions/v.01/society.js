// Units are metres and seconds. People, prints and mop heads share a ground plane.
const TAU = 2 * Math.PI, STEP = .69, REACH = 1.12, LIMIT = 2400;
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const mix = (a,b,u) => a + (b-a)*u;
function ease(a,b,x) {
  const f = clamp((x-a)/(b-a));
  return f*f*(3-2*f);
}
const rand = (a,b) => mix(a,b,Math.random());

// A rota is a closed patrol. Sample the centre line by arc length so a person's
// stride doesn't speed up when a line of cleaners rounds a bend.
class Patrol {
  constructor(points) {
    const n = points.length, at = i => points[(i+n)%n];
    const spline = (a,b,c,d,t) => b + .5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));
    let prev = points[0], remaining = 0;
    this.line = [];
    for (let i = 0; i < n; i++) {
      for (let j = 1; j <= 192; j++) {
        const p = [0,1].map(k => spline(at(i-1)[k], at(i)[k], at(i+1)[k], at(i+2)[k], j/192));
        const length = Math.hypot(p[0]-prev[0],p[1]-prev[1]);
        while (remaining <= length && length > 0) {
          const t = remaining/length;
          this.line.push({x:mix(prev[0],p[0],t), y:mix(prev[1],p[1],t)});
          remaining += .15;
        }
        remaining -= length;
        prev = p;
      }
    }
    const m = this.line.length;
    this.length = m*.15;
    this.line.forEach((p,i) => {
      const a = this.line[(i+m-4)%m], b = this.line[(i+4)%m];
      const length = Math.hypot(b.x-a.x,b.y-a.y);
      p.dx = (b.x-a.x)/length;
      p.dy = (b.y-a.y)/length;
    });
  }

  place(person, s, width) {
    const l = this.line;
    const index = (s/.15%l.length + l.length)%l.length;
    const i = Math.floor(index), p = l[i], q = l[(i+1)%l.length], t = index-i;
    person.x = mix(p.x,q.x,t) - mix(p.dy,q.dy,t)*width;
    person.y = mix(p.y,q.y,t) + mix(p.dx,q.dx,t)*width;
  }
}

// The first teams circle the original print. Later shifts share longer beats
// in opposing directions. The traffic on each beat changes with the workload.
const patrols = [
  [[-5,2],[-4,-4],[2,-5],[6,-1],[3,4],[-2,5]],
  [[-13,4],[-7,-6],[3,-10],[12,-3],[6,7],[-5,9]],
  [[-21,8],[-9,-12],[3,-15],[12,-8],[5,1],[11,6],[23,-5],[17,6],[3,15],[-9,11]],
  [[-34,12],[-24,-5],[-2,-22],[13,-18],[17,-7],[7,-1],[5,-10],[14,-9],[27,8],[34,1],[21,15],[1,19],[-16,11]],
  [[-48,16],[-30,4],[-20,-16],[0,-29],[17,-23],[12,-12],[2,-13],[-4,-5],[6,7],[24,13],[44,-6],[31,13],[9,24],[-20,14]],
  [[-63,19],[-48,8],[-34,-10],[-21,-29],[-2,-36],[17,-28],[5,-29],[-9,-20],[-9,-6],[8,3],[29,-2],[47,-16],[64,-13],[48,-8],[31,12],[4,20],[-27,10],[-49,19]],
  [[-60,23],[-33,9],[-21,-4],[-12,-19],[2,-23],[11,-16],[5,-7],[0,-13],[-5,-8],[6,10],[24,19],[45,14],[57,3],[62,10],[41,26],[6,32],[-28,22]],
  [[-52,-9],[-36,-16],[-27,-6],[-31,0],[-36,-4],[-39,5],[-23,19],[1,22],[24,7],[35,-10],[52,-19],[66,-5],[62,-10],[47,-9],[22,17],[-6,25],[-36,14],[-51,2]],
  [[-66,17],[-52,5],[-46,-4],[-35,-6],[-23,6],[-10,8],[8,-1],[27,-19],[42,-22],[56,-13],[58,2],[47,9],[41,1],[49,-3],[38,-6],[5,17],[-18,15],[-46,9]],
  [[-56,22],[-41,18],[-19,26],[5,29],[27,19],[40,2],[43,-8],[37,-14],[27,-11],[23,-2],[31,-4],[24,8],[6,15],[-23,9],[-52,13],[-65,25]],
].map(points => new Patrol(points));

class Society {
  constructor(impact) {
    this.impact = impact;
    this.people = [];
    this.teams = [];
    this.cells = new Map();
    this.marks = new Set();
    this.time = 0;
    this.hiring = 1;
    this.first = this.print(0,0,-1.22,1);
  }

  // Sparse 2 m bins let a mop look only at the prints within its physical reach.
  print(x,y,angle,side) {
    const key = Math.floor(x*.5)+512*Math.floor(y*.5);
    let cell = this.cells.get(key);
    if (!cell) this.cells.set(key,cell=[]);
    const mark = {x,y,angle,side,cell, born:this.time, wiped:0, claimed:false, ink:rand(.72,1)};
    cell.push(mark);
    this.marks.add(mark);
    return mark;
  }

  remove(mark) {
    this.marks.delete(mark);
    const a = mark.cell;
    const i = a.indexOf(mark);
    a[i] = a[a.length-1];
    a.pop();
  }

  mop(x,y,radius) {
    let touched = 0;
    const x1 = Math.floor((x+radius)*.5), y1 = Math.floor((y+radius)*.5);
    for (let j = Math.floor((y-radius)*.5); j <= y1; j++) {
      for (let i = Math.floor((x-radius)*.5); i <= x1; i++) {
        const cell = this.cells.get(i+512*j);
        if (!cell) continue;
        for (let k = cell.length-1; k >= 0; k--) {
          const mark = cell[k], dx = x-mark.x, dy = y-mark.y;
          if (dx*dx+dy*dy < radius*radius && this.time-mark.born > .27) {
            mark.wiped = this.time;
            this.remove(mark);
            touched++;
          }
        }
      }
    }
    return touched;
  }

  step(p,distance) {
    p.stride += distance;
    if (p.stride < STEP) return;
    p.stride -= STEP;
    p.side *= -1;
    const c = Math.cos(p.angle), s = Math.sin(p.angle), h = p.side*.094;
    const x = p.x-c*.29-s*h, y = p.y-s*.29+c*h;
    const mark = this.print(x,y,p.angle+p.side*.074,p.side);
    mark.ink *= p.opacity;
    mark.pressure = p.team ? p.weight*(1+.42*Math.sin(p.team.phase+p.team.clock*.55)) : 1;
    this.impact('step',p);
  }

  // The first cleaners reserve individual prints. Try to keep a short walk ahead,
  // but double back over your own when nobody else needs help.
  find(p) {
    let best = Infinity, target = null;
    for (const mark of this.marks) {
      if (mark.claimed) continue;
      const dx = mark.x-p.x, dy = mark.y-p.y, d2 = dx*dx+dy*dy;
      if (d2 < 1.19) continue;
      const score = Math.abs(d2-6) + Math.random()*4;
      if (score < best) {
        best = score;
        target = mark;
      }
      if (best < 2 || (this.people.length > 80 && best < 60)) break;
    }
    if (target) target.claimed = true;
    else {
      const a = Math.atan2(-p.y,-p.x)+rand(-1.5,1.5);
      target = {x:p.x+3*Math.cos(a),y:p.y+3*Math.sin(a),walk:true};
    }
    p.target = target;
  }

  solo(p,dt) {
    if (p.wiping > 0) {
      p.wiping -= dt;
      p.phase = (1-p.wiping/p.duration)*2;
      if (p.phase >= .53 && p.target) {
        this.mop(p.target.x,p.target.y,.39);
        p.target = null;
      }
      if (p.wiping <= 0) p.mode = 0;
      return;
    }
    if (!p.target || p.target.wiped) this.find(p);
    const dx = p.target.x-p.x, dy = p.target.y-p.y;
    const goal = Math.atan2(dy,dx), turn = goal-p.angle;
    const diff = Math.atan2(Math.sin(turn),Math.cos(turn));
    p.angle += clamp(diff,-dt*6,dt*6);
    if (Math.abs(diff) > .28) return;

    const d = Math.hypot(dx,dy);
    const advance = clamp(d-REACH,0,dt*p.speed);
    p.x += Math.cos(goal)*advance;
    p.y += Math.sin(goal)*advance;
    this.step(p,advance);
    p.phase = p.stride/(2*STEP) + (p.side > 0 ? 0 : .5);
    if (d-advance <= REACH+.001) {
      if (p.target.walk) {p.target = null; return}
      p.angle = goal;
      p.mode = 1;
      p.wiping = p.duration;
      p.phase = 0;
      this.impact('wipe',p);
    }
  }

  // The patrols progress from pairs, to oblique squeegee lines, to rotating
  // relays. The front of a relay stops to scrub while the next rank advances.
  crew(n) {
    const level = n < 32 ? 0 : n < 72 ? 1 : n < 146 ? 2 : n < 290 ? 3 : n < 500 ? 4 : 5;
    const path = patrols[level < 5 ? level : 5 + Math.floor(Math.random()*5)];
    const method = n < 42 ? 0 : n < 148 ? 1 : (Math.random() < .53 ? 2 : 1);
    const count = method === 0 ? 2 : Math.floor(rand(5,8+level*1.7));
    const team = {
      path, count, method, members:[], speed:rand(1.35,2.32) * (Math.random() < .38 ? -1 : 1),
      s:rand(0,path.length), lane:rand(-.46,.46)*level, phase:rand(0,TAU), clock:0,
      slant:rand(-1.98,1.98), spread:rand(.36,1.01), pressure:0,
      review:rand(9,16), cleared:0, best:0, preferred:method
    };
    this.teams.push(team);
    return team;
  }

  // Compare prints removed per person on successive shifts. Unproductive
  // lines try another technique. Successful ones keep their best technique.
  review(t) {
    const rate = t.cleared/t.count;
    if (rate >= t.best) {
      t.preferred = t.method;
      t.best = rate;
    } else if (rate < t.best*.8) {
      t.method = t.method === t.preferred ? t.method%3+1 : t.preferred;
    }
    t.best *= .92;
    t.cleared = 0;
    t.review += 10;
  }

  recruit() {
    const n = this.people.length;
    const p = {
      id:n, born:this.time, opacity:0, x:0, y:0, angle:0, phase:0, mode:0,
      stride:Math.random()*STEP, side:1, speed:rand(1.32,1.95), duration:rand(.83,1.35),
      wiping:0, check:rand(0,.12), size:rand(.94,1.05)
    };
    if (!n) {
      Object.assign(p,{x:-2.88, stride:.04, target:this.first, speed:1, duration:1.45, size:1});
      this.first.claimed = true;
    } else if (n < 14) {
      const a = n === 1 ? .38 : n*2.4;
      const r = 5+Math.sqrt(n)*1.8;
      p.x = r*Math.cos(a);
      p.y = r*Math.sin(a);
      p.angle = a+Math.PI;
      this.find(p);
    } else {
      let team = this.teams[this.teams.length-1];
      if (!team || team.members.length === team.count) team = this.crew(n);
      p.team = team;
      const i = team.members.length, rank = i-(team.count-1)*.5;
      p.lane = rank*team.spread;
      p.trail = team.slant*rank + rand(-.43,.43);
      p.weight = rand(.66,1.05);
      p.slot = i%3;
      team.members.push(p);
      this.position(p,team,0);
    }
    this.people.push(p);
  }

  position(p,t,dt) {
    const x = p.x, y = p.y;
    // Alternate three ranks. Integrating the pause into the path distance
    // keeps the stationary mop planted, even when the other ranks move past.
    const pause = t.method === 2 && (t.clock+p.slot*1.17)%3.51 < .78;
    if (pause && dt) {
      p.trail -= t.speedNow*dt;
      if (p.mode !== 1) {
        p.mode = 1;
        p.phase = 0;
        this.impact('wipe',p);
      }
      p.phase = (p.phase+dt*1.85)%1;
    } else {
      p.mode = 0;
      const breathing = 1 + .36*Math.sin(t.phase + t.clock*.48);
      // A third technique sweeps successive lanes in a travelling wave.
      const weave = t.method === 3 ? .98*Math.sin(1.54*t.clock+p.lane) : 0;
      const offset = t.lane + p.lane*breathing + 1.1*Math.cos(t.phase+t.clock*.25) + weave;
      t.path.place(p,t.s+p.trail,offset);
      // Shared oscillation flexes the outer patrols like a tide.
      const wave = ease(40,155,t.path.length);
      p.y += wave*(8.5*Math.sin(this.time*.095+p.x*.083+p.y*.021)+2.4*Math.cos(.137*this.time+p.x*.19));
      p.x += wave*4.6*Math.sin(.11*this.time+p.y*.125);
      if (dt) {
        // Catch up after a stationary scrub without jumping to the moving line.
        const dx = p.x-x, dy = p.y-y;
        const distance = Math.hypot(dx,dy);
        const advance = Math.min(distance,dt*3.2);
        if (distance > advance) {
          p.x = x+dx*advance/distance;
          p.y = y+dy*advance/distance;
        }
        if (distance > .001) p.angle = Math.atan2(dy,dx);
        this.step(p,advance);
        p.phase = p.stride/(2*STEP)+(p.side > 0 ? 0 : .5);
      }
    }

    p.check -= dt;
    if (p.check <= 0) {
      p.check += .115;
      const reach = p.mode ? REACH+.28*Math.sin(p.phase*TAU) : REACH;
      const contact = this.mop(p.x+reach*Math.cos(p.angle),p.y+reach*Math.sin(p.angle),
        t.method === 1 ? .39 : .32);
      if (contact) {
        t.pressure += contact;
        t.cleared += contact;
        if (!p.mode) this.impact('wipe',p);
      }
    }
  }

  advance(dt) {
    this.time += dt;
    if (!this.people.length && this.time >= 1.45) this.recruit();
    const n = this.people.length;
    if (this.time >= 4.55 && n < LIMIT && this.marks.size > n) {
      this.hiring += dt*(.31+.158*n);
      while (this.hiring >= 1 && this.people.length < LIMIT) {
        this.recruit();
        this.hiring--;
      }
    }
    for (const t of this.teams) {
      t.clock += dt;
      if (t.clock >= t.review && t.method !== 0) this.review(t);
      // Teams slow down to work through heavy deposits.
      t.pressure *= 1-dt;
      t.speedNow = t.speed/(1+.42*Math.min(1,t.pressure/t.count));
      t.s += dt*t.speedNow;
    }
    for (const p of this.people) {
      p.opacity = ease(0,.52,this.time-p.born);
      if (p.team) this.position(p,p.team,dt);
      else this.solo(p,dt);
    }
    // Faint transferred ink dries between passes. Retire oldest cells first.
    for (const mark of this.marks) {
      if (this.time-mark.born < 15) break;
      mark.wiped = this.time;
      this.remove(mark);
    }
  }
}
