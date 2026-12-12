(() => {
  'use strict';
  const dir = new URL('.',document.currentScript.src).href;
  const $ = id => document.getElementById(id);
  const canvas = $('floor'), room = document.querySelector('main');
  const dialog = document.querySelector('dialog');
  const view = {width:0,height:0,dpr:1,x:0,y:0,zoom:1,alpha:1};
  const speeds = [1,4,12];
  const {min,max,exp,abs,hypot,cos} = Math;
  const clamp = (x,a,b)=>min(b,max(a,x));
  const smooth = x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let run, press, ended, speed=0, previous, bank=0, refresh=true, hudAt=0;
  let auto=true, follow=null, goal={x:0,y:0,zoom:1}, quietTimer;
  const held = new Map();
  const fmt = new Intl.NumberFormat('en-GB');

  function reset() {
    run = new Employment.Society(Math.random()*4294967296);
    ended = null;
    view.alpha = 1;
    canvas.style.opacity = 1;
    setSpeed(0);
    $('stop').innerHTML = '<span></span>Stop work';
    $('stop').classList.remove('again');
    $('status').textContent = '';
    autoFrame();
    resize();
    bank = hudAt = 0;
    previous = performance.now();
    refresh = true;
  }
  function stopWork() {
    if (ended!==null) return reset();
    ended = 0;
    manual();
    $('stop').innerHTML = '<span></span>Start again';
    $('stop').classList.add('again');
    $('speed').disabled = true;
    $('status').textContent = '';
    hudAt = 0;
    refresh = true;
  }
  function setSpeed(i) {
    speed = i;
    $('speed').disabled = false;
    $('speed').querySelector('span').textContent = speeds[i]+'×';
    $('speed').setAttribute('aria-label','Change speed, currently '+speeds[i]+' times');
  }
  function resize() {
    view.width = room.clientWidth;
    view.height = room.clientHeight;
    view.dpr = min(2,devicePixelRatio,Math.sqrt(7400000/(view.width*view.height)));
    canvas.width = Math.round(view.width*view.dpr);
    canvas.height = Math.round(view.height*view.dpr);
    if (auto) {
      compose();
      Object.assign(view,goal);
    }
    refresh = true;
  }

  // Pull back from the first print, then drift between the whole drawing
  // and the outer edge where individual trails are still distinct.
  function compose() {
    const w = view.width, h = view.height, r = run.radius, t = run.elapsed;
    if (follow) {
      goal.x = follow.x;
      goal.y = follow.y-.42;
      goal.zoom = clamp(min(w/5.1,h/5.5),64,110);
    } else if (auto) {
      const open = smooth((t-1.8)/5), growth = smooth((t-11)/24);
      const sweep = reduced ? 0 : smooth((t-34)/29)*(.5+.5*cos((t-53)*.088));
      const z = min(max(w,h*.82),h*1.77);
      const base = min(w/4.9,h/4.5,228);
      const mag = .91+.28*growth + (1.5*sweep);
      goal.zoom = base*(1-open) + min(base,z*mag/(2*r))*open;
      goal.x = r*(.09*growth+.48*sweep) - .34*open*(1-growth);
      goal.y = -.43*open*(1-growth) + .06*r*growth*cos(t*.043);
    }
  }
  function autoFrame() {
    auto = true;
    follow = null;
    $('frame').setAttribute('aria-pressed','true');
    refresh = true;
  }
  function manual() {
    auto = false;
    follow = null;
    $('frame').setAttribute('aria-pressed','false');
    goal = {x:view.x,y:view.y,zoom:view.zoom};
    refresh = true;
  }
  function zoomBy(factor, x=view.width/2, y=view.height/2) {
    if (auto || follow) manual();
    const floor = min(125,min(view.width,view.height*1.5)/(run.radius*2.8));
    const z = clamp(goal.zoom*factor,floor,240);
    goal.x += (x-view.width/2)*(1/goal.zoom-1/z);
    goal.y += (y-view.height/2)*(1/goal.zoom-1/z)/.788;
    goal.zoom = z;
    constrain();
  }
  function constrain() {
    const margin = run.radius*1.4;
    goal.x = clamp(goal.x,-margin,margin);
    goal.y = clamp(goal.y,-margin,margin);
    refresh = true;
  }
  function tap(x,y) {
    if (room.classList.contains('clear')) {showUI();return;}
    if (follow) {autoFrame();return;}
    const dx = view.x+(x-view.width/2)/view.zoom;
    const dy = view.y+(y-view.height/2)/(.788*view.zoom);
    let near = (.74+15/view.zoom)**2;
    for (const w of run.people) {
      const d = (w.x-dx)**2+(w.y-dy-.41)**2;
      if (d<near) {follow=w;near=d;}
    }
    if (follow && ended===null) {
      auto=false;
      $('frame').setAttribute('aria-pressed','false');
    } else {
      manual();
      goal.x=dx;
      goal.y=dy;
      zoomBy(1.85);
    }
  }

  const gap = () => {
    const [a,b] = held.values();
    return hypot(b.x-a.x,b.y-a.y);
  };
  canvas.onpointerdown = e=>{
    if (e.button!==0) return;
    canvas.setPointerCapture(e.pointerId);
    held.set(e.pointerId,{x:e.clientX,y:e.clientY,ox:e.clientX,oy:e.clientY,moved:false});
    if (held.size>1) for(const a of held.values()) a.moved=true;
  };
  canvas.onpointermove = e=>{
    const pt = held.get(e.pointerId);
    if (!pt) return;
    const x=e.clientX, y=e.clientY;
    if (held.size===2) {
      const last=gap();
      pt.x=x;pt.y=y;
      const [a,b]=held.values();
      if (last>5) zoomBy(gap()/last,(a.x+b.x)/2,(a.y+b.y)/2);
    } else if (held.size===1 && (pt.moved || hypot(x-pt.ox,y-pt.oy)>4)) {
      if (follow || auto) manual();
      goal.x-=(x-pt.x)/view.zoom;
      goal.y-=(y-pt.y)/(view.zoom*.788);
      pt.x=x;pt.y=y;pt.moved=true;
      constrain();
    }
  };
  canvas.onpointerup = e=>{
    const pt=held.get(e.pointerId);
    held.delete(e.pointerId);
    if (pt && !pt.moved) tap(e.clientX,e.clientY);
  };
  canvas.onlostpointercapture = e=>held.delete(e.pointerId);
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    zoomBy(exp(-clamp(e.deltaY*(e.ctrlKey ? .009 : .002),-.55,.55)),e.clientX,e.clientY);
  },{passive:false});

  const hideUI = ()=>room.classList.add('clear');
  function showUI() {
    room.classList.remove('clear');
    clearTimeout(quietTimer);
    if (document.fullscreenElement && !dialog.open) quietTimer=setTimeout(hideUI,2800);
  }
  async function toggleScreen() {
    if (!document.fullscreenEnabled) {
      hideUI();
      return;
    }
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }
  if (!document.fullscreenEnabled) {
    $('fullscreen').title='Hide controls';
    $('fullscreen').setAttribute('aria-label','Hide controls');
  }
  document.onfullscreenchange = ()=>{
    const active = !!document.fullscreenElement;
    $('fullscreen').setAttribute('aria-pressed',String(active));
    $('fullscreen').title=active?'Exit full screen':'Full screen';
    showUI();
  };
  document.addEventListener('pointermove',e=>{
    if (e.pointerType==='mouse' && document.fullscreenElement) showUI();
  });
  document.addEventListener('focusin',showUI);
  $('about').onclick=()=>{dialog.showModal();showUI()};
  dialog.onclick=e=>{
    const b=dialog.getBoundingClientRect();
    if(e.target===dialog && (e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom)) dialog.close();
  };
  dialog.onclose=showUI;
  $('stop').onclick=stopWork;
  $('restart').onclick=reset;
  $('speed').onclick=()=>setSpeed((speed+1)%speeds.length);
  $('more').onclick=()=>zoomBy(1.5);
  $('less').onclick=()=>zoomBy(1/1.5);
  $('frame').onclick=()=>{
    if (!auto) autoFrame();
    else {
      manual();
      goal.x=run.centre*.5;
      goal.y=0;
      goal.zoom=min(view.width,view.height*1.6)/(2.58*run.radius);
    }
  };
  $('fullscreen').onclick=toggleScreen;
  addEventListener('keydown',e=>{
    if (e.ctrlKey || e.metaKey || e.altKey || dialog.open || !press) return;
    const key = e.key.toLowerCase();
    if (key===' ' && e.target.closest('button,a')) return;
    switch (key) {
      case 'h': room.classList.contains('clear')?showUI():hideUI();break;
      case 'escape': showUI();autoFrame();break;
      case '+': case '=': zoomBy(1.4);break;
      case '-': zoomBy(1/1.4);break;
      case '0': autoFrame();break;
      case 'f': toggleScreen();break;
      case 'r': reset();break;
      case ' ': if (!e.repeat) stopWork();break;
      default:return;
    }
    e.preventDefault();
  });
  addEventListener('resize',resize);
  document.addEventListener('visibilitychange',()=>{previous=performance.now()});

  function animate(now) {
    const dt = clamp((now-previous)/1000,0,.1);
    previous=now;
    if (ended===null) {
      bank += dt*speeds[speed];
      while(bank>=Employment.STEP) {
        run.tick();
        bank-=Employment.STEP;
        refresh=true;
      }
    } else if (ended<7) {
      ended+=dt;
      // With no one moving, the last wet impressions dry away in silence.
      view.alpha=1-smooth((ended-.35)/1.35);
      canvas.style.opacity=1-smooth((ended-3.2)/3.5);
      refresh=true;
    }
    compose();
    const ease = reduced ? 1 : 1-exp(-dt*(held.size?40:auto?3.1:8));
    for (const key of ['x','y','zoom']) {
      const difference = goal[key]-view[key];
      if (abs(difference)>.0001) {
        view[key]+=difference*ease;
        refresh=true;
      }
    }
    if (refresh) {
      press.paint(view,run);
      refresh=false;
    }
    if (now>=hudAt) {
      $('workers').textContent=fmt.format(ended===null?run.people.length:0);
      $('prints').textContent=fmt.format(ended>=6.7?0:run.paper.count);
      hudAt=now+108;
    }
    requestAnimationFrame(animate);
  }
  async function start() {
    if (location.protocol==='file:') {
      for(const a of document.links) a.href+='index.html';
    }
    reset();
    const prints=makeSoles();
    $('opening').appendChild(prints[0]);
    press=await openPrintRoom(canvas,dir,prints);
    $('opening').remove();
    $('stop').disabled=false;
    previous=performance.now();
    requestAnimationFrame(animate);
  }
  start().catch(error=>{
    console.error(error);
    $('status').textContent='The installation could not load. Reload to try again.';
  });
})();
