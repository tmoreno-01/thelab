/*
 * Rheon 0.16.0 — volumetric XPBD, swept contact orientation and sparse subdivision skins.
 * CPU XPBD fallback with global-volume pressure for compliant gel. The separate
 * WebGPU implementation keeps simulation and render data on the device.
 */
const Rheon = (() => {
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), EPS=1e-9;let nextBodyId=1,stepFrame=0;

  function tetVolume(p,a,b,c,d){
    const ax=p[b]-p[a],ay=p[b+1]-p[a+1],az=p[b+2]-p[a+2];
    const bx=p[c]-p[a],by=p[c+1]-p[a+1],bz=p[c+2]-p[a+2];
    const cx=p[d]-p[a],cy=p[d+1]-p[a+1],cz=p[d+2]-p[a+2];
    return (ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx))/6;
  }
  function measure(b){
    const p=b.pos,sv=b.surfaceVertices,c=b.center;
    c[0]=c[1]=c[2]=0;b.min[0]=b.min[1]=b.min[2]=Infinity;b.max[0]=b.max[1]=b.max[2]=-Infinity;
    for(let i=0;i<sv.length;i++){
      const k=sv[i]*3,x=p[k],y=p[k+1],z=p[k+2];c[0]+=x;c[1]+=y;c[2]+=z;
      if(x<b.min[0])b.min[0]=x;if(y<b.min[1])b.min[1]=y;if(z<b.min[2])b.min[2]=z;
      if(x>b.max[0])b.max[0]=x;if(y>b.max[1])b.max[1]=y;if(z>b.max[2])b.max[2]=z;
    }
    const inv=1/Math.max(1,sv.length);c[0]*=inv;c[1]*=inv;c[2]*=inv;
    let r2=0;for(let i=0;i<sv.length;i++){const k=sv[i]*3,dx=p[k]-c[0],dy=p[k+1]-c[1],dz=p[k+2]-c[2];r2=Math.max(r2,dx*dx+dy*dy+dz*dz)}
    b.bound=Math.sqrt(r2);

  }
  function updateTriangleBounds(b){
    b._boundsDirty=false;const p=b.pos;if(!b.triBounds||b.triBounds.length!==b.triangles.length*6)b.triBounds=new Float32Array(b.triangles.length*6);
    const t=b.triBounds;
    for(let i=0;i<b.triangles.length;i++){const tri=b.triangles[i],a=tri[0]*3,d=tri[1]*3,e=tri[2]*3,k=i*6;
      for(let j=0;j<3;j++){t[k+j]=Math.min(p[a+j],p[d+j],p[e+j]);t[k+3+j]=Math.max(p[a+j],p[d+j],p[e+j]);}}
    if(!b.bvh){
      const nodes=[],order=[];
      function build(ids){const idx=nodes.length,node={left:-1,right:-1,start:0,count:0,box:new Float32Array(6)};nodes.push(node);
        if(ids.length<=6){node.start=order.length;node.count=ids.length;order.push(...ids);return idx}
        const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(const i of ids)for(let k=0;k<3;k++){const c=(t[i*6+k]+t[i*6+3+k])*.5;lo[k]=Math.min(lo[k],c);hi[k]=Math.max(hi[k],c)}
        let axis=0;if(hi[1]-lo[1]>hi[axis]-lo[axis])axis=1;if(hi[2]-lo[2]>hi[axis]-lo[axis])axis=2;
        ids.sort((a,c)=>(t[a*6+axis]+t[a*6+3+axis])-(t[c*6+axis]+t[c*6+3+axis]));const half=ids.length>>1;
        node.left=build(ids.slice(0,half));node.right=build(ids.slice(half));return idx
      }
      build(Array.from({length:b.triangles.length},(_,i)=>i));b.bvh={nodes,order};
    }
    const {nodes,order}=b.bvh;
    for(let i=nodes.length-1;i>=0;i--){const n=nodes[i],box=n.box;for(let k=0;k<3;k++){let lo=Infinity,hi=-Infinity;if(n.count){for(let j=0;j<n.count;j++){const off=order[n.start+j]*6;lo=Math.min(lo,t[off+k]);hi=Math.max(hi,t[off+3+k])}}else{lo=Math.min(nodes[n.left].box[k],nodes[n.right].box[k]);hi=Math.max(nodes[n.left].box[3+k],nodes[n.right].box[3+k])}box[k]=lo;box[3+k]=hi}}
  }
  function boxDistance(box,x,y,z){const a=Math.max(box[0]-x,0,x-box[3]),b=Math.max(box[1]-y,0,y-box[4]),c=Math.max(box[2]-z,0,z-box[5]);return a*a+b*b+c*c}
  function nearestSurface(A,v,B,limit){const k=v*3,p=A.pos,x=p[k],y=p[k+1],z=p[k+2],{nodes,order}=B.bvh;let best=null,best2=limit;const stack=[0];
    while(stack.length){const n=nodes[stack.pop()];if(boxDistance(n.box,x,y,z)>best2)continue;
      if(n.count){for(let j=0;j<n.count;j++){const c=contactCandidate(A,v,B,B.triangles[order[n.start+j]]);if(c&&c.dist*c.dist<best2){best=c;best2=c.dist*c.dist}}}
      else{const l=boxDistance(nodes[n.left].box,x,y,z),r=boxDistance(nodes[n.right].box,x,y,z);if(l<r){if(r<=best2)stack.push(n.right);if(l<=best2)stack.push(n.left)}else{if(l<=best2)stack.push(n.left);if(r<=best2)stack.push(n.right)}}
    }return best
  }
  function orientSurface(pos,faces){
    const set=new Set();for(let i=0;i<faces.length;i++)set.add(faces[i]);
    const c=[0,0,0];for(const v of set){const k=v*3;c[0]+=pos[k];c[1]+=pos[k+1];c[2]+=pos[k+2]}
    const n=Math.max(1,set.size);c[0]/=n;c[1]/=n;c[2]/=n;
    let signed=0;
    for(let i=0;i<faces.length;i+=3){
      const a=faces[i]*3,b=faces[i+1]*3,d=faces[i+2]*3;
      signed+=(pos[a]*(pos[b+1]*pos[d+2]-pos[b+2]*pos[d+1])+pos[a+1]*(pos[b+2]*pos[d]-pos[b]*pos[d+2])+pos[a+2]*(pos[b]*pos[d+1]-pos[b+1]*pos[d]))/6;
    }
    const out=Uint32Array.from(faces);
    if(signed<0)for(let i=0;i<out.length;i+=3){const q=out[i+1];out[i+1]=out[i+2];out[i+2]=q}
    const edgeMap=new Map();
    for(let i=0;i<out.length;i+=3)for(const [a,b] of [[out[i],out[i+1]],[out[i+1],out[i+2]],[out[i+2],out[i]]]){
      const lo=Math.min(a,b),hi=Math.max(a,b),key=lo+':'+hi,e=edgeMap.get(key)||{count:0,dir:0};e.count++;e.dir+=a< b?1:-1;edgeMap.set(key,e);
    }
    for(const [key,e] of edgeMap)if(e.count!==2||e.dir!==0)throw new Error('surface must be closed and consistently oriented; invalid edge '+key);
    return out;
  }

  function createBody(positions,tetrahedraOrSurface,surfaceTriangles){
    if(!positions||typeof positions.length!=='number'||positions.length<12||positions.length%3!==0)throw new TypeError('positions must contain at least four XYZ vertices');
    let pos=Float32Array.from(positions);for(let i=0;i<pos.length;i++)if(!Number.isFinite(pos[i]))throw new TypeError('positions must contain only finite numbers');
    const originalN=pos.length/3;let tets,surface;
    if(surfaceTriangles&&typeof surfaceTriangles.length==='number'){
      tets=Uint32Array.from(tetrahedraOrSurface||[]);surface=Uint32Array.from(surfaceTriangles);
    }else{
      surface=Uint32Array.from(tetrahedraOrSurface||[]);
      const set=new Set(surface),centre=[0,0,0];for(const v of set){const k=v*3;centre[0]+=pos[k];centre[1]+=pos[k+1];centre[2]+=pos[k+2]}
      const n=Math.max(1,set.size);centre[0]/=n;centre[1]/=n;centre[2]/=n;
      const expanded=new Float32Array(pos.length+3);expanded.set(pos);expanded.set(centre,pos.length);pos=expanded;
      const fan=[];for(let i=0;i<surface.length;i+=3)fan.push(surface[i],surface[i+1],surface[i+2],originalN);tets=Uint32Array.from(fan);
    }
    const n=pos.length/3;
    if(surface.length<12||surface.length%3!==0)throw new TypeError('surfaceTriangles must contain at least four faces');
    if(tets.length<4||tets.length%4!==0)throw new TypeError('tetrahedra must contain groups of four indices');
    for(let i=0;i<surface.length;i++)if(surface[i]>=n)throw new RangeError('surface index is outside the vertex array');
    surface=orientSurface(pos,surface);
    const tetRest=new Float64Array(tets.length/4),mass=new Float64Array(n);let restVolume=0;
    for(let i=0;i<tets.length;i+=4){
      let a=tets[i],b=tets[i+1],c=tets[i+2],d=tets[i+3];
      for(const v of [a,b,c,d])if(v>=n)throw new RangeError('tetrahedron index is outside the vertex array');
      if(a===b||a===c||a===d||b===c||b===d||c===d)throw new Error('tetrahedron contains repeated vertices');
      let vol=tetVolume(pos,a*3,b*3,c*3,d*3);
      if(!Number.isFinite(vol)||Math.abs(vol)<1e-12)throw new Error('tetrahedral mesh contains a degenerate element');
      if(vol<0){const q=b;b=c;c=q;tets[i+1]=b;tets[i+2]=c;vol=-vol}
      tetRest[i/4]=vol;restVolume+=vol;const m=vol*.25;mass[a]+=m;mass[b]+=m;mass[c]+=m;mass[d]+=m;
    }
    if(!(restVolume>1e-12))throw new Error('tetrahedral mesh has no positive volume');
    const edgeMap=new Map();
    for(let i=0;i<tets.length;i+=4){
      const v=[tets[i],tets[i+1],tets[i+2],tets[i+3]];
      for(const pair of [[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]]){
        const a=v[pair[0]],b=v[pair[1]],lo=Math.min(a,b),hi=Math.max(a,b),key=lo+':'+hi;
        if(!edgeMap.has(key)){const A=lo*3,B=hi*3,dx=pos[A]-pos[B],dy=pos[A+1]-pos[B+1],dz=pos[A+2]-pos[B+2];edgeMap.set(key,{a:lo,b:hi,rest:Math.hypot(dx,dy,dz)})}
      }
    }
    const edges=Array.from(edgeMap.values()),surfaceSet=new Set(),neighbours=Array.from({length:n},()=>new Set()),triangles=[],vertexTriangles=Array.from({length:n},()=>[]),surfaceEdgeMap=new Map();
    for(let i=0;i<surface.length;i+=3){const a=surface[i],b=surface[i+1],c=surface[i+2],tri=[a,b,c];surfaceSet.add(a);surfaceSet.add(b);surfaceSet.add(c);neighbours[a].add(b);neighbours[a].add(c);neighbours[b].add(a);neighbours[b].add(c);neighbours[c].add(a);neighbours[c].add(b);triangles.push(tri);vertexTriangles[a].push(tri);vertexTriangles[b].push(tri);vertexTriangles[c].push(tri);for(const pair of [[a,b],[b,c],[c,a]]){const lo=Math.min(pair[0],pair[1]),hi=Math.max(pair[0],pair[1]);surfaceEdgeMap.set(lo+':'+hi,[lo,hi]);}}
    const surfaceVertices=Uint32Array.from(surfaceSet),surfaceEdges=Array.from(surfaceEdgeMap.values()),vertexEdges=Array.from({length:n},()=>[]),invMass=new Float32Array(n);for(const edge of surfaceEdges){vertexEdges[edge[0]].push(edge);vertexEdges[edge[1]].push(edge)}
    for(let i=0;i<n;i++)invMass[i]=mass[i]>1e-14?clamp(restVolume/mass[i],.05,500):0;
    const center=[0,0,0],rest=new Float32Array(pos.length),restRadius=new Float32Array(n);
    for(const v of surfaceVertices){const k=v*3;center[0]+=pos[k];center[1]+=pos[k+1];center[2]+=pos[k+2]}
    center[0]/=surfaceVertices.length;center[1]/=surfaceVertices.length;center[2]/=surfaceVertices.length;
    let meanRestRadius=0;
    for(let i=0;i<n;i++){const k=i*3;rest[k]=pos[k]-center[0];rest[k+1]=pos[k+1]-center[1];rest[k+2]=pos[k+2]-center[2];restRadius[i]=Math.hypot(rest[k],rest[k+1],rest[k+2]);if(surfaceSet.has(i))meanRestRadius+=restRadius[i]/surfaceVertices.length}
    for(const e of edges)e.radial=!surfaceSet.has(e.a)||!surfaceSet.has(e.b);
    const body={id:nextBodyId++,pos,vel:new Float32Array(pos.length),prev:new Float32Array(pos.length),rest,restRadius,invMass,edges,tets,surface,surfaceVertices,triangles,vertexTriangles,surfaceEdges,vertexEdges,neighbours,tetRest,edgeLambda:new Float32Array(edges.length),tetLambda:new Float32Array(tetRest.length),center,min:[0,0,0],max:[0,0,0],bound:0,scale:1,goal:1,charge:0,ax:0,ay:0,az:0,restVolume,meanRestRadius,measured:1,n,vertexCount:n,contactCount:0};
    measure(body);body.contactThickness=Math.max(.0006,body.bound*.023);return body;
  }

  // Initialise an inflatable body at a fraction of its reference size without changing the rest cage.
  function configureInflation(b,{scale=1,structure=0}={}){
    b.inflatable=true;b.structure=clamp(structure,0,1);b.scale=b.goal=clamp(scale,.25,2.85);
    if(b.structure>0){
      // Opposite surface chords preserve arm length and cylindrical proportions under pressure.
      const sv=b.surfaceVertices,seen=new Set(b.edges.map(e=>e.a+':'+e.b));
      for(const v of sv){const k=v*3;let best=-1,score=Infinity;for(const u of sv){if(u===v)continue;const j=u*3,den=Math.max(EPS,b.restRadius[v]*b.restRadius[u]),dot=(b.rest[k]*b.rest[j]+b.rest[k+1]*b.rest[j+1]+b.rest[k+2]*b.rest[j+2])/den;if(dot<score){score=dot;best=u}}
        if(best<0||score>-.75)continue;const a=Math.min(v,best),c=Math.max(v,best),key=a+':'+c;if(seen.has(key))continue;seen.add(key);const i=a*3,j=c*3;b.edges.push({a,b:c,rest:Math.hypot(b.rest[i]-b.rest[j],b.rest[i+1]-b.rest[j+1],b.rest[i+2]-b.rest[j+2]),brace:true});
      }b.edgeLambda=new Float32Array(b.edges.length);
    }
    for(let i=0;i<b.pos.length;i+=3)for(let k=0;k<3;k++)b.pos[i+k]=b.center[k]+b.rest[i+k]*b.scale;
    b.prev.set(b.pos);b.vel.fill(0);measure(b);b.measured=b.scale;return b;
  }
  // Shape matching uses an iteratively fitted proper rotation, not a world-aligned spring.
  function floppy(soft){const t=clamp((soft-.64)/.36,0,1);return t*t*(3-2*t)}
  function retention(b,soft){const t=clamp((soft-.35)/.65,0,1);return (.22+.78*(b.structure||0))*(1-(.90-.22*(b.structure||0))*t*t)*(1-.92*floppy(soft))}
  function solveShapeMemory(b,soft){
    if(!b.inflatable)return;const p=b.pos,r=b.rest,c=b.center,sv=b.surfaceVertices,weight=retention(b,soft),strength=.28*weight;if(strength<.001)return;
    const A=[0,0,0,0,0,0,0,0,0];for(const v of sv){const k=v*3,x=p[k]-c[0],y=p[k+1]-c[1],z=p[k+2]-c[2];for(let j=0;j<3;j++){const w=r[k+j];A[j*3]+=x*w;A[j*3+1]+=y*w;A[j*3+2]+=z*w}}
    const R=b.fitRotation||(b.fitRotation=[1,0,0,0,1,0,0,0,1]);
    for(let it=0;it<5;it++){let x=0,y=0,z=0,d=0;for(let k=0;k<9;k+=3){x+=R[k+1]*A[k+2]-R[k+2]*A[k+1];y+=R[k+2]*A[k]-R[k]*A[k+2];z+=R[k]*A[k+1]-R[k+1]*A[k];d+=R[k]*A[k]+R[k+1]*A[k+1]+R[k+2]*A[k+2]}const den=Math.abs(d)+1e-10;x/=den;y/=den;z/=den;const l=Math.hypot(x,y,z);if(l<1e-5)break;const angle=Math.min(.65,l),co=Math.cos(angle),si=Math.sin(angle),u=x/l,v=y/l,w=z/l;for(let k=0;k<9;k+=3){const a=R[k],b=R[k+1],c=R[k+2],q=(u*a+v*b+w*c)*(1-co);R[k]=a*co+(v*c-w*b)*si+u*q;R[k+1]=b*co+(w*a-u*c)*si+v*q;R[k+2]=c*co+(u*b-v*a)*si+w*q}}
    const cap=b.bound*.10;for(let k=0;k<p.length;k+=3){const x=r[k]*b.scale,y=r[k+1]*b.scale,z=r[k+2]*b.scale,dx=c[0]+R[0]*x+R[3]*y+R[6]*z-p[k],dy=c[1]+R[1]*x+R[4]*y+R[7]*z-p[k+1],dz=c[2]+R[2]*x+R[5]*y+R[8]*z-p[k+2],f=Math.min(strength,cap/Math.max(EPS,Math.hypot(dx,dy,dz)));p[k]+=dx*f;p[k+1]+=dy*f;p[k+2]+=dz*f}
  }
  function solveEdges(b,dt,compliance){
    const p=b.pos,w=b.invMass,L=b.edgeLambda;const baseAlpha=compliance/(dt*dt);
    for(let i=0;i<b.edges.length;i++){const e=b.edges[i],alpha=baseAlpha*(w[e.a]+w[e.b])*(e.brace?.25+5*(1-(b._retention||0)):1-.65*(b._retention||0))*(1+(b._flop||0)*(e.brace?4.2:e.radial?3.1:1.6)),a=e.a*3,d=e.b*3,dx=p[d]-p[a],dy=p[d+1]-p[a+1],dz=p[d+2]-p[a+2],len=Math.hypot(dx,dy,dz)||EPS,C=(len-e.rest*b.scale)*(len<e.rest*b.scale?1-(b._flop||0)*(e.brace?.64:e.radial?.58:.40):1),wa=w[e.a],wb=w[e.b],den=wa+wb+alpha;if(den<=EPS)continue;
      const pd=b.prev,oldLen=Math.hypot(pd[d]-pd[a],pd[d+1]-pd[a+1],pd[d+2]-pd[a+2]);const dl=-(C+alpha*L[i]+(b._strainDamping||0)*(len-oldLen))/den;L[i]+=dl;const nx=dx/len,ny=dy/len,nz=dz/len;
      p[a]-=wa*dl*nx;p[a+1]-=wa*dl*ny;p[a+2]-=wa*dl*nz;p[d]+=wb*dl*nx;p[d+1]+=wb*dl*ny;p[d+2]+=wb*dl*nz;
    }
  }
  function limitStrain(b){const p=b.pos,w=b.invMass;for(const e of b.edges){const a=e.a*3,c=e.b*3,dx=p[c]-p[a],dy=p[c+1]-p[a+1],dz=p[c+2]-p[a+2],len=Math.hypot(dx,dy,dz),max=e.rest*b.scale*(1.33+.30*(1-(b._retention||0))+.10*(b._flop||0));if(len<=max||len<EPS)continue;const den=w[e.a]+w[e.b];if(den<EPS)continue;const q=(len-max)/len/den*.85;for(let k=0;k<3;k++){const d=(p[c+k]-p[a+k])*q;p[a+k]+=d*w[e.a];p[c+k]-=d*w[e.b]}}}
  function solveTetVolumes(b,dt,compliance){
    const p=b.pos,t=b.tets,w=b.invMass,L=b.tetLambda,relativeAlpha=compliance/(dt*dt);
    for(let i=0,j=0;i<t.length;i+=4,j++){
      const ia=t[i]*3,ib=t[i+1]*3,ic=t[i+2]*3,id=t[i+3]*3;
      const ax=p[ib]-p[ia],ay=p[ib+1]-p[ia+1],az=p[ib+2]-p[ia+2],bx=p[ic]-p[ia],by=p[ic+1]-p[ia+1],bz=p[ic+2]-p[ia+2],cx=p[id]-p[ia],cy=p[id+1]-p[ia+1],cz=p[id+2]-p[ia+2];
      const g1x=(by*cz-bz*cy)/6,g1y=(bz*cx-bx*cz)/6,g1z=(bx*cy-by*cx)/6;
      const g2x=(cy*az-cz*ay)/6,g2y=(cz*ax-cx*az)/6,g2z=(cx*ay-cy*ax)/6;
      const g3x=(ay*bz-az*by)/6,g3y=(az*bx-ax*bz)/6,g3z=(ax*by-ay*bx)/6;
      const g0x=-g1x-g2x-g3x,g0y=-g1y-g2y-g3y,g0z=-g1z-g2z-g3z;
      const V=(ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx))/6,target=b.tetRest[j]*b.scale*b.scale*b.scale,floor=target*(.32-.04*(b._flop||0)),guard=V<floor,C=V-(guard?floor:target);
      const grad=w[t[i]]*(g0x*g0x+g0y*g0y+g0z*g0z)+w[t[i+1]]*(g1x*g1x+g1y*g1y+g1z*g1z)+w[t[i+2]]*(g2x*g2x+g2y*g2y+g2z*g2z)+w[t[i+3]]*(g3x*g3x+g3y*g3y+g3z*g3z);const alpha=guard?0:grad*relativeAlpha*(1+12*(b._flop||0)),den=grad+alpha;
      if(den<1e-20)continue;if(guard)L[j]=0;const raw=-(C+alpha*L[j])/den;const maxMove=Math.max(.0001,b.bound*.12),maxGrad=Math.max(w[t[i]]*Math.hypot(g0x,g0y,g0z),w[t[i+1]]*Math.hypot(g1x,g1y,g1z),w[t[i+2]]*Math.hypot(g2x,g2y,g2z),w[t[i+3]]*Math.hypot(g3x,g3y,g3z),1e-12),dl=clamp(raw,-maxMove/maxGrad,maxMove/maxGrad)*(guard?1:1-.82*(b._flop||0));if(!guard)L[j]+=dl;
      const w0=w[t[i]],w1=w[t[i+1]],w2=w[t[i+2]],w3=w[t[i+3]];
      p[ia]+=w0*dl*g0x;p[ia+1]+=w0*dl*g0y;p[ia+2]+=w0*dl*g0z;
      p[ib]+=w1*dl*g1x;p[ib+1]+=w1*dl*g1y;p[ib+2]+=w1*dl*g1z;
      p[ic]+=w2*dl*g2x;p[ic+1]+=w2*dl*g2y;p[ic+2]+=w2*dl*g2z;
      p[id]+=w3*dl*g3x;p[id+1]+=w3*dl*g3y;p[id+2]+=w3*dl*g3z;
    }
  }
  // Global enclosed-volume constraint. Local tets may shear and compress but retain a signed lower bound.
  // The global pressure acts along surface area gradients, rather than pulling every spoke straight.
  function solveWholeVolume(b,bulk){
    const flop=b._flop||0;if(flop<.001)return;const p=b.pos,c=b.center,g=b.volumeGradient||(b.volumeGradient=new Float64Array(p.length));g.fill(0);let vol=0;
    for(const t of b.triangles){const a=t[0]*3,d=t[1]*3,e=t[2]*3,ax=p[a]-c[0],ay=p[a+1]-c[1],az=p[a+2]-c[2],bx=p[d]-c[0],by=p[d+1]-c[1],bz=p[d+2]-c[2],cx=p[e]-c[0],cy=p[e+1]-c[1],cz=p[e+2]-c[2];
      const gx=(by*cz-bz*cy)/6,gy=(bz*cx-bx*cz)/6,gz=(bx*cy-by*cx)/6;vol+=ax*gx+ay*gy+az*gz;g[a]+=gx;g[a+1]+=gy;g[a+2]+=gz;g[d]+=(cy*az-cz*ay)/6;g[d+1]+=(cz*ax-cx*az)/6;g[d+2]+=(cx*ay-cy*ax)/6;g[e]+=(ay*bz-az*by)/6;g[e+1]+=(az*bx-ax*bz)/6;g[e+2]+=(ax*by-ay*bx)/6;
    }
    let den=0;for(const v of b.surfaceVertices){const k=v*3;den+=b.invMass[v]*(g[k]*g[k]+g[k+1]*g[k+1]+g[k+2]*g[k+2])}if(den<1e-20)return;
    const target=b.restVolume*b.scale**3,lambda=(target-vol)/den*flop*(.22+.30*bulk),limit=Math.max(.00012,b.bound*.022);
    for(const v of b.surfaceVertices){const k=v*3,f=lambda*b.invMass[v],x=g[k]*f,y=g[k+1]*f,z=g[k+2]*f,m=Math.min(1,limit/Math.max(1e-12,Math.hypot(x,y,z)));p[k]+=x*m;p[k+1]+=y*m;p[k+2]+=z*m}
  }
  // Weak curvature regularisation only on floppy skins. It suppresses needle-like single-vertex kinks
  // while leaving broader compression folds free to form. Corrections are staged (Jacobi).
  function softenCurvature(b){
    const flop=b._flop||0;if(flop<.001)return;const p=b.pos,d=b.curvatureDelta||(b.curvatureDelta=new Float32Array(p.length));d.fill(0);
    for(const v of b.surfaceVertices){const k=v*3,ns=b.neighbours[v];if(!ns.size)continue;let x=0,y=0,z=0,avg=0;for(const j of ns){const l=j*3;x+=p[l]-p[k];y+=p[l+1]-p[k+1];z+=p[l+2]-p[k+2];avg+=Math.hypot(p[l]-p[k],p[l+1]-p[k+1],p[l+2]-p[k+2])}const length=Math.hypot(x,y,z)/ns.size;if(length<avg/ns.size*.19)continue;const f=flop*.035/ns.size;d[k]=x*f;d[k+1]=y*f;d[k+2]=z*f}for(const v of b.surfaceVertices){const k=v*3;p[k]+=d[k];p[k+1]+=d[k+1];p[k+2]+=d[k+2]}
  }
  function solveRounding(b,amount,softness){
    if(amount<=1e-5)return;const p=b.pos,c=b.center,influence=clamp((b.scale-1)/.72,0,1)*amount;if(influence<=1e-5)return;
    const strength=influence*(.26+.38*(1-softness));
    for(let i=0;i<b.surfaceVertices.length;i++){const v=b.surfaceVertices[i],k=v*3,dx=p[k]-c[0],dy=p[k+1]-c[1],dz=p[k+2]-c[2],r=Math.hypot(dx,dy,dz)||EPS,target=b.scale*(b.restRadius[v]*(1-influence)+b.meanRestRadius*influence),correction=(target-r)*strength*b.invMass[v]/(b.invMass[v]+.35);p[k]+=dx/r*correction;p[k+1]+=dy/r*correction;p[k+2]+=dz/r*correction}
  }
  function closestPointTriangle(px,py,pz,ax,ay,az,bx,by,bz,cx,cy,cz){
    const abx=bx-ax,aby=by-ay,abz=bz-az,acx=cx-ax,acy=cy-ay,acz=cz-az,apx=px-ax,apy=py-ay,apz=pz-az,d1=abx*apx+aby*apy+abz*apz,d2=acx*apx+acy*apy+acz*apz;
    let u,v,w;
    if(d1<=0&&d2<=0){u=1;v=0;w=0}else{const bpx=px-bx,bpy=py-by,bpz=pz-bz,d3=abx*bpx+aby*bpy+abz*bpz,d4=acx*bpx+acy*bpy+acz*bpz;
      if(d3>=0&&d4<=d3){u=0;v=1;w=0}else{const vc=d1*d4-d3*d2;if(vc<=0&&d1>=0&&d3<=0){const t=d1/(d1-d3);u=1-t;v=t;w=0}else{const cpx=px-cx,cpy=py-cy,cpz=pz-cz,d5=abx*cpx+aby*cpy+abz*cpz,d6=acx*cpx+acy*cpy+acz*cpz;
        if(d6>=0&&d5<=d6){u=0;v=0;w=1}else{const vb=d5*d2-d1*d6;if(vb<=0&&d2>=0&&d6<=0){const t=d2/(d2-d6);u=1-t;v=0;w=t}else{const va=d3*d6-d5*d4;if(va<=0&&(d4-d3)>=0&&(d5-d6)>=0){const t=(d4-d3)/((d4-d3)+(d5-d6));u=0;v=1-t;w=t}else{const den=1/(va+vb+vc);v=vb*den;w=vc*den;u=1-v-w}}}}}}
    return [u,v,w];
  }
  function rayCandidates(body,x,y,z,dx,dy,dz){const {nodes,order}=body.bvh,out=[],stack=[0];while(stack.length){const n=nodes[stack.pop()],b=n.box;let lo=0,hi=Infinity;for(let j=0;j<3;j++){const p=j===0?x:j===1?y:z,d=j===0?dx:j===1?dy:dz;const a=(b[j]-p)/d,c=(b[j+3]-p)/d;lo=Math.max(lo,Math.min(a,c));hi=Math.min(hi,Math.max(a,c))}if(hi<lo)continue;if(n.count){for(let j=0;j<n.count;j++)out.push(body.triangles[order[n.start+j]])}else stack.push(n.left,n.right)}return out;}
  function rayParity(body,x,y,z,dx,dy,dz){
    const p=body.pos;let hits=0;const candidates=body.bvh?rayCandidates(body,x,y,z,dx,dy,dz):body.triangles;
    for(const tri of candidates){const ia=tri[0]*3,ib=tri[1]*3,ic=tri[2]*3,ax=p[ia],ay=p[ia+1],az=p[ia+2],e1x=p[ib]-ax,e1y=p[ib+1]-ay,e1z=p[ib+2]-az,e2x=p[ic]-ax,e2y=p[ic+1]-ay,e2z=p[ic+2]-az,hx=dy*e2z-dz*e2y,hy=dz*e2x-dx*e2z,hz=dx*e2y-dy*e2x,det=e1x*hx+e1y*hy+e1z*hz;
      if(Math.abs(det)<1e-10)continue;const inv=1/det,sx=x-ax,sy=y-ay,sz=z-az,u=(sx*hx+sy*hy+sz*hz)*inv;if(u<=1e-7||u>=1-1e-7)continue;
      const qx=sy*e1z-sz*e1y,qy=sz*e1x-sx*e1z,qz=sx*e1y-sy*e1x,v=(dx*qx+dy*qy+dz*qz)*inv;if(v<=1e-7||u+v>=1-1e-7)continue;const t=(e2x*qx+e2y*qy+e2z*qz)*inv;if(t>1e-7)hits++;
    }return (hits&1)===1;
  }
  function pointInside(body,x,y,z){
    const a=rayParity(body,x,y,z,1,.371390676,.217129272),b=rayParity(body,x,y,z,.217129272,1,.413271),c=rayParity(body,x,y,z,.331271,.179317,1);
    return (Number(a)+Number(b)+Number(c))>=2;
  }
  function contactCandidate(A,vertex,B,tri){
    const p=A.pos,q=B.pos,vi=vertex*3,ia=tri[0]*3,ib=tri[1]*3,ic=tri[2]*3,ax=q[ia],ay=q[ia+1],az=q[ia+2],bx=q[ib],by=q[ib+1],bz=q[ib+2],cx=q[ic],cy=q[ic+1],cz=q[ic+2];
    let nx=(by-ay)*(cz-az)-(bz-az)*(cy-ay),ny=(bz-az)*(cx-ax)-(bx-ax)*(cz-az),nz=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax),nl=Math.hypot(nx,ny,nz);if(nl<EPS)return null;nx/=nl;ny/=nl;nz/=nl;
    const bary=closestPointTriangle(p[vi],p[vi+1],p[vi+2],ax,ay,az,bx,by,bz,cx,cy,cz),qx=ax*bary[0]+bx*bary[1]+cx*bary[2],qy=ay*bary[0]+by*bary[1]+cy*bary[2],qz=az*bary[0]+bz*bary[1]+cz*bary[2],dx=p[vi]-qx,dy=p[vi+1]-qy,dz=p[vi+2]-qz,dist=Math.hypot(dx,dy,dz);
    return {A,vertex,B,tri,bary,nx,ny,nz,dist,ia,ib,ic,dx,dy,dz};
  }
  function applyVertexTriangle(c,penetration,contacts,thickness){
    const A=c.A,B=c.B,p=A.pos,q=B.pos,wa=A.invMass[c.vertex],bar=c.bary,wb0=B.invMass[c.tri[0]],wb1=B.invMass[c.tri[1]],wb2=B.invMass[c.tri[2]],den=wa+bar[0]*bar[0]*wb0+bar[1]*bar[1]*wb1+bar[2]*bar[2]*wb2;
    if(den<EPS)return 0;const dl=Math.min(penetration,Math.max(thickness*2,Math.min(A.bound,B.bound)*.30))/den,k=c.vertex*3;
    p[k]+=c.nx*dl*wa;p[k+1]+=c.ny*dl*wa;p[k+2]+=c.nz*dl*wa;
    q[c.ia]-=c.nx*dl*bar[0]*wb0;q[c.ia+1]-=c.ny*dl*bar[0]*wb0;q[c.ia+2]-=c.nz*dl*bar[0]*wb0;
    q[c.ib]-=c.nx*dl*bar[1]*wb1;q[c.ib+1]-=c.ny*dl*bar[1]*wb1;q[c.ib+2]-=c.nz*dl*bar[1]*wb1;
    q[c.ic]-=c.nx*dl*bar[2]*wb2;q[c.ic+1]-=c.ny*dl*bar[2]*wb2;q[c.ic+2]-=c.nz*dl*bar[2]*wb2;
    if(contacts){c.type='vertex';contacts.push(c)}return 1;
  }
  function closestTrianglesForPoint(body,x,y,z,count=4,filter=null){
    const nearest=[];for(const v of body.surfaceVertices){if(filter&&!filter(v))continue;const k=v*3,dx=body.pos[k]-x,dy=body.pos[k+1]-y,dz=body.pos[k+2]-z,d2=dx*dx+dy*dy+dz*dz;let at=nearest.length;while(at>0&&nearest[at-1][0]>d2)at--;nearest.splice(at,0,[d2,v]);if(nearest.length>count)nearest.pop()}
    const out=[],seen=new Set();for(const item of nearest)for(const tri of body.vertexTriangles[item[1]]){const key=tri.join(':');if(!seen.has(key)){seen.add(key);out.push(tri)}}return out.length?out:body.triangles;
  }
  function bestVertexTriangle(A,vertex,B,triangles,thickness,contacts,skip){
    let best=null;for(let j=0;j<triangles.length;j++){const tri=triangles[j];if(skip&&skip(tri))continue;const candidate=contactCandidate(A,vertex,B,tri);if(candidate&&(!best||candidate.dist<best.dist))best=candidate;}
    if(!best)return 0;const k=vertex*3;let inside=A===B?best.dx*best.nx+best.dy*best.ny+best.dz*best.nz<0:pointInside(B,A.pos[k],A.pos[k+1],A.pos[k+2]);const signedSide=best.dx*best.nx+best.dy*best.ny+best.dz*best.nz;if(A!==B&&best.dist<thickness*2&&Math.abs(signedSide)>1e-7)inside=signedSide<0;
    if(A===B){if(best.dist>=thickness)return 0;const d=Math.max(EPS,best.dist);const old=A.prev,bar=best.bary,ia=best.ia,ib=best.ib,ic=best.ic,ox=old[k]-(old[ia]*bar[0]+old[ib]*bar[1]+old[ic]*bar[2]),oy=old[k+1]-(old[ia+1]*bar[0]+old[ib+1]*bar[1]+old[ic+1]*bar[2]),oz=old[k+2]-(old[ia+2]*bar[0]+old[ib+2]*bar[1]+old[ic+2]*bar[2]);if(best.dist>EPS){const sign=ox*best.dx+oy*best.dy+oz*best.dz<0?-1:1;best.nx=best.dx/d*sign;best.ny=best.dy/d*sign;best.nz=best.dz/d*sign;}return applyVertexTriangle(best,thickness-best.dist,contacts,thickness)}
    if(inside){if(best.dist<1e-6)return 0;best.nx=-best.dx/best.dist;best.ny=-best.dy/best.dist;best.nz=-best.dz/best.dist;return applyVertexTriangle(best,best.dist+thickness,contacts,thickness)}
    if(best.dist>=thickness)return 0;if(best.dist>EPS){best.nx=best.dx/best.dist;best.ny=best.dy/best.dist;best.nz=best.dz/best.dist}
    return applyVertexTriangle(best,thickness-best.dist,contacts,thickness);
  }
  function segmentClosest(a,b,c,d){
    const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=d[0]-c[0],vy=d[1]-c[1],vz=d[2]-c[2],wx=a[0]-c[0],wy=a[1]-c[1],wz=a[2]-c[2];
    const aa=ux*ux+uy*uy+uz*uz,bb=ux*vx+uy*vy+uz*vz,cc=vx*vx+vy*vy+vz*vz,dd=ux*wx+uy*wy+uz*wz,ee=vx*wx+vy*wy+vz*wz,den=aa*cc-bb*bb;
    let s=den>EPS?clamp((bb*ee-cc*dd)/den,0,1):0,t=cc>EPS?clamp((bb*s+ee)/cc,0,1):0;
    if(aa>EPS)s=clamp((bb*t-dd)/aa,0,1);t=cc>EPS?clamp((bb*s+ee)/cc,0,1):0;
    return {s,t,dx:(a[0]+ux*s)-(c[0]+vx*t),dy:(a[1]+uy*s)-(c[1]+vy*t),dz:(a[2]+uz*s)-(c[2]+vz*t)};
  }
  function solveEdgeEdge(a,b,ea,eb,thickness,contacts){
    const a0=ea[0]*3,a1=ea[1]*3,b0=eb[0]*3,b1=eb[1]*3,p=a.pos,q=b.pos;
    const cp=segmentClosest([p[a0],p[a0+1],p[a0+2]],[p[a1],p[a1+1],p[a1+2]],[q[b0],q[b0+1],q[b0+2]],[q[b1],q[b1+1],q[b1+2]]);
    const dist=Math.hypot(cp.dx,cp.dy,cp.dz);if(dist>=thickness)return 0;
    let nx,ny,nz;if(dist>EPS){nx=cp.dx/dist;ny=cp.dy/dist;nz=cp.dz/dist}else{
      const ux=p[a1]-p[a0],uy=p[a1+1]-p[a0+1],uz=p[a1+2]-p[a0+2],vx=q[b1]-q[b0],vy=q[b1+1]-q[b0+1],vz=q[b1+2]-q[b0+2];
      nx=uy*vz-uz*vy;ny=uz*vx-ux*vz;nz=ux*vy-uy*vx;let nl=Math.hypot(nx,ny,nz);
      if(nl<EPS){nx=a.center[0]-b.center[0];ny=a.center[1]-b.center[1];nz=a.center[2]-b.center[2];nl=Math.hypot(nx,ny,nz)||1}else{}nx/=nl;ny/=nl;nz/=nl;
      const mx=a.center[0]-b.center[0],my=a.center[1]-b.center[1],mz=a.center[2]-b.center[2];if(nx*mx+ny*my+nz*mz<0){nx=-nx;ny=-ny;nz=-nz}
    }
    const oldX=(a.prev[a0]*(1-cp.s)+a.prev[a1]*cp.s)-(b.prev[b0]*(1-cp.t)+b.prev[b1]*cp.t),oldY=(a.prev[a0+1]*(1-cp.s)+a.prev[a1+1]*cp.s)-(b.prev[b0+1]*(1-cp.t)+b.prev[b1+1]*cp.t),oldZ=(a.prev[a0+2]*(1-cp.s)+a.prev[a1+2]*cp.s)-(b.prev[b0+2]*(1-cp.t)+b.prev[b1+2]*cp.t);const crossed=oldX*nx+oldY*ny+oldZ*nz<0&&Math.hypot(oldX,oldY,oldZ)>thickness*.2;if(crossed){nx=-nx;ny=-ny;nz=-nz}const wa0=a.invMass[ea[0]],wa1=a.invMass[ea[1]],wb0=b.invMass[eb[0]],wb1=b.invMass[eb[1]],ca=1-cp.s,cb=cp.s,cc=1-cp.t,cd=cp.t,den=wa0*ca*ca+wa1*cb*cb+wb0*cc*cc+wb1*cd*cd;if(den<EPS)return 0;
    const dl=(thickness+(crossed?dist:-dist))/den;p[a0]+=nx*dl*wa0*ca;p[a0+1]+=ny*dl*wa0*ca;p[a0+2]+=nz*dl*wa0*ca;p[a1]+=nx*dl*wa1*cb;p[a1+1]+=ny*dl*wa1*cb;p[a1+2]+=nz*dl*wa1*cb;
    q[b0]-=nx*dl*wb0*cc;q[b0+1]-=ny*dl*wb0*cc;q[b0+2]-=nz*dl*wb0*cc;q[b1]-=nx*dl*wb1*cd;q[b1+1]-=ny*dl*wb1*cd;q[b1+2]-=nz*dl*wb1*cd;
    if(contacts)contacts.push({type:'edge',A:a,B:b,ea,eb,s:cp.s,t:cp.t,nx,ny,nz});return 1;
  }
  function solveSelfContacts(b,thickness,contacts){
    const sv=b.surfaceVertices,near=b.neighbours;let count=0;
    for(let i=0;i<sv.length;i++){const v=sv[i],adj=near[v],k=v*3,local=closestTrianglesForPoint(b,b.pos[k],b.pos[k+1],b.pos[k+2],8,x=>x!==v&&!adj.has(x));count+=bestVertexTriangle(b,v,b,local,thickness,contacts,tri=>tri[0]===v||tri[1]===v||tri[2]===v||adj.has(tri[0])||adj.has(tri[1])||adj.has(tri[2]));}
    return count;
  }
  function solveFaceCentroid(A,faceA,B,thickness,contacts){
    const p=A.pos,ids=faceA.map(v=>v*3),x=(p[ids[0]]+p[ids[1]]+p[ids[2]])/3,y=(p[ids[0]+1]+p[ids[1]+1]+p[ids[2]+1])/3,z=(p[ids[0]+2]+p[ids[1]+2]+p[ids[2]+2])/3;
    let best=null;
    for(let ti=0;ti<B.triangles.length;ti++){const tri=B.triangles[ti],bounds=B.triBounds;if(best&&bounds){const k=ti*6,dx=Math.max(bounds[k]-x,0,x-bounds[k+3]),dy=Math.max(bounds[k+1]-y,0,y-bounds[k+4]),dz=Math.max(bounds[k+2]-z,0,z-bounds[k+5]);if(dx*dx+dy*dy+dz*dz>best.dist*best.dist)continue;}const q=B.pos,ia=tri[0]*3,ib=tri[1]*3,ic=tri[2]*3,ax=q[ia],ay=q[ia+1],az=q[ia+2],bx=q[ib],by=q[ib+1],bz=q[ib+2],cx=q[ic],cy=q[ic+1],cz=q[ic+2];
      let nx=(by-ay)*(cz-az)-(bz-az)*(cy-ay),ny=(bz-az)*(cx-ax)-(bx-ax)*(cz-az),nz=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax),nl=Math.hypot(nx,ny,nz);if(nl<EPS)continue;nx/=nl;ny/=nl;nz/=nl;
      const bary=closestPointTriangle(x,y,z,ax,ay,az,bx,by,bz,cx,cy,cz),qx=ax*bary[0]+bx*bary[1]+cx*bary[2],qy=ay*bary[0]+by*bary[1]+cy*bary[2],qz=az*bary[0]+bz*bary[1]+cz*bary[2],dx=x-qx,dy=y-qy,dz=z-qz,dist=Math.hypot(dx,dy,dz);
      if(!best||dist<best.dist)best={tri,bary,nx,ny,nz,dist,dx,dy,dz};
    }
    if(!best)return 0;const inside=(best.dx*(x-B.center[0])+best.dy*(y-B.center[1])+best.dz*(z-B.center[2]))<0;if(!inside&&best.dist>=thickness)return 0;if(inside&&best.dist<1e-6)return 0;
    let nx=best.nx,ny=best.ny,nz=best.nz,penetration;if(inside){nx=-best.dx/Math.max(best.dist,EPS);ny=-best.dy/Math.max(best.dist,EPS);nz=-best.dz/Math.max(best.dist,EPS);penetration=best.dist+thickness}else{if(best.dist>EPS){nx=best.dx/best.dist;ny=best.dy/best.dist;nz=best.dz/best.dist}penetration=thickness-best.dist}
    const barA=[1/3,1/3,1/3],barB=best.bary,wA=faceA.map(v=>A.invMass[v]),wB=best.tri.map(v=>B.invMass[v]),den=wA[0]/9+wA[1]/9+wA[2]/9+barB[0]*barB[0]*wB[0]+barB[1]*barB[1]*wB[1]+barB[2]*barB[2]*wB[2];if(den<EPS)return 0;
    const dl=Math.min(penetration,thickness*.45)/den;for(let i=0;i<3;i++){const k=ids[i],w=wA[i]/3;p[k]+=nx*dl*w;p[k+1]+=ny*dl*w;p[k+2]+=nz*dl*w}
    const q=B.pos;for(let i=0;i<3;i++){const k=best.tri[i]*3,w=barB[i]*wB[i];q[k]-=nx*dl*w;q[k+1]-=ny*dl*w;q[k+2]-=nz*dl*w}
    if(contacts)contacts.push({type:'face',A,B,ea:faceA,eb:best.tri,baryA:barA,baryB:barB,nx,ny,nz});return 1;
  }
  function supportVertices(body,dx,dy,dz){
    const sv=body.surfaceVertices,c=body.center,rank=[[-Infinity,-1],[-Infinity,-1],[-Infinity,-1]];
    for(let i=0;i<sv.length;i++){const v=sv[i],k=v*3,s=(body.pos[k]-c[0])*dx+(body.pos[k+1]-c[1])*dy+(body.pos[k+2]-c[2])*dz;
      if(s>rank[0][0]){rank[2]=rank[1];rank[1]=rank[0];rank[0]=[s,v]}else if(s>rank[1][0]){rank[2]=rank[1];rank[1]=[s,v]}else if(s>rank[2][0])rank[2]=[s,v];
    }
    return rank.slice(0,2).filter(x=>x[1]>=0).map(x=>x[1]);
  }
  function solveSupportPlane(a,b,thickness,contacts){
    const dx=b.center[0]-a.center[0],dy=b.center[1]-a.center[1],dz=b.center[2]-a.center[2],dist=Math.hypot(dx,dy,dz)||EPS,nx=dx/dist,ny=dy/dist,nz=dz/dist,va=supportVertices(a,nx,ny,nz),vb=supportVertices(b,-nx,-ny,-nz);
    let ra=0,rb=0;for(const v of va){const k=v*3;ra=Math.max(ra,(a.pos[k]-a.center[0])*nx+(a.pos[k+1]-a.center[1])*ny+(a.pos[k+2]-a.center[2])*nz)}for(const v of vb){const k=v*3;rb=Math.max(rb,-((b.pos[k]-b.center[0])*nx+(b.pos[k+1]-b.center[1])*ny+(b.pos[k+2]-b.center[2])*nz))}
    const penetration=ra+rb-dist;if(penetration<=thickness*.15)return 0;
    const wa=1/va.length,wb=1/vb.length;let den=0;for(const v of va)den+=a.invMass[v]*wa*wa;for(const v of vb)den+=b.invMass[v]*wb*wb;if(den<EPS)return 0;
    const correction=Math.min(penetration,Math.max(thickness*.9,Math.min(a.bound,b.bound)*.035)),dl=correction/den;
    for(const v of va){const k=v*3,w=a.invMass[v]*wa;a.pos[k]-=nx*dl*w;a.pos[k+1]-=ny*dl*w;a.pos[k+2]-=nz*dl*w}
    for(const v of vb){const k=v*3,w=b.invMass[v]*wb;b.pos[k]+=nx*dl*w;b.pos[k+1]+=ny*dl*w;b.pos[k+2]+=nz*dl*w}
    if(contacts)contacts.push({type:'support',A:a,B:b,ea:va,eb:vb,weightsA:va.map(()=>wa),weightsB:vb.map(()=>wb),nx:-nx,ny:-ny,nz:-nz});return 1;
  }
  // Complete bilateral vertex/triangle manifold. Triangle AABBs prune exact closest-point queries.
  // Unlike radial support-plane contacts, this respects concave junctions and cylindrical ends.
  function surfacePass(A,B,thickness,contacts){
    const p=A.pos,q=B.pos,bb=B.triBounds;let count=0;
    for(const v of A.surfaceVertices){
      const k=v*3,x=p[k],y=p[k+1],z=p[k+2];
      if(x<B.min[0]-thickness||x>B.max[0]+thickness||y<B.min[1]-thickness||y>B.max[1]+thickness||z<B.min[2]-thickness||z>B.max[2]+thickness)continue;
      const insideBox=x>=B.min[0]&&x<=B.max[0]&&y>=B.min[1]&&y<=B.max[1]&&z>=B.min[2]&&z<=B.max[2];
      const best=nearestSurface(A,v,B,insideBox?Infinity:thickness*thickness);
      if(!best)continue;
      const signed=best.dx*best.nx+best.dy*best.ny+best.dz*best.nz;
      // A ray parity query resolves ambiguous concave/back-facing nearest features.
      const inside=insideBox&&pointInside(B,x,y,z);
      if(!inside&&best.dist>=thickness)continue;
      if(best.dist>EPS){const sign=inside?-1:1;best.nx=sign*best.dx/best.dist;best.ny=sign*best.dy/best.dist;best.nz=sign*best.dz/best.dist}
      count+=applyVertexTriangle(best,inside?best.dist+thickness:thickness-best.dist,contacts,thickness);
    }return count;
  }
  function escapeContainment(inner,outer,thickness){
    if(!inner.inflatable||!outer.inflatable)return 0;
    for(let k=0;k<3;k++)if(inner.min[k]<outer.min[k]-thickness||inner.max[k]>outer.max[k]+thickness)return 0;
    if(inner.bound>outer.bound*.92||!pointInside(outer,...inner.center))return 0;
    // Use the closest surface to the inner centre, not conflicting per-vertex normals.
    const x=inner.center[0],y=inner.center[1],z=inner.center[2],p=outer.pos;let best=Infinity,nx=0,ny=0,nz=0;
    for(const t of outer.triangles){const a=t[0]*3,b=t[1]*3,c=t[2]*3,w=closestPointTriangle(x,y,z,p[a],p[a+1],p[a+2],p[b],p[b+1],p[b+2],p[c],p[c+1],p[c+2]),dx=p[a]*w[0]+p[b]*w[1]+p[c]*w[2]-x,dy=p[a+1]*w[0]+p[b+1]*w[1]+p[c+1]*w[2]-y,dz=p[a+2]*w[0]+p[b+2]*w[1]+p[c+2]*w[2]-z,d=dx*dx+dy*dy+dz*dz;if(d<best){best=d;nx=dx;ny=dy;nz=dz}}
    const d=Math.sqrt(best);if(d<EPS||!Number.isFinite(d))return 0;const shift=Math.min(d+inner.bound*.45,Math.max(thickness*3,inner.bound*.65));const w=outer.restVolume/(inner.restVolume+outer.restVolume);
    for(const [body,sign] of [[inner,w],[outer,-(1-w)]]){const q=body.pos,pr=body.prev,f=shift/d*sign;for(let i=0;i<q.length;i+=3){q[i]+=nx*f;q[i+1]+=ny*f;q[i+2]+=nz*f;pr[i]+=nx*f;pr[i+1]+=ny*f;pr[i+2]+=nz*f}measure(body);updateTriangleBounds(body)}return 1
  }
  function solvePairContacts(a,b,thickness,contacts,deepFallback=false){
    if(a.max[0]+thickness<b.min[0]||b.max[0]+thickness<a.min[0]||a.max[1]+thickness<b.min[1]||b.max[1]+thickness<a.min[1]||a.max[2]+thickness<b.min[2]||b.max[2]+thickness<a.min[2])return 0;
    if(a._boundsDirty||!a.bvh)updateTriangleBounds(a);if(b._boundsDirty||!b.bvh)updateTriangleBounds(b);
    let count=escapeContainment(a,b,thickness)+escapeContainment(b,a,thickness);count+=surfacePass(a,b,thickness,contacts);
    if(count){measure(a);measure(b);updateTriangleBounds(a);updateTriangleBounds(b)}
    count+=surfacePass(b,a,thickness,contacts);
    // Edges can cross without either endpoint entering the opposite volume.
    // Only inspect edges in the shared AABB, and reject non-overlapping edge boxes.
    if(deepFallback){
      const lo=a.min.map((v,i)=>Math.max(v,b.min[i])-thickness),hi=a.max.map((v,i)=>Math.min(v,b.max[i])+thickness);
      function candidates(body){const p=body.pos,out=[];for(const e of body.surfaceEdges){const i=e[0]*3,j=e[1]*3,l=[Math.min(p[i],p[j]),Math.min(p[i+1],p[j+1]),Math.min(p[i+2],p[j+2])],h=[Math.max(p[i],p[j]),Math.max(p[i+1],p[j+1]),Math.max(p[i+2],p[j+2])];if(l.every((v,k)=>v<=hi[k]&&h[k]>=lo[k]))out.push({e,l,h})}return out}
      const ea=candidates(a),eb=candidates(b);
      for(const x of ea)for(const y of eb)if(x.l.every((v,k)=>v<=y.h[k]+thickness&&x.h[k]+thickness>=y.l[k]))count+=solveEdgeEdge(a,b,x.e,y.e,thickness,contacts);
    }
    // Convex support-plane fallback catches parallel face/face overlaps where no vertex or edge crosses another surface.
    if(!count&&deepFallback&&(a.structure??0)<.90&&(b.structure??0)<.90)count+=solveSupportPlane(a,b,thickness,contacts);
    if(count){measure(a);measure(b);updateTriangleBounds(a);updateTriangleBounds(b)}return count;
  }
  function applyContactVelocity(contacts,friction,restitution){
    const seen=new Set();
    for(const c of contacts){const A=c.A,B=c.B;if(A===B)continue;const key=A.id+':'+B.id+':'+(c.type==='vertex'?'v:'+c.vertex+':'+c.tri.join(','):c.type==='edge'?'e:'+c.ea.join(',')+':'+c.eb.join(','):'f:'+c.ea.join(',')+':'+c.eb.join(','));if(seen.has(key))continue;seen.add(key);let pointsA,pointsB,weightsA,weightsB;
      if(c.type==='support'){pointsA=c.ea;pointsB=c.eb;weightsA=c.weightsA;weightsB=c.weightsB;}
      else if(c.type==='edge'){pointsA=c.ea;pointsB=c.eb;weightsA=[1-c.s,c.s];weightsB=[1-c.t,c.t];}
      else if(c.type==='face'){pointsA=c.ea;pointsB=c.eb;weightsA=c.baryA;weightsB=c.baryB;}
      else{pointsA=[c.vertex];pointsB=c.tri;weightsA=[1];weightsB=c.bary;}
      let den=0,vax=0,vay=0,vaz=0,vbx=0,vby=0,vbz=0;
      for(let i=0;i<pointsA.length;i++){const id=pointsA[i],k=id*3;den+=A.invMass[id]*weightsA[i]*weightsA[i];vax+=A.vel[k]*weightsA[i];vay+=A.vel[k+1]*weightsA[i];vaz+=A.vel[k+2]*weightsA[i]}
      for(let i=0;i<pointsB.length;i++){const id=pointsB[i],k=id*3;den+=B.invMass[id]*weightsB[i]*weightsB[i];vbx+=B.vel[k]*weightsB[i];vby+=B.vel[k+1]*weightsB[i];vbz+=B.vel[k+2]*weightsB[i]}
      if(den<EPS)continue;const rvx=vax-vbx,rvy=vay-vby,rvz=vaz-vbz,vn=rvx*c.nx+rvy*c.ny+rvz*c.nz;let jn=0;
      if(vn<0){jn=-(1+restitution)*vn/den;const ix=c.nx*jn,iy=c.ny*jn,iz=c.nz*jn;for(let i=0;i<pointsA.length;i++){const id=pointsA[i],k=id*3,w=A.invMass[id]*weightsA[i];A.vel[k]+=ix*w;A.vel[k+1]+=iy*w;A.vel[k+2]+=iz*w}for(let i=0;i<pointsB.length;i++){const id=pointsB[i],k=id*3,w=B.invMass[id]*weightsB[i];B.vel[k]-=ix*w;B.vel[k+1]-=iy*w;B.vel[k+2]-=iz*w}}
      const tx=rvx-vn*c.nx,ty=rvy-vn*c.ny,tz=rvz-vn*c.nz,tl=Math.hypot(tx,ty,tz);if(tl>EPS&&jn>0){const jt=Math.min(tl/den,friction*jn),ix=-tx/tl*jt,iy=-ty/tl*jt,iz=-tz/tl*jt;for(let i=0;i<pointsA.length;i++){const id=pointsA[i],k=id*3,w=A.invMass[id]*weightsA[i];A.vel[k]+=ix*w;A.vel[k+1]+=iy*w;A.vel[k+2]+=iz*w}for(let i=0;i<pointsB.length;i++){const id=pointsB[i],k=id*3,w=B.invMass[id]*weightsB[i];B.vel[k]-=ix*w;B.vel[k+1]-=iy*w;B.vel[k+2]-=iz*w}}
    }
  }
  function dampSpin(b,dt,amount){
    if(amount<=1e-5)return;const p=b.pos,v=b.vel,sv=b.surfaceVertices,mean=[0,0,0];
    for(const id of sv){const k=id*3;mean[0]+=v[k];mean[1]+=v[k+1];mean[2]+=v[k+2]}
    const inv=1/Math.max(1,sv.length);mean[0]*=inv;mean[1]*=inv;mean[2]*=inv;const factor=Math.exp(-dt*amount*3.4),cx=b.center[0],cy=b.center[1],cz=b.center[2];
    for(let i=0;i<p.length;i+=3){const rx=p[i]-cx,ry=p[i+1]-cy,rz=p[i+2]-cz,r2=rx*rx+ry*ry+rz*rz;if(r2<EPS)continue;const vx=v[i]-mean[0],vy=v[i+1]-mean[1],vz=v[i+2]-mean[2],rad=(vx*rx+vy*ry+vz*rz)/r2,tx=vx-rad*rx,ty=vy-rad*ry,tz=vz-rad*rz;v[i]=mean[0]+rad*rx+tx*factor;v[i+1]=mean[1]+rad*ry+ty*factor;v[i+2]=mean[2]+rad*rz+tz*factor}
  }
  function solveWalls(b,o){
    const p=b.pos;for(let i=0;i<p.length;i+=3){p[i]=clamp(p[i],-o.wx,o.wx);p[i+1]=clamp(p[i+1],-o.wy,o.wy);p[i+2]=clamp(p[i+2],-o.wz,o.wz)}
  }
  function volume(b){let total=0,t=b.tets,p=b.pos;for(let i=0;i<t.length;i+=4)total+=tetVolume(p,t[i]*3,t[i+1]*3,t[i+2]*3,t[i+3]*3);return total}
  function protectGel(b,oldScale,o){
    if(!b._gelCheckpoint)return 1;
    const p=b.pos,q=b._gelCheckpoint,t=b.tets,scale=b.scale;let best=0;
    const candidate=b._gelCandidate||(b._gelCandidate=new Float32Array(p.length));
    for(const f of [1,.75,.5,.25,.125,0]){
      const targetScale=oldScale+(scale-oldScale)*f,scale3=targetScale**3;
      for(let k=0;k<p.length;k++)candidate[k]=q[k]+(p[k]-q[k])*f;
      let valid=true;for(let i=0,j=0;i<t.length;i+=4,j++){
        const v=tetVolume(candidate,t[i]*3,t[i+1]*3,t[i+2]*3,t[i+3]*3);
        if(!Number.isFinite(v)||v<b.tetRest[j]*scale3*.11){valid=false;break}
      }
      if(valid){best=f;break}
    }
    if(best<1){const shift=[0,0,0],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(let k=0;k<p.length;k++){const axis=k%3;shift[axis]+=(p[k]-q[k])*(1-best)/b.n;candidate[k]=q[k]+(p[k]-q[k])*best;lo[axis]=Math.min(lo[axis],candidate[k]);hi[axis]=Math.max(hi[axis],candidate[k]);}
      const cap=Math.min(.0025,Math.hypot(...hi.map((v,k)=>v-lo[k]))*.045),l=Math.hypot(...shift);const bounds=[o.wx,o.wy,o.wz];for(let k=0;k<3;k++){const a=-bounds[k]-lo[k],z=bounds[k]-hi[k];shift[k]=clamp(shift[k]*Math.min(1,cap/Math.max(EPS,l)),Math.min(a,z),Math.max(a,z));}
      for(let k=0;k<p.length;k++){p[k]=candidate[k]+shift[k%3];b.prev[k]=p[k]-(p[k]-q[k])*.72;}b.scale=oldScale+(scale-oldScale)*best;}
    return best;
  }
  function step(bodies,dt,options={}){
    if(!Array.isArray(bodies))throw new TypeError('step expects an array of bodies');if(!Number.isFinite(dt)||dt<=0)throw new RangeError('dt must be positive');stepFrame++;
    const o={...DEFAULTS,...options};o.iterations=clamp((o.iterations|0)+(o.strict?1:0),2,10);o.soft=clamp(o.soft/2.2,0,1);o.spin=clamp(o.spin,0,1);o.release=clamp(o.release??.2,0,1);o.deflateRate=clamp(o.deflateRate??1,0.3,3);o.bulk=clamp((o.bulk-.16)/.315,0,1);o.glob=clamp(o.glob,0,1);o.rounding=clamp(o.rounding,0,1);o.rate=clamp(o.rate,.05,4);o.viscosity=clamp(o.viscosity,0,2);
    o.wx=Math.max(.01,Math.abs(o.wx));o.wy=Math.max(.01,Math.abs(o.wy));o.wz=Math.max(.01,Math.abs(o.wz));o.friction=clamp(o.friction,0,1);o.restitution=clamp(Math.max(o.restitution||0,(o.rebound||0)*.02),0,.12);
    let minThickness=.01,maxSpeed=0,growth=0;for(const b of bodies){b._flop=b.inflatable?floppy(o.soft):0;b._retention=retention(b,o.soft);b._strainDamping=.045+.18*o.viscosity+.045*o.soft*o.soft;if(b.inflatable)growth=Math.max(growth,Math.max(0,b.goal-b.scale)/Math.max(.25,b.scale)*dt*4.8*o.rate);minThickness=Math.min(minThickness,b.contactThickness||.003);for(let i=0;i<b.vel.length;i+=3)maxSpeed=Math.max(maxSpeed,Math.hypot(b.vel[i],b.vel[i+1],b.vel[i+2]))}
    const maxSubsteps=o.strict?6:o.soft>.70?5:3,substeps=clamp(Math.max(Math.ceil(maxSpeed*dt/Math.max(.003,minThickness*2.5)),Math.ceil(growth/.12)),1,maxSubsteps),h=dt/substeps;let totalContacts=0;
    for(let sub=0;sub<substeps;sub++){
      for(const b of bodies){if(b.inflatable){(b._gelCheckpoint||(b._gelCheckpoint=new Float32Array(b.pos.length))).set(b.pos);b._gelOldScale=b.scale;}b.prev.set(b.pos);dampSpin(b,h,o.spin);const prior=b.scale;const deltaScale=(b.goal-b.scale)*(1-Math.exp(-h*(b.goal>b.scale?4.8:4.5*o.deflateRate)*o.rate));b.scale+=b.inflatable?clamp(deltaScale,-prior*.16,prior*(b._flop>.5?.040:.075)*(.25+.75*(b._gelAccepted??1))):deltaScale;if(b.inflatable){const ratio=b.scale/Math.max(.25,prior);for(let i=0;i<b.pos.length;i+=3)for(let k=0;k<3;k++){const delta=(b.pos[i+k]-b.center[k])*(ratio-1);b.pos[i+k]+=delta;b.prev[i+k]+=delta}}const damp=Math.exp(-h*(1.1+o.viscosity*4+(o.drag||0)*3));const charge=clamp(b.charge||0,0,1),shear=(b._flop||0)*charge*17,phase=(b._wobblePhase??=Math.random()*6.283)+(b._wobbleTime=(b._wobbleTime||0)+h)*6.5,cs=Math.cos(phase),sn=Math.sin(phase),structured=clamp(((b.structure||0)-.78)/.20,0,1),flexDrive=(b._flop||0)*structured*(.12+.88*charge)*65;
        for(let i=0;i<b.pos.length;i+=3){const x=b.pos[i]-b.center[0],y=b.pos[i+1]-b.center[1],z=b.pos[i+2]-b.center[2],v=i/3,rr=b.restRadius[v],invR=1/Math.max(EPS,rr),ux=b.rest[i]*invR,uy=b.rest[i+1]*invR,uz=b.rest[i+2]*invR,tip=clamp((rr/Math.max(EPS,b.meanRestRadius)-.55)/.85,0,1),armPhase=ux*2.7+uy*3.8+uz*4.6;let ax=uy*.71-uz*.37,ay=uz*.37-ux*.59,az=ux*.59-uy*.71,al=Math.hypot(ax,ay,az)||1;ax/=al;ay/=al;az/=al;const armWave=Math.sin(phase+armPhase*3.7)+.42*Math.sin(phase*1.45-armPhase*2.3),flex=flexDrive*tip*armWave;
          b.vel[i]+=h*(shear*(cs*x+sn*y)+ax*flex);b.vel[i+1]+=h*(shear*(sn*x-cs*y*.65)+ay*flex);b.vel[i+2]+=h*(-shear*cs*z*.35+az*flex);b.vel[i]=(b.vel[i]+(b.ax||0)*h)*damp;b.vel[i+1]=(b.vel[i+1]+(b.ay||0)*h)*damp;b.vel[i+2]=(b.vel[i+2]+(b.az||0)*h)*damp;b.pos[i]+=b.vel[i]*h;b.pos[i+1]+=b.vel[i+1]*h;b.pos[i+2]+=b.vel[i+2]*h}b.edgeLambda.fill(0);b.tetLambda.fill(0);measure(b)}
      let finalContacts=[];
      for(let iter=0;iter<o.iterations;iter++){
        for(const b of bodies){solveEdges(b,h,(.003*Math.exp(Math.log(2.35/.003)*o.soft))/(60*60));if(iter===0)solveRounding(b,((o.rounding*.08+o.glob*.025)*(1-.8*(b._flop||0)))*(1-.94*(b.structure||0))*(1-.75*b._retention),o.soft);solveTetVolumes(b,h,(.004+(1-o.bulk)*.075)/(60*60));if(b._flop>.001){if(iter===0)softenCurvature(b);solveWholeVolume(b,o.bulk)}if(iter===0||iter===o.iterations-1){measure(b);solveShapeMemory(b,o.soft)}limitStrain(b);solveWalls(b,o);measure(b)}
        const records=[];
        if(o.collision!==false){for(const b of bodies)b._boundsDirty=true;const sorted=bodies.slice().sort((a,b)=>a.min[0]-b.min[0]);for(let i=0;i<sorted.length;i++)for(let j=i+1;j<sorted.length;j++){if(sorted[j].min[0]>sorted[i].max[0]+.012)break;totalContacts+=solvePairContacts(sorted[i],sorted[j],Math.max(sorted[i].contactThickness,sorted[j].contactThickness)*(.85+.3*o.release),records,iter===o.iterations-1)}if(o.selfCollision!==false&&iter===o.iterations-1)for(const b of bodies){b._selfTick=(b._selfTick||0)+1;if((o.strict||o.soft>.76&&(b.charge>.08||b.scale>.62))&&(o.soft>.82||b._selfTick%6===0)){if(b._boundsDirty||!b.bvh)updateTriangleBounds(b);solveSelfContacts(b,b.contactThickness*Math.min(.65,b.scale*.65),records)}}}
        for(const b of bodies){solveWalls(b,o);measure(b)}if(iter===o.iterations-1)finalContacts=records;
      }
      // Volume/inversion acceptance must precede the final collision solve: accepting
      // a safe gel pose after contact was reintroducing mesh intersections.
      for(const b of bodies){if(b.inflatable){b._gelAccepted=protectGel(b,b._gelOldScale,o);measure(b)}}
      const resolvedContacts=[];
      if(o.collision!==false){
        // Iterate the final manifold after gel acceptance. A single projection can leave
        // a few vertices buried in a highly compliant neighbouring shell.
        for(let contactPass=0;contactPass<8;contactPass++){
          for(const b of bodies)b._boundsDirty=true;
          const sorted=bodies.slice().sort((a,b)=>a.min[0]-b.min[0]);
          for(let i=0;i<sorted.length;i++)for(let j=i+1;j<sorted.length;j++){if(sorted[j].min[0]>sorted[i].max[0]+.012)break;totalContacts+=solvePairContacts(sorted[i],sorted[j],Math.max(sorted[i].contactThickness,sorted[j].contactThickness)*1.35,resolvedContacts,true)}
          if(o.selfCollision!==false&&(o.strict||o.soft>.68))for(const b of bodies)if(b.charge>.05||b.scale>.62){if(b._boundsDirty||!b.bvh)updateTriangleBounds(b);totalContacts+=solveSelfContacts(b,b.contactThickness*Math.min(.65,b.scale*.65),resolvedContacts)}
          for(const b of bodies){solveWalls(b,o);measure(b)}
        }
      }
      for(const b of bodies){for(let i=0;i<b.pos.length;i++)b.vel[i]=(b.pos[i]-b.prev[i])/h;for(let i=0;i<b.pos.length;i+=3){if((b.pos[i]<=-o.wx+1e-5&&b.vel[i]<0)||(b.pos[i]>=o.wx-1e-5&&b.vel[i]>0))b.vel[i]*=-o.rebound;if((b.pos[i+1]<=-o.wy+1e-5&&b.vel[i+1]<0)||(b.pos[i+1]>=o.wy-1e-5&&b.vel[i+1]>0))b.vel[i+1]*=-o.rebound;if((b.pos[i+2]<=-o.wz+1e-5&&b.vel[i+2]<0)||(b.pos[i+2]>=o.wz-1e-5&&b.vel[i+2]>0))b.vel[i+2]*=-o.rebound}}
      applyContactVelocity(resolvedContacts,o.friction,o.restitution);for(const b of bodies){const vmax=Math.max(.18,b.bound*(4-1.4*(b._flop||0)));for(let i=0;i<b.vel.length;i+=3){const s=Math.hypot(b.vel[i],b.vel[i+1],b.vel[i+2]);if(s>vmax){const q=vmax/s;b.vel[i]*=q;b.vel[i+1]*=q;b.vel[i+2]*=q}}}
    }
    for(const b of bodies)b.measured=Math.cbrt(Math.max(.001,volume(b)/b.restVolume));return totalContacts;
  }
  function buildSkin(surface,n,passes=2,blend=.70){
    let weights=Array.from({length:n},(_,i)=>new Map([[i,1]])),faces=[];
    for(let i=0;i<surface.length;i+=3)faces.push([surface[i],surface[i+1],surface[i+2]]);
    function mix(terms){const m=new Map();for(const [i,w] of terms)for(const [j,v] of weights[i])m.set(j,(m.get(j)||0)+w*v);return m}
    for(let pass=0;pass<passes;pass++){
      const adj=weights.map(()=>new Set()),edges=new Map(),key=(a,b)=>Math.min(a,b)+':'+Math.max(a,b);
      for(const f of faces)for(let j=0;j<3;j++){const a=f[j],b=f[(j+1)%3],c=f[(j+2)%3],k=key(a,b);adj[a].add(b);adj[b].add(a);if(!edges.has(k))edges.set(k,{a,b,opp:[]});edges.get(k).opp.push(c)}
      // Preserve the artist's cage blend on the first pass. Subsequent
      // rings use the full Loop stencil so original edges lose their
      // ridges, including at vertices with non-regular valence.
      const smooth=pass===0?blend:1;
      const next=weights.map((w,i)=>{const m=adj[i].size;if(!m)return w;const beta=pass===0?(m===3?3/16:3/(8*m))*smooth:
        (5/8-(3/8+Math.cos(2*Math.PI/m)/4)**2)/m;return mix([[i,1-m*beta],...[...adj[i]].map(j=>[j,beta])])});
      for(const e of edges.values()){e.id=next.length;const t=smooth/8;next.push(mix(e.opp.length===2?[[e.a,.5-t],[e.b,.5-t],[e.opp[0],t],[e.opp[1],t]]:[[e.a,.5],[e.b,.5]]))}
      const nf=[];for(const [a,b,c] of faces){const ab=edges.get(key(a,b)).id,bc=edges.get(key(b,c)).id,ca=edges.get(key(c,a)).id;nf.push([a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca])}weights=next;faces=nf;
    }
    const offsets=new Uint32Array(weights.length+1),ids=[],values=[];
    for(let i=0;i<weights.length;i++){offsets[i]=ids.length;let sum=0;for(const v of weights[i].values())if(v>1e-6)sum+=v;for(const [j,v] of weights[i])if(v>1e-6){ids.push(j);values.push(v/sum)}}offsets[weights.length]=ids.length;
    return {offsets,indices:Uint32Array.from(ids),weights:Float32Array.from(values),faces:Uint32Array.from(faces.flat())};
  }
  function skinPositions(s,p,out=new Float32Array((s.offsets.length-1)*3)){
    for(let i=0;i<s.offsets.length-1;i++){let x=0,y=0,z=0;for(let j=s.offsets[i];j<s.offsets[i+1];j++){const k=s.indices[j]*3,w=s.weights[j];x+=p[k]*w;y+=p[k+1]*w;z+=p[k+2]*w}out[i*3]=x;out[i*3+1]=y;out[i*3+2]=z}return out;
  }
  function setTargetScale(body,scale){if(!body||!Number.isFinite(Number(scale)))throw new TypeError('body and finite scale are required');body.goal=clamp(Number(scale),.25,2.85);return body.goal}
  function setTargetVolumeRatio(body,ratio){if(!Number.isFinite(Number(ratio))||Number(ratio)<=0)throw new RangeError('volume ratio must be positive');return setTargetScale(body,Math.cbrt(clamp(Number(ratio),.25**3,2.85**3)))}
  function setCharge(body,charge){if(!body||!Number.isFinite(Number(charge)))throw new TypeError('body and finite charge are required');body.charge=clamp(Number(charge),0,1.25);return body.charge}
  function setAcceleration(body,x,y,z=0){if(!body||![x,y,z].every(Number.isFinite))throw new TypeError('body and finite XYZ acceleration are required');body.ax=x;body.ay=y;body.az=z;return [x,y,z]}
  function collide(a,b){if(!a||!b)throw new TypeError('two Rheon bodies are required');const records=[];measure(a);measure(b);updateTriangleBounds(a);updateTriangleBounds(b);const count=solvePairContacts(a,b,Math.max(a.contactThickness,b.contactThickness),records,true);measure(a);measure(b);return count}
  const DEFAULTS=Object.freeze({iterations:3,soft:.72,spin:.12,bulk:.43,viscosity:.22,rate:1,glob:.28,rounding:.72,wx:.9,wy:.3,wz:.18,strict:false,drag:.04,release:.2,rebound:.35,friction:.52,restitution:.02,collision:true,selfCollision:true});
  return {version:'0.16.0',backend:'cpu-xpbd',defaults:DEFAULTS,buildSkin,skinPositions,configureInflation,createBody,make:createBody,step,volume,collide,setTargetScale,setTargetVolumeRatio,setCharge,setPlanarAcceleration:(b,x,y)=>setAcceleration(b,x,y,0),setAcceleration,capabilities:Object.freeze({tetrahedralVolume:true,threeDimensionalContact:true,selfCollision:true,friction:true,restitution:true,adaptiveSubsteps:true,gpu:false})};
})();



globalThis.Rheon=Rheon;
