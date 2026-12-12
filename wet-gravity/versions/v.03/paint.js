'use strict';

// Oil colours are mixed in separate loads, with the last few colours
// in each row picked up sparingly from previous draws of the knife.
const pigments = [
  ['#272424','#191e22','#373232','#50483d','#11181c','#352f2e','#686053','#b58877','#608383','#cbc0ab','#c6572b'],
  ['#df5722','#c94319','#fa7225','#d45626','#c74a21','#fa923b','#812d18','#edb180','#f9c082','#ec9684','#2d3938'],
  ['#e4ccb5','#faf0d5','#f0e4cc','#bcb1a6','#fcefd8','#eaa988','#cfb19f','#777269','#442b2d','#95a7a3','#e0734a'],
  ['#434744','#242c30','#343a3b','#24363a','#4e625e','#191e24','#344b50','#899489','#92624b','#deb495','#bb7754'],
  ['#ce8078','#cf746a','#e09d8c','#e7a695','#b76157','#f1bbac','#934441','#683737','#753b42','#263336','#f8eada'],
  ['#e17a30','#f49639','#fbac4e','#eca04c','#c76022','#e97526','#db6125','#efbc88','#fcd89a','#7c452c','#302a27'],
  ['#b0aaa0','#ded2bb','#cabca3','#b7afa3','#eee0cd','#e3b78e','#817e70','#809391','#43484a','#d37958','#523b37'],
  ['#823b25','#9f4829','#b34e30','#c96234','#8a3f30','#8e4735','#67362a','#ea7634','#e79371','#373034','#cdb292'],
  ['#517b76','#5a8980','#2e6566','#4e7470','#416465','#799792','#263e40','#a4ac91','#cf8d6b','#f4deaf','#813c30']
];

function loadBrush() {
  const canvas=document.createElement('canvas');
  const w=1024,h=512;
  canvas.width=w*3; canvas.height=h*3;
  const c=canvas.getContext('2d',{alpha:false});
  const rng=randomSource(930451);
  for (const [index,colour] of pigments.entries()) {
    c.save();
    c.translate(w*(index%3), h*Math.floor(index/3));
    c.beginPath(); c.rect(0,0,w,h); c.clip();
    c.fillStyle=colour[0]; c.fillRect(0,0,w,h);
    const pick = () => colour[Math.floor(Math.pow(rng(),1.7)*colour.length)];
    // A broken knife mark has a thick lip and scores of thin trails.
    function mark(x,y,width,length,paint,amount) {
      const slope = (rng()-.5)*width;
      const dx = length/6;
      c.fillStyle=paint;
      c.globalAlpha=amount;
      c.beginPath();
      for (let j=0;j<=6;j++)
        c.lineTo(x+j*dx,y+slope*j/6+width*rng()*.12);
      for (let j=6;j>=0;j--)
        c.lineTo(x+j*dx,y+slope*j/6+width*(.94+rng()*.14));
      c.fill();
      for(let j=0;j<Math.min(38,2+width);j++) {
        const a=x+(rng()-.5)*length*.78;
        c.globalAlpha=rng()*amount;
        c.fillRect(a,y+rng()*width*1.35,slope*.1+rng()*length*1.2,.4+2*rng());
      }
    }
    for (let j=0;j<62;j++)
      mark(-w*rng(),rng()*h,8+55*rng(),w*(1+rng()),pick(),.5+.48*rng());
    for (let j=0;j<270;j++)
      mark((rng()-.32)*w,rng()*h,1+18*rng()**3,140+950*rng(),pick(),.28+.7*rng());
    for (let j=0;j<1400;j++){
      c.globalAlpha=.12+.6*rng(); c.fillStyle=pick();
      c.fillRect((rng()-.55)*w,rng()*h,15+rng()*w,rng()**4*3+.4);
    }
    for (let j=0;j<220;j++){
      const x=rng()*w,y=rng()*h;
      c.fillStyle=pick();
      for(let k=0;k<55;k++){
        c.globalAlpha=rng()*.82;
        c.fillRect(x+(rng()-.5)*rng()*210,y+(rng()-.5)*rng()*23,.5+8*rng()**4,.5+2*rng()**4);
      }
    }
    // Fresh streaks of neighbouring colours sit on top of the mixture.
    const pickups = [
      [8,6,7,2], [7,5,2,3], [0,4,8,7], [2,0,4,8], [6,7,3,0],
      [1,7,2,0], [2,3,4,8], [3,1,0,6], [0,6,7,2]
    ];
    for(let j=0;j<12;j++) {
      const other = pigments[pickups[index][j%4]];
      const x=(rng()-.42)*w, y=h*(j-.1+rng()*.94)/12;
      const size=j%4===0?38:1+26*rng()**2;
      const length=(.33+rng()*.88)*w;
      mark(x,y,size,length,other[0],.97);
      for(let k=0;k<17;k++){
        const offset=(rng()-.4)*size*1.6;
        mark(x+rng()*140,y+offset,1+size*rng()*.15,length*(.24+rng()*.74),
          rng()<.16?pick():other[Math.floor(rng()*7)],.56+.4*rng());
      }
    }
    // Short chips break the longer dragged lines. Keep most of the
    // variation clustered rather than distributing grit uniformly.
    for(let j=0;j<540;j++) {
      const x=rng()*w,y=rng()*h;
      const paint = rng()>.23 ? pick() : pigments[pickups[index][j%4]][0];
      const length=3+83*rng()**3, width=2+10*rng()**2;
      mark(x,y,width,length,paint,.28+rng()*.62);
      c.fillStyle=paint;
      for(let k=0;k<22;k++){
        c.globalAlpha=rng();
        c.fillRect(x+(rng()-.4)*length*2,y+(rng()-.3)*width*3,.7+8*rng()**4,.5+2*rng()**2);
      }
    }
    // Flats left by the blade, picked out over the finer bristle marks.
    for(let j=0;j<23;j++){
      const x=(rng()-.15)*w, y=rng()*h;
      const l=40+350*rng()**2, b=10+65*rng()**2;
      const flat=pick();
      mark(x,y,b,l,flat,.68+.32*rng());
      for (let k=0;k<10;k++) mark(x+(rng()-.5)*l*.7,y+rng()*b,.4+rng()*2,l*rng(),pick(),.67);
    }
    c.restore();
  }
  return canvas;
}

// An orthographic light looks down from the upper left. Shearing both
// projections by depth keeps coordinates independent of screen aspect.
const lightSpace = `
vec2 fromLight(vec3 world) {
  return (world.xy-vec2(12.,4.5)+vec2(.56,-.82)*world.z)/vec2(16.,11.);
}`;

const paintVertex = `#version 300 es
precision highp float;
uniform highp sampler2D spines;
uniform highp sampler2D textureNoise;
uniform vec4 view;
uniform bool portrait;
uniform vec2 divisions;
uniform int firstStroke;
${lightSpace}
out vec2 uv;
out vec3 normal;
out vec3 position;
out vec3 across;
flat out vec4 brush;

float noise(vec2 p) { return textureLod(textureNoise,p/256.,0.).r-.5; }

vec3 surface(vec2 st, float grain, float shift) {
  float s=st.x;
  float v=st.y*2.-1.;
  // Ragged edges at the two ends and a few longer claw marks.
  float fray=noise(vec2(v*5.,grain))*.15+noise(vec2(v*22.,grain))*.098
    +noise(vec2(v*64.,grain))*.035;
  float endFalloff=smoothstep(.46,1.,abs(2.*s-1.));
  s=clamp(s+.052*(1.-2.*s)*endFalloff+fray*endFalloff,0.,1.);
  int row=gl_InstanceID+firstStroke;
  float sampleIndex=min(s,.99999)*float(textureSize(spines,0).x/3-1);
  ivec2 address=ivec2(int(sampleIndex)*3,row);
  float fpart=fract(sampleIndex);
  vec4 c=mix(texelFetch(spines,address,0),texelFetch(spines,address+ivec2(3,0),0),fpart);
  vec4 b=mix(texelFetch(spines,address+ivec2(1,0),0),texelFetch(spines,address+ivec2(4,0),0),fpart);
  float angle=b.x;
  vec2 side=b.yz/max(.96,length(b.yz));
  float f=s*(4.+fract(grain)*3.)+grain;
  float edge=noise(vec2(f,v*1.3))*.19+noise(vec2(f*3.,v*3.))*.092+noise(vec2(f*10.,v))*.061;
  float flutes=noise(vec2(v*3.2+grain,f*.4+shift*.18))*.44
    +noise(vec2(v*8.+grain,f*.65))*.175+noise(vec2(v*21.+grain,f*1.45))*.084;
  float fan=smoothstep(.25,.95,fract(grain*5.7));
  float x=v*(1.+edge+endFalloff*fan*.48);
  float z=.52-.34*v*v-.18*pow(abs(v),10.)+flutes+.14*sin(v*4.+f);
  float curl=sin(f*.73+shift)*.56;
  angle+=curl*v;
  vec2 crossSection=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*vec2(x,z);
  float split=noise(vec2(v*18.+grain,s*3.))*.08+noise(vec2(v*38.,grain))*.043;
  float along=split*(.12+.48*abs(v)+endFalloff);
  return c.xyz+vec3(side*crossSection.x+vec2(side.y,-side.x)*along,crossSection.y)*c.w;
}

void main() {
  int width=int(divisions.y)+1;
  uv=vec2(gl_VertexID/width,gl_VertexID%width)/divisions;
  int row=gl_InstanceID+firstStroke;
  float seed=texelFetch(spines,ivec2(1,row),0).w;
  vec4 traits=texelFetch(spines,ivec2(2,row),0);
  brush=vec4(traits.x,seed,traits.zw);
  position=surface(uv,seed,traits.y);
  #ifdef SHADOW_PASS
  gl_Position=vec4(fromLight(position),-position.z*.095,1.);
  #else
  vec2 delta=vec2(.68)/divisions;
  vec3 tangent=surface(uv+vec2(delta.x,0.),seed,traits.y)-surface(uv-vec2(delta.x,0.),seed,traits.y);
  across=normalize(surface(uv+vec2(0.,delta.y),seed,traits.y)-surface(uv-vec2(0.,delta.y),seed,traits.y));
  normal=normalize(cross(tangent,across));
  vec2 clip=(position.xy-view.xy)*view.zw;
  gl_Position=vec4(portrait?vec2(clip.y,-clip.x):clip,-position.z*.095,1.);
  #endif
}`;

const shadowVertex=paintVertex.replace('precision highp float;', '#define SHADOW_PASS\nprecision highp float;');
const shadowFragment=`#version 300 es
precision highp float;
void main() {}
`;

const paintFragment = `#version 300 es
precision highp float;
uniform sampler2D textureNoise;
uniform sampler2D oils;
in vec2 uv;
in vec3 normal;
in vec3 position;
in vec3 across;
flat in vec4 brush;
out vec4 result;

vec4 grain(vec2 p) { return texture(textureNoise,p/256.)-.5; }

void main(){
  float seed=brush.y;
  vec2 p=uv+vec2(seed*.3,seed);
  vec4 lump=grain(p*vec2(9.,5.));
  vec4 fleck=grain(p*vec2(50.,152.));
  vec4 tooth=grain(p*vec2(247.,402.));
  vec2 t=uv;
  t.y+=lump.r*.055+grain(p*vec2(19.,14.)).r*.014+fleck.r*.003+tooth.x*.002;
  t.x+=lump.g*.09+.032*fleck.g+tooth.y*.012;
  float tip=min(t.x,1.-t.x);
  float abrasion=smoothstep(.03,.42,fleck.g+.54*lump.a+.47*tooth.y);
  float side=min(uv.y,1.-uv.y);
  float rough=grain(vec2(seed,uv.y*48.)).b;
  float bristles=grain(vec2(uv.y*80.,seed)).g;
  if(tip<.024+rough*.087+bristles*.058+tooth.z*.01+abrasion*.018 ||
     side<.005+.007*fleck.b+.006*tooth.g+abrasion*.006) discard;
  vec2 tile=vec2(mod(brush.x,3.),floor(brush.x/3.));
  if(fract(seed)>.5) t.x=1.-t.x;
  if(fract(seed*13.)>.5) t.y=1.-t.y;
  t.y=t.y*.84+.16*fract(seed*7.);
  vec3 color=texture(oils,(tile+clamp(t,.006,.994))/3.,-.9).rgb;
  vec4 ridge=grain(vec2(seed*2.+uv.x*5.,t.y*(99.+fract(seed)*72.)));
  vec4 streak=grain(vec2(seed+uv.x*14.,t.y*335.));
  // A vein of the older paint stays inside the new brushstroke. Its
  // edges follow the same bristles and ridges as the surrounding oil.
  vec2 oldTile=vec2(mod(brush.z,3.),floor(brush.z/3.));
  vec3 oldOil=texture(oils,(oldTile+clamp(t,.006,.994))/3.,-.9).rgb;
  float seam=.24+.52*fract(seed*8.1)+.065*sin(uv.x*5.+seed);
  float band=abs(t.y-seam)+.108*ridge.y+.064*streak.g+.037*fleck.r;
  float vein=1.-smoothstep(.036,.158,band-.13*(brush.w-.69));
  color=mix(color,oldOil,brush.w*vein);
  // Knife lips catch the key light on one edge and cut into the paint
  // on the other. Drier patches are granular, less reflective and pale.
  float lip=grain(vec2(seed+uv.x*3.,t.y*54.)).b;
  float edge=grain(vec2(seed+uv.x*3.,t.y*54.+.35)).b-lip;
  float crust=smoothstep(.04,.47,lump.a+.33*ridge.g+.34*tooth.y);
  float height=ridge.x*.78+streak.x*.78+tooth.x*.51+edge*.95;
  vec3 coarse=normalize(normal)*(normal.z<0.?-1.:1.);
  vec3 n=normalize(coarse+across*height+vec3(tooth.yz*.33,0.));
  vec3 key=normalize(vec3(-.56,.82,1.));
  vec3 eye=vec3(0.,0.,1.);
  float diffuse=max(0.,dot(n,key));
  float rim=pow(1.-max(.0,coarse.z),3.);
  float spec=pow(max(.0,dot(n,normalize(eye+key))),mix(48.,16.,crust));
  float sheen=pow(max(.0,dot(n,normalize(vec3(.85,.19,.69)))),21.);
  float wet=clamp(.67+ridge.g*.9+tooth.r-crust*.55,.1,1.);
  vec3 sky=mix(vec3(.29,.244,.219),vec3(.37,.414,.473),coarse.y*.5+.5);
  vec3 light=sky+vec3(.79,.77,.75)*diffuse;
  color=max(vec3(.028),color*1.055-.025);
  color=mix(color,vec3(.86,.785,.67),.24*abrasion*crust);
  color*=light*(1.+.17*streak.g+.19*ridge.z+.29*tooth.z+.28*lip);
  color+=vec3(1.,.95,.83)*spec*wet*.44+vec3(.78,.86,1.)*sheen*wet*.27;
  color+=vec3(.78,.8,.85)*rim*.19;
  result=vec4(color,1.);
}`;

const screenVertex=`#version 300 es
out vec2 coord;
void main() {
  coord=vec2((gl_VertexID<<1)&2, gl_VertexID&2);
  gl_Position=vec4(coord*2.-1.,0.,1.);
}`;

const screenFragment=`#version 300 es
precision highp float;
uniform highp sampler2D depthMap;
uniform sampler2D paint;
uniform highp sampler2D shadowMap;
uniform vec4 view;
uniform bool portrait;
${lightSpace}
in vec2 coord;
out vec4 result;

vec2 screen(vec2 uv){ return portrait ? vec2(uv.y,1.-uv.x) : uv; }
float depth(vec2 uv){ return (1.-2.*texture(depthMap,screen(uv)).r)/.095; }

float grain(vec2 p){ return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))))-.5; }


vec3 sculpture(vec2 uv,float jitter) {
  float d=depth(uv);
  vec3 c=texture(paint,screen(uv)).rgb;
  if(d < -10.2) return c;
  vec3 world=vec3((uv-.5)*2./view.zw+view.xy,d);
  vec2 shadowUV=fromLight(world)*.5+.5;
  // A contact shadow stays sharp and widens as the paint lifts away.
  // Interleaved spiral samples also estimate how much sky reaches a fold.
  float occ=0.,shadow=0.,contact=0.;
  vec2 dir=vec2(cos(jitter*6.28),sin(jitter*6.28));
  float blocker=(1.-2.*texture(shadowMap,shadowUV).r)/.095-d;
  float penumbra=.042+.15*clamp(blocker,0.,2.);
  for(int i=0;i<20;i++) {
    dir=mat2(-.7374,.6755,-.6755,-.7374)*dir;
    float u=(float(i)+.6+.58*jitter)/20.;
    float radius=.012+u*u*1.36;
    float delta=depth(uv+dir*radius*view.zw*.5)-d;
    occ+=smoothstep(.016+radius*.15,.056+radius*1.54,delta);
    if(i<12){
      float stepLength=.017+u*u*.83;
      vec2 shadowOffset=(dir+vec2(-.46,.61))*stepLength;
      float rise=depth(uv+shadowOffset*view.zw*.5)-d;
      contact+=smoothstep(.025+stepLength,.106+stepLength*2.,rise);
    }
    vec2 q=shadowUV+dir*(u*penumbra)/vec2(32.,22.);
    float gap=(1.-2.*texture(shadowMap,q).r)/.095-d;
    shadow+=smoothstep(.045+u*penumbra,.13+u*penumbra*2.2,gap);
  }
  float sky=exp(-occ*.063-contact*.106);
  vec3 direct=mix(vec3(1.09,1.05,1.01),vec3(.42,.49,.58),shadow*.05);
  float exposure=mix(.58,1.08,smoothstep(-2.5,3.7,d));
  c*=direct*exposure*sky;
  // Gentle reflected warmth in the recesses.
  return c+vec3(.028,.022,.026)*(1.-sky);

}

void main(){
  float n=grain(gl_FragCoord.xy);
  vec3 c=sculpture(portrait?vec2(1.-coord.y,coord.x):coord,n);
  c*=1.105-.38*dot(coord-.5,coord-.5);
  c-=max(vec3(0.),c-.72)*.24;
  c=mix(c,vec3(dot(c,vec3(.23,.68,.09))),.08);
  c=1.03*c/(1.+.12*c);
  result=vec4(c+n*.029,1.);
}`;
