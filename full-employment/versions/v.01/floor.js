const TILT = .76;
function surface(w,h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function half(image) {
  const small = surface(image.width/2,image.height/2);
  const ctx = small.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image,0,0,small.width,small.height);
  return small;
}

// At a distance, the ink dragged between consecutive footfalls reads as one
// dry brush stroke. Draw its individual fibres once, before the first shift.
function fibres() {
  const brush = surface(192,96), g = brush.getContext('2d');
  for (let i=0; i<152; i++) {
    const u = rand(-1,1);
    const y = 48 + 41*u;
    const x = rand(1,62) + u*u*22;
    const end = rand(102,174) + 12*Math.sin(17*u);
    g.globalAlpha = rand(.14,.64)*(1-Math.pow(Math.abs(u),2));
    g.lineWidth = rand(.5,2);
    g.beginPath();
    g.moveTo(x,y-7*u);
    g.quadraticCurveTo(117,y+rand(-2,2),end,y+5*u);
    g.stroke();
  }
  for (let i=0; i<190; i++) {
    g.globalAlpha = rand(.16,.75);
    g.fillRect(rand(0,190),rand(2,94),rand(.5,2),rand(.6,2.2));
  }
  return brush;
}

// Cache the dry brush at different headings. In the long shot there can be
// tens of thousands of impressions on the floor at once.
function brushSheet() {
  const image = surface(512,512);
  const ctx = image.getContext('2d');
  const strokes = [fibres(),fibres(),fibres(),fibres()];
  for (let i=0; i<64; i++) {
    ctx.setTransform(1,0,0,1,(i%8)*64+32,Math.floor(i/8)*64+32);
    ctx.rotate(i*TAU/64);
    ctx.drawImage(strokes[i%4],-29,-12,58,24);
  }
  return image;
}

class Floor {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d',{alpha:false});
    this.soles = [1,2,3,4].map(seed => {
      const a = [makeSole(seed)];
      for (let i=0; i<5; i++) a.push(half(a[i]));
      return a;
    });
    this.brush = brushSheet();
    this.visible = [];
    this.resize();
  }

  async load() {
    const read = async name => {
      const image = new Image();
      image.src = 'versions/v.01/'+name+'.webp';
      await image.decode();
      return image;
    };
    const [sheet,detail] = await Promise.all([read('workers'),read('workers-detail')]);
    this.detail = detail;
    this.sheets = [sheet];
    for (let i=0; i<3; i++) this.sheets.push(half(this.sheets[i]));
  }

  resize() {
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.dpr = Math.min(devicePixelRatio||1,2,Math.sqrt(4100000/(this.w*this.h)));
    this.canvas.width = Math.round(this.w*this.dpr);
    this.canvas.height = Math.round(this.h*this.dpr);
    this.mid = this.h*.5 - (this.w <= 840 && (this.h > 525 || this.w < 540) ? 38 : 0);
  }

  // Project only the floor. The figures are lit, orthographic renders with
  // their own verticals, already foreshortened for this camera elevation.
  paint(society, camera, still) {
    const {ctx, w, h, dpr} = this;
    const s = camera.s, ox = w*.5, oy = this.mid;
    const c = Math.cos(camera.a), r = Math.sin(camera.a);
    const paper = 1-ease(.15,3.45,still);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,w,h);

    // The scale changes continuously, from the rubber tread to deposits of
    // ink. The centres and directions always come from the same live marks.
    const detail = 1 - (1-ease(13,43,s))*ease(22,96,society.people.length);
    const level = clamp(Math.floor(Math.log2(512/(.305*s*dpr))),0,5);
    const size = .305*s;
    const width = size*224/512;
    const stamped = society.people.length > 0;
    const margin = s*2;
    if (paper > 0) {
      for (const mark of society.marks) {
        const dx = mark.x-camera.x, dy = mark.y-camera.y;
        const x = ox+(c*dx-r*dy)*s, y = oy+(r*dx+c*dy)*s*TILT;
        if (x < -margin || x > w+margin || y < -margin || y > h+margin) continue;
        const age = society.time-mark.born;
        const fade = paper * (1-ease(3,15,age));
        const a = mark.angle+camera.a;
        if (detail < .995 && stamped) {
          const k = Math.round(a*64/TAU)&63;
          const pressure = mark.pressure ?? 1;
          const length = (1.08+pressure*1.67)*s;
          ctx.globalAlpha = clamp(fade*(1-detail)*mark.ink*(pressure+.34));
          ctx.drawImage(this.brush,(k%8)*64,(k>>3)*64,64,64,
            x-length*.5,y-length*TILT*.5,length,length*TILT);
        }
        if (detail > .035 || !stamped) {
          const u = Math.cos(a)*dpr, v = Math.sin(a)*dpr;
          const sole = this.soles[Math.floor(mark.born*13)%4][level];
          ctx.setTransform(u,v*TILT,-v*mark.side,u*mark.side*TILT,x*dpr,y*dpr);
          ctx.globalAlpha = fade*(mark.born ? mark.ink*detail : 1);
          ctx.drawImage(sole,-size*.5,-width*.5,size,width);
          ctx.setTransform(dpr,0,0,dpr,0,0);
        }
      }
    }
    if (!this.sheets) return;
    const visible = this.visible;
    visible.length = 0;
    for (const p of society.people) {
      const x = p.x-camera.x, y = p.y-camera.y;
      p.px = ox+(x*c-y*r)*s;
      p.py = oy+(x*r+y*c)*TILT*s;
      if (p.px >= -margin && p.px <= w+margin && p.py >= -margin && p.py <= h+margin) visible.push(p);
    }
    visible.sort((a,b)=>a.py-b.py);
    const sheet = this.sheets[clamp(Math.floor(Math.log2(109/(s*dpr))),0,3)];
    const light = 1-.79*ease(1.6,5,still);
    for (const p of visible) {
      ctx.globalAlpha = p.opacity*light;
      drawWorker(ctx,sheet,p.px,p.py,s*p.size,p.angle+camera.a,still ? 2 : p.mode,p.phase,this.detail);
    }
    ctx.globalAlpha = 1;
  }
}
