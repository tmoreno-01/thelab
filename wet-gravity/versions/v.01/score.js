'use strict';

// Each line is one draw of the brush. Knots give x, y, depth,
// half-width and roll in a 24 × 9 field.
const anchors = [
  // Underpainting
  [0, [0,7,-3,2,0],[5,7.1,-2.4,2,.3],[12,7,-3,2.4,.1],[19,7,-2.6,2.5,-.2],[24,7,-3,2.3,0]],
  [7, [24,3.7,-3,2.1,0],[20,4.1,-2.5,2.4,-.2],[14,4.2,-2.4,2.6,.3],[8,5,-3,2,.3],[1,4,-3,3,-.2]],
  [0, [24,1.1,-2.6,1.5,.5],[16,1.4,-2.6,2,-.2],[11,1.9,-2.5,2,.2],[5,1.4,-2.3,2,-.2],[0,1.4,-2.7,1.9,.3]],
  [3, [8,7.5,-1,.1,0],[6,8.6,-.7,1,-.1],[3,7.1,-.4,1.7,.7],[2.7,5.2,-.4,1.2,-.6],[.2,4,-.7,.7,.3]],
  [4, [1,1.3,-1,1,.8],[4.7,3.9,-.3,1.1,0],[8,4.6,-1,.9,-.6],[9.8,7,-.4,1.3,.2],[12,9.3,-1,.3,.9]],
  [1, [10,7,-1,.15,-1],[13.2,8.5,0,1,.1],[17.1,7.9,-.4,1.3,-.2],[20.7,8.5,-.4,.9,.7],[23.8,7.9,0,.85,0]],
  [6, [22,.2,-.2,1.4,.2],[22.6,2.2,-.1,1.1,.2],[21,4.6,-.6,1,-.7],[21.2,7,-.2,1.1,.4],[22,9.6,-.6,.6,.5]],
  [1, [24.5,6,-.3,1.1,.2],[22,5.4,.2,.6,-.3],[19,5.7,0,1.45,.4],[16,5.3,-.6,1.35,.3],[12.4,6.3,-.7,.65,-.9],[10.8,6,-.8,.13,0]],
  [3, [23.8,1.5,-.1,.3,0],[20,2.5,.2,1.6,.6],[17.1,2.3,-.6,1.7,-.5],[14,3.6,-.9,.7,0],[11,3,-.8,1.2,.5],[8.8,1.8,-.4,.75,-.5]],
  [5, [10.5,-.3,0,.2,-1],[13,.65,-.2,1,.2],[16.9,.95,.4,.95,-.4],[21,.3,-.4,.4,.3]],
  [4, [.3,.5,0,.8,.2],[3.6,1.2,.2,1.3,-.5],[6,.5,-.5,1.1,0],[8.9,1.3,-.7,1.5,-.4],[12,2.1,-.6,.45,.3]],

  // A broken crest on the left
  [7, [-.4,7.5,.1,1.2,-.6],[1.9,8.3,1.1,1.3,.4],[4.3,7.7,1.5,1.1,.8],[4.8,6,1.1,.17,-.7],[4.2,5.1,.4,.1,.2]],
  [1, [5.3,7,.6,.16,-.3],[4.4,8.1,1.1,.84,-.1],[2.2,7.9,1.9,1.1,.1],[.9,6.8,1.2,.72,1.1],[.4,5.4,.8,.34,0]],
  [2, [.5,3.5,.1,.1,-.4],[1,4.6,.7,.8,.2],[2.4,6.5,1.8,.83,-.5],[4,6.9,1,.45,-1.4],[5.5,6,1,.13,-.1]],
  [3, [2.2,3.1,1,.2,-.3],[3.1,4.3,1.4,.83,.1],[4.7,4.7,1.7,.85,.8],[6.5,4.1,1.6,.57,-.2],[7.4,3.3,1,.25,1.1]],
  [5, [3.7,9.2,1,1.25,.15],[5.2,8.2,1.9,.8,-.45],[5.7,6.9,2.4,.35,-.7],[5.2,5.6,1.9,.2,.3],[4.2,5.3,1,.1,.2]],
  [4, [8.7,8.1,.1,.4,-.6],[7.9,7.5,1.4,.8,.3],[6.1,6.3,1.5,1.25,-.4],[5.8,5,2.7,.85,1.1],[4.3,5,2.5,.62,.1],[3.6,4.9,1,.04,-1]],
  [0, [1.5,-.2,.5,.67,.1],[2.8,1.4,1.4,1.12,-.6],[4.3,2.9,2,.89,.2],[4.5,3.9,1,.56,.9],[3.7,4.2,.9,.12,.4]],
  [7, [-.7,4,.2,1.05,0],[.9,2.7,1.6,1.4,.5],[2.5,2.7,2.1,.8,-.2],[3.8,3.6,2.6,.7,-.4],[4.8,4.1,2.1,.14,-.9]],
  [2, [6,3.6,.6,.67,.4],[6,2.6,1.7,.9,.1],[4.2,1.6,2.5,.62,-.7],[3.9,.65,2.1,.25,-.2],[4.7,-.6,1.9,.93,0]],
  [3, [5.6,8.3,-.2,.12,-.7],[7,7.9,1,.8,.1],[7.7,6.2,1.5,1.15,.5],[7.5,4.6,1.9,.72,-.3],[8.6,3.6,1.7,.24,0]],

  // Horizontal currents crossing behind the high folds
  [0, [11.7,9.4,.2,.3,1],[12.5,7.7,.8,.78,.5],[14.5,7,1,.87,-.3],[16.1,7.2,1.7,.66,-.95],[18,6.6,.8,.56,-.5],[20.3,7.4,.7,.8,.3]],
  [8, [18.6,7,.2,.17,-1],[16.3,6.2,1.2,.56,-.1],[13.9,6.8,1.6,.72,-.4],[11.6,6,1.1,.83,.3],[9.8,6.5,.7,.3,.4]],
  [4, [8.5,5.9,0,.3,-.7],[11,5,1,1.1,.5],[14.2,5.7,1.7,.59,.2],[16.5,5.5,2,.24,-.9],[17.3,5.2,.9,.07,0]],
  [1, [10.2,4,1,.22,.9],[12.6,4.8,2,1,-.4],[15.7,4.7,2.35,.65,.2],[18.1,5.15,1.4,1.1,.65],[18.7,6.4,1,.2,0]],
  [7, [12.4,1.85,.2,.05,0],[15,2.1,.97,.9,-.6],[17.8,2.45,1.3,1.2,-.1],[19,3.7,1,.53,-1],[18.1,4.6,.6,.07,0]],
  [6, [17.7,3.7,1.4,.09,0],[16.1,3.15,2.4,.8,-.5],[13.6,3.6,2.5,1.12,.14],[12.5,2.6,2.6,.55,.76],[13.1,1.65,1.3,.09,0]],
  [5, [15.9,2.4,1.4,.01,0],[14.5,2.8,2.9,.45,-.2],[13.1,2.9,3.2,.58,-.4],[12.5,2,.9,.25,1]],

  // Weight, suspension and a turn back over the face
  [0, [6.4,.1,.4,.12,-1],[9,.7,1.3,1,-.2],[11.3,1.8,1.8,1.15,.5],[12.3,1.8,1,.44,1.4],[13.5,.1,.4,.08,-.1]],
  [8, [12.9,-1.2,1.6,1.65,.3],[12.8,.55,2.6,1.65,-.1],[12.7,1.6,2.2,.69,-.5],[12.2,2.1,1.5,.28,-1.4]],
  [4, [4.6,.6,1.3,.2,.1],[6.5,1.6,2.7,.95,-.55],[7.8,1.6,2.8,.78,-.8],[9.3,.8,2,.64,.4],[10.9,.3,1.6,.07,-.2]],
  [7, [8,7.1,.4,.2,-.7],[9.9,5.9,1.5,1.32,-.2],[9.3,4.3,2,1.25,.7],[10.2,2.75,2.1,.85,.4],[11.8,1.95,2.3,.05,-1.1]],
  [5, [9.2,7,.7,.08,.6],[10,8.2,2,1.07,-.2],[11.35,7.7,2.8,.76,.7],[11.25,6.2,2.5,.39,.1],[11.2,5.3,2,.06,-.5]],
  [2, [7.9,10.3,2.4,1.5,.1],[8.35,8,3.1,.64,-.4],[8.4,6.4,3.4,.36,.2],[8.3,5,3,1.08,.9],[7.75,3.5,3.5,1.05,-.3],[8.2,2.55,2.4,.25,-.8]],
  [4, [8.2,6,1,.14,-.4],[9.2,5.2,2.8,.44,-.6],[10.4,3.9,3,1.05,.5],[11.4,2.35,2.6,.62,.1],[12,2,1.7,.1,.3]],

  // Buttresses at the far end of the room
  [1, [19.2,8.1,1,.35,.4],[21.1,7.8,1.6,1.14,.25],[22.8,8,1.4,.95,-.3],[23.9,8.8,.8,.54,.3]],
  [7, [24.2,6.2,.5,1.04,-.5],[22.5,4.8,1.5,1.33,.4],[22.9,3,1.4,.93,-.4],[24.4,1.5,.1,.8,.6]],
  [3, [20.5,.6,.4,.4,.2],[22,1.6,2,1.2,-.4],[22,2.9,1.7,.49,.7],[23.3,4.2,1.2,.15,-.6]],
  [4, [16.8,6,1.7,.15,.8],[17.9,5,2.3,.6,-.3],[18.2,3.7,2.7,.93,.4],[17.8,2.1,2.2,.32,-.5],[17.4,.8,2.9,.83,.2],[17.4,-1.15,2.5,.8,0]],
  [0, [17.3,8,.1,.3,.7],[19.3,6.75,1.2,.8,.6],[19.8,4.6,2.1,1.14,-.2],[19.3,3,1.6,1.05,.3],[19.6,.3,1,1,0]],
  [7, [20.5,10.2,1.8,1.1,.3],[20,7.5,2.4,.35,-.4],[19.3,5.2,2.8,.72,.6],[18.9,3.2,2.6,.6,.3],[19.4,1,2.1,.3,-.7]],
  [6, [21,7.9,1,.27,-.4],[20.85,6.2,2.35,.95,.4],[20.05,4.1,3,.45,-.1],[20.2,2.5,3.5,.62,.6],[20.3,.8,3.45,1.27,.25],[20.25,-1.15,2.85,1.42,-.2]],
  [8, [22.9,.2,1,.38,.1],[21.75,.85,2.5,.49,-.3],[21.25,2.4,3.2,.51,-.79],[19.8,3.3,3.4,.17,-.1],[19.4,4.2,2.6,.04,-.1]]
];

const mix = (a,b,t) => a + (b-a)*t;
function randomSource(seed) {
  let x = seed | 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) | 0;
    return (x >>> 0) / 4294967296;
  };
}
const slices = 92;
const ribs = 78;
const rowCount = slices + 1;
const maxStrokes = 164;
const score = new Float32Array(maxStrokes * rowCount * 12);
let strokes = [];

// Build short palette-knife gestures around the long painted paths. Each
// group has a shared direction, but individual marks can shear away from
// it. The brush often reverses, leaving an abrupt crust of paint at one end.
function scatter(previousCount) {
  const count = 96 + Math.floor(random()*(maxStrokes-96+1));
  const total = count===previousCount ? (count===maxStrokes?96:count+1) : count;
  const marks = [...anchors];
  const pick = a => a[Math.floor(random()*a.length)];
  const accent = [0,0,1,1,2,2,3,3,4,5,6,6,7,7,8];
  const flip = random()<.5;
  const faces = anchors.slice(10);
  while(marks.length < total) {
    const [tone,...path] = pick(faces);
    const index = Math.floor(random()*(path.length-1));
    const [x,y,z] = path[index], [u,v] = path[index+1];
    const turn = random()<.32 ? 1.3 : .55;
    const direction = Math.atan2(v-y,u-x)+(random()-.5)*turn*2;
    const f = random();
    const cx=mix(x,u,f), cy=mix(y,v,f);
    const depth=Math.max(1.2,Math.min(4.25,z+random()*1.9-.13));
    const span=1.5+random()*3.45;
    const bend=(random()-.5)*2.1;
    const volume=.29+random()**2*.7;
    const number=1+Math.floor(random()*4);
    for(let j=0;j<number && marks.length<total;j++) {
      const angle=direction+(random()-.5)*.32;
      const c=Math.cos(angle),s=Math.sin(angle);
      const length=span*(.75+.46*random()), lift=(random()-.5)*1.8;
      const width=volume*(j===0 ? 1 : .18+random()*.48);
      const slide=(random()-.5)*1.35, twist=(random()-.5)*1.5;
      const points=[random()<.39 ? tone : pick(accent)];
      const heavyStart = random()<.56;
      for(let k=0;k<4;k++) {
        const a=k/3-.5;
        const along=length*a+slide;
        const across=lift+bend*(1.-6.*a*a)+(random()-.5)*.35;
        const end=k===0 || k===3;
        const tip = (k===0)===heavyStart ? .45+random()*.9 : .1+random()**2*.71;
        const r=end ? tip : .55+random()*.63;
        points.push([cx+along*c-across*s, cy+along*s+across*c,
          depth+random()*.7-.45+(end?-.4:0), width*r, twist+(random()-.5)*1.7]);
      }
      marks.push(points);
    }
  }
  if(!flip) return marks;
  return marks.map(([color,...points])=>[color,...points.map(([x,y,z,w,r])=>[24-x,y,z,w,-r])]);
}
let gestures, impulses, nextWave, random;

// Aperiodic motion. Each knot reads a continuous path through a field
// of random targets. Interpolating the targets keeps velocity continuous.
function drift(t, id) {
  const i = Math.floor(t);
  const sample = k => {
    let h = Math.imul(k ^ id, 0x45d9f3b);
    h = Math.imul(h ^ h >>> 16, 0x45d9f3b);
    return (h ^ h >>> 16) / 2147483648;
  };
  const u = t - i;
  return mix(sample(i), sample(i+1), u*u*(3-2*u));
}

function compose(seed, variation) {
  random = randomSource(seed);
  strokes = scatter(strokes.length);
  impulses = [];
  nextWave = 1.2;
  gestures = strokes.map(([pigment,...points], index) => {
    const palette = [3,5,4,8,6,1,2,0,7];
    if (index > 2 && random()<(variation ? .47 : .16)) pigment = palette[pigment];
    const speed = .06 + random()*.12;
    const phase = random()*77;
    const scale = index < anchors.length ? 1 : .48;
    const energy = scale*(.55+random()*.65)*(index < 3 ? .25 : 1);
    const knots = points.map(([x,y,z,w,r]) => {
      const pin = Math.min(1,Math.max(0,Math.min(y,9-y,x,24-x)*.84));
      const v = (variation ? .96 : .65)*scale;
      return {
        x:x+(random()-.5)*pin*v*1.6, y:y+(random()-.5)*pin*v, z:z+(random()-.5)*v,
        w:w*(index>2 ? 1.17 : 1)*(1+(random()-.5)*v*.5), r:r+(random()-.5)*v, pin, id:random()*2e9|0
      };
    });
    return {knots,speed,phase,energy,pigment,grain:random()*41, pose:points.map(p=>p.slice())};
  });
  wave(0,6+random()*12,3+random()*3);
}

function wave(time,x,y,touch=false) {
  impulses.push({x,y,start:time, velocity:touch?4.1:1.6+random()*2.6,
    strength:(touch ? 1.6 : .6+random()*.8)*(random()>.5 ? 1 : -1), width:touch?1.8:1.8+random()*2.5});
  if (impulses.length > 24) impulses.shift();
}

function animate(time) {
  if (time >= nextWave) {
    wave(time,random()*24,random()*9);
    nextWave = time + 2.4 + random()*6;
  }
  impulses = impulses.filter(p => (time-p.start)*p.velocity < 26);
  let offset=0;
  for(const {knots,pose,speed,phase,energy,pigment,grain} of gestures) {
    const t = time*speed+phase;
    const sway = drift(t*.7,knots[0].id);
    for(let i=0;i<knots.length;i++) {
      const {x,y,z,w,r,pin,id} = knots[i];
      let dx=0,dy=0,dz=0;
      for(const p of impulses) {
        const a = x-p.x, b = y-p.y, d = Math.hypot(a,b)+.3;
        const age = (time-p.start)*p.velocity;
        const u = (age-d)/p.width;
        // A leading swell followed by a narrower trough and a long release.
        const f = Math.min(1,age*.8)*p.strength*Math.exp(-u*u-d*.13);
        dx += (a-.5*b)/d*f;
        dy += (b+.5*a)/d*f;
        dz += (1-2*u)*f;
      }
      // Several overlapping touch waves should swell rather than clip.
      dx=1.7*Math.tanh(dx/1.7);
      dy=1.7*Math.tanh(dy/1.7);
      dz=1.8*Math.tanh(dz/1.8);
      const v = pose[i];
      const motion = t-i*.17;
      v[0]=x+energy*pin*(drift(t,id)*.93+sway*.64+dx*1.2);
      v[1]=y+energy*pin*(drift(t*.87,id+7)*.89+.24*Math.sin(motion*4)+dy*1.13);
      v[2]=z+energy*(.55+.45*pin)*(drift(motion,id+12)*.77+dz*.8);
      v[3]=w*Math.max(.52,1+energy*(.42+.58*pin)*(drift(motion*1.3,id+65)*.3+dz*.21));
      v[4]=r+energy*(.28+.72*pin)*(drift(t*1.04,id+50)*.77+.32*Math.sin(motion*5)+dz*.55);
    }
    // Cubic spine, one sample per slice. Store the unrolled transverse axis
    // as well as the roll so the shader can move individual bristles.
    const end = knots.length-1;
    const roll = energy*drift(t,knots[1].id);
    for(let j=0;j<rowCount;j++) {
      const u = j/slices*end, i = Math.min(end-1,Math.floor(u)), s=u-i;
      const a=pose[Math.max(0,i-1)], b=pose[i], c=pose[i+1], d=pose[Math.min(end,i+2)];
      let tx,ty;
      for(let k=0;k<5;k++) {
        const l=.5*(c[k]-a[k]), m=.5*(d[k]-b[k]), n=b[k]-c[k];
        const q=-3*n-2*l-m, h=2*n+l+m;
        score[offset+k]=b[k]+s*(l+s*(q+s*h));
        if(k===0) tx=l+s*(2*q+3*h*s);
        if(k===1) ty=l+s*(2*q+3*h*s);
      }
      const length = Math.max(.42,Math.hypot(tx,ty));
      score[offset+3]=Math.max(.03,score[offset+3]);
      score[offset+5]=-ty/length;
      score[offset+6]=tx/length;
      score[offset+7]=grain;
      score[offset+8]=pigment;
      score[offset+9]=roll;
      offset+=12;
    }
  }
}
