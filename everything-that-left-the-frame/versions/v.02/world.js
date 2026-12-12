// Distances are in heights of the projected image. The film is always at x = 0.
const edge = 13 / 22;
const reelLength = 112.8;
const between = (lo, hi) => lo + Math.random() * (hi - lo);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const mix = (a,b,t) => a + (b-a)*t;
function ease(t) {
  const x=clamp(t,0,1);
  return x*x*(3-2*x);
}

// Sheet columns, rows, foot line, native direction and ground covered in one cycle.
const prints = {
  trunk: [12,1,.979,-1,.52], light: [12,1,.979,-1,.52], case: [12,1,.979,-1,.63],
  bonnet: [12,1,.979,-1,.5], boy: [4,3,.985,-1,.645],
  gent: [12,1,.984,1,.8], parasol: [12,1,.979,1,.67],
  salute: [10,1,.984,1,0], daisy360: [4,3,.982,1,1.43],
  bird: [5,2,.51,1,.93], dread: [7,1,.965,1,2.22],
  lamp: [1,1,1,1,0], basket: [1,1,1,1,0]
};

// Position and scale of the original walk cycles at the edge of the crop.
// Each row gives time, print, direction, foot height, image height, first pose,
// then distances from the edge, one per exposed frame of the ten-fps print.
const crossings = [
  [1.8,'trunk',1,.422,.751,0,[-.321,-.308,-.279,-.252,-.222,-.184,-.12,-.08,-.052,-.021,.014,.053,.098,.148,.195,.242,.287,.332]],
  [5.9,'case',1,.384,.74,4,[-.26,-.23,-.196,-.151,-.105,-.08,-.042,0,.048,.088,.119,.156,.203,.252,.304]],
  [7.5,'bonnet',1,.427,.738,9,[-.275,-.23,-.202,-.164,-.118,-.082,-.046,.01,.063,.094,.133,.169,.208,.25,.295,.335]],
  [81.2,'boy',-1,.39,.573,0,[-.178,-.152,-.117,-.082,-.047,-.013,.025,.057,.089,.121,.149,.171,.185,.22,.245,.288]],
  [107,'lamp',-1,.102,.447,0,[-.05,-.037,-.024,-.011,.002,.015,.028,.041,.054,.067,.08]]
];
const cuts = [0,12,24,36,48,60,64.8,76.8,88.8,100.8];
const scene = t => cuts.filter(c => t >= c).length - 1;
const isPerson = a => ['case','trunk','bonnet','gent','parasol','boy'].includes(a.kind);

function add(w, kind, x, y, size, dir, extra={}) {
  const a = {id:w.nextId++, kind, x, y, size, dir, born:w.time,
    origin:scene(w.film), cycle:Math.random(), pace:between(.45,.71),
    wait:0, rest:between(4,13), friend:0, ...extra};
  if (kind==='trunk') a.dropAt = between(.87,extent(w)-.5);
  w.cast.push(a);
  return a;
}
function firstAudience() {
  const w = {time:0, film:0, nextId:1, cast:[], visits:0, meetings:0, door:11, social:0};
  // Enter in the middle of a previous projection.
  // Begin with a quieter audience; the engine arrives with its scene.
  add(w,'gent',.718,.375,.492,1,{born:-6,cycle:.29,pace:.55,rest:3.2,origin:8});
  add(w,'parasol',1.052,.564,.621,1,{born:-8,cycle:.68,pace:.47,rest:2,origin:8});
  add(w,'daisy360',1.238,.111,.319,1,{born:-3,pace:.8,origin:5});
  add(w,'boy',-.79,.56,.369,-1,{born:-5,pace:.57,origin:7});
  return w;
}

// The archive plates enter through the film, so their steps carry over the cut.
const cues = [
  ...crossings.map(([t],track)=>[t, w=>add(w,crossings[track][1],0,0,0,crossings[track][2],{track})]),
  [12, w=>walkOn(w,'dread',1,.04,.38,.176,1.26)],
  [15, w=>walkOn(w,'bird',-1,-.25,-.27,.2,1.53)],
  [17.2,w=>walkOn(w,'bird',-1,-.22,-.19,.134,1.8)],
  [24, w=>walkOn(w,'gent',-1,.21,.47,.79,.84)],
  [30, w=>walkOn(w,'parasol',1,.28,.467,.69,.8)],
  [45.1,w=>add(w,'train',-edge,.36,.46,-1)],
  [48, w=>walkOn(w,'bonnet',-1,-.13,.399,.52,.94)],
  [60, w=>add(w,'daisy360',0,.47,.88,1,{study:true,cycle:0,pace:1})],
  [69, w=>walkOn(w,'bird',1,.04,-.247,.245,1.57)],
  [76.8,w=>walkOn(w,'gent',1,.12,.32,.554,.75)],
  [88.8,w=>walkOn(w,'bird',1,-.23,-.31,.154,1.65)],
  [91, w=>walkOn(w,'bird',1,.07,-.25,.183,1.5)],
  [97.6,w=>walkOn(w,'dread',-1,.08,.451,.18,1.47)],
  [100.8,w=>walkOn(w,'trunk',1,-.07,.48,.55,1.07)]
].sort((a,b)=>a[0]-b[0]);

function walkOn(w,kind,dir,x,y,size,pace) {
  // Staged studies remain behind the photograph until their silhouettes cross its side.
  add(w,kind,x,y,size,dir,{onFilm:true,pace,staged:true});
}
function extent(w) { return 1.93 + Math.max(0,w.cast.length-12)*.059; }
function align(a,w) {
  const [start,kind,dir,feet,size,pose,positions] = crossings[a.track];
  const f = clamp((w.film-start)*10,0,positions.length-1);
  const n = Math.min(positions.length-2,Math.floor(f)), u=f-n;
  const distance = mix(positions[n],positions[n+1],u);
  a.x = dir*(edge+distance);
  a.size = size*(.963+.087*f/(positions.length-1));
  a.y = feet+(kind==='lamp'?0:.07*(f/(positions.length-1)-.5));
  a.cycle = (pose+f+.01)/12;
  if (f >= positions.length-1) {
    delete a.track;
    a.departSide=dir;
    a.departTime=w.time;
    a.exitSpeed=(positions.at(-1)-positions.at(-2))*10;
    a.pace=between(.66,.82);
    a.rest=w.time+between(5,11);
    a.depth=between(.35,.74);
    if(kind==='lamp') a.stop=between(.99,extent(w)-.23);
  }
}
function locomotive(a,w,dt) {
  const age = w.time-a.born;
  if (age < 5) a.x -= dt*.46*(1-ease((age-1)/4));
  if (age > 32) a.x -= dt*.133*ease((age-32)/4);
  if (a.x < -extent(w)-3.4) {
    a.x = -between(2.8,extent(w)+2.6);
    a.born = w.time-7;
    a.size = between(.09,.2);
    a.y = between(-.07,.14);
  }
}
function pauseFor(a,w,duration) {
  a.wait = w.time+duration;
  a.rest = a.wait+between(6,19);
  a.cycle = a.kind==='gent' ? .67 : .34;
}
function meet(w) {
  // Check only neighbouring travellers, even after many hours.
  const near = new Map();
  for (const a of w.cast) {
    if (!isPerson(a) || a.track!=null || a.onFilm || a.friend || a.wait>w.time ||
        Math.abs(a.x)<edge+.15 || w.time-a.born<3) continue;
    const cell = Math.floor(a.x*4);
    const b = near.get(cell) || near.get(cell-1) || near.get(cell+1);
    near.set(cell,a);
    if (!b || b.friend || b.dir===a.dir || b.kind===a.kind || b.dir*(a.x-b.x)<0) continue;
    const d = Math.abs(b.x-a.x);
    if (d<.095 || d>.32 || Math.abs(b.y-a.y)>.19) continue;
    w.meetings++;
    const duration = between(2.9,7);
    pauseFor(a,w,duration);
    pauseFor(b,w,duration);
    a.friend=b.id;
    b.friend=a.id;
    a.part=b.part=w.time+duration+between(11,40);
    a.salute=b.salute=w.time;
    a.leads=true;
    b.leads=false;
  }
}
function move(a,w,dt,radius) {
  const age = w.time-a.born;
  if (a.track!=null) return align(a,w);
  if (a.kind==='train') return locomotive(a,w,dt);
  if (a.kind==='lamp') {
    const t=ease((w.time-(a.departTime??w.time))/1.4);
    a.x=Math.max(-a.stop,a.x-dt*mix(a.exitSpeed??.127,.127,t));
    a.y=mix(a.y,.405,dt*.54);
    return;
  }
  if (a.kind==='basket') return;
  if (a.study && age<2.35) { a.cycle=age; return; }
  if (a.study) { delete a.study; a.onFilm=true; }
  if (a.wait>w.time) return;

  let pace = a.pace;
  const companion = w.cast[a.friend-1];
  if (a.friend && w.time>a.part) a.friend=0;
  if (a.friend && !a.leads && companion) {
    const delta=companion.x-a.x;
    a.dir=companion.dir;
    const goal = Math.abs(delta)>.6 ? Math.sign(delta) : a.dir;
    a.dir = goal;
    pace = clamp((companion.pace*companion.size*prints[companion.kind][4]+
      (delta*goal-.2)*1.25)/(a.size*prints[a.kind][4]),.12,1.1);
  }

  const bird=a.kind==='bird', person=isPerson(a);
  if (!a.onFilm && !a.visiting) {
    if (person && !a.friend && w.time>=a.rest && Math.abs(a.x)>edge+.18) {
      pauseFor(a,w,between(3,15));
      if (a.kind==='trunk' && !a.dropped && Math.abs(a.x)>a.dropAt) {
        a.dropped=true;
        add(w,'basket',a.x+a.dir*a.size*.27,a.y,.25*a.size,1);
      }
      // Travellers usually continue outward, especially if still carrying luggage.
      if (Math.random() < (Math.abs(a.x)<radius*.66 ? .14 : .5)) a.dir*=-1;
      return;
    }
    if (a.depth != null) {
      const target = a.depth;
      const factor=person ? 1 : a.kind==='dread' ? .43 : 1.05;
      const settle=a.departTime==null?1:ease((w.time-a.departTime-.35)/2.4);
      a.size=mix(a.size,target*factor,1-Math.exp(-dt*.52*settle));
      a.y=mix(a.y,.018+target*.81,1-Math.exp(-dt*.46*settle));
    }
    // A few of the returning figures pass over the picture. The others pass behind it.
    if (Math.abs(a.x)>edge && Math.abs(a.x)<edge+.18 && a.dir*a.x<0 &&
        w.time>w.door && age>8 && a.origin!==scene(w.film) && !bird) {
      a.visiting=true; // passes behind the projected photograph, not over it
      w.door=w.time+between(11,24);
      w.visits++;
    }
  }
  if (a.visiting) {
    a.size=mix(a.size,person ? .465 : .25,dt*1.65);
    a.y=mix(a.y,.385,dt*2);
  }
  if (bird) a.y+=dt*.13*Math.sin(age*1.43+a.id);
  if (a.kind==='daisy360' && !a.onFilm) pace=.71;
  const leaving=a.departTime==null?1:ease((w.time-a.departTime)/1.5);
  const speed=a.size*prints[a.kind][4]*pace;
  const stride=mix(10/(prints[a.kind][0]*prints[a.kind][1]),pace,leaving);
  a.cycle += stride*dt;
  a.x += a.dir*dt*mix(a.exitSpeed??speed,speed,leaving);
  if(a.departTime!=null && w.time-a.departTime>3.2){delete a.departTime;delete a.departSide;delete a.exitSpeed;}
  if ((a.onFilm || a.visiting) && a.x*a.dir>edge+a.size*.59) {
    a.onFilm=false;
    a.visiting=false;
    a.origin=scene(w.film);
    a.depth=bird ? null : between(.23,.52);
    if (person) a.pace=between(.41,.68);
  }
  if (a.dir*a.x>radius+.18 && !a.visiting && !a.onFilm) {
    a.dir*=-1;
    if (bird) a.y=between(-.8,-.28);
    else a.depth=between(.17,.55);
  }
}
function step(w,dt,filmTime) {
  // Cue at the instant of a crossing, once, including when video.loop wraps.
  const wrapped=w.film-filmTime>reelLength/2;
  // Browsers can round the restored playback position back by a fraction of a frame.
  if (!wrapped && filmTime<w.film) filmTime=w.film;
  for (const [start,enter] of cues) {
    if (wrapped ? start>w.film || start<=filmTime : start>w.film && start<=filmTime) {
      enter(w);
    }
  }
  w.film=filmTime;
  w.time+=dt;
  const radius=extent(w);
  for (const a of w.cast) move(a,w,dt,radius);
  if (w.social<=w.time) { meet(w); w.social=w.time+.24; }
}
