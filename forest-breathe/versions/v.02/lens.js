import * as THREE from '../v.01/three/three.module.min.js';

// Progressive, separable-size bloom pyramid. Keep the core of each luminous
// stroke intact, with a softer diffraction halo and a much wider veil.
export function lens(renderer) {
  const type=renderer.extensions.has('EXT_color_buffer_float')?
    THREE.HalfFloatType:THREE.UnsignedByteType;
  const make=depthBuffer=>new THREE.WebGLRenderTarget(1,1,{type,depthBuffer});
  const film=make(true);
  const glow=Array.from({length:5},()=>make(false));
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const plane=new THREE.Mesh(new THREE.PlaneGeometry(2,2));
  plane.frustumCulled=false;
  const shader=(uniforms,fs)=>new THREE.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,
    vertexShader:'varying vec2 st; void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'varying vec2 st; uniform sampler2D frame;\n'+fs
  });
  const down=shader({frame:{value:null},pixel:{value:new THREE.Vector2()},first:{value:false}},`
    uniform vec2 pixel;
    uniform bool first;
    vec3 tap(vec2 o) {
      vec3 c=texture2D(frame,st+o*pixel).rgb;
      float peak=max(c.r,max(c.g,c.b));
      return first ? min(vec3(2.6),c*smoothstep(.34,1.32,peak)) : c;
    }
    void main(){
      vec3 a=tap(vec2(-1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,-1.))+tap(vec2(1.,1.));
      vec3 b=tap(vec2(-2.,0.))+tap(vec2(2.,0.))+tap(vec2(0.,-2.))+tap(vec2(0.,2.));
      gl_FragColor=vec4((a*2.+b+tap(vec2(0.))*4.)/16.,1.);
    }`);
  const finish=shader({
    frame:{value:film.texture},
    bloom:{value:glow.map(g=>g.texture)},
    fade:{value:1}, time:{value:0}
  },`
    uniform float fade,time;
    uniform sampler2D bloom[5];
    float grain(vec2 p){
      vec3 q=fract(vec3(p.x,p.y,p.x)*.1031);
      q+=dot(q,q.yzx+33.33+fract(time));
      return fract((q.x+q.y)*q.z);
    }
    void main(){
      vec3 c=texture2D(frame,st).rgb;
      vec2 d=1.3/vec2(textureSize(frame,0));
      vec3 around=(texture2D(frame,st+d).rgb+texture2D(frame,st-d).rgb+
                   texture2D(frame,st+vec2(d.x,-d.y)).rgb+texture2D(frame,st+vec2(-d.x,d.y)).rgb)*.25;
      c+=clamp(c-around,-.065,.065)*.89;
      c+=texture2D(bloom[0],st).rgb*.24+texture2D(bloom[1],st).rgb*.23;
      c+=texture2D(bloom[2],st).rgb*.18+texture2D(bloom[3],st).rgb*.24+texture2D(bloom[4],st).rgb*.33;
      c=max(vec3(0.),(c-.026)*1.13);
      c=min(c,vec3(.60))+.40*(1.-exp(-max(c-.60,0.)*2.5));
      vec2 p=st-.5;
      c*=1.-smoothstep(.07,.59,dot(p,p))*.66;
      c+=vec3(.013,.020,.024)+(grain(gl_FragCoord.xy)-.5)*.028;
      gl_FragColor=vec4(c*fade,1.);
    }`);
  return {
    resize(width,height) {
      film.setSize(width,height);
      for(const g of glow) g.setSize(width=Math.max(1,width>>1),height=Math.max(1,height>>1));
    },
    render(scene,cam,time,fade) {
      renderer.setRenderTarget(film);
      renderer.render(scene,cam);
      plane.material=down;
      let prev=film;
      for(const g of glow) {
        down.uniforms.frame.value=prev.texture;
        down.uniforms.pixel.value.set(1/prev.width,1/prev.height);
        down.uniforms.first.value=prev===film;
        renderer.setRenderTarget(g);
        renderer.render(plane,camera);
        prev=g;
      }
      plane.material=finish;
      finish.uniforms.time.value=time;
      finish.uniforms.fade.value=fade;
      renderer.setRenderTarget(null);
      renderer.render(plane,camera);
    }
  };
}
