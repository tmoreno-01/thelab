// The planting is built once. Dimensions are in garden space, with Z towards
// the viewer. Every surface keeps its own UVs and the index of its living stem.
function makeGarden(width, height, garden) {
  const {sin,cos,sqrt,abs,pow,max,min,PI}=Math;
  const tau=2*PI;
  let seed=(garden+9128453)>>>0;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const rand=(a,b)=>a+(b-a)*random();
  const pick=list=>list[Math.floor(random()*list.length)];
  const rgb=hex=>[(hex>>16)/255,((hex>>8)&255)/255,(hex&255)/255];
  const add=(p,q)=>[p[0]+q[0],p[1]+q[1],p[2]+q[2]];
  const sub=(p,q)=>[p[0]-q[0],p[1]-q[1],p[2]-q[2]];
  const mul=(v,f)=>[f*v[0],f*v[1],f*v[2]];
  const at=(p,q,f)=>add(p,mul(q,f));
  const unit=v=>mul(v,1/(Math.hypot(...v)||1));
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const polar=(angle,r,z=0)=>[cos(angle)*r,sin(angle)*r,z];
  // Keep the temporary mesh in packed storage even on portrait screens.
  let vertices=new Float32Array(400000*20), used=0;
  let indices=new Uint32Array(1950000), countIndices=0;
  const points=[], plants=[];
  const stride=20;
  let owner;
  function plant(p,axis=[0,0,1],bend=1,opening=0) {
    owner=plants.length;
    plants.push({p,axis,bend,opening,phase:rand(0,tau),tempo:rand(.74,1.15),dx:0,dy:0});
  }
  // A strand can be a wide leaf, a rolled petal, or the wall of a hollow cup.
  // Average the two tangents at each vertex for continuous highlight roll-off.
  function surface(rows,cols,type,colours,shape,flex=1,variation=random()) {
    const start=used/stride, step=cols+1;
    if(used+(rows+1)*step*stride>vertices.length){
      const bigger=new Float32Array(vertices.length*2);
      bigger.set(vertices);
      vertices=bigger;
    }
    if(countIndices+6*rows*cols>indices.length){
      const bigger=new Uint32Array(indices.length*2);
      bigger.set(indices);
      indices=bigger;
    }
    const [low,high]=colours.map(rgb);
    for(let i=0;i<=rows;i++){
      const t=i/rows;
      for(let j=0;j<=cols;j++) {
        const s=j*2/cols-1;
        const p=shape(t,s);
        vertices.set([p[0],p[1],p[2],0,0,0,t,s,owner,type,variation,flex,
          low[0],low[1],low[2],1,high[0],high[1],high[2],1],used);
        used+=stride;
        if(i && j) {
          const k=start+step*i+j;
          indices.set([k-step-1,k-1,k,k,k-step,k-step-1],countIndices);
          countIndices+=6;
        }
      }
    }
    const v=vertices;
    for(let i=0;i<=rows;i++) for(let j=0;j<=cols;j++) {
      const k=(start+i*step+j)*stride;
      const a=i===0?k:k-step*stride,b=i===rows?k:k+step*stride;
      const c=j===0?k:k-stride,d=j===cols?k:k+stride;
      const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
      const u=v[d]-v[c],w=v[d+1]-v[c+1],h=v[d+2]-v[c+2];
      const nx=y*h-z*w,ny=z*u-x*h,nz=x*w-y*u;
      const scale=1/(sqrt(nx*nx+ny*ny+nz*nz)||1);
      v[k+3]=nx*scale; v[k+4]=ny*scale; v[k+5]=nz*scale;
    }
  }
  function thread(path,r,colours,segments=14,flex=1) {
    surface(segments,4,0,colours,(t,s)=>{
      const p=path(t),d=sub(path(t+.001),p);
      const n=unit([-d[1],d[0],0]);
      return at(at(p,n,r*s*(1-.32*t)),[0,0,r],sqrt(max(0,1-s*s)));
    },flex);
  }
  function dot(p,r,c,flex=1) {
    points.push(...p,r,...rgb(c),owner,flex);
  }

  const silk=[
    [0x9f0033,0xff7459],[0x6120af,0xe8c1ff],[0xb92b06,0xffeb65],
    [0x142799,0x73e2ff],[0xa40e54,0xffb6ce],[0x214648,0xd0f96a],
    [0x6c264b,0xffe6b6],[0x112d80,0x91a1ff],[0x00515a,0x8dffcd]
  ];
  const under=[
    [0x061e2b,0x357e78],[0x201237,0x76558b],[0x0c2846,0x4563a4],
    [0x111835,0x338483],[0x051f1d,0x82a951],[0x2e0c22,0xae4c64]
  ];
  const portrait=width<height*.94;
  const size=max(.6,min(height/856,width/(portrait?700:1330)));
  const density=width*height/(size*size*1296000);
  const field=(x,y,z)=>[x*width,(1-y)*height,z*size];
  const heads=[];
  // Scales and fins beneath the flowers, like overlapping marbled paper.
  for(let j=0;j<Math.ceil(66*density);j++){
    const p=field(rand(-.08,1.08),rand(-.05,1.05),rand(-367,-130));
    const a=rand(0,tau),L=rand(192,373)*size,bend=rand(-1,1);
    const c=pick(under),N=pick([3,4,6]),phase=rand(0,tau);
    plant(p,[0,0,1],L,-1);
    for(let i=0;i<N;i++){
      const theta=a+i*tau/N;
      const length=L*rand(.65,1.1),width=rand(.12,.42);
      surface(23,10,2,c,(t,s)=>{
        const fan=pow(max(.0001,sin(PI*t)),.67);
        const r=length*(t-.09*s*s*fan),a=theta+t*bend;
        const w=width*length*fan*s;
        const z=length*fan*(.15+.021*sin(8*s+t*6+phase))+.34*w*sin(t*5+phase);
        return add(p,add(polar(a,r,z),polar(a+PI*.5,w)));
      },-1);
    }
  }

  // A corolla is a family of connected surfaces in a tilted local frame.
  // The leading edge doubles back under the centre in the folded families.
  function head(p,R,kind,dye,angle,tilt,azimuth,focus) {
    const Z=polar(azimuth,sin(tilt),cos(tilt)),Y=polar(azimuth+PI*.5,1),X=cross(Y,Z);
    const radial=(a,r,w,z)=>at(at(at(p,X,(r*cos(a)-w*sin(a))*R),Y,(r*sin(a)+w*cos(a))*R),Z,z*R);
    const rot=rand(0,tau);
    plant(p,Z,R,kind);
    const f=plants[owner];
    f.focus=focus;
    f.hue=dye;
    if(focus===2)heads.push(owner);
    const q=focus===2?1:focus===1?.6:.34;
    const rows=n=>Math.ceil(n*q);
    const c=silk[dye];
    const contrast=silk[[2,4,0,1,6,8,4,8,5][dye]];
    const gold=[0xff8c32,0xffef9b];

    if(kind===0){
      // A continuous ruff with nested, fluted rims. No discrete petals.
      const folds=pick([5,6,7]);
      for(let l=0;l<3;l++) {
        const phase=rot+l*1.62;
        const shape=(t,a)=>{
          const ridge=sin(a*folds+phase+t*1.7);
          const fold=sin(a*3-phase+t*3.8);
          const curl=cos(a*11+phase+t*4.1);
          const r=(.072+.884*t)*(1.-l*.232)*(1+.175*ridge+.074*fold+.047*curl);
          const z=.138*l+.136*sin(t*PI)+(.148*fold+.176*ridge+.047*curl)*t+
            .021*sin(a*36+phase+t*3)*t+.098*t*t*sin(a+phase);
          return radial(angle+a+.38*t+.127*ridge*t,r,0,z);
        };
        surface(rows(29),rows(314),10,c,(t,s)=>shape(t,s*PI));
        if(focus>0)for(let i=0;i<2;i++){
          thread(t=>shape(.97+i*.027,t*tau),R*(.002+i*.001),[c[1],i?0xffebc9:c[0]],rows(272));
        }
      }
    }else if(kind===1){
      // Folds of a returning ribbon. The eye sees both faces of each loop.
      const N=focus===2?11:7;
      for(let i=0;i<N;i++){
        const a=angle+tau*i/N,h=rand(.83,1.13),phase=rot+a;
        const shape=(t,s)=>{
          const arc=PI*t,f=sin(arc);
          const width=(.038+.116*f)*s;
          const twist=t*PI*1.47+.46*sin(phase);
          const r=.074+h*f*(.89+.083*cos(phase*3))+.28*width*sin(twist);
          const y=.182*sin(2*arc)+cos(twist)*width;
          const z=.17+f*.129+.254*sin(2*arc)+width*sin(twist)+.111*f*cos(2*a);
          return radial(a+.34*f,r,y,z);
        };
        surface(rows(53),rows(11),11,i%4?c:contrast,shape);
        if(focus===2)thread(t=>shape(t,1),.56,[c[1],0xffe7d6],52);
      }
    }else if(kind===2){
      // An exploding hemisphere of tipped, arcing filaments.
      const N=rows(177);
      for(let i=0;i<N;i++){
        const a=i*2.399963+angle,h=rand(.82,1.13);
        const u=sqrt((i+1)/N);
        const r=u*h;
        const curve=.66+.34*cos(3*a+rot);
        const path=t=>radial(a+curve*t,.049+r*pow(t,1.47),0,.08+t*(.14+.74*sqrt(1-u*u))+.33*sin(PI*t));
        thread(path,R*rand(.003,.009),i%5?c:contrast,rows(23));
        dot(path(1),R*rand(.016,.048),pick([c[1],0xffde67,0xfff9c5,contrast[1]]));
      }
    }else if(kind===3){
      // Asymmetric pleated sails, with a chain of spores at the edge.
      for(let i=0;i<5;i++){
        const a=angle+2.39996*i,h=1.13-i*.079;
        const shape=(t,s)=>{
          const pleat=sin(38*s+t*3+rot);
          const r=.063+t*h*(.93-.26*s*s+.12*sin(s*4+i)+.011*pleat);
          const z=.086*i+t*(.164*sin(s*4+i)+.142*s+.029*pleat)+.15*sin(t*PI);
          return radial(a+s*t*.87+.37*t,r,0,z);
        };
        surface(rows(23),rows(112),13,i===3?contrast:c,shape);
        if(focus>0)for(let j=0;j<=24;j++)dot(shape(1,j/12-1),R*.015,c[1]);
      }
    }else if(kind===4){
      // Lamellae roll around a helix, exposing the coloured inner ribs.
      const N=rows(67);
      for(let i=0;i<N;i++){
        const u=i/N,a=angle+u*tau*1.92;
        const r=1.08-.78*u;
        surface(rows(24),rows(11),14,c,(t,s)=>{
          const w=(.13-.045*u)*pow(max(.0001,sin(PI*t)),.55);
          return radial(a+t*.84,.051+r*t-w*s*s*.4,s*w,.39*u+.26*sin(PI*t)+s*w*.91+t*(.27*sin(a*3+rot)-.08));
        });
      }
    }else{
      // Hollow, trumpet-like membranes emerge from one shared throat.
      for(let i=0;i<6;i++){
        const a=angle+i*tau/6,h=rand(.73,1.05);
        surface(rows(34),rows(58),15,i%3?c:contrast,(t,s)=>{
          const theta=s*PI, rim=.036+.287*t**2.3;
          const r=t*h*(.87+.17*sin(3*theta+rot)*t*t);
          const z=.17+.32*sin(PI*t)+.21*t*cos(i+rot)+rim*cos(theta);
          return radial(a+t*.63,r,rim*sin(theta),z);
        });
      }
    }
    // Hairline ellipses and tiny rotating seeds surround a hollow centre.
    if(focus>0){
      const n=focus===2?46:18;
      for(let i=0;i<n;i++){
        const a=rot+i*2.39996,h=rand(.12,.36),lift=rand(.25,.55);
        const path=t=>radial(a+.79*t,.044+h*t*t,0,.21+t*lift+.06*sin(PI*t));
        thread(path,.52,[c[1],0xffe899],13);
        dot(path(1),R*rand(.009,.021),pick([0xfffcdb,0xffcc35,c[1]]));
      }
      if(focus===2)for(let j=0;j<4;j++){
        const a=angle+j*1.67;
        const path=t=>radial(a+PI*t*1.29,.09+(.99+.28*sin(a))*sin(t*PI),0,.22+.13*sin(t*5+a));
        thread(path,.46,[c[1],contrast[1]],68);
        for(let j=0;j<13;j++) dot(path(.24+j*.036),1.5+j*.087,c[1]);
      }
    }
    const N=rows(226);
    for(let j=0;j<N;j++){
      const u=j/N,a=j*2.39996;
      dot(radial(a,.04+.111*u,0,.32+.129*sin(PI*u)),R*(.015+.018*random()),pick([c[1],0xffd665,0xfff6c4,0xff9a36]));
    }
  }

  // The first planting is composed for the screen. Subsequent plantings
  // redistribute families while keeping at least one of each on the relay.
  const layout=portrait?[
    [.37,.31,212,0,0],[.72,.57,187,1,1],[.79,.127,137,3,5],
    [.23,.77,156,4,7],[.085,.51,109,2,2],[.82,.82,125,5,4],
    [.14,.095,110,2,6],[.985,.376,99,4,8]
  ]:[
    [.355,.413,229,0,0],[.717,.606,207,1,1],[.785,.163,153,3,5],
    [.11,.695,156,4,3],[.566,.187,131,2,2],[.951,.471,136,5,4],
    [.097,.196,112,1,6],[.476,.816,127,3,4],[.905,.893,107,2,2],
    [.22,.93,104,5,8]
  ];
  const families=layout.map(v=>v[3]);
  if(garden) for(let i=families.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [families[i],families[j]]=[families[j],families[i]];
  }
  const reserved=[];
  layout.forEach(([x,y,r,k,c],i)=>{
    if(garden){
      x+=rand(-.044,.044);y+=rand(-.045,.045);
      r*=rand(.86,1.08);
      c=pick([0,1,2,3,4,5,6,7,8]);
    }
    const p=field(x,y,i<2?246:155);
    reserved.push([p,r*size]);
    head(p,r*size,families[i],c,rand(0,tau),i===0?.32:rand(.27,.71),rand(0,tau),2);
  });
  for(let i=0;i<Math.round(33*density);i++){
    const r=size*(i<14*density?rand(76,128):rand(26,68));
    let best=-1,chosen;
    for(let j=0;j<24;j++){
      const p=field(rand(-.06,1.06),rand(-.065,1.06),rand(-74,36));
      let score=5;
      for(const [q,R] of reserved) score=min(score,Math.hypot(p[0]-q[0],p[1]-q[1])/(r+R));
      score*=rand(.68,1.06);
      if(score>best){best=score;chosen=p;}
    }
    reserved.push([chosen,r]);
    head(chosen,r,pick([0,1,2,3,4,5]),pick([0,1,2,3,4,5,6,7,8]),rand(0,tau),rand(.31,1.22),rand(0,tau),r>71?1:0);
  }
  return {plants,heads,vertices:vertices.subarray(0,used),indices:indices.subarray(0,countIndices),points:new Float32Array(points)};
}
