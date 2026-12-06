'use strict';
function createEngine(){
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), mix=(a,b,t)=>a+(b-a)*t;
  let w=0,h=0,prev=null,marks=[],grid=null,frame=0,seed=1,configKey="";
  function rng(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  function pixel(x,y){return (clamp(Math.round(y),0,h-1)*w+clamp(Math.round(x),0,w-1))*4}
  function value(a,x,y){return a[clamp(Math.round(y),0,h-1)*w+clamp(Math.round(x),0,w-1)]}
  function color(a,x,y,rad=1){
    let c=[0,0,0],n=0;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){let p=pixel(x+i*rad,y+j*rad);for(let k=0;k<3;k++)c[k]+=a[p+k];n++}
    return c.map(v=>v/n);
  }
  function gray(a){let g=new Float32Array(w*h);for(let i=0;i<g.length;i++)g[i]=a[i*4]*.299+a[i*4+1]*.587+a[i*4+2]*.114;return g}
  function estimate(g,step){
    const nx=Math.ceil(w/step)+1,ny=Math.ceil(h/step)+1,f=new Float32Array(nx*ny*3);
    if(prev){
      function cost(x,y,dx,dy){
        let s=0;for(let j=-3;j<=3;j+=3)for(let i=-3;i<=3;i+=3)s+=Math.abs(value(prev,x+i,y+j)-value(g,x+i+dx,y+j+dy));
        return s/9+.10*(Math.abs(dx)+Math.abs(dy));
      }
      for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
        const x=clamp(i*step,3,w-4),y=clamp(j*step,3,h-4);let vx=0,vy=0,best=cost(x,y,0,0),zero=best;
        for(let dy=-8;dy<=8;dy+=4)for(let dx=-8;dx<=8;dx+=4){const c=cost(x,y,dx,dy);if(c<best){best=c;vx=dx;vy=dy}}
        let bx=vx,by=vy;
        for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){const c=cost(x,y,bx+dx,by+dy);if(c<best){best=c;vx=bx+dx;vy=by+dy}}
        let texture=0;for(let k=-3;k<=3;k+=3)texture+=Math.abs(value(prev,x+k+1,y)-value(prev,x+k-1,y))+Math.abs(value(prev,x,y+k+1)-value(prev,x,y+k-1));
        const confidence=clamp((zero-best)/(zero+2),0,1)*clamp(texture/35,0,1)*clamp(1-best/38,0,1);
        let id=(j*nx+i)*3;f[id]=vx*confidence;f[id+1]=vy*confidence;f[id+2]=confidence;
      }
    }
    const sm=f.slice();
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){let id=(j*nx+i)*3,ax=f[id]*3,ay=f[id+1]*3,n=3;for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){let u=clamp(i+dx,0,nx-1),v=clamp(j+dy,0,ny-1),q=(v*nx+u)*3,weight=.3+f[q+2];ax+=f[q]*weight;ay+=f[q+1]*weight;n+=weight}sm[id]=ax/n;sm[id+1]=ay/n}
    return {f:sm,nx,ny,step};
  }
  function flow(x,y){const {f,nx,ny,step}=grid,fx=clamp(x/step,0,nx-1.001),fy=clamp(y/step,0,ny-1.001),ix=Math.floor(fx),iy=Math.floor(fy),u=fx-ix,v=fy-iy;let z=[];for(let k=0;k<3;k++){let p=(iy*nx+ix)*3+k;z[k]=mix(mix(f[p],f[p+3],u),mix(f[p+nx*3],f[p+nx*3+3],u),v)}return z}
  function structure(g,x,y,rad){
    let xx=0,yy=0,xy=0;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){const u=x+i*rad,v=y+j*rad,dx=value(g,u+1,v)-value(g,u-1,v),dy=value(g,u,v+1)-value(g,u,v-1);xx+=dx*dx;yy+=dy*dy;xy+=dx*dy}
    return [.5*Math.atan2(2*xy,xx-yy)+Math.PI/2,Math.hypot(xx-yy,2*xy)/(xx+yy+1),Math.sqrt((xx+yy)/18)]
  }
  function ray(a,x,y,theta,max,ref,tolerance){
    let d=1;const u=Math.cos(theta),v=Math.sin(theta);
    for(;d<max;d+=Math.max(1,max/9)){const px=x+u*d,py=y+v*d;if(px<0||py<0||px>=w||py>=h)break;const p=pixel(px,py),e=(Math.abs(a[p]-ref[0])+Math.abs(a[p+1]-ref[1])+Math.abs(a[p+2]-ref[2]))/3;if(d>max*.24&&e>tolerance)break}
    return clamp(d,max*.20,max);
  }
  function initialise(a,g,o){
    marks=[];seed=(o.seed>>>0)||1;
    const scale=w/320, density=clamp(o.density,.65,1.65), spacings=[25,12,5.9].map(v=>v*scale/Math.sqrt(density));
    for(let layer=0;layer<3;layer++){
      const s=spacings[layer];
      for(let yy=-s*.2;yy<h+s*.2;yy+=s)for(let xx=-s*.2;xx<w+s*.2;xx+=s){
        const x=clamp(xx+(rng()-.5)*s*.9,0,w-1),y=clamp(yy+(rng()-.5)*s*.9,0,h-1),st=structure(g,x,y,Math.max(1,s*.27)),c=color(a,x,y,Math.max(1,s*.18));
        let angle=st[0]+(rng()-.5)*(.18+1.0*(1-st[1]));
        const m={x,y,ax:x,ay:y,layer,s,angle,c,rad:new Float32Array(12),phase:rng()*6.283,jitter:Float32Array.from({length:12},()=>.8+rng()*.42),bias:rng(),edge:st[2],coherence:st[1]};
        for(let k=0;k<12;k++){const t=k*Math.PI/6,major=s*(layer===0?1.75:layer===1?2.7:2.0),minor=s*(layer===0?1.35:layer===1?.62:.51),extent=1/Math.hypot(Math.cos(t)/major,Math.sin(t)/minor);m.rad[k]=ray(a,x,y,angle+t,extent,c,layer===0?85:layer===1?37:27)*m.jitter[k]}
        marks.push(m)
      }
    }
  }
  function process(a,W,H,o,reset=false){
    const k=[W,H,o.density,o.seed].join("|");
    if(reset||configKey!==k){prev=null;marks=[];frame=0;configKey=k}
    w=W;h=H;const g=gray(a);grid=estimate(g,w>400?12:10);
    if(!marks.length)initialise(a,g,o);
    // Six floats per vertex. Stable topology lets the GPU interpolate across analysis frames.
    const verts=new Float32Array(marks.length*12*3*6);let z=0;
    function put(x,y,c,alpha){verts[z++]=x/w*2-1;verts[z++]=1-y/h*2;verts[z++]=c[0]/255;verts[z++]=c[1]/255;verts[z++]=c[2]/255;verts[z++]=alpha}
    let avg=[0,0],avgCount=0;
    for(let i=0;i<grid.f.length;i+=3){avg[0]+=grid.f[i];avg[1]+=grid.f[i+1];avgCount++}
    for(let n=0;n<marks.length;n++){
      const m=marks[n],l=m.layer,s=m.s,v=flow(m.x,m.y),strength=o.motion, memory=clamp(o.memory,.2,.98),rate=.045+(1-memory)*.25;
      if(prev){m.x=clamp(m.x+v[0]*strength+(m.ax-m.x)*.025,0,w-1);m.y=clamp(m.y+v[1]*strength+(m.ay-m.y)*.025,0,h-1)}
      const st=structure(g,m.x,m.y,Math.max(1,s*.27)),a0=st[0],spd=Math.hypot(v[0],v[1]),ma=Math.atan2(v[1],v[0]),mw=clamp(spd/4,0,.55)*o.direction;
      let angle=.5*Math.atan2(Math.sin(a0*2)*(.25+st[1])+Math.sin(ma*2)*mw,Math.cos(a0*2)*(.25+st[1])+Math.cos(ma*2)*mw);
      let delta=.5*Math.atan2(Math.sin(2*(angle-m.angle)),Math.cos(2*(angle-m.angle)));m.angle+=delta*rate;
      m.edge=mix(m.edge,st[2],rate);m.coherence=mix(m.coherence,st[1],rate);
      const sample=color(a,m.x,m.y,Math.max(1,s*(l===0?.34:.12)));
      for(let c=0;c<3;c++)m.c[c]=mix(m.c[c],sample[c],rate);
      // Broad connected colour plates, long directional folds, then selective fine accents.
      const major=s*(l===0?1.86:l===1?2.15+o.direction*1.1:1.6+o.direction*.6),minor=s*(l===0?1.38:l===1?.57:.48);
      const points=[];
      for(let j=0;j<12;j++){
        const t=j*Math.PI/6,extent=1/Math.hypot(Math.cos(t)/major,Math.sin(t)/minor);
        if((frame+n)%3===0){const q=ray(a,m.x,m.y,m.angle+t,extent,m.c,(l===0?85:l===1?38:25)*(1.35-o.abstraction*.45));m.rad[j]=mix(m.rad[j],q*m.jitter[j],rate*.72)}
        const radius=m.rad[j]*(1+clamp(spd*.025*o.motion,0,.20)*Math.cos(t*2));
        let x=m.x+Math.cos(m.angle+t)*radius,y=m.y+Math.sin(m.angle+t)*radius;
        // A smoothly curving contour caused by differential flow, not ornamental noise.
        const f=flow(x,y);x+=(f[0]-v[0])*strength*.65;y+=(f[1]-v[1])*strength*.65;points.push([x,y]);
      }
      let lum=m.c[0]*.299+m.c[1]*.587+m.c[2]*.114,quant=(l===0?27:l===1?15:8)*o.abstraction+1;
      const tone=mix(lum,Math.round(lum/quant)*quant,o.abstraction),sat=o.saturation,contrast=o.contrast;
      let col=m.c.map(c=>clamp((tone+(c-lum)*sat-128)*contrast+128,0,255));
      const detail=clamp((m.edge-4)/22,0,1),opacity=l===0?.94:l===1?.48+.43*detail:.12+.73*detail;
      const alpha=clamp(opacity*(l===0?1:o.pigment)*(l===2?.65+.35*m.bias:1),0,1);
      for(let j=0;j<12;j++){put(m.x,m.y,col,alpha);put(points[j][0],points[j][1],col,alpha);put(points[(j+1)%12][0],points[(j+1)%12][1],col,alpha)}
    }
    prev=g;frame++;
    const ground=new Uint8ClampedArray(32*18*4);
    for(let j=0;j<18;j++)for(let i=0;i<32;i++){let c=color(a,(i+.5)*w/32,(j+.5)*h/18,w/100),p=(j*32+i)*4,l=c[0]*.299+c[1]*.587+c[2]*.114,t=mix(l,Math.round(l/24)*24,o.abstraction);for(let k=0;k<3;k++)ground[p+k]=clamp((t+(c[k]-l)*o.saturation-128)*o.contrast+128,0,255);ground[p+3]=255}
    return {verts,ground,flow:grid.f,nx:grid.nx,ny:grid.ny,step:grid.step,marks:marks.length,average:avg.map(x=>x/avgCount)};
  }
  return {process};
}
const engine=createEngine(); self.onmessage=e=>{try{const d=e.data,t=performance.now();const q=engine.process(new Uint8ClampedArray(d.pixels),d.w,d.h,d.options,d.reset);self.postMessage({...q,id:d.id,ms:performance.now()-t},[q.verts.buffer,q.ground.buffer,q.flow.buffer]);}catch(e){self.postMessage({error:String(e),id:e.data.id})}};