export const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec4 aColor;
layout(location=2) in vec3 aScale;
layout(location=3) in vec4 aQuat;
layout(location=4) in vec4 aGroup;
layout(location=5) in vec2 aGroupInfo;
layout(location=6) in vec4 aPatchLocal;
layout(location=7) in vec4 aPatchQuat;
layout(location=8) in float aMaterialWeight;
layout(location=9) in float aSourceId;
layout(location=10) in float aMacro;
uniform vec3 uEye,uRight,uUp,uForward;
uniform vec2 uResolution,uViewCenter,uPermutation;
uniform float uFov,uTime,uSeed,uGrid,uSpread,uCohesion,uMemory,uRotation,uScale,uStretch,uLift,uEcho,uChaos,uSize,uOpacity,uCompositionFamily,uFamilyStrength,uBrushScale,uSweepStrength,uExcavationDepth,uAnchorPresence,uMaterialVariance,uColourSeparation,uRegionalContrast,uQuietRegions,uPainterlyFlow,uColourCohesion,uEdgeDissolve,uOpacityHierarchy,uFieldFill,uHeroOpacity,uMediumOpacity,uFineOpacity,uMode,uOriginal,uPulse,uCoverage,uLayer,uCount,uSmear,uGroupCount,uFill,uSharpness,uViewZoom,uRandomness,uExtremes,uRegions,uRegionalScale,uMotionDiversity,uCompositionVariation,uScaleRange,uMorph,uLayoutStrength,uFeatureScale,uMacroContrast,uDirection,uScaleFamily,uDensityFamily,uMotionFamily,uNegativeSpace,uAnchorCount,uTerritorySplit,uCompositionBias,uWorld,uMaterialVisibility,uHeroScale,uIntactScale,uWorldContrast,uCoveragePass,uCoverageCount,uCoverageTone,uCoverageGroups,uExplore,uOrbitYaw,uOrbitPitch,uOrbitDistance,uSpatialDepth,uSeedStyle,uHierarchy,uStructure,uAbstraction,uStyle,uMutation,uArchitecture,uDetailClarity,uBlurAmount,uBlurVariation,uHeroBlur,uDebrisBlur,uBlurShield,uClarityBias,uSourceTotal,uOriginalSource,uFootprint,uSplatLimit,uStreakControl,uDensitySupport,uPointVariation,uMacroScale,uMacroCount;
uniform vec2 uOrbitPan;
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
vec3 orbitRotate(vec3 p){
 float cy=cos(uOrbitYaw),sy=sin(uOrbitYaw),cp=cos(uOrbitPitch),sp=sin(uOrbitPitch);
 vec3 q=vec3(cy*p.x+sy*p.z,p.y,-sy*p.x+cy*p.z);
 return vec3(q.x,cp*q.y-sp*q.z,sp*q.y+cp*q.z);
}
vec2 orbitJacobian(vec3 a,vec3 v,float focal,float d){
 vec3 r=orbitRotate(a);return focal*(r.xy/d+v.xy*r.z/(d*d));
}
vec2 projectMaterial(vec2 center,vec3 local,float depth,inout vec3 ax,inout vec3 ay,inout vec3 az){
 if(uExplore<.5)return center+local.xy;
 float h=uResolution.y;
 vec3 v=orbitRotate(vec3(center-.5*uResolution,depth*h)+local);
 float cameraDistance=max(.7,uOrbitDistance)*h;
 float d=cameraDistance-v.z;
 if(d<h*.07){ax=ay=az=vec3(0.);return vec2(-1000000.);}
 float focal=2.6*h;
 ax=vec3(orbitJacobian(ax,v,focal,d),0.);
 ay=vec3(orbitJacobian(ay,v,focal,d),0.);
 az=vec3(orbitJacobian(az,v,focal,d),0.);
 return .5*uResolution+v.xy*focal/d+uOrbitPan*uResolution;
}
// Seed-stable, fragment-local softness; no post-process blur and no per-frame random flicker.
float sdLocalSoftness(float key,float hero,float preserved){
 float level=uBlurAmount*mix(uDebrisBlur,uHeroBlur,hero);
 float spread=mix(1.,.10+1.90*key,uBlurVariation);
 float shield=1.-uBlurShield*preserved*.94;
 return clamp(level*spread*shield,0.,1.);
}
// Limit individual projected Gaussian eigenaxes independently. A long splat can be shortened
// without collapsing the perpendicular axis or moving its centre. All values are in screen pixels.
mat2 sdKernel(vec3 vx,vec3 vy,float softness,float support,float protect){
 float magnify=uFootprint*mix(.68,1.75,softness);
 vx*=magnify;vy*=magnify;
 float aa=dot(vx,vx)+support*support,bb=dot(vx,vy),cc=dot(vy,vy)+support*support;
 float mid=.5*(aa+cc),disc=sqrt(max(0.,.25*(aa-cc)*(aa-cc)+bb*bb));
 float major=max(.0001,mid+disc),minor=max(.0001,mid-disc);
 float extent=mix(5.,100.,uSplatLimit)*max(.5,uResolution.y/1080.)*mix(1.,.65,protect);
 float bound=extent*extent/9.;
 float ratio=mix(28.,2.5,uStreakControl);
 float newMinor=min(minor,bound),newMajor=min(major,min(bound,newMinor*ratio*ratio));
 float k=(newMajor-newMinor)/max(.00001,major-minor);
 float a=newMinor+k*(aa-minor),b=k*bb,c=newMinor+k*(cc-minor);
 if(disc<.00001){a=newMinor;b=0.;c=newMinor;}
 float root=sqrt(max(.000001,a*c-b*b)),denom=sqrt(max(.000001,a+c+2.*root));
 return mat2(vec2(a+root,b)/denom,vec2(b,c+root)/denom);
}
float sdPointKey(float groupKey){
 float localKey=sdhash(aPosition*137.31+vec3(aSourceId*7.7,uSeed*.013,19.3)).z;
 return mix(groupKey,localKey,uPointVariation);
}

// Continuous seed-stable art direction in composition space, shared by every material pass.
// x: structural density, y: directional erosion, z: chromatic territory.
float sdArtFamily(){return uCompositionFamily>.5?uCompositionFamily:1.+floor(sdhash(vec3(uSeed*.071,37.,91.)).x*6.);}
float sdHeroMask(vec2 uv){
 float family=sdArtFamily(),world=uWorld,phase=sdhash(vec3(uSeed*.019,17.,91.)).x*6.2831853;
 float aspect=uResolution.x/uResolution.y;
 vec2 p=(uv-.5)*vec2(aspect,1.);
 vec2 c0=vec2(.08*cos(phase),.06*sin(phase*1.3));
 vec2 c1=vec2(.23*cos(phase+2.1),.18*sin(phase+2.1));
 vec2 c2=vec2(.21*cos(phase+4.2),.17*sin(phase+4.2));
 float e0=1.-smoothstep(.72,1.22,length((p-c0)/vec2(.31,.34)));
 float e1=1.-smoothstep(.70,1.24,length((p-c1)/vec2(.25,.29)));
 float e2=1.-smoothstep(.70,1.26,length((p-c2)/vec2(.22,.27)));
 float slab=1.-smoothstep(.045,.15,abs(p.y-(.11*sin(p.x*3.7+phase)+.035*p.x)));
 float diagonal=1.-smoothstep(.055,.17,abs(p.y-(.46*p.x+.055*sin(p.x*4.2+phase))));
 float islands=max(e0,max(e1*.86,e2*.72));
 float hero=islands;
 if(world>23.5&&world<24.5){
  vec2 a0=(vec2(.44+.07*sin(phase),.48+.05*cos(phase*1.3))-.5)*vec2(aspect,1.);
  vec2 a1=(vec2(.73+.05*cos(phase+1.2),.28+.06*sin(phase+1.2))-.5)*vec2(aspect,1.);
  vec2 a2=(vec2(.23+.05*sin(phase+2.4),.72+.05*cos(phase+2.4))-.5)*vec2(aspect,1.);
  float m0=1.-smoothstep(.72,1.22,length((p-a0)/vec2(.31,.34)));
  float m1=1.-smoothstep(.70,1.24,length((p-a1)/vec2(.25,.29)));
  float m2=1.-smoothstep(.70,1.26,length((p-a2)/vec2(.22,.27)));
  hero=max(m0,max(m1*.86,m2*.72));
 }else if(world>24.5&&world<25.5){
  vec2 a0=(vec2(.28,.64)-.5)*vec2(aspect,1.);
  vec2 a1=(vec2(.72,.36)-.5)*vec2(aspect,1.);
  float left=1.-smoothstep(.68,1.22,length((p-a0)/vec2(.30,.35)));
  float right=1.-smoothstep(.68,1.22,length((p-a1)/vec2(.30,.35)));
  float fault=1.-smoothstep(.04,.16,abs(p.y-(.20*sin(p.x*4.8+phase)+.04*p.x)));
  hero=max(max(left,right),fault*.42);
 }else if(world>25.5&&world<26.5){
  float columns=1.-smoothstep(.08,.19,abs(abs(p.x)-aspect*.28));
  float vertical=1.-smoothstep(.42,.68,abs(p.y));
  hero=columns*vertical;
 }else if(world>26.5&&world<27.5){
  vec2 a0=(vec2(.25,.45)-.5)*vec2(aspect,1.);
  vec2 a1=(vec2(.70,.28)-.5)*vec2(aspect,1.);
  vec2 a2=(vec2(.64,.76)-.5)*vec2(aspect,1.);
  float t0=1.-smoothstep(.68,1.2,length((p-a0)/vec2(.28,.32)));
  float t1=1.-smoothstep(.68,1.2,length((p-a1)/vec2(.27,.30)));
  float t2=1.-smoothstep(.68,1.2,length((p-a2)/vec2(.25,.29)));
  hero=max(t0,max(t1,t2));
 }else if(world>27.5&&world<28.5){
  hero=max(slab*.96,islands*.34);
 }else if(world>28.5&&world<29.5){
  vec2 a0=(vec2(.22,.30)-.5)*vec2(aspect,1.);
  vec2 a1=(vec2(.72,.25)-.5)*vec2(aspect,1.);
  vec2 a2=(vec2(.30,.73)-.5)*vec2(aspect,1.);
  vec2 a3=(vec2(.74,.70)-.5)*vec2(aspect,1.);
  float i0=1.-smoothstep(.66,1.18,length((p-a0)/vec2(.25,.29)));
  float i1=1.-smoothstep(.66,1.18,length((p-a1)/vec2(.25,.29)));
  float i2=1.-smoothstep(.66,1.18,length((p-a2)/vec2(.25,.29)));
  float i3=1.-smoothstep(.66,1.18,length((p-a3)/vec2(.25,.29)));
  hero=max(max(i0,i1),max(i2,i3));
 }else if(world>29.5&&world<30.5){
 vec2 c=(vec2(.36+.08*sin(phase),.54+.06*cos(phase*1.3))-.5)*vec2(aspect,1.);
 vec2 r=mat2(cos(phase*.18),sin(phase*.18),-sin(phase*.18),cos(phase*.18))*(p-c);
 float slab=1.-smoothstep(.78,1.08,max(abs(r.x)/.38,abs(r.y)/.49)+.035*sin(r.x*17.+phase)*sin(r.y*12.-phase));
 vec2 hole=(vec2(.47+.06*cos(phase+1.),.51+.04*sin(phase+1.))-.5)*vec2(aspect,1.);
 float cut=1.-smoothstep(.02,.15,length((p-hole)/vec2(.11,.14)));
 vec2 satellite=(vec2(.73+.04*cos(phase+2.),.30+.05*sin(phase+2.))-.5)*vec2(aspect,1.);
 float chip=1.-smoothstep(.68,1.15,length((p-satellite)/vec2(.13,.16)));
 hero=max(slab*(1.-cut*.88),chip*.38);
}else if(world>30.5&&world<31.5){
 vec2 a0=(vec2(.29,.64)-.5)*vec2(aspect,1.),a1=(vec2(.72,.36)-.5)*vec2(aspect,1.);
 mat2 rm=mat2(cos(.22),sin(.22),-sin(.22),cos(.22));
 vec2 p0=rm*(p-a0),p1=rm*(p-a1);
 float left=1.-smoothstep(.76,1.12,max(abs(p0.x)/.34,abs(p0.y)/.38));
 float right=1.-smoothstep(.76,1.12,max(abs(p1.x)/.32,abs(p1.y)/.36));
 float fault=1.-smoothstep(.018,.085,abs(p.y-(.38*p.x+.035*sin(p.x*7.+phase))));
 hero=max(left,right)*(1.-fault*.86);
}else if(world>31.5&&world<32.5){
 float c0=1.-smoothstep(.74,1.12,max(abs(p.x+aspect*.27)/.105,abs(p.y-.02)/.52));
 float c1=1.-smoothstep(.74,1.12,max(abs(p.x)/.10,abs(p.y+.04)/.42));
 float c2=1.-smoothstep(.74,1.12,max(abs(p.x-aspect*.27)/.105,abs(p.y-.08)/.48));
 hero=max(c0,max(c1*.86,c2*.72));
}else if(world>32.5&&world<33.5){
 float b0=1.-smoothstep(.045,.13,abs(p.y-(.12+.12*sin(p.x*2.6+phase))));
 float b1=1.-smoothstep(.05,.14,abs(p.y-(-.22+.08*sin(p.x*3.2-phase*1.2))));
 float gap=1.-smoothstep(.018,.07,abs(p.x-(.10*sin(p.y*5.+phase))));
 hero=max(b0*.96,b1*.72)*(1.-gap*.72);
}else if(world>33.5&&world<34.5){
 vec2 q=(p-vec2(.02,-.02))/vec2(.58,.44);
 float angle=atan(q.y,q.x),rad=length(q);
 float arc=1.-smoothstep(.055,.14,abs(rad-(.58+.075*sin(angle*2.+phase))));
 float opening=smoothstep(-.55,.05,cos(angle+phase*.28));
 hero=arc*opening;
}else if(world>34.5&&world<35.5){
 vec2 a0=(vec2(.25,.32)-.5)*vec2(aspect,1.),a1=(vec2(.72,.28)-.5)*vec2(aspect,1.),a2=(vec2(.48,.74)-.5)*vec2(aspect,1.);
 float i0=1.-smoothstep(.70,1.18,length((p-a0)/vec2(.25,.30)));
 float i1=1.-smoothstep(.68,1.16,length((p-a1)/vec2(.24,.29)));
 float i2=1.-smoothstep(.70,1.20,length((p-a2)/vec2(.27,.26)));
 hero=max(i0,max(i1*.82,i2*.68));
}else if(family<1.5)hero=max(hero,slab*.62);
 else if(family<2.5)hero=max(hero,diagonal*.68);
 else if(family<3.5)hero=max(hero,slab*.82);
 else if(family<4.5)hero=max(hero,max(e1,e2));
 else if(family<5.5){float weather=sdnoise(vec3(p*5.2,uSeed*.011+phase));hero*=smoothstep(.22,.58,weather);}
 else hero=max(hero,diagonal*.84);
 return clamp(hero,0.,1.);
}
vec3 sdArtField(vec2 uv){
 float f=sdArtFamily(),phase=sdhash(vec3(uSeed*.019,17.,91.)).x*6.2831853;
 float variance=mix(.72,1.72,uMaterialVariance);
 vec2 p=(uv-.5)*vec2(uResolution.x/uResolution.y,1.);
 float a=phase*.72;vec2 z=mat2(cos(a),sin(a),-sin(a),cos(a))*p;
 float ridge=sin(z.y*(7.2*variance)+1.4*sin(z.x*(3.1*variance)+phase)+phase);
 float islands=sin(z.x*(4.6*variance)+phase)*cos(z.y*(5.2*variance)-phase*.7);
 float crossField=sin((z.x+z.y)*(6.0*variance)+phase)*sin((z.x-z.y)*(4.6*variance)-phase);
 float broad=.55*sin(z.x*(3.0*variance)+z.y*(1.8*variance)+phase)+.45*cos(z.y*(4.2*variance)-z.x*(1.4*variance)-phase);
 float detail=broad,erosion=.5+.5*ridge;
 if(f<1.5){detail=.76*islands+.24*broad;erosion*=.45;}
 else if(f<2.5){detail=.68*ridge+.32*broad;erosion=.5+.5*cos(z.y*6.+sin(z.x*3.+phase));}
 else if(f<3.5){detail=.72*sin(z.y*13.+1.6*sin(z.x*4.+phase))+.28*broad;erosion=.34+.3*ridge;}
 else if(f<4.5){detail=.82*broad+.18*islands;erosion=.27+.23*ridge;}
 else if(f<5.5){detail=.67*islands+.33*ridge;erosion=1.-smoothstep(-.58,.6,detail);}
 else {detail=.72*crossField+.28*broad;erosion=.25+.35*abs(ridge);}
 float hero=sdHeroMask(uv);
 float density=smoothstep(-.27,.60,detail);
 density*=mix(1.,1.-.82*uQuietRegions,1.-hero);
 density=mix(density,max(density,hero*.96),.72*uAnchorPresence);
 return vec3(clamp(density,0.,1.),clamp(erosion,0.,1.),.5+.5*sin(z.x*3.9+z.y*3.1+phase));
}
vec3 sdArtColour(vec3 rgb,vec3 field,float protection){
 float lum=dot(rgb,vec3(.2126,.7152,.0722));
 vec3 chroma=rgb-vec3(lum);
 float phase=sdhash(vec3(uSeed*.033,13.,57.)).y*6.2831853+field.z*2.6;
 vec3 preferred=vec3(cos(phase),cos(phase-2.094395),cos(phase+2.094395));
 float match=.5+.5*dot(chroma,preferred)/(length(chroma)*1.225+.045);
 float cohesion=uColourCohesion*mix(1.,.52,protection);
 float sat=mix(1.,mix(.34,1.42,smoothstep(.18,.78,match)),cohesion);
 float tonalContrast=mix(1.,1.92,uColourSeparation*mix(.64,1.,field.x));
 float tonal=clamp(.5+(lum-.5)*tonalContrast,0.,1.);
 tonal=mix(tonal,mix(.5,tonal,mix(.72,1.20,field.x)),cohesion*.55);
 return clamp(vec3(tonal)+chroma*sat,0.,1.);
}
void main(){
 vShape=0.;vec3 p=aPosition;
 vec4 collagePos=vec4(0.);vec4 collageColor=vec4(0.);float morphWeight=1.;
 if(uCoveragePass>.5&&uMorph<.99999){
   // Whole local fragments, projected exactly like the main collage rather than individual colour samples.
   float id=aGroupInfo.x,n=max(1.,aGroupInfo.y),aspect=uResolution.x/uResolution.y;
   float groups=max(1.,uCoverageGroups);
   float underpaint=step(1.5,uCoveragePass)*(1.-step(2.5,uCoveragePass));
   float sweepLayer=step(2.5,uCoveragePass)*(1.-step(3.5,uCoveragePass));
   vec3 h=sdhash(vec3(id*.013+uSeed*.027,id*.067+19.,71.));
   vec3 h2=sdhash(vec3(id*.021+41.,id*.019+uSeed*.034,87.));
   // Three interleaved cohorts: their overlap prevents empty seams without stretching single Gaussians.
   float columns=max(1.,floor(sqrt(max(1.,groups/2.)*aspect)));
   float rows=max(1.,ceil(groups/(2.*columns)));
   float layer=floor(id/(columns*rows)),tile=mod(id,columns*rows);
   vec2 lattice=vec2(columns,rows);
   vec2 offset=layer<.5?vec2(0.):vec2(.46,.34);
   vec2 cell=vec2(mod(tile,columns),floor(tile/columns));
   vec2 uv=(cell+.5+offset)/lattice;
   vec2 pitchXY=uResolution/lattice;
   float pitch=min(pitchXY.x,pitchXY.y);
   float t=uTime*(.055+.08*h.y);
   vec2 flow=.12*vec2(sin(uv.y*9.+uTime*.047+uSeed*.02),cos(uv.x*8.-uTime*.039+uSeed*.03));
   vec2 center=uv+((h.xy-.5)*.24+flow*.42+vec2(sin(t+h.z*19.),cos(t*.83+h2.x*23.))*.055)/lattice;
   // Slight overscan; use a high-density fine collage with coherent medium pieces in different regions.
   center=.5+(center-.5)*mix(1.015,1.005,uFieldFill);
   // Offset the broad layer by less than one cell to bridge seams without a flat backdrop.
   center+=underpaint*vec2(.19*sin(h.x*6.283),.19*cos(h.y*6.283))/lattice;
   float sweepAngle=uDirection*.0174533+.38*sin(center.y*6.7+uSeed*.013)+.22*sin(center.x*3.4-uSeed*.009);
   vec2 sweepDir=vec2(cos(sweepAngle),sin(sweepAngle)),sweepNormal=vec2(-sin(sweepAngle),cos(sweepAngle));
   float sweepCoord=dot(center-.5,sweepNormal),sweepWave=sin(sweepCoord*8.2+uSeed*.017+sin(dot(center-.5,sweepDir)*4.3)*.8);
   if(sweepLayer>.5)center=clamp(center+sweepDir*(sweepWave*.105*uSweepStrength)+sweepNormal*(.026*sin(sweepCoord*17.+uSeed*.021)*uSweepStrength),vec2(-.12),vec2(1.12));
   float heroField=sdHeroMask(center);
   float region=.5+.5*sin(uv.x*8.5+uv.y*7.+uSeed*.017+sin(uTime*.036));
   float radius=pitch*mix(1.48,2.15,h2.z)*mix(.94,1.12,region)*mix(.98,1.05,.5+.5*sin(t+h.x*17.));
   radius*=mix(.94,1.12,uSeedStyle)*mix(.96,1.10,uHierarchy);
   radius*=mix(.90,1.22,heroField*uAnchorPresence);
   center+=uMutation*.045*vec2(sin(id*.021+h.x*9.),cos(id*.023+h.y*13.));
   radius*=mix(1.,1.18,step(1.5,uWorld))*mix(1.,1.24,uFieldFill);
   radius*=mix(1.,1.12,underpaint);
   float factor=radius/max(aGroup.w,1e-6);
   vec3 axis=normalize(h2-.5+vec3(.001,.002,.003));
   vec3 artGroup=sdArtField(center);
   heroField=sdHeroMask(center);
   float calm=(1.-max(artGroup.x,heroField*.94))*uRegionalContrast*uQuietRegions;
   float theta=(h.x-.5)*6.2831853+.55*sin(t+h2.z*12.);
   theta=mix(theta,uDirection*.0174533+.30*sin(center.y*7.),calm*uPainterlyFlow*.95);
   float brush=1.+calm*uBrushScale*uPainterlyFlow*mix(1.25,3.5,underpaint);
   if(sweepLayer>.5)brush=1.+uSweepStrength*uBrushScale*mix(2.2,5.2,h2.z);
   float brushAngle=sweepLayer>.5?sweepAngle:theta;
   mat2 brushRotation=mat2(cos(brushAngle),sin(brushAngle),-sin(brushAngle),cos(brushAngle));
   mat2 brushWarp=brushRotation*mat2(brush,0.,0.,1./sqrt(brush))*transpose(brushRotation);
   mat3 artBrush=mat3(brushWarp[0][0],brushWarp[0][1],0.,brushWarp[1][0],brushWarp[1][1],0.,0.,0.,1.);
   vec3 local=artBrush*sdrot((p-aGroup.xyz)*factor,axis,theta);
   vec4 quat=normalize(aQuat+vec4(0.,0.,0.,1e-8));
   vec3 ss=min(aScale,vec3(aGroup.w*.48))*factor;
   vec3 ax=artBrush*sdrot(sdquat(vec3(ss.x,0,0),quat),axis,theta),ay=artBrush*sdrot(sdquat(vec3(0,ss.y,0),quat),axis,theta),az=artBrush*sdrot(sdquat(vec3(0,0,ss.z),quat),axis,theta);
   // Retain real Gaussian anisotropy, with a modest subpixel floor instead of a wallpaper-sized blur kernel.
   vec2 projected=projectMaterial(center*uResolution,local,(h2.x-.5)*uSpatialDepth*.65,ax,ay,az);
   vec3 artPoint=sdArtField(center+local.xy/uResolution);
   float softness=sdLocalSoftness(sdPointKey(h2.y),0.,0.);
   softness=mix(softness,.55,calm*.72*underpaint);
   vec3 xx=vec3(ax.x,ay.x,az.x),yy=vec3(ax.y,ay.y,az.y);
   float support=clamp(radius/sqrt(n)*mix(.075,.24,uDensitySupport),.45,mix(1.25,2.65,uDensitySupport))*max(.65,uResolution.y/1080.);
   // Keep the detail pass crisp; only the underlying real splats have a broader footprint.
   support=mix(support,max(support,clamp(pitch*.046,1.8,5.5)*max(.65,uResolution.y/1080.)),underpaint);
   if(sweepLayer>.5)support=max(support,clamp(pitch*(.045+.08*uSweepStrength),1.6,9.)*max(.65,uResolution.y/1080.));
   mat2 kernelBasis=sdKernel(xx*mix(1.,1.18,underpaint),yy*mix(1.,1.18,underpaint),softness,support,0.);
   vec2 corner=vec2((gl_VertexID&1)==0?-1.:1.,(gl_VertexID&2)==0?-1.:1.);
   vec2 pos=projected+3.*kernelBasis*corner;
   collagePos=vec4((pos/uResolution-uViewCenter)*2.*uViewZoom,0.,1.);
   vLocal=corner*3.;vShape=mix(1.,.55,softness);
   float baseAlpha=clamp(aColor.a*mix(1.02,1.18,uFieldFill),mix(.30,.46,uFieldFill),.90);
   vec3 fieldColour=sdArtColour(aColor.rgb,artPoint,0.)*uCoverageTone;
   float finePresence=mix(.72,1.,heroField*uAnchorPresence);
   collageColor=vec4(fieldColour*mix(.96,1.0,h.z),baseAlpha*finePresence*mix(1.,.68,calm));
   if(sweepLayer>.5){if(h.z>.18+.62*uSweepStrength){gl_Position=vec4(2.,2.,0.,1.);vColor=vec4(0.);return;}float sweepMask=.34+.66*smoothstep(-.42,.76,.5+.5*sin(sweepCoord*8.8+uSeed*.023+sin(dot(center-.5,sweepDir)*4.2)*.7));gl_Position=collagePos;vShape=mix(.30,.66,softness);vColor=vec4(fieldColour,clamp(aColor.a*(.22+.44*uSweepStrength)*sweepMask,0.,.72));return;}
   if(underpaint>.5){gl_Position=collagePos;vShape=0.;vColor=vec4(fieldColour,clamp(aColor.a*1.35,.35,.85)*uFieldFill*(1.-smoothstep(0.,1.,uMorph)));return;}
   float stagger=.32*(.65*h2.y+.35*uv.y);morphWeight=smoothstep(stagger,stagger+.68,uMorph);
   if(uMorph<=.00001){gl_Position=collagePos;vColor=collageColor;return;}
 }else if(uCoveragePass<.5&&uMorph<.99999){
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
  // Continuous trajectories: no random changes at time boundaries.
  vec3 rates=vec3(.041,.057,.033)+h2*.065;
  vec3 drift=.34*sin(t*rates+h*23.3)+.16*sin(t*(rates*.6180339)+h2*37.1);
  vec2 regionUV=uv*4.2;
  float slow=t*.043+uSeed*.01;
  vec2 regional=.26*vec2(sin(regionUV.y*2.1+slow+sin(regionUV.x*1.6)),cos(regionUV.x*1.9-slow*.83+cos(regionUV.y*1.4)))+
    .17*vec2(cos(regionUV.x*3.4+regionUV.y+slow*.61),sin(regionUV.y*3.1-regionUV.x-slow*.73));
  float regionalPulse=.5+.29*sin(regionUV.x*1.4+regionUV.y*.9+slow)+.19*cos(regionUV.y*2.2-regionUV.x*1.1-slow*.59);
  float regionContrast=sin(regionUV.x*1.65+regionUV.y*.82+slow*.75)*cos(regionUV.y*1.37-regionUV.x*.48-slow*.43);
  float motionFamily=.65+.45*h2.y+uMotionDiversity*.22*sin(regionUV.x*1.8-regionUV.y+slow*.5);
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
  vec2 q=uv+warp*edge*(.008+.037*uSpread)*uCohesion*motionFamily;
  q+=jitter*(.18+.42*uChaos)*pitch/uResolution;
  q+=vec2((h.x-.5)*.7,(h.y-.5)*.7)/lattice;
  q+=uMemory*aGroup.xy*.065+vec2(0.,uLift*.05)*edge;
  q+=edge*regional*uRegions*.10;
  q+=edge*vec2(sin(regionUV.y*2.4+slow*.49),cos(regionUV.x*2.2-slow*.63))*uCompositionVariation*.035;
  q+=drift.xy*uRandomness*(.007+.022*regionalPulse)*edge;
  q+=vec2(sin(t*.12+h.z*17.),cos(t*.14+h.x*13.))*uRandomness*pitch/uResolution*.46;
  // Macro composition transforms only real fragments. One layer retains near-uniform coverage.
  float ang=uDirection*3.14159265/180.;
  mat2 rot2=mat2(cos(ang),sin(ang),-sin(ang),cos(ang));
  vec2 zc=rot2*((uv-.5)*vec2(aspect,1.));
  float freq=uFeatureScale,ph=slow*.55+uSeed*.027;
  vec2 shift=vec2(0.);float feature=0.;float tilt=0.;float elongate=0.;
  if(uMode>4.5&&uMode<5.5){
    float strata=zc.y*freq*6.283+1.8*sin(zc.x*freq*2.1+ph);
    shift=vec2(.065*sin(strata*.5+ph),.15*sin(strata));
    feature=cos(strata);tilt=.6*sin(strata*.5);elongate=.55;
  }else if(uMode>5.5&&uMode<6.5){
    float cut=sin(zc.x*freq*5.4+zc.y*2.2+ph)*cos(zc.y*freq*4.9-zc.x*2.);
    shift=vec2(.19*tanh(cut*3.),.11*sin(zc.y*5.+ph));
    feature=tanh(cut*2.5);tilt=.3*cut;elongate=.15;
  }else if(uMode>6.5&&uMode<7.5){
    float weave=zc.y*freq*6.283+2.5*sin(zc.x*freq*2.7+ph);
    shift=vec2(.11*sin(weave*.5),.095*sin(weave));
    feature=.75*cos(weave);tilt=.65*cos(zc.x*freq*2.7+ph);elongate=1.1;
  }else if(uMode>7.5&&uMode<8.5){
    float rad=length(zc),azimuth=atan(zc.y,zc.x+1e-7);
    float twist=1.8*exp(-rad*2.2)*sin(rad*freq*5.+ph);
    vec2 spun=mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*zc;
    shift=(spun-zc)*.62;
    feature=sin(rad*freq*13.+ph+3.*azimuth);tilt=twist;elongate=.38;
  }else if(uMode>8.5&&uMode<9.5){
    float fault=zc.y+.32*sin(zc.x*freq*3.7+ph);
    float side=tanh(fault*freq*9.);
    shift=vec2(.18*side,.11*sin(zc.x*freq*6.+ph)*side);
    feature=2.*exp(-abs(fault)*freq*8.)-1.;tilt=.6*side;elongate=.35;
  }else if(uMode>9.5&&uMode<10.5){
    vec2 island=vec2(sin(zc.x*freq*5.+ph)*cos(zc.y*freq*3.3),cos(zc.y*freq*5.6-ph)*sin(zc.x*freq*3.1));
    shift=-.14*island;feature=cos(zc.x*freq*5.1+ph)*cos(zc.y*freq*5.6-ph);tilt=.4*island.x;
  }else if(uMode>10.5&&uMode<11.5){
    shift=.032*vec2(sin(zc.y*freq*8.7+ph),cos(zc.x*freq*8.3-ph));
    feature=.35*sin(zc.x*freq*8.+zc.y*freq*6.+ph);tilt=.15*feature;
  }else if(uMode>11.5&&uMode<12.5){
    float fold=sin(zc.x*freq*6.2+ph+1.4*sin(zc.y*freq*3.));
    shift=vec2(.16*fold,.085*cos(zc.x*freq*6.2+ph));
    feature=fold;tilt=.9*fold;elongate=.85;
  }else if(uMode>12.5&&uMode<13.5){
    float pockets=cos(zc.x*freq*5.+ph)*sin(zc.y*freq*5.7-ph);
    shift=.12*vec2(sin(zc.y*freq*4.+ph),cos(zc.x*freq*5.-ph));feature=tanh(pockets*2.8);tilt=.75*pockets;
  }else if(uMode>13.5&&uMode<14.5){
    float crossA=sin((zc.x+zc.y)*freq*5.+ph),crossB=cos((zc.x-zc.y)*freq*5.-ph);
    shift=.12*vec2(crossA,crossB);feature=crossA*crossB;tilt=.7*(crossA-crossB);elongate=.65;
  }
  float grammar=step(4.5,uMode)*(1.-step(14.5,uMode))*uLayoutStrength;
  float freeLayer=layer<.5?.16:1.;
  q+=transpose(rot2)*shift/vec2(aspect,1.)*edge*grammar*freeLayer;
  float macro=exp(feature*uMacroContrast*grammar*freeLayer*.72);
  // Independent spatial placement, not just warping a shared grid.
  float hard=step(14.5,uMode), familyScale=1., familyStretch=0., familyAngle=0.;
  float isAnchor=0., densityScale=1.;
  if(hard>.5){
    float k=uMode-15.;
    vec2 dest=uv, ruv=uv;
    vec3 h3=sdhash(vec3(id*.067+uSeed*.041,id*.019+13.,97.));
    float shapePhase=uSeed*.031;
    float lane,fracLane;
    float split=uTerritorySplit,bias=uCompositionBias;
    float coverageFraction=.76;
    if(uDensityFamily>.5&&uDensityFamily<1.5)coverageFraction=.58;
    else if(uDensityFamily>1.5&&uDensityFamily<2.5)coverageFraction=.40;
    else if(uDensityFamily>2.5)coverageFraction=.22;
    coverageFraction=clamp(coverageFraction*(1.-uNegativeSpace*.86),.018,.76);
    bool baseCohort=h3.z<coverageFraction;
    float angle=tau*(ruv.x+h3.y*.04);
    float rad=sqrt(clamp(ruv.y,.0001,1.));
    if(k<.5){
      dest=ruv+(h3.xy-.5)/lattice*.85;
    }else if(k<1.5){
      float slabs=2.+floor(split*4.);
      lane=floor(ruv.x*slabs);fracLane=fract(ruv.x*slabs);
      float width=mix(.92,.46,uNegativeSpace);
      dest=vec2((lane+.5+(fracLane-.5)*width)/slabs,.05+.9*ruv.y);
      dest.x+=.04*sin(ruv.y*6.+lane*2.2+shapePhase);
      familyStretch=.32;familyAngle=.3*sin(lane*2.+shapePhase);
    }else if(k<2.5){
      float lanes=3.+floor(uFeatureScale*2.);
      lane=floor(ruv.y*lanes);fracLane=fract(ruv.y*lanes);
      float cx=.05+.9*ruv.x;
      float cy=(lane+.5)/lanes+.075*sin(cx*9.+lane*1.6+shapePhase)+.035*sin(cx*19.-lane*.8+shapePhase);
      dest=vec2(cx,cy+(fracLane-.5)*mix(.72,.12,uNegativeSpace)/lanes);
      familyStretch=1.8;familyAngle=atan(.68*cos(cx*9.+lane*1.6+shapePhase));
    }else if(k<3.5){
      float islands=3.+floor(split*5.);lane=floor(ruv.x*islands);
      vec3 ih=sdhash(vec3(lane+3.,uSeed*.016+11.,71.));
      float a2=tau*fract(ruv.x*islands);
      dest=.16+.68*ih.xy+vec2(cos(a2),sin(a2))*rad*mix(.14,.045,uNegativeSpace);
      familyAngle=h3.x*tau;familyStretch=.12;
    }else if(k<4.5){
      float side=ruv.y<.5?-1.:1.;float v=fract(ruv.y*2.);
      float fault=.5+.23*(ruv.x-.5)+.045*sin(ruv.x*13.+shapePhase);
      float gap=.018+.16*uNegativeSpace;
      dest=vec2(.03+.94*ruv.x,side<0.?mix(.03,fault-gap,v):mix(fault+gap,.97,v));
      familyAngle=side*.45;familyStretch=.45;
    }else if(k<5.5){
      float rr=pow(rad,mix(1.1,2.7,uNegativeSpace));
      dest=vec2(.5+bias*.24,.5+.11*sin(shapePhase))+vec2(cos(angle),sin(angle))*rr*vec2(.39,.37);
      familyAngle=angle*.4;
    }else if(k<6.5){
      float side=floor(ruv.x*4.),along=fract(ruv.x*4.);
      float edgeDepth=.02+ruv.y*mix(.27,.075,uNegativeSpace);
      if(side<.5)dest=vec2(along,edgeDepth);
      else if(side<1.5)dest=vec2(1.-edgeDepth,along);
      else if(side<2.5)dest=vec2(1.-along,1.-edgeDepth);
      else dest=vec2(edgeDepth,1.-along);
      familyAngle=side*1.570796;familyStretch=.65;
    }else if(k<7.5){
      float islands=4.+floor(split*6.);lane=floor(ruv.x*islands);
      vec3 ih=sdhash(vec3(lane+23.,uSeed*.019+1.,79.));
      float a2=tau*fract(ruv.x*islands);
      float rr=pow(ruv.y,.6)*mix(.24,.09,uNegativeSpace);
      dest=.17+.66*ih.xy+rr*vec2(cos(a2)*(1.+ih.z*.6),sin(a2)*(.6+ih.z*.5));
      familyAngle=ih.z*3.;familyStretch=.25;
    }else if(k<8.5){
      float arms=2.+floor(split*4.);lane=floor(ruv.x*arms);
      float rr=.035+.415*ruv.y;
      float a2=lane*tau/arms+rr*(8.+uFeatureScale*3.)+shapePhase+(fract(ruv.x*arms)-.5)*mix(2.,.45,uNegativeSpace);
      dest=.5+vec2(cos(a2),sin(a2))*rr;familyAngle=a2;familyStretch=.85;
    }else if(k<9.5){
      float bands=3.+floor(uFeatureScale*2.);
      lane=floor(ruv.y*bands);fracLane=fract(ruv.y*bands);
      float yy=(lane+.5+(fracLane-.5)*mix(.93,.40,uNegativeSpace))/bands;
      yy+=.028*sin(ruv.x*9.+lane*.6+shapePhase)+.045*sin(ruv.x*3.+shapePhase);
      dest=vec2(ruv.x,yy);familyAngle=.35*cos(ruv.x*9.+lane*.6+shapePhase);familyStretch=1.05;
    }else if(k<10.5){
      float panels=2.+floor(split*3.);lane=floor(ruv.x*panels);fracLane=fract(ruv.x*panels);
      dest=vec2((lane+.5+(fracLane-.5)*mix(.94,.62,uNegativeSpace))/panels,.06+.88*ruv.y);
      dest.y+=.07*sin(lane*3.+shapePhase);familyAngle=(h3.x-.5)*.6;
    }else if(k<11.5){
      vec2 corner=vec2(step(.5,fract(uSeed*.043)),step(.5,fract(uSeed*.067)));
      vec2 tpos=pow(clamp(ruv,vec2(0.),vec2(1.)),vec2(1.4+uNegativeSpace*2.8,1.1+uNegativeSpace*2.));
      dest=mix(tpos,1.-tpos,corner)*.92+.04;familyAngle=.6*(ruv.x-ruv.y);familyStretch=.45;
    }else if(k<12.5){
      float cells=4.+floor(uFeatureScale*3.);
      vec2 cell=floor(ruv*cells),inside=fract(ruv*cells);
      dest=(cell+.5+(inside-.5)*mix(.98,.76,uNegativeSpace))/cells;familyAngle=.08*sin(cell.x+cell.y);
    }else{
      float side=ruv.y<.5?-1.:1.;
      dest=vec2(.03+.94*ruv.x,.5+side*(ruv.x-.5)*.8+(fract(ruv.y*2.)-.5)*mix(.4,.09,uNegativeSpace));
      familyAngle=side*.67;familyStretch=1.35;
    }
    if((k>.5&&k<4.5)||(k>8.5&&k<10.5)||k>12.5){
      float cs=cos(ang),sn=sin(ang);
      float fit=1./max(1.,max(abs(cs)+abs(sn)/aspect,abs(cs)+abs(sn)*aspect));
      dest=.5+rot2*((dest-.5)*vec2(aspect,1.))/vec2(aspect,1.)*fit;
    }
    dest+=vec2(bias*.13*sin(ruv.y*3.14159265),bias*.06*sin(ruv.x*3.14159265));
    vec2 flow=vec2(0.);float ft=t*.045+h3.x*5.,magnitude=(.014+.028*uRandomness);
    if(uMotionFamily<.5)flow=vec2(sin(ft*.8+h3.y*9.),cos(ft*.7+h3.z*11.))*.38;
    else if(uMotionFamily<1.5)flow=vec2(sin(t*.07+dest.y*12.+shapePhase),.2*cos(t*.045+dest.x*6.));
    else if(uMotionFamily<2.5){vec2 d=dest-.5;flow=vec2(-d.y,d.x)*sin(t*.055+length(d)*9.+shapePhase)*2.4;}
    else if(uMotionFamily<3.5)flow=vec2(.7*sin(t*.051+dest.x*13.),sin(t*.062+dest.x*17.+shapePhase));
    else flow=(dest-.5)*sin(t*.073+shapePhase+dest.y*3.)*2.2;
    vec2 motion=flow*magnitude+drift.xy*(.004+.016*uMotionDiversity);
    vec2 residual=q-uv;
    q=baseCohort?uv+residual*.65:mix(uv,dest,uLayoutStrength)+residual*.32+motion;
    if(uScaleFamily<.5)familyScale=mix(.52,1.13,h2.z);
    else if(uScaleFamily<1.5)familyScale=h2.z<.72?mix(.55,1.05,h2.x):mix(1.25,2.9,h2.x);
    else if(uScaleFamily<2.5)familyScale=h2.z<.91?mix(.28,.95,h2.x):mix(1.8,4.5,h2.x);
    else familyScale=h2.z<.55?mix(.24,.67,h2.x):mix(.85,4.4,h2.x);
    isAnchor=uScaleFamily>1.5&&slot<uAnchorCount?1.:0.;
    if(isAnchor>.5){q=mix(q,.14+.72*h3.xy,.48)+motion;familyScale=mix(8.,19.,h2.x);}
    if(baseCohort&&isAnchor<.5){familyScale=mix(.74,1.16,h2.x);familyStretch=0.;familyAngle=0.;}
    densityScale=baseCohort?mix(1.38,.58,uNegativeSpace):mix(1.12,.78,uNegativeSpace);
    if(uDensityFamily<.5)densityScale*=1.2;
    else if(uDensityFamily>2.5&&isAnchor<.5)densityScale*=.78;
  }
  // The same transform is applied to every original Gaussian in a source fragment.
  // Mostly small fragments, with a minority of clearly defined larger accents.
  float sizeClass=h2.z<.70?mix(.62,.98,h2.x):(h2.z<.92?mix(1.04,1.48,h2.x):mix(1.6,2.12,h2.x));
  float range=mix(1.,sizeClass,uScale)*exp((h2.z-.5)*uScaleRange*mix(.95,1.45,grammar))*macro;
  if(hard>.5)range=familyScale*densityScale*exp((h2.x-.5)*uScaleRange*.42)*mix(.85,1.15,uScale);
  float growth=mix(1.,.72+.64*pulse+.20*beat,uPulse);
  // Asynchronous blooms, smooth at every instant.
  float wave=.5+.5*sin(t*(.035+.045*h2.y)+h.x*31.);
  float gate=.5+.5*sin(t*(.019+.023*h.y)+h2.x*21.);
  float envelope=pow(wave,5.)*pow(gate,3.);
  float giant=step(.965,h2.z)*envelope;
  float tiny=step(h2.z,.12)*pow(1.-wave,4.)*gate;
  float extreme=exp(uExtremes*(giant*1.7-tiny*1.25));
  growth*=extreme*exp(drift.z*uRandomness*.24+regionContrast*uRegionalScale*.65);
  float depth=mix(.8,1.2,h2.y);
  float maxRadius=hard>.5?mix(pitch*10.,min(uResolution.x,uResolution.y)*.20,isAnchor):pitch*mix(15.,18.,grammar);
  float radiusPx=clamp(pitch*(.92+1.8*uCoverage)*uFill*uSize*range*growth*depth,.45,max(.45,maxRadius));
  vec3 axis=normalize(h2-.5+vec3(.001,.002,.003));
  float theta=uRotation*((h.x-.5)*tau+1.05*sin(t*(.065+.14*h.y)+h2.z*17.))+drift.z*uRandomness*.45+tilt*grammar+familyAngle*hard;
  if(uWorld>1.5&&isAnchor>.5)theta*=mix(.18,.75,uRotation/1.8);
  float bend=1.+uStretch*(.12+.8*beat)+uSmear*.65*pulse*step(.82,h2.x)+elongate*grammar+familyStretch*hard;
  if(uWorld>1.5&&isAnchor>.5)bend=mix(1.,bend,.28);
  vec3 stretch=vec3(sqrt(bend),1./sqrt(bend),1.);
  radiusPx*=clamp(abs(aMaterialWeight),.40,2.7);
  // World modes replace the uniform pitch-normalised size and placement rules.
  // Dominant pieces are ranked by actual source membership, not randomly picked singleton splats.
  float materialAlpha=1.;
  float hierarchyHero=0.,hierarchyMedium=0.;
  float world=uWorld;
  if(world>.5){
    float screen=min(uResolution.x,uResolution.y);
    float hCount=max(1.,min(uAnchorCount,uGroupCount));
    float rank=id/max(1.,uGroupCount-1.);
    float hero=1.-step(hCount,id);
    hierarchyHero=hero;
    float groupRank=(id+.5)/max(1.,uGroupCount);
    float anchorEnd=clamp(hCount/max(1.,uGroupCount),.025,.36);
    float mediumEnd=clamp(anchorEnd+.22+.14*uMaterialVariance,anchorEnd+.06,.76);
    hierarchyMedium=smoothstep(anchorEnd,anchorEnd+.035,groupRank)*(1.-smoothstep(mediumEnd-.035,mediumEnd+.035,groupRank))*(1.-hero);
    float hRank=(id+.5)/hCount;
    float massRatio=clamp(sqrt(n/max(1.,uCount/uGroupCount)),.25,9.);
    vec2 rndCenter=sdhash(vec3(id*.083+uSeed*.037,19.,73.)).xy;
    float seedPhase=uSeed*.071;
    float angle6=6.2831853*hRank+seedPhase;
    vec2 move=drift.xy*(.008+.012*uRandomness);
    float detail=clamp(uMaterialVisibility,0.,1.);
    float opacityRank=sdhash(vec3(id*.039+uSeed*.009,61.,31.)).z;
    float fineGate=smoothstep(1.-detail-.06,1.-detail+.06,opacityRank);
    float bgAlpha=mix(.015,1.,fineGate);
    float smallSize=max(.45,pitch*mix(.34,1.5,detail)*uSize);
    float bigSize=screen*uHeroScale;
    // Shared by world-specific placement and the final rank-aware transform.
    float med=step(hCount,id)*(1.-step(hCount+max(4.,hCount*2.),id));
    float rr=hRank*2.399963+seedPhase;
    vec2 large=.5+vec2(cos(rr)*.31,sin(rr)*.28);
    float mscale=mix(.08,.23,h2.z)*screen;
    vec2 midCenter=.12+.76*rndCenter;
    if(world<1.5){ // All-over grain: no hero silhouettes.
      q=uv+(h.xy-.5)/lattice*.85+move*.35;
      radiusPx=max(.45,pitch*mix(.6,2.25,h2.z)*uSize*mix(.7,1.25,detail));
      materialAlpha=1.;isAnchor=0.;
    }else if(world<2.5){ // Intact structural plates, with sparse material between them.
      float columns=ceil(sqrt(hCount*aspect)),rows=ceil(hCount/columns);
      vec2 hc=(vec2(mod(id,columns),floor(id/columns))+.5)/vec2(columns,rows);
      q=hero>.5?hc+(rndCenter-.5)*.12+move*.2:uv+move;
      radiusPx=hero>.5?bigSize*mix(.76,1.18,h2.x):smallSize;
      materialAlpha=hero>.5?1.:bgAlpha*.52;isAnchor=hero;
    }else if(world<3.5){ // One or two giant captured relics; the remaining material is fine sediment.
      vec2 hc=vec2(.5+uCompositionBias*.17,.5)+vec2(cos(angle6),sin(angle6))*.12;
      q=hero>.5?hc+move*.18:uv+move*.45;
      radiusPx=hero>.5?bigSize*mix(.9,1.22,h2.x):smallSize*.53;
      materialAlpha=hero>.5?1.:bgAlpha*.7;isAnchor=hero;
    }else if(world<4.5){ // Grafted masses: large heterogeneous composites across the entire frame.
      q=mix(uv,q,.6)+move*.8;
      radiusPx=hero>.5?bigSize*mix(.65,1.15,h2.x):pitch*mix(.65,3.9,h2.z)*pow(massRatio,.62)*uSize;
      materialAlpha=hero>.5?1.:mix(.16,1.,bgAlpha);isAnchor=hero;
    }else if(world<5.5){ // Narrow sheets crossing a field of actual fine fragments.
      float bands=2.+floor(uTerritorySplit*6.);
      float lane=floor(uv.y*bands),across=fract(uv.y*bands);
      vec2 sheet=vec2(uv.x,(lane+.5+(across-.5)*.22)/bands+.09*sin(uv.x*6.+lane+seedPhase));
      q=.5+transpose(rot2)*((sheet-.5)*vec2(aspect,1.))/vec2(aspect,1.)*.88+move*.25;
      radiusPx=hero>.5?bigSize*.65:smallSize*mix(.65,2.0,h2.z);
      familyStretch+=2.2;materialAlpha=hero>.5?1.:mix(.22,1.,bgAlpha);isAnchor=hero;
    }else if(world<6.5){ // An archipelago of fragments, leaving genuine negative space.
      float islands=2.+floor(uTerritorySplit*6.),lane=floor(uv.x*islands);
      vec2 center=.17+.66*sdhash(vec3(lane+11.,uSeed*.023,31.)).xy;
      float a=6.2831853*fract(uv.x*islands),rr=sqrt(max(.0,uv.y))*.14;
      q=center+rr*vec2(cos(a),sin(a))+move;
      if(hero>.5)q=.18+.64*rndCenter+move*.2;
      radiusPx=hero>.5?bigSize*.78:smallSize*mix(.55,1.9,h2.z);
      materialAlpha=hero>.5?1.:bgAlpha;isAnchor=hero;
    }else if(world<7.5){ // Large coherent neighbourhoods arranged as a rough mosaic.
      q=uv+move*.4;
      q+=(rndCenter-.5)*.18*uArchitecture;
      radiusPx=max(.7,pitch*pow(massRatio,.86)*mix(.8,2.5,h2.z)*uIntactScale);
      if(hero>.5)radiusPx=max(radiusPx,bigSize*.48);
      materialAlpha=1.;isAnchor=hero;
    }else if(world<8.5){ // Sparse large relics, supported by the coherent fine field.
      q=hero>.5?.18+.64*rndCenter+move*.5:uv+move*.7;
      radiusPx=hero>.5?bigSize*mix(.5,1.15,h2.x):smallSize*.45;
      materialAlpha=hero>.5?1.:bgAlpha*.38;isAnchor=hero;
    }else if(world<9.5){ // Oversized broken diagonal slabs.
      float lane=floor(uv.y*4.);float band=fract(uv.y*4.);q=vec2(uv.x,(lane+.5+(band-.5)*.36)/4.+.17*sin(uv.x*3.14159+seedPhase));
      q=.5+rot2*((q-.5)*vec2(aspect,1.))/vec2(aspect,1.)+move;radiusPx=hero>.5?bigSize*1.25:smallSize*mix(1.4,4.6,h2.z);materialAlpha=1.;isAnchor=hero;
    }else if(world<10.5){ // Dense source blocks and microfractures juxtaposed.
      float panel=floor(uv.x*3.);q=uv+move*.45;float fine=step(.5,fract(panel*.73+uSeed*.01));radiusPx=hero>.5?bigSize:smallSize*mix(3.6,.6,fine)*mix(.7,1.5,h2.z);materialAlpha=1.;isAnchor=hero;
    }else if(world<11.5){ // Spiral debris with substantial intact centres.
      float rad=.07+.48*uv.y;float a=uv.x*6.2831853+rad*9.+seedPhase;q=.5+vec2(cos(a),sin(a))*rad+move*.55;radiusPx=hero>.5?bigSize:smallSize*mix(.8,3.9,h2.z);materialAlpha=.95;isAnchor=hero;
    }else if(world<12.5){ // Overlapping broad composite fields, with contrasting source scale.
      q=uv+vec2(sin(uv.y*8.+seedPhase),cos(uv.x*7.-seedPhase))*.10+move;radiusPx=hero>.5?bigSize*1.12:smallSize*mix(.7,5.,pow(h2.z,2.));materialAlpha=1.;isAnchor=hero;
    }else{
      // Designed asymmetrical three-scale compositions. Large fragments are actual ranked source groups.
      // Rank and placement defaults are declared in the enclosing world scope.
      if(world<13.5){ // Broken urban blocks across an asymmetric field.
        large=.5+vec2(cos(rr)*.37,sin(rr)*.30)+vec2(uCompositionBias*.09,0.);
        q=mix(uv,midCenter,.35);radiusPx=hero>.5?bigSize*mix(.85,1.35,h2.x):med>.5?mscale:smallSize*mix(.8,3.8,h2.z);
      }else if(world<14.5){ // Monumental plates cross the frame on two opposing diagonals.
        float side=mod(id,2.)*2.-1.;large=vec2(.5+side*.22,.5+(hRank-.5)*.48);
        q=uv+vec2(.10*sin(uv.y*7.+seedPhase),.08*cos(uv.x*6.));
        radiusPx=hero>.5?bigSize*mix(1.,1.5,h2.z):med>.5?mscale*1.25:smallSize*1.3;
      }else if(world<15.5){ // A cascading fracture: tightly mixed debris and larger composite islands.
        large=vec2(.15+.7*hRank,.5+.24*sin(rr));
        q=uv+vec2(.14*sin(uv.y*7.+seedPhase),.13*sin(uv.x*9.+seedPhase));
        radiusPx=hero>.5?bigSize:med>.5?mscale*1.4:smallSize*mix(.8,4.5,pow(h2.z,1.8));
      }else if(world<16.5){ // Broad intersecting sections, not thin uniform stripes.
        float side=mod(id,2.)*2.-1.;large=vec2(.5+.48*(hRank-.5),.5+side*(hRank-.5)*.62);
        q=mix(uv,vec2(uv.x,.5+side*(uv.x-.5)*.65+(uv.y-.5)*.42),.55);
        radiusPx=hero>.5?bigSize*1.1:med>.5?mscale:smallSize*mix(.8,2.8,h2.z);
      }else if(world<17.5){ // Material territories formed from captured colour families.
        large=.13+.74*rndCenter;vec2 cell=floor(uv*3.)/3.+vec2(.1667);
        q=mix(uv,cell+(rndCenter-.5)*.16,.48);
        radiusPx=hero>.5?bigSize:med>.5?mscale:smallSize*mix(.5,4.6,h2.z);
      }else if(world<18.5){ // Huge overlapping perspectives with preserved architecture near the frame edges.
        large=vec2(.5+.40*cos(rr),.5+.34*sin(rr));q=mix(q,midCenter,.18);
        radiusPx=hero>.5?bigSize*mix(.8,1.55,h2.z):med>.5?mscale*1.15:smallSize*mix(.7,3.2,h2.z);
      }else if(world<19.5){ // Monumental cut-outs: large source structures separated by deliberate gaps.
        large=vec2(.14+.72*hRank,.22+.48*sin(rr*1.15));
        q=vec2(uv.x,.5+.18*sin(uv.x*5.+seedPhase)+(uv.y-.5)*.62);
        radiusPx=hero>.5?bigSize*mix(1.08,1.48,h2.x):med>.5?mscale*1.42:smallSize*mix(.65,2.65,h2.z);
      }else if(world<20.5){ // Suspended facades: tall separated plates with smaller connecting fragments.
        float side=mod(id,2.)*2.-1.;
        large=vec2(.5+side*.32,.15+.70*hRank);
        q=vec2(uv.x,.5+.20*sin(uv.x*7.+seedPhase)+(uv.y-.5)*.48);
        radiusPx=hero>.5?bigSize*mix(1.0,1.42,h2.x):med>.5?mscale*1.28:smallSize*mix(.72,2.5,h2.z);
      }else if(world<21.5){ // Tectonic cross-section: broad diagonal plates with an opposing secondary field.
        large=vec2(.14+.72*hRank,.5+.26*sin(rr*1.3));
        q=.5+rot2*((uv-.5)*vec2(aspect,1.))/vec2(aspect,1.)+vec2(.10*sin(uv.y*6.+seedPhase),.07*cos(uv.x*5.-seedPhase));
        radiusPx=hero>.5?bigSize*mix(1.12,1.55,h2.x):med>.5?mscale*1.52:smallSize*mix(.78,3.0,h2.z);
      }else if(world<22.5){ // Layered structural collision: offset horizontal and vertical territories.
        float row=mod(id,3.);
        large=vec2(.14+.72*hRank,.20+.30*row);
        q=vec2(uv.x,.5+.24*sin(uv.x*4.+seedPhase)+(uv.y-.5)*.38);
        radiusPx=hero>.5?bigSize*mix(1.05,1.48,h2.x):med>.5?mscale*1.38:smallSize*mix(.72,2.7,h2.z);
      }else if(world<23.5){ // Broken atrium: a ring of captured structures with a clear central opening.
        large=.5+vec2(cos(rr)*.38,sin(rr)*.31);
        q=mix(uv,midCenter,.24)+vec2(sin(uv.y*6.+seedPhase),cos(uv.x*6.-seedPhase))*.045;
        radiusPx=hero>.5?bigSize*mix(1.0,1.45,h2.x):med>.5?mscale*1.25:smallSize*mix(.7,2.55,h2.z);
      }else if(world<24.5){ // Monumental excavation.
        float heroSlot=floor(hRank*3.);
        vec2 c0=vec2(.44+.07*sin(seedPhase),.48+.05*cos(seedPhase*1.3));
        vec2 c1=vec2(.73+.05*cos(seedPhase+1.2),.28+.06*sin(seedPhase+1.2));
        vec2 c2=vec2(.23+.05*sin(seedPhase+2.4),.72+.05*cos(seedPhase+2.4));
        large=heroSlot<.5?c0:heroSlot<1.5?c1:c2;
        midCenter=.5+.5*vec2(cos(seedPhase+1.1),sin(seedPhase+1.1))*.30;
        q=vec2(uv.x,.5+.08*sin(uv.x*5.+seedPhase)+(uv.y-.5)*.64);
        radiusPx=hero>.5?bigSize*mix(1.18,1.52,h2.x):med>.5?mscale*mix(1.25,1.72,h2.z):smallSize*mix(.65,2.35,h2.z);
        familyAngle=(h.x-.5)*.42;familyStretch=.42;materialAlpha=hero>.5?1.:med>.5?.92:.68;
      }else if(world<25.5){ // Tectonic collision.
        float side=mod(floor(id),2.)*2.-1.;
        large=vec2(.5+side*.22,.5-side*.14+.06*sin(hRank*6.283+seedPhase));
        midCenter=vec2(.5+side*.08,.5+side*.10);
        q=vec2(uv.x,.5+.22*sin(uv.x*4.8+seedPhase)+(uv.y-.5)*.42);
        radiusPx=hero>.5?bigSize*mix(1.22,1.48,h2.x):med>.5?mscale*1.42:smallSize*mix(.70,2.55,h2.z);
        familyAngle=side*.48;familyStretch=.55;materialAlpha=hero>.5?1.:med>.5?.9:.68;
      }else if(world<26.5){ // Suspended facade.
        float side=mod(floor(id),2.)*2.-1.;
        large=vec2(.5+side*.28,.5+(hRank-.5)*.58);
        midCenter=vec2(.5+side*.17,.5+.18*sin(uv.x*4.+seedPhase));
        q=vec2(uv.x,.5+.17*sin(uv.x*5.+seedPhase)+(uv.y-.5)*.48);
        radiusPx=hero>.5?bigSize*mix(1.12,1.42,h2.x):med>.5?mscale*1.32:smallSize*mix(.72,2.25,h2.z);
        familyAngle=side*.12;familyStretch=1.15;materialAlpha=hero>.5?1.:med>.5?.9:.66;
      }else if(world<27.5){ // Colour territories.
        float territory=floor(fract((id+uSeed*.01)*.6180339)*3.);
        vec2 c0=vec2(.25,.45),c1=vec2(.70,.28),c2=vec2(.64,.76);
        large=territory<.5?c0:territory<1.5?c1:c2;
        midCenter=.5+.5*vec2(cos(seedPhase+territory*2.1),sin(seedPhase+territory*2.1))*.32;
        q=uv+vec2(.07*sin(uv.y*5.+seedPhase),.06*cos(uv.x*4.-seedPhase));
        radiusPx=hero>.5?bigSize*mix(1.05,1.34,h2.x):med>.5?mscale*1.38:smallSize*mix(.78,2.75,h2.z);
        familyAngle=(h.x-.5)*.62;familyStretch=.24;materialAlpha=hero>.5?1.:med>.5?.92:.72;
      }else if(world<28.5){ // Ruined wall.
        float band=uv.y+.10*sin(uv.x*4.3+seedPhase)+.03*sin(uv.x*12.-seedPhase);
        large=vec2(.15+.70*hRank,.5+.22*sin(hRank*6.283+seedPhase));
        midCenter=vec2(.5,.5+.17*sin(uv.x*5.+seedPhase));
        q=vec2(uv.x,.5+(band-.5)*.72);
        radiusPx=hero>.5?bigSize*mix(1.20,1.48,h2.x):med>.5?mscale*1.46:smallSize*mix(.68,2.5,h2.z);
        familyAngle=.14*sin(uv.x*5.+seedPhase);familyStretch=1.25;materialAlpha=hero>.5?1.:med>.5?.9:.68;
      }else if(world<29.5){ // Dense relic field.
 float island=floor(mod(id,4.));
 vec2 c0=vec2(.22,.30),c1=vec2(.72,.25),c2=vec2(.30,.73),c3=vec2(.74,.70);
 large=island<.5?c0:island<1.5?c1:island<2.5?c2:c3;
 midCenter=.5+.5*vec2(cos(seedPhase+island*1.57),sin(seedPhase+island*1.57))*.30;
 q=uv+vec2(.06*sin(uv.y*6.+seedPhase),.05*cos(uv.x*5.-seedPhase));
 radiusPx=hero>.5?bigSize*mix(1.08,1.36,h2.x):med>.5?mscale*1.34:smallSize*mix(.76,2.72,h2.z);
 familyAngle=(h.x-.5)*.45;familyStretch=.28;materialAlpha=hero>.5?1.:med>.5?.9:.76;
}else if(world<30.5){ // Monolith / negative space.
 float heroSlot=floor(hRank*3.);
 vec2 c0=vec2(.36+.08*sin(seedPhase),.54+.06*cos(seedPhase));
 vec2 c1=vec2(.70+.05*cos(seedPhase+1.),.30+.06*sin(seedPhase+1.));
 vec2 c2=vec2(.55+.05*sin(seedPhase+2.),.76+.05*cos(seedPhase+2.));
 large=heroSlot<.5?c0:heroSlot<1.5?c1:c2;
 midCenter=mix(c0,c1,.48)+vec2(0.,.10*sin(seedPhase));
 q=vec2(uv.x,.5+.10*sin(uv.x*4.+seedPhase)+(uv.y-.5)*.52);
 radiusPx=hero>.5?bigSize*mix(1.24,1.55,h2.x):med>.5?mscale*1.42:smallSize*mix(.48,2.05,h2.z);
 familyAngle=(h.x-.5)*.24;familyStretch=.18;materialAlpha=hero>.5?1.:med>.5?.88:.42;
}else if(world<31.5){ // Faultline.
 float side=mod(floor(id),2.)*2.-1.;
 large=vec2(.5+side*.22,.52-side*.13+.035*sin(hRank*6.283+seedPhase));
 midCenter=vec2(.5+side*.08,.5+side*.06);
 q=vec2(uv.x,.5+.34*(uv.x-.5)+.05*sin(uv.x*5.+seedPhase));
 radiusPx=hero>.5?bigSize*mix(1.24,1.5,h2.x):med>.5?mscale*1.38:smallSize*mix(.48,2.15,h2.z);
 familyAngle=side*.38;familyStretch=.28;materialAlpha=hero>.5?1.:med>.5?.88:.44;
}else if(world<32.5){ // Suspended fragments.
 float column=floor(hRank*3.);
 large=vec2(.20+.30*column,.52+.08*sin(seedPhase+column*2.1));
 midCenter=vec2(.5,.5+.12*sin(uv.x*4.+seedPhase));
 q=vec2(.20+.60*uv.x,.5+.16*sin(uv.x*5.+seedPhase)+(uv.y-.5)*.48);
 radiusPx=hero>.5?bigSize*mix(1.12,1.42,h2.x):med>.5?mscale*1.30:smallSize*mix(.55,2.1,h2.z);
 familyAngle=(h.x-.5)*.18;familyStretch=.62;materialAlpha=hero>.5?1.:med>.5?.9:.42;
}else if(world<33.5){ // Chromatic strata.
 float band=floor(hRank*3.);
 large=vec2(.5,.22+.28*band);
 midCenter=vec2(.5,.5+.16*sin(seedPhase+1.));
 q=vec2(uv.x,.5+.22*sin(uv.x*3.+seedPhase)+(uv.y-.5)*.40);
 radiusPx=hero>.5?bigSize*mix(1.12,1.40,h2.x):med>.5?mscale*1.36:smallSize*mix(.52,2.2,h2.z);
 familyAngle=(h.x-.5)*.24;familyStretch=.44;materialAlpha=hero>.5?1.:med>.5?.9:.46;
}else if(world<34.5){ // Folded relics.
 float angle=hRank*6.2831853+seedPhase;
 large=.5+vec2(cos(angle)*.30,sin(angle)*.25);
 midCenter=.5+vec2(cos(seedPhase+1.5),sin(seedPhase+1.5))*.14;
 q=.5+vec2(cos(uv.x*6.2831853+seedPhase),sin(uv.x*6.2831853+seedPhase))*(.22+.10*uv.y);
 radiusPx=hero>.5?bigSize*mix(1.14,1.46,h2.x):med>.5?mscale*1.34:smallSize*mix(.5,2.1,h2.z);
 familyAngle=(h.x-.5)*.3;familyStretch=.34;materialAlpha=hero>.5?1.:med>.5?.88:.42;
}else{ // Archipelago.
 float island=floor(hRank*3.);
 vec2 c0=vec2(.25,.32),c1=vec2(.72,.28),c2=vec2(.48,.74);
 large=island<.5?c0:island<1.5?c1:c2;
 midCenter=.5+.5*vec2(cos(seedPhase+island*2.1),sin(seedPhase+island*2.1))*.25;
 q=uv+vec2(.07*sin(uv.y*5.+seedPhase),.06*cos(uv.x*4.-seedPhase));
 radiusPx=hero>.5?bigSize*mix(1.12,1.40,h2.x):med>.5?mscale*1.32:smallSize*mix(.52,2.25,h2.z);
 familyAngle=(h.x-.5)*.32;familyStretch=.26;materialAlpha=hero>.5?1.:med>.5?.90:.48;
}
      }
      q=hero>.5?large:med>.5?mix(q,midCenter,.48):q;
      q+=move*mix(1.,.25,hero);
      materialAlpha=mix(.72,1.,max(hero,med));isAnchor=hero;
    if(world>1.5)radiusPx*=mix(.85,1.15,clamp(abs(aMaterialWeight)*.55,0.,1.));
    radiusPx*=mix(.83,1.32,uSeedStyle);
    float mediumRank=step(hCount,id)*(1.-step(hCount+max(4.,hCount*2.),id));
    hierarchyMedium=mediumRank;
    radiusPx*=mix(1.,mix(.66,1.42,max(hero,mediumRank*.58)),uHierarchy);
    if(world>12.5&&hero>.5)radiusPx=max(radiusPx,screen*uHeroScale*.8);
    materialAlpha=max(materialAlpha,mix(.58,.85,uStructure));
    radiusPx=clamp(radiusPx,.35,screen*1.12);
    radiusPx*=mix(1.,growth,.25);
    // Different regimes vary material visibility, not merely the position of every point.
    materialAlpha=clamp(pow(materialAlpha,mix(.6,2.2,uWorldContrast)),.30,1.);
    if(world>1.5&&isAnchor<.5){radiusPx=max(radiusPx,min(pitch*.68,screen*.055));}
  }
  // Apply the same affine deformation to centres and covariance axes: structural plates stay coherent.
  // Macro-reserved source regions remain intact 3D Gaussian geometry, not synthetic screen-space overlays.
  float sdMacro=clamp(aMacro,0.,1.);
  if(sdMacro>.5){
    float mc=max(1.,uMacroCount),phase=uSeed*.071,tRank=(id+.5)/mc,rr=tRank*6.2831853+phase;
    vec2 center=.5+vec2(cos(rr)*(.18+.19*h2.x),sin(rr)*(.16+.18*h2.y));
    if(uWorld>1.5&&uWorld<2.5)center=vec2(.16+.68*fract(tRank*.754+phase*.013),.16+.68*fract(tRank*.618+phase*.021));
    if(uWorld>2.5&&uWorld<3.5)center=.5+vec2(cos(rr),sin(rr))*.105;
    if(uWorld>8.5&&uWorld<9.5)center=vec2(.12+.76*tRank,.17+.66*tRank);
    if(uWorld>12.5&&uWorld<13.5)center=vec2(.13+.74*fract(tRank*1.71+phase*.02),.14+.72*fract(tRank*2.31+phase*.01));
    if(uWorld>13.5&&uWorld<14.5)center=vec2(.5+(mod(id,2.)-.5)*.58,.12+.76*tRank);
    if(uWorld>17.5&&uWorld<18.5)center=vec2(.5+cos(rr)*.36,.5+sin(rr)*.30);
    if(uWorld>18.5&&uWorld<19.5)center=vec2(.13+.74*tRank,.18+.64*fract(tRank*.618+phase*.02));
    if(uWorld>19.5&&uWorld<20.5)center=vec2(.18+.64*fract(tRank*1.618+phase*.013),.18+.64*fract(tRank*2.414+phase*.019));
    if(uWorld>20.5&&uWorld<21.5)center=vec2(.14+.72*tRank,.5+.27*sin(rr*1.3));
    if(uWorld>21.5&&uWorld<22.5)center=vec2(.16+.68*fract(tRank*1.31+phase*.017),.17+.66*fract(tRank*2.13+phase*.011));
    if(uWorld>22.5&&uWorld<29.5)center=.5+vec2(cos(rr)*.37,sin(rr)*.31);
    if(uWorld>29.5&&uWorld<30.5){float slot=floor(tRank*3.);vec2 c0=vec2(.36+.08*sin(phase),.54+.06*cos(phase)),c1=vec2(.70+.05*cos(phase+1.),.30+.06*sin(phase+1.)),c2=vec2(.55+.05*sin(phase+2.),.76+.05*cos(phase+2.));center=slot<.5?c0:slot<1.5?c1:c2;}
    if(uWorld>30.5&&uWorld<31.5)center=vec2(.5+(mod(id,2.)-.5)*.44,.52-(mod(id,2.)-.5)*.26);
    if(uWorld>31.5&&uWorld<32.5)center=vec2(.20+.30*mod(tRank*3.,3.),.52+.08*sin(rr));
    if(uWorld>32.5&&uWorld<33.5)center=vec2(.5,.22+.28*mod(tRank*3.,3.));
    if(uWorld>33.5&&uWorld<34.5)center=.5+vec2(cos(rr)*.30,sin(rr)*.25);
    if(uWorld>34.5&&uWorld<35.5){float slot=floor(tRank*3.);vec2 c0=vec2(.25,.32),c1=vec2(.72,.28),c2=vec2(.48,.74);center=slot<.5?c0:slot<1.5?c1:c2;}
    center=clamp(center+(h2.xy-.5)*.075,vec2(.08),vec2(.92));
    q=center+vec2(sin(uTime*.035+rr),cos(uTime*.029+rr))*.012;
    radiusPx=min(uResolution.x,uResolution.y)*uMacroScale*mix(.42,1.04,h2.z)*mix(1.12,.84,smoothstep(1.,6.,mc));
    theta=(h.x-.5)*.78+sin(uTime*.025+rr)*.11;axis=normalize(vec3(.12*(h2.x-.5),.12*(h2.y-.5),1.));stretch=vec3(1.);isAnchor=1.;materialAlpha=1.;
  }
  float sdIntactFlag=1.-step(0.,aMaterialWeight);
  float dominantOpacityClass=clamp(max(hierarchyHero,max(isAnchor,sdIntactFlag*.82)),0.,1.);
  float mediumOpacityClass=clamp(hierarchyMedium*(1.-dominantOpacityClass),0.,1.);
  float fineOpacityClass=1.-max(dominantOpacityClass,mediumOpacityClass);
  float rankedOpacity=mix(uFineOpacity,uMediumOpacity,mediumOpacityClass);
  rankedOpacity=mix(rankedOpacity,uHeroOpacity,dominantOpacityClass);
  float hierarchyOpacity=mix(1.,rankedOpacity,uOpacityHierarchy);
  float protect=clamp(max(sdIntactFlag*.82,isAnchor)*uArchitecture,0.,1.);
  float heroMask=max(isAnchor,sdIntactFlag*.82);
  vec3 artGroup=sdArtField(q);
  float heroField=sdHeroMask(q);
  float calm=(1.-max(artGroup.x,heroField*.94))*uRegionalContrast*uQuietRegions;
  float family=sdArtFamily();
  float erosion=artGroup.y*uRegionalContrast*uPainterlyFlow*(1.-heroMask*.8);
  // Actual rank-aware placement and scale variation, including dominant source groups.
  float artPhase=uSeed*.019,artS=uFamilyStrength;
  vec2 artUV=vec2(fract(slot*.61803398875+uSeed*.013),fract(slot*.754877666+uSeed*.037));
  vec2 c0=vec2(.36+.08*sin(artPhase*1.1),.54+.06*cos(artPhase*1.3));
  vec2 c1=vec2(.70+.06*cos(artPhase+1.2),.30+.07*sin(artPhase+1.2));
  vec2 c2=vec2(.55+.06*sin(artPhase+2.4),.76+.05*cos(artPhase+2.4));
  if(uWorld>30.5&&uWorld<31.5){c0=vec2(.29,.64);c1=vec2(.72,.36);c2=vec2(.5,.5);}
  else if(uWorld>31.5&&uWorld<32.5){c0=vec2(.20,.52);c1=vec2(.50,.48);c2=vec2(.80,.56);}
  else if(uWorld>32.5&&uWorld<33.5){c0=vec2(.5,.22);c1=vec2(.5,.50);c2=vec2(.5,.78);}
  else if(uWorld>33.5&&uWorld<34.5){c0=vec2(.76,.50);c1=vec2(.38,.72);c2=vec2(.28,.30);}
  else if(uWorld>34.5&&uWorld<35.5){c0=vec2(.25,.32);c1=vec2(.72,.28);c2=vec2(.48,.74);}
  float clusterPick=fract(h.x*.73+h2.z*.31+uSeed*.00031);
  vec2 cluster=clusterPick<.56?c0:clusterPick<.83?c1:c2;
  vec2 localOffset=(artUV-.5)*vec2(mix(.66,.23,uNegativeSpace),mix(.58,.20,uNegativeSpace));
  float localAngle=(h2.x-.5)*.65+uDirection*.0174533;
  mat2 localRot=mat2(cos(localAngle),sin(localAngle),-sin(localAngle),cos(localAngle));
  vec2 clusterTarget=cluster+localRot*localOffset;
  vec2 bridgeTarget=mix(c0,c1,artUV.x)+vec2(0.,.045*sin(artUV.x*3.14159+artPhase));
  vec2 artTarget=clusterTarget;float artLarge=max(hierarchyHero,isAnchor),artSize=1.,artTheta=theta;
  if(family<1.5){artTarget=clusterTarget+vec2(localOffset.x*.16*sin(localOffset.y*5.+artPhase),0.);artSize=mix(.90,1.42,artLarge);artTheta=mix(theta,(h.x-.5)*.62,artLarge*.8);}
  else if(family<2.5){artTarget=cluster+vec2(localOffset.x,localOffset.y+.075*sin(localOffset.x*8.+artPhase));artSize=mix(.82,1.30,artLarge);artTheta=atan(.48*cos(localOffset.x*8.+artPhase));}
  else if(family<3.5){float band=floor(artUV.y*3.);artTarget=cluster+vec2(localOffset.x,(band-1.)*.065+(fract(artUV.y*3.)-.5)*.025);artSize=mix(.90,1.32,artLarge);artTheta=.10*sin(localOffset.x*8.+artPhase);}
  else if(family<4.5){artTarget=cluster+vec2(sin(localOffset.x*6.28318)*.14,localOffset.y*.68);artSize=mix(1.16,.88,artLarge);artTheta=(h.x-.5)*.42;}
  else if(family<5.5){float a=artUV.x*6.2831853,rad=.075+.07*artUV.y;artTarget=cluster+vec2(cos(a),sin(a))*rad;artSize=mix(.72,1.36,artLarge);artTheta=theta*.58;}
  else {float side=artUV.y<.5?-1.:1.;artTarget=cluster+vec2(localOffset.x,side*abs(localOffset.y));artSize=mix(.88,1.42,artLarge);artTheta=side*.42;}
  float bridgeWeight=family<2.5?.12:family<4.5?.06:.16;
  artTarget=mix(artTarget,bridgeTarget,bridgeWeight*(1.-artLarge));
  artTarget=mix(artTarget,q,artLarge*.90);
  artTarget=mix(artTarget,q,hierarchyMedium*.48);
float ca=cos(uDirection*.0174533),sa=sin(uDirection*.0174533);
  vec2 targetDelta=artTarget-.5;artTarget=.5+mat2(ca,sa,-sa,ca)*targetDelta/max(1.,abs(ca)+abs(sa));
  vec2 fieldTarget=.5+(artUV-.5)*1.10; artTarget=mix(artTarget,fieldTarget,(1.-artLarge)*(.46+.36*uFieldFill)*(1.-uNegativeSpace)); q=mix(q,artTarget+drift.xy*.018,artS*.82);
  theta=mix(theta,artTheta,artS*mix(.88,.62,artLarge));
  radiusPx*=mix(1.,artSize,artS);
  radiusPx*=mix(1.,mix(.5,1.65,clamp((uMacroScale-.15)/1.05,0.,1.)),artLarge);
  radiusPx*=mix(1.,mix(.76,1.46,uAnchorPresence),max(hierarchyHero,isAnchor));
  radiusPx*=exp((h2.x-.5)*uMaterialVariance*.52*(1.-max(hierarchyHero,isAnchor)*.85));
  q+=(h.xy-.5)*uMaterialVariance*.052*(1.-max(hierarchyHero,isAnchor)*.86);
  theta+=(h2.z-.5)*uMaterialVariance*.58*(1.-max(hierarchyHero,isAnchor)*.86);
  artGroup=sdArtField(q);
  heroField=sdHeroMask(q);
  calm=(1.-max(artGroup.x,heroField*.94))*uRegionalContrast*uQuietRegions;
  erosion=artGroup.y*uRegionalContrast*uPainterlyFlow*(1.-artLarge*.90);
  float softness=sdLocalSoftness(sdPointKey(h2.y),heroMask,heroMask);
  softness=mix(softness,.42,calm*(1.-heroMask*.92));
  float clarity=uClarityBias*.72;
  float tweak=uMutation*(1.-max(protect,sdMacro));
  theta+=tweak*.9*sin(id*.039+h2.x*13.);
  q+=tweak*vec2(sin(id*.027+h.x*7.),cos(id*.031+h2.y*9.))*.11;
  radiusPx*=exp(tweak*.45*sin(id*.041+h2.z*19.));
  float intact=mix(1.,.22,uStructure*isAnchor);
  theta*=mix(1.,intact,uStructure*isAnchor);
  theta=mix(theta,uDirection*.0174533+.5*sin(q.y*6.+q.x*3.),erosion*.72);
  radiusPx*=mix(1.,1.22,artGroup.x*heroMask*uRegionalContrast);
  float style=uStyle;
  float shear=uAbstraction*(1.-protect*.87)*(h.x-.5)*mix(.4,1.4,step(2.5,style))*(1.-clarity*.65);
  float elong=uAbstraction*(1.-protect*.87)*(.2+.55*h2.y)*(1.-clarity*.65);
  stretch=mix(stretch,vec3(1.),clamp(protect*.85+clarity*.36,0.,1.));
  if(style>2.5&&style<3.5)elong*=2.;
  elong+=erosion*uBrushScale*mix(1.0,4.0,step(1.5,family)*(1.-step(2.5,family)));
  shear+=erosion*.24*sin(q.y*8.);
  if(sdMacro>.5){shear=0.;elong=0.;stretch=vec3(1.);}
  mat3 warpMat=mat3(1.+elong,shear,0.,shear*.38,1./(1.+elong*.48),0.,0.,0.,1.);
  float factor=radiusPx/aGroup.w;
  vec3 localPosition=warpMat*(sdrot(aPatchLocal.xyz*factor,axis,theta)*stretch);
  vec4 quat=normalize(aQuat);
  vec3 ss=min(aScale*aPatchLocal.w,vec3(aGroup.w*.75))*factor;
  vec3 ax=warpMat*(sdrot(sdquat(sdquat(vec3(ss.x,0,0),quat),aPatchQuat),axis,theta)*stretch);
  vec3 ay=warpMat*(sdrot(sdquat(sdquat(vec3(0,ss.y,0),quat),aPatchQuat),axis,theta)*stretch);
  vec3 az=warpMat*(sdrot(sdquat(sdquat(vec3(0,0,ss.z),quat),aPatchQuat),axis,theta)*stretch);
  // Preserve measured covariance axes and local arrangement; only modest density support.
  vec2 projected=projectMaterial(q*uResolution,localPosition,((h2.x-.5)+isAnchor*.27*uHierarchy)*uSpatialDepth,ax,ay,az);
  vec3 xx=vec3(ax.x,ay.x,az.x),yy=vec3(ax.y,ay.y,az.y);
  float support=clamp(radiusPx/sqrt(n)*mix(.075,.20,uDensitySupport),.35,mix(.95,2.35,uDensitySupport));
  if(sdMacro>.5)support=max(support,clamp(radiusPx/sqrt(n)*.34,.32,2.35));
  float crisp=mix(1.,.78,uSharpness)*mix(1.,.88,protect*uDetailClarity);
  mat2 kernelBasis=sdKernel(xx*mix(crisp,1.10,sdMacro),yy*mix(crisp,1.10,sdMacro),softness,support,heroMask*uBlurShield*(1.-sdMacro*.7));
  vec2 corner=vec2((gl_VertexID&1)==0?-1.:1.,(gl_VertexID&2)==0?-1.:1.);
  vec2 pos=projected+3.*kernelBasis*corner;
  collagePos=vec4((pos/uResolution-uViewCenter)*2.*uViewZoom,0.,1.);
  vLocal=corner*3.;
  float translucency=uStyle>3.5&&uStyle<4.5?mix(.58,1.,h2.z):1.;
  translucency=mix(translucency,1.,protect);materialAlpha=mix(materialAlpha,1.,protect*.8);
  vec3 artPoint=sdArtField(q+localPosition.xy/uResolution);
  float localHero=sdHeroMask(q+localPosition.xy/uResolution);
  float localQuiet=(1.-max(artPoint.x,localHero*.92))*uRegionalContrast*uQuietRegions;
  float boundary=smoothstep(.38,1.,length(aPatchLocal.xyz)/max(aGroup.w,1e-6));
  float dissolve=uEdgeDissolve*boundary*(.25+.75*artPoint.y)*(1.-heroMask*.65)*uRegionalContrast;
  float quietFloor=mix(.70,.16,uNegativeSpace);
  float quietGate=localQuiet*(1.-artLarge*.92)*(1.-hierarchyMedium*.42);
  float artOpacity=mix(1.,quietFloor,quietGate)*(1.-dissolve*.48);
  float excavationGlobal=sdnoise(vec3(q*4.7+vec2(uSeed*.001),id*.013+uSeed*.007));
  float excavationLocal=sdnoise(vec3(aPatchLocal.xy/max(aGroup.w,1e-5)*1.7,id*.019+uSeed*.011));
  vec2 scrapePoint=(q-.5)*vec2(uResolution.x/uResolution.y,1.);
  float scrapeAngle=uDirection*.0174533+.24*sin(q.y*5.+uSeed*.013);
  vec2 scrapeAxis=vec2(cos(scrapeAngle),sin(scrapeAngle));
  float scrapeBand=.5+.5*sin(dot(scrapePoint,scrapeAxis)*(7.+uMaterialVariance*7.)+uSeed*.021+sin(dot(scrapePoint,vec2(-scrapeAxis.y,scrapeAxis.x))*3.5)*1.4);
  float peel=sdnoise(vec3(scrapePoint*vec2(3.5,7.5)+vec2(uSeed*.002),id*.011+uSeed*.009));
  float excavationField=.38*excavationGlobal+.24*excavationLocal+.24*scrapeBand+.14*peel+.12*(artPoint.y-.5);
  float excavationMask=smoothstep(.34,.72,excavationField);
  artOpacity*=mix(1.,mix(.42,1.,excavationMask),uExcavationDepth*(1.-heroMask*.92));
  materialAlpha*=mix(.76,1.,uAnchorPresence*max(hierarchyHero,isAnchor));
  vec3 architecturalColor=sdArtColour(clamp((aColor.rgb-.5)*(1.+.12*protect*uDetailClarity)+.5,0.,1.),artPoint,heroMask);
  collageColor=vec4(architecturalColor,clamp(aColor.a*uOpacity*materialAlpha*translucency*hierarchyOpacity*artOpacity*clamp(abs(aMaterialWeight),.42,1.15),0.,.98));
  if(uLayer>.5&&uMorph<.00001){float layerGate=uLayer<1.5?dominantOpacityClass:(uLayer<2.5?mediumOpacityClass:fineOpacityClass);if(layerGate<.5){gl_Position=vec4(2.,2.,0.,1.);vColor=vec4(0.);return;}collageColor.a*=uLayer<1.5?mix(.76,1.,uAnchorPresence):(uLayer<2.5?.94:.86);}
  float stagger=.32*(.65*h2.y+.35*uv.y);
  morphWeight=smoothstep(stagger,stagger+.68,uMorph);
  vShape=mix(uSharpness,0.,softness);
  if(uMorph<=.00001){gl_Position=collagePos;vColor=collageColor;return;}
 }
 // Original capture is the endpoint, never a second image or overlay.
 float galleryScale=1.;vec3 center=p;
 if(uSourceTotal>1.&&uOriginalSource<0.){float cols=ceil(sqrt(uSourceTotal)),rows=ceil(uSourceTotal/cols);galleryScale=.88/max(cols,rows);vec2 cell=vec2(mod(aSourceId,cols),floor(aSourceId/cols));center=p*galleryScale+vec3((cell+.5-vec2(cols,rows)*.5)*2.2*galleryScale,0.);}
 float sourceVisible=(uOriginalSource<0.||abs(aSourceId-uOriginalSource)<.5)?1.:0.;float phi=0.;vec3 deform=vec3(1.);vec3 axis=vec3(0.,0.,1.);
 vec3 d=center-uEye;vec3 view=vec3(dot(d,uRight),dot(d,uUp),dot(d,uForward));
 if(view.z<.025){gl_Position=mix(collagePos,vec4(2.,2.,0.,1.),morphWeight);vColor=vec4(collageColor.rgb,collageColor.a*(1.-morphWeight));return;}
 float focal=.5*uResolution.y/tan(uFov*.5),iz=1./view.z;
 // Project all three oriented covariance axes through the perspective Jacobian.
 vec3 ss=min(aScale,vec3(.055))*galleryScale;vec4 q=normalize(aQuat);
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
 float detRoot=sqrt(max(.000001,a*c-b*b)),denom=sqrt(max(.000001,a+c+2.*detRoot));
 vec2 basisX=vec2(a+detRoot,b)/denom,basisY=vec2(b,c+detRoot)/denom;
 vec2 corner=vec2((gl_VertexID&1)==0?-1.:1.,(gl_VertexID&2)==0?-1.:1.);
 vec2 extent=3.*min(1.,90./max(.001,3.*sqrt(l1)))*(basisX*corner.x+basisY*corner.y);
 vec2 pixel=view.xy*focal*iz+extent;
 vec4 targetPos=vec4(pixel*2./uResolution,0.,1.);
 gl_Position=mix(collagePos,targetPos,morphWeight);
 vLocal=corner*3.;vColor=mix(collageColor,vec4(aColor.rgb,aColor.a*sourceVisible),morphWeight);vShape=vShape*(1.-morphWeight);
}
`;
export const fragment=`#version 300 es
precision highp float;
in vec2 vLocal;in vec4 vColor;in float vShape;out vec4 outColor;
void main(){float d=dot(vLocal,vLocal);if(d>9.)discard;float g=exp(-.5*d);float a=vColor.a*mix(g,pow(g,1.22),vShape);if(a<.008)discard;outColor=vec4(vColor.rgb,clamp(a,0.,.98));}
`;
