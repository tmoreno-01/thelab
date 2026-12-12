'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const art = $('art'), stage = $('stage'), panel = $('panel');
  const about = document.querySelector('dialog');
  function unavailable() {
    $('notice').textContent='A paper layer could not load. Reload the page to try again.';
    $('notice').hidden=false;
    document.querySelectorAll('.controls button').forEach(button=>button.disabled=true);
  }
  if (!window.ElsewherePrint || !window.ElsewhereSky) {
    unavailable();
    return;
  }
  const { compose, surface, ready, tear, rng } = window.ElsewherePrint;
  const { at, weather, cities } = window.ElsewhereSky;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const ranges={ himalayas:'Himalayas', patagonia:'Patagonia', namib:'Namib', table:'Table Mountain' };
  const keys = ['altitude','clouds','wind','illumination'];
  const units = ['°','%',' km/h','%'];
  const overrides = {};
  const period = 30;
  let readings = [], index=0, elapsed=0, motion=0, running=!reduce.matches, loaded=false;
  let edition, signals, draw, transition, invalid=false;
  const day = Math.floor(Date.now()/86400000);

  function select(n) {
    const slot = (n%8+8)%8, cycle = Math.floor(n/8);
    const seed = (Math.imul(day,16807) ^ Math.imul(n,0x9e3779b1)) >>> 0;
    const random = rng(seed^0x8c129);
    const city = cities[[0,2,1,3,4,5,6,7][slot]];
    const ridge = [0,2,3,1,3,0,1,2][slot];
    return {
      seed, city, mode:(slot+cycle%4+4)%4,
      range:Object.keys(ranges)[(ridge+cycle%4+4)%4], reverse: n===0 ? false : random()<.5
    };
  }
  function conditions() {
    const { city, seed } = edition;
    const sky = at(city.lat,city.lon);
    const measured = readings[cities.indexOf(city)];
    const r = rng(seed+Math.floor(Date.now()/3600000));
    return {
      altitude:Math.round(sky.altitude), illumination:Math.round(sky.illumination*100),
      wind:Math.round(measured?.wind ?? 6+r()*23), direction:measured?.direction ?? r()*360,
      clouds:Math.round(measured?.clouds ?? r()*85), observed:measured?.observed,
      ...overrides
    };
  }
  function updatePanel() {
    const edited = Object.keys(overrides).length>0;
    $('station').textContent = edition.city.name;
    $('adjust').classList.toggle('changed',edited);
    $('origin').textContent = edited ? 'Using your settings.' : signals.observed ?
      'Weather model · '+utc(signals.observed).slice(0,5)+' UTC' : 'Simulated wind and cloud cover.';
    keys.forEach((id,i)=>{
      const control = $(id);
      control.value = signals[id];
      const value = signals[id]+units[i];
      control.setAttribute('aria-valuetext',value);
      document.querySelector('output[for="'+id+'"]').textContent=value;
    });
  }
  function caption() {
    const city = edition.city;
    const range = ranges[edition.range];
    $('places').innerHTML = city.name+' <span>×</span> '+range;
    $('coordinates').textContent = Math.abs(city.lat).toFixed(2)+'° '+(city.lat<0?'S':'N')+'  ·  '+
      Math.abs(city.lon).toFixed(2)+'° '+(city.lon<0?'W':'E');
    const subject = ['A man watches a schooner.','A whale breaches below a balloon.',
      'An ocean liner passes a lighthouse.','Two women look out from a cliff.'][edition.mode];
    art.setAttribute('aria-label',city.name+' and '+range+' rise above a turquoise sea. '+subject);
  }
  function rebuild() {
    invalid=false;
    signals=conditions();
    updatePanel();
    draw=compose(art,edition,signals);
  }
  function render(now) {
    if (!loaded) return;
    if (invalid) rebuild();
    draw(motion);
    // A fibrous edge reveals the new impression without a blank or double-exposed frame.
    if (transition) {
      const t = Math.min(1,(now-transition.start)/transition.duration);
      if(t>=1) { transition=null; return; }
      const { frame, path, backwards } = transition;
      const c=art.getContext('2d');
      c.save();
      const w=art.width, h=art.height;
      c.setTransform(backwards?-1:1,0,0,1,backwards?w:0,0);
      const dx = (w+h*.42)*t*t*(3-2*t)-h*.21;
      c.translate(dx-7,0);
      c.fillStyle='#fff6e8';
      c.fill(path);
      c.translate(7,0);
      c.clip(path);
      c.setTransform(1,0,0,1,0,0);
      c.drawImage(frame,0,0);
      c.restore();
    }
  }
  function advance(step, automatic=false) {
    if (!loaded) return;
    if (!reduce.matches) {
      const {width:w,height:h}=art, frame=surface(w,h);
      frame.getContext('2d').drawImage(art,0,0);
      const path=new Path2D();
      path.moveTo(0,0);
      tear(path,0,0,h*.12,h,h*.15,rng(edition.seed));
      path.lineTo(w+h,h); path.lineTo(w+h,0); path.closePath();
      transition={ frame, path, start:performance.now(), duration:automatic?2100:720, backwards:step<0 };
    }
    index+=step;
    elapsed=motion=0;
    edition=select(index);
    caption();
    invalid=true;
    render(performance.now());
    progress();
  }
  function resize() {
    if (!loaded) return;
    const {width,height}=art.getBoundingClientRect();
    if (!width || !height) return;
    const density = Math.min(2,Math.max(1.1,window.devicePixelRatio),Math.sqrt(3200000/(width*height)));
    if (draw && art.width===Math.round(width*density) && art.height===Math.round(height*density)) return;
    art.width=Math.round(width*density);
    art.height=Math.round(height*density);
    transition=null;
    invalid=true;
    render(performance.now());
  }
  function progress() {
    $('elapsed').style.transform='scaleX('+elapsed/period+')';
  }
  function play(value) {
    running=value;
    const action = value ? 'Pause' : 'Play';
    $('play').classList.toggle('playing',value);
    $('play').setAttribute('aria-label',action);
    $('play').title=action+' (Space)';
    if (value) invalid=true;
  }
  function showPanel(show) {
    panel.hidden=!show;
    $('adjust').setAttribute('aria-expanded',show);
    if (show) {
      transition=null;
      invalid=true;
      $('dismiss').focus({preventScroll:true});
    }
    else $('adjust').focus({preventScroll:true});
  }
  async function fullScreen() {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (!stage.classList.contains('immersive') && stage.requestFullscreen) {
      try { await stage.requestFullscreen(); return; } catch { /* Embedded browser */ }
    }
    stage.classList.toggle('immersive');
    document.body.style.overflow = stage.classList.contains('immersive') ? 'hidden' : '';
  }
  function save() {
    if(!loaded) return;
    const scale=Math.min(3,3200/Math.max(art.width,art.height),Math.sqrt(6000000/(art.width*art.height)));
    const print=surface(Math.round(art.width*scale),Math.round(art.height*scale));
    compose(print,edition,signals,scale)(motion);
    const name='Elsewhere-'+edition.city.id+'-'+edition.seed+'.png';
    const fail=()=>{
      $('notice').textContent='The browser could not save this print. Try opening Elsewhere on the Lab site.';
      $('notice').hidden=false;
      setTimeout(()=>$('notice').hidden=true,5200);
    };
    try {
      print.toBlob(blob=>{
        if(!blob) return fail();
        const a=document.createElement('a');
        a.href=URL.createObjectURL(blob);
        a.download=name;
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      });
    } catch { fail(); }
  }
  $('prev').onclick=()=>advance(-1);
  $('next').onclick=()=>advance(1);
  $('play').onclick=()=>play(!running);
  $('expand').onclick=$('leave').onclick=fullScreen;
  $('save').onclick=save;
  $('about').onclick=()=>about.showModal();
  $('adjust').onclick=()=>showPanel(panel.hidden);
  $('dismiss').onclick=()=>showPanel(false);
  $('reset').onclick=()=>{
    for(const key of keys) delete overrides[key];
    invalid=true;
  };
  for (const key of keys) $(key).oninput=()=>{
    overrides[key]=Number($(key).value);
    transition=null;
    invalid=true;
  };
  document.addEventListener('pointerdown',e=>{
    if(!panel.hidden && !panel.contains(e.target) && !$('adjust').contains(e.target)) showPanel(false);
  });
  document.addEventListener('keydown',e=>{
    if(about.open || e.target.matches('input') || e.ctrlKey || e.altKey || e.metaKey) {
      if (!about.open && e.key==='Escape' && !panel.hidden) showPanel(false);
      return;
    }
    if(e.key==='Escape' && !panel.hidden) showPanel(false);
    if(e.key==='Escape' && stage.classList.contains('immersive')) fullScreen();
    if(e.key==='ArrowRight') advance(1);
    if(e.key==='ArrowLeft') advance(-1);
    if(e.key.toLowerCase()==='f') fullScreen();
    if(e.code==='Space' && !e.target.closest('a') && (e.target===document.body || e.target.closest('.transport'))) { e.preventDefault(); play(!running); }
  });
  let touch;
  art.addEventListener('touchstart',e=>touch=e.touches.length===1 ? e.touches[0] : null,{passive:true});
  art.addEventListener('touchend',e=>{
    if(!touch) return;
    const dx=e.changedTouches[0].clientX-touch.clientX, dy=e.changedTouches[0].clientY-touch.clientY;
    if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.5) advance(dx<0 ? 1 : -1);
    touch=null;
  });
  reduce.addEventListener('change',()=>play(!reduce.matches));
  const utc = ms=>new Date(ms).toISOString().slice(11,19);
  function tick() { $('clock').textContent=utc(Date.now())+' UTC'; }
  async function refresh() {
    readings = await weather();
    if (running || !loaded || !panel.hidden || reduce.matches) invalid=true;
  }
  let last=0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (now-last<32) return;
    const delta=Math.min(.12,(now-last)/1000);
    last=now;
    if (!loaded || document.hidden || about.open) return;
    if (running) motion+=delta;
    if (running && panel.hidden) {
      elapsed+=delta;
      if(elapsed>=period) { advance(1,true); return; }
      progress();
    }
    if (running || transition || invalid) render(now);
  }
  tick();
  setInterval(tick,1000);
  play(running);
  refresh();
  setInterval(refresh,900000);
  edition=select(index);
  caption();
  ready.then(()=>{
    loaded=true;
    resize();
    new ResizeObserver(resize).observe(art);
    requestAnimationFrame(loop);
  }).catch(unavailable);
})();
