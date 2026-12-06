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
    const scale=w/320,density=clamp(o.density,.65,1.65);
    const spacing=[23,10.4,5.9,3.8].map(v=>v*scale/Math.sqrt(density));
    for(let l=0;l<4;l++){
      const s=spacing[l];
      for(let yy=-s*.35;yy<h+s*.35;yy+=s)for(let xx=-s*.35;xx<w+s*.35;xx+=s){
        let x=clamp(xx+(rng()-.5)*s*1.8,0,w-1),y=clamp(yy+(rng()-.5)*s*1.8,0,h-1);
        // Fine gestures preferentially sample actual structure instead of covering everything evenly.
        const st=structure(g,x,y,Math.max(1,s*.28)),c=color(a,x,y,Math.max(1,s*.16));
        let lum=c[0]*.299+c[1]*.587+c[2]*.114;
        if(l>=2&&rng()>.32+.68*clamp((st[2]+lum*.14)/28,0,1))continue;
        const variety=Math.pow(rng(),1.55),angle=st[0]+(rng()-.5)*(1.1-.85*st[1]);
        const length=s*([3.8,4.4,3.8,2.9][l])*(.52+variety*1.35);
        const width=s*([1.95,.96,.58,.34][l])*(.55+rng()*.9);
        marks.push({x,y,ax:x,ay:y,l,s,angle,c,length,width,phase:rng()*6.283,bias:rng(),edge:st[2],coherence:st[1],bend:(rng()-.5)*1.3,life:0,energy:0,seed:rng()});
      }
    }
  }
  function process(a,W,H,o,reset=false){
    const key=[W,H,o.density,o.seed].join("|");
    if(reset||configKey!==key){prev=null;marks=[];frame=0;configKey=key}
    w=W;h=H;const g=gray(a);grid=estimate(g,w>400?12:10);
    if(!marks.length)initialise(a,g,o);
    // Field-wide translation is separated from local deformation.
    let gx=0,gy=0,gn=0;
    for(let i=0;i<grid.f.length;i+=3){gx+=grid.f[i];gy+=grid.f[i+1];gn++}
    gx/=gn;gy/=gn;
    const N=6,verts=new Float32Array(marks.length*N*6*8);let z=0;
    function put(p,c,alpha,u,v){verts[z++]=p[0]/w*2-1;verts[z++]=1-p[1]/h*2;verts[z++]=c[0]/255;verts[z++]=c[1]/255;verts[z++]=c[2]/255;verts[z++]=alpha;verts[z++]=u;verts[z++]=v}
    function grade(c,o,layer,bias){
      let lum=c[0]*.299+c[1]*.587+c[2]*.114;
      let t=Math.pow(clamp(lum/255,0,1),1+o.shadow*.7)*255;
      const q=[18,10,5,3][layer]*o.abstraction+1;
      t=mix(t,Math.round(t/q)*q,.28*o.abstraction);
      const lift=(bias-.5)*[14,17,23,27][layer];
      return c.map(v=>clamp((t+(v-lum)*o.saturation+lift-95)*o.contrast+95,0,255));
    }
    for(let n=0;n<marks.length;n++){
      const m=marks[n],l=m.l,s=m.s,v=flow(m.x,m.y),memory=clamp(o.memory,.2,.98),rate=.055+(1-memory)*.25,localX=v[0]-gx*.7,localY=v[1]-gy*.7,spd=Math.hypot(localX,localY);
      m.energy=mix(m.energy,spd,.18);
      if(prev){m.x=clamp(m.x+localX*o.motion+(m.ax-m.x)*.028,0,w-1);m.y=clamp(m.y+localY*o.motion+(m.ay-m.y)*.028,0,h-1)}
      const st=structure(g,m.x,m.y,Math.max(1,s*.3)),ma=Math.atan2(localY,localX),mw=clamp(m.energy/2,0,1.2)*o.direction;
      let dir=.5*Math.atan2(Math.sin(2*st[0])*(.3+st[1])+Math.sin(2*ma)*mw,Math.cos(2*st[0])*(.3+st[1])+Math.cos(2*ma)*mw);
      let da=.5*Math.atan2(Math.sin(2*(dir-m.angle)),Math.cos(2*(dir-m.angle)));m.angle+=da*(rate+.08);
      m.edge=mix(m.edge,st[2],rate);m.coherence=mix(m.coherence,st[1],rate);
      const current=color(a,m.x,m.y,Math.max(1,s*(l===0?.32:.10)));
      for(let j=0;j<3;j++)m.c[j]=mix(m.c[j],current[j],rate);
      const len=m.length*(.62+o.direction*.38)*(1+clamp(m.energy*.19*o.motion,0,.75))*(.58+o.abstraction*.58);
      const wid=m.width*(.82+.18*o.pigment);
      const center=[],normals=[],edge=clamp(m.edge/25,0,1);
      // Integrate a curved centreline in both directions from the persistent seed.
      function trace(sign){
        let x=m.x,y=m.y,ang=m.angle+(sign<0?Math.PI:0),out=[];
        for(let j=0;j<N/2;j++){
          const f=flow(x,y),fx=f[0]-gx*.7,fy=f[1]-gy*.7,fs=Math.hypot(fx,fy),fa=Math.atan2(fy,fx);
          const local=structure(g,x,y,Math.max(1,s*.22));
          const weight=clamp(fs*.30*o.direction,0,.78),theta=.5*Math.atan2(Math.sin(local[0]*2)*(.35+local[1])+Math.sin(fa*2)*weight,Math.cos(local[0]*2)*(.35+local[1])+Math.cos(fa*2)*weight);
          const turn=.5*Math.atan2(Math.sin(2*(theta-ang)),Math.cos(2*(theta-ang)));
          ang+=clamp(turn,-.6,.6)*(.27+o.direction*.12)+sign*m.bend*.12;
          x+=Math.cos(ang)*len/N;y+=Math.sin(ang)*len/N;out.push([x,y]);
        }
        return out;
      }
      center.push(...trace(-1).reverse(),[m.x,m.y],...trace(1));
      let lum=m.c[0]*.299+m.c[1]*.587+m.c[2]*.114;
      const detail=clamp((m.edge-2)/20,0,1),bright=clamp((lum-18)/100,0,1);
      const alpha=clamp([.84,.68,.76,.66][l]*o.pigment*(l===0?1:.30+.70*Math.max(detail,bright*.58))*(l===3?.5+.5*m.bias:1),0,.97);
      const col=grade(m.c,o,l,m.bias);
      let left=[],right=[],colors=[];
      for(let j=0;j<=N;j++){
        const p=center[j],a0=center[Math.max(0,j-1)],b0=center[Math.min(N,j+1)],dx=b0[0]-a0[0],dy=b0[1]-a0[1],d=Math.hypot(dx,dy)||1,u=j/N;
        const taper=.10+.90*Math.pow(Math.sin(Math.PI*u),.55),rough=1+.19*Math.sin(m.phase+j*2.5);
        const width=wid*.5*taper*rough;
        left.push([p[0]-dy/d*width,p[1]+dx/d*width]);right.push([p[0]+dy/d*width,p[1]-dx/d*width]);
        const c=color(a,p[0],p[1],Math.max(1,s*.11));const tint=grade(c,o,l,m.bias);
        colors.push(col.map((v,k)=>mix(v,tint[k],l===0?.30:.43)));
      }
      for(let j=0;j<N;j++){
        const u=j/N,un=(j+1)/N,ca=colors[j],cb=colors[j+1];
        put(left[j],ca,alpha,u,0);put(right[j],ca,alpha,u,1);put(left[j+1],cb,alpha,un,0);
        put(left[j+1],cb,alpha,un,0);put(right[j],ca,alpha,u,1);put(right[j+1],cb,alpha,un,1);
      }
    }
    prev=g;frame++;
    const ground=new Uint8ClampedArray(32*18*4);
    for(let j=0;j<18;j++)for(let i=0;i<32;i++){
      const c=color(a,(i+.5)*w/32,(j+.5)*h/18,w/46),p=(j*32+i)*4,t=grade(c,o,0,.38);
      for(let k=0;k<3;k++)ground[p+k]=clamp(t[k]*(.72-.22*o.shadow),0,255);ground[p+3]=255
    }
    return {verts,ground,flow:grid.f,nx:grid.nx,ny:grid.ny,step:grid.step,marks:marks.length,average:[gx,gy]};
  }
  return {process};
}
const engine=createEngine(); self.onmessage=e=>{try{const d=e.data,t=performance.now();const q=engine.process(new Uint8ClampedArray(d.pixels),d.w,d.h,d.options,d.reset);self.postMessage({...q,id:d.id,ms:performance.now()-t},[q.verts.buffer,q.ground.buffer,q.flow.buffer]);}catch(e){self.postMessage({error:String(e),id:e.data.id})}};