(function(root){
'use strict';
root.ResetSwapTelemetry=function(gl,prog){
 const head='#version 300 es\nprecision highp float;precision highp int;\n';
 const first=prog(head+'uniform sampler2D source;uniform ivec2 sizeIn;out uvec4 count;void main(){ivec2 p=ivec2(gl_FragCoord.xy)*8;uvec4 sum=uvec4(0);for(int y=0;y<8;y++)for(int x=0;x<8;x++){ivec2 q=p+ivec2(x,y);if(all(lessThan(q,sizeIn)))sum+=uvec4(round(texelFetch(source,q,0)));}count=sum;}');
 const reduce=prog(head+'uniform highp usampler2D source;uniform ivec2 sizeIn;out uvec4 count;void main(){ivec2 p=ivec2(gl_FragCoord.xy)*8;uvec4 sum=uvec4(0);for(int y=0;y<8;y++)for(int x=0;x<8;x++){ivec2 q=p+ivec2(x,y);if(all(lessThan(q,sizeIn)))sum+=texelFetch(source,q,0);}count=sum;}');
 const accumulate=prog(head+'uniform highp usampler2D previous,delta;out uvec4 count;void main(){count=texelFetch(previous,ivec2(0),0)+texelFetch(delta,ivec2(0),0);}');
 let targets=[],levels=[],totals=[],cursor=0,measureAt=0,W=0,H=0;
 const zero=()=>({available:true,tick:0,total:0,inherited:0,vacancy:0,cumulative:0,cumulativeInherited:0,cumulativeVacancy:0,groupMoves:0,interval:0,measuredSteps:0});
 let sample=zero(),steps=0;
 function target(w,h){const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32UI,w,h,0,gl.RGBA_INTEGER,gl.UNSIGNED_INT,null);const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);gl.drawBuffers([gl.COLOR_ATTACHMENT0]);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Integer movement counter unavailable');const o={texture,fb,w,h};targets.push(o);return o;}
 function reset(w,h){for(const x of targets){gl.deleteTexture(x.texture);gl.deleteFramebuffer(x.fb);}targets=[];levels=[];W=w;H=h;do{w=Math.ceil(w/8);h=Math.ceil(h/8);levels.push(target(w,h));}while(w>1||h>1);totals=[target(1,1),target(1,1)];for(const x of totals){gl.bindFramebuffer(gl.FRAMEBUFFER,x.fb);gl.clearBufferuiv(gl.COLOR,0,new Uint32Array(4));}cursor=0;measureAt=0;steps=0;sample=zero();gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,W,H);}
 function bind(pr,name,texture,unit){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(gl.getUniformLocation(pr,name),unit);}
 function output(pr,x){gl.useProgram(pr);gl.bindFramebuffer(gl.FRAMEBUFFER,x.fb);gl.viewport(0,0,x.w,x.h);}
 function read(x){const b=new Uint32Array(4);gl.bindFramebuffer(gl.FRAMEBUFFER,x.fb);gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.readPixels(0,0,1,1,gl.RGBA_INTEGER,gl.UNSIGNED_INT,b);return b;}
 function step(report,elapsed,tick){
  try{
   let input={texture:report,w:W,h:H};
   for(let i=0;i<levels.length;i++){const pr=i===0?first:reduce,dst=levels[i];output(pr,dst);bind(pr,'source',input.texture,0);gl.uniform2i(gl.getUniformLocation(pr,'sizeIn'),input.w,input.h);gl.drawArrays(gl.TRIANGLES,0,3);input=dst;}
   const next=1-cursor;output(accumulate,totals[next]);bind(accumulate,'previous',totals[cursor].texture,0);bind(accumulate,'delta',input.texture,1);gl.drawArrays(gl.TRIANGLES,0,3);cursor=next;steps++;
   if(elapsed>=measureAt){measureAt=elapsed+2;const d=read(input),c=read(totals[cursor]);sample={available:true,tick,total:d[0],inherited:d[1],vacancy:d[2],cumulative:c[0],cumulativeInherited:c[1],cumulativeVacancy:c[2],groupMoves:c[3],interval:(c[0]-sample.cumulative)>>>0,measuredSteps:steps};}
  }finally{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,W,H);}
 }
 return {reset,step,status:()=>({...sample})};
};
})(window);
