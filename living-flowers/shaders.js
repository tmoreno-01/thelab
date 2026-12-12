// All surfaces are grown from a shared parameter grid. The texture holds one row
// per plant so that petals, filaments, pollen and stem move around the same hinge.
const flowerShaders = (() => {
  const common = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location=0) in vec2 grid;
layout(location=1) in vec4 part;
uniform sampler2D plants;
uniform vec2 field;
uniform float time, pixels;
const float pi=3.14159265, tau=2.*pi;
float hash(float n){return fract(sin(n)*43758.5453);}
vec2 dir(float a){return vec2(cos(a),sin(a));}
mat2 turn(float a){vec2 d=dir(a);return mat2(d.x,d.y,-d.y,d.x);}
vec4 read(int col){return texelFetch(plants,ivec2(col,int(part.x)),0);}
vec2 pos,root;
float R,depth,phase,roll,tilt,facing,kind,light,bloom,pulse,seed,tick,tide;
vec3 ink,silk;
void plant(){
  vec4 a=read(0), b=read(1), c=read(2), d=read(3), e=read(4), f=read(5);
  pos=a.xy; R=a.z; depth=a.w;
  phase=b.x; roll=b.y; tilt=b.z; facing=b.w;
  kind=c.x; light=c.y; bloom=c.z; pulse=c.w;
  ink=d.xyz; silk=e.xyz; seed=d.w; tick=e.w;
  root=f.xy; tide=f.w;
}
vec4 project(vec2 p, float z){
  return vec4(p/field*2.-1.,-z,1.);
}
vec3 orient(vec3 p){
  p.xy=turn(roll)*p.xy;
  p.yz=turn(tilt)*p.yz;
  p.xy=turn(facing)*p.xy;
  return p;
}
vec4 place(vec3 p){
  return project(pos+p.xy*R,depth+p.z*.004);
}
vec3 anther(float n, float N, float t){
  float h=hash(n+seed), j=hash(n*7.1+seed);
  float a=n*2.39996+.28*sin(tick*.6+phase);
  float wave=sin(phase+tick*1.4+n*.7);
  float spread=(kind==1.?.66:kind==4.?.56:.31)+.29*pulse+.67*tide;
  float r=.075+(spread*(.55+.6*h)*t*t+.04*t)*bloom;
  float z=.095+t*(.28+.18*j)+.13*t*sin(pi*t)+.055*t*wave;
  return vec3(dir(a+.5*sin(t*2.7+tick*.85+h)+.13*wave*t+tide*t*t*1.75)*r,z);
}
`;

  const petal = common + `
out vec2 uv;
out vec3 local;
flat out vec3 dye,edge;
flat out vec4 traits;
void main(){
  plant();
  float n=part.y,N=part.z,layer=part.w;
  float t=grid.x, s=grid.y;
  float id=seed+31.5*n+layer*317.;
  float h=hash(id), j=hash(id+12.), k=hash(id+41.);
  float a=tau*(n+.17*h)/N+layer*2.39996;
  float wind=sin(tick*.78+phase+a*2.);
  float wave=sin(tick*1.06+phase+a*3.+layer*2.);
  float dance=sin(tick*.54+phase+layer*1.37);
  float open=clamp(bloom+.1*wave,.04,1.32);
  float w=.46, power=.57, bulb=1.75, hook=.13, twist=.26, flute=.05, jag=.0;
  if(kind==1.){w=.122; power=.92; bulb=1.18; hook=.31; twist=.73; flute=.024;}
  if(kind==2.){w=.27; power=.83; bulb=1.28; hook=.26; twist=.32; flute=.09; jag=.03;}
  if(kind==3.){w=.44; power=.56; bulb=1.85; hook=.23; twist=.32; flute=.16; jag=.049;}
  if(kind==4.){w=.185; power=.62; bulb=1.45; hook=.21; twist=.52; flute=.07;}
  if(kind==5.){w=.38; power=.77; bulb=1.6; hook=.19; twist=-.27; flute=.1; jag=.045;}
  // Open into a broad sail, then draw the rim back into a coiling ribbon.
  float unravel=tide*(.7+.3*sin(2.*a+tick*.64));
  w*=1.-.81*unravel;
  twist+=unravel*(1.26-.6*layer);
  float length=(.92+.23*j)*(1.-.29*layer)*(1.+.34*unravel);
  float theta=a+t*(twist*(.72+dance*.59)+.13*wind)+.1*wave*t*t;
  theta+=pulse*.46*t*t+.41*unravel*sin(t*5.+phase)+layer*(.12*sin(tick*.4+phase));
  float fringe=s*s*sin(17.*s+6.*t+tick+id);
  float fan=pow(max(.0001,sin(pi*pow(t,bulb))),power);
  float width=w*fan*(.87+.27*k)*(.81+.19*open);
  width*=1.+jag*(sin(t*37.+tick+id)+sin(t*23.-tick+s));
  float along=t+fringe*jag*.32*t;
  float fold=(1.-open)*1.83+layer*.33;
  float bend=fold+.31*sin(tick*.89+phase+a*2.)+.25*(h-.5);
  float back=hook*(.68+.58*wind+.43*dance);
  float r=.045+along*(cos(bend)*.79+.21)-back*t*t*t*t;
  float z=.047+layer*.098+along*sin(bend)*.8+.125*sin(pi*t);
  z+=back*t*t*t*(kind==1.?1.:-1.)+.05*wave*t;
  float across=s*width;
  float torsion=t*t*(.78*wave+.88*dance+2.5*(h-.5))+.45*sin(pi*t+id);
  if(kind==1.) torsion+=1.9*t*sin(tick*.72+phase+a);
  z+=across*sin(torsion)+flute*(s*s-.35)*fan;
  z+=fringe*jag*t+.022*fan*sin(s*8.+t*4.+id);
  r-=.075*s*s*fan;
  vec3 p=vec3(turn(theta)*vec2(r,across*cos(torsion)),z)*length;
  p.z+=layer*.066;
  local=orient(p);
  gl_Position=place(local);
  uv=grid;
  dye=ink; edge=silk;
  traits=vec4(h,kind,light*(.84+.26*k)*(1.+pulse*.1),layer);
}`;
  const velvet = `#version 300 es
precision highp float;
in vec2 uv;
in vec3 local;
flat in vec3 dye,edge;
flat in vec4 traits;
out vec4 frag;
float grain(vec2 p){
  vec3 h=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
  h+=dot(h,h.yzx+33.33);
  return fract((h.x+h.y)*h.z);
}
void main(){
  float t=uv.x, s=uv.y, h=traits.x, kind=traits.y, layer=traits.w;
  vec3 normal=normalize(cross(dFdx(local),dFdy(local)));
  vec3 sun=normalize(vec3(-.46,.71,.52));
  float diffuse=dot(normal,sun);
  float fold=smoothstep(.06,1.,1.-abs(normal.z));
  float u=s+.028*sin(s*7.+t*5.+h*17.)+.08*sin(t*3.+h)*s;
  float v=u*(1.-.32*t*t);
  float hair=sin(v*92.+sin(13.*u)*2.+t*4.+h*15.);
  float micro=sin(v*246.+t*11.+h*71.);
  float veins=pow(.5+.5*cos(v*44.+h+t),9.);
  float ridges=sin(16.*v+2.*sin(4.*u)+h*5.);
  float shininess=clamp(.52+.49*diffuse+.08*ridges+.026*hair,.02,1.);
  float glint=pow(max(0.,dot(normal,normalize(vec3(-.32,.38,1.)))+.009*ridges+.011*hair),24.);
  float gradient=clamp(t*.94+.056*ridges+.026*hair+.19*h-.11+.088*abs(s),0.,1.);
  float base=smoothstep(.06,.63,t);
  vec3 c=mix(dye*dye*.23 + vec3(.04,.005,.05),dye,base);
  c=mix(c,edge,smoothstep(.3,1.,gradient)*(.9+.1*layer));
  c*=.26+shininess*.76+.038*hair+.042*micro+.035*veins;
  c+=edge*(.12*fold+.05*veins)*(.26+.74*t);
  c+=mix(edge,vec3(1.,.88,.85),.28)*(.27*glint*base+.06*pow(1.-abs(s),16.));
  // Freckles follow the ribs of the inner petal.
  vec2 cell=vec2(v*9.,t*18.);
  float rnd=grain(floor(cell)+h);
  float spot=1.-smoothstep(.085,.21,length(fract(cell)-.5));
  if(kind==3.||kind==5.||kind==0.){
    c=mix(c,vec3(.14,.008,.07),spot*step(.63,rnd)*(1.-smoothstep(.32,.68,t))*.82);
  }
  float outline=1.-smoothstep(.0,max(.018,1.3*fwidth(s)),1.-abs(s));
  outline=max(outline,1.-smoothstep(.0,max(.01,1.25*fwidth(t)),1.-t));
  c+=edge*(.33+.18*h)*outline*(.3+.7*t);
  c+=.08*(grain(gl_FragCoord.xy)-.5);
  frag=vec4(c*traits.z,gl_FragCoord.z);
}`;

  // Stems, leaves, spiralling whiskers and pollen filaments use the same mesh.
  const stem=common+`
out vec2 uv;
flat out vec3 tint;
flat out float type;
vec2 stalk(float t){
  float bend=read(5).z;
  return mix(pos,root,t)+vec2(bend*sin(pi*t)*(.63+.37*cos(t*6.+phase+tick*.32)),0.);
}
void main(){
  plant();
  float t=grid.x, s=grid.y, n=part.y;
  type=part.w; uv=grid;
  float h=hash(n+seed),j=hash(n*3.7+seed+71.);
  float side=mod(n,2.)*2.-1.;
  float z=depth*.80-.19;
  if(type==0.){
    float width=(1.+.009*R)*(.7+.5*t);
    vec2 d=normalize(stalk(t+.003)-stalk(t));
    vec2 p=stalk(t)+vec2(d.y,-d.x)*s*width;
    gl_Position=project(p,z);
    tint=mix(vec3(.09,.35,.28),ink,.14)*light;
  } else if(type==1.){
    float start=.19+.68*h;
    vec2 anchor=stalk(start);
    float l=(.62+.82*j)*R+36.;
    float a=side*(.65+.81*h+.55*t*sin(phase+n+tick*.63));
    float w=(.021+.058*j)*pow(max(.0,sin(pi*pow(t,.85))),1.32);
    vec2 p=anchor+l*vec2(t*sin(a)+s*w*cos(a),t*cos(a)-s*w*sin(a));
    gl_Position=project(p,z+.001);
    tint=mix(vec3(.046,.24,.22),vec3(.37,.58,.26),h*h)*light;
  } else if(type==2.){
    float a=n*2.4+phase+.49*sin(tick*.62+phase);
    float curl=side*(.6+.36*sin(phase+tick*.7)+t*(.7+.64*h));
    float r=(1.02+.78*j)*t*(1.36-.6*t)*(.66+.34*bloom);
    r*=1.+.31*pulse+.23*tide;
    vec2 p=turn(a+curl*t+.96*tide*t*t)*vec2(r,(.004+.003*h)*s);
    gl_Position=place(orient(vec3(p,.025+.2*t*sin(a+t*3.+tick))));
    tint=mix(ink,silk,.7)*light;
  } else {
    vec3 p=orient(anther(n,part.z,t));
    p.x+=s*max(.0038,.49/R);
    gl_Position=place(p);
    tint=mix(silk,vec3(1.,.64,.14),.35)*light;
  }
}`;
  const leaf=`#version 300 es
precision highp float;
in vec2 uv;
flat in vec3 tint;
flat in float type;
out vec4 frag;
void main(){
  float s=uv.y,t=uv.x;
  vec3 c=tint;
  if(type==0.) c*=.49+.34*sin(2.6*s+1.3)-.14*s;
  if(type==1.){
    float rib=pow(.5+.5*cos(90.*t-7.*abs(s)),5.);
    c*=(.61+.12*sin(7.*s)+.17*rib+.34*pow(1.-abs(s),13.)-.22*s)*(.45+.55*t);
  }
  if(type>1.) c*=.52+.48*t;
  frag=vec4(c,gl_FragCoord.z);
}`;
  const bead=common+`
flat out vec3 tint;
void main(){
  plant();
  float n=part.y, j=hash(seed+11.*n), h=hash(seed+n);
  vec3 p;
  float size;
  if(part.w==0.){
    float t=sqrt(n/part.z);
    float r=.188*t*(1.+.18*pulse);
    p=vec3(dir(n*2.39996+time*.13)*r,.302-.12*t*t+.012*h);
    // A few seeds leave the disc in orbit whenever a wave passes.
    float orbit=step(.87,j)*max(pulse,tide);
    p.xy+=dir(seed+n*2.39996+orbit*2.8+time*.3)*orbit*(.47+.89*h);
    p.z+=orbit*.37;
    size=(.017+.017*h)*R*(1.-.35*orbit);
    tint=mix(vec3(.26,.045,.045),vec3(1.,.61,.045),smoothstep(.23,.91,t+.12*j));
    tint+=vec3(.4,.39,.21)*step(.68,h)+vec3(.9,.7,.18)*orbit;
  } else {
    p=anther(n,part.z,1.);
    size=(.012+.028*j)*R;
    tint=mix(vec3(1.,.45,.05),vec3(1.,1.,.56),h);
  }
  gl_Position=place(orient(p));
  gl_PointSize=max(1.55,size*pixels);
  tint*=light*(1.+pulse*.35);
}`;
  const seed=`#version 300 es
precision highp float;
flat in vec3 tint;
out vec4 frag;
void main(){
  vec2 d=gl_PointCoord*2.-1.;
  if(dot(d,d)>1.)discard;
  float l=length(d+.34);
  frag=vec4(tint*(1.16-.55*l)+tint*.52*exp(-8.*l*l),gl_FragCoord.z);
}`;
  const dust=common+`
out vec4 shade;
void main(){
  float h=part.z,j=part.w;
  vec2 p=part.xy*field;
  p.x+=21.*sin(time*.32+j*71.)+13.*cos(time*.45+h*33.);
  p.y=mod(p.y+time*(4.+j*12.)+8.*sin(time*.73+h*44.),field.y);
  gl_Position=project(p,.97);
  gl_PointSize=pixels*mix(1.6,6.,h*h);
  shade=vec4(mix(vec3(1.,.63,.19),vec3(1.,.93,.7),j),(.19+.65*h)*(.6+.4*sin(time*1.4+j*130.)));
}`;
  const mote=`#version 300 es
precision highp float;
in vec4 shade;
out vec4 frag;
void main(){
  float d=length(gl_PointCoord-.5)*2.;
  frag=vec4(shade.rgb,shade.a*exp(-3.1*d*d));
}`;
  // A single full-screen pass puts the distant layer out of focus and
  // scatters the light from bright petals across the dark field.
  const screen=`#version 300 es
precision highp float;
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
  const optics=`#version 300 es
precision highp float;
uniform sampler2D scene;
uniform float pixels;
in vec2 uv;
out vec4 frag;
void main(){
  vec4 sharp=textureLod(scene,uv,0.);
  float level=log2(pixels);
  vec4 near=textureLod(scene,uv,level+1.45);
  vec3 mid=textureLod(scene,uv,level+3.1).rgb;
  vec3 far=textureLod(scene,uv,level+5.4).rgb;
  float defocus=smoothstep(.25,.94,min(sharp.a,near.a+.07));
  vec3 c=mix(sharp.rgb,near.rgb,.89*defocus);
  vec3 fog=vec3(.012,.019,.04)*(.5+uv.y);
  c+=fog*smoothstep(.1,.75,sharp.a);
  c+=.26*mid*mid+.26*far+.14*near.rgb*near.rgb;
  c=mix(c,vec3(dot(c,vec3(.26,.61,.13))),.22*defocus);
  c*=1.1-.42*dot(uv-.5,uv-.5);
  vec3 shoulder=max(c-.69,vec3(0.));
  c=min(c,vec3(.69))+.34*(1.-exp(-shoulder*3.15));
  c+=.025*(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5);
  frag=vec4(c,1.);
}`;
  return {petal,velvet,stem,leaf,bead,seed,dust,mote,screen,optics};
})();
