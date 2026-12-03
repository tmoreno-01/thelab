self.onmessage=({data})=>{
 try{
  const {positions,scales,rotations,colors,opacity,sampleCount,totalSplats,axis}=data;
  const gx=44,gy=44,gz=24,grid=[gx,gy,gz],total=gx*gy*gz;
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  const bins=Array.from({length:total},()=>({count:0,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity],opacity:0,anisotropy:0,colour:[0,0,0],direction:[0,0,0],directionCount:0}));
  const span=[1,1,1],idx=(x,y,z)=>(z*gy+y)*gx+x;
  const point=(x,y,z)=>axis==='y'?[x,-z,y]:[x,y,z];
  const rotate=(q,v)=>{
   const x=q[1],y=q[2],z=q[3],w=q[0];
   const uv=[y*v[2]-z*v[1],z*v[0]-x*v[2],x*v[1]-y*v[0]];
   const uuv=[y*uv[2]-z*uv[1],z*uv[0]-x*uv[2],x*uv[1]-y*uv[0]];
   return [v[0]+2*(w*uv[0]+uuv[0]),v[1]+2*(w*uv[1]+uuv[1]),v[2]+2*(w*uv[2]+uuv[2])];
  };
  let valid=0,opacitySum=0,anisotropySum=0;
  for(let i=0;i<sampleCount;i++){
   const o=i*3,q=i*4,p=point(positions[o],positions[o+1],positions[o+2]);
   if(!Number.isFinite(p[0]+p[1]+p[2]))continue;
   valid++;
   for(let a=0;a<3;a++){min[a]=Math.min(min[a],p[a]);max[a]=Math.max(max[a],p[a])}
   opacitySum+=opacity[i];
   const sc=[scales[o],scales[o+1],scales[o+2]],aniso=Math.max(...sc)/(Math.min(...sc)+1e-8);
   anisotropySum+=aniso;
  }
  if(!valid)throw new Error('No valid Gaussian positions were found.');
  for(let a=0;a<3;a++)span[a]=Math.max(1e-5,max[a]-min[a]);
  for(let i=0;i<sampleCount;i++){
   const o=i*3,q=i*4,alpha=opacity[i];if(alpha<.075)continue;
   const p=point(positions[o],positions[o+1],positions[o+2]);
   if(!Number.isFinite(p[0]+p[1]+p[2]))continue;
   const x=Math.max(0,Math.min(gx-1,Math.floor((p[0]-min[0])/span[0]*gx)));
   const y=Math.max(0,Math.min(gy-1,Math.floor((p[1]-min[1])/span[1]*gy)));
   const z=Math.max(0,Math.min(gz-1,Math.floor((p[2]-min[2])/span[2]*gz)));
   const b=bins[idx(x,y,z)],sc=[scales[o],scales[o+1],scales[o+2]];
   b.count++;b.opacity+=alpha;b.anisotropy+=Math.max(...sc)/(Math.min(...sc)+1e-8);
   for(let a=0;a<3;a++){b.min[a]=Math.min(b.min[a],p[a]);b.max[a]=Math.max(b.max[a],p[a]);b.colour[a]+=colors[o+a]}
   const major=sc.indexOf(Math.max(...sc)),local=major===0?[1,0,0]:major===1?[0,1,0]:[0,0,1];
   let d=rotate([rotations[q],rotations[q+1],rotations[q+2],rotations[q+3]],local);
   if(axis==='y')d=[d[0],-d[2],d[1]];
   if(d[2]<0)d=d.map(v=>-v);
   for(let a=0;a<3;a++)b.direction[a]+=d[a];b.directionCount++;
  }
  const populated=bins.filter(b=>b.count>0).map(b=>b.count).sort((a,b)=>a-b);
  if(!populated.length)throw new Error('The scan contains no visible Gaussian regions.');
  const percentile=(arr,p)=>arr[Math.min(arr.length-1,Math.floor((arr.length-1)*p))];
  const threshold=Math.max(1,percentile(populated,.58));
  let active=new Uint8Array(total),activeCount=0;
  for(let i=0;i<total;i++)if(bins[i].count>=threshold){active[i]=1;activeCount++}
  if(activeCount<18){active.fill(0);activeCount=0;for(let i=0;i<total;i++)if(bins[i].count>0){active[i]=1;activeCount++}}
  const visited=new Uint8Array(total),components=[];
  for(let seed=0;seed<total;seed++){
   if(!active[seed]||visited[seed])continue;
   const queue=[seed],component=[];visited[seed]=1;
   for(let head=0;head<queue.length;head++){
    const id=queue[head];component.push(id);
    const x=id%gx,y=Math.floor(id/gx)%gy,z=Math.floor(id/(gx*gy));
    const neighbours=[];
    if(x>0)neighbours.push(id-1);if(x<gx-1)neighbours.push(id+1);
    if(y>0)neighbours.push(id-gx);if(y<gy-1)neighbours.push(id+gx);
    if(z>0)neighbours.push(id-gx*gy);if(z<gz-1)neighbours.push(id+gx*gy);
    for(const ni of neighbours)if(active[ni]&&!visited[ni]){visited[ni]=1;queue.push(ni)}
   }
   components.push(component);
  }
  function aggregate(ids){
   const out={ids,count:0,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity],gridMin:[Infinity,Infinity,Infinity],gridMax:[-Infinity,-Infinity,-Infinity],opacity:0,anisotropy:0,colour:[0,0,0],direction:[0,0,0],directionCount:0};
   for(const id of ids){
    const b=bins[id],x=id%gx,y=Math.floor(id/gx)%gy,z=Math.floor(id/(gx*gy)),g=[x,y,z];
    out.count+=b.count;out.opacity+=b.opacity;out.anisotropy+=b.anisotropy;out.directionCount+=b.directionCount;
    for(let a=0;a<3;a++){out.min[a]=Math.min(out.min[a],b.min[a]);out.max[a]=Math.max(out.max[a],b.max[a]);out.gridMin[a]=Math.min(out.gridMin[a],g[a]);out.gridMax[a]=Math.max(out.gridMax[a],g[a]);out.colour[a]+=b.colour[a];out.direction[a]+=b.direction[a]}
   }
   return out;
  }
  const leaves=[];
  function split(ids,depth){
   const a=aggregate(ids),ext=a.gridMax.map((v,i)=>v-a.gridMin[i]+1);
   if(depth>=3||(ids.length<36&&a.count<sampleCount*.08)||(ext.every(v=>v<=5))){leaves.push(a);return}
   const axisIndex=ext.map((v,i)=>v/grid[i]).indexOf(Math.max(...ext.map((v,i)=>v/grid[i])));
   const lo=a.gridMin[axisIndex],hi=a.gridMax[axisIndex],hist=new Float32Array(hi-lo+1);
   for(const id of ids){const c=[id%gx,Math.floor(id/gx)%gy,Math.floor(id/(gx*gy))][axisIndex];hist[c-lo]+=bins[id].count}
   let cut=-1,best=Infinity;
   for(let k=Math.max(1,Math.floor(hist.length*.2));k<Math.min(hist.length-1,Math.ceil(hist.length*.8));k++){
    if(hist[k]<best){best=hist[k];cut=k}
   }
   if(cut<1||cut>=hist.length-1)cut=Math.floor(hist.length*.5);
   const left=[],right=[];
   for(const id of ids){const c=[id%gx,Math.floor(id/gx)%gy,Math.floor(id/(gx*gy))][axisIndex];(c-lo<=cut?left:right).push(id)}
   if(left.length<3||right.length<3){leaves.push(a);return}
   split(left,depth+1);split(right,depth+1);
  }
  components.sort((a,b)=>b.reduce((s,id)=>s+bins[id].count,0)-a.reduce((s,id)=>s+bins[id].count,0));
  for(const component of components)split(component,0);
  const minimum=Math.max(28,sampleCount*.00018);
  let candidates=leaves.filter(a=>a.count>=minimum&&a.ids.length>=3).sort((a,b)=>b.count-a.count);
  if(candidates.length<4)candidates=leaves.filter(a=>a.count>0).sort((a,b)=>b.count-a.count);
  candidates=candidates.slice(0,14);
  const regions=candidates.map((a,i)=>{
   const pad=span.map(v=>v*.004),lo=a.min.map((v,k)=>v-pad[k]),hi=a.max.map((v,k)=>v+pad[k]);
   const extent=hi.map((v,k)=>Math.max(v-lo[k],span[k]*.006)),height=extent[2],footprint=Math.max(extent[0],extent[1]),volume=Math.max(1e-8,extent[0]*extent[1]*extent[2]);
   const dirLen=Math.hypot(...a.direction)||1,direction=a.direction.map(v=>v/dirLen);
   const ratio=height/(footprint||1e-8),form=ratio>1.35?'VERTICAL':ratio<.32?'LOW / SPREAD':'COMPACT';
   return {id:i,label:'STRUCTURE '+String(i+1).padStart(2,'0'),count:a.count,min:lo,max:hi,center:lo.map((v,k)=>(v+hi[k])*.5),extent,height,footprint,volume,density:a.count/volume,opacity:a.opacity/a.count,anisotropy:a.anisotropy/a.count,colour:a.colour.map(v=>v/a.count),direction,coherence:dirLen/(a.directionCount||1),cellCount:a.ids.length};
  });
  self.postMessage({regions,stats:{sampleCount:valid,totalSplats,meanOpacity:opacitySum/valid,meanAnisotropy:anisotropySum/valid},bounds:{min,max}});
 }catch(error){self.postMessage({error:error?.message||String(error)})}
};