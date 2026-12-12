(() => {
  'use strict';

  const tilt=.788;
  const surface = (w,h)=>{
    const canvas=document.createElement('canvas');
    canvas.width=w;
    canvas.height=h;
    return canvas;
  };

  // Two registered surfaces. Ink stays put, including the broken edges of a
  // wipe. Only the cast and their shadows are drawn afresh each frame.
  class Floor {
    constructor(ink,cast) {
      this.ink=ink.getContext('2d');
      this.cast=cast.getContext('2d');
      this.order=[];
      this.soles=makeSoles().map(sole=>{
        let copy=sole;
        for(const scale of [2,4,8]) {
          const c=surface(Math.round(126/scale),Math.round(300/scale));
          c.getContext('2d').drawImage(copy,0,0,c.width,c.height);
          copy=c;
        }
        return copy;
      });
      this.resize();
    }

    resize() {
      const w=innerWidth,h=innerHeight;
      const ratio=Math.min(2.5,Math.max(1,devicePixelRatio),Math.sqrt(6500000/(w*h)));
      const width=Math.round(w*ratio), height=Math.round(h*ratio);
      const old=this.ink.canvas, prev=surface(old.width,old.height);
      prev.getContext('2d').drawImage(old,0,0);
      const {z,cx,cy}=this;
      for(const ctx of [this.ink,this.cast]) {
        ctx.canvas.width=width;
        ctx.canvas.height=height;
      }
      this.z=Math.min(Math.max(width,height*.745)/40,height/20);
      this.cx=width*(width<height ? .56 : .35);
      this.cy=height*.516;
      this.width=width;this.height=height;
      if(z) {
        const q=this.z/z;
        this.ink.drawImage(prev,this.cx-cx*q,this.cy-cy*q,prev.width*q,prev.height*q);
      }
    }

    clear() {
      this.ink.resetTransform();
      this.ink.clearRect(0,0,this.width,this.height);
    }

    outside(x,y) {
      const u=this.cx+x*this.z,v=this.cy+y*this.z*tilt;
      const pad=2*this.z;
      return u < -pad || v < -pad || u>this.width+pad || v>this.height+pad;
    }

    stamp(x,y,angle,side,length,tread,pressure,density) {
      if(this.outside(x,y))return;
      const ctx=this.ink, z=this.z;
      const u=Math.cos(angle)*z, v=Math.sin(angle)*z;
      ctx.setTransform(side*v,-side*u*tilt,-u,-v*tilt,this.cx+x*z,this.cy+y*z*tilt);
      ctx.globalCompositeOperation='source-over';
      const load=Math.min(1,density/49);
      ctx.globalAlpha=Math.min(1,pressure+.3*load);
      if(load>.2) {
        ctx.globalAlpha=load*.42;
        ctx.drawImage(this.soles[tread],-.32*length,-.58*length,.64*length,1.14*length);
        ctx.globalAlpha=Math.min(1,pressure+.3*load);
      }
      ctx.drawImage(this.soles[tread],-.21*length,-.5*length,.42*length,length);
    }

    wipe(w,x,y,r,mode) {
      if(this.outside(x,y))return;
      const ctx=this.ink,z=this.z, tool=mode<2;
      const u=Math.cos(w.a)*z,v=Math.sin(w.a)*z;
      const dx=w.contact?w.prevX-x:0, dy=w.contact?w.prevY-y:0;
      ctx.globalCompositeOperation='destination-out';
      ctx.setTransform(u,v*tilt,-v,u*tilt,this.cx+x*z,this.cy+y*z*tilt);
      if(tool) {
        // Bristles leave narrow streaks. Flat blades and formation passes
        // pull longer ribbons of white through the overlapping shoe prints.
        const wide=w.crew||w.id===0||w.id%13===0;
        const x0=(dx*u+dy*v)/z, y0=(dy*u-dx*v)/z;
        const brush=(lo,hi)=>{
          ctx.beginPath();
          ctx.moveTo(.055,lo);ctx.lineTo(.055,hi);
          ctx.lineTo(x0-.06,y0+hi);ctx.lineTo(x0-.06,y0+lo);
          ctx.closePath();ctx.fill();
        };
        ctx.globalAlpha=wide ? .98 : .17;
        brush(-r*.96,r*.96);
        ctx.globalAlpha=wide ? .48 : .08;
        for(let j=-4;j<=4;j++) brush(j*r/4-.018,j*r/4+.018);
      } else {
        ctx.globalAlpha=mode===3 ? .96 : .31;
        ctx.lineWidth=2*r;
        ctx.lineCap='round';
        ctx.beginPath();
        ctx.moveTo(.001,0);
        ctx.lineTo((dx*u+dy*v)/z,(dy*u-dx*v)/z);
        ctx.stroke();
      }
    }

    draw(run) {
      const ctx=this.cast,z=this.z,list=this.order;
      ctx.clearRect(0,0,this.width,this.height);
      list.length=0;
      for(const w of run.people) if(!this.outside(w.x,w.y)) list.push(w);
      list.sort((a,b)=>a.y-b.y);
      for(const w of list) {
        const frame=w.phase, dir=(Math.round(w.a*12/Math.PI)%24+24)%24;
        const s=z*w.size/40;
        ctx.globalAlpha=Math.min(1,w.age*2);
        const sprite=this.people[w.rest>0?2:w.role];
        ctx.drawImage(sprite,dir*128,frame*136,128,136,
          this.cx+w.x*z-64*s,this.cy+w.y*z*tilt-72*s,128*s,136*s);
      }
    }

    async load(dir) {
      this.people=await Promise.all(['sweep','blade','scrub','buffer','mop','trolley'].map(async type=>{
        const pic=new Image();
        pic.src=dir+type+'.webp';
        await pic.decode();
        return pic;
      }));
    }
  }
  window.Floor=Floor;
})();
