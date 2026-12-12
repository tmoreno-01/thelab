(() => {
  'use strict';
  // Each corridor uses one TfL station. The map of the floor is fictional.
  const names = ['Kings Cross St Pancras','Victoria','Green Park','Holborn',
    'Euston','Canary Wharf','London Bridge','Westminster'];
  const codes = ['KSX','VIC','GPK','HBN','EUS','CYF','LNB','WSM'];
  const zone = 'Europe/London';
  const iso = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
  const day = time => iso.format(time);
  const weekday = key => new Date(key+'T12:00:00Z').getUTCDay();
  const sum = arr=>arr.reduce((a,b)=>a+b,0);

  // Daily entry + exit taps. A local extract keeps the work playable offline.
  const days = {
    "2026-11-18":[244046,193018,107382,72783,114469,122680,183359,62230],
    "2026-11-19":[259772,204391,111078,75904,119646,123364,192481,60449],
    "2026-11-20":[249630,179303,117687,57968,119391,102731,174048,57758],
    "2026-11-21":[252209,170615,115448,52612,114209,86600,191490,62130],
    "2026-11-22":[205706,95730,62550,30358,79755,56039,138535,42839],
    "2026-11-23":[220833,170817,94091,58868,95283,108099,154624,60306],
    "2026-11-24":[249081,196847,107569,72471,114363,124928,190683,62162],
    "2026-11-25":[248315,203531,114989,74061,120695,127136,193130,68718],
    "2026-11-26":[159514,131398,83829,27542,88938,76742,125922,43010],
    "2026-11-27":[205381,145248,106817,27282,101711,84402,157148,49965],
    "2026-11-28":[144489,173608,125026,67919,129053,89553,213575,54181],
    "2026-11-29":[111500,117416,74588,37834,109802,70771,151610,46022],
    "2026-11-30":[221856,171703,96499,58262,99748,99357,149969,58192],
    "2026-12-01":[244457,195786,109402,71239,112239,122595,189997,62235],
    "2026-12-02":[260477,211091,116960,75338,118500,121974,196173,63803],
    "2026-12-03":[289420,226704,123985,86070,131134,126750,216858,64120],
    "2026-12-04":[276482,197355,123393,67901,122136,105307,193000,62537],
    "2026-12-05":[253462,188013,122473,63878,123273,85614,233510,70269]
  };

  function readDays(text) {
    const rows = {};
    for (const line of text.split(/\r?\n/)) {
      const [ymd,,station,inwards,outwards] = line.split(',');
      const i = names.indexOf(station);
      if (i<0 || !/^\d{8}$/.test(ymd) || !/^\d+$/.test(inwards) || !/^\d+$/.test(outwards)) continue;
      const key=ymd.slice(0,4)+'-'+ymd.slice(4,6)+'-'+ymd.slice(6);
      (rows[key] ||= Array(8).fill(null))[i] = Number(inwards)+Number(outwards);
    }
    return Object.fromEntries(Object.entries(rows).filter(([,v])=>v.every(Number.isFinite) && sum(v)>0));
  }
  function fresh(sample, now) {
    const time = Date.parse(sample?.timeUtc);
    const n = sample?.percentageOfBaseline;
    return sample?.dataAvailable===true && Number.isFinite(n) && n>=0 &&
      time<=now && time>now-30*60000 && day(time)===day(now);
  }

  function score(now, samples, replay) {
    const today = day(now);
    const dates = Object.keys(days).filter(d=>d<=today).sort().reverse();
    // A device with an unset clock can still show a clearly dated recording.
    if(!dates.length) dates.push(Object.keys(days).sort()[0]);
    const ready = samples.map(s=>fresh(s,now));
    const live = !replay && ready.some(Boolean);
    const date = replay || dates.find(d=>weekday(d)===weekday(today)) || dates[0];
    const taps=days[date];
    const levels = samples.map((s,i)=>ready[i]?s.percentageOfBaseline:null);
    const loads = taps.map((v,i)=>live ? (levels[i]??0)*v : v);
    // A missing reading has no vote in the weighted average. A measured
    // zero is different and still contributes to the denominator.
    const volume = live ? sum(taps.map((v,i)=>ready[i]?v:0)) : sum(taps);
    const activity = live ? sum(loads)/volume : sum(taps)/3000000;
    const weights = sum(loads)>0 ? loads : taps;
    return {
      today, date, dates, taps, levels, live, replay, volume,
      newest:live ? Math.max(...samples.map((s,i)=>ready[i]?Date.parse(s.timeUtc):0)) : null,
      active:live ? ready.filter(Boolean).length : 0,
      pulse:Math.max(0, Math.min(1,activity/.65)),
      weights:weights.map(v=>v/sum(weights))
    };
  }

  async function request(url,options={}) {
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),9000);
    try {
      const response=await fetch(url,{...options,credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
      if(!response.ok) throw Error('TfL unavailable');
      if(options.method==='HEAD') return Number(response.headers.get('Content-Length'));
      if(options.headers?.Range) {
        if(response.status!==206) { controller.abort(); throw Error('No partial response'); }
        return await response.text();
      }
      return await response.json();
    } finally { clearTimeout(timeout); }
  }

  async function recent() {
    const year = Math.max(2026,Number(day(Date.now()).slice(0,4)));
    const root='https://crowding.data.tfl.gov.uk/Network%20Demand/StationFootfall_';
    for(const y of [year,year-1]) {
      const url=root+(y-1)+'_'+y+'%20.csv';
      try {
        const length=await request(url,{method:'HEAD'});
        if(!(length>0)) continue;
        const from=Math.max(0,length-420000);
        const text=await request(url,{headers:{Range:'bytes='+from+'-'}});
        const rows=readDays(from?text.slice(text.indexOf('\n')+1):text);
        if(Object.keys(rows).length) {Object.assign(days,rows);break;}
      } catch { /* Use the previous release or the local extract. */ }
    }
  }

  function listen(onChange) {
    const samples=Array(8).fill(null);
    let lastPoll=0, lastDate='', replay='', busy=false;
    const notify=()=>onChange(score(Date.now(),samples,replay));
    async function refresh() {
      if(document.hidden || busy) return;
      const now=Date.now(), today=day(now);
      const rollover=lastDate!==today;
      if(!rollover && now-lastPoll<300000) {notify();return;}
      lastDate=today;
      lastPoll=now;
      busy=true;
      if(rollover) recent().then(notify);
      const readings=await Promise.allSettled(codes.map(id=>request('https://api.tfl.gov.uk/Crowding/940GZZLU'+id+'/Live')));
      readings.forEach((result,i)=>{
        if(fresh(result.value,Date.now())) samples[i]=result.value;
      });
      busy=false;
      notify();
    }
    notify();
    refresh();
    document.addEventListener('visibilitychange',refresh);
    setInterval(refresh,30000);
    return value=>{replay=days[value]?value:'';notify();};
  }
  window.London={listen,names,score,fresh,readDays,day};
})();
