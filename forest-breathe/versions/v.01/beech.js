import * as THREE from './three/three.module.min.js';
import {COUNT, additive, url} from './woodland.js';

// Each seven-byte record is one terrestrial laser return, rooted at the
// origin. The order is independent of position so a prefix is a useful LOD.
export async function beech(u,small) {
  const response=await fetch(url('beech.bin'));
  if(!response.ok) throw new Error('Scan unavailable');
  const data=new DataView(await response.arrayBuffer());
  if(data.byteLength!==845000*7) throw new Error('Incomplete scan');
  const n=small?315000:845000;
  const coords=new Float32Array(n*3), light=new Uint8Array(n);
  for(let i=0;i<n;i++){
    for(let j=0;j<3;j++) coords[i*3+j]=(data.getUint16(i*7+2*j,true)-32768)/1024;
    light[i]=data.getUint8(i*7+6);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(coords,3));
  geometry.setAttribute('lum',new THREE.BufferAttribute(light,1,true));
  const tree=new THREE.Points(geometry,new THREE.ShaderMaterial({
    uniforms:u,...additive,
    vertexShader:`
      attribute float lum;
      uniform float time, tide, flow, size, treeScale;
      uniform vec4 source[${COUNT}], tint[${COUNT}];
      varying vec3 c;
      void main(){
        vec3 p=position;
        float seed=fract(dot(p,vec3(492.49,54.32,241.9)));
        float h=p.y/25.;
        float wind=sin(time*.53+p.x*.35+p.z*.16);
        float inhale=sin(time*.48-h*4.+wind*.53);
        float swell=h*(.017*inhale+.025*tide);
        p.xz*=1.+swell;
        p.y*=1.+.017*inhale;
        p.x+=wind*h*.48;
        vec4 origin=modelViewMatrix*vec4(p,1.);

        vec2 st=.5+origin.xy/(-origin.z*vec2(1.64,.82));
        vec3 e=vec3(0.);
        for(int i=0;i<${COUNT};i++){
          vec2 dv=((st-source[i].xy)/treeScale)*vec2(2.,1.);
          float r=length(dv);
          float pulse=1./(1.+117.*dot(dv,dv));
          float wave=(r-tint[i].a*.52)*39.;
          e+=source[i].w*tint[i].rgb*(pulse+.38/(1.+wave*wave));
        }
        float disperse=pow(max(0.,tide-.38),2.)*smoothstep(.62,1.,seed);
        p+=disperse*h*vec3(wind*1.8,4.2,2.*inhale);
        float crest=pow(max(0.,sin(p.y*.53-.76*flow+wind)),12.);
        float nearness=smoothstep(-7.,-3.,origin.z);
        vec3 sap=mix(vec3(.26,.72,.80),vec3(1.,.69,.28),smoothstep(.09,.97,h+.27*wind));
        c=(sap*(.24+.11*tide+.35*crest)+e*.61/(1.+.6*max(e.r,max(e.g,e.b))))*(.29+lum)*(.4+.75*nearness)*${small?'1.27':'.62'};
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        float pointWidth=size*(.9+nearness*.65+seed*.52+disperse*4.)*treeScale;
        gl_PointSize=max(1.,pointWidth);
        c*=min(1.,pointWidth*pointWidth);
      }`,
    fragmentShader:`
      varying vec3 c;
      void main(){
        vec2 p=gl_PointCoord-.5;
        gl_FragColor=vec4(c*exp(-14.*dot(p,p)),1.);
      }`
  }));
  // Anchor the silhouette with an uneven carpet of near-ground returns.
  const floorGeometry=new THREE.BufferGeometry();
  const carpet=new Float32Array((small?28000:77000)*3);
  for(let i=0;i<carpet.length;i+=3){
    const r=53*Math.pow(Math.random(),.82), a=Math.random()*Math.PI*2;
    const x=r*Math.cos(a), z=r*Math.sin(a);
    carpet[i]=x;
    carpet[i+1]=Math.min(r*.32,1)*(.18*Math.sin(x*.63)+.24*Math.cos(z*.78)+Math.random()*.29)-.13;
    carpet[i+2]=z;
  }
  floorGeometry.setAttribute('position',new THREE.BufferAttribute(carpet,3));
  tree.add(new THREE.Points(floorGeometry, new THREE.ShaderMaterial({
    ...additive,uniforms:u,
    vertexShader:`
      uniform float time,size,tide;
      varying vec3 c;
      void main(){
        float r=length(position.xz);
        float beat=pow(.5+.5*sin(r*1.06-time*1.62),6.);
        float edge=1.-smoothstep(4.,39.,r);
        vec4 p=modelViewMatrix*vec4(position,1.);
        float mask=smoothstep(-8.,-5.,p.z);
        c=mix(vec3(.13,.43,.50),vec3(.91,.49,.17),beat*tide)*edge*mask*(.23+.53*beat);
        gl_PointSize=max(1.,size*1.65);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 c;
      void main(){
        vec2 d=gl_PointCoord-.5;
        gl_FragColor=vec4(c*exp(-11.*dot(d,d)),1.);
      }`
  })));
  tree.position.z=-5.;
  tree.rotation.y=Math.PI/4;
  // A plane through the middle of the crown supports free travelling traces.
  return {
    tree,read:()=>.26,
    project:(x,y,out,lift=0)=>out.set((x-.5)*8.2,(y-.5)*4.1,-5.+lift)
  };
}
