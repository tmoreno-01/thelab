(() => {
  'use strict';
  const dir=new URL('.',document.currentScript.src).href;
  const $=id=>document.getElementById(id);
  const room=document.querySelector('main'),dialog=document.querySelector('dialog');
  const fmt=new Intl.NumberFormat('en-GB');
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'});
  const dateText=(date,year=false)=>new Date(date+'T12:00:00Z').toLocaleDateString('en-GB',
    {day:'numeric',month:'short',year:year?'numeric':undefined,timeZone:'Europe/London'});
  const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
  const speeds=[1,4,12];
  let signal,run,floor,ended=null,speed=0,previous=0,bank=0,hudAt=0,quietTimer,loaded=false;

  function read(signalNow) {
    signal=signalNow;
    run?.setSignal(signal);
    const {date,dates,live,active,replay,taps,levels,volume}=signal;
    const stamp=live?clock.format(signal.newest):'';
    $('reading').classList.toggle('live',live);
    $('time').textContent=live
      ? dateText(signal.today)+' · '+stamp+' · '+active+(active===1?' station':' stations')
      : (replay?'Replay':'Recorded')+' · '+dateText(date,true);
    if($('date').dataset.dates!==dates.join()) {
      $('date').dataset.dates=dates.join();
      $('date').replaceChildren(new Option('Today',''),...dates.map(d=>new Option(dateText(d,true),d)));
    }
    $('date').value=replay;
    $('source').textContent=live
      ? 'Latest reading at '+stamp+' London time. The work samples station crowding every five minutes. Each percentage is relative to TfL’s station baseline, weighted here by gate taps on '+dateText(date,true)+'. A dash means no fresh reading.'
      : (replay?'':'Live readings unavailable. Using a recorded day. ')+fmt.format(volume)+' entries and exits across eight stations on '+dateText(date,true)+'.';
    $('busyness').textContent=live?'Crowding':'Share';
    $('rows').replaceChildren(...London.names.map((name,i)=>{
      const row=document.createElement('tr');
      const value=live?levels[i]:taps[i]/volume;
      for(const text of [name,fmt.format(taps[i]),value===null?'—':(value*100).toFixed(1)+'%']){
        row.insertCell().textContent=text;
      }
      return row;
    }));
  }

  function setSpeed(i) {
    speed=i;
    $('speed').textContent=speeds[i]+'×';
    $('speed').setAttribute('aria-label','Change speed, currently '+speeds[i]+' times');
  }

  function reset() {
    if(!floor)return;
    floor.clear();
    // A date sets the first assignments. Station weights and fresh readings
    // continue to affect routes, recruitment and pace throughout the shift.
    const seed=Number((signal.live?signal.today:signal.date).replaceAll('-',''));
    run=new Employment.Society(signal,floor,seed);
    ended=null;
    $('ink').style.opacity=$('cast').style.opacity=1;
    setSpeed(0);
    $('speed').disabled=false;
    $('stop').innerHTML='<span></span>Stop work';
    $('stop').classList.remove('again');
    $('workers').textContent='0';
    $('prints').textContent='1';
    $('status').textContent='';
    bank=hudAt=0;
    previous=performance.now();
    floor.draw(run);
  }

  function stop() {
    if(ended!==null) return reset();
    ended=0;
    $('stop').innerHTML='<span></span>Start again';
    $('stop').classList.add('again');
    $('speed').disabled=true;
    $('workers').textContent='0';
  }

  function animate(now) {
    const dt=Math.max(0,Math.min(.1,(now-previous)/1000));
    previous=now;
    if(ended===null) {
      bank+=dt*speeds[speed];
      const draw=bank>=Employment.STEP;
      while(bank>=Employment.STEP) {
        run.tick();
        bank-=Employment.STEP;
      }
      if(draw) floor.draw(run);
      if(now>=hudAt) {
        $('workers').textContent=fmt.format(run.people.length);
        $('prints').textContent=fmt.format(run.paper.count);
        hudAt=now+120;
      }
    } else if(ended<7) {
      ended+=dt;
      $('cast').style.opacity=1-smooth((ended-.35)/1.35);
      $('ink').style.opacity=1-smooth((ended-3.2)/3.5);
      if(ended>=6.7) $('prints').textContent='0';
    }
    requestAnimationFrame(animate);
  }

  const hideUI=()=>room.classList.add('clear');
  function showUI() {
    room.classList.remove('clear');
    clearTimeout(quietTimer);
    if(document.fullscreenElement&&!dialog.open)quietTimer=setTimeout(hideUI,2800);
  }
  async function toggleScreen() {
    if(!document.fullscreenEnabled) {hideUI();return;}
    if(document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }
  document.onfullscreenchange=()=>{
    const active=!!document.fullscreenElement;
    $('fullscreen').setAttribute('aria-pressed',String(active));
    $('fullscreen').title=active?'Exit full screen':'Full screen';
    showUI();
  };
  if(!document.fullscreenEnabled) {
    $('fullscreen').title='Hide controls';
    $('fullscreen').setAttribute('aria-label','Hide controls');
  }
  document.addEventListener('pointermove',e=>{
    if(e.pointerType==='mouse' && document.fullscreenElement)showUI();
  });
  $('cast').onclick=()=>room.classList.contains('clear')?showUI():hideUI();
  document.addEventListener('focusin',showUI);
  $('about').onclick=()=>{dialog.showModal();showUI()};
  $('reading').onclick=()=>{$('about').click();$('date').focus()};
  dialog.onclick=e=>{
    const b=dialog.getBoundingClientRect();
    if(e.target===dialog && (e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom))dialog.close();
  };
  dialog.onclose=showUI;
  $('stop').onclick=stop;
  $('restart').onclick=reset;
  $('speed').onclick=()=>setSpeed((speed+1)%speeds.length);
  $('fullscreen').onclick=toggleScreen;
  addEventListener('keydown',e=>{
    if(e.ctrlKey || e.metaKey || e.altKey || dialog.open || !loaded)return;
    const key=e.key.toLowerCase();
    if(key===' ' && e.target.closest('button,a'))return;
    switch(key) {
      case 'h': $('cast').click();break;
      case 'escape':showUI();break;
      case 'f':toggleScreen();break;
      case 'r':reset();break;
      case ' ':if(!e.repeat)stop();break;
      default:return;
    }
    e.preventDefault();
  });
  addEventListener('resize',()=>{floor?.resize();if(run)floor.draw(run)});
  document.addEventListener('visibilitychange',()=>{previous=performance.now()});

  async function start() {
    if(location.protocol==='file:') {
      for(const a of document.querySelectorAll('main a'))a.href+='index.html';
    }
    const selectDay=London.listen(read);
    $('date').onchange=()=>{selectDay($('date').value);reset()};
    floor=new Floor($('ink'),$('cast'));
    reset();
    await floor.load(dir);
    loaded=true;
    $('stop').disabled=false;
    previous=performance.now();
    requestAnimationFrame(animate);
  }
  start().catch(error=>{
    console.error(error);
    $('status').textContent='The installation could not load. Reload to try again.';
  });
})();
