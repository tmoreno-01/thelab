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
vec3 bend(vec3 p,inout vec3 n,int id,float t,float flex,bool petal,float jitter){
  vec4 hinge=texelFetch(plants,ivec2(0,id),0);
  vec4 axis=texelFetch(plants,ivec2(1,id),0);
  vec4 motion=texelFetch(plants,ivec2(2,id),0);
  vec3 d=p-hinge.xyz;
  if(petal){
    vec3 k=cross(d,axis.xyz);
    k*=inversesqrt(max(.001,dot(k,k)));
    float a=axis.w*(.75+.25*t)+.018*sin(time*.57+jitter*6.+hinge.w)*t;
    float c=cos(a),s=sin(a);
    p+=d*(c-1.)+s*cross(k,d);
    n=c*n+s*cross(k,n)+(1.-c)*dot(k,n)*k;
  }
  float w=flex<0.?t:flex;
  p.xy+=motion.xy*w;
  p.z+=motion.z*w;
  p.xy+=motion.w*vec2(1.,.35)*w*w;
  return p;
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
void main(){
  N=normal;
  world=bend(position,N,int(data.x),tex.x,data.w,data.y>=10. && data.y!=15. && data.y!=16.,data.z);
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
  world=bend(position.xyz,n,int(data.x),1.,data.y,false,0.);
  gl_Position=project(world);
  gl_PointSize=max(1.2,pixels*position.w);
  colour=tint;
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
void main(){
  float t=uv.x,s=uv.y,u=abs(s),type=traits.x,h=traits.y;
  vec3 n=normalize(N);
  if(n.z<0.) n=-n;
  vec3 sun=normalize(vec3(slope,1.));
  vec2 q=vec2(t,s)+h*vec2(1.742,4.313);
  vec4 dyeNoise=texture(tissue,q*.56);
  vec4 fibre=texture(tissue,q*vec2(1.06,4.75));
  vec4 fine=texture(tissue,q*vec2(2.,1.3));
  float tooth=fine.b-.5;
  float mottle=dyeNoise.r-.5;
  float strand=fibre.g-.5;
  float micro=fine.a-.5;
  float shine=.06, transmission=.36, ambient=1.;
  vec3 c;
  if(type==0.){
    c=mix(dye,tip,t)*(.83+.27*(1.-u));
    shine=.12;
  } else if(type<10.){
    // Paired lateral veins leave the midrib, turning towards the leaf tip.
    float veinT=t+.011*mottle;
    float veinCount=type==4.?4.:type==3.?6.:type==2.?11.:9.;
    float v=veinT*veinCount-u*(1.17-.48*t)-.29*u*u+.135*sin(t*7.+h*6.)+.056*fibre.r;
    float secondary=abs(fract(v*4.+.38*abs(fract(v+.5)-.5)+.19*strand)-.5);
    float veins=abs(fract(v+.5)-.5);
    float rib=1.-smoothstep(.0,.031+.018*u,veins);
    float mid=exp(-u*51.);
    float side=sin(6.283*v);
    float hairs=sin(6.283*(v*4.+.16*mottle+.34*tooth));
    float pigment=.33+.47*t+.243*mottle+.052*side+.089*strand;
    if(type==1.) pigment+=.426*smoothstep(-.3,.7,cos(6.283*v+3.2*u))*sin(3.14*u)-.18*u;
    if(type==6.) pigment-=.24+.16*u;
    c=mix(dye,tip,clamp(pigment,0.,1.));
    c*=1.+.076*side+.033*hairs+.177*tooth+.31*micro;
    c+=tip*.078*(1.-smoothstep(.0,.12,secondary))*sin(3.14*u);
    vec3 pale=type==6.?vec3(.72,.86,.64):mix(tip,vec3(.91,.94,.53),.44);
    c=mix(c,pale,(type==6.?.87:type==4.?.16:.47)*max(mid,rib*(1.-u*.78)));
    if(type==3.){
      vec2 cell=q*vec2(13.,6.);
      vec2 grain=textureLod(tissue,(floor(cell)+.5)/512.,0.).ba;
      float spot=length(fract(cell)-.5-(grain-.5)*.45);
      c=mix(c,vec3(.93,.85,.62),.72*step(.29,grain.y)*(1.-smoothstep(.056,.121+grain.x*.063,spot)));
    }
    n.xy+=vec2(.037*side+.077*tooth,.17*sign(s)*exp(-u*11.)+.038*hairs+.065*strand);
    shine=type==4.?.044:.139;
    transmission=.24;
    ambient=.65+.35*smoothstep(0.,.33,t);
  } else {
    // Streaks share the petal UVs. Fine pores sit on top of the larger
    // uneven pigment washes and branching, translucent capillaries.
    float x=s*(1.-.28*t)+.032*mottle+.034*sin(s*4.+t*3.+h*11.);
    float line=abs(fract(7.9*x+.23*t+.018*tooth)-.5);
    float vein=1.-smoothstep(.0,.079,line);
    float lightness=.14+.73*t+.13*u+.13*(h-.5)+.213*mottle+.105*strand+.057*tooth;
    if(type==11.) lightness=.019+.803*t+.18*mottle+.117*strand+.064*u;
    if(type==12.) lightness=.17+.98*t+.19*mottle+.13*u;
    if(type==14.) lightness=.28+.45*t+.29*u+.31*mottle;
    if(type==15.) lightness=.18+.45*t+.46*pow(t,6.)+.12*mottle;
    if(type==18.) lightness=1.-.75*t+.08*strand;
    c=mix(dye,tip,clamp(lightness,0.,1.));
    float filaments=sin(129.*x+9.*t+6.*mottle+2.*strand);
    float split=abs(fract(x*26.+t+.41*mottle+.16*tooth)-.5);
    c*=1.+.135*strand+.154*tooth+.183*micro-.073*vein+.033*filaments;
    c+=tip*.124*(1.-smoothstep(.0,.12,split))*(1.-t*t);
    if(type==10.)c*=.73+.27*smoothstep(.06,.47,t);
    c+=.052*tip*pow(1.-u,13.);
    if(type==12. || type==15.) {
      vec2 cell=vec2(t*15.,s*7.)+h*22.;
      vec2 g=textureLod(tissue,(floor(cell)+.5)/512.,0.).ba;
      vec2 off=fract(cell)-.5-(g-.5)*.66;
      float spot=length(off*vec2(.65,1.));
      float marks=(1.-smoothstep(.03,.117+.111*g.x,spot))*step(.36,g.y);
      c=mix(c,vec3(.36,.027,.115),marks*(1.-smoothstep(.43,.81,t))*.92);
    }
    n.xy+=vec2(tooth*.05+.013*strand,.085*strand+.032*tooth+.027*micro);
    shine=type==14.?.28:type==10.?.046:.083;
    ambient=.48+.52*smoothstep(.02,.59,t);
    transmission=.49+.24*u;
  }
  n=normalize(n);
  float cosine=dot(n,sun);
  float key=sunlight(world,1.42+2.8*(1.-abs(cosine)))*canopy(world);
  float warm=clamp(.56+world.z*.00146,.19,1.);
  float wrap=clamp((cosine+.43)*.73,0.,1.);
  vec3 sky=mix(vec3(.272,.376,.451),vec3(.641,.609,.703),warm);
  vec3 bounce=sky*(.68+.17*n.y)*ambient;
  vec3 direct=vec3(1.,.91,.772)*(.735*wrap+.143+transmission*.28)*key;
  vec3 lit=c*(bounce+direct);
  vec3 halfLight=normalize(sun+vec3(0.,0.,1.));
  float spec=pow(max(dot(n,halfLight),0.),type==14.?62.:24.);
  lit+=vec3(1.,.955,.82)*shine*key*spec;
  lit+=c*transmission*key*pow(1.-abs(n.z),3.)*.46;
  lit+=vec3(.031,.049,.059)*pow(1.-n.z,3.);
  float fresnel=pow(1.-n.z,2.);
  vec3 rim=vec3(.78,.9,1.)*pow(max(0.,dot(n,normalize(vec3(.95,.35,.28)))),5.);
  lit+=rim*(.043+.19*fresnel)*warm;
  // Small beads of moisture gather on broad, waxy blades.
  if(type==1. || type==3. || type==6. || type==14. || type==12.){
    vec2 grid=q*vec2(9.,4.5);
    vec4 grain=textureLod(tissue,(floor(grid)+.5)/512.,0.);
    vec2 d=fract(grid)-.5-(grain.zw-.5)*.65;
    d.x*=.83;
    float size=.042+.107*grain.y;
    float rr=length(d)/size;
    if(rr<1.1 && grain.z>.82 && u<.93 && t>.17 && t<.83){
      float edge=smoothstep(.52,.96,rr);
      float glint=exp(-43.*pow(length(d/size+vec2(.35,.41)),2.));
      float caustic=exp(-8.*pow(length(d/size-vec2(.42,.42)),2.));
      vec3 drop=lit*(.77-.28*edge+.76*caustic)+vec3(.74,.87,.93)*(.08*edge+.91*glint+.16*caustic)*(.41+.59*key);
      lit=mix(lit,drop,1.-smoothstep(.86,1.1,rr));
    }
  }
  frag=vec4(lit,gl_FragCoord.z);
}`;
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
  float blur=smoothstep(.49,.81,min(a.a,soft.a+.03));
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
  c+=.136*light*light+vec3(.018,.033,.041)*blur;
  c*=1.06-.44*dot(uv-.5,uv-.5);
  vec3 shoulder=max(c-.78,vec3(0.));
  c=min(c,vec3(.78))+.235*(1.-exp(-shoulder*4.4));
  c+=.019*(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5);
  frag=vec4(c,1.);
}`;
  return {surface,material,grains,seed,depth,screen,optics};
})();
