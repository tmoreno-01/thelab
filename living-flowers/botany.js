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
      const t=type>=10?.5-.5*cos(PI*(.005+.99*i/rows)):i/rows;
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

  const greens=[
    [0x112f27,0x5f9250],[0x163824,0xabc557],[0x0b302b,0x4c9070],
    [0x102e24,0x799d43],[0x103636,0x468675],[0x1b3825,0xb3bd59]
  ];
  // One common spine, with distinct envelopes, cuts and corrugations for
  // silver prayer leaves, split blades, spotted begonias, ferns and shields.
  function blade(p,a,len,breadth,type,colours,curve=rand(-.48,.48),lift=rand(-.3,.32),detail=1,flex=1) {
    const roll=rand(-.66,.66),phase=rand(0,tau),lobes=rand(5,8);
    const U=type===2?108:detail===2?58:detail===1?26:12;
    const V=detail===2?22:detail===1?10:4;
    surface(U,V,type,colours,(t,s)=>{
      const u=abs(s);
      const b=a+curve*t;
      let w=pow(max(.0001,sin(PI*pow(t,type===6?.61:type===3?.78:1))),type===4?.9:.7);
      if(type===1) w*=1-.38*t;
      if(type===2) w*=1-.796*pow(.5+.5*cos(t*tau*lobes-u*1.79+s*.26+phase+.43*sin(t*23)),6.8);
      if(type===3) w*=1+.23*s+.035*sin(t*129);
      if(type===6) w*=1.04-.72*t;
      w*=1.+.016*sin(14*t+phase)+.01*cos(t*59+.45*s);
      const rib=t*lobes*tau-u*4;
      const v=s*w*breadth;
      const x=t*len-(type===6||type===3?.43:0)*w*w*breadth*u*(1-t);
      const z=lift*t*len+sin(t*PI)*len*.09+v*roll*(.43+t)
        +w*breadth*(.29*u-.325*s*s*s*s+.016*sin(rib)+.103*sin(phase+t*11)*s*s+.021*sin(t*42+s*5)*u);
      return [p[0]+x*cos(b)-v*sin(b),p[1]+x*sin(b)+v*cos(b),p[2]+z];
    },flex);
  }
  function fern(p,a,len,curve,c) {
    plant(p,[0,0,1],.86);
    const spine=t=>add(p,polar(a+curve*t,len*t,len*(.08*t+.09*sin(t*PI))));
    thread(spine,1.9,[0x667230,0xc4cd71],26,-1);
    for(let i=0;i<21;i++) for(let sign of [-1,1]){
      const t=(i+2+sign*.12)/24, size=len*(.04+.152*sin(PI*pow(t,.61)))*(1-.7*t*t);
      blade(spine(t),a+1.9*curve*t+sign*(1.25-.66*t),size,size*(.093+.021*sin(i*4)),
        4,c,sign*-.28,rand(-.12,.27),0,t);
    }
  }
  // Petal colours are pairs of pigments. The shader models thickness, fibres
  // and transmitted light separately from this palette.
  const coral=[0x9a0f24,0xff7353], rose=[0x9a1238,0xffadc1], cream=[0xe6a254,0xfff9db],
    wine=[0x480d2a,0xc0354b], violet=[0x43234e,0xc5a4dc], sun=[0xce4510,0xffcb45],
    ruby=[0x8c1027,0xff483d], blush=[0xad3c5a,0xffdbc5], blue=[0x322e64,0x9caae3];
  const dyes=[coral,rose,cream,wine,violet,sun,ruby,blush,blue];
  const counts=[[6,4],[22,19,16,14,12,10,8],[3,3],[8],[1],[],[],[19,16],[14,12,9,6]];
  // The three axes of a flower are shared by sepals, corolla and seed head.
  function flower(p,R,kind,dye,angle,tilt,azimuth,detail=1) {
    const Z=polar(azimuth,sin(tilt),cos(tilt)),Y=polar(azimuth+PI*.5,1),X=cross(Y,Z);
    const local=(x,y,z)=>at(at(at(p,X,x*R),Y,y*R),Z,z*R);
    const radial=(a,r,s,z)=>local(r*cos(a)-s*sin(a),r*sin(a)+s*cos(a),z);
    plant(p,Z,rand(.72,1.16),kind===4?.28:kind===7?.35:1);
    const root=add(p,[rand(-.8,.8)*R,-R*1.36,-R*1.55]);
    thread(t=>add(at(root,sub(p,root),t),[R*.15*sin(t*PI),0,0]),max(1.3,R*.026),[0x29462a,0x82923c],12,-1);
    const whorls=counts[kind];
    for(let l=0;l<whorls.length;l++){
      const N=whorls[l];
      for(let j=0;j<N;j++) {
        const phi=rand(0,tau),h=random(),wobble=rand(-1,1);
        const a=angle+tau*(j+rand(-.058,.058))/N+l*(kind===2?PI/3:2.41);
        const len=rand(.933,1.067);
        const big=detail===2 && (kind===0 || kind===2 || kind===4);
        const rows=big?52:detail===2?26:detail===1?14:9;
        const cols=big?44:detail===2?14:detail===1?8:4;
        surface(rows,cols,10+kind,dye,(t,s)=>{
          const u=abs(s),sinus=max(.0001,sin(PI*t));
          const sail=(b,p)=>pow(max(.0001,sin(PI*pow(t,b))),p);
          let r=0,v=0,z=0,theta=a;
          if(kind===0){ // tissue poppy, crimped lobes with thin fluted rims
            const f=sail(1.72,.385);
            r=.075+t*(.94-.245*l)-.094*s*s*f+.035*t*t*cos(7*s*f+phi);
            const rim=t*t*pow(f,.79);
            r+=rim*(.026*sin(17*s*f+phi+t*4)+.012*cos(31*s*f-phi)+.018*sin(48*s*f+h)+.039*s);
            v=s*f*(.566-.084*l);
            const pleat=sin(s*13+phi+2*t)+.46*cos(s*27-phi-4*t)+.34*sin(56*s+phi);
            z=.022+l*.066+t*(.25+.12*l+.19*wobble)+.14*sinus-.17*t**5+
              (.019+.025*u)*pleat*t*f+.086*s*s*f+.186*v*wobble+.034*sin(9*t+4*s*f+phi)+.041*rim*sin(23*s+phi);
            theta+=t*(.11*wobble+.006);
          } else if(kind===1){ // quilted dahlia, graded from flat rays to cups
            const f=sail(1.62,.408),q=l/7;
            r=.028+t*(.993-1.04*q)-f*s*s*.064-.049*t**5+.017*sin(5*s+phi)*t*t*f;
            v=s*f*(.204-.126*q);
            z=.039+.49*q+.096*sinus+(.082+.017*q)*s*s*f+.023*s*f+
              (.18+q*.185+.044*wobble)*t-(.29-.235*q)*t**3+.02*cos(5*s+phi)*t*t*f;
            theta+=.085*t+.048*wobble*t;
          } else if(kind===2){ // long recurved tepals
            const f=sail(1.14,.967);
            r=.045+1.26*t-.377*t**4;
            v=s*f*(.305+.031*l)*(1+.065*cos(t*35+phi));
            z=.06+.33*sin(PI*t*.93)+.024*l+.12*wobble*t-.34*t**4+
              .105*s*s*f+.27*v*wobble+.036*cos(t*24+s*3+phi)*s*s*f;
            theta+=.14*t*t*wobble;
          } else if(kind===3){
            const f=sail(1.32,.71);
            r=.07+t*.89; v=.35*s*f;
            z=.04+.14*sinus+.031*cos(s*7)*f+t*(.21+.17*wobble)+.094*s*s*f;
          } else if(kind===4){ // a single heart-shaped porcelain spathe
            const f=sail(.69,.81);
            r=t*1.21-.46*f*u*(1-t)-.08;
            v=.56*s*f*(1-.25*t);
            z=.14*sinus+.35*s*s*f+.14*v-.38*t*t*t+.035*sin(6*s+5*t)*f;
          } else if(kind===7){
            const f=sail(1.4,.87);
            r=.11+t*(.86-.23*l); v=s*f*.115;
            z=.07+.15*l+.12*sinus+.04*f*s*s+t*(.18*wobble-.086);
          } else {
            const f=sail(1,.85);
            r=.1+t*(.91-.18*l); v=s*f*(.21-.02*l);
            z=.03+.067*l+.2*sinus+.162*s*s*f+t*(.16*l+.1*wobble);
            theta+=.13*t;
          }
          return radial(theta,r*len,v,z);
        },1,h);
      }
    }
    if(kind===4){
      const path=t=>radial(angle,.57*t,.045*sin(t*PI),.083+.47*t);
      thread(path,.05*R,[0xf99a2c,0xffed94],16);
      for(let i=0;i<390;i++){
        const t=i/390;
        dot(add(path(t),polar(i*2.39996,R*.04*(1-t*.32))),R*.024,pick([0xffd569,0xffbd47,0xffe896]));
      }
      return;
    }
    // Sterile bracts surround a raised cone, or a dark cushion with stamens.
    const cup=kind===0 || kind===3, puff=kind===7, cone=kind===8;
    const core=kind===2?.068:kind===1?.089:puff?.41:cone?.32:.19;
    const base=kind===1?.692:kind===2?.13:puff?.22:cone?.65:.27;
    const count=detail===0?70:detail===1?260:530;
    const colours=cup?[0x200e21,0x352331,0x5c3441,0x170f1c]:
      kind===1?[0xb24513,0xeb8230,0xffb62c]:[0x703321,0xaf4a19,0xffaa27];
    for(let i=0;i<count;i++){
      const t=sqrt(i/count),turn=i*2.39996;
      const point=radial(turn,t*core,0,base+.102*sqrt(1-t*t)+rand(-.007,.007));
      const centre=kind===0 && t<.54;
      dot(point,max(1.8,R*core*3.4/sqrt(count)),centre?pick([0x9b9b48,0x768339,0x56541e]):pick(colours));
    }
    if(kind===1 || detail===0) return;
    const N=kind===2?7:puff?168:cone?127:kind===3?48:107;
    for(let i=0;i<N;i++){
      const a=i*2.39996,h=random(),b=rand(-.07,.07),j=random();
      const reach=kind===2?.2+.11*j:puff?.49+.35*h:cone?.25+.13*h:.21+.12*h;
      const length=kind===2?.59+.21*h:puff?.22+.38*j:cone?.08+.2*j:.06+.105*j;
      const start=.8*core*h+.018;
      const path=t=>radial(a,start+(reach-start)*t*t,b*t,base-.034+length*t+.055*sin(t*PI));
      const gold=kind===7 || kind===8;
      thread(path,max(.47,R*(kind===2?.007:.0035)),gold?[0xff9930,0xffd161]:
        kind===2?[0x9e6338,0xffefab]:[0x371929,0x994730],7);
      const colour=kind===2?0x72291a:gold?pick([0xffd65b,0xfff4b0,0xff9533]):
        pick([0xe5af44,0xdea154,0xffdb7a,0x874d28]);
      const size=kind===2?.034:gold?.031:.021;
      dot(path(1),max(1.8,R*size),colour);
      if(kind===2) for(let j=-5;j<=5;j++)dot(at(path(1),polar(a+1,.009*R),j),R*.034,colour);
    }
  }

  // Pendant bells all share one arch, including the little unopened buds.
  function raceme(p,a,len,curve,dye) {
    plant(p,[0,0,1],.94);
    const spine=t=>add(p,polar(a+curve*t,len*t,len*(.18*t+.14*sin(PI*t))));
    thread(spine,3,[0x35572d,0xa4a454],32,-1);
    for(let i=0;i<13;i++){
      const t=.17+.8*i/13,side=i%2?1:-1;
      const d=a+1.86*curve*t+side*1.42;
      const q=spine(t),R=len*(.13-.081*t);
      const root=add(q,polar(d,R*.95,R*.36));
      thread(u=>at(q,sub(root,q),u),1.1,[0x698030,0x9ca24a],5,t);
      const ang=-1.57+side*.47+rand(-.32,.32);
      surface(18,24,15,dye,(v,s)=>{
        const h=PI*s;
        const r=R*(.078+.46*pow(max(.001,sin(PI*v)),.49)+.52*v**5*(1-t));
        const off=R*v*(1.52+.116*cos(h*5));
        return add(add(root,polar(ang,off,.29*off)),polar(ang+PI*.5,r*cos(h),r*sin(h)));
      },t);
      for(let j=0;j<4;j++) dot(add(root,polar(ang+rand(-.19,.19),R*1.56,R*.44)),R*.091,0xffdc88,t);
    }
  }

  const portrait=width/height<.98, scale=max(.59,min(height/875,width/(portrait?698:1360)));
  const coverage=width*height/(scale*scale*1300000);
  const where=(x,y,z)=>[width*x,height*(1-y),z*scale];
  const foliage=(p,a,len,w,type,colours,curve,lift,detail=2)=>{
    plant(p,[0,0,1],.82);
    blade(p,a,len*scale,w*scale,type,colours,curve,lift,detail,-1);
  };
  // Deep bed of overlapping leaves. No empty black sky between plants.
  for(let j=0;j<Math.ceil(87*coverage);j++) {
    const p=where(rand(-.03,1.03),rand(-.05,1.05),rand(-385,-142));
    const a=rand(0,tau),len=rand(153,331)*scale,k=pick([1,2,3,5,5,6]);
    plant(p,[0,0,1],.65);
    for(let i=0;i<4;i++){
      blade(p,a+i*1.55+rand(-.42,.42),len*rand(.72,1.2),len*rand(.122,.31),k,pick(greens),
        rand(-.52,.52),rand(-.21,.28),i===0?1:0,-1);
    }
  }
  for(let j=0;j<Math.round(22*coverage);j++) {
    fern(where(random(),random(),rand(-136,16)),rand(0,tau),scale*rand(189,363),rand(-.64,.64),pick(greens));
  }

  // Hand-placed silhouettes break the field into overlapping clumps.
  const clumps=portrait?[
    [.40,.32,209,0,0,.36,.57,-.69],[.74,.62,174,1,1,.4,.57,2.33],
    [.78,.16,127,2,2,1.4,.68,-2.11],[.17,.74,135,4,6,.37,.41,.67],
    [.67,.84,103,7,5,.23,.33,1.9],[.12,.51,90,3,2,.8,.5,.6],
    [.98,.44,108,8,7,1.3,.61,2.1]
  ]:[
    [.343,.397,232,0,0,.2,.42,-.82],[.709,.639,202,1,1,1.4,.36,2.3],
    [.79,.205,178,2,2,.52,.46,-2.2],[.124,.723,189,4,6,1.31,.28,.30],
    [.51,.799,115,7,5,.3,.53,1.83],[.96,.443,117,8,7,1.16,.78,2.66],
    [.054,.248,104,3,7,.72,.45,-1.1],[.558,.108,102,3,3,.74,.59,-1.67]
  ];
  const reserved=[];
  const families=[0,1,2,4,7,8,3,3];
  if(garden){
    for(let i=5;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [families[i],families[j]]=[families[j],families[i]];
    }
  }
  clumps.forEach(([x,y,r,kind,tint,angle,tilt,azimuth],i)=>{
    if(garden) {
      kind=families[i];
      tint=kind===7?5:kind===2?pick([2,7,1]):pick([0,1,2,3,4,5,6,7,8]);
      x+=rand(-.039,.039); y+=rand(-.036,.036);
      angle=kind===4?1.16-azimuth:rand(0,tau);
      r*=rand(.88,1.08);
    }
    const p=where(x,y,i<3?247:kind===4||kind===7?237:179);
    reserved.push([p,r*scale*(kind===4?.64:.9)]);
    flower(p,r*scale,kind,dyes[tint],angle,tilt,azimuth,2);
  });
  for(let j=0;j<Math.ceil(19*coverage);j++){
    const r=scale*rand(60,112);
    let best=0,chosen;
    for(let i=0;i<26;i++) {
      const p=where(rand(-.034,1.034),rand(-.04,1.04),rand(16,88));
      let score=4;
      for(const [q,radius] of reserved)score=min(score,Math.hypot(q[0]-p[0],q[1]-p[1])/(r+radius));
      score*=rand(.63,1);
      if(score>best){chosen=p;best=score;}
    }
    reserved.push([chosen,r]);
    flower(chosen,r,pick([0,2,3,3,4,7,8]),pick([violet,cream,wine,rose,blue,coral]),rand(0,tau),rand(.33,1.14),rand(0,tau));
  }
  // Small sprays grow around a central junction rather than on a lattice.
  for(let j=0;j<Math.ceil(14*coverage);j++){
    const p=where(random(),random(),rand(20,134)),c=pick([cream,rose,blue,blush,sun]);
    for(let i=0;i<7;i++) {
      const centre=add(p,polar(i*2.39996,scale*(18+28*sqrt(i)),rand(-15,23)));
      flower(centre,rand(14,36)*scale,3,c,rand(0,tau),rand(.27,.92),rand(0,tau),0);
    }
  }
  const variegated=[0x162f25,0x93b242],merlot=[0x411529,0xae4854];
  if(!portrait){
    foliage(where(.043,.99,32),1.23,499,118,2,greens[2],-.19,.1);
    foliage(where(.325,1.09,137),1.56,374,98,1,variegated,.28,.11);
    foliage(where(.99,.976,211),2.62,385,130,6,greens[2],-.16,.16);
    foliage(where(.98,.92,185),1.77,362,85,3,merlot,.27,.08);
    foliage(where(.1,-.04,128),-.97,340,95,1,greens[3],-.22,.2);
    foliage(where(.693,.012,102),-2.5,413,87,2,greens[1],.31,.14);
    foliage(where(.601,.77,84),2.02,344,90,3,greens[0],-.14,.12);
    fern(where(.477,.738,160),2.4,338*scale,-.78,greens[1]);
    fern(where(.003,.73,124),.78,373*scale,.45,greens[1]);
    fern(where(.94,1.03,244),2.06,343*scale,.31,greens[1]);
    raceme(where(.436,-.05,238),-.46,445*scale,-.62,blush);
    raceme(where(.93,-.1,124),-.99,347*scale,-.47,coral);
  }else{
    foliage(where(.15,.097,115),-.33,368,86,2,greens[2],-.26,.1);
    foliage(where(.61,.658,180),1.43,373,84,1,variegated,.57,.1);
    foliage(where(.01,.935,41),1.37,405,132,6,greens[2],-.48,.18);
    foliage(where(.93,.936,61),2.47,323,99,3,merlot,.04,.11);
    fern(where(.03,.75,128),1.46,425*scale,-.37,greens[1]);
    raceme(where(.87,.211,184),-1.19,467*scale,-.57,rose);
  }
  // An arched spray of tiny five-lobed blossoms, with alternating branchlets.
  function spray(p,a,len,bend,colour){
    plant(p,[0,0,1],.89);
    const stem=t=>add(p,polar(a+bend*t,t*len,.08*t*len));
    thread(stem,1.46,[0x657337,0x99a950],28,-1);
    for(let i=0;i<11;i++){
      const side=i%2?1:-1, t=.08+i*.088;
      const foot=stem(t),span=len*(.253-.14*t)*rand(.71,1.05);
      const angle=a+2*bend*t+side*rand(.55,1.09);
      const branch=u=>add(foot,polar(angle-.22*u*side,u*span,.14*u*span));
      thread(branch,.78,[0x687035,0xacac55],7,t);
      blade(foot,angle+.26*side,span*.74,span*.084,4,greens[3],-.14*side,.14,0,t);
      for(let j=0;j<3;j++){
        const root=branch(.55+.136*j);
        const ray=angle+rand(-.9,.9), r=len*rand(.017,.046);
        const head=add(root,polar(ray,r*2.25,r*.46));
        thread(u=>at(root,sub(head,root),u),.52,[0x819042,0xc2b779],4,t);
        for(let l=0;l<5;l++){
          const b=ray+tau*l/5, lift=rand(.12,.49);
          surface(6,4,16,colour,(u,s)=>{
            const x=u*r;
            const y=.54*r*s*sqrt(max(.0,sin(PI*u)));
            return add(add(head,polar(b,x,x*lift+.11*u*r*s*s)),polar(b+PI*.5,y));
          },t);
        }
        dot(head,r*.43,0xffb42d,t);
        dot(add(head,[0,0,.21*r]),r*.24,0xffe098,t);
      }
    }
  }
  if(!portrait){
    spray(where(.203,.96,242),1.87,305*scale,-.74,cream);
    spray(where(.974,.94,357),2.16,293*scale,.14,blush);
    spray(where(.413,.03,149),-.57,389*scale,-.62,cream);
  } else {
    spray(where(.03,.63,180),1.75,287*scale,-.73,cream);
    spray(where(.82,1.03,189),1.18,357*scale,.72,blush);
  }
  return {plants,vertices:vertices.subarray(0,used),indices:indices.subarray(0,countIndices),points:new Float32Array(points)};
}
