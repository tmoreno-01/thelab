(() => {
  'use strict';

  const tilt = .788;
  const vertex = `#version 300 es
  layout(location=0) in vec4 item;
  layout(location=1) in vec2 kind;
  uniform vec2 size, focus;
  uniform float scale, visibility;
  uniform bool people;
  out vec2 uv;
  flat out int layer;
  flat out float weight;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec2 pos = (item.xy - focus) * vec2(1., .788);
    layer = 0;
    weight = abs(kind.y);
    if (people) {
      layer = int(kind.x);
      vec2 sheet = layer == 5 ? vec2(4., 2.) : vec2(24., 8.);
      uv = (item.zw + corner) / sheet;
      pos += (corner * vec2(168.,176.) - vec2(84.,92.)) * (weight/56.);
      weight = visibility * fract(kind.x) * 2.;
    } else {
      vec2 unit = item.zw;
      vec2 side = vec2(-unit.y, unit.x);
      // Keep the tread legible up close and let subpixel impressions
      // coalesce into black ink as the camera pulls away.
      float pixels = length(unit)*scale;
      float far = 1.-smoothstep(4.,18.,pixels);
      vec2 local = unit*(.5-corner.y) + side*(corner.x-.5)*(-sign(kind.y))*(.42+.06*far);
      pos += local * vec2(1.,.788);
      uv = vec2((128.*kind.x + 1.+corner.x*126.)/1024.,(10.+corner.y*300.)/320.);
      weight *= 1.+.75*far;
    }
    gl_Position = vec4((pos*scale) * vec2(2.,-2.) / size, 0., 1.);
  }`;
  const fragment = `#version 300 es
  precision highp float;
  in vec2 uv;
  flat in int layer;
  flat in float weight;
  uniform sampler2D soles, brush, knot, hand, machine, arrival;
  out vec4 outputColour;
  void main(){
    vec4 pigment;
    if (layer==0) {
      float a = min(1., texture(soles,uv).a * weight);
      pigment = vec4(vec3(.042,.041,.044)*a,a);
    } else if (layer==1) pigment = texture(brush,uv);
    else if (layer==2) pigment = texture(knot,uv);
    else if (layer==3) pigment = texture(hand,uv);
    else if (layer==4) pigment = texture(machine,uv);
    else pigment = texture(arrival,uv);
    outputColour = layer==0 ? pigment : pigment * weight;
  }`;

  class Press {
    constructor(gl, sources) {
      this.gl = gl;
      const p = gl.createProgram();
      for (const [type, code] of [[gl.VERTEX_SHADER,vertex], [gl.FRAGMENT_SHADER,fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, code);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(p,shader);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
      gl.useProgram(p);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      this.uniform = name => gl.getUniformLocation(p,name);
      const names = ['soles','brush','knot','hand','machine','arrival'];
      sources.forEach((source,i) => {
        gl.activeTexture(gl.TEXTURE0+i);
        gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.uniform1i(this.uniform(names[i]),i);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      for(let i=0;i<2;i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, i===0?4:2, gl.FLOAT, false, 24, i*16);
        gl.vertexAttribDivisor(i,1);
      }
    }

    draw(view, paper, crowd, count) {
      const gl = this.gl;
      gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(this.uniform('size'), view.width, view.height);
      gl.uniform2f(this.uniform('focus'),view.x,view.y);
      gl.uniform1f(this.uniform('scale'),view.zoom);
      gl.uniform1f(this.uniform('visibility'),view.alpha);
      const batch = (data,n,people) => {
        if (!n) return;
        gl.uniform1i(this.uniform('people'),people);
        gl.bufferData(gl.ARRAY_BUFFER,data,gl.STREAM_DRAW,0,n*6);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n);
      };
      batch(paper.data,paper.count,0);
      batch(crowd,count,1);
    }
  }

  // A Canvas renderer keeps the installation playable without a GPU.
  class Flatbed {
    constructor(canvas, sources) {
      this.ctx = canvas.getContext('2d');
      this.sources = sources;
      this.ink = document.createElement('canvas');
      this.ink.width = 1024; this.ink.height = 320;
      this.ink.getContext('2d').drawImage(sources[0],0,0);
      this.inks = [this.ink];
      for (let i=1; i<=4; ++i) {
        const c = document.createElement('canvas');
        c.width = 1024>>i; c.height = 320>>i;
        c.getContext('2d').drawImage(this.inks[i-1],0,0,c.width,c.height);
        this.inks.push(c);
      }
    }

    draw(view, paper, crowd, count) {
      const ctx = this.ctx, z = view.zoom*view.dpr;
      const w = ctx.canvas.width, h = ctx.canvas.height;
      const x = w*.5-view.x*z, y = h*.5-view.y*z*tilt;
      ctx.resetTransform();
      ctx.clearRect(0,0,w,h);
      const p = paper.data, level = Math.min(4,Math.max(0,Math.floor(Math.log2(750/z))));
      const m = 1<<level, image = this.inks[level];
      const width = z<36 ? .48 : .42;
      for (let i=0; i<paper.count*6; i+=6) {
        const u = x+p[i]*z, v = y+p[i+1]*z*tilt;
        if (u < -z || u > w+z || v < -z || v > h+z) continue;
        const dx = p[i+2]*z, dy = p[i+3]*z, k = width*Math.sign(p[i+5]);
        ctx.setTransform(dy*k,-dx*k*tilt,-dx,-dy*tilt,u,v);
        ctx.globalAlpha = Math.min(1,Math.abs(p[i+5])*(z<36 ? 1.33 : 1));
        ctx.drawImage(image,(128*p[i+4]+1)/m,10/m,126/m,300/m,-.5,-.5,1,1);
      }
      ctx.resetTransform();
      ctx.globalAlpha = 1;
      for (let i=0; i<count*6; i+=6) {
        const id = Math.floor(crowd[i+4]), k = id===5?4:1, size = z*crowd[i+5]/56;
        ctx.globalAlpha = view.alpha*(crowd[i+4]-id)*2;
        ctx.drawImage(this.sources[id], crowd[i+2]*168*k,crowd[i+3]*176*k,168*k,176*k,
          x+crowd[i]*z-84*size,y+crowd[i+1]*z*tilt-92*size,168*size,176*size);
      }
    }
  }

  class PrintRoom {
    constructor(canvas, sources) {
      this.crowd = new Float32Array(Employment.LIMIT*6);
      this.order = [];
      this.crop = {count:0, data:new Float32Array(0)};
      // Browser file origins cannot upload local WebP files to WebGL.
      const gl = location.protocol!=='file:' && canvas.getContext('webgl2',{depth:false, antialias:false, alpha:true});
      if (gl) {
        this.renderer = new Press(gl, sources);
        canvas.addEventListener('webglcontextlost',e=>e.preventDefault());
        canvas.addEventListener('webglcontextrestored',()=>{ this.renderer = new Press(gl,sources); });
      } else this.renderer = new Flatbed(canvas,sources);
    }

    paint(view, run) {
      const data = this.crowd, order = this.order;
      const xSpan = view.width*.5/view.zoom+2, ySpan = view.height*.5/(view.zoom*tilt)+2;
      order.length = 0;
      for (const w of run.people) {
        if (Math.abs(w.x-view.x)<xSpan && Math.abs(w.y-view.y)<ySpan) order.push(w);
      }
      order.sort((a,b)=>a.y-b.y);
      let i=0;
      for (const w of order) {
        const facing = (Math.round(w.a*12/Math.PI)%24+24)%24;
        const frame = w.rest>0 ? Math.floor(w.timer*14)%8 : (Math.round(w.walk/1.12*8)%8+8)%8;
        const detail = w.id===0 && facing===1 && view.zoom*view.dpr>70;
        data[i++] = w.x;
        data[i++] = w.y;
        data[i++] = detail ? frame%4 : facing;
        data[i++] = detail ? Math.floor(frame/4) : frame;
        const layer = detail ? 5 : w.rest>0 ? 3 : w.buffer ? 4 : w.style+1;
        data[i++] = layer + .5*Math.min(1,w.age*2.2);
        data[i++] = w.size;
      }
      // On a close-up, submit just the bins intersecting the view. The floor
      // can contain hundreds of thousands of prints outside the frame.
      const paper = run.paper, crop = this.crop;
      if (paper.count<25000 || xSpan*ySpan>1100) {
        this.renderer.draw(view,paper,data,order.length);
        return;
      }
      if (crop.data.length<paper.count*6) {
        crop.data = new Float32Array(6*Math.ceil(paper.count/50000)*50000);
      }
      let n = 0;
      const x0 = Math.max(-128,Math.floor(view.x-xSpan)), x1 = Math.min(127,view.x+xSpan);
      const y0 = Math.max(-128,Math.floor(view.y-ySpan)), y1 = Math.min(127,view.y+ySpan);
      for (let y=y0;y<=y1;y++) {
        for (let x=x0;x<=x1;x++) {
          for (const p of paper.cells[x+128+(y+128)*256]) {
            for (let k=6*p.i; k<6*p.i+6; k++) crop.data[n++]=paper.data[k];
          }
        }
      }
      crop.count=n/6;
      this.renderer.draw(view,crop,data,order.length);
    }
  }

  async function openPrintRoom(canvas, dir, prints) {
    const atlases = ['sweep','sweep-bun','scrub','buffer','arrival'].map(async name => {
      const image = new Image();
      image.src = dir+name+'.webp';
      await image.decode();
      return image;
    });
    const soles = document.createElement('canvas');
    soles.width = 1024; soles.height = 320;
    const c = soles.getContext('2d');
    prints.forEach((s,i)=>c.drawImage(s,1+i*128,10));
    return new PrintRoom(canvas,[soles,...await Promise.all(atlases)]);
  }
  window.openPrintRoom = openPrintRoom;
})();
