(() => {
  'use strict';
  const canvas = document.querySelector('#garden');
  const notice = document.querySelector('.notice');
  const pause = document.querySelector('#pause');
  const regenerate = document.querySelector('#regenerate');
  const fullscreen = document.querySelector('#fullscreen');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gl = canvas.getContext('webgl2', {alpha:true, premultipliedAlpha:false, antialias:true, powerPreference:'high-performance'});
  const {sin,min,max,sqrt,exp} = Math;
  let width, height, scale, garden = 0, flowers, state, batches;
  let clock = 0, last = 0, frame, paused = reduced.matches;
  let waves = [], touch = null, hiddenTimer;
  let texture, scene, ready = false;
  const programs = new Map();

  function message(text) {
    notice.hidden = false;
    notice.textContent = text;
  }
  function program(vertex, fragment, key=vertex) {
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
    for (const key of ['field','time','pixels','casting','shade','tissue']) uniforms[key] = gl.getUniformLocation(p,key);
    programs.set(key,{p,uniforms});
  }

  // Mipmapped, smoothly tiled tissue. Four scales of noise stay locked to
  // the geometry, from uneven washes of pigment to submillimetre pores.
  function makeTissue(){
    const size=512, data=new Uint8Array(size*size*4);
    let rng=1948;
    function noise() {
      rng=(Math.imul(rng,1664525)+1013904223)>>>0;
      return rng>>>24;
    }
    const smooth=x=>x*x*(3-2*x);
    const mix=(x,y,a)=>x+(y-x)*a;
    for(const [channel,n] of [8,47,181,512].entries()){
      const v=Uint8Array.from({length:n*n},noise);
      for(let y=0;y<size;y++) for(let x=0;x<size;x++){
        const u=x*n/size,w=y*n/size,i=u|0,j=w|0,a=smooth(u-i),b=smooth(w-j);
        const next=(i+1)%n,k=(j+1)%n;
        data[(y*size+x)*4+channel]=mix(mix(v[j*n+i],v[j*n+next],a),mix(v[k*n+i],v[k*n+next],a),b);
      }
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE0);
  }

  function geometry(vertices,sizes,indices){
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    const stride=sizes.reduce((s,n)=>s+n,0);
    let offset=0;
    sizes.forEach((n,i)=>{
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,n,gl.FLOAT,false,4*stride,4*offset);
      offset+=n;
    });
    const elements=indices && gl.createBuffer();
    const count=indices?indices.length:vertices.length/stride;
    if(elements){
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    return {
      draw(){
        gl.bindVertexArray(vao);
        if(elements) gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
        else gl.drawArrays(gl.POINTS,0,count);
      },
      release(){
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(buffer);
        if(elements) gl.deleteBuffer(elements);
      }
    };
  }

  function grow(){
    if(batches) for(const b of batches)b.release();
    const bed=makeGarden(width,height,garden);
    batches=[geometry(bed.vertices,[3,3,2,4,4,4],bed.indices),geometry(bed.points,[4,3,2])];
    flowers=bed.plants;
    state=new Float32Array(flowers.length*12);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,3,flowers.length,0,gl.RGBA,gl.FLOAT,state);
    flowers.forEach(({p,axis,phase},i)=>state.set([...p,phase,...axis],12*i));
  }
  function bloom(x,y) {
    waves.push({x,y,born:clock});
    if(waves.length>4)waves.shift();
  }

  let previous=0;
  function animate(){
    const dt=max(0,min(.08,clock-previous));
    previous=clock;
    const ease=1-exp(-dt*4.5);
    waves=waves.filter(w=>clock-w.born<10);
    flowers.forEach((f,i)=>{
      const [x,y,z]=f.p;
      const {phase,tempo,bend}=f;
      const k=i*12;
      const gust=.71*sin(clock*.47-.0031*x-.002*y)+.39*sin(clock*.77+.004*y-.001*x);
      const wind=gust+.27*sin(clock*.64*tempo+phase);
      const t=clock*tempo;
      let open=0,dx=0,dy=0;
      for(const w of waves){
        const d=Math.hypot(x-w.x,y-w.y),age=clock-w.born-d/430;
        if(age>0 && age<5.4){
          const push=sin(Math.PI*age/5.4)**2;
          open+=push;
          dx+=push*6*(x-w.x)/(d+1);
          dy+=push*4*(y-w.y)/(d+1);
        }
      }
      if(touch){
        const d=Math.hypot(x-touch.x,y-touch.y);
        const force=exp(-d*d/60000)*exp(-max(0,clock-touch.born-.13)*1.8);
        dx+=force*(x-touch.x)*.134;
        dy+=force*(y-touch.y)*.12;
      }
      f.dx+=(dx-f.dx)*ease;
      f.dy+=(dy-f.dy)*ease;
      const breathe=.5+.5*sin(.174*t+phase-.0016*x);
      state[k+7]=f.opening*(.31*breathe**4-.035-.205*min(open,1));
      state[k+8]=bend*(wind*7.9+.014*z*gust)+f.dx;
      state[k+9]=bend*(2.3*sin(t*.49+phase)+2.2*gust)+f.dy;
      state[k+10]=bend*(1.8*wind+1.4*sin(t*.4+phase));
      state[k+11]=3.7*sin(t*.52+phase)+3.6*wind;
    });
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,3,flowers.length,gl.RGBA,gl.FLOAT,state);
  }
  function use(key,casting=false){
    const {p,uniforms:u}=programs.get(key);
    gl.useProgram(p);
    gl.uniform2f(u.field,width,height);
    gl.uniform1f(u.time,clock);
    gl.uniform1f(u.pixels,scale);
    gl.uniform1i(u.casting,casting);
    gl.uniform1i(u.shade,1);
    gl.uniform1i(u.tissue,2);
  }
  let shadowMap,lightBuffer,shadowW,shadowH;
  function draw(){
    animate();
    // Project the canopy into the light's frame. Stalks, foliage and petals
    // all occlude the sunlight, even on the same flower.
    gl.enable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,lightBuffer);
    gl.viewport(0,0,shadowW,shadowH);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use('shadow',true);
    batches[0].draw();
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clearColor(.072,.155,.124,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    use('surface');
    batches[0].draw();
    use('grains');
    batches[1].draw();
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D,scene);
    gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,canvas.width,canvas.height);
    gl.generateMipmap(gl.TEXTURE_2D);
    use('screen');
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindTexture(gl.TEXTURE_2D,texture);
  }
  function resize(){
    if(!ready) return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return;
    const dpr=min(devicePixelRatio,2,sqrt(8800000/(w*h)));
    canvas.width=Math.round(w*dpr);
    canvas.height=Math.round(h*dpr);
    scale=sqrt(canvas.width*canvas.height/1300000);
    width=canvas.width/scale;
    height=canvas.height/scale;
    gl.bindTexture(gl.TEXTURE_2D,scene);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,canvas.width,canvas.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    const quality=min(1.34,max(.85,scale),3650/(max(width,height)+350));
    shadowW=Math.ceil((width+350)*quality);
    shadowH=Math.ceil((height+350)*quality);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,shadowMap);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,shadowW,shadowH,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,lightBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,shadowMap,0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.activeTexture(gl.TEXTURE0);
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
      lightBuffer=gl.createFramebuffer();
      shadowMap=gl.createTexture();
      makeTissue();
      program('surface','material');
      program('surface','depth','shadow');
      program('grains','seed');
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
    waves=[]; touch=null; clock=0; previous=0;
    grow();
    draw();
  };
  function stir(e) {
    if(paused) return;
    touch={x:e.clientX/canvas.clientWidth*width,y:(1-e.clientY/canvas.clientHeight)*height,born:clock};
  }
  canvas.onpointermove=stir;
  canvas.onpointerdown=e=>{
    if(paused) return;
    stir(e);
    bloom(touch.x,touch.y);
  };
  reduced.addEventListener('change',()=>{paused=reduced.matches;playback();});
  document.addEventListener('visibilitychange',playback);
  // Rebuild only once as a window settles, including after a device rotation.
  let resizeTimer;
  addEventListener('resize',()=>{
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(resize,140);
  });
  initialise();
})();
