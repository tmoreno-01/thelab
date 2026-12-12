(() => {
  'use strict';
  const canvas = document.querySelector('#garden');
  const notice = document.querySelector('.notice');
  const pause = document.querySelector('#pause');
  const regenerate = document.querySelector('#regenerate');
  const fullscreen = document.querySelector('#fullscreen');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gl = canvas.getContext('webgl2', {alpha:true, premultipliedAlpha:false, antialias:true, powerPreference:'high-performance'});
  const tau = Math.PI * 2;
  const {sin,cos,min,max,sqrt,exp} = Math;
  let width, height, scale, garden = 0, flowers, state, batches;
  let clock = 0, last = 0, frame, paused = reduced.matches, nextWave = 6;
  let waves = [], touch = null, hiddenTimer;
  let texture, scene, ready = false;
  const programs = new Map();

  function message(text) {
    notice.hidden = false;
    notice.textContent = text;
  }
  function program(vertex, fragment) {
    const p = gl.createProgram();
    for (const [kind, name] of [[gl.VERTEX_SHADER,vertex], [gl.FRAGMENT_SHADER,fragment]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader,flowerShaders[name]);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(name+' '+gl.getShaderInfoLog(shader));
      gl.attachShader(p,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const uniforms = {};
    for (const key of ['field','time','pixels']) uniforms[key] = gl.getUniformLocation(p,key);
    programs.set(vertex,{p,uniforms});
  }

  function mesh(name, rows, cols) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = [];
    function buffer(target, data) {
      const b = gl.createBuffer();
      buffers.push(b);
      gl.bindBuffer(target,b);
      if (data) gl.bufferData(target,data,gl.STATIC_DRAW);
      return b;
    }
    const vertices = [], indices = [];
    if (rows) {
      for (let i=0; i<=rows; i++) for (let j=0; j<=cols; j++) {
        vertices.push(i/rows,2*j/cols-1);
        if (i && j) {
          const k=i*(cols+1)+j;
          indices.push(k-cols-2,k-1,k,k,k-cols-1,k-cols-2);
        }
      }
      buffer(gl.ARRAY_BUFFER,new Float32Array(vertices));
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
      buffer(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices));
    }
    const parts = buffer(gl.ARRAY_BUFFER);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1,4,gl.FLOAT,false,0,0);
    gl.vertexAttribDivisor(1,1);
    gl.bindVertexArray(null);
    const items = [];
    return {
      add(...v) { items.push(...v); },
      upload() {
        gl.bindBuffer(gl.ARRAY_BUFFER,parts);
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(items),gl.STATIC_DRAW);
      },
      draw() {
        const {p,uniforms:u} = programs.get(name);
        gl.useProgram(p);
        gl.uniform2f(u.field,width,height);
        gl.uniform1f(u.time,clock);
        gl.uniform1f(u.pixels,scale);
        gl.bindVertexArray(vao);
        if (rows) gl.drawElementsInstanced(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0,items.length/4);
        else gl.drawArraysInstanced(gl.POINTS,0,1,items.length/4);
      },
      release() {
        gl.deleteVertexArray(vao);
        for (const b of buffers) gl.deleteBuffer(b);
      }
    };
  }

  function randomStream(seed) {
    return () => {
      seed = (Math.imul(1664525,seed) + 1013904223) >>> 0;
      return seed/4294967296;
    };
  }

  // Inner pigment and rim light. Each row can grow any of the six corollas.
  const palette = [
    [1,.033,.114, 1,.58,.35],       // vermilion
    [.96,.04,.42, 1,.69,.85],      // carmine
    [.22,.083,.94, .65,.73,1],      // iris
    [1,.32,.035, 1,.89,.26],       // saffron
    [.055,.18,.94, .31,.84,1],      // electric blue
    [.90,.28,.35, 1,.97,.78],      // pearl
    [.47,.064,.76, 1,.43,.98],     // orchid
    [.69,.043,.16, 1,.22,.44]      // wine
  ];
  // Pigment travels across the field much more slowly than the breeze.
  const seasons = [
    [0,1,2,3,4,5,6,7], [2,6,4,5,2,1,4,6],
    [1,3,7,0,6,3,1,5], [5,2,6,1,4,0,7,2]
  ];
  const petals = [[8,6],[19,14],[12,9,7],[6,5],[19,15,10],[7,5]];

  function grow() {
    const rnd = randomStream(417623+garden*91258);
    const between = (a,b) => a+(b-a)*rnd();
    const pick = a => a[Math.floor(rnd()*a.length)];
    const portrait = width < height*.93;
    const unit = max(.54,min(height/900,width/(portrait?650:1310)));
    const anchors = portrait ? [
      [.64,.39,205,3,0],[.18,.59,165,2,2],[.24,.22,133,4,1],
      [.83,.74,153,1,3],[.74,.135,94,5,5],[.39,.807,117,0,1],
      [.014,.405,94,1,3],[.91,.555,116,4,4]
    ] : [
      [.402,.425,221,3,0],[.705,.59,183,2,2],[.154,.66,166,4,1],
      [.81,.248,128,0,5],[.591,.202,138,1,3],[.929,.695,157,3,7],
      [.309,.771,95,5,3],[.537,.795,128,1,1],[.165,.222,117,2,4],
      [.018,.37,106,5,7],[.952,.386,92,1,6]
    ];
    const base = [];
    function add(x,y,r,kind,tint,light,layer) {
      base.push({x,y,r,kind,tint,light,layer});
    }
    for (const [x,y,r,k,c] of anchors) {
      const jitter = garden ? .055 : .008;
      add(width*(x+between(-jitter,jitter)),height*(1-y+between(-jitter,jitter)),
        r*unit*(garden?between(.82,1.15):1),
        garden?pick([0,1,2,3,4,5]):k, garden?pick([0,0,1,2,2,3,4,5,6,7]):c,1,3);
    }
    // Best-candidate sampling colonises negative space without imposing a grid.
    const area = width*height/(unit*unit*1300000);
    for (let layer=2; layer>=0; layer--) {
      const count = Math.round([42,24,16][layer]*area);
      for (let i=0;i<count;i++) {
        const r = unit*[between(14,42),between(33,69),between(66,115)][layer];
        let best=-Infinity, bx,by;
        for (let attempt=0; attempt<32; attempt++) {
          const x=between(.005,.995)*width, y=between(.025,.94)*height;
          let score=Infinity;
          for (const f of base) {
            const dx=f.x-x, dy=f.y-y;
            score=min(score,(dx*dx+dy*dy)/(f.r+r)**2);
          }
          score*=between(.56,1.25);
          if (score>best) { best=score; bx=x; by=y; }
        }
        add(bx,by,r,pick([0,1,2,3,4,5]),pick([0,1,2,2,3,4,5,6,7]),
          [between(.22,.56),between(.47,.83),between(.71,.98)][layer],layer);
      }
    }
    flowers = base.sort((a,b)=>a.layer-b.layer || a.r-b.r);
    state = new Float32Array(flowers.length*24);
    if (batches) for (const b of batches) b.release();
    const stems=mesh('stem',30,2), leaves=mesh('stem',18,3), threads=mesh('stem',15,1);
    const close=mesh('petal',32,24), mid=mesh('petal',18,12), far=mesh('petal',10,6);
    const beads=mesh('bead'), pollen=mesh('dust');
    batches=[stems,leaves,threads,close,mid,far,beads,pollen];

    flowers.forEach((f,i)=>{
      const {r,kind,layer,x,y,tint}=f;
      const row=i*24;
      const angle=between(0,tau);
      const phi=between(0,tau);
      const lean=between(.24,layer===3?.79:1.18);
      const speed=between(.72,1.34);
      const seed=rnd()*500;
      const pigment=palette[tint];
      Object.assign(f,{row,angle,phi,lean,speed,seed,spin:between(-.11,.11),facing:between(-1.3,1.3)});
      const dx=between(-1,1)*(.29*y+120);
      state.set([x,y,r,-.92+1.81*i/flowers.length,phi,angle,lean,0,
        kind,f.light,1,0, ...pigment.slice(0,3),seed,...pigment.slice(3),0,
        x+dx,-between(20,200),between(-1,1)*(.28*y+117),0],row);
      stems.add(i,0,0,0);
      for(let j=0;j<(layer+2);j++) leaves.add(i,j,0,1);
      const shapes=layer===3?close:layer===2?mid:far;
      const rings = layer===0?1:petals[kind].length;
      for(let l=0;l<rings;l++) {
        const N=petals[kind][l];
        for(let j=0;j<N;j++) shapes.add(i,j,N,l);
      }
      const curls=kind===1?16:kind===4?10:5;
      if(layer>0) for(let j=0;j<curls;j++) stems.add(i,j,curls,2);
      const anthers=layer===0?7:kind===1||kind===4?39:24;
      for(let j=0;j<anthers;j++){
        threads.add(i,j,anthers,3);
        beads.add(i,j,anthers,1);
      }
      const seeds=[19,46,119,236][layer];
      for(let j=0;j<seeds;j++) beads.add(i,j,seeds,0);
    });
    for(let i=0;i<650*area;i++) pollen.add(rnd(),rnd(),rnd(),rnd());
    for(const b of batches) b.upload();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,6,flowers.length,0,gl.RGBA,gl.FLOAT,state);
  }

  function bloom(x,y) {
    waves.push({x,y,born:clock});
    if(waves.length>6) waves.shift();
  }
  function animate() {
    if(clock>nextWave) {
      bloom(width*Math.random(),height*Math.random());
      nextWave=clock+9+Math.random()*10;
    }
    waves=waves.filter(w=>clock-w.born<2+Math.hypot(width,height)/535);
    for (const f of flowers) {
      const {x,y,r,phi,row,seed,tint}=f;
      const t=clock*f.speed;
      let dx=0,dy=0,burst=0;
      for(const w of waves) {
        const d=Math.hypot(x-w.x,y-w.y);
        const delta=clock-w.born-d/535;
        const wave=exp(-delta*delta*4.5)*min(1,(clock-w.born)*4);
        burst+=wave;
        dx+=wave*(x-w.x)/(d+1)*32;
        dy+=wave*(y-w.y)/(d+1)*32;
      }
      if(touch){
        const d=Math.hypot(x-touch.x,y-touch.y);
        const pull=exp(-d*d/54000)*exp(-max(0,clock-touch.born-.16)*2.8)*min(1,(clock-touch.start)*5);
        dx+=pull*(x-touch.x)*.48;
        dy+=pull*(y-touch.y)*.48;
        burst+=pull*.68;
      }
      burst=min(1.25,burst);
      const breeze=sin(x*.005+y*.002-clock*.57)+.48*sin(y*.007+clock*.84);
      const nod=sin(t*.75+phi);
      const close=(.5+.5*sin(t*.34+seed))**6;
      state[row]=x+dx+(10+r*.05)*breeze+nod*r*.046;
      state[row+1]=y+dy+cos(phi+t*.43)*(6+.038*r);
      state[row+5]=f.angle+f.spin*clock+.26*nod+burst*.47;
      state[row+6]=f.lean+.23*sin(phi+t*.49)+.07*breeze-.32*burst;
      state[row+7]=f.facing+.12*breeze;
      state[row+10]=min(1.25,.95-.58*close+.11*nod+.49*burst);
      state[row+11]=burst;
      state[row+19]=t;
      // Each flower spends a few seconds in a narrow, spiralling form.
      const tide=max(0,sin(clock*.215-x*.0023+y*.0016+phi*.35));
      state[row+23]=min(1,clock/12)*tide**3*(.78+.22*cos(phi+t*.22));
      const season=max(0,(clock-9)/43+.16*sin(phi)+x/width*.17-.18);
      const n=Math.floor(season);
      const from=palette[seasons[n%seasons.length][tint]];
      const to=palette[seasons[(n+1)%seasons.length][tint]];
      const blend=.5-.5*cos((season-n)*Math.PI);
      for(let k=0;k<6;k++){
        state[row+12+k+(k>=3?1:0)]=from[k]+(to[k]-from[k])*blend;
      }
    }
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,6,flowers.length,gl.RGBA,gl.FLOAT,state);
  }
  function draw() {
    animate();
    gl.clearColor(.008,.009,.022,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    for(let i=0;i<batches.length-1;i++) batches[i].draw();
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE,gl.ZERO,gl.ONE);
    batches.at(-1).draw();
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D,scene);
    gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,canvas.width,canvas.height);
    gl.generateMipmap(gl.TEXTURE_2D);
    const {p,uniforms:u}=programs.get('screen');
    gl.useProgram(p);
    gl.uniform1f(u.pixels,scale);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindTexture(gl.TEXTURE_2D,texture);
  }
  function resize() {
    if(!ready) return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return;
    const dpr=min(devicePixelRatio,2,sqrt(8800000/(w*h)));
    canvas.width=Math.round(w*dpr);
    canvas.height=Math.round(h*dpr);
    gl.viewport(0,0,canvas.width,canvas.height);
    scale=sqrt(canvas.width*canvas.height/1300000);
    width=canvas.width/scale;
    height=canvas.height/scale;
    gl.bindTexture(gl.TEXTURE_2D,scene);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,canvas.width,canvas.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    grow();
    draw();
  }
  function loop(now){
    if(!ready || paused || document.hidden) return;
    if(last) clock+=min(.08,(now-last)/1000);
    last=now;
    draw();
    frame=requestAnimationFrame(loop);
  }
  function playback() {
    cancelAnimationFrame(frame);
    last=0;
    pause.classList.toggle('playing',!paused);
    const label=paused?'Play':'Pause';
    pause.setAttribute('aria-label',label);
    pause.title=label+' (Space)';
    if(ready && !paused && !document.hidden) frame=requestAnimationFrame(loop);
    updateDisplay();
  }
  // Keep the projection awake only during visible fullscreen playback.
  let lock, requesting = false;
  const projecting=()=>ready && !paused && !document.hidden && fullscreen.classList.contains('expanded');
  async function updateDisplay() {
    if(!navigator.wakeLock || requesting) return;
    if(!projecting()) {
      lock?.release().catch(()=>{});
      lock=null;
    } else if(!lock || lock.released) {
      requesting=true;
      try {
        lock=await navigator.wakeLock.request('screen');
        if(!projecting()) await lock.release();
      } catch { /* Power saving mode may block this request. */ }
      finally { requesting=false; }
    }
  }
  function wake() {
    document.body.classList.remove('idle');
    clearTimeout(hiddenTimer);
    if(fullscreen.classList.contains('expanded')) {
      hiddenTimer=setTimeout(()=>document.body.classList.add('idle'),2000);
    }
  }
  function fullState(on) {
    fullscreen.classList.toggle('expanded',on);
    const label=on?'Exit fullscreen':'Fullscreen';
    fullscreen.setAttribute('aria-label',label);
    fullscreen.title=label+' (F)';
    updateDisplay();
    wake();
  }
  fullscreen.onclick=async()=>{
    if(document.fullscreenElement) return document.exitFullscreen();
    if(fullscreen.classList.contains('expanded')) return fullState(false);
    if(document.fullscreenEnabled){
      try { await document.documentElement.requestFullscreen(); return; }
      catch { /* Embedded views can still hide the gallery controls. */ }
    }
    fullState(true);
  };
  document.onfullscreenchange=()=>fullState(!!document.fullscreenElement);
  for(const event of ['pointermove','pointerdown','keydown','focusin']) document.addEventListener(event,wake);
  document.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.repeat) return;
    if(e.code==='KeyF') fullscreen.click();
    if(e.code==='Escape'&&!document.fullscreenElement) fullState(false);
    if(!ready) return;
    if(e.code==='Space' && !e.target.closest('button,a')) { e.preventDefault(); pause.click(); }
    if(e.code==='KeyN') regenerate.click();
    if(e.code==='KeyB'&&!paused) bloom(width/2,height/2);
  });
  if(!gl) {
    message('This is a still from Living Flowers. Open this page with WebGL 2 enabled to play the installation.');
    pause.hidden=regenerate.hidden=true;
    document.querySelectorAll('.hint').forEach(h=>h.hidden=true);
    return;
  }
  function initialise() {
    try {
      programs.clear();
      texture=gl.createTexture();
      scene=gl.createTexture();
      program('petal','velvet');
      program('stem','leaf');
      program('bead','seed');
      program('dust','mote');
      program('screen','optics');
      ready=true;
      resize();
      playback();
    } catch (error) {
      ready=false;
      message('The live garden could not start. Reload to try again.');
      pause.hidden=regenerate.hidden=true;
      console.error(error);
    }
  }
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    ready=false;
    batches=null;
    playback();
  });
  canvas.addEventListener('webglcontextrestored',initialise);
  pause.onclick=()=>{paused=!paused;playback();};
  regenerate.onclick=()=>{
    if(!ready) return;
    garden=crypto.getRandomValues(new Uint32Array(1))[0];
    waves=[]; touch=null; clock=0; nextWave=6;
    grow();
    draw();
  };
  function stir(e) {
    if(paused) return;
    const start=touch && clock-touch.born<.33 ? touch.start : clock;
    touch={x:e.clientX/canvas.clientWidth*width,y:(1-e.clientY/canvas.clientHeight)*height,born:clock,start};
  }
  canvas.onpointermove=stir;
  canvas.onpointerdown=e=>{
    if(paused) return;
    stir(e);
    bloom(touch.x,touch.y);
  };
  reduced.addEventListener('change',()=>{paused=reduced.matches;playback();});
  document.addEventListener('visibilitychange',playback);
  addEventListener('resize',resize);
  initialise();
})();
