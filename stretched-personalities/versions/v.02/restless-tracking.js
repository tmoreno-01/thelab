// Same opt-in, local camera and crowd controls as the other Lab artworks.
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const cam = el('cam'), video = el('camera'), overlay = el('landmarks');
  const panel = el('trackingPanel'), status = el('trackingState');
  const ctx = overlay.getContext('2d');
  const asset = 'https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/';
  let run = 0, stream, tracking, pending = false, mirrored = true, library;
  let sendFrame = 0, expire = 0;
  window.restlessContacts = [];

  function handsLibrary() {
    if (window.Hands) return Promise.resolve();
    if (!library) library = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = asset + 'hands.js';
      tag.onload = () => window.Hands ? resolve() : tag.onerror();
      tag.onerror = () => {
        library = null;
        tag.remove();
        reject(new Error('Hand tracking could not load.'));
      };
      document.head.appendChild(tag);
    });
    return library;
  }
  function timeout(promise, ms, reason) {
    let id;
    const limit = new Promise((_, reject) => {
      id = setTimeout(() => reject(new Error(reason)), ms);
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(id));
  }
  function release(source) {
    source?.getTracks().forEach(track => track.stop());
  }
  function stop(error) {
    ++run;
    pending = false;
    cancelAnimationFrame(sendFrame);
    clearTimeout(expire);
    window.restlessContacts = [];
    const old = tracking;
    tracking = null;
    old?.close().catch(() => {});
    release(stream);
    stream = video.srcObject = null;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    cam.textContent = 'Enable tracking';
    cam.setAttribute('aria-pressed','false');
    panel.hidden = !error;
    status.textContent = error?.message || '';
    el('trackingStats').textContent = '';
  }
  function results({multiHandLandmarks: hands = [], handIds = []}) {
    const w = video.videoWidth || 640, h = video.videoHeight || 480, time = performance.now();
    if (w !== overlay.width || h !== overlay.height) {
      overlay.width = w; overlay.height = h;
      el('cameraBox').style.aspectRatio = w + '/' + h;
    }
    ctx.clearRect(0, 0, w, h);
    const contacts = [];
    const px = x => mirrored ? 1 - x : x;
    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i];
      if (!hand?.[20]) continue;
      const palm = [0,5,9,13,17].reduce((c,j) => ({x:c.x+hand[j].x/5,y:c.y+hand[j].y/5}), {x:0,y:0});
      const size = Math.min(1.5,Math.max(.65,7*Math.hypot(hand[5].x-hand[17].x,hand[5].y-hand[17].y)));
      const span=Math.max(.01,Math.hypot(hand[5].x-hand[17].x,hand[5].y-hand[17].y));
      const pinch=Math.hypot(hand[8].x-hand[4].x,hand[8].y-hand[4].y)/span;
      const handle='hand-'+(handIds[i]??i)+'-8';
      const held=(window.restlessContacts||[]).some(p=>p.key===handle&&p.grip);
      const closed=pinch<(held?.55:.32);
      for (const j of [-1,8,4,12,16,20]) {
        const {x,y} = j < 0 ? palm : hand[j];
        contacts.push({x:px(x), y, grip:closed&&j===8,skip:closed&&j!==8, r:size*(j<0?1.3:.64), key:'hand-'+(handIds[i]??i)+'-'+j, time});
      }
      ctx.lineWidth = Math.max(2, w/220);
      ctx.strokeStyle = '#39ff88';
      ctx.fillStyle = '#adffbc';
      for (const chain of [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[0,17]]) {
        ctx.beginPath();
        for (const j of chain) ctx.lineTo(px(hand[j].x)*w,hand[j].y*h);
        ctx.stroke();
      }
      for (const p of hand) {
        ctx.beginPath();
        ctx.arc(px(p.x)*w,p.y*h,Math.max(2.8,w/160),0,2*Math.PI);
        ctx.fill();
      }
    }
    const body = tracking.mapBody((x,y,old,t,r,q) => ({x,y,r,key:q.key,time:t}),mirrored,time);
    window.restlessContacts = contacts.concat(body).filter(c => Number.isFinite(c.x+c.y+c.r));
    clearTimeout(expire);
    expire = setTimeout(() => {window.restlessContacts=[];},450);
    if (tracking.mode === 'hands') status.textContent = hands.length
      ? hands.length + (hands.length === 1 ? ' hand' : ' hands') + ' tracked'
      : 'Looking for hands…';
  }
  cam.onclick = async () => {
    if (pending || stream) return stop();
    const runId = ++run;
    pending = true;
    panel.hidden = false;
    status.textContent = 'Starting tracking…';
    cam.textContent = 'Cancel tracking';
    try {
      const incoming = await window.LALTracking.acquireCamera({
        video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:30},facingMode:'user'},audio:false
      });
      if (run !== runId) return release(incoming);
      video.srcObject = stream = incoming;
      incoming.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
        if (runId === run) stop(new Error('Tracking source disconnected.'));
      }));
      await timeout(video.play(),12000,'Camera did not start.');
      if (run !== runId) return;
      const model = tracking = new window.LALTracking({locateFile: file => asset + file});
      if (['hands','combined'].includes(model.mode)) await timeout(handsLibrary(),25000,'Hand tracking timed out.');
      if (run !== runId) return;
      model.setOptions({modelComplexity:0,minDetectionConfidence:.45,minTrackingConfidence:.45,selfieMode:false});
      model.onResults(r => {if (runId === run) results(r);});
      await timeout(model.initialize(),35000,'Tracking could not start.');
      if (run !== runId) return;
      pending = false;
      cam.textContent = 'Disable tracking';
      cam.setAttribute('aria-pressed','true');
      let lastVideo = -1, sent = 0;
      async function send(t) {
        if (run !== runId) return;
        if (!document.hidden && video.readyState >= 2 && video.currentTime !== lastVideo && t-sent >= 28) {
          sent = t; lastVideo = video.currentTime;
          try { await timeout(model.send({image: video}),8000,'Tracking stopped responding.'); }
          catch(error) {if (runId === run) stop(error); return;}
        }
        if (runId === run) sendFrame = requestAnimationFrame(send);
      }
      sendFrame = requestAnimationFrame(send);
    } catch(error) {if (runId === run) stop(error);}
  };
  el('mirror').onclick = () => {
    mirrored = !mirrored;
    video.classList.toggle('unmirrored',!mirrored);
    window.restlessContacts = [];
    el('mirror').textContent = mirrored ? 'Mirror on' : 'Mirror off';
    el('mirror').setAttribute('aria-pressed',String(mirrored));
  };
  window.addEventListener('pagehide', () => stop());
})();
