import {frameWGSL} from './radiance.js'

export const opticsWGSL = frameWGSL + /* wgsl */ `
struct Pixel { @builtin(position) coord:vec4f, @location(0) uv:vec2f }
@vertex fn plane(@builtin(vertex_index) n:u32)->Pixel {
  let uv=vec2f(f32((n<<1u)&2u),f32(n&2u));
  return Pixel(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0,1),uv);
}

@group(0) @binding(1) var linearSampler:sampler;
@group(0) @binding(2) var scene:texture_2d<f32>;
@group(0) @binding(3) var shape:texture_2d<f32>;
@group(0) @binding(4) var velocity:texture_2d<f32>;
@group(0) @binding(5) var history:texture_2d<f32>;
@group(0) @binding(6) var shadows:texture_depth_2d;
@group(0) @binding(7) var compare:sampler_comparison;

fn noise(p:vec2f)->f32 {
  return fract(52.982*fract(dot(p,vec2f(.06711056,.00583715))));
}
fn spiral(j:i32,phi:f32)->vec2f {
  let a=f32(j)*2.399963+phi;
  return vec2f(cos(a),sin(a));
}
fn sampleRGB(tex:texture_2d<f32>,uv:vec2f)->vec3f {
  return textureSampleLevel(tex,linearSampler,uv,0.).rgb;
}
fn scatter(ray:vec3f,z:f32,j:f32)->vec3f {
  var l=0.;
  let d=min(z,15.);
  for(var k=0;k<7;k++){
    let t=(f32(k)+j)*d/7.;
    let p=frame.camera.xyz+ray*t;
    let q=projectSun(p);
    let lit=textureSampleCompareLevel(shadows,compare,q.xy,q.z);
    let shaft=max(0.,1.-.031*dot(p.xy,p.xy));
    l+=lit*shaft*exp(-.115*t)*aperture(q.xy);
  }
  return vec3f(.00046,.00122,.00175)*l*d/7.;
}
// A view-space horizon estimate and a local diffuse exchange. Reject points
// separated by more than one lobe width so silhouettes do not acquire halos.
fn indirect(i:Pixel,g:vec4f,rgb:vec3f,phi:f32)->vec3f {
  let origin=screenRay(i.uv)*g.w;
  var occlusion=0.;
  var bleed=vec3f(0.);
  let radius=.51*frame.screen.y/(g.w*.734);
  let taps=select(7,12,frame.params.y>.68);
  for(var j=0;j<taps;j++){
    let f=(f32(j)+.9)/f32(taps);
    let q=i.uv+spiral(j,phi)*(2.+radius*f*f)/frame.screen.xy;
    let uv=clamp(q,vec2f(0.),vec2f(.99999));
    let at=vec2i(uv*frame.screen.xy);
    let sampleG=textureLoad(shape,at,0);
    let d=screenRay(uv)*sampleG.w-origin;
    let r2=dot(d,d);
    let inv=inverseSqrt(.00014+r2);
    let facing=max(0.,(dot(g.xyz,d)-.005)*inv-.05);
    let w=facing*max(0.,1.-r2*2.3);
    occlusion+=w;
    let receive=max(0.,-dot(sampleG.xyz,d)*inv);
    bleed+=min(textureLoad(scene,at,0).rgb,vec3f(1.4))*w*receive;
  }
  return rgb*(1.-min(.72,occlusion*2.7/f32(taps)))+
      sqrt(max(rgb,vec3f(.01)))*bleed*(1.3/f32(taps));
}
@fragment fn resolve(i:Pixel)->@location(0) vec4f {
  let p=vec2i(i.coord.xy);
  let g=textureLoad(shape,p,0);
  let raw=textureLoad(scene,p,0).rgb;
  let seq=fract(noise(i.coord.xy)+frame.signal.y*.618034);
  var rgb=raw;
  // Rotate the gather between frames. Pixels share a spiral to keep
  // neighbouring fetches coherent on both tiled and discrete GPUs.
  if(g.w<24.99){rgb=indirect(i,g,raw,6.283*fract(frame.signal.y*.618034));}
  if(g.w<24.99){rgb+=scatter(screenRay(i.uv),g.w,seq)*saturate(length(rgb)*5.);}
  let prevUV=i.uv+textureLoad(velocity,p,0).xy;
  let last=textureSampleLevel(history,linearSampler,prevUV,0.);
  let outside=any(abs(prevUV-.5)>vec2f(.5));
  let edge=abs(last.a-g.w)>.08+.023*g.w;
  let reject=outside||frame.signal.x<.5;
  if(!reject){
    let px=1./frame.screen.xy;
    let a=sampleRGB(scene,i.uv+vec2f(px.x,0.));
    let b=sampleRGB(scene,i.uv-vec2f(px.x,0.));
    let c=sampleRGB(scene,i.uv+vec2f(0.,px.y));
    let d=sampleRGB(scene,i.uv-vec2f(0.,px.y));
    let lo=min(rgb,min(min(a,b),min(c,d)));
    let hi=max(rgb,max(max(a,b),max(c,d)));
    let prior=clamp(last.rgb,lo-.006,hi+.006);
    let fade=select(select(.77,.23,g.w>=24.99),.31,edge);
    rgb=mix(rgb,prior,fade);
  }
  return vec4f(rgb,g.w);
}

fn coc(depth:f32)->f32 {
  let offset=depth-frame.camera.w;
  let far=smoothstep(1.,9.,offset);
  let near=smoothstep(.85,5.,-offset);
  return (.0082*far+.0038*near)*frame.screen.y;
}
fn film(linear:vec3f)->vec3f {
  let x=max(linear*frame.params.z,vec3f(0.));
  // A gradual shoulder keeps thread relief in bright highlights.
  let a=x/(1.+.084*x);
  let y=saturate((a*(2.51*a+.03))/(a*(2.48*a+.62)+.14));
  let rgb=pow(y,vec3f(1./2.2));
  let value=dot(rgb,vec3f(.2126,.7152,.0722));
  return saturate(mix(vec3f(value),rgb,1.115));
}
// Four scales of optical halation. Only bright radiance enters the first
// level. Later levels spread its energy without thresholding it again.
@group(0) @binding(8) var mist0:texture_2d<f32>;
@group(0) @binding(9) var mist1:texture_2d<f32>;
@group(0) @binding(10) var mist2:texture_2d<f32>;
@group(0) @binding(11) var mist3:texture_2d<f32>;
fn glowFilter(uv:vec2f,size:f32,extract:bool)->vec3f {
  let stepUV=size/vec2f(textureDimensions(scene));
  var color=vec3f(0.);
  var weight=0.;
  for(var j=-1;j<=1;j++){
    for(var k=-1;k<=1;k++){
      let offset=vec2f(f32(j),f32(k));
      let w=1./(1.+dot(offset,offset));
      let rgb=sampleRGB(scene,uv+stepUV*offset);
      let peak=max(rgb.r,max(rgb.g,rgb.b));
      let mask=select(1.,smoothstep(.26,1.28,peak),extract);
      color+=min(rgb,vec3f(5.))*mask*w;
      weight+=w;
    }
  }
  return color/weight;
}
@fragment fn extract(i:Pixel)->@location(0) vec4f {
  return vec4f(glowFilter(i.uv,1.48,true),1.);
}
@fragment fn soften(i:Pixel)->@location(0) vec4f {
  return vec4f(glowFilter(i.uv,1.34,false),1.);
}
@fragment fn lens(i:Pixel)->@location(0) vec4f {
  let focus=textureLoad(scene,vec2i(i.coord.xy),0);
  let blur=coc(focus.a);
  var rgb=focus.rgb;
  if(blur>.55){
    let taps=select(10,20,frame.params.y>.68);
    var sum=vec3f(0.);
    var weight=0.;
    var coverage=0.;
    for(var j=0;j<taps;j++){
      let rad=sqrt((f32(j)+.5)/f32(taps))*blur;
      let uv=i.uv+spiral(j,noise(i.coord.xy)*.74)*rad/frame.screen.xy;
      let q=textureSampleLevel(scene,linearSampler,uv,0.);
      coverage+=select(0.,1.,q.w<24.96);
      let foreground=smoothstep(rad-.7,rad+.7,coc(q.w));
      let w=select(foreground,1.,q.w>=focus.w-.075);
      sum+=q.rgb*w;weight+=w;
    }
    // Empty water has already received the plankton's own optical blur.
    // Defocused silhouettes still distribute radiance over this background.
    let factor=select(1.,min(1.,coverage*.56),focus.a>=24.99);
    rgb=mix(rgb,(rgb+sum)/(1.+weight),factor*smoothstep(.55,1.8,blur));
  }
  // A subtle optical low pass catches isolated strands below the pixel scale.
  if(blur<.95) {
    let px=vec2f(.69)/frame.screen.xy;
    let a=sampleRGB(scene,i.uv+vec2f(px.x,0.));
    let b=sampleRGB(scene,i.uv-vec2f(px.x,0.));
    let c=sampleRGB(scene,i.uv+vec2f(0.,px.y));
    let d=sampleRGB(scene,i.uv-vec2f(0.,px.y));
    let near=(a+b+c+d)*.25;
    let diff=length(near-rgb);
    rgb=mix(rgb,near,.55*smoothstep(.055,.38,diff));
  }
  let glow=.119*sampleRGB(mist0,i.uv)+.107*sampleRGB(mist1,i.uv)+
           .086*sampleRGB(mist2,i.uv)+.079*sampleRGB(mist3,i.uv);
  rgb=rgb*.96+glow*.33;
  let off=i.uv-.5;
  rgb*=1.-.66*dot(off,off);
  let grain=(noise(i.coord.xy*1.27)-.5)*.009*smoothstep(.0008,.012,length(rgb));
  return vec4f(film(rgb)+grain,1.);
}
`
