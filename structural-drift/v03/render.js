export const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec4 aColor;
layout(location=2) in vec3 aScale;
layout(location=3) in vec4 aQuat;
uniform vec3 uEye,uRight,uUp,uForward;
uniform vec2 uResolution;
uniform float uFov,uTime,uSeed,uGrid,uSpread,uCohesion,uMemory,uRotation,uScale,uStretch,uLift,uEcho,uChaos,uSize,uOpacity,uMode,uOriginal,uPulse,uCoverage,uLayer,uCount,uSmear;
out vec2 vLocal;out vec4 vColor;
vec2 fieldWarp(vec2 p,vec3 h,float t){
 float k=.36+.8*uChaos;float phase=t*.18+uSeed*.013;
 vec2 a=vec2(sin(p.y*6.283+phase+1.3*sin(p.x*12.566-phase*.7)),sin(p.x*6.283-phase*.8+1.1*cos(p.y*12.566+phase*.4)));
 vec2 b=vec2(sin(p.y*18.849+phase*.8),cos(p.x*18.849-phase*.6));
 float mixMode=.5+.5*sin(t*.047+uSeed*.011);
 if(uMode>.5&&uMode<1.5){a=vec2(sin(p.y*12.566+phase),.28*cos(p.x*6.283-phase));}
 else if(uMode>1.5&&uMode<2.5){vec2 q=vec2(sin(p.x*6.283),cos(p.y*6.283));a=vec2(-q.y,q.x)*(.5+.5*sin(dot(q,q)*8.+phase));}
 else if(uMode>2.5&&uMode<3.5){a=vec2(sin(p.x*12.566+p.y*6.283+phase),cos(p.y*12.566-p.x*6.283-phase));}
 else if(uMode>3.5){a=mix(a,b,.7);}
 else a=mix(a,vec2(sin(p.y*12.566+phase),cos(p.x*6.283+phase)),mixMode*.6);
 return p+(.035+.085*uSpread)*k*(a*uCohesion+b*.24)+.025*uChaos*vec2(sin(t*(.35+h.x)+h.z*25.),cos(t*(.28+h.y)+h.x*24.));
}
vec3 sdhash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.xxy+p.yzz)*p.zyx);}
vec3 sdrot(vec3 p,vec3 axis,float a){float s=sin(a),c=cos(a);return p*c+cross(axis,p)*s+axis*dot(axis,p)*(1.-c);}
vec3 sdquat(vec3 p,vec4 q){return p+2.*cross(q.xyz,cross(q.xyz,p)+q.w*p);}
float sdnoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(sdhash(i).x,sdhash(i+vec3(1,0,0)).x,f.x),mix(sdhash(i+vec3(0,1,0)).x,sdhash(i+vec3(1,1,0)).x,f.x),f.y),mix(mix(sdhash(i+vec3(0,0,1)).x,sdhash(i+vec3(1,0,1)).x,f.x),mix(sdhash(i+vec3(0,1,1)).x,sdhash(i+vec3(1,1,1)).x,f.x),f.y),f.z);}
vec3 trajectory(vec3 h,vec3 pivot,float t){
 float tau=6.2831853;float family=floor(h.x*11.),f=family/11.;
 float rate=.22+1.2*h.y;float k=t*rate*.15+h.z*tau;
 float wander=sdnoise(vec3(f*9.,h.z*4.,t*.16)),pulse=pow(.5+.5*sin(t*.36+h.y*23.+sin(t*.13+f*6.)),3.);
 float theta=k+2.2*sdnoise(vec3(h.xy*7.,t*.09));
 float r=.4+.86*h.z+.36*sin(k*1.7+f*tau);
 vec3 ribbon=vec3(cos(theta)*r,sin(theta*2.3+f*tau)*(.3+.45*h.y),sin(theta)*r);
 vec3 cloud=vec3(sin(k*.77+h.x*21.),sin(k*.91+h.y*18.),cos(k*1.21+h.z*19.));
 vec3 plume=vec3(sin(theta*1.7+f*8.)*(.2+.85*h.z),(.5-h.y)*1.85+sin(k*.65)*.35,cos(theta*1.2)*(.35+.9*h.x));
 vec3 flock=vec3(cos(t*.22+f*tau),.6*sin(t*.18+f*14.),sin(t*.22+f*tau))*.85+cloud*(.13+.55*h.z);
 float m=smoothstep(.19,.79,.5+.5*sin(t*.075+h.x*3.+sin(t*.035)));
 float n=smoothstep(.12,.87,.5+.5*cos(t*.057+h.z*6.));
 vec3 path=mix(mix(ribbon,plume,m),flock,n);
 if(uMode>.5&&uMode<1.5)path=ribbon;
 else if(uMode>1.5&&uMode<2.5)path=plume;
 else if(uMode>2.5&&uMode<3.5)path=flock;
 else if(uMode>3.5)path=cloud;
 vec3 turbulent=vec3(sin(k*1.8+sin(k*.52+h.x*17.)),cos(k*1.47+sin(k*.66+h.y*12.)),sin(k*1.17+cos(k*.72+h.z*13.)));
 vec3 d=mix(cloud,path,uCohesion)+uChaos*(.16+.56*pulse)*turbulent;
 d+=uChaos*(wander-.5)*vec3(sin(f*19.+t*.3),cos(f*13.+t*.24),sin(f*8.+t*.17));
 d.y+=uLift*(.25+h.z*.8);return pivot*uMemory+d*uSpread;
}
void main(){
 vec3 p=aPosition;
 if(uOriginal<.5){
  float id=float(gl_InstanceID);
  vec3 h=sdhash(vec3(id*.013+uSeed*.019,id*.027+43.7,id*.041+11.3));
  float t=uTime-(h.z<.18?uEcho*4.:0.);
  // Low-discrepancy full-frame placement; preserve each captured record as a tiny moving mark.
  vec2 uv=fract(vec2(id*.754877666,id*.569840296)+vec2(uSeed*.017,uSeed*.031)+h.xy*.001);
  vec2 source=fract(vec2(p.x,p.y)*.40+.5+vec2(p.z*.16,-p.z*.13));
  float micro=1./max(16.,uGrid);
  vec2 anchor=floor(source/micro)*micro;
  uv=fract(uv+uMemory*(anchor-.5)+vec2(uEye.x*.033,uEye.y*.033));
  // Each Gaussian gets its own velocity, pulse frequency and path; toroidal wrap keeps edges occupied.
  vec2 independent=vec2(h.x-.5,h.y-.5)*(t*.014+.017*sin(t*.37+h.z*17.));
  vec2 q=fieldWarp(uv,h,t)+independent+vec2(0.,uLift*t*.009);
  q=fract(q+vec2(uLayer*.21,uLayer*.17));
  float burst=pow(.5+.5*sin(t*(.15+.92*h.y)+h.z*33.+sin(t*.11+h.x*8.)),3.);
  float beat=.5+.5*sin(t*(.3+.61*h.x)+h.y*24.);
  float grow=mix(1.,.32+2.25*burst+.55*beat,uPulse);
  float variation=mix(1.,.45+1.15*h.z,uScale);
  float area=max(1.,uResolution.x*uResolution.y);
  float pitch=sqrt(area/max(1.,uCount));
  float sourceSize=clamp(pow(max(1e-12,aScale.x*aScale.y*aScale.z),.3333333)*120.,.30,1.7);
  float base=max(.32,pitch*.42)*uSize*sourceSize*variation*grow;
  float stretch=1.+uStretch*(.15+1.85*beat)+uSmear*(.15+2.8*burst);
  float orient=h.x*6.283+uRotation*(t*(.11+.23*h.y)+2.1*sin(t*.31+h.z*16.));
  vec2 e1=vec2(cos(orient),sin(orient)),e2=vec2(-e1.y,e1.x);
  // Underlay is a lower-detail copy of the same colour-bearing source records.
  float coverage=mix(1.,2.65+1.5*uCoverage,uLayer);
  vec2 sig=clamp(vec2(base*sqrt(stretch),base/sqrt(stretch))*coverage,vec2(.24),vec2(24.));
  vec2 corner=vec2((gl_VertexID&1)==0?-1.:1.,(gl_VertexID&2)==0?-1.:1.);
  vec2 pos=q*uResolution+e1*corner.x*3.*sig.x+e2*corner.y*3.*sig.y;
  gl_Position=vec4(pos*2./uResolution-1.,0.,1.);
  vLocal=corner*3.;
  vColor=vec4(aColor.rgb,clamp(aColor.a*uOpacity*mix(.74,.14*uCoverage,uLayer),.025,.95));
  return;
 }
 float grid=max(1.,uGrid),stepSize=2.24/grid;
 vec3 cell=floor((p+1.12)/stepSize),pivot=(cell+.5)*stepSize-1.12;
 vec3 h=sdhash(cell+vec3(uSeed*.017,uSeed*.037,uSeed*.071));
 vec3 idh=sdhash(p*1273.7+vec3(uSeed*.03,19.7,41.3));
 vec3 axis=normalize(h-.5+vec3(.0001,.0002,.0003));
 float t=uTime;float phi=uRotation*(sin(t*(.21+.43*h.y)+h.x*6.28)*2.6+cos(t*.18+h.z*9.)*.6);
 float scale=mix(1.,.48+1.1*h.z+.24*sin(t*.4+h.y*8.),uScale);
 float st=1.+uStretch*(.25+.75*pow(.5+.5*sin(t*.29+h.x*8.),2.))*1.8;
 vec3 deform=vec3(st,1./sqrt(st),1./sqrt(st))*scale;
 vec3 relative=(p-pivot)*deform;
 vec3 center=trajectory(h,pivot,t)+sdrot(relative,axis,phi);
 float detail=uChaos*stepSize*.65;center+=detail*vec3(sin(t*(.5+idh.x)+idh.y*21.),sin(t*(.34+idh.y)+idh.z*23.),cos(t*(.4+idh.z)+idh.x*24.));
 if(uEcho>.001&&idh.z<.18){vec3 prev=trajectory(h,pivot,t-2.5-uEcho*5.);center=mix(center,prev+sdrot(relative,axis,phi),uEcho*.82);}
 if(uOriginal>.5){center=p;phi=0.;deform=vec3(1.);}
 vec3 d=center-uEye;vec3 view=vec3(dot(d,uRight),dot(d,uUp),dot(d,uForward));
 if(view.z<.025){gl_Position=vec4(2.,2.,2.,1.);vColor=vec4(0.);vLocal=vec2(0.);return;}
 float focal=.5*uResolution.y/tan(uFov*.5),iz=1./view.z;
 // Project all three oriented covariance axes through the perspective Jacobian.
 vec3 ss=min(aScale*uSize,vec3(.055));vec4 q=normalize(aQuat);
 vec3 ax=sdrot(sdquat(vec3(ss.x,0,0),q)*deform,axis,phi);
 vec3 ay=sdrot(sdquat(vec3(0,ss.y,0),q)*deform,axis,phi);
 vec3 az=sdrot(sdquat(vec3(0,0,ss.z),q)*deform,axis,phi);
 vec3 x=vec3(dot(ax,uRight),dot(ay,uRight),dot(az,uRight));
 vec3 y=vec3(dot(ax,uUp),dot(ay,uUp),dot(az,uUp));
 vec3 z=vec3(dot(ax,uForward),dot(ay,uForward),dot(az,uForward));
 vec3 jx=focal*iz*(x-view.x*iz*z),jy=focal*iz*(y-view.y*iz*z);
 float a=dot(jx,jx)+.16,b=dot(jx,jy),c=dot(jy,jy)+.16;
 float mid=(a+c)*.5,disc=sqrt(max(0.,(a-c)*(a-c)*.25+b*b));
 float l1=max(.16,mid+disc),l2=max(.16,mid-disc);
 vec2 e1=abs(b)>1e-5?normalize(vec2(b,l1-a)):(a>=c?vec2(1,0):vec2(0,1)),e2=vec2(-e1.y,e1.x);
 vec2 corner=vec2((gl_VertexID&1)==0?-1.:1.,(gl_VertexID&2)==0?-1.:1.);
 vec2 extent=e1*corner.x*min(90.,3.*sqrt(l1))+e2*corner.y*min(90.,3.*sqrt(l2));
 vec2 pixel=view.xy*focal*iz+extent;
 gl_Position=vec4(pixel*2./uResolution,0.,1.);
 vLocal=corner*3.;vColor=vec4(aColor.rgb,aColor.a*uOpacity);
}
`;
export const fragment=`#version 300 es
precision highp float;
in vec2 vLocal;in vec4 vColor;out vec4 outColor;
void main(){float d=dot(vLocal,vLocal);if(d>9.)discard;float a=vColor.a*exp(-.5*d);if(a<.004)discard;outColor=vec4(vColor.rgb,clamp(a,0.,.98));}
`;
export const baseVertex="#version 300 es\nprecision highp float;\nout vec2 uv;\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}";
export const baseFragment="#version 300 es\nprecision highp float;\nin vec2 uv;out vec4 color;\nuniform sampler2D uPalette;\nuniform float uTime,uSeed,uChaos,uCoverage,uCohesion;\nvoid main(){\n float t=uTime*.065+uSeed*.013;\n vec2 p=uv;\n vec2 warp=vec2(sin(p.y*8.+t+1.6*cos(p.x*5.-t*.7)),cos(p.x*7.-t*.8+1.3*sin(p.y*7.+t*.5)));\n vec2 q=.5+.43*sin(6.283*(p*.72+warp*.095*(.55+uChaos))+vec2(t*.35,-t*.28));\n vec3 c=texture(uPalette,q).rgb;\n vec3 c2=texture(uPalette,.5+.44*sin(q.yx*4.4+vec2(t*.2,2.1))).rgb;\n float vein=.5+.5*sin(17.*p.y+12.*warp.x+t);\n c=mix(c,c2,.18+.2*vein);\n c=mix(c,vec3(dot(c,vec3(.2126,.7152,.0722))),.08);\n color=vec4(max(vec3(.075),c*(.82+.18*uCoverage)),1.);\n}";
