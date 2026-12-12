// Positions are in metres on the floor. Positive y points towards the viewer.
(() => {
  'use strict';

  const TAU = 2 * Math.PI, LIMIT = 2400, PAPER = 395000;
  const { floor, cos, sin, atan2, sqrt, min, max, abs } = Math;
  const clamp = (v, a, b) => min(b, max(a, v));
  const cell = (x, y) => (floor(x) + 128) + (floor(y) + 128) * 256;
  const STEP = 1 / 30;

  // Each live impression occurs exactly once in a square-metre bin, and once
  // in a compact list of active prints. Swapping the last entry keeps erasure O(1).
  class Paper {
    constructor(floor) {
      this.floor = floor;
      this.cells = Array.from({ length: 256 * 256 }, () => []);
      this.live = [];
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
      const i = this.count++;
      const p = this.pool.pop() || {};
      p.x = x; p.y = y; p.i = i; p.bin = bin; p.slot = bin.length;
      bin.push(p);
      this.live.push(p);
      this.made++;
      this.floor?.stamp(x,y,angle,side,length,tread,pressure,bin.length);
      return p;
    }

    erase(p) {
      const bin = p.bin, end = bin.pop();
      if (end !== p) {
        bin[p.slot] = end;
        end.slot = p.slot;
      }
      const last = this.live.pop();
      this.count--;
      if (last !== p) {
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

  // Arrival corridors for the eight stations, in the same order as london.js.
  // The paths cross the frame at different angles. The camera never follows.
  const routes = [[-11,-5],[-11,5],[-9,1],[5,-6],[-6,-9],[14,2],[1,7],[1,3]];
  class Society {
    constructor(signal, floor, seed) {
      this.seed = seed>>>0;
      this.paper = new Paper(floor);
      this.paper.stamp(0,0,-1.15,-1,.46,0,1);
      this.people = [];
      this.grid = new Int32Array(65536);
      this.elapsed = this.ticks = this.payroll = this.teams = this.jobs = 0;
      this.setSignal(signal);
      this.phase = this.random()*TAU;
    }

    setSignal(signal) {
      this.signal = signal;
      this.capacity = Math.round(450+1950*Math.min(1,signal.pulse*1.48));
    }

    random() {
      this.seed = (Math.imul(1664525,this.seed)+1013904223)>>>0;
      return this.seed/4294967296;
    }

    sector() {
      let n=this.random();
      for(let i=0;i<8;i++) if((n-=this.signal.weights[i])<=0) return i;
      return 7;
    }

    hire() {
      const id=this.people.length, sector=this.sector();
      const [mx,my]=routes[sector];
      const size=.88+this.random()*.24;
      const r=this.random(), bend=this.random()*TAU;
      // The installation looks across one part of a much larger floor.
      // The first hires come from nearby. Later crews fan out on either side.
      const field=id<53 || this.random()<.041;

      const spread=field ? 3.4 : 23;
      const anchorX=field ? mx : -43 - this.random()*35 + mx*.75;
      const anchorY=field ? my : (this.random()-.5)*158;
      const x=id===0 ? -2.25 : anchorX+spread*cos(bend);
      const y=id===0 ? -.56 : anchorY+spread*sin(bend);
      const role=!id?1:id>24 && r<.06?5:id>18 && r<.17?3:id>4 && r<.38?4:r<.68?0:1;
      const w={
        id,sector,x,y,anchorX,anchorY,field,role,
        a:atan2(-y,-x),link:0,vx:0,vy:0,age:0,tx:0,ty:0,bend,
        size:id?size:1,speed:id?(.99+this.random()*.57)*(role===5 ? .85 : 1):1,
        rest:0,walk:id?this.random()*1.12:-.32,clean:0,deadline:4,task:0,
        tread:floor(this.random()*8),ink:.78+.22*this.random(),curl:(this.random()-.5)*2.4,
        scrub:id>2 && role!==5 && role!==3 && this.random()<.29,
        lane:0,leader:null,crew:false,phase:0,timer:0,contact:false
      };
      if(id>=16 && id%37<3) {
        w.crew=true;w.scrub=false;w.role=1;
        if(id%37===0) this.teams++;
        else {
          const l=w.leader=this.people[id-id%37];
          w.lane=id%37===1 ? -1 : 1;
          w.a=l.a;
          w.x=l.x-cos(l.a)-w.lane*sin(l.a);
          w.y=l.y-sin(l.a)+w.lane*cos(l.a);
          w.sector=l.sector;
          w.field=l.field;
        }
      }
      if(id && !w.leader) {
        this.assign(w);
        w.a=atan2(w.ty-y,w.tx-x);
      }
      this.people.push(w);
    }

    assign(w) {
      const t=this.elapsed, g=w.sector;
      const traffic=this.signal.weights[g];
      // Rotate between cleaning an existing print, retracing the route from
      // the station and relieving a neighbouring team.
      const frequency=.023+.014*traffic;
      const m=w.field ? (g===5||g===6 ? 1.1:.77) : 2.2;
      const x=w.anchorX+m*(3.6*sin(t*frequency+g)+3.9*cos(w.bend));
      const y=w.anchorY+m*(3.8*cos(t*frequency+g)+4.6*sin(w.bend));
      const outbound=w.task%2===0;
      const span=w.crew||w.role===5 ? 16 : 6+this.random()*5;
      const a=w.a+.9+(this.random()-.5)*3.7;
      const px=outbound ? x : x*.38+.62*(w.x+span*cos(a));
      const py=outbound ? y : y*.38+.62*(w.y+span*sin(a));
      let best=Infinity;
      // Search in a widening spiral around the intended destination. Retain
      // the coordinates even when a colleague gets to the print first.
      for(let i=0;i<20;i++) {
        const f=i*2.39996+w.bend, r=i*.49;
        const bin=this.paper.cells[cell(px+r*cos(f),py+r*sin(f))];
        if(!bin?.length) continue;
        const p=bin[floor(this.random()*bin.length)];
        const d=Math.hypot(w.x-p.x,w.y-p.y);
        const score=abs(d-span)*.6+r+(d<3 ? 11:0);
        if(score<best) {w.tx=p.x;w.ty=p.y;best=score;}
      }
      if(!Number.isFinite(best) || (w.field && w.task%5===1 && w.id%11===0)) {
        // No prints in this patch yet. Patrol the route to find another job.
        w.tx=w.field && w.id%11===0 ? 9+10*sin(t*.045+w.bend):px; w.ty=py;
      }
      w.tx=clamp(w.tx,-113,113); w.ty=clamp(w.ty,-113,113);
      w.timer=0;
      w.deadline=4+Math.hypot(w.tx-w.x,w.ty-w.y)*1.55;
    }

    separate() {
      const people=this.people,grid=this.grid;
      grid.fill(0);
      for(const w of people) {
        w.vx=0; w.vy=0;
        const b=cell(w.x,w.y);
        for(let j=b-256; j<=b+256; j+=256) {
          for(let i=j-1; i<=j+1; ++i) {
            for(let k=grid[i]; k;) {
              const p=people[k-1];
              k=p.link;
              const dx=w.x-p.x, dy=w.y-p.y, d=dx*dx+dy*dy;
              if(d>1.21) continue;
              const force=(1.1/sqrt(.00001+d)-1)*2.15;
              w.vx+=dx*force;w.vy+=dy*force;
              p.vx-=dx*force;p.vy-=dy*force;
            }
          }
        }
        w.link=grid[b];
        grid[b]=w.id+1;
      }
    }

    // Match the contact point to the animated tool in each pose.
    wipe(w) {
      const mode=w.rest>0?2:w.role;
      if(mode===5) return;
      const t=w.phase*TAU/10;
      let reach,side,width;
      if(mode===0) {reach=1.05+.09*cos(2*t);side=.07*sin(t);width=.88;}
      if(mode===1) {reach=1.08+.08*cos(2*t);side=.06*sin(t);width=1.08;}
      if(mode===2) {reach=.79+.16*cos(t);side=-.15+.11*sin(t);width=.26;}
      if(mode===3) {reach=.91;side=.16*cos(t);width=.59;}
      if(mode===4) {reach=.94+.10*cos(2*t);side=.53*sin(t);width=.44;}
      const u=cos(w.a)*w.size, v=sin(w.a)*w.size;
      const x=w.x+reach*u-side*v, y=w.y+reach*v+side*u;
      const radius=width*w.size*.5;
      this.paper.wipe(x,y,radius, w.crew || mode===3 ? Infinity : 1);
      this.paper.floor?.wipe(w,x,y,radius,mode);
      w.contact=true;
      w.prevX=x; w.prevY=y;
    }

    move(w) {
      const dt=STEP;
      w.age+=dt;
      w.timer+=dt;
      if(w.rest>0) {
        w.rest-=dt;
        if(w.rest>0) {
          w.phase=floor(w.timer*14)%10;
          if(this.ticks%2===0)this.wipe(w);
          return;
        }
        w.contact=false;
        this.assign(w);
      }
      if(w.leader) {
        const l=w.leader,u=cos(l.a),v=sin(l.a);
        w.tx=l.x+.13*u-v*w.lane*1.02;
        w.ty=l.y+.13*v+u*w.lane*1.02;
      }
      const dx=w.tx-w.x, dy=w.ty-w.y, d=sqrt(dx*dx+dy*dy);
      const first=w.id===0 && w.task===0;
      const curve=first||w.leader?0:w.curl*min(1,max(0,(d-1.6)*.34))*
        (.85*sin(w.bend+w.timer*.79)+.53);
      const aim=atan2(dy,dx)+curve;
      const delta=atan2(sin(aim-w.a),cos(aim-w.a));
      const turn=(w.crew||w.role===5?1.22:d<2.2?2.45:1.78)*dt;
      w.a+=clamp(delta,-turn,turn);
      const u=cos(w.a),v=sin(w.a);
      const pace=first?1:.86+.33*this.signal.pulse;
      const speed=(w.leader?w.leader.speed*clamp(d-.07,.3,1.6):w.speed)*pace*
        (1-.48*min(1,abs(delta)))*(w.clean>0&&!w.crew ? .71 : 1);
      const sway=w.leader ? .32 : .86;
      const sx=(speed*u+sway*w.vx)*dt,sy=(speed*v+sway*w.vy)*dt;
      w.x=clamp(w.x+sx,-120,120);w.y=clamp(w.y+sy,-120,120);
      const old=floor(w.walk/.56);
      w.walk+=sqrt(sx*sx+sy*sy)/w.size;
      w.phase=(Math.round(w.walk/1.12*10)+10)%10;
      const foot=floor(w.walk/.56);
      if(foot!==old) {
        const side=foot%2?-1:1, offset=.098*side;
        this.paper.stamp(w.x+w.size*(u*.28-v*offset),w.y+w.size*(v*.28+u*offset),
          w.a+side*.077+.08*(this.random()-.5),side,w.size*.433,w.tread,
          w.ink*(.78+.22*this.random()));
      }
      w.clean-=dt;
      w.deadline-=dt;
      const near=d<(w.scrub ? .91 : 1.14)*w.size && abs(delta)<.62;
      if(!w.leader && w.clean<=0 && (near||w.deadline<=0)) {
        w.task++; this.jobs++;
        if(w.scrub && near) {
          w.rest=1.65+this.random()*2.8;
          w.timer=0; w.contact=false;
          return;
        }
        w.clean=.16+this.random()*.25;
        this.assign(w);
      }
      const longPass = (w.crew && (w.leader||w).timer%11<3.6) ||
        (w.role===3 && w.timer%10<1.9) || (w.role===4 && w.timer%11<.95);
      if(w.clean>0 || longPass) {
        if(!w.contact || this.ticks%2===0) this.wipe(w);
      } else w.contact=false;
    }

    tick() {
      this.elapsed=++this.ticks*STEP;
      const n=this.people.length;
      if(this.elapsed<1) return;
      if(!n) this.hire();
      const intensity=this.signal.pulse;
      if(this.jobs && this.paper.count>n && n<this.capacity) {
        const rate=min(56,1.34+.094*n,.53*this.paper.count);
        this.payroll+=STEP*rate*(.66+.78*intensity);
        while(this.payroll>=1 && this.people.length<this.capacity) {
          this.hire();
          this.payroll--;
        }
      }
      if(this.ticks%3===0) this.separate();
      for(const w of this.people) this.move(w);
    }
  }
  window.Employment={Society,STEP,LIMIT};
})();
