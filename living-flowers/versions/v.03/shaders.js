// Each vertex belongs to a plant. The depth and colour passes share exactly
// the same deformation, so a moving leaf casts a shadow in its new position.
const flowerShaders=(()=>{
  const common=`#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D plants;
uniform vec2 field;
uniform float pixels,time;
uniform bool casting;
const vec2 slope=vec2(-.58,.67);
const float rangeZ=715.;
vec4 project(vec3 p){
  vec2 xy=casting?(p.xy-p.z*slope+175.)/(field+350.):p.xy/field;
  return vec4(xy*2.-1.,-p.z/rangeZ,1.);
}
mat3 rotateAround(vec3 u,float a){
  float c=cos(a),s=sin(a);
  return mat3(c)+s*mat3(0.,u.z,-u.y,-u.z,0.,u.x,u.y,-u.x,0.)+(1.-c)*outerProduct(u,u);
}
float signal;
vec3 bend(vec3 p,inout vec3 n,int id,float t){
  vec4 hinge=texelFetch(plants,ivec2(0,id),0);
  vec4 axis=texelFetch(plants,ivec2(1,id),0);
  vec4 motion=texelFetch(plants,ivec2(2,id),0);
  vec4 echo=texelFetch(plants,ivec2(3,id),0);
  float R=hinge.w;
  signal=motion.w;
  vec3 d=p-hinge.xyz;
  if(axis.w<0.){
    p.xy+=motion.xy*t;
    p.z+=motion.z*R*t;
    return p;
  }
  vec3 k=cross(axis.xyz,d);
  float r=length(k)/R, a=atan(d.y,d.x+.0001);
  k*=inversesqrt(max(.0001,dot(k,k)));
  float pulse=echo.z;
  float stepIndex=clamp(r*.89,0.,.9999)*15.;
  int cell=4+int(stepIndex);
  vec2 mark=mix(texelFetch(plants,ivec2(cell,id),0).xy,
                texelFetch(plants,ivec2(cell+1,id),0).xy,fract(stepIndex));
  float curl=motion.z+.18*sin(pulse*1.5+3.*a-r*2.);
  float twist=echo.w*r;
  float ripple=0.;
  if(axis.w==0.){
    ripple=.126*sin(pulse+5.*a-2.*r)*r;
    curl+=.22*sin(3.*a-pulse+r*3.);
  } else if(axis.w==1.){
    twist+=.34*sin(pulse+r*3.);
    ripple=.13*sin(a*2.+pulse)*r;
  } else if(axis.w==2.){
    twist+=.54*sin(pulse*.82+r*2.);
    curl+=.23*sin(pulse*1.68+2.*a);
  } else if(axis.w==3.){
    curl+=.25*cos(a*2.+pulse);
    ripple=.082*sin(a*4.+pulse*1.5)*r;
  } else if(axis.w==4.){
    twist+=.46*sin(pulse*.82)*r;
    curl+=.27*cos(pulse-3.*r);
  } else {
    ripple=.132*sin(a*3.+pulse*1.7-.6*r)*r;
    curl+=.19*sin(a*3.-pulse);
  }
  float reach=smoothstep(.04,.96,r);
  twist+=mark.x*.32;
  curl+=mark.y*.44;
  ripple+=.116*dot(mark,vec2(cos(2.*a),sin(2.*a)));
  mat3 m=rotateAround(axis.xyz,twist)*rotateAround(k,curl*reach);
  n=m*n;
  vec3 point=m*d*(1.+ripple+.127*signal*reach);
  point.z+=R*(ripple*.57+.118*signal);
  point.xy+=mix(motion.xy,echo.xy,.74*reach)+R*mark*.103;
  return hinge.xyz+point;
}
`;
  const surface=common+`
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 tex;
layout(location=3) in vec4 data;
layout(location=4) in vec4 base;
layout(location=5) in vec4 edge;
out vec2 uv;
out vec3 world,N;
flat out vec3 dye,tip;
flat out vec2 traits;
flat out float activeBloom;
void main(){
  N=normal;
  world=bend(position,N,int(data.x),tex.x);
  activeBloom=signal;
  gl_Position=project(world);
  dye=base.rgb;tip=edge.rgb;uv=tex;traits=data.yz;
}`;
  const grains=common+`
layout(location=0) in vec4 position;
layout(location=1) in vec3 tint;
layout(location=2) in vec2 data;
out vec3 world;
flat out vec3 colour;
void main(){
  vec3 n=vec3(0.,0.,1.);
  world=bend(position.xyz,n,int(data.x),1.);
  gl_Position=project(world);
  gl_PointSize=max(1.2,pixels*position.w);
  colour=mix(tint,vec3(1.,.96,.37),signal*.67);
}`;
  const light=`#version 300 es
precision highp float;
precision highp sampler2DShadow;
uniform sampler2DShadow shade;
uniform sampler2D tissue;
uniform vec2 field;
uniform float time;
in vec3 world;
out vec4 frag;
const vec2 slope=vec2(-.58,.67);
const float rangeZ=715.;
float sunlight(vec3 p,float bias){
  vec2 extent=field+350.;
  vec2 st=(p.xy-p.z*slope+175.)/extent;
  float z=.5-(p.z+bias)/rangeZ*.5;
  float amount=0.;
  vec2 d=vec2(1.,0.);
  for(int i=0;i<9;i++){
    float radius=.46+float(i)*.53;
    amount+=texture(shade,vec3(st+d*radius/extent,z));
    d=mat2(-.7374,.6755,-.6755,-.7374)*d;
  }
  return amount/9.;
}
float canopy(vec3 p){
  vec2 st=(p.xy-p.z*slope+vec2(17.*sin(time*.13),10.*cos(time*.17)))/1060.;
  float a=texture(tissue,st).r+.26*texture(tissue,st*2.8).g;
  return .42+.58*smoothstep(.42,.77,a);
}
`;
  const material=light+`
in vec2 uv;
in vec3 N;
flat in vec3 dye,tip;
flat in vec2 traits;
flat in float activeBloom;
void main(){
  float t=uv.x,s=uv.y,u=abs(s),kind=traits.x,h=traits.y;
  vec3 n=normalize(N);
  if(n.z<0.)n=-n;
  vec3 facet=normalize(cross(dFdx(world),dFdy(world)));
  n=normalize(mix(n,facet,.42));
  vec3 sun=normalize(vec3(slope,1.));
  vec2 q=uv+h*vec2(1.39,3.1);
  vec4 warp=texture(tissue,q*vec2(.52,2.3));
  vec4 fibre=texture(tissue,q*vec2(1.2,6.8));
  float pores=fibre.a-.5;
  float strand=warp.g-.5;
  float wave=sin(t*9.+s*11.+h*6.);
  float x=s+.014*wave+.027*warp.r+.001*strand;
  float rib=6.*x+.25*t;
  if(kind==10.)rib=83.*s+.17*wave+.82*t;
  if(kind==13.)rib=28.*x+.4*t;
  if(kind==15.)rib=21.*s+.38*wave;
  float stripe=sin(6.283*fract(rib));
  float fringe=1.-smoothstep(.0,.097,abs(fract(rib)-.5));
  float thread=sin(6.283*fract(rib*3.+warp.r*.71));
  float hue=.51+.46*cos(7.1*t+2.*s+h*6.+.013*world.x);
  float strength=clamp(.19+.61*t+.075*wave+.21*(warp.r-.5)+.19*strand,0.,1.);
  vec3 c;
  float rim=pow(1.-abs(n.z),2.1);
  float thickness=1.,edge=0.;
  if(kind==2.){
    c=mix(dye,tip,clamp(.05+.5*t+.33*wave+.49*pow(u,3.)+.15*strand,0.,1.));
    c*=.8+.12*stripe+.19*pores+.06*thread;
    c+=tip*.25*fringe;
    c+=tip*.25*pow(1.-u,16.);
  }else if(kind==0.){
    c=mix(dye,tip,.28+t*.71)*(.86+.21*(1.-u));
  }else{
    if(kind==11.)strength=.48+.35*cos((t-.5)*6.28)+.12*u+.17*strand;
    if(kind==14.)strength=.08+.69*t+.26*u+.14*strand;
    c=mix(dye,tip,strength);
    float pleat=smoothstep(.68,1.,t)*(.62+.38*hue);
    if(kind==11. || kind==14.)pleat=smoothstep(.49,1.,u);
    float interference=.5+.5*sin(10.*dot(n,sun)+t*5.+h*6.);
    vec3 change=mix(vec3(.84,.43,1.),vec3(.27,1.,.92),interference);
    c=mix(c,change,.18*pleat+.28*rim);
    c*=1.+.092*stripe+.045*thread+.163*pores+.15*strand;
    c+=tip*.153*fringe+.044*tip*cos(t*64.+5.*warp.g);
    thickness=.57+.43*smoothstep(0.,.48,t);
    if(kind==11.)thickness=.66+.34*sin(t*3.14159);
    edge=smoothstep(.95,1.,t);
    if(kind==11. || kind==14.)edge=smoothstep(.84,1.,u);
    if(kind==13.)edge=max(edge,.67*smoothstep(.95,1.,u));
    c+=edge*(.27*tip+.09*vec3(1.,.84,.51));
  }
  n.xy+=vec2(fibre.b-.5,strand)*.062;
  n=normalize(n);
  float key=sunlight(world,2.+2.*(1.-n.z))*canopy(world);
  float front=smoothstep(-240.,290.,world.z);
  float wrap=clamp(.36+.65*dot(n,sun),0.,1.);
  vec3 ambient=mix(vec3(.27,.43,.56),vec3(.67,.61,.72),front)*(.83+.18*n.y);
  vec3 lit=c*(ambient*thickness+key*vec3(1.,.95,.82)*(.26+.64*wrap));
  float sheen=pow(max(dot(n,normalize(sun+vec3(0.,0.,1.))),0.),26.);
  lit+=key*(.19*sheen+.08*rim)*mix(tip,vec3(1.),.5);
  lit+=rim*tip*(.14+.24*front);
  lit+=pow(max(0.,dot(n,normalize(vec3(.88,.23,.38)))),8.)*vec3(.092,.145,.183)*front;
  // The same colour travels from the centre to the perimeter as a copy plays.
  float line=exp(-46.*pow(abs(t-1.16*activeBloom),2.))*activeBloom;
  lit=mix(lit,vec3(1.,.83,.33),.27*line+.24*activeBloom*edge);
  lit+=vec3(1.,.75,.24)*activeBloom*(.045+.2*rim+.08*fringe);
  frag=vec4(lit,gl_FragCoord.z);
}
`;
  const seed=light+`
flat in vec3 colour;
void main(){
  vec2 d=gl_PointCoord*2.-1.;
  if(dot(d,d)>1.)discard;
  vec3 n=vec3(d.x,-d.y,sqrt(max(0.,1.-dot(d,d))));
  float key=sunlight(world,2.3);
  float lit=max(0.,dot(n,normalize(vec3(slope,1.))));
  vec3 c=colour*(.52+.39*lit+.49*lit*key)+.15*key*pow(lit,10.);
  frag=vec4(c,gl_FragCoord.z);
}`;
  const depth=`#version 300 es
precision highp float;
void main(){}`;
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
  vec4 a=textureLod(scene,uv,0.);
  float level=log2(pixels);
  vec4 soft=textureLod(scene,uv,level+1.42);
  float blur=smoothstep(.43,.81,min(a.a,soft.a+.03));
  vec3 light=textureLod(scene,uv,level+4.8).rgb;
  // Contact shadows at curled seams and under wider overlaps.
  float occlusion=0.;
  vec2 axis=vec2(1.,0.);
  vec2 px=vec2(pixels)/vec2(textureSize(scene,0));
  for(int i=0;i<14;i++){
    float radius=2.+float(i*i)*.186;
    float z=textureLod(scene,uv+px*axis*radius,level+log2(radius)*.63-.6).a;
    float dh=(a.a-z)*1430.;
    occlusion+=smoothstep(6.7,radius*1.13+10.,dh)*(1.-smoothstep(21.,224.,dh));
    axis=mat2(-.7374,.6755,-.6755,-.7374)*axis;
  }
  vec3 c=mix(a.rgb,soft.rgb,.85*blur);
  c*=1.-vec3(.61,.69,.72)*occlusion/14.;
  c+=.215*light*light+.088*soft.rgb*soft.rgb+vec3(.018,.033,.041)*blur;
  c*=1.06-.44*dot(uv-.5,uv-.5);
  vec3 shoulder=max(c-.78,vec3(0.));
  c=min(c,vec3(.78))+.235*(1.-exp(-shoulder*4.4));
  c+=.019*(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5);
  frag=vec4(c,1.);
}`;
  return {surface,material,grains,seed,depth,screen,optics};
})();
