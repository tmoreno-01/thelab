'use strict';
(() => {
  // Source rectangles keep each paper edge intact, including the fine transparent spray.
  const atlas = {
    mountains: { himalayas:[5,0,1526,487], patagonia:[5,510,1526,506] },
    cities: { ny:[22,4,729,486], rio:[784,36,730,454], tokyo:[22,503,729,505], istanbul:[782,505,732,503] },
    africa: { table:[0,136,1536,360], namib:[0,651,1536,373] },
    cities2: {
      sydney:[17,91,727,400], london:[790,8,729,483],
      hk:[17,514,727,485], cairo:[790,580,729,419]
    },
    voyages: {
      whale:[64,17,705,488], beacon:[896,10,549,493],
      liner:[6,590,782,324], balloon:[955,516,393,496]
    },
    sky: {
      bank:[6,44,800,278], cloud:[813,7,704,321], jet:[10,339,792,220],
      bird:[837,334,685,270], palms:[182,570,441,446], schooner:[806,604,608,402]
    },
    travellers: { man:[0,0,768,509], pair:[768,0,768,509], pines:[0,517,768,507], jungle:[768,517,768,507] },
    water: { sea:[0,84,1536,411], spray:[0,527,1536,480] }
  };
  const images = {};
  const ready = Promise.all(Object.entries(atlas).map(async ([name, frames]) => {
    const image = new Image();
    image.src = './plates/' + name + '.webp';
    await image.decode();
    for (const [id, area] of Object.entries(frames)) images[id] = [image, ...area];
  })).then(()=>{
    // A sliver of the unprinted paper backing silhouettes the foreground figures.
    for (const id of ['man','pair','beacon','whale','liner']) {
      const [sheet,x,y,w,h] = images[id];
      const mask = surface(w,h);
      const ctx = mask.getContext('2d');
      ctx.drawImage(sheet,x,y,w,h,0,0,w,h);
      ctx.globalCompositeOperation='source-in';
      ctx.fillStyle='#fff7e6';
      ctx.fillRect(0,0,w,h);
      images[id+'Edge']=[mask,0,0,w,h];
    }
  });
  const tau = Math.PI * 2;
  const { sin, cos, min, max } = Math;
  function rng(seed) {
    return () => {
      seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
      return seed / 4294967296;
    };
  }
  function surface(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  // The same flecks sit on top of every impression, even as the layers move underneath.
  function makeGrain() {
    const tile = surface(563, 487);
    const g = tile.getContext('2d'), r = rng(192);
    const pixels = g.createImageData(tile.width, tile.height);
    for (let i=0; i<pixels.data.length; i+=4) {
      const ink = r() < .46 ? 255 : 8;
      pixels.data.set([ink,ink,ink,(r()**1.4)*33 + (r() < .01 ? 40 : 0)],i);
    }
    g.putImageData(pixels,0,0);
    for (let i=0; i<1200; i++) {
      g.fillStyle = r() > .45 ? '#27150520' : '#fef4d246';
      g.fillRect(r()*563,r()*487,r()*3,.3+r()*1.2);
    }
    return tile;
  }
  const grain = makeGrain();
  // Midpoint displacement gives each torn edge long ridges and small fibres.
  function tear(path, x, y, u, v, range, random) {
    const length = Math.hypot(u-x,v-y);
    if (length < 2) { path.lineTo(u,v); return; }
    const d = (random()-.5)*range/length;
    const a = (x+u)/2 + (v-y)*d, b = (y+v)/2 - (u-x)*d;
    tear(path,x,y,a,b,range*.62,random);
    tear(path,a,b,u,v,range*.62,random);
  }
  function coastline() {
    const path = new Path2D();
    for (const poly of window.ElsewhereLand || []) {
      path.moveTo(poly[0][0]/100,-poly[0][1]/100);
      for (let n=1;n<poly.length;n++) path.lineTo(poly[n][0]/100,-poly[n][1]/100);
      path.closePath();
    }
    return path;
  }
  const land = coastline();
  function compose(canvas, edition, signals, scale = 1) {
    const { city, seed, mode, range, reverse } = edition;
    const { altitude, illumination, wind, clouds, direction } = signals;
    const random = rng(seed);
    const H = 800, pixel = canvas.height/H, W = canvas.width/pixel;
    const portrait = W < 900;
    const night = min(1,max(0,(12-altitude)/45));
    const sky = night>.63 ? ['#e3dfd4','#dfd8c3','#c8d3d2','#e5deca'][mode] : ['#f0e7d1','#f1e6ca','#e9e4d5','#f2e7cd'][mode];
    const vermilion = ['#ec421c','#dc3220','#ea541c','#d7351a'][mode];
    const colour = mode===1 ? (altitude>0?'#277b83':'#274861') : altitude > 49 ? '#f39418' : altitude > 18 ? '#ef581b' : vermilion;
    const ink = '#201f19', paper = '#faf3df';
    const tide = [582,532,494,607][mode] - illumination*.76 + (random()-.5)*25;
    const focal = (portrait ? .42 : .445) + (random()-.5)*.135;
    const sunX = W*(mode===2 ? .58 : mode===3 ? .335 : focal);
    const sunY = (portrait ? 177 : 212)-altitude*.85;
    const radius = min(W*.25,139+random()*42+(mode===3?36:0));
    const peak = (.215+random()*.115)*W;
    const cityX = W*(.708+random()*.08);
    const speed = min(wind,100)/100;
    const flow = sin(direction*Math.PI/180)>0 ? -1 : 1;
    const drift = flow * (reverse ? -1 : 1);
    const figureLeft = mode===0 || mode===2;
    const cityHeight = min(.69*W, (tide-60), [340,295,310,390][mode] + 73*random());
    const skylineWidth = min(W*.66,cityHeight * images[city.id][3]/images[city.id][4]);
    const skylineX = cityX - skylineWidth*city.tower;
    const jet = mode===0;
    const ground = surface(canvas.width,canvas.height);
    const back = surface(canvas.width,canvas.height);
    let c;
    function begin(layer) {
      c = layer.getContext('2d');
      c.setTransform(reverse ? -pixel : pixel,0,0,pixel,reverse ? canvas.width : 0,0);
    }
    function rect(x,y,w,h,fill) {
      c.fillStyle=fill;
      c.fillRect(x,y,w,h);
    }
    function circle(x,y,r,fill) {
      c.beginPath();
      c.arc(x,y,r,0,tau);
      c.fillStyle=fill;
      c.fill();
    }
    function line(x,y,u,v,stroke,width=1) {
      c.strokeStyle=stroke;
      c.lineWidth=width;
      c.beginPath();
      c.moveTo(x,y); c.lineTo(u,v);
      c.stroke();
    }
    function print(id,x,y,w,h,flip=false) {
      const [im,sx,sy,sw,sh] = images[id];
      if (flip) { c.save(); c.translate(2*x+w,0); c.scale(-1,1); }
      c.drawImage(im,sx,sy,sw,sh,x,y,w,h ?? w*sh/sw);
      if (flip) c.restore();
    }
    function pasted(id,x,y,w,h,flip=false) {
      const rim = portrait?2.1:2.6;
      for (const [i,j] of [[0,-1],[1,-.5],[-1,-.5],[-.6,.65]]) {
        print(id+'Edge',x+rim*i,y+rim*j,w,h,flip);
      }
      print(id,x,y,w,h,flip);
    }
    function dots(x,y,w,h,gap,r,color) {
      for (let i=x; i<x+w; i+=gap) {
        for (let j=y; j<y+h; j+=gap) circle(i,j,r,color);
      }
    }
    // A fragment of the actual coast around the current weather station.
    function map(x,y,w,h,angle,base,mark) {
      c.save();
      c.translate(x,y);
      c.rotate(angle);
      const mask = new Path2D();
      mask.moveTo(0,0);
      tear(mask,0,0,w,-15,46,random);
      mask.lineTo(w,h);
      mask.lineTo(0,h);
      tear(mask,0,h,0,0,56,random);
      c.save();
      c.translate(-4,-3);
      c.fillStyle=paper;
      c.fill(mask);
      c.restore();
      c.clip(mask);
      rect(-40,-60,w+80,h+90,base);
      c.translate(w*.51,h*.33);
      if(reverse) c.scale(-1,1);
      const dx = w/45, dy = dx/cos(city.lat*Math.PI/180);
      c.save();
      c.scale(dx,dy);
      c.translate(-city.lon,city.lat);
      c.strokeStyle=mark;
      c.lineWidth=1.1/dx;
      c.stroke(land);
      c.fillStyle='#f5efcf87';
      c.fill(land);
      c.restore();
      for (let i=-6;i<7;i++) {
        line(i*dx*5,-h,i*dx*5,h,mark,.45);
        line(-w,i*dy*5,w,i*dy*5,mark,.45);
      }
      circle(0,0,4,vermilion);
      c.fillStyle=ink;
      c.font='italic 14px Georgia, serif';
      c.fillText(city.name,7,-3);
      c.restore();
    }
    function background() {
      begin(back);
      rect(0,0,W,H,sky);
      // Discrete printed sheets, lightly discoloured at the joins.
      rect(W*.11,0,W*.23,H,'#fff8e72c');
      rect(W*.58,0,W*.27,H,'#8e764308');
      const mapW = min(480,W*.355);
      map(W-mapW*.98,58+random()*110,mapW,580,-.09+random()*.18,
        mode%2 ? '#d5c798' : '#a8c8be','#4c6d6299');
      if (!portrait) {
        dots(W*.075,115+random()*40,140,155,5,1.03,'#453d2966');
      }
      // Orbital construction marks and a two-colour, screen-printed solar disc.
      const size = radius+22+random()*30;
      c.save();
      c.translate(sunX,sunY);
      c.strokeStyle='#443e3385';
      c.lineWidth=.85;
      c.beginPath(); c.arc(0,0,size,0,tau); c.stroke();
      c.fillStyle=colour;
      c.beginPath(); c.arc(0,0,radius,0,tau); c.fill();
      c.save();
      c.clip();
      c.globalAlpha=night*.22;
      rect(-radius,-radius,2*radius,2*radius,'#881930');
      c.globalAlpha=1;
      for (let i=0;i<3000;i++) {
        rect((random()-.5)*2*radius,(random()-.5)*2*radius,random()*3,.5+random(),i%2?'#fff1c538':'#84040630');
      }
      c.restore();
      const theta = -2.88+illumination*.008;
      circle(size*cos(theta),size*sin(theta),6.5,ink);
      c.restore();
      const arc = new Path2D();
      arc.moveTo(-20,340);
      arc.bezierCurveTo(W*.27,-55,W*.59,40,W+40,386);
      c.setLineDash([4,6]);
      c.strokeStyle='#24231c99'; c.lineWidth=1.12;
      c.stroke(arc);
      c.setLineDash([]);
      if (night>.5) {
        for (let i=0;i<58;i++) {
          const x = ((i+.1)*.618%1)*W, y = sin(i*456)*107+115;
          circle(x,y,1.1+(i%3)/3,'#fffce6c7');
        }
      }
    }
    function landscape() {
      begin(ground);
      const id=range;
      const south = range==='patagonia';
      const alpine = south || id==='himalayas';
      const height = min(tide-68,(alpine ? [366,315,285,385][mode] : [256,267,215,310][mode])+random()*58);
      const width = max(height*(alpine?2.52:3.2),W*1.03);
      const left = peak-width*(south ? .17 : alpine ? .29 : .24);
      const top = tide-height+8;
      // The principal ridge and a displaced sliver, as if two copies were pasted together.
      const mX = min(-3,left);
      const mW = max(width,W-mX+4);
      c.save();
      c.globalAlpha=.975;
      print(id,mX,top,mW,height,south);
      c.restore();
      const slice = W*(mode===3?.38:.145);
      c.save();
      c.beginPath(); c.rect(slice,0,18+(seed%52),tide); c.clip();
      print(id,mX+30,top-45,mW,height,south);
      c.restore();
      // Outlying neighbourhoods are separated by a narrow strip of tinted paper.
      const cityTop = tide-cityHeight+7;
      const cut = skylineX+skylineWidth*.18;
      if (cut>W*.33 && !portrait) {
        rect(cut-14,tide-cityHeight*.54,42,cityHeight*.54,mode===1 ? '#407373' : '#e9ab3d');
        c.save();
        c.beginPath();
        c.rect(cut-74,0,50,tide); c.clip();
        print(city.id,cut-275,cityTop+92,skylineWidth,cityHeight);
        c.restore();
      }
      c.save();
      const edge = new Path2D();
      edge.moveTo(cut+34,80);
      edge.lineTo(W,80); edge.lineTo(W,tide+10); edge.lineTo(max(skylineX,cut-65),tide+10);
      tear(edge,max(skylineX,cut-65),tide+10,cut+34,80,30,random);
      c.clip(edge);
      print(city.id,skylineX,cityTop,skylineWidth,cityHeight);
      c.restore();
      if (mode===1) {
        // A second, displaced dune buries the lower edge of the city.
        const duneW = max(W*.66,450);
        print('namib',W-duneW,tide-104,duneW,106,true);
      }
      const green = mode%2===0 ? 'jungle' : 'pines';
      const fringe = min(425,W*(mode===1?.19:.27));
      print(green,W-fringe*.91,tide-fringe*.62,fringe,fringe*.66,green==='pines');
      if (mode===3) print('palms',W-fringe*.6,tide-fringe*.93,fringe*.61,fringe*.94);
      const strip = min(mode===2 ? 230:410, W*(mode===1?.18:.31));
      print(green,-22,tide-strip*.55,strip,strip*.6,green==='jungle');
    }
    background();
    landscape();
    const ripped = new Path2D();
    ripped.moveTo(-1,tide);
    tear(ripped,-1,tide,W+1,tide-3,24,random);
    ripped.lineTo(W+1,H+1); ripped.lineTo(-1,H+1); ripped.closePath();
    const paperCut = new Path2D();
    paperCut.moveTo(-1,H-105);
    tear(paperCut,-1,H-105,W+1,H-135,56,random);
    paperCut.lineTo(W+1,H+1); paperCut.lineTo(-1,H+1); paperCut.closePath();
    const cloudY = 115+random()*78;
    const pattern = canvas.getContext('2d').createPattern(grain,'repeat');
    function atmosphere(t) {
      const d = sin(t*(.035+speed*.17))*drift*(36+speed*90);
      const w = min(W*(.32+clouds*.002),330+clouds*2.2);
      c.save();
      c.globalAlpha=min(1,.49+clouds*.052);
      print('bank',d-w*.21,cloudY-w*.21,w);
      const w2 = min(W*.32,190+clouds*2.8);
      print('cloud',W-w2*.76+d*.6,cloudY+34,w2);
      c.restore();
      if (clouds>42) {
        c.save();
        c.globalAlpha=min(1,(clouds-42)/30);
        print('bank',W*.34+d,231,min(354,W*.37));
        c.restore();
      }
      const route = t*(.018+speed*.027);
      const planeW = min(W*(portrait ? .32 : .25),jet?193:mode===2?154:320);
      c.save();
      if (mode===1) {
        const bw = min(135,W*.176);
        c.translate(W*.265+d,130+26*sin(route*3));
        c.rotate(-.085*drift);
        print('balloon',-bw*.5,-bw*.61,bw);
      } else {
        // Start close to the disc and follow the route in the prevailing wind.
        const x = W*(.5+(((route*.64+.71)%1.3)-.65)*drift);
        c.translate(x,93+26*sin(route*4+.3));
        c.rotate(jet ? -.15*drift : -.18);
        print(jet?'jet':'bird',-planeW*.5,-planeW*.17,planeW,undefined,jet ? drift<0 : drift>0);
      }
      c.restore();
      if (!portrait) {
        for (let i=0;i<7;i++) {
          const s = 17+(i*13%19);
          const bx = W*(.063+.018*i)+d*.45;
          const by = 82+31*sin(i*6.8+t*.09)+sin(i*17.5)*13;
          print('bird',bx,by,s,s*(.35+.14*sin(4*t+i)),drift>0);
        }
      }
    }
    function ocean(t) {
      c.save();
      c.translate(0,-5);
      c.fillStyle=paper; c.fill(ripped);
      c.restore();
      c.save();
      c.clip(ripped);
      const swell = t*(.34+speed*.55);
      const shift = (12+speed*19)*sin(swell*.38)*drift;
      print('sea',-36+shift,tide-32,W+72,H-tide+40);
      // Cut parallel strips from the same print. Each band follows a different swell.
      for (let i=0;i<9;i++) {
        c.save();
        const y = tide+11+i*i*2.15;
        const slide = sin(swell*(1+i*.12)+i*5) * (3+speed*5+i);
        c.beginPath();
        c.rect(0,y,W,3+i*.85);
        c.clip();
        print('sea',-55+shift+slide,tide-32,W+110,H-tide+40);
        c.restore();
      }
      c.restore();
      if (mode===0 || mode===2) {
        const liner=mode===2;
        const boatWidth = min(W*(liner?.38:.18),liner?420:151);
        const boatX = (liner?.643:.615)*W + sin(swell*.14)*drift*W*.045;
        c.save();
        c.translate(boatX,tide+(liner?105:67)+sin(swell)*4);
        c.rotate((liner?.014:.033)*sin(swell));
        if (liner) pasted('liner',-boatWidth/2,-boatWidth*.4,boatWidth,boatWidth*.41,drift<0);
        else print('schooner',-boatWidth/2,-boatWidth*.64,boatWidth,undefined,drift>0);
        c.restore();
      } else if (mode===1) {
        const whaleW = min(W*.6,449);
        c.save();
        c.translate(W*(portrait?.02:.105),H-145+sin(swell)*5);
        c.rotate(-.04);
        pasted('whale',0,-whaleW*.685,whaleW,whaleW*.693);
        c.restore();
      }
      c.save();
      c.clip(paperCut);
      print('sea',-58-shift,tide-55,W+84,H-tide+86,true);
      c.restore();
      const waveH = [163,205,150,186][mode]+speed*42;
      print('spray',-45-shift*.8,H-waveH+15+sin(swell)*(3+speed*7),W+90,waveH+10,!figureLeft);
      c.restore();
    }
    function ledge() {
      if (mode===1) return;
      if (mode===2) {
        const tower = min(W*.42,467);
        pasted('beacon',-tower*.088,tide+147-tower*.898,tower,tower*.898);
        return;
      }
      // Keep the figures above the moving water and facing inwards.
      const w = max(470, min(734,W*(figureLeft?.42:.45)));
      const top = tide-(figureLeft?.122:.20)*w;
      const x = figureLeft ? min(-5,W*.311-w*.824) : max(W-w+5,W*.675-w*.198);
      pasted(figureLeft?'man':'pair',x,top,w,max(H-top+2,w*.663));
    }
    function render(seconds) {
      begin(canvas);
      c.save();
      if (reverse) { c.translate(W,0); c.scale(-1,1); }
      c.drawImage(back,0,0,W,H);
      c.restore();
      atmosphere(seconds);
      c.save();
      if (reverse) { c.translate(W,0); c.scale(-1,1); }
      c.drawImage(ground,0,0,W,H);
      c.restore();
      ocean(seconds);
      ledge();
      c.setTransform(1,0,0,1,0,0);
      c.scale(scale,scale);
      c.fillStyle=pattern;
      c.fillRect(0,0,canvas.width/scale,canvas.height/scale);
    }
    return render;
  }
  window.ElsewherePrint = { ready, compose, tear, rng, surface };
})();
