/* Rheon • rest topology builders. No state is rebuilt while stepping the solver.
   All indices address an exterior prefix followed by interior vertices.
   All surface faces point outwards, and signed rest volumes are positive. */
(() => {
  'use strict';
  const templates = new Map(), captures = new Map();
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
  const mul=(a,t)=>[a[0]*t,a[1]*t,a[2]*t];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const norm=a=>Math.sqrt(dot(a,a));
  const unit=a=>mul(a,1/Math.max(1e-14,norm(a)));
  const vec=(a,i)=>[a[i*3],a[i*3+1],a[i*3+2]];
  const dist2=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
  const signed=(a,b,c,d)=>(b[0]-a[0])*((c[1]-a[1])*(d[2]-a[2])-(c[2]-a[2])*(d[1]-a[1]))+
    (b[1]-a[1])*((c[2]-a[2])*(d[0]-a[0])-(c[0]-a[0])*(d[2]-a[2]))+
    (b[2]-a[2])*((c[0]-a[0])*(d[1]-a[1])-(c[1]-a[1])*(d[0]-a[0]));
  function masses(positions,indices,density=1){
    const m=new Float32Array(positions.length/3);
    for(let i=0;i<indices.length;i+=4){
      const a=indices[i],b=indices[i+1],c=indices[i+2],d=indices[i+3];
      const lump=Math.abs(signed(vec(positions,a),vec(positions,b),vec(positions,c),vec(positions,d)))*density/24;
      m[a]+=lump;m[b]+=lump;m[c]+=lump;m[d]+=lump;
    }
    return m;
  }
  // Mean ratio 12*(3V)^(2/3) / sum(edge^2), cubed to avoid a fractional
  // power inside the validity pass. Keep the sign so inversions always fail.
  function minimumQuality(p,cells){
    let min=1;
    for(let i=0;i<cells.length;i++){
      const t=cells[i],a=p[t[0]],b=p[t[1]],c=p[t[2]],d=p[t[3]];
      const det=signed(a,b,c,d);
      if(!(det>0))return 0;
      const e=dist2(a,b)+dist2(a,c)+dist2(a,d)+dist2(b,c)+dist2(b,d)+dist2(c,d);
      min=Math.min(min,432*det*det/(e*e*e));
    }
    return Math.cbrt(min);
  }
  // Exterior faces come directly from the positive tets, including all
  // cap and neck diagonals. The welded boundary is the collision surface.
  function assemble(p,cells){
    const exposed=new Map(),n=p.length;
    function face(a,b,c){
      const lo=Math.min(a,b,c),hi=Math.max(a,b,c);
      const key=(lo*n+(a+b+c-lo-hi))*n+hi;
      if(!exposed.delete(key))exposed.set(key,[a,b,c]);
    }
    for(const t of cells){
      let [a,b,c,d]=t;
      const det=signed(p[a],p[b],p[c],p[d]);
      if(Math.abs(det)<1e-12)throw Error('Rheon: singular rest template');
      if(det<0){t[1]=c;t[2]=b;[b,c]=[c,b];}
      face(b,c,d);face(a,d,c);face(a,b,d);face(a,c,b);
    }
    const f=Array.from(exposed.values()),onSurface=new Set(f.flat());
    const map=new Int32Array(n),ordered=[];
    for(const outer of [true,false])for(let i=0;i<n;i++)if(onSurface.has(i)===outer)map[i]=ordered.push(p[i])-1;
    for(const list of [cells,f])for(const row of list)for(let j=0;j<row.length;j++)row[j]=map[row[j]];
    return {points:ordered,n:onSurface.size,count:n,cells,f};
  }
  // Capture along a material direction by ray / spherical-triangle
  // intersection. Triplets stay fixed when the physical surface deforms.
  function bind(p,f,dirs){
    const dual=f.map(([a,b,c])=>[cross(p[b],p[c]),cross(p[c],p[a]),cross(p[a],p[b])]);
    return dirs.map(q=>{
      for(let i=0;i<f.length;i++){
        const t=dual[i],x=dot(t[0],q),y=dot(t[1],q),z=dot(t[2],q);
        if(x< -1e-9||y< -1e-9||z< -1e-9)continue;
        const w=[Math.max(0,x),Math.max(0,y),Math.max(0,z)],s=w[0]+w[1]+w[2];
        if(s>0)return {ids:f[i].slice(),w:mul(w,1/s)};
      }
      throw Error('Rheon: no rest triangle for direction');
    });
  }
  function interpolate(p,{ids,w}){
    const a=p[ids[0]],b=p[ids[1]],c=p[ids[2]];
    return [0,1,2].map(k=>w[0]*a[k]+w[1]*b[k]+w[2]*c[k]);
  }
  // Guard the parametrisation, never flip individual tets to hide folds.
  // If a deep pinch pushes a cell through its opposite face, take a short
  // line search towards the well-conditioned reference solid at bake time.
  function regularise(candidate,reference,cells){
    if(minimumQuality(candidate,cells)>=.19)return candidate;
    for(const amount of [.05,.10,.17,.27,.40,.60,.80,1]){
      const p=candidate.map((v,i)=>v.map((x,k)=>x+(reference[i][k]-x)*amount));
      if(minimumQuality(p,cells)>=.19)return p;
    }
    throw Error('Rheon: invalid experimental volume');
  }
  // Subdivide the outside layer, preserving the core. Every bisected
  // edge receives a single shared material node, including in tetrahedra
  // that touch the boundary only along that edge. This keeps the volume
  // conforming without the 8x cost of refining every interior cell.
  function refineShell(solid){
    const {n,points:p}=solid,mid=new Map(),cells=[];
    function split(a,b){
      const key=Math.min(a,b)*n+Math.max(a,b);
      if(!mid.has(key))mid.set(key,p.push(unit(p[a].map((x,k)=>x+p[b][k])))-1);
      return mid.get(key);
    }
    for(const cell of solid.cells){
      const outer=cell.filter(i=>i<n);
      if(outer.length<2){cells.push(cell);continue}
      const inner=cell.filter(i=>i>=n);
      const [a,b,c]=outer,x=split(a,b);
      if(outer.length===2){
        cells.push([a,x,...inner],[x,b,...inner]);
      }else{
        if(inner.length!==1)throw Error('Expected an interior apex');
        const y=split(b,c),z=split(c,a),d=inner[0];
        cells.push([d,a,x,z],[d,b,y,x],[d,c,z,y],[d,x,y,z]);
      }
    }
    const refined=assemble(p,cells);
    if(refined.f.length!==4*solid.f.length)throw Error('Open refined surface');
    return refined;
  }
  function geodesic(order,refined=false){
    if(!Number.isInteger(order)||order<1||order>10)throw RangeError('Geodesic frequency must be 1–10');
    const key='ico'+order+(refined?'-refined':'');
    if(templates.has(key))return templates.get(key);
    const g=(1+Math.sqrt(5))/2;
    const v=[[-1,g,0],[1,g,0],[-1,-g,0],[1,-g,0],[0,-1,g],[0,1,g],[0,-1,-g],[0,1,-g],[g,0,-1],[g,0,1],[-g,0,-1],[-g,0,1]].map(unit);
    const faces=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
    const pts=[],tets=[],weld=new Map(),angle=Math.acos(1/Math.sqrt(5));
    // Subdivide each solid icosahedral sector into a tetrahedral-octahedral
    // lattice. Every radial layer has its own frequency and retains a
    // comparable cell size, unlike a single cone fan or nested copies.
    for(const [a,b,c] of faces){
      function vertex(i,j,k){
        const m=i+j+k;
        const id=[[a,i],[b,j],[c,k]].filter(entry=>entry[1]).sort((a,b)=>a[0]-b[0]).join('/');
        if(weld.has(id))return weld.get(id);
        const w=m?[i,j,k].map(x=>Math.sin(angle*x/m)):[0,0,0];
        const xyz=[0,1,2].map(h=>v[a][h]*w[0]+v[b][h]*w[1]+v[c][h]*w[2]);
        const index=pts.push(mul(unit(xyz),m/order))-1;
        weld.set(id,index);return index;
      }
      for(let i=0;i<order;i++)for(let j=0;j<order-i;j++)for(let k=0;k<order-i-j;k++){
        const h=order-i-j-k;
        const A=vertex(i+1,j,k),B=vertex(i,j+1,k),C=vertex(i,j,k+1);
        tets.push([vertex(i,j,k),A,B,C]);
        if(h<2)continue;
        const D=vertex(i,j+1,k+1),E=vertex(i+1,j,k+1),F=vertex(i+1,j+1,k);
        const diagonals=[[A,D],[B,E],[C,F]];
        // Shorten the interior diagonal. Vary the tie break by cell.
        let u=(a+i+2*j+k)%3;
        for(let q=0;q<3;q++)if(dist2(pts[diagonals[q][0]],pts[diagonals[q][1]])<dist2(pts[diagonals[u][0]],pts[diagonals[u][1]])-1e-10)u=q;
        const [lo,hi]=diagonals[u],s=diagonals[(u+1)%3],t=diagonals[(u+2)%3];
        for(const x of s)for(const y of t)tets.push([lo,x,y,hi]);
        if(h>2)tets.push([D,E,F,vertex(i+1,j+1,k+1)]);
      }
    }
    const solid=assemble(pts,tets),geo=refined?refineShell(solid):solid;
    const centre=geo.points.findIndex(q=>norm(q)<1e-8),last=geo.count-1;
    [geo.points[centre],geo.points[last]]=[geo.points[last],geo.points[centre]];
    for(const t of geo.cells)for(let i=0;i<4;i++)t[i]=t[i]===centre?last:t[i]===last?centre:t[i];
    geo.p=geo.points.slice(0,geo.n);
    geo.bind=dirs=>bind(geo.p,geo.f,dirs);
    const qInner=geo.points.slice(geo.n,last);
    const captures=geo.bind(qInner);
    geo.fill=rest=>{
      if(rest.length!==geo.n)throw RangeError('Unexpected geodesic surface count');
      const points=rest.slice();
      for(let i=0;i<qInner.length;i++){
        const q=qInner[i],r=norm(q),s=captures[i],w=r/norm(interpolate(geo.p,s));
        points.push(mul(interpolate(rest,s),w));
      }
      points.push([0,0,0]);
      // Keep affine scaling and rotation when fairing deep local pinches.
      if(minimumQuality(points,geo.cells)>=.19)return points;
      const fit=[0,1,2].map(j=>[0,1,2].map(k=>rest.reduce((sum,x,i)=>sum+x[j]*geo.p[i][k],0)*3/geo.n));
      const affine=geo.points.map(q=>fit.map(row=>dot(row,q)));
      return regularise(points,minimumQuality(affine,geo.cells)>.23?affine:geo.points,geo.cells);
    };
    templates.set(key,geo);
    return geo;
  }
  // Alternate the inscribed regular tetrahedron across a Cartesian lattice.
  // Adjacent cells then use exactly the same diagonal on their shared face,
  // including where four arms meet across a concave junction.
  function lattice(width,arm,experimental){
    const key='lattice:'+width+':'+arm+':'+experimental;
    if(templates.has(key))return templates.get(key);
    const indices=new Map(),p=[],cells=[];
    function vertex(x,y,z){
      const id=[x,y,z].join(',');
      if(!indices.has(id))indices.set(id,p.push([x,y,z].map(t=>t<0?-1+2*t/arm:t>width?1+2*(t-width)/arm:2*t/width-1))-1);
      return indices.get(id);
    }
    for(let x=-arm;x<width+arm;x++)for(let y=-arm;y<width+arm;y++)for(let z=-arm;z<width+arm;z++){
      if([x,y,z].filter(k=>k<0||k>=width).length>1)continue;
      const cube=Array.from({length:8},(_,mask)=>vertex(x+(mask&1),y+((mask>>1)&1),z+(mask>>2)));
      if(experimental){
        const parity=(x+y+z)&1;
        cells.push([0,3,5,6].map(k=>cube[k^parity]));
        for(const m of [1,2,4,7]){
          const v=m^parity;
          cells.push([cube[v],cube[v^1],cube[v^2],cube[v^4]]);
        }
      }else{
        for(const a of [1,2,4])for(const b of [1,2,4])if(a!==b)cells.push([cube[0],cube[a],cube[a+b],cube[7]]);
      }
    }
    const shape=assemble(p,cells);
    if(arm){
      // Round against the surface one-ring. Use axial neighbours for the
      // stencil to avoid a dependence on the chosen cell diagonals.
      const neighbours=Array.from({length:shape.n},()=>new Set());
      for(const face of shape.f)for(let k=0;k<3;k++){
        const a=face[k],b=face[(k+1)%3];
        if(shape.points[a].filter((v,j)=>v!==shape.points[b][j]).length===1){
          neighbours[a].add(b);neighbours[b].add(a);
        }
      }
      let q=shape.points;
      for(let step=0;step<width;step++){
        q=q.map((v,i)=>{
          if(i>=shape.n)return v;
          const ids=neighbours[i];
          return v.map((x,k)=>{
            let d=0;for(const j of ids)d+=q[j][k]-x;
            return x+.3*d/ids.size;
          });
        });
      }
      shape.rounded=regularise(q,shape.points,cells);
    }
    templates.set(key,shape);return shape;
  }
  // A cylinder's core follows its bend. A fan to one point in the middle
  // of the object would stretch the caps and can invert at the inside arc.
  function tube(sides,rings,experimental){
    const key='tube:'+sides+':'+rings+':'+experimental;
    if(templates.has(key))return templates.get(key);
    const p=[[-3.5,0,0]],cells=[];
    const profile=[];
    const capSteps=experimental?Math.max(2,Math.round(sides/6)):1;
    for(let k=1;k<capSteps;k++){
      const angle=k*Math.PI/(2*capSteps);
      profile.push([-2.8-.7*Math.cos(angle),Math.sin(angle)]);
    }
    for(let i=0;i<rings;i++)profile.push([2.8*(2*i/(rings-1)-1),1]);
    for(let k=capSteps-1;k>=1;k--){
      const angle=k*Math.PI/(2*capSteps);
      profile.push([2.8+.7*Math.cos(angle),Math.sin(angle)]);
    }
    const rows=profile.length;
    for(let i=0;i<rows;i++){
      const [x,r]=profile[i];
      for(let j=0;j<sides;j++){
        const a=Math.PI*(2*j-(experimental?i:0))/sides;
        p.push([x,r*Math.cos(a),r*Math.sin(a)]);
      }
    }
    const end=p.push([3.5,0,0])-1;
    for(const [x] of profile)p.push([x,0,0]);
    for(let j=0;j<sides;j++){
      const a=j+1,b=1+(j+1)%sides;
      cells.push([0,a,b,end+1],[end,a+sides*(rows-1),b+sides*(rows-1),end+rows]);
      for(let i=0;i<rows-1;i++){
        const A=a+i*sides,B=b+i*sides,C=end+1+i;
        cells.push([C,A,B,C+1],[C+1,A,B,B+sides],[C+1,A,A+sides,B+sides]);
      }
    }
    const shape=assemble(p,cells);
    templates.set(key,shape);return shape;
  }
  function fitTube(old,level,experimental){
    const L=Math.abs(old[0][0]),tip=old[0][1];
    // Read radius from the transverse diameter of the source's centre ring.
    const count=old.length>100?9:7,sides=(old.length-2)/count,mid=1+((count-1)/2)*sides;
    const R=.5*(old[mid][1]-old[mid+sides/2][1]);
    const axial=Math.max(.55*L,L-R*.7);
    const shape=level===1.5?tube(13,13,true):!experimental&&count===9
      ?tube([12,12,14,16][level],[9,11,14,16][level],false)
      :tube([7,9,experimental?18:12,14][level],[6,8,experimental?19:11,14][level],experimental);
    const ref=shape.points.map(p=>mul(p,L/3.5));
    const points=shape.points.map(([t,y,z])=>{
      const x=Math.abs(t)>2.8?Math.sign(t)*(axial+(L-axial)*(Math.abs(t)-2.8)/.7):axial*t/2.8;
      const r=R*(1-.12*(Math.abs(t)/2.8)**8);
      const bend=tip*(x*x/(L*L)-.45)/.55;
      return [x,y*r+bend,z*r];
    });
    return {shape,points:regularise(points,ref,shape.cells)};
  }
  function fitBlock(data,old,level,corner,experimental){
    const cube=Number.isFinite(corner)&&data.kind===33;
    if(cube){
      const baseline=data.n>=98&&!experimental?4:3;
      const shape=lattice(level===1.5?6:experimental&&level===2?8:baseline+level,0,experimental);
      const points=shape.points.map(q=>{
        const core=q.map(x=>Math.min(1-corner,Math.max(-1+corner,x)));
        const v=sub(q,core),s=Math.min(1,corner/Math.max(1e-9,norm(v)));
        return core.map((x,k)=>x+s*v[k]);
      });
      return {shape,points:regularise(points,shape.points,shape.cells)};
    }
    // Fit the original arm stretch and thickness independently in each
    // material axis, using the existing rounded rest control points.
    const shape=level===1.5?lattice(4,4,true):!experimental&&data.n>200
      ?lattice(3+level,5,false)
      :lattice(experimental&&level===2?6:level+2,[2,3,experimental?5:3,4][level],experimental);
    const dims=[0,1,2].map(k=>{
      let width=0,extent=0;
      for(let i=0;i<data.n;i++){
        const q=Math.abs(data.base.p[i][k]);
        if(q<1.00001&&q>.3)width=Math.max(width,Math.abs(old[i][k])/q);
        extent=Math.max(extent,Math.abs(old[i][k]));
      }
      return [width,extent];
    });
    const points=shape.rounded.map(v=>v.map((x,k)=>{
      const [width,length]=dims[k],a=Math.abs(x);
      return Math.sign(x)*(Math.min(1,a)*width+Math.max(0,a-1)*(length-width)/2);
    }));
    const mean=dims.reduce((sum,[w])=>sum+w,0)/3;
    return {shape,points:regularise(points,shape.points.map(v=>mul(v,mean)),shape.cells)};
  }
  function fitOrganic(data,old,level,experimental){
    const refined=experimental&&level>=1.5;
    const order=refined?(data.n>100?4:3)-(level===1.5?1:0):level+(data.n>100?(experimental?3:4):2);
    const geo=geodesic(order,refined);
    const key=data.n+':'+geo.n;
    if(!captures.has(key)){
      const weights=bind(data.base.p,data.base.f,geo.p);
      for(const s of weights)s.w=mul(s.w,1/norm(interpolate(data.base.p,s)));
      captures.set(key,weights);
    }
    // Normalize out the chord shortening of the source surface so a sphere
    // remains a sphere and an affine ellipsoid remains an affine ellipsoid.
    const rest=captures.get(key).map(s=>interpolate(old,s));
    if(experimental)return {shape:geo,points:geo.fill(rest)};
    // Classic mode still uses the original tetrahedron fan.
    const points=rest.concat([[0,0,0]]);
    const cells=geo.f.map(([a,b,c])=>[geo.n,a,b,c]);
    return {shape:{n:geo.n,f:geo.f,cells},points};
  }
  // Recover the original rotation from two well separated material
  // directions. This avoids coupling the module to the artwork's Euler
  // convention or introducing new random draws during a preset switch.
  function frame(a,b){
    const x=unit(a),z=unit(cross(x,b));return [x,cross(z,x),z];
  }
  function upgrade(data,{experimental=false,level=0,corner}={}){
    // Numeric 2 remains the legacy Ultra API. The artwork selectors use
    // named levels so inserting Dense cannot reinterpret saved Ultra choices.
    const modes=experimental?{auto:0,fine:1,dense:1.5,ultra:2}:{auto:0,fine:1,dense:2,ultra:3};
    level=Object.hasOwn(modes,level)?modes[level]:Math.max(0,Math.min(2,level|0));
    if(!experimental&&!level)return data;
    const {positions,center,materialRest,kind,radius}=data;
    const old=Array.from({length:data.n},(_,i)=>vec(materialRest,i));
    let second=0,best=0;
    for(let i=1;i<old.length;i++){
      const d=norm(cross(old[0],old[i]));
      if(d>best){second=i;best=d;}
    }
    const basis=frame(old[0],old[second]);
    const axes=frame(sub(vec(positions,0),center),sub(vec(positions,second),center));
    const {shape,points}=kind===11||kind===12?fitTube(old,level,experimental):
      kind===10||kind===13||kind===33&&Number.isFinite(corner)?fitBlock(data,old,level,corner,experimental):
      fitOrganic(data,old,level,experimental);
    const scale=1/Math.max(...points.map(norm)),xyz=new Float32Array(points.length*3),mat=new Float32Array(xyz.length);
    for(let i=0;i<points.length;i++){
      const p=mul(points[i],scale),a=dot(p,basis[0]),b=dot(p,basis[1]),c=dot(p,basis[2]);
      mat.set(p,3*i);
      for(let j=0;j<3;j++)xyz[3*i+j]=center[j]+radius*(axes[0][j]*a+axes[1][j]*b+axes[2][j]*c);
    }
    const cells=shape.cells;
    const tets=Uint32Array.from(cells.flat());
    const surface=Uint32Array.from(shape.f.flat());
    return {...data,n:shape.n,positions:xyz,materialRest:mat,surface,tetrahedra:tets,
      mass:masses(xyz,tets),base:{p:points,f:shape.f,cells,outerCount:shape.n}};
  }
  globalThis.RheonTopology={geodesic,masses,minimumQuality,upgrade};
})();
