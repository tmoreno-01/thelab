(() => {
  const id = name => document.getElementById(name);
  const main = document.querySelector('main');
  const canvas = document.querySelector('canvas');
  const about = document.querySelector('dialog');
  const floor = new Floor(canvas);
  const sound = new FloorSound();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const camera = {x:0,y:0,a:0,s:1};
  const pressed = (name,on) => id(name).setAttribute('aria-pressed',String(on));
  const format = new Intl.NumberFormat('en-GB');
  let ready = false, manual, follow, quietTimer, last, dirty = true;
  let stopped = reduce, still = 0, pace = 1, frame = 0;
  let society = new Society(impact);

  function impact(kind,p) {
    if (!sound.enabled) return;
    const x = p.px/floor.w*2-1, y = p.py/floor.h*2-1;
    if (Math.abs(x) < 1.12 && Math.abs(y) < 1.12) {
      sound.impact(kind,clamp(x,-1,1),p.opacity*clamp(1.14-.43*(x*x+y*y)));
    }
  }

  // Start close enough to see the tread. Leave the cleaner room to enter,
  // then let the rate of hiring determine how quickly the view opens up.
  function automatic() {
    const {w,h} = floor;
    const time = society.time, n = society.people.length;
    const entry = ease(1.04,2.32,time), reveal = ease(4.06,8.55,time);
    const near = Math.min(880,h*.95,w*1.32);
    const pair = Math.min(h*.365,w/3.96);
    const headcount = n+2+clamp((time-(society.people[n-1]?.born ?? 0))*(.31+.158*n));
    const world = 16+143*ease(1.52,3.10,Math.log10(headcount));
    const extent = Math.max(world,Math.min(31,13+headcount*.31));
    const vertical = ease(.91,1.49,h/w)*ease(4.7,11,time);
    const a = vertical*Math.PI*.5;
    const height = extent*mix(.99,.57,ease(14,95,extent));
    const width = Math.hypot(extent*Math.cos(a),height*Math.sin(a));
    const depth = Math.hypot(extent*Math.sin(a),height*Math.cos(a));
    const fit = Math.min(w/width,h*(h<525 ? .76 : .82)/(TILT*depth));
    const scale = mix(mix(near,pair,entry),fit,reveal);
    return {
      s:scale, a,
      x:-1.19*entry*(1-reveal),
      y:-entry*mix(.53,.95,reveal)
    };
  }

  function frameView(dt,snap) {
    const target = manual || automatic();
    if (follow) {
      const beyond = .43;
      target.x = follow.x+Math.cos(follow.angle)*beyond - Math.sin(target.a)*.54;
      target.y = follow.y+Math.sin(follow.angle)*beyond - Math.cos(target.a)*.54;
    }
    const weight = snap || reduce ? 1 : 1-Math.exp(-dt*(follow ? 6 : manual ? 17 : 8));
    camera.s *= Math.pow(target.s/camera.s,weight);
    for (const key of ['x','y','a']) camera[key] = mix(camera[key],target[key],weight);
    return Math.abs(camera.s-target.s)>.01 || (Math.abs(target.x-camera.x)+Math.abs(target.y-camera.y))*camera.s>.1 ||
      Math.abs(camera.a-target.a)>.0001;
  }

  function worldPoint(x,y,view) {
    const u = (x-floor.w*.5)/view.s, v = (y-floor.mid)/(TILT*view.s);
    const c = Math.cos(view.a), r = Math.sin(view.a);
    return {x:view.x+u*c+v*r,y:view.y-u*r+v*c};
  }
  function setLens(point,x,y,scale,instant) {
    follow = null;
    const s = clamp(scale,Math.min(floor.w,floor.h)/190,Math.max(300,automatic().s*1.4));
    manual = {...camera,s};
    const offset = worldPoint(x,y,manual);
    const radius = Math.min(78,10+society.people.length*.22);
    manual.x = clamp(manual.x+point.x-offset.x,-radius,radius);
    manual.y = clamp(manual.y+point.y-offset.y,-radius*.66,radius*.66);
    if (instant) Object.assign(camera,manual);
    pressed('fit',false);
    dirty = true;
  }
  function zoom(factor,x=floor.w/2,y=floor.mid) {
    const target = manual || camera;
    setLens(worldPoint(x,y,target),x,y,target.s*factor,false);
  }
  function fit() {
    manual = follow = null;
    pressed('fit',true);
    dirty = true;
  }

  function inspect(x,y) {
    if (follow) return fit();
    let nearest, distance = Infinity;
    for (const p of floor.visible) {
      if (p.opacity < .35) continue;
      const d = Math.hypot(x-p.px,y-p.py+.5*camera.s);
      if (d < distance) {nearest=p; distance=d}
    }
    if (nearest && distance < Math.max(72,camera.s*1.2)) {
      follow = nearest;
      manual = {...camera,s:Math.min(floor.w/4.85,floor.h/3.55)};
      pressed('fit',false);
      dirty = true;
    } else if (manual) fit();
    else if (society.time > 5 && nearest) zoom(2.5,x,y);
  }

  function controls() {
    pressed('strike',stopped);
    const action = stopped ? 'Start work' : 'Stop work';
    id('strike').querySelector('span').textContent = action;
    id('strike').title = action+' (Space)';
    dirty = true;
  }
  function restart() {
    society = new Society(impact);
    fit();
    still = 0;
    stopped = false;
    controls();
    frameView(0,true);
  }
  function strike() {
    if (stopped && society.people.length < 2) return restart();
    stopped = !stopped;
    if (!stopped && still > 0) {
      // A new shift begins on the floor as it was left, with no hidden backlog.
      society.marks.clear();
      society.cells.clear();
      for (const p of society.people) {
        if (p.target) p.target = null;
        p.wiping = 0;
        p.mode = 0;
      }
    }
    still = 0;
    controls();
    if (stopped) sound.update(0,pace,0);
  }

  function tick(now) {
    const dt = clamp((now-last)/1000 || 0,0,.095);
    last = now;
    if (ready && !document.hidden && !about.open) {
      if (!stopped) {
        const steps = Math.max(1,Math.ceil(dt*pace*36));
        for (let i=0; i<steps; i++) society.advance(dt*pace/steps);
        dirty = true;
      } else if ((society.time > 0 || !reduce) && still < 5) {
        still = reduce ? 5 : still+dt;
        dirty = true;
      }
    }
    const moving = frameView(dt,false);
    const working = stopped ? 0 : society.people.length;
    sound.update(document.hidden || about.open ? 0 : working,pace,ease(10,170,camera.s));
    if (dirty || moving) {
      floor.paint(society,camera,still);
      if (++frame%4 === 1 || stopped || working < 5) {
        id('working').textContent = format.format(working);
        id('prints').textContent = format.format(Math.round(society.marks.size*(1-ease(.15,3.45,still))));
      }
      dirty = moving;
    }
    requestAnimationFrame(tick);
  }

  const pointers = new Map();
  let start, gesture;
  function midpoint() {
    const [p,q=p] = Array.from(pointers.values());
    return {x:(p.x+q.x)*.5,y:(p.y+q.y)*.5,d:Math.max(1,Math.hypot(p.x-q.x,p.y-q.y))};
  }
  function anchor() {
    const p = midpoint();
    gesture = {p,point:worldPoint(p.x,p.y,camera),s:camera.s};
  }
  canvas.onpointerdown = e => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    start = pointers.size === 1 ? midpoint() : null;
    anchor();
  };
  canvas.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const p = midpoint();
    if (start && Math.hypot(start.x-p.x,start.y-p.y)<5) return;
    start = null;
    setLens(gesture.point,p.x,p.y,gesture.s*p.d/gesture.p.d,true);
  };
  canvas.onpointerup = canvas.onpointercancel = e => {
    if (!pointers.delete(e.pointerId)) return;
    if (start && e.type === 'pointerup') inspect(e.clientX,e.clientY);
    start = null;
    if (pointers.size) anchor();
  };
  canvas.addEventListener('wheel',e => {
    e.preventDefault();
    zoom(Math.exp(clamp(-e.deltaY*(e.ctrlKey ? .013 : .0028),-.67,.67)),e.clientX,e.clientY);
  },{passive:false});

  id('fit').onclick = fit;
  id('out').onclick = () => zoom(.58);
  id('in').onclick = () => zoom(1/.58);
  id('restart').onclick = restart;
  id('strike').onclick = strike;
  id('speed').onclick = () => {
    pace = pace===3 ? 1 : 3;
    pressed('speed',pace===3);
    id('speed').textContent = pace+'×';
    id('speed').title = pace===1 ? 'Triple speed' : 'Normal speed';
    id('speed').setAttribute('aria-label',id('speed').title);
  };
  id('sound').onclick = async () => {
    const on = await sound.setEnabled(!sound.enabled);
    pressed('sound',on);
    id('sound').title = (on ? 'Turn sound off' : 'Turn sound on')+' (M)';
  };
  id('about').onclick = () => about.showModal();
  about.addEventListener('click',e => {
    const box = about.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) about.close();
  });

  function wake() {
    main.classList.remove('quiet');
    clearTimeout(quietTimer);
    if (main.classList.contains('expanded') && !about.open) {
      quietTimer = setTimeout(()=>main.classList.add('quiet'),3000);
    }
  }
  function full(on) {
    main.classList.toggle('expanded',on);
    pressed('expand',on);
    id('expand').setAttribute('aria-label',on ? 'Exit fullscreen' : 'Enter fullscreen');
    wake();
  }
  id('expand').onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (main.classList.contains('expanded')) return full(false);
    try {await main.requestFullscreen()} catch {full(true)}
  };
  document.addEventListener('fullscreenchange',()=>full(Boolean(document.fullscreenElement)));
  for (const event of ['pointermove','pointerdown','keydown','focusin','wheel']) addEventListener(event,wake);
  about.onclose = wake;
  addEventListener('keydown',e => {
    if (about.open || e.metaKey || e.altKey || e.ctrlKey) return;
    const key = e.key.toLowerCase();
    if (key==='escape') {
      if (!document.fullscreenElement) full(false);
      fit();
      return;
    }
    if (key===' ' && e.target.matches('button,a')) return;
    const action = {' ':'strike',r:'restart',m:'sound',f:'expand','+':'in','=':'in','-':'out','0':'fit'}[key];
    if (action) {
      e.preventDefault();
      if (!e.repeat || action==='in' || action==='out') id(action).click();
    }
  });
  addEventListener('resize',()=>{floor.resize(); dirty=true});
  document.addEventListener('visibilitychange',()=>{
    last = performance.now();
    if (document.hidden) sound.update(0,pace,0);
  });

  controls();
  frameView(0,true);
  requestAnimationFrame(tick);
  floor.load().then(()=>{ready = true; dirty = true}).catch(()=>{
    id('status').textContent = 'The cleaners could not load. Reload to try again.';
  });
})();
