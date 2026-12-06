export function shader(count=12){
const uniforms=Array.from({length:count},(_,i)=>'uniform vec4 am4_uAnchor'+i+';uniform vec4 am4_uMaterial'+i+';').join('\n');
const probes=Array.from({length:count},(_,i)=>'am4_gather(p,am4_uAnchor'+i+',am4_uMaterial'+i+',centre,tint,weight,activity);').join('\n');
return uniforms+`
uniform float am4_uTime,am4_uStrength,am4_uComplexity,am4_uSeed,am4_uSpeed,am4_uLayer,am4_uLatent,am4_uReturn,am4_uLook,am4_uLight,am4_uHaze,am4_uGrade,am4_uGlow;
uniform vec3 am4_uActs,am4_uEye;
vec3 am4_normalAxis=vec3(0.,0.,1.),am4_localTint=vec3(.6);
float am4_stress=0.,am4_angle=0.,am4_localActivation=0.,am4_lightField=0.;
vec2 am4_spin(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c)*p;}
void am4_gather(vec3 p,vec4 a,vec4 m,inout vec3 centre,inout vec3 tint,inout float weight,inout float activation){
 if(a.w<.01)return;
 vec3 d=p-a.xyz;float r=length(d)/max(a.w,.2);
 float w=exp(-r*r*2.4)*m.w;
 centre+=a.xyz*w;tint+=m.rgb*w;weight+=w;activation=max(activation,w);
}
void modifySplatCenter(inout vec3 p){
 vec3 centre=vec3(0.),tint=vec3(0.);float weight=0.,activity=0.;
 `+probes+`
 centre=weight>.0001?centre/weight:p;am4_localTint=weight>.0001?tint/weight:vec3(.6,.6,.6);
 vec3 q=p-centre;float time=am4_uTime*am4_uSpeed,side=2.*smoothstep(-.20,.20,p.x-.15)-1.;
 float envelope=smoothstep(-6.,-4.8,p.z)*(1.-smoothstep(3.2,4.3,p.z))*(1.-smoothstep(1.6,3.,abs(p.x-.15)));
 float reach=smoothstep(.015,.70,activity),e=am4_uStrength*envelope;
 float phase=time*.48-p.z*1.35+am4_uSeed;
 float front=.5+.5*sin(phase),slow=.5+.5*sin(time*.28+centre.z*.9);
 float fold=sin(p.z*1.8+time*.37)+.28*sin(p.y*3.6-time*.32);
 // Compression: layered surfaces fold into a long relief with a travelling wave.
 float band=p.y*(5.+am4_uComplexity*5.)+.46*sin(p.z*1.9);
 float cohort=floor(band),f=fract(band);
 float crease=smoothstep(.06,.24,f)*(1.-smoothstep(.78,.96,f));
 vec3 compress=p;
 compress.z=mix(p.z,centre.z+(p.z-centre.z)*.28,.85);
 compress.x=mix(p.x,.15+side*.22,.52)+side*.64*sin(cohort*.72+phase*.55)*crease;
 compress.y+=.24*sin(p.z*2.1+cohort*.6-time*.55);
 // Vortex: spatially coherent flow about measured density centres; unaffected areas remain readable.
 float radius=length(q),a=(1.65+1.35*slow)*exp(-radius*.48)*side;
 vec3 v=q;v.xz=am4_spin(v.xz,a);v.xy=am4_spin(v.xy,a*.44);v*=.40+.30*front;
 vec3 vortex=centre+v+vec3(-side*.42,-.24*front,.22*sin(phase));
 // Bloom: long architectural folds open into nested petals, with controlled negative space.
 float petals=.5+.5*sin(p.z*2.3+p.y*2.5-time*.53);
 float theta=(1.12+.86*petals)*fold;
 vec3 bloom=vec3(p.x-.15,p.y+.25,p.z);
 bloom.xy=am4_spin(bloom.xy,theta);
 bloom.xy*=1.12+.42*petals;
 bloom.xy+=vec2(.15,-.25);
 bloom.y-=.55*(.3+.7*petals)*sin(p.z*1.2-time*.27);
 bloom.z+=.42*sin(p.z*2.9+time*.36);
 // Restoration: coherent bands retain different memories of the preceding fold.
 float delay=mod(cohort+10.,5.)*.48*am4_uLayer;
 float residue=sin(phase-delay)*(.23+.38*reach);
 vec3 restore=p+vec3(-side*residue,.22*sin(time*.35+cohort*.51-delay),.36*residue);
 vec3 delta=(compress-p)*am4_uActs.x*(.50+.50*reach)+(vortex-p)*am4_uActs.y*reach+(bloom-p)*am4_uActs.z*(.63+.37*reach)+(restore-p)*am4_uReturn;
 delta+=am4_uLatent*vec3(.10*fold,.08*sin(phase),.12*front);
 float total=max(1.,am4_uActs.x+am4_uActs.y+am4_uActs.z+am4_uReturn);
 delta*=e/total;
 // Fine structure only follows broad deformation, avoiding noisy per-point flicker.
 delta+=vec3(sin(p.z*8.+p.y*4.+time*.34),sin(p.z*5.-p.x*6.-time*.27),sin(p.y*6.+p.x*4.+time*.3))*.055*am4_uComplexity*e*min(1.,length(delta));
 am4_stress=length(delta);am4_localActivation=clamp((am4_uActs.x*.55+am4_uActs.y*.85+am4_uActs.z+am4_uReturn*.25)*reach,0.,1.);
 am4_lightField=reach*(.26+.74*front)*(.20+.8*am4_localActivation);
 am4_angle=e*(theta*am4_uActs.z+a*am4_uActs.y*reach+.38*fold*am4_uActs.x+.2*residue*am4_uReturn)/total;
 am4_normalAxis=normalize(vec3(.12*am4_uActs.y,.65*am4_uActs.y,1.));
 p+=delta;
}
vec4 am4_qm(vec4 a,vec4 b){return vec4(a.w*b.xyz+b.w*a.xyz+cross(a.xyz,b.xyz),a.w*b.w-dot(a.xyz,b.xyz));}
void modifySplatRotationScale(vec3 a,vec3 b,inout vec4 rotation,inout vec3 scale){
 float h=am4_angle*.5;rotation=normalize(am4_qm(vec4(am4_normalAxis*sin(h),cos(h)),rotation));
 float k=min(am4_stress,1.8)*am4_uComplexity;scale*=vec3(1.+.18*k,max(.55,1.-.16*k),1.+.25*k);
}
void modifySplatColor(vec3 p,inout vec4 col){
 vec3 rgb=clamp(col.rgb,0.,1.);
 float l=dot(rgb,vec3(.2126,.7152,.0722));
 vec3 base=rgb,hot=vec3(.95,.64,.38),cool=vec3(.62,.76,1.);
 if(am4_uLook<.5){base=mix(vec3(l),rgb,.78)*vec3(.78,.86,1.03);base*=.85;hot=mix(hot,am4_localTint,.30);}
 else if(am4_uLook<1.5){base=mix(vec3(l),rgb,.23)*vec3(.98,.97,.92)*.90;hot=vec3(1.,.93,.76);cool=vec3(.82,.86,.90);}
 else {base=mix(vec3(l),rgb,1.18)*.88;hot=mix(vec3(1.,.79,.52),am4_localTint,.70);cool=vec3(.72,.84,1.);}
 vec3 accent=mix(cool,hot,.35+.65*am4_localActivation);
 float glow=am4_uLight*am4_lightField*(.28+.72*clamp(am4_stress,0.,1.))*(1.+.3*am4_uGlow);
 vec3 lit=base*(.92+.8*glow)+accent*(.17*glow);
 lit=mix(rgb,lit,am4_uGrade);
 float distanceToEye=length(p-am4_uEye);
 float fog=1.-exp(-max(0.,distanceToEye-.55)*am4_uHaze*.16);
 col.rgb=clamp(mix(lit,vec3(.055,.074,.095),fog),0.,1.);
}
`;
}