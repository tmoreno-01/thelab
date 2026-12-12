// Screen coordinates on the reference camera's image plane, projected back into
// the grove. Depth encodes relative inverse distance. Scene units stay consistent
// for the relief, the moving samples and the paths that travel between trees.
import * as THREE from './three/three.module.min.js';

export const COUNT = 8;
export const url = file => new URL(file, import.meta.url).href;
const texture = new THREE.TextureLoader();
const noise = new THREE.DataTexture(
  Uint8Array.from({length:256*256}, () => Math.random()*256),256,256,THREE.RedFormat);
noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
noise.magFilter = noise.minFilter = THREE.LinearFilter;
noise.needsUpdate = true;

export function uniforms() {
  return {
    time: {value:0}, flow: {value:0}, tide: {value:0}, wave:{value:0}, treeScale:{value:1}, size: {value:1},
    wind: {value:noise}, albedo: {value:null}, depthMap: {value:null},
    source: {value:Array.from({length:COUNT}, () => new THREE.Vector4())},
    tint: {value:Array.from({length:COUNT}, () => new THREE.Vector4())},
  };
}

export async function grove(name) {
  const [colour, depth] = await Promise.all(['webp','png'].map(ext =>
    texture.loadAsync(url(name+'.'+ext))));
  const {width,height} = depth.image;
  const sample = document.createElement('canvas');
  sample.width = width;
  sample.height = height;
  const ctx = sample.getContext('2d');
  ctx.drawImage(depth.image,0,0);
  const bytes = ctx.getImageData(0,0,width,height).data;
  function read(x,y) {
    const i = THREE.MathUtils.clamp(Math.round(x*(width-1)),0,width-1);
    const j = THREE.MathUtils.clamp(Math.round((1-y)*(height-1)),0,height-1);
    return bytes[(j*width+i)*4]/255;
  }
  function project(x,y,out,lift=0,d=read(x,y)) {
    const z = 3.6 / (.45+1.05*d) - lift;
    return out.set((x-.5)*1.64*z,(y-.5)*.82*z,-z);
  }
  return {colour,depth,read,project};
}

const field = `
  uniform sampler2D albedo, depthMap, wind;
  uniform float time, flow, tide, wave, size;
  uniform vec4 source[${COUNT}], tint[${COUNT}];
  float hash(vec2 p) {
    vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    p3+=dot(p3,p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
  }
  float air(vec2 p) { return texture2D(wind,p/256.).r; }
  float mist(vec2 p) {
    return air(p)*.52+air(p*2.04+3.)*.28+air(p*4.27)*.14+air(p*9.3)*.06;
  }
  vec3 project(vec2 p,float d) {
    return vec3((p-.5)*vec2(1.64,.82),-1.)*(3.6/(.45+1.05*d));
  }
  // A slow gust propagates through successive depths of the forest. Each
  // front exposes different points in the cloud as it moves through.
  float current(vec2 st, float d, float gust) {
    float x=st.x+.19*d+.13*gust+.04*sin(st.y*8.+time*.4);
    float distanceToFront=abs(x-wave);
    return 1.-smoothstep(.014,.175,distanceToFront);
  }
  // A diffuse pool on the bark, a bright heart and a moving pressure front.
  // The distance in depth keeps crests on the same branch as the source.
  vec3 exchange(vec3 samplePos, float disturbance) {
    vec3 e=vec3(0.);
    for(int i=0;i<${COUNT};i++) {
      vec3 delta=(samplePos-source[i].xyz)*vec3(2.,1.,.80);
      float r=length(delta)*disturbance;
      float age=tint[i].a;
      float spot=1./(1.+r*r*114.);
      float front=(r-age*.43)*29.;
      float echo=1./(1.+front*front);
      e+=tint[i].rgb*source[i].w*(spot*(.43+spot*spot*1.12)+echo*.21);
    }
    return e;
  }
`;

const surfaceVS = field+`
  varying vec2 st;
  void main(){
    st=uv;
    vec3 p=project(uv,texture2D(depthMap,uv).r);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }
`;

const surfaceFS = field+`
  varying vec2 st;
  void main() {
    vec3 wood=texture2D(albedo,st).rgb;
    float d=texture2D(depthMap,st).r;
    float lum=dot(wood,vec3(.25,.62,.13));
    vec2 a=st*vec2(2.,1.);
    vec2 w=vec2(-flow*.035,d*2.+time*.014);
    float clouds=mist(a*5.+w);
    float fleck=mist(a*56.+w*2.3);
    float canopy=smoothstep(.38,.76,clouds*.74+fleck*.26);
    vec3 e=exchange(vec3(st,d),.72+.62*fleck);
    // Work in display-referred values. Damp ambient light, warm reflected light
    // on the ground, blue air in the gaps between the trunks.
    float night=.5+.5*cos(time*.208-.4);
    float farAir=1.-smoothstep(.03,.37,d);
    vec3 grade=mix(mix(vec3(1.,.84,.68),vec3(.60,.77,.91),night),vec3(1.06,.86,.74),smoothstep(.64,.94,1.-st.y));
    vec3 ambient=mix(vec3(lum),wood,.83)*grade;
    ambient*=.38+.21*tide+.36*canopy;
    ambient+=vec3(.024,.060,.087)*farAir*clouds;
    float shafts=mist(vec2(a.x-.46*a.y,a.y*.062)*18.+w*.53);
    ambient+=mix(vec3(.16,.13,.064),vec3(.082,.17,.20),night)*farAir*smoothstep(.46,.89,shafts)*(.48+tide*.5);
    float front=current(st,d,fleck);
    ambient*=1.-.38*front;
    ambient+=mix(vec3(.11,.077,.061),vec3(.04,.082,.12),night)*front*fleck;
    vec3 reflected=(.13+wood*1.24+lum*.81)*(.21+fleck*fleck*1.89);
    vec3 c=ambient+e*reflected;
    gl_FragColor=vec4(c,1.);
  }
`;

const sampleVS = field+`
  varying vec3 radiance;
  varying float hollow, box;
  void main(){
    vec2 st=position.xy;
    float seed=position.z;
    float d=texture2D(depthMap,st).r;
    vec3 wood=texture2D(albedo,st).rgb;
    vec3 p=project(st,d);
    float gust=air(st*vec2(32.,13.)+vec2(-flow*.44,d*8.));
    vec3 e=exchange(vec3(st,d),.70+.65*gust);
    float front=current(st,d,gust);
    float strength=max(e.r,max(e.g,e.b));
    float sparkle=.5+.5*sin(time*(1.6+seed*3.)+seed*681.);
    float freed=smoothstep(.47,.96,seed)*smoothstep(.12,.90,strength+tide*.23+.67*front);
    float phase=fract(time*(.071+seed*.04)+seed*310.);
    float lift=freed*sin(phase*3.14159);
    float flutter=sin(time*.93+seed*112.+st.y*37.);
    p.xy+=-p.z*lift*vec2((gust-.48)*.13+flutter*.009,.055*phase+.009*flutter);
    p.z+=.014+lift*.25;
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    hollow=step(.996,seed)*smoothstep(.14,.31,strength);
    // An answering ripple runs through the leaf litter. A few box-shaped
    // returns resolve at the leading edge, then scatter into the undergrowth.
    float floorY=.163+.05*(d-.52)+.027*sin(22.*st.x+d*4.)+.024*gust;
    float ground=1.-smoothstep(.002,.059,abs(st.y-floorY));
    float swell=smoothstep(.25,.86,sin(.37*flow-1.5));
    float tideLine=ground*swell*smoothstep(-.48,.98,sin(16.*st.x-1.75*flow+d*4.+gust*3.));
    box=step(.982,seed)*smoothstep(.24,.82,tideLine);
    float r=.96+seed*.73+min(1.,strength)*sparkle*.81+hollow*(1.5+2.3*sparkle)+front*.53+box*3.4+tideLine*.75;
    gl_PointSize=max(1.,size*r*clamp(4.5/-mv.z,.82,1.4));
    radiance=(wood+.25)*(e*(.18+sparkle*sparkle*1.42)+wood*tide*.12);
    radiance*=.28+seed*seed*.88+hollow*.19;
    float pattern=sin(st.y*230.+st.x*41.+d*146.+time*1.76);
    vec3 tracer=mix(vec3(1.,.62,.22),vec3(.29,.84,1.),.5+.5*cos(time*.208));
    vec3 rootColour=mix(vec3(.77,.96,1.),vec3(1.,.44,.14),.5+.5*sin(flow*.27));
    radiance+=rootColour*tideLine*(.08+.49*seed*seed)*(.18+sparkle*1.4+box*.5);
    radiance+=tracer*(wood+.22)*front*(.17+.84*sparkle)*(.43+.56*smoothstep(-.45,.42,pattern));
  }
`;
const sampleFS = `
  varying vec3 radiance;
  varying float hollow, box;
  void main(){
    float r=length(gl_PointCoord-.5)*2.;
    float mask=mix(exp(-3.6*r*r),1.-smoothstep(.04,.32,abs(r-.74)),hollow);
    vec2 axis=abs(gl_PointCoord-.5);
    mask=mix(mask,1.-smoothstep(.03,.18,abs(max(axis.x,axis.y)-.35)),box);
    gl_FragColor=vec4(radiance*mask,1.);
  }
`;

export const additive = {
  depthWrite:false, transparent:true, blending:THREE.AdditiveBlending
};

export function relief(u,small) {
  const surface=new THREE.Mesh(
    new THREE.PlaneGeometry(1,1,small?288:512,small?144:256),
    new THREE.ShaderMaterial({uniforms:u,vertexShader:surfaceVS,
      fragmentShader:surfaceFS,side:THREE.DoubleSide,polygonOffset:true,
      polygonOffsetFactor:1,polygonOffsetUnits:1}));
  // A slightly irregular sampling lattice keeps the scanned texture visible
  // along a trunk. Samples lift out into the air as a signal reaches them.
  const n=small?440:816;
  const array=new Float32Array(n*n/2*3);
  let k=0;
  for(let j=0;j<n/2;j++) for(let i=0;i<n;i++){
    const jitter=Math.random()<.72?.27:1.0;
    array[k++]=(i+.5+jitter*(Math.random()-.5))/n;
    array[k++]=(j+.5+jitter*(Math.random()-.5))*2/n;
    array[k++]=Math.random();
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(array,3));
  const points=new THREE.Points(geometry,new THREE.ShaderMaterial({
    uniforms:u, vertexShader:sampleVS,fragmentShader:sampleFS,...additive
  }));
  surface.frustumCulled=points.frustumCulled=false;
  return new THREE.Group().add(surface,points);
}

// Dust close to the lens is deliberately out of focus. The few larger pieces
// tumble around an axis of their own and catch light along one folded edge.
export function air(u,small) {
  const geom=new THREE.BufferGeometry();
  const n=small?970:2100;
  const arr=Float32Array.from({length:3*n},()=>Math.random());
  geom.setAttribute('position',new THREE.BufferAttribute(arr,3));
  const mat=new THREE.ShaderMaterial({uniforms:u,...additive,
    vertexShader:field+`
      varying vec4 paint;
      varying float blur, turn;
      void main(){
        float id=hash(position.xy);
        float z=.64+position.z*5.8;
        float leaf=step(.975,id);
        float phase=flow*.32+id*365.;
        vec2 st=fract(position.xy+vec2(.0038,-.005-leaf*.063)*flow*(.53+id));
        st+=vec2(.014*sin(phase),.009*cos(phase*1.43));
        st=st*1.10-.05;
        vec3 pos=vec3((st-.5)*vec2(1.64,.82),-1.)*z;
        float d=clamp((3.6/z-.45)/1.05,0.,1.);
        vec3 light=exchange(vec3(st,d),.65);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
        blur=1.-smoothstep(.73,2.7,z);
        float blink=.5+.5*sin(phase*2.1+sin(id*649.)+flow);
        vec3 warm=mix(vec3(.42,.64,.70),vec3(.96,.64,.24),id);
        paint=vec4((warm*(.067+tide*.10+pow(blink,4.)*.49)+light)*(.4+id*.68),leaf);
        turn=phase*1.52+flow*1.37;
        gl_PointSize=size*(1.65+blink*1.63+blur*blur*9.+leaf*(7.+blur*14.));
      }`,
    fragmentShader:`
      varying vec4 paint;
      varying float blur, turn;
      void main(){
        vec2 p=(gl_PointCoord-.5)*2.;
        float alpha=exp(-dot(p,p)*3.8)/(1.+blur*3.);
        if(paint.a>.5){
          p=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*p;
          p.y=(p.y+.16*p.x*p.x)/(.08+.36*abs(cos(turn*1.8)));
          float leaf=abs(p.y)+p.x*p.x;
          alpha=(1.-smoothstep(.35,1.+blur*.43,leaf))*(.42+.44*step(0.,p.y));
        }
        gl_FragColor=vec4(paint.rgb*alpha,1.);
      }`
  });
  const motes=new THREE.Points(geom,mat);
  motes.frustumCulled=false;
  return motes;
}
