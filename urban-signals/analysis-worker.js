self.onmessage=async({data})=>{
try{
 const file=data.file;
 if(!file)throw new Error('No PLY file received.');
 const buffer=await file.arrayBuffer(),bytes=new Uint8Array(buffer);
 const headText=new TextDecoder().decode(bytes.subarray(0,Math.min(bytes.length,131072)));
 const match=/end_header\r?\n/.exec(headText);
 if(!match)throw new Error('This file does not contain a valid PLY header.');
 const header=headText.slice(0,match.index),format=(header.match(/^format\s+(\S+)/m)||[])[1];
 if(format!=='binary_little_endian')throw new Error('Please export a binary little-endian Gaussian PLY. ASCII and big-endian PLY files are not supported yet.');
 let inVertex=false,count=0,properties=[];
 for(const line of header.split(/\r?\n/)){
  const el=line.match(/^element\s+(\S+)\s+(\d+)/);
  if(el){inVertex=el[1]==='vertex';if(inVertex)count=Number(el[2]);continue}
  if(inVertex){
   const p=line.match(/^property\s+(\S+)\s+(\S+)/);
   if(p)properties.push({type:p[1],name:p[2]});
  }
 }
 if(!count||!properties.length)throw new Error('No Gaussian vertex records were found.');
 const sizes={char:1,int8:1,uchar:1,uint8:1,short:2,int16:2,ushort:2,uint16:2,int:4,int32:4,uint:4,uint32:4,float:4,float32:4,double:8,float64:8};
 let stride=0;for(const p of properties){p.offset=stride;p.size=sizes[p.type];if(!p.size)throw new Error('Unsupported PLY property type: '+p.type);stride+=p.size}
 const prop=Object.fromEntries(properties.map(p=>[p.name,p]));
 const required=['x','y','z','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3','opacity'];
 const missing=required.filter(k=>!prop[k]);if(missing.length)throw new Error('This PLY is not a standard 3D Gaussian Splat file. Missing: '+missing.join(', '));
 const hasSH=!!(prop.f_dc_0&&prop.f_dc_1&&prop.f_dc_2),hasRGB=!!(prop.red&&prop.green&&prop.blue);
 if(!hasSH&&!hasRGB)throw new Error('No Gaussian colour coefficients were found.');
 const offset=match.index+match[0].length;
 if(offset+stride*count>buffer.byteLength)throw new Error('The PLY vertex data is incomplete or truncated.');
 const step=Math.max(1,Math.ceil(count/145000)),sampleCount=Math.ceil(count/step);
 const positions=new Float32Array(sampleCount*3),scales=new Float32Array(sampleCount*3),rotations=new Float32Array(sampleCount*4),colors=new Float32Array(sampleCount*3),opacity=new Float32Array(sampleCount);
 const view=new DataView(buffer),read=(base,p)=>{
  const o=base+p.offset;
  switch(p.type){
   case'char':case'int8':return view.getInt8(o);
   case'uchar':case'uint8':return view.getUint8(o);
   case'short':case'int16':return view.getInt16(o,true);
   case'ushort':case'uint16':return view.getUint16(o,true);
   case'int':case'int32':return view.getInt32(o,true);
   case'uint':case'uint32':return view.getUint32(o,true);
   case'float':case'float32':return view.getFloat32(o,true);
   case'double':case'float64':return view.getFloat64(o,true);
  }
 };
 const C0=.28209479177387814,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),sig=x=>1/(1+Math.exp(-clamp(x,-16,16)));
 let min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],alphaSum=0,anisoSum=0,valid=0;
 for(let s=0,i=0;s<count;s+=step,i++){
  const base=offset+s*stride;
  const x=read(base,prop.x),y=read(base,prop.y),z=read(base,prop.z);
  if(!Number.isFinite(x+y+z))continue;
  const si=[Math.exp(clamp(read(base,prop.scale_0),-14,8)),Math.exp(clamp(read(base,prop.scale_1),-14,8)),Math.exp(clamp(read(base,prop.scale_2),-14,8))];
  let q=[read(base,prop.rot_0),read(base,prop.rot_1),read(base,prop.rot_2),read(base,prop.rot_3)],ql=Math.hypot(...q);
  if(!ql||!Number.isFinite(ql))q=[1,0,0,0];else q=q.map(v=>v/ql);
  const a=sig(read(base,prop.opacity));
  const rgb=hasSH?[clamp(.5+C0*read(base,prop.f_dc_0),0,1),clamp(.5+C0*read(base,prop.f_dc_1),0,1),clamp(.5+C0*read(base,prop.f_dc_2),0,1)]:[clamp(read(base,prop.red)/255,0,1),clamp(read(base,prop.green)/255,0,1),clamp(read(base,prop.blue)/255,0,1)];
  positions.set([x,y,z],i*3);scales.set(si,i*3);rotations.set(q,i*4);colors.set(rgb,i*3);opacity[i]=a;
  min[0]=Math.min(min[0],x);min[1]=Math.min(min[1],y);min[2]=Math.min(min[2],z);max[0]=Math.max(max[0],x);max[1]=Math.max(max[1],y);max[2]=Math.max(max[2],z);
  alphaSum+=a;anisoSum+=Math.max(...si)/(Math.min(...si)+1e-9);valid++;
 }
 if(!valid)throw new Error('No valid Gaussian records could be read.');
 const result={positions:positions.slice(0,valid*3),scales:scales.slice(0,valid*3),rotations:rotations.slice(0,valid*4),colors:colors.slice(0,valid*3),opacity:opacity.slice(0,valid),count,sampleCount:valid,step,bounds:{min,max},stats:{meanOpacity:alphaSum/valid,meanAnisotropy:anisoSum/valid},fileSize:file.size};
 self.postMessage(result,[positions.buffer,scales.buffer,rotations.buffer,colors.buffer,opacity.buffer]);
}catch(error){self.postMessage({error:error?.message||String(error)})}
};