export const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec4 aColor;
layout(location=2) in vec3 aScale;
layout(location=3) in vec4 aQuat;
layout(location=4) in vec4 aGroup;
layout(location=5) in vec2 aGroupInfo;
uniform vec3 uEye,uRight,uUp,uForward;
uniform vec2 uResolution,uViewCenter,uPermutation;
uniform float uFov,uTime,uSeed,uGrid,uSpread,uCohesion,uMemory,uRotation,uScale,uStretch,uLift,uEcho,uChaos,uSize,uOpacity,uMode,uOriginal,uPulse,uCoverage,uLayer,uCount,uSmear,uGroupCount,uFill,uSharpness,uViewZoom,uRandomness,uExtremes,uRegions;
out vec2 vLocal;out vec4 vColor;out float vShape;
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
 vShape=0.;vec3 p=aPosition;
 if(uOriginal<.5){
  float id=aGroupInfo.x,n=max(1.,aGroupInfo.y);
  vec3 h=sdhash(vec3(id*.013+uSeed*.019,id*.027+43.7,id*.041+11.3));
  vec3 h2=sdhash(vec3(id*.041+19.,id*.009+uSeed*.023,73.));
  float t=uTime-(h.z<.18?uEcho*4.:0.);
  float aspect=uResolution.x/uResolution.y;
  float tilesX=max(1.,ceil(sqrt(max(1.,uGroupCount/4.)*aspect)));
  float tilesY=max(1.,ceil(uGroupCount/(4.*tilesX)));
  vec2 lattice=vec2(tilesX,tilesY);
  uint total=uint(max(1.,uGroupCount));
  float slot=float((uint(id)*uint(uPermutation.x)+uint(uPermutation.y))%total);
  float tile=mod(slot,tilesX*tilesY),layer=floor(slot/(tilesX*tilesY));
  vec2 offset=vec2(mod(layer,2.)*.5,floor(layer/2.)*.5)-.25;
  vec2 uv=(vec2(mod(tile,tilesX),floor(tile/tilesX))+.5+offset)/lattice;
  float tau=6.2831853,phase=t*.16+uSeed*.017;
  float epoch=t/(4.5+19.*h.y)+h2.x*23.;
  float tick=floor(epoch),et=fract(epoch);et=et*et*(3.-2.*et);
  vec3 ra=sdhash(vec3(id*.031+uSeed*.014,tick+7.,h2.z*41.));
  vec3 rb=sdhash(vec3(id*.031+uSeed*.014,tick+8.,h2.z*41.));
  vec3 drift=mix(ra,rb,et)-.5;
  vec2 regionUV=uv*4.2+vec2(t*.021,-t*.017);
  vec2 regional=vec2(sdnoise(vec3(regionUV,t*.043+uSeed*.01)),sdnoise(vec3(regionUV+vec2(19.4,7.3),t*.037+11.)))-.5;
  float regionalPulse=sdnoise(vec3(uv*3.7,t*.065+uSeed*.017));
  vec2 warp=vec2(sin(uv.y*tau+phase+1.3*sin(uv.x*tau*2.-phase*.7)),sin(uv.x*tau-phase*.8+1.1*cos(uv.y*tau*2.+phase*.4)));
  vec2 ribbons=vec2(sin(uv.y*tau*2.+phase),.45*cos(uv.x*tau-phase));
  vec2 bloom=vec2(sin(uv.x*tau)*cos(uv.y*tau+phase),sin(uv.y*tau)*cos(uv.x*tau-phase));
  vec2 swarms=vec2(sin((uv.x+uv.y)*tau*2.+phase),cos((uv.y-uv.x)*tau*2.-phase));
  if(uMode>.5&&uMode<1.5)warp=ribbons;
  else if(uMode>1.5&&uMode<2.5)warp=bloom;
  else if(uMode>2.5&&uMode<3.5)warp=swarms;
  else if(uMode>3.5)warp=mix(warp,swarms,.7);
  else warp=mix(mix(warp,ribbons,.5+.5*sin(t*.049)),bloom,.35+.35*cos(t*.073));
  float pulse=pow(.5+.5*sin(t*(.11+.62*h.y)+h.z*31.+sin(t*.071+h.x*9.)),3.);
  float beat=.5+.5*sin(t*(.17+.51*h2.x)+h2.y*21.);
  float pitch=min(uResolution.x/tilesX,uResolution.y/tilesY);
  vec2 edge=sin(uv*3.14159265);
  vec2 jitter=vec2(sin(t*(.13+.45*h.x)+h.z*23.),cos(t*(.11+.40*h.y)+h2.x*29.));
  // Shared large currents, bounded edge motion, independent fragment wandering.
  vec2 q=uv+warp*edge*(.008+.037*uSpread)*uCohesion;
  q+=jitter*(.18+.42*uChaos)*pitch/uResolution;
  q+=vec2((h.x-.5)*.7,(h.y-.5)*.7)/lattice;
  q+=uMemory*aGroup.xy*.065+vec2(0.,uLift*.05)*edge;
  q+=edge*regional*uRegions*.14;
  q+=drift.xy*uRandomness*(.009+.035*regionalPulse)*edge;
  q+=vec2(sin(t*.19+h.z*17.),cos(t*.23+h.x*13.))*uRandomness*pitch/uResolution*.65;
  // The same transform is applied to every original Gaussian in a source fragment.
  // Mostly small fragments, with a minority of clearly defined larger accents.
  float sizeClass=h2.z<.70?mix(.62,.98,h2.x):(h2.z<.92?mix(1.04,1.48,h2.x):mix(1.6,2.12,h2.x));
  float range=mix(1.,sizeClass,uScale);
  float growth=mix(1.,.72+.64*pulse+.20*beat,uPulse);
  float life=t/(8.+24.*h2.y)+h.x*19.;float lifeIndex=floor(life),lifePhase=fract(life);
  vec3 event=sdhash(vec3(id*.071+uSeed*.021,lifeIndex+31.,h.y*79.));
  float envelope=pow(max(0.,sin(lifePhase*3.14159265)),4.);
  float giant=step(.975,event.x)*envelope;
  float tiny=step(event.x,.10)*envelope;
  float extreme=exp(uExtremes*(giant*mix(1.45,2.05,event.y)-tiny*1.65));
  growth*=extreme*exp(drift.z*uRandomness*.42+(regionalPulse-.5)*uRegions*.35);
  float depth=mix(.8,1.2,h2.y);
  float radiusPx=max(.8,pitch*(.92+1.8*uCoverage)*uFill*uSize*range*growth*depth);
  vec3 axis=normalize(h2-.5+vec3(.001,.002,.003));
  float theta=uRotation*((h.x-.5)*tau+1.35*sin(t*(.10+.24*h.y)+h2.z*17.))+drift.z*uRandomness*.8;
  float bend=1.+uStretch*(.12+.8*beat)+uSmear*.65*pulse*step(.82,h2.x);
  vec3 stretch=vec3(sqrt(bend),1./sqrt(bend),1.);
  float factor=radiusPx/aGroup.w;
  vec3 local=sdrot((p-aGroup.xyz)*factor,axis,theta)*stretch;
  vec4 quat=normalize(aQuat);
  vec3 ss=min(aScale,vec3(aGroup.w*.75))*factor;
  vec3 ax=sdrot(sdquat(vec3(ss.x,0,0),quat),axis,theta)*stretch;
  vec3 ay=sdrot(sdquat(vec3(0,ss.y,0),quat),axis,theta)*stretch;
  vec3 az=sdrot(sdquat(vec3(0,0,ss.z),quat),axis,theta)*stretch;
  // Preserve measured covariance axes and local arrangement; only modest density support.
  vec3 xx=vec3(ax.x,ay.x,az.x),yy=vec3(ax.y,ay.y,az.y);
  float support=clamp(radiusPx/sqrt(n)*mix(.23,.075,uSharpness),.21,1.65);
  // Tighten covariance rather than smoothing over the fragment's local details.
  float crisp=mix(1.,.67,uSharpness);xx*=crisp;yy*=crisp;
  float aa=dot(xx,xx)+support*support,bb=dot(xx,yy),cc=dot(yy,yy)+support*support;
  float mid=(aa+cc)*.5,disc=sqrt(max(0.,(aa-cc)*(aa-cc)*.25+bb*bb));
  float l1=max(.06,mid+disc),l2=max(.06,mid-disc);
  vec2 e1=abs(bb)>1e-5?normalize(vec2(bb,l1-aa)):(aa>=cc?vec2(1,0):vec2(0,1)),e2=vec2(-e1.y,e1.x);
  vec2 corner=vec2((gl_VertexID&1)==0?-1.:1.,(gl_VertexID&2)==0?-1.:1.);
  vec2 pos=q*uResolution+local.xy+e1*corner.x*min(54.,3.*sqrt(l1))+e2*corner.y*min(54.,3.*sqrt(l2));
  gl_Position=vec4((pos/uResolution-uViewCenter)*2.*uViewZoom,0.,1.);
  vLocal=corner*3.;
  vShape=uSharpness;vColor=vec4(aColor.rgb,clamp(aColor.a*uOpacity,.002,.98));return;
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
in vec2 vLocal;in vec4 vColor;in float vShape;out vec4 outColor;
void main(){float d=dot(vLocal,vLocal);if(d>9.)discard;float g=exp(-.5*d);float a=vColor.a*mix(g,pow(g,1.22),vShape);if(a<.008)discard;outColor=vec4(vColor.rgb,clamp(a,0.,.98));}
`;
