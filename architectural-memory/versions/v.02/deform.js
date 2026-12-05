export const shader = (count=12) => {
 const declarations=Array.from({length:count},(_,i)=>'uniform vec4 uAnchor'+i+'; uniform vec4 uMaterial'+i+';').join('\n');
 const probes=Array.from({length:count},(_,i)=>'probe(p,uAnchor'+i+',uMaterial'+i+',best,anchor,energy,reach);').join('\n');
 return declarations+`
 uniform float uTime,uStrength,uComplexity,uPhase,uEnvelope,uAct,uLayer,uSeed,uGrade,uSpeed;
 vec3 remembered;float localStress;float localAngle;vec3 localAxis;
 const float PI=3.14159265359;
 float n1(vec3 p){return sin(dot(p,vec3(12.9898,78.233,37.719)));}
 vec2 spin(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c)*p;}
 void probe(vec3 p,vec4 a,vec4 m,inout float best,inout vec3 center,inout float energy,inout float reach){
  if(a.w<.01)return;
  vec3 d=p-a.xyz;float q=dot(d,d)/(a.w*a.w)*(1.15-.25*m.w);
  if(q<best){best=q;center=a.xyz;energy=m.w;reach=a.w;}
 }
 void modifySplatCenter(inout vec3 p){
  remembered=p;float best=1e9,energy=.5,reach=1.;vec3 anchor=vec3(0.,-.3,0.);
  `+probes+`
  vec3 q=p-anchor;float time=uTime*uSpeed,phase=uPhase*6.2831853;
  float bounds=smoothstep(-6.0,-4.9,p.z)*(1.-smoothstep(3.1,4.2,p.z));
  bounds*=1.-smoothstep(1.7,2.8,abs(p.x-.2));
  float radius=length(q);float wave=.5+.5*sin(time*.66-radius*3.8+anchor.z*1.3+uSeed);
  float influence=(.53+.47*exp(-best*.62))*bounds;
  float e=uEnvelope*uStrength*influence;
  float detail=uComplexity;float w=sin(p.z*3.8+p.y*5.1+time*.72+uSeed);
  float side=p.x<.15?-1.:1.;
  vec3 target=p;localAngle=0.;localAxis=vec3(0.,1.,0.);
  // Six continuous transformations, all evaluated on original Gaussian centres.
  if(uAct<.5){
   // Accordion: the alley bends into a double helix, with captured surfaces turning overhead.
   float a=(1.18*sin(p.z*2.1+time*.69)+.55*sin(p.y*3.7-time*.31))*e;
   vec2 v=spin(vec2(p.x-.15,p.y+.24),a);
   target.xy=v+vec2(.15,-.24);target.z=p.z+.75*sin(p.z*3.6+time*.4)*e;
   target.x+=.55*sin(p.z*2.6+time*.7)*e;localAngle=a;localAxis=vec3(0.,0.,1.);
  }else if(uAct<1.5){
   // Implosion: measured sites draw nearby brick and paint into vortices, then eject them.
   float a=e*(1.8+1.5*wave)/(1.+radius*.37);
   vec3 v=q;v.xz=spin(v.xz,a*side);v.xy=spin(v.xy,a*.6);
   v*=max(.13,1.-.73*min(e,1.)*(.55+.45*wave));
   target=anchor+v+vec3(-side*.62,.48*sin(phase),.5*w)*e;
   localAngle=a*side;localAxis=normalize(vec3(.25,1.,.45));
  }else if(uAct<2.5){
   // Stratigraphic shearing: alternating sampled layers unweave into long, moving ribbons.
   float coordinate=p.y*(7.+7.*detail)+.65*sin(p.z*2.2);
   float band=floor(coordinate),f=fract(coordinate);
   float s=sin(band*2.399+anchor.z*1.9+uSeed);
   float strip=smoothstep(.03,.16,f)*(1.-smoothstep(.84,.97,f));
   float cascade=sin(time*.83+p.z*2.8+band*.45);
   target=p+vec3(-side*(.65+1.05*strip)*cascade,s*.48,1.2*s+wave*.45)*e;
   target.y+=sin(p.z*5.+band*.8+time)*.25*e;localAngle=1.35*cascade*e;localAxis=vec3(0.,0.,1.);
  }else if(uAct<3.5){
   // Recursion: nested shells revolve around the actual measured architectural centres.
   float band=floor(radius*(5.+detail*8.));
   float layer=mod(band,4.);float rphase=time*.53+layer*1.57;
   vec3 v=q;v.xz=spin(v.xz,e*(layer-1.5)*1.55+e*sin(rphase));
   v.yz=spin(v.yz,e*.85*cos(rphase));v*=1.+e*(.35+.26*layer);
   target=anchor+v+e*vec3(-side*.35*sin(rphase),.33*cos(rphase),.34*sin(rphase*1.3));
   localAngle=e*(layer-1.5)*1.55;localAxis=vec3(0.,1.,0.);
  }else if(uAct<4.5){
   // Architectural inversion: rolling vertical waves pull walls through the corridor and ceiling.
   float a=e*(2.5*sin(p.z*1.4-time*.67)+.55*sin(radius*5.));
   vec3 v=vec3(p.x-.15,p.y+.25,p.z);
   v.xy=spin(v.xy,a);v.xz=spin(v.xz,.24*e*sin(v.z*1.5+time));
   target=v+vec3(.15,-.25,0.);target.y+=.55*e*sin(p.z*2.4+time*.35);
   localAngle=a;localAxis=vec3(0.,0.,1.);
  }else{
   // Reassembly: alternating cohorts remember different times and spring through their original centres.
   float cohort=floor((p.y+.8*sin(p.z*1.8))*8.);
   float lag=mod(cohort,5.)*.41*uLayer;
   float a=sin(time*.75-radius*2.4-lag+uSeed);
   float pull=sin(time*.45+p.z*1.15-lag);
   vec3 v=q;v.xy=spin(v.xy,e*a*1.65);v.xz=spin(v.xz,e*pull*1.2);
   target=anchor+v*(1.+.55*e*a)+e*vec3(-side*.8*a,.6*pull,.8*a);
   localAngle=e*a*1.65;localAxis=vec3(0.,0.,1.);
  }
  // A second spatial frequency breaks rigid planes without random per-frame jitter.
  float micro=detail*.12*e*(.5+.5*energy);
  target+=micro*vec3(sin(p.y*11.+p.z*7.+time),sin(p.z*9.-p.x*8.+time*.7),cos(p.x*12.+p.y*6.-time*.65));
  localStress=length(target-p);p=target;
 }
 vec4 quatmul(vec4 a,vec4 b){return vec4(a.w*b.xyz+b.w*a.xyz+cross(a.xyz,b.xyz),a.w*b.w-dot(a.xyz,b.xyz));}
 void modifySplatRotationScale(vec3 a,vec3 b,inout vec4 rotation,inout vec3 scale){
  float halfAngle=localAngle*.5;
  rotation=normalize(quatmul(vec4(localAxis*sin(halfAngle),cos(halfAngle)),rotation));
  float stretch=min(localStress,2.5)*uComplexity;
  scale*=vec3(1.+stretch*.18,max(.55,1.-stretch*.13),1.+stretch*.28);
 }
 void modifySplatColor(vec3 p,inout vec4 col){
  // Preserve captured colour; optional contrast accent only, no generated particles or paint.
  float lift=1.+min(localStress,2.)*.13*uGrade;
  col.rgb=clamp(pow(max(col.rgb,vec3(0.)),vec3(1.-.17*uGrade))*lift,0.,1.);
 }`;
};