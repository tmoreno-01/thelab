// The worker only needs centres. Each block occupies the same range of IDs
// here and in the GPU texture. A camera change never regenerates geometry.
let X,Y,Z,count=0,visible,keys,order;
const bins=new Uint32Array(65536);
onmessage=({data})=>{
  if(data.capacity) {
    const n=data.capacity;
    X=new Float32Array(n);
    Y=new Float32Array(n);
    Z=new Float32Array(n);
    keys=new Uint16Array(n);
    visible=new Uint32Array(n);
  } else if(data.chunk) {
    const w=data.chunk;
    for(let j=0;j<w.length;j+=4){
      X[count]=((w[j]&65535)-32768)/1024;
      Y[count]=((w[j]>>>16)-32768)/1024;
      Z[count]=((w[j+1]&65535)-32768)/1024;
      count++;
    }
  } else if(data.view) {
    sort(data);
  }
};

function sort({view:m,fx,fy,token,buffer}) {
  // Expand the frustum so a splat can reach into view before its centre
  // crosses an edge. The spare space also covers one worker round trip.
  const sx=1.18/fx, sy=1.18/fy;
  bins.fill(0);
  let n=0;
  for(let i=0;i<count;i++) {
    const x=X[i],y=Y[i],z=Z[i];
    const d=-(x*m[2]+y*m[6]+z*m[10]+m[14]);
    if(d<-.13)continue;
    if(Math.abs(x*m[0]+y*m[4]+z*m[8]+m[12])>d*sx+.35)continue;
    if(Math.abs(x*m[1]+y*m[5]+z*m[9]+m[13])>d*sy+.35)continue;
    const key=Math.max(0,Math.min(65535,(d*1450)|0));
    bins[key]++;
    keys[n]=key;
    visible[n++]=i;
  }
  // Back-to-front counting sort, stable between frames.
  let at=0;
  for(let b=65535;b>=0;b--) {
    const size=bins[b];
    bins[b]=at;
    at+=size;
  }
  order=buffer&&buffer.byteLength>=n*4 ? new Uint32Array(buffer) : new Uint32Array(X.length);
  for(let j=0;j<n;j++)order[bins[keys[j]]++]=visible[j];
  postMessage({order,n,token,count},[order.buffer]);
}
