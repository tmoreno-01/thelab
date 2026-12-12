import * as THREE from '../v.01/three/three.module.min.js';

// Integer texture layout is documented by build/pack.py. Only indices move
// between frames. Standard source-over compositing works on the sorted quads.
const vertexShader=`
  precision highp usampler2D;
  uniform highp usampler2D forest;
  uniform vec2 resolution;
  uniform float time, breath, density, dots, passage;
  uniform vec4 pulse[6], colour[6];
  attribute uint splatID;
  varying vec2 uvSigma;
  varying vec4 paint;
  varying vec3 glow;
  varying vec2 signet;
  vec3 unpack3(uint v){
    return vec3(uvec3(v,v>>8u,v>>16u)&255u);
  }
  // SOG's shortened quaternion is ordered w,x,y,z. Rotate the local
  // ellipsoid into our Y-up scan coordinates and scale each principal axis.
  mat3 frame(uvec4 data) {
    vec3 t=(unpack3(data.z)/255.-.5)*1.41421356;
    float a=sqrt(max(.0,1.-dot(t,t)));
    uint k=data.y>>30u;
    vec4 q=k==0u?vec4(a,t):k==1u?vec4(t.x,a,t.yz):k==2u?vec4(t.xy,a,t.z):vec4(t,a);
    float w=q.x,x=q.y,y=q.z,z=q.w;
    vec3 s=exp(vec3(uvec3(data.y>>16u,data.y>>23u,data.z>>24u)&127u)*.1-11.);
    vec3 turn=vec3(-1.,-1.,1.);
    return mat3(
       turn*vec3(1.-2.*(y*y+z*z),2.*(x*y+w*z),2.*(x*z-w*y))*s.x,
       turn*vec3(2.*(x*y-w*z),1.-2.*(x*x+z*z),2.*(y*z+w*x))*s.y,
       turn*vec3(2.*(x*z+w*y),2.*(y*z-w*x),1.-2.*(x*x+y*y))*s.z
    );
  }
  void main() {
    uvec4 data=texelFetch(forest,ivec2(int(splatID&2047u),int(splatID>>11u)),0);
    vec3 p=(vec3(uvec3(data.x,data.x>>16u,data.y)&65535u)-32768.)/1024.;
    vec3 centre=(viewMatrix*vec4(p,1.)).xyz;
    float depth=-centre.z;
    if(depth<.065) {gl_Position=vec4(2.,2.,2.,1.);return;}
    vec3 base=unpack3(data.w)/225.;
    float alpha=float(data.w>>24u)/255.;
    float seed=fract(float((splatID*747796405u+2891336453u)>>8u)/16777216.);
    float phase=dot(p,vec3(2.12,3.11,-2.63));
    float variation=.5+.5*sin(phase+sin(p.x*5.74-p.y*4.1)+time*.83);
    float key=dot(base,vec3(.25,.63,.12));

    vec3 heat=vec3(0.);
    float signal=0.;
    for(int i=0;i<6;i++){
      vec3 v=p-pulse[i].xyz;
      float r2=dot(v,v);
      float pool=1./(1.+r2*8.1);
      float distance=sqrt(r2);
      float front=(distance-colour[i].w)*12.;
      float echo=1./(1.+front*front);
      float strength=pulse[i].w;
      heat+=colour[i].rgb*strength*(pool*(.44+pool*.31)+.15*echo);
      signal+=strength*(pool*.75+echo);
    }
    float nearPath=-(p.x+p.z)*.70710678;
    float wind=sin(p.z*1.71+sin(p.x*2.3)+time*.68);
    // Sheets of light run against the direction of travel. Each sample
    // responds at its own height on the hillside and its own leaf colour.
    float height=p.y-.211*nearPath;
    float fold=nearPath-passage+.55*wind+.53*height;
    float front=mod(fold+8.215,16.43)-8.215;
    float crest=exp(-front*front*1.28)*(1.-smoothstep(6.,13.,depth));
    float leaf=clamp((base.g-base.r)*6.+key*.5,0.,1.);
    float lace=sin(p.y*7.2+p.z*2.9+sin(p.x*3.3+time*.42)*2.+time*.76);
    float current=sin(.76*nearPath-.74*time+1.82*height+.85*wind+.33*lace);
    float canopy=smoothstep(.53,.985,current)*(.3+.70*leaf)*(.45+.55*variation);
    float respond=clamp(signal+crest+.89*canopy,0.,1.);
    float flicker=.5+.5*sin(seed*816.4+time*(2.+seed*2.8)+phase);
    float lift=smoothstep(.75,1.,seed)*respond;
    // One continuous primitive changes from its measured covariance into a
    // luminous grain. A small fraction lift off the branch, then settle back.
    float fall=smoothstep(.90,1.,seed)*sin(time*1.38+seed*124.);
    vec3 offset=lift*vec3(.056*wind+.045*fall,.10*flicker,.026*cos(phase+time));
    centre+=mat3(viewMatrix)*offset*(1.-dots);

    // Project the 3D covariance through the perspective Jacobian. The
    // eigenvectors of the resulting 2x2 form the two screen-space axes.
    float f=projectionMatrix[1][1]*resolution.y*.5;
    mat3 L=mat3(viewMatrix)*frame(data);
    vec2 slopes=clamp(centre.xy/depth,vec2(-1.65),vec2(1.65));
    vec3 j0=vec3(1.,0.,slopes.x)*L*(f/depth);
    vec3 j1=vec3(0.,1.,slopes.y)*L*(f/depth);
    float aa=dot(j0,j0)+.30, ab=dot(j0,j1), bb=dot(j1,j1)+.30;
    float mid=.5*(aa+bb);
    float radius=length(vec2(.5*(aa-bb),ab));
    vec2 dir=vec2(ab,mid+radius-aa);
    dir=dot(dir,dir)<1e-12?vec2(1.,0.):normalize(dir);
    vec2 sigma=min(vec2(140.),sqrt(max(vec2(.1),mid+vec2(radius,-radius))))*density;
    float baseFade=smoothstep(.065,.31,depth);
    float fragment=smoothstep(.27,.94,respond)*smoothstep(.35,.91,seed);
    float pointness=max(dots,fragment);
    float px=clamp(resolution.y/920.,.58,2.2);
    float rune=smoothstep(.986,.998,seed)*smoothstep(.24,.76,respond);
    float grain=px*(.36+seed*.24+.34*flicker+.27*respond+1.68*rune);
    sigma=mix(sigma,vec2(grain),pointness);
    alpha=mix(alpha,min(1.,.48+alpha*.69),pointness);
    vec2 q=position.xy*min(3.12,sqrt(2.*log(1.+alpha*245.)));
    vec2 corner=mat2(dir,vec2(-dir.y,dir.x))*(q*sigma);
    vec4 clip=projectionMatrix*vec4(centre,1.);
    clip.xy+=corner*2./resolution*clip.w;
    gl_Position=clip;
    uvSigma=q;

    // Dusk grade, scattered air and localized reflected light in world space.
    float green=clamp((base.g-base.r)*3.6,0.,1.);
    vec3 grey=mix(vec3(key),base,.51);
    vec3 ambient=grey*vec3(.66,.75,.81);
    ambient*=mix(vec3(1.13,.94,.86),vec3(.64,1.05,1.04),green);
    ambient=pow(max(ambient,0.),vec3(1.28))*(.60+.29*breath+.18*variation);
    ambient*=vec3(.79,.78,.91);
    float copper=smoothstep(.02,.15,base.r-base.b)*(.5+.5*sin(.26*time-1.));
    ambient=mix(ambient,grey.r*vec3(.62,.345,.121)*(.55+.26*breath),copper*.72);
    ambient+=vec3(.037,.091,.144)*smoothstep(2.,14.,depth);
    ambient*=1.-.31*crest;
    vec3 reflected=(.08+.46*base+.50*key)*(.38+variation*.78)*heat;
    vec3 ion=mix(vec3(.105,.57,.71),vec3(.68,.88,1.),variation);
    vec3 amber=mix(vec3(.87,.177,.042),vec3(1.,.74,.18),
                   smoothstep(-.32,.68,height+.31*wind));
    vec3 tint=mix(amber,ion,smoothstep(-.62,.56,sin(.33*time+height+wind*.61)));
    float dapple=.22+.78*smoothstep(-.35,.93,lace+key-.27);
    vec3 sweep=(.34*crest*ion+.78*canopy*tint)*dapple;
    vec3 emission=(heat+sweep)*(fragment*(.58+flicker*1.52)+.07*respond);
    vec3 c=mix(ambient,grey*vec3(.58,.82,.98),dots);
    glow=emission+sweep*key*.61+ion*crest*.041;
    paint=vec4(c+reflected,alpha*baseFade);
    signet=vec2(rune,seed);
  }`;

const fragmentShader=`
  varying vec2 uvSigma;
  varying vec4 paint;
  varying vec3 glow;
  varying vec2 signet;
  void main(){
    float r=dot(uvSigma,uvSigma);
    float mask=exp(-.5*r);
    if(signet.x>.01){
      vec2 d=abs(uvSigma);
      float outline=signet.y>.994 ? max(d.x,d.y) : sqrt(r);
      mask=mix(mask,1.-smoothstep(.10,.57,abs(outline-1.53)),signet.x);
    }
    float opacity=min(.997,paint.a*mask);
    if(opacity<.0039) discard;
    gl_FragColor=vec4(paint.rgb+glow,opacity);
  }`;

const block=327680;
export function splats(scene,uniforms,small,redraw) {
  const levels=small?3:5, capacity=block*levels;
  const data=new Uint32Array(capacity*4);
  const tex=new THREE.DataTexture(data,2048,capacity/2048,THREE.RGBAIntegerFormat,THREE.UnsignedIntType);
  tex.internalFormat='RGBA32UI';
  uniforms.forest={value:tex};
  const shape=new THREE.InstancedBufferGeometry();
  const quad=new THREE.PlaneGeometry(2,2);
  shape.setIndex(quad.index);
  shape.setAttribute('position',quad.attributes.position);
  const index=new THREE.InstancedBufferAttribute(new Uint32Array(capacity),1);
  index.gpuType=THREE.IntType;
  index.setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute('splatID',index);
  shape.instanceCount=0;
  const mat=new THREE.ShaderMaterial({
    uniforms,vertexShader,fragmentShader,transparent:true,depthWrite:false,depthTest:false
  });
  const cloud=new THREE.Mesh(shape,mat);
  cloud.frustumCulled=false;
  scene.add(cloud);

  const worker=new Worker(new URL('./sort.js',import.meta.url));
  worker.postMessage({capacity});
  let loaded=0, busy=false, buffer, first=true, ready, fail;
  const started=new Promise((resolve,reject)=>{ready=resolve;fail=reject;});
  let lastEye=new THREE.Vector3(100,0,0), lastRotation=new THREE.Quaternion(), lastFocal=0, lastVertical=0, token=0;
  worker.onerror=fail;
  worker.onmessage=({data:reply})=>{
    busy=false;
    buffer=reply.order.buffer;
    if(reply.token!==token)return;
    index.array.set(reply.order.subarray(0,reply.n));
    index.clearUpdateRanges();
    index.addUpdateRange(0,reply.n);
    index.needsUpdate=true;
    shape.instanceCount=reply.n;
    uniforms.density.value=1+.075*(5-reply.count/block);
    if(first){first=false;ready();}
    redraw();
  };
  function sort(camera) {
    if(busy||!loaded)return;
    const p=camera.projectionMatrix.elements;
    if(lastFocal===p[0] && lastVertical===p[5] && lastEye.distanceToSquared(camera.position)<.0025 &&
        lastRotation.angleTo(camera.quaternion)<.008)return;
    lastEye.copy(camera.position);
    lastRotation.copy(camera.quaternion);
    lastFocal=p[0];
    lastVertical=p[5];
    busy=true;
    worker.postMessage({view:camera.matrixWorldInverse.elements,fx:p[0],fy:p[5],buffer,token},
      buffer?[buffer]:[]);
    buffer=null;
  }
  async function load(onProgress) {
    for(let i=0;i<levels;i++){
      const response=await fetch(new URL('forest-'+i+'.bin',import.meta.url));
      if(!response.ok)throw new Error('Missing forest data '+i);
      const chunk=new Uint32Array(await response.arrayBuffer());
      if(chunk.length!==block*4)throw new Error('Incomplete forest data '+i);
      data.set(chunk,i*block*4);
      loaded+=block;
      worker.postMessage({chunk},[chunk.buffer]);
      tex.needsUpdate=true;
      lastFocal=0;
      onProgress(loaded,capacity);
      if(i===0)await started;
    }
  }
  const centre=(i,v)=>v.set(((data[i*4]&65535)-32768)/1024,
    ((data[i*4]>>>16)-32768)/1024,((data[i*4+1]&65535)-32768)/1024);
  return {load,sort,started,centre,data,get count(){return loaded;},
    reset(){lastFocal=0;token++;shape.instanceCount=0;}};
}
