export function shader(count=12){
const uniforms=Array.from({length:count},(_,i)=>'uniform vec4 uAnchor'+i+';uniform vec4 uMaterial'+i+';').join('\n');
const probes=Array.from({length:count},(_,i)=>'gather(p,uAnchor'+i+',uMaterial'+i+',centre,tint,weight,activity);').join('\n');
return uniforms+`
uniform float uTime,uStrength,uComplexity,uSeed,uSpeed,uLayer,uLatent,uReturn,uLook,uLight,uHaze,uGrade;
uniform vec3 uActs,uEye;
vec3 originalP,normalAxis,localTint;
float stress,angle,localActivation,lightField;
vec2 spin(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c)*p;}
void gather(vec3 p,vec4 a,vec4 m,inout vec3 centre,inout vec3 tint,inout float weight,inout float activation){
 if(a.w<.01)return;
 vec3 d=p-a.xyz;float r=length(d)/max(a.w,.2);
 float w=exp(-r*r*2.4)*m.w;
 centre+=a.xyz*w;tint+=m.rgb*w;weight+=w;activation=max(activation,w);
}
void modifySplatCenter(inout vec3 p){
 originalP=p;vec3 centre=vec3(0.),tint=vec3(0.);float weight=0.,activity=0.;
 `+probes+`
 centre=weight>.0001?centre/weight:p;localTint=weight>.0001?tint/weight:vec3(.6,.6,.6);
 vec3 q=p-centre;float time=uTime*uSpeed,side=tanh((p.x-.15)*5.);
 float envelope=smoothstep(-6.,-4.8,p.z)*(1.-smoothstep(3.2,4.3,p.z))*(1.-smoothstep(1.6,3.,abs(p.x-.15)));
 float reach=smoothstep(.015,.70,activity),e=uStrength*envelope;
 float phase=time*.48-p.z*1.35+uSeed;
 float front=.5+.5*sin(phase),slow=.5+.5*sin(time*.28+centre.z*.9);
 float fold=sin(p.z*1.8+time*.37)+.28*sin(p.y*3.6-time*.32);
 // Compression: layered surfaces fold into a long relief with a travelling wave.
 float band=p.y*(5.+uComplexity*5.)+.46*sin(p.z*1.9);
 float cohort=floor(band),f=fract(band);
 float crease=smoothstep(.06,.24,f)*(1.-smoothstep(.78,.96,f));
 vec3 compress=p;
 compress.z=mix(p.z,centre.z+(p.z-centre.z)*.28,.85);
 compress.x=mix(p.x,.15+side*.22,.52)+side*.64*sin(cohort*.72+phase*.55)*crease;
 compress.y+=.24*sin(p.z*2.1+cohort*.6-time*.55);
 // Vortex: spatially coherent flow about measured density centres; unaffected areas remain readable.
 float radius=length(q),a=(1.65+1.35*slow)*exp(-radius*.48)*side;
 vec3 v=q;v.xz=spin(v.xz,a);v.xy=spin(v.xy,a*.44);v*=.40+.30*front;
 vec3 vortex=centre+v+vec3(-side*.42,-.24*front,.22*sin(phase));
 // Bloom: long architectural folds open into nested petals, with controlled negative space.
 float petals=.5+.5*sin(p.z*2.3+p.y*2.5-time*.53);
 float theta=(1.12+.86*petals)*fold;
 vec3 bloom=vec3(p.x-.15,p.y+.25,p.z);
 bloom.xy=spin(bloom.xy,theta);
 bloom.xy*=1.12+.42*petals;
 bloom.xy+=vec2(.15,-.25);
 bloom.y-=.55*(.3+.7*petals)*sin(p.z*1.2-time*.27);
 bloom.z+=.42*sin(p.z*2.9+time*.36);
 // Restoration: coherent bands retain different memories of the preceding fold.
 float delay=mod(cohort+10.,5.)*.48*uLayer;
 float residue=sin(phase-delay)*(.23+.38*reach);
 vec3 restore=p+vec3(-side*residue,.22*sin(time*.35+cohort*.51-delay),.36*residue);
 vec3 delta=(compress-p)*uActs.x*(.50+.50*reach)+(vortex-p)*uActs.y*reach+(bloom-p)*uActs.z*(.63+.37*reach)+(restore-p)*uReturn;
 delta+=uLatent*vec3(.10*fold,.08*sin(phase),.12*front);
 float total=max(1.,uActs.x+uActs.y+uActs.z+uReturn);
 delta*=e/total;
 // Fine structure only follows broad deformation, avoiding noisy per-point flicker.
 delta+=vec3(sin(p.z*8.+p.y*4.+time*.34),sin(p.z*5.-p.x*6.-time*.27),sin(p.y*6.+p.x*4.+time*.3))*.055*uComplexity*e*min(1.,length(delta));
 stress=length(delta);localActivation=clamp((uActs.x*.55+uActs.y*.85+uActs.z+uReturn*.25)*reach,0.,1.);
 lightField=reach*(.26+.74*front)*(.20+.8*localActivation);
 angle=e*(theta*uActs.z+a*uActs.y*reach+.38*fold*uActs.x+.2*residue*uReturn)/total;
 normalAxis=normalize(vec3(.12*uActs.y,.65*uActs.y,1.));
 p+=delta;
}
vec4 qm(vec4 a,vec4 b){return vec4(a.w*b.xyz+b.w*a.xyz+cross(a.xyz,b.xyz),a.w*b.w-dot(a.xyz,b.xyz));}
void modifySplatRotationScale(vec3 a,vec3 b,inout vec4 rotation,inout vec3 scale){
 float h=angle*.5;rotation=normalize(qm(vec4(normalAxis*sin(h),cos(h)),rotation));
 float k=min(stress,1.8)*uComplexity;scale*=vec3(1.+.18*k,max(.55,1.-.16*k),1.+.25*k);
}
void modifySplatColor(vec3 p,inout vec4 col){
 vec3 rgb=clamp(col.rgb,0.,1.);
 float l=dot(rgb,vec3(.2126,.7152,.0722));
 vec3 base=rgb,hot=vec3(.95,.64,.38),cool=vec3(.62,.76,1.);
 if(uLook<.5){base=mix(vec3(l),rgb,.78)*vec3(.78,.86,1.03);base*=.62;hot=mix(hot,localTint,.30);}
 else if(uLook<1.5){base=mix(vec3(l),rgb,.23)*vec3(.98,.97,.92)*.90;hot=vec3(1.,.93,.76);cool=vec3(.82,.86,.90);}
 else {base=mix(vec3(l),rgb,1.18)*.88;hot=mix(vec3(1.,.79,.52),localTint,.70);cool=vec3(.72,.84,1.);}
 vec3 accent=mix(cool,hot,.35+.65*localActivation);
 float glow=uLight*lightField*(.28+.72*clamp(stress,0.,1.));
 vec3 lit=base*(.76+.8*glow)+accent*(.17*glow);
 lit=mix(rgb,lit,uGrade);
 float distanceToEye=length(p-uEye);
 float fog=1.-exp(-max(0.,distanceToEye-.55)*uHaze*.16);
 col.rgb=clamp(mix(lit,vec3(.055,.074,.095),fog),0.,1.);
}
`;
}