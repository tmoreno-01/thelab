import {growthWGSL} from './growth.js'
// The coarse, deforming tissue cage is also the collision surface. Keep all
// transient state on the device. Only the rigid body frames come from the CPU.
// One compliant projection per small substep (Macklin et al., Small Steps in
// Physics Simulation). Gather both ends of a link from the *same* prediction
// so independent workgroups never race a read against a positional correction.
const HASH_SIZE = 16384;
const GROUP = 64;
const SAMPLES = 256;
const constraintsPerBody = 2 * 1536 + 4 * 768;

const solver = /* wgsl */ `
override STRIDE: u32;
const BINS = ${HASH_SIZE}u;
const SAMPLES = ${SAMPLES}u;
const TAU = 6.28318530718;

struct Body {
  pose: vec4f, rotation: vec4f, life: vec4f,
  tint: vec4f, accent: vec4f, motion: vec4f,
  strain: vec4f, wave: vec4f,
}
struct Node {
  rest: vec4f,    // local position, contact radius
  tissue: vec4f,  // stiffness, muscle phase delay, birth, enabled
  span: vec4u,    // first distance constraint, first volume constraint, end
}
struct Prediction {
  local: vec4f,    // current position and contraction
  world: vec4f,    // collision sphere
}
@group(0) @binding(0) var<uniform> clock: vec4f;
@group(0) @binding(1) var<storage, read> bodies: array<Body>;
@group(0) @binding(2) var<storage, read> nodes: array<Node>;
@group(0) @binding(3) var<storage, read> constraints: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> offsets: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> velocity: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> next: array<Prediction>;
@group(0) @binding(7) var<storage, read_write> grid: array<atomic<u32>>;

struct Sample {
  point: vec4f, anchor: vec4f, skin: vec4f, root: vec4f
}
@group(0) @binding(8) var<storage, read> samples: array<Sample>;

fn turn(q: vec4f, v: vec3f) -> vec3f {
  return v + 2.0 * cross(q.xyz, q.w * v + cross(q.xyz, v));
}

fn cap(v: vec3f, limit: f32) -> vec3f {
  return v * min(1.0, limit * inverseSqrt(max(dot(v,v), 1e-12)));
}

${growthWGSL}

// Two grid resolutions keep the search local for hairs near large chambers.
// Hash collisions chain into the same bin. The final test is geometric.
fn bin(cell: vec3i, level: u32) -> u32 {
  let key = bitcast<vec3u>(cell) * vec3u(73856093u,19349663u,83492791u);
  return ((key.x ^ key.y ^ key.z) & (BINS-1u)) + level * BINS;
}

@compute @workgroup_size(${GROUP})
fn reset(@builtin(global_invocation_id) id: vec3u) {
  atomicStore(&grid[id.x], 0u);
}

@compute @workgroup_size(${GROUP})
fn predict(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&nodes)) { return; }
  let n = nodes[i];
  let b = bodies[i / STRIDE];
  if (n.tissue.w == 0.0 || b.pose.w <= 0.0) { return; }

  let h = clock.x;
  let d = offsets[i].xyz;
  let v = velocity[i];
  let rest = n.rest.xyz;
  let stiffness = n.tissue.x;
  let open = smoothstep(n.tissue.z, n.tissue.z + 0.15, b.life.x);
  let phase = v.w + b.life.w - n.tissue.y;
  // A short contractile stroke and longer relaxation. Independent asynchronous
  // oscillators vary recruitment, and acute stimuli also trigger contraction.
  let wave = fract(phase / TAU);
  let pulse = smoothstep(0.0, 0.12, wave) * (1.0 - smoothstep(0.12, 0.55, wave));
  let drive = open * min(1.4, b.life.y * (0.84 + 0.16 * sin(clock.y + b.life.w)) + b.motion.w);
  let t = muscleFrame(rest,b.wave.w).z;
  let knot = b.wave.x * pulseEnvelope(t,b.wave);
  let contraction = (drive * (pulse - 0.24) + 0.26 * open * knot) * (1.0 - stiffness * stiffness);

  // Two crossing, divergence-free currents. They exert drag, never prescribe
  // positions. Momentum, the link network and pressure determine the response.
  let curve = phenotype(b);
  let p = b.pose.xyz + turn(b.rotation, bend(rest + d, curve)) * b.pose.w;
  let water = 0.16 * sin(p.yzx * 1.65 + clock.z) + 0.13 * cos(p.zxy * 3.6 - clock.y);
  let local = turn(vec4f(-b.rotation.xyz,b.rotation.w), water - b.motion.xyz);
  let axis = materialFrame(vec3f(0.,0.,1.),b.wave.w);
  let twist = cross(axis, rest);
  let force = local * (6.2 - 3.4 * stiffness) + (twist * 8.1 - axis * (4.4*t)) * contraction;
  // Implicit damped springs. Flexible tips trail a turn and overshoot once
  // the acceleration stops. Roots absorb the recoil much more quickly.
  let k = 13.0 + 117.0 * stiffness * stiffness;
  let drag = 2.65 + 11.0 * stiffness * stiffness;
  let recoil = next[arrayLength(&nodes)+i].world.xyz * open * (1.0 - 0.78 * stiffness);
  let speed = (v.xyz + recoil + h * (force - k * d)) / (1.0 + h * (drag + h * k));
  let pos = rest + d + h * speed;
  let world = b.pose.xyz + turn(b.rotation, bend(pos, curve)) * b.pose.w;
  let radius = min(0.32, n.rest.w * b.pose.w * open);

  next[i] = Prediction(vec4f(pos, contraction), vec4f(world, radius));
  if (radius > 0.001) {
    let level = select(0u, 1u, radius > 0.08);
    let width = select(0.16, 0.64, level == 1u);
    let bucket = bin(vec3i(floor(world / width)), level);
    let prev = atomicExchange(&grid[bucket], i + 1u);
    atomicStore(&grid[2u * BINS + i], prev);
  }
}


// One workgroup per body: compare its actual sampled skin to the same
// skin in the undeformed state. Adjacent tissue is allowed to stay together.
var<workgroup> posed: array<vec4f, SAMPLES>;
var<workgroup> source: array<vec4f, SAMPLES>;
var<workgroup> pressure: array<atomic<i32>, 1024>;
fn deposit(j:u32,w:f32,d:vec3f) {
  if (w<.001) {return;}
  let q=vec4i(round(vec4f(d,1.)*(w*1048576.)));
  atomicAdd(&pressure[4u*j],q.x);
  atomicAdd(&pressure[4u*j+1u],q.y);
  atomicAdd(&pressure[4u*j+2u],q.z);
  atomicAdd(&pressure[4u*j+3u],q.w);
}
@compute @workgroup_size(SAMPLES)
fn foldContact(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) i:u32) {
  let b=bodies[group.x];
  let start=group.x*STRIDE;
  let s=samples[group.x*SAMPLES+i];
  let f=fract(s.skin.w);
  let a=smoothstep(s.anchor.w,s.anchor.w+.15,b.life.x);
  let d=offsets[start+u32(s.skin.x)].xyz*s.skin.z+
    offsets[start+u32(s.skin.y)].xyz*(1.-s.skin.z-f)+offsets[start+u32(s.skin.w)].xyz*f;
  let movingRoot=s.root.x==s.skin.x;
  let origin=select(offsets[start+u32(s.root.x)].xyz,d,movingRoot);
  let p=mix(s.anchor.xyz+origin,s.point.xyz+d,a);
  let g=phenotype(b);
  let pos=bend(p,g);
  let radius=s.point.w*a;
  posed[i]=vec4f(pos,radius);
  source[i]=s.point;
  workgroupBarrier();
  if (b.pose.w>.05 && radius>.002) {
    var force=vec3f(0.);
    var weight=0.;
    for(var j=0u; j<SAMPLES; j++){
      let other=posed[j];
      let ab=pos-other.xyz;
      let r=radius+other.w;
      let r2=dot(ab,ab);
      if (r2>=r*r || other.w<.002 || j==i) {continue;}
      let rest=source[j];
      if (distance(s.point.xyz,rest.xyz)<(rest.w+s.point.w)*1.4) {continue;}
      let dist=sqrt(max(r2,1e-10));
      let depth=r-dist;
      force+=ab*(depth*depth/dist);
      weight+=depth;
    }
    if (weight>0.) {
      let push=cap(unbendDelta(p,force*(.5/weight),g),.08);
      let share=select(a,1.,movingRoot);
      deposit(u32(s.skin.x),share*s.skin.z,push);
      deposit(u32(s.skin.y),share*(1.-s.skin.z-f),push);
      deposit(u32(s.skin.w),share*f,push);
      deposit(u32(s.root.x),1.-share,push);
    }
  }
  workgroupBarrier();
  if (i<STRIDE) {
    let v=vec3i(atomicLoad(&pressure[i*4u]),atomicLoad(&pressure[i*4u+1u]),atomicLoad(&pressure[i*4u+2u]));
    let w=f32(atomicLoad(&pressure[i*4u+3u]));
    let j=start+i;
    let count=arrayLength(&nodes);
    next[count+j].local=vec4f(vec3f(v)/max(w,524288.),w);

    // Measure the moving rest frame once per display update. A rotating or
    // unfurling limb has its own acceleration even at constant body speed.
    // Subtract the change of velocity in material coordinates and distribute
    // the impulse over the substeps. A new occupant starts with no impulse.
    let n=nodes[j];
    let enabled=n.tissue.w>0. && b.pose.w>0.;
    if (enabled) {
      let old=velocity[count+j];
      let last=velocity[2u*count+j];
      let arm=turn(b.rotation,bend(n.rest.xyz,g));
      let invDt=clock.w/max(clock.x,1e-6);
      let relativeSpeed=cap((arm-old.xyz)*invDt,3.5);
      let moving=b.motion.xyz+select(vec3f(0.),relativeSpeed*b.pose.w,old.w>0.);
      let delta=turn(vec4f(-b.rotation.xyz,b.rotation.w),last.xyz-moving)/max(.55,b.pose.w);
      let impulse=cap(unbendDelta(n.rest.xyz,delta,g),.52)*last.w;
      next[count+j].world=vec4f(impulse*clock.w,0.);
      velocity[count+j]=vec4f(arm,1.);
      velocity[2u*count+j]=vec4f(moving,1.);
    } else {
      velocity[count+j]=vec4f(0.);
      velocity[2u*count+j]=vec4f(0.);
    }
  }
}

// Sphere contacts between shapes and between initially separate regions
// of the same shape. Exclude nearby tissue in the undeformed shape.
fn contact(i: u32, shape: vec4f, scale: f32) -> vec3f {
  if (shape.w <= 0.001) { return vec3f(0.0); }
  var correction = vec3f(0.0);
  var weight = 0.0;
  for (var level = 0u; level < 2u; level++) {
    let width = select(0.16, 0.64, level == 1u);
    let extent = shape.w + width * 0.5;
    let lo = vec3i(floor((shape.xyz - extent) / width));
    let hi = vec3i(floor((shape.xyz + extent) / width));
    for (var z = lo.z; z <= hi.z; z++) {
      for (var y = lo.y; y <= hi.y; y++) {
        for (var x = lo.x; x <= hi.x; x++) {
          var cursor = atomicLoad(&grid[bin(vec3i(x,y,z),level)]);
          while (cursor != 0u) {
            let j = cursor - 1u;
            cursor = atomicLoad(&grid[2u * BINS + j]);
            if (i == j) { continue; }
            let other = next[j].world;
            let span = shape.w + other.w;
            let delta = shape.xyz - other.xyz;
            let r2 = dot(delta,delta);
            if (r2 >= span * span) { continue; }
            if (i / STRIDE == j / STRIDE) {
              let restDist = length(nodes[i].rest.xyz - nodes[j].rest.xyz);
              if (restDist < 1.13 * (nodes[i].rest.w + nodes[j].rest.w)) { continue; }
            }
            let direction = select(vec3f(select(-1.0,1.0,i>j),0,0), delta * inverseSqrt(max(r2,1e-12)), r2 > 1e-12);
            let mobility = clamp(other.w / span, 0.12, 0.88);
            correction += direction * mobility * (span - sqrt(r2));
            weight += 1.0;
          }
        }
      }
    }
  }
  return correction / (scale * max(1.0, weight));
}

@compute @workgroup_size(${GROUP})
fn project(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&nodes)) { return; }
  let n = nodes[i];
  let b = bodies[i / STRIDE];
  if (n.tissue.w == 0.0 || b.pose.w <= 0.0) { return; }
  let h = clock.x;
  let here = next[i];
  let a = here.local.xyz;
  let invH2 = 1.0 / (h * h);
  var dp = vec3f(0.0);
  var count = 0.0;
  // Structural, shear and bending links. Vary rest length with activation of
  // both ends. The multiplier starts at zero for each new small step.
  for (var e = n.span.x; e < n.span.y; e++) {
    let edge = constraints[e];
    let peer = next[u32(edge.x)].local;
    let diff = a - peer.xyz;
    let len = max(length(diff), 1e-6);
    let rest = edge.y * (1.0 - 0.15 * (here.local.w + peer.w));
    let alpha = edge.z * invH2;
    dp += diff * ((rest - len) / (len * (2.0 + alpha)));
    count += 1.0;
  }
  // Constrain signed six-volume. Each incident tet is stored with this
  // vertex first and the matching signed rest determinant. Normalizing the
  // compliance by area squared keeps pressure stable across chamber sizes.
  for (var t = n.span.y; t < n.span.z; t++) {
    let tet = constraints[t];
    let u = next[u32(tet.x)].local.xyz - a;
    let v = next[u32(tet.y)].local.xyz - a;
    let w = next[u32(tet.z)].local.xyz - a;
    let gb = cross(v,w);
    let gc = cross(w,u);
    let gd = cross(u,v);
    let ga = -(gb + gc + gd);
    let norm = dot(ga,ga) + dot(gb,gb) + dot(gc,gc) + dot(gd,gd);
    let error = tet.w - dot(u,gb);
    // Thin terminal chambers can collapse under the pull from longer
    // tendons. Give pressure priority as they approach zero signed volume.
    let priority = 3.0 + 28.0 * smoothstep(0.25, 0.85, error / tet.w);
    dp += priority * ga * error / max(1e-12, norm * (1.0 + 2e-6 * invH2));
    count += priority;
  }

  let push = contact(i, here.world, b.pose.w);
  let localPush = unbendDelta(a,turn(vec4f(-b.rotation.xyz,b.rotation.w),push),phenotype(b));
  let prev = offsets[i].xyz;
  next[2u*arrayLength(&nodes)+i].local = vec4f(prev, 0.);
  let limit = 0.41 - 0.31 * n.tissue.x;
  let surface = next[arrayLength(&nodes)+i].local.xyz;
  let shifted = a - n.rest.xyz + dp * (1.23 / max(count,1.0)) +
    cap(localPush, h * 0.85) + cap(surface * clock.w * .23, h * .34);
  let d = cap(shifted,limit);
  let speed = cap((d - prev) / h, 1.65);
  // Keep the oscillator bounded over long runs, independently of uptime.
  let phase = fract((velocity[i].w + b.life.z * h) / TAU) * TAU;
  velocity[i] = vec4f(speed, phase);
  offsets[i] = vec4f(d, length(push) + length(surface));
}
// Contacts can squeeze one side of a thin chamber or pull its neighbours
// open. Redistribute both errors after contact, using one shared-memory
// snapshot per body. Prioritise a collapsing chamber over its expanded
// neighbours without changing the intended bend or longitudinal stretch.
var<workgroup> cage: array<vec3f, STRIDE>;
var<workgroup> squeezed: atomic<u32>;
var<workgroup> retryStep: u32;
@compute @workgroup_size(STRIDE)
fn protect(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane:u32) {
  let i = id.x;
  let n = nodes[i];
  let start = i - lane;
  let initial = n.rest.xyz + offsets[i].xyz;
  var p = initial;
  for (var iter=0; iter<3; iter++) {
    cage[lane] = p;
    workgroupBarrier();
    var dp = vec3f(0.);
    var count = 0.;
    for (var t=n.span.y; t<n.span.z; t++){
      let tet = constraints[t];
      let u = cage[u32(tet.x)-start] - p;
      let v = cage[u32(tet.y)-start] - p;
      let w = cage[u32(tet.z)-start] - p;
      let gb = cross(v,w);
      let deficit = tet.w - dot(u,gb);
      let compression = deficit/tet.w;
      if (abs(compression) > .001) {
        let gc = cross(w,u);
        let gd = cross(u,v);
        let ga = -(gb + gc + gd);
        let norm = dot(ga,ga) + dot(gb,gb) + dot(gc,gc) + dot(gd,gd);
        let priority = 1. + 16.*smoothstep(.15,.7,compression);
        dp += ga * (priority * deficit / max(1e-14,norm));
        count += priority;
      }
    }
    p += dp * (1.23 / max(1.,count));
    workgroupBarrier();
  }
  // Reject an inversion before accepting a step. Only the lowest index
  // of a chamber evaluates its determinant. All its neighbours must take
  // the same fraction, otherwise the test would be invalid after writing.
  let prior = n.rest.xyz + next[2u*arrayLength(&nodes)+i].local.xyz;
  for(var trial=0; trial<4; trial++){
    if(lane==0u){atomicStore(&squeezed,0u);}
    cage[lane]=p;
    workgroupBarrier();
    for(var t=n.span.y; t<n.span.z; t++){
      let tet=constraints[t];
      if(f32(i)>min(tet.x,min(tet.y,tet.z))){continue;}
      let u=cage[u32(tet.x)-start]-p;
      let v=cage[u32(tet.y)-start]-p;
      let w=cage[u32(tet.z)-start]-p;
      if(dot(u,cross(v,w))/tet.w<.052){atomicStore(&squeezed,1u);}
    }
    workgroupBarrier();
    if(lane==0u){retryStep=atomicLoad(&squeezed);}
    if(workgroupUniformLoad(&retryStep)==0u){break;}
    p=select(mix(prior,p,.5),prior,trial==3);
  }
  if (any(p != initial)) {
    let correction = p - initial;
    let v = velocity[i];
    velocity[i] = vec4f(cap(v.xyz + correction / clock.x,1.65),v.w);
    offsets[i] = vec4f(offsets[i].xyz + correction,offsets[i].w);
  }
}

`;

// Build incident lists only at birth. Each constraint takes one vec4. Float
// indices are exact throughout the fixed population pool.
function prepare(nodes, links, tets, base, start, stride) {
  if (nodes.length > stride || 2 * links.length + 4 * tets.length > constraintsPerBody) {
    throw new RangeError('Cage exceeds simulation capacity');
  }
  const data = new Float32Array(stride * 12);
  const ranges = new Uint32Array(data.buffer);
  const edges = nodes.map(() => []);
  const chambers = nodes.map(() => []);
  for (const [a, b, stiffness] of links) {
    const x = nodes[a].rest, y = nodes[b].rest;
    const length = Math.hypot(x[0]-y[0], x[1]-y[1], x[2]-y[2]);
    const compliance = 0.000003 + 0.00035 * (1 - stiffness) ** 3;
    edges[a].push(base + b, length, compliance, 0);
    edges[b].push(base + a, length, compliance, 0);
  }
  for (const tet of tets) {
    const [a,b,c,d] = tet.map(i => nodes[i].rest);
    const u = b.map((x,i) => x-a[i]), v = c.map((x,i) => x-a[i]), w = d.map((x,i) => x-a[i]);
    const volume = u[0]*(v[1]*w[2]-v[2]*w[1]) + u[1]*(v[2]*w[0]-v[0]*w[2]) + u[2]*(v[0]*w[1]-v[1]*w[0]);
    if (Math.abs(volume) < 1e-10) continue;
    for (let j=0; j<4; j++) {
      chambers[tet[j]].push(base + tet[(j+1)%4], base + tet[(j+2)%4], base + tet[(j+3)%4], j%2 ? -volume : volume);
    }
  }
  const records = new Float32Array(4 * (2 * links.length + 4 * tets.length));
  let cursor = 0;
  nodes.forEach(({rest, radius, stiffness, phase, growth}, i) => {
    const offset = 12 * i;
    data.set([...rest, radius, stiffness, phase, growth, 1], offset);
    ranges[offset + 8] = start + cursor / 4;
    records.set(edges[i], cursor);
    cursor += edges[i].length;
    ranges[offset + 9] = start + cursor / 4;
    records.set(chambers[i], cursor);
    cursor += chambers[i].length;
    ranges[offset + 10] = start + cursor / 4;
  });
  return {data, records};
}

// Voxel-cluster the actual tessellation once when a body develops. Retain
// real surface vertices and their skinning weights. Increase cell width on
// very elaborate specimens instead of truncating distal branches.
function surfaceSamples(vertices) {
  const data = new Float32Array(SAMPLES * 16);
  if (!vertices) return data;
  let size = .06;
  const cells = new Map();
  for (;;) {
    cells.clear();
    for (let i = 0; i < vertices.length; i += 20) {
      const x = Math.floor(vertices[i] / size);
      const y = Math.floor(vertices[i+1] / size);
      const z = Math.floor(vertices[i+2] / size);
      const key = x + 4096*y + 16777216*z;
      const old = cells.get(key);
      if (old === undefined || vertices[i+11] < vertices[old+11]) cells.set(key, i);
      if (cells.size > SAMPLES) break;
    }
    if (cells.size <= SAMPLES) break;
    size *= 1.22;
  }
  let offset = 0;
  for (const i of cells.values()) {
    data.set(vertices.subarray(i,i+3), offset);
    data[offset+3] = .46*size;
    data.set(vertices.subarray(i+12,i+15), offset+4);
    data[offset+7] = vertices[i+11];
    data.set(vertices.subarray(i+16,i+20), offset+8);
    data[offset+12] = vertices[i+15];
    offset += 16;
  }
  return data;
}

export class Physics {
  constructor(device, bodyBuffer, maxBodies, maxNodesPerBody) {
    this.device = device;
    this.stride = maxNodesPerBody;
    this.bodies = maxBodies;
    this.empty = new Float32Array(4 * this.stride);
    const count = maxBodies * this.stride;
    this.groups = Math.ceil(count / GROUP);
    this.buffers = [];
    const {STORAGE, COPY_DST, COPY_SRC, UNIFORM} = GPUBufferUsage;
    const alloc = (label, size, usage = STORAGE) => {
      const buffer = device.createBuffer({label, size, usage});
      this.buffers.push(buffer);
      return buffer;
    };
    this.clock = alloc('substep', 16, UNIFORM | COPY_DST);
    this.nodes = alloc('tissue nodes', count * 48, STORAGE | COPY_DST);
    this.constraints = alloc('incident constraints', maxBodies * constraintsPerBody * 16, STORAGE | COPY_DST);
    this.offsets = alloc('cage deformation', count * 16, STORAGE | COPY_DST | COPY_SRC);
    // Three banks hold elastic velocity, previous arm and previous frame
    // velocity. Sharing one buffer keeps the storage binding count at eight.
    this.velocity = alloc('momentum', count * 48, STORAGE | COPY_DST);
    const points = maxBodies * SAMPLES;
    this.samples = alloc('skin samples', points * 64, STORAGE | COPY_DST);
    const next = alloc('predictions', count * 96);
    const grid = alloc('contact bins', 4 * (2 * HASH_SIZE + count));
    const buffers = [this.clock,bodyBuffer,this.nodes,this.constraints,this.offsets,this.velocity,next,grid,this.samples];
    const layout = device.createBindGroupLayout({entries: buffers.map((_, binding) => ({
      binding, visibility: GPUShaderStage.COMPUTE,
      buffer: {type: !binding ? 'uniform' : binding < 4 || binding === 8 ? 'read-only-storage' : 'storage'},
    }))});
    this.bind = device.createBindGroup({layout, entries: buffers.map((buffer, binding) => ({
      binding, resource: {buffer},
    }))});
    const pipelineLayout = device.createPipelineLayout({bindGroupLayouts: [layout]});
    const module = device.createShaderModule({label:'elastic tissue', code:solver});
    this.pipelines = ['reset','predict','project','protect','foldContact'].map(entryPoint => device.createComputePipeline({
      layout:pipelineLayout, label:entryPoint,
      compute: {module, entryPoint, constants:entryPoint === 'reset' ? {} : {STRIDE: this.stride}},
    }));
    this.frame = new Float32Array(4);
  }

  setBody(index, {nodes,links,tets,vertices}) {
    const base = index * this.stride, start = index * constraintsPerBody;
    const {data, records} = prepare(nodes, links, tets, base, start, this.stride);
    const q = this.device.queue;
    q.writeBuffer(this.samples, index * SAMPLES * 64, surfaceSamples(vertices));
    q.writeBuffer(this.nodes, base * 48, data);
    if (records.length) q.writeBuffer(this.constraints, start * 16, records);
    for (let bank=0; bank<3; bank++) {
      q.writeBuffer(this.velocity, (base + bank*this.bodies*this.stride) * 16, this.empty);
    }
    q.writeBuffer(this.offsets, base * 16, this.empty);
  }

  step(encoder, dt, time) {
    if (!(dt > 0)) return;
    const steps = Math.min(4, Math.ceil(dt * 90));
    this.frame[0] = Math.min(dt / steps, 1 / 75);
    this.frame[1] = (time * 1.13) % (2 * Math.PI);
    this.frame[2] = (time * 0.67) % (2 * Math.PI);
    this.frame[3] = 1 / steps;
    this.device.queue.writeBuffer(this.clock, 0, this.frame);
    const pass = encoder.beginComputePass({label:'tissue dynamics'});
    pass.setBindGroup(0, this.bind);
    pass.setPipeline(this.pipelines[4]);
    pass.dispatchWorkgroups(this.bodies);
    for (let s=0; s<steps; s++) {
      for (let p=0; p<4; p++) {
        pass.setPipeline(this.pipelines[p]);
        pass.dispatchWorkgroups(p===3 ? this.bodies : p ? this.groups : 2 * HASH_SIZE / GROUP);
      }
    }
    pass.end();
  }

  destroy() {
    for (const buffer of this.buffers) buffer.destroy();
  }
}
