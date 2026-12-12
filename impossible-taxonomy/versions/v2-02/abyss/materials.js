// Four independent, periodic material fields packed in a single linear texture.
// Generated once per device. Offsets, scales and tissue mixtures vary per body.
const SIZE = 512
const TAU = 2 * Math.PI

// Gray–Scott reaction/diffusion on a torus. This is a developmental pigment
// imprint, fixed in the material coordinates after the initial reaction.
function pigmentField(random) {
  const size = 96
  let a = new Float32Array(size * size).fill(1)
  let b = new Float32Array(size * size)
  let nextA = a.slice()
  let nextB = b.slice()
  for (let seed = 0; seed < 54; seed++) {
    const x = Math.floor(random() * size)
    const y = Math.floor(random() * size)
    const r = 2 + 3 * random()
    for (let i = -5; i <= 5; i++) {
      for (let j = -5; j <= 5; j++) {
        if (i * i + j * j > r * r) continue
        const k = ((y + j + size) % size) * size + (x + i + size) % size
        a[k] = 0.45
        b[k] = 0.3 + 0.2 * random()
      }
    }
  }
  // Five-point stencil. Both species must see the same previous timestep.
  for (let t = 0; t < 360; t++) {
    for (let y = 0; y < size; y++) {
      const up = y === 0 ? size * (size - 1) : -size
      const down = y === size - 1 ? -size * (size - 1) : size
      for (let x = 0, k = y * size; x < size; x++, k++) {
        const left = x === 0 ? k + size - 1 : k - 1
        const right = x === size - 1 ? k - size + 1 : k + 1
        const u = a[k], v = b[k]
        const reaction = u * v * v
        const da = a[left] + a[right] + a[k + up] + a[k + down] - 4 * u
        const db = b[left] + b[right] + b[k + up] + b[k + down] - 4 * v
        nextA[k] = u + 0.16 * da - reaction + 0.036 * (1 - u)
        nextB[k] = v + 0.08 * db + reaction - 0.097 * v
      }
    }
    const oldA = a, oldB = b
    a = nextA
    b = nextB
    nextA = oldA
    nextB = oldB
  }
  return (u, v) => {
    const x = u * size, y = v * size, i = Math.floor(x), j = Math.floor(y)
    const l = i, r = (i + 1) % size, t = j * size, d = ((j + 1) % size) * size
    const f = x - i, g = y - j
    return Math.min(1, 2.4 * ((1 - g) * ((1 - f) * b[t + l] + f * b[t + r]) +
      g * ((1 - f) * b[d + l] + f * b[d + r])))
  }
}

function fields() {
  // Keep the same atlas across replay seeds. A genome chooses a window onto it.
  let seed = 0x7a8d02
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const field = pigmentField(random)
  const data = new Uint8ClampedArray(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE
      const k = (y * SIZE + x) * 4
      const pigment = field(u, v)
      const warp = Math.sin(TAU * (2 * v + u)) + 0.31 * Math.sin(TAU * (3 * v - 5 * u))
      const bundle = Math.sin(TAU * (9 * u + v) + warp)
      const strand = Math.sin(TAU * (43 * u - v) + 4 * warp + bundle)
      const fibril = Math.sin(TAU * (87 * u + 2 * v) + 7 * warp + 3 * bundle)
      data[k] = pigment * 255
      data[k + 2] = 22 + random() * 16
      data[k + 3] = 116 + bundle * 44 + strand * 50 + fibril * 29 + random() * 22
    }
  }

  // Tufts laid down in clumps, with a finer grain between them. The nap
  // has a longitudinal bias. Random angles keep it from reading as stripes.
  for (let k = 1; k < data.length; k += 4) data[k] = 18 + 66 * random()
  for (let i = 0; i < 22500; i++) {
    const u = random() * SIZE, v = random() * SIZE
    const angle = 1.2 * (random() - 0.5) + 0.31 * Math.sin(TAU * v / SIZE)
    const span = 1.2 + 4.5 * random()
    const width = 0.53 + random() * 0.71
    const intensity = 112 + random() * 143
    for (let t = 0; t < 1; t += 0.17) {
      const x = u + span * t * Math.sin(angle)
      const y = v + span * t * Math.cos(angle)
      for (let j = Math.floor(y); j <= Math.floor(y) + 1; j++) {
        for (let i = Math.floor(x); i <= Math.floor(x) + 1; i++) {
          const d2 = ((x - i) ** 2 + (y - j) ** 2) / (width * width)
          const k = 4 * (((j & (SIZE - 1)) * SIZE) + (i & (SIZE - 1)))
          data[k + 1] = Math.max(data[k + 1], intensity * (1 - d2) * (1 - 0.46 * t))
          if (!t) data[k + 2] = Math.max(data[k + 2], intensity * (1 - d2))
        }
      }
    }
  }
  return data
}

export function createAtlas(device) {
  const texture = device.createTexture({
    label: 'Satin • dye, nap, follicles, fibres',
    size: [SIZE, SIZE],
    format: 'rgba8unorm',
    mipLevelCount: 1 + Math.log2(SIZE),
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  })
  let data = fields()
  // Average each channel separately in linear space. No per-frame transfers.
  for (let w = SIZE, mipLevel = 0; ; w /= 2, mipLevel++) {
    device.queue.writeTexture({texture, mipLevel}, data, {bytesPerRow: 4 * w}, [w, w])
    if (w === 1) break
    const reduced = new Uint8Array(w * w)
    for (let y = 0; y < w; y += 2) {
      for (let x = 0; x < w; x += 2) {
        for (let c = 0; c < 4; c++) {
          const k = (y * w + x) * 4 + c
          reduced[y * w + 2 * x + c] = (data[k] + data[k + 4] +
            data[k + 4 * w] + data[k + 4 * w + 4] + 2) >> 2
        }
      }
    }
    data = reduced
  }
  return texture
}

export const materialWGSL = /* wgsl */ `
@group(1) @binding(0) var histology: texture_2d<f32>;
@group(1) @binding(1) var histologySampler: sampler;

struct Tissue {
  normal: vec3f,
  albedo: vec3f,
  roughness: f32,
  transmission: f32,
  emission: vec3f,
  opacity: f32,
  axis: vec3f,
  satin: f32,
  sheen: f32,
  metallic: f32,
  interference: vec3f,
}

// Surface gradient in the *current* tangent plane (Mikkelsen 2020). Scale
// relief with the local area per UV so a hair never inherits a shell's depth.
fn tissueNormal(p: vec3f, n: vec3f, uv: vec2f, height: f32) -> vec3f {
  let dx = dpdx(p);
  let dy = dpdy(p);
  let du = dpdx(uv);
  let dv = dpdy(uv);
  let a = cross(dy, n);
  let b = cross(n, dx);
  let area = dot(dx, a);
  let coverage = du.x * dv.y - du.y * dv.x;
  let scale = sign(area) * inverseSqrt(max(1e-20, abs(area * coverage)));
  let slope = (a * dpdx(height) + b * dpdy(height)) * (0.89 * scale);
  // Limit perturbation at polar seams and degenerate budding triangles.
  return normalize(n - slope * inverseSqrt(1.0 + 2.8 * dot(slope, slope)));
}

fn tissue(p: vec3f, n: vec3f, v: vec3f, uv: vec2f, kind: u32, thickness: f32,
          pigment: f32, tint: vec4f, accent: vec3f, zone:vec3f, stress:vec3f, normalVariance:f32) -> Tissue {
  // Material coordinates are permanent, even as a strand grows.
  let seedOffset = fract(tint.w * vec2f(17.37, 29.67));
  // Two irregular fields in rest space run across adjacent strands. The
  // local UV weave follows their direction while its winding stays integral.
  let warpShift=.078*zone.x+.041*zone.y;
  let coord=uv+seedOffset+vec2f(warpShift,.16*zone.y+.043*zone.x);
  let bed = textureSample(histology, histologySampler, coord);
  let fine = textureSample(histology, histologySampler,
      coord * vec2f(3.0, 2.72) + vec2f(0.19, 0.33));
  let nap = (bed.g - 0.39) * 0.67 + (fine.g - 0.39) * 0.33;
  let pore = bed.b - 0.22;
  let fibre = (bed.a - 0.5) + 0.41 * (fine.a - 0.5);
  let edge = 1.0 - clamp(dot(n, v), 0.0, 1.0);
  let core = (1.0 - edge) * (1.0 - edge);
  let wash=zone.x+.15*zone.y+.15*(bed.r-.31)+.058*nap;
  let patchwork=smoothstep(.29,.64,wash);
  let island=smoothstep(.59,.68,wash+.069*fibre);
  let selvedge=1.-smoothstep(.005,.032+fwidth(wash),abs(wash-.628));
  let dye=smoothstep(.04,.96,pigment+.57*(patchwork-.5)+(bed.r-.31)*.21);
  let mixRGB = mix(tint.rgb, accent, dye);
  // Keep adjacent bright dyes luminous as their channels cross.
  let peak = mix(max(tint.r, max(tint.g, tint.b)), max(accent.r, max(accent.g, accent.b)), dye);
  let baseDye = mixRGB * min(1.32, peak / max(0.004, max(mixRGB.r, max(mixRGB.g, mixRGB.b))));
  // The base dye stays on its own thread. Stretch exposes a little more
  // of the contrasting underlay, while gathering deepens the local colour.
  let tension = max(stress.x,0.);
  let compression = max(-stress.x,0.);
  let moving = abs(stress.z);
  let underlay = mix(accent,tint.rgb,dye);
  let fleckDye = mix(baseDye,underlay,.045*tension+.073*moving*fine.r);
  let colour = fleckDye * (1.+.087*tension-.12*compression)
      * (1.+vec3f(.089,-.012,-.073)*(2.*zone.y-1.));

  // The longitudinal tangent is the derivative along constant U. Derive it
  // from the moving surface to keep the satin reflection aligned in a bend.
  let axisRaw = dpdy(p) * dpdx(uv.x) - dpdx(p) * dpdy(uv.x);
  let planar = axisRaw - n * dot(n, axisRaw);
  let axis = planar * inverseSqrt(max(1e-21, dot(planar, planar)));
  var m = Tissue(n, colour, 0.67, 0.38, vec3f(0.0), 1.0, axis, 0.0, 0.0, 0.0, vec3f(1.0));
  var height = 0.0;
  switch kind {
    case 0u: { // Gossamer gauze. Fine strands catch light on the folds.
      m.opacity = clamp(0.18 + 0.41 * thickness + 0.3 * edge * edge + 0.13 * fibre, 0.12, 0.84);
      m.albedo = colour * (0.89 + 0.16 * fibre + 0.08 * nap);
      m.roughness = 0.62;
      m.satin = 0.54;
      m.sheen = 0.23;
      m.transmission = 0.81;
      height = 0.00062 * fibre + 0.00026 * nap;
    }
    case 1u: { // Short velvet nap, softly scattering into the terminator.
      m.albedo = colour * (0.91 + 0.072 * nap - 0.028 * pore);
      m.roughness = 0.73;
      m.sheen = 0.32 + 0.16 * nap;
      m.transmission = 0.38;
      height = 0.00083 * nap + 0.00025 * fibre - 0.00024 * pore;
    }
    case 2u: { // A broad brushed highlight along the long satin tubes.
      m.albedo = colour * (0.93 + 0.058 * fibre + 0.044 * nap);
      m.roughness = 0.58;
      m.satin = 0.84;
      m.sheen = 0.16 + 0.08 * nap;
      m.transmission = 0.47;
      height = 0.00052 * fibre + 0.00043 * nap;
    }
    case 3u: { // Milky wax. The thickest regions retain the strongest colour.
      m.opacity = clamp(0.28 + thickness * 0.53 + 0.29 * edge * edge, 0.26, 0.91);
      m.albedo = mix(colour, sqrt(colour), 0.34 * (1.0 - thickness));
      m.roughness = 0.44 + 0.032 * bed.r;
      m.transmission = 0.79;
      height = 0.00033 * bed.r + 0.00023 * nap;
    }
    case 4u: { // Smooth, buttery, light-diffusing ridges.
      m.albedo = mix(colour, sqrt(colour), 0.13) * (0.96 - 0.032 * pore);
      m.roughness = 0.66;
      m.sheen = 0.067;
      m.transmission = 0.42;
      height = 0.00031 * nap - 0.00028 * pore;
    }
    case 5u: { // Longer tufts have a stronger grazing response and uneven tips.
      m.albedo = colour * (0.83 + 0.26 * nap - 0.086 * pore);
      m.roughness = 0.84;
      m.sheen = 0.57 + 0.46 * nap;
      m.transmission = 0.45;
      height = 0.0028 * nap + 0.00091 * fibre - 0.00074 * pore;
    }
    case 6u: { // Individual fine silk hairs.
      m.albedo = mix(colour, sqrt(colour), 0.23);
      m.roughness = 0.59;
      m.satin = 0.61;
      m.sheen = 0.23;
      m.transmission = 0.71;
    }
    case 7u: { // Sparse polished gold, the only conducting material.
      m.albedo = vec3f(0.996, 0.57, 0.064);
      m.roughness = 0.218 + 0.047 * fibre;
      m.metallic = 0.96;
      m.emission = mix(m.albedo, colour, 0.18) * (0.034 + 0.43 * core * core);
      m.transmission = 0.0;
      height = 0.00031 * fibre;
    }
    default: { // Soft seed pearls with a restrained centre.
      m.albedo = mix(colour, vec3f(0.91, 0.89, 0.82), 0.15);
      m.roughness = 0.35;
      m.transmission = 0.53;
      m.emission = colour * (0.106 + 0.85 * core * core);
      height = 0.00014 * nap;
    }
  }
  // Raised, dyed filigree. Warp and weft take turns on top of one another.
  // The pattern lives in the undistorted UV chart. Analytical footprints
  // suppress the finest threads before they get smaller than a pixel.
  let swelling = textureSample(histology,histologySampler,
    coord*vec2f(1.,.71)+.037*bed.ra+vec2f(.28,.39));
  let gauze = textureSample(histology,histologySampler,
    coord*vec2f(2.,1.76)+vec2f(.19,.57)+.066*swelling.rr);
  let foot = fwidth(coord);
  let close = 1.-smoothstep(.009,.034,max(foot.x,foot.y));
  let small = 1.-smoothstep(.003,.012,max(foot.x,foot.y));
  let motifs = 5.+floor(tint.w*5.);
  let u = 6.283185*coord.x;
  let y = 6.283185*coord.y;
  let sweep = .77*sin(2.*u+y)+.42*cos(4.*u-2.*y)+.57*swelling.r;
  let border = u*motifs + .35*y + sweep;
  let ribs = .5+.5*cos(3.*border+.33*sin(y*5.));
  // A 2/2 twill. Each crossing raises two picks, then lowers the next two.
  // Split the footprints by direction so raking views keep long highlights.
  // The transverse repeat is divisible by four, including at the UV seam.
  let ends = 24. + 4.*floor(4.*tint.w);
  let picks = mix(28.,43.,tint.w);
  let warpPhase = ends*u+1.81*sweep+.62*y;
  let weftPhase = picks*y+.66*sin(4.*u)+1.39*bed.r;
  let warpVis = 1.-smoothstep(.19,.49,fwidth(warpPhase)*.159155);
  let weftVis = 1.-smoothstep(.19,.49,fwidth(weftPhase)*.159155);
  let warp = cos(warpPhase)*warpVis;
  let weft = cos(weftPhase)*weftVis;
  let over = smoothstep(-.52,.52,cos(.25*(warpPhase-weftPhase)-.785398));
  let pick = mix(.5,over,min(warpVis,weftVis));
  let yarn = mix(weft,warp,pick);
  let buried = (1.-warp)*(1.-weft)*.25;
  let twill = .65*yarn + .18*(warp+weft) - .47*(buried-.25);
  let twist = cos(2.*border + 4.*y + 1.7*swelling.r)*
      (1.-smoothstep(.19,.51,foot.x*motifs*2.+foot.y*4.));
  let thread = twill + .14*small*fibre;
  let lining = 1.-smoothstep(.024,.088,abs(swelling.r-.49));
  let lace = smoothstep(.32,.61,gauze.r)*lining;
  let cord = smoothstep(.67,.985,cos(border));
  let pinstripe = smoothstep(.88,.995,cos(2.*border+1.3));
  let dash = smoothstep(-.31,.45,cos(y*23.+.97*sin(7.*u)));
  let beads = smoothstep(.42,.82,bed.b+.42*fine.b);
  let lattice = smoothstep(.52,.95,ribs)*(.22+.78*gauze.r);
  let heightLine = (.53*lining + .35*lace + .32*ribs + .41*cord)*close;
  let tintedFoil = mix(vec3f(1.,.64,.17),vec3f(.79,.98,1.),smoothstep(.32,.8,accent.b));
  let inlay = mix(tintedFoil,sqrt(max(m.albedo,vec3f(.0))),.41);
  var detail = 0.;
  var crest = 0.;
  var valley = 0.;
  switch kind {
    case 0u: {
      detail = .73*lining+.37*lace+.41*pinstripe*dash;
      crest = heightLine + .66*lining;
      valley = (1.-swelling.r)*.36;
      m.opacity = saturate(m.opacity + .26*detail - .12*(1.-gauze.r));
    }
    case 1u: {
      detail = .41*lace+.38*cord*dash+.16*pinstripe;
      crest = .79*heightLine+.31*lattice+.19*nap;
      valley = .57*pow(1.-ribs,4.)+.12*(1.-bed.r);
    }
    case 2u: {
      detail = .31*lattice+.59*pinstripe*dash+.12*beads;
      crest = .72*ribs+.48*cord+.14*fibre;
      valley = .45*(1.-cord)*pow(1.-ribs,2.);
    }
    case 3u: {
      detail = .66*lace+.38*beads+.12*lining;
      crest = .8*swelling.r+.15*lining;
      valley = .22*(1.-swelling.r);
    }
    case 4u: {
      detail = .67*cord*(.57+.43*dash)+.34*lining;
      crest = heightLine+.46*swelling.r;
      valley = .3*pow(1.-gauze.r,3.);
    }
    case 5u: {
      detail = .64*beads+.24*lace;
      crest = .27*lining+.73*nap+.17*ribs;
      valley = .49*(1.-bed.r);
    }
    default: {
      detail = .24*pinstripe+.24*beads;
      crest = .18*heightLine+.024*thread;
      valley = .11*lining;
    }
  }
  // Bias-cut chain stitch. Stagger adjacent rows so the embroidery
  // registers as individual interlocking loops even around the seam.
  let chart = vec2f(coord.x*18.+.36*sweep+.83*coord.y,coord.y*19.+.13*sin(5.*u));
  let localRow = floor(chart.y);
  let local=vec2f(fract(chart.x+.5*localRow),fract(chart.y))-.5;
  let loopR=length(vec2f(local.x*1.36,local.y)*2.);
  let radiusAA = .19+min(.36,length(fwidth(chart))*.67);
  let stitch = (1.-smoothstep(.032,radiusAA,abs(loopR-.72)))*
      (.61+.39*local.y)*(.19/radiusAA);
  let dust=textureSample(histology,histologySampler,coord*vec2f(5.,4.)+.03*bed.ra);
  let dots=smoothstep(.24,.87,dust.b+.23*gauze.b);
  let glints=max(0.,stitch*.86+beads*.69+dots*.41)*(.32+.68*swelling.r);
  let relief=(1.-smoothstep(.005,.018,max(foot.x,foot.y)));
  let depthAccent=clamp(.6+.56*sin(y*1.57+3.*u+6.*tint.w),0.,1.);
  // Thin-film optical path at three representative visible wavelengths.
  // Thickness stays on the weave. Turning it changes the reflected hue.
  // A film under tension thins. Vary its optical depth, never its UVs.
  let nanometres = (295.+163.*tint.w+108.*swelling.r+52.*gauze.r+21.*twist)
      * (1.-.046*stress.x+.023*stress.z);
  let opticalPath = 12.56637*nanometres*sqrt(1.44*1.44-1.+core);
  let film = .5+.5*cos(vec3f(opticalPath)/vec3f(643.,535.,448.));
  let spectral = .23+1.54*film;
  let sparkle = smoothstep(.35,.76,bed.b+.24*fine.b+.12*dust.b);
  let grain = smoothstep(.42,.88,swelling.g+.32*gauze.g);
  let micro = saturate(.64*sparkle+.56*grain)*(.24+.76*bed.r);
  let silk = kind==0u || kind==2u || kind==6u;
  let glass = kind==3u || kind==8u;
  let nacre = kind==4u;
  let plush = kind==1u || kind==5u;
  let stitchWeight = select(.07,select(.92,1.28,kind==0u),silk)*(.12+1.3*patchwork);
  let gold = saturate(glints*depthAccent*relief*stitchWeight);
  let embossed = select(1.,.29,glass || kind==6u || kind==7u);
  let fineMask = saturate(detail*close*embossed*(.27+1.02*patchwork)+.47*gold);
  let grooves = 1.-close*valley*.79;
  let textile = select(.13,select(.57,1.,silk),plush || silk);
  let severity = select(.13,.73,glass || nacre);
  let sheen = saturate(severity + select(.0,.33,silk)+.39*fineMask+.31*micro);
  m.interference = mix(vec3f(1.),spectral,sheen);
  let glossDye = mix(inlay,film,.38*sheen);
  // The ground dye and the embroidery occupy different depths. Keep broad
  // gradients on distant forms when the fine weave has averaged to zero.
  m.albedo *= grooves*(.865+.23*swelling.r+.12*close*fibre+.093*nap+
      textile*(.184*thread+.062*twist));
  m.albedo = mix(m.albedo,glossDye,fineMask*.69);
  let goldDye = mix(glossDye,vec3f(1.,.58,.12),.34);
  m.albedo = mix(m.albedo,goldDye,.57*gold);
  m.emission += glossDye*fineMask*(.049+.135*dash)+.084*gold*goldDye;
  if(silk){
    // Rotate each dominant reflective fibre across its over-under junction.
    let crosswise = cross(n,axis);
    let angle = 1.44*(1.-pick)*min(warpVis,weftVis)+.22*stress.y+.12*stress.z;
    m.axis = axis*cos(angle)+crosswise*sin(angle);
    m.satin = .81+.16*tension-.13*compression;
    m.sheen += .09*relief*dust.g+.062*tension;
    m.roughness -= .097+.083*thread+.081*micro;
    m.albedo += .047*film*edge*edge;
    if(kind==0u){m.opacity = clamp(m.opacity+.124*twill,.09,.95);}
  } else if(glass || nacre){
    // Smooth nacre over a second, recessed stratum of tiny coloured inclusions.
    let inclusions = micro*(.59+.41*gauze.r);
    m.albedo *= .84+.19*swelling.r;
    m.albedo += film*(.016+.164*edge*edge+.21*inclusions);
    m.emission += (.09+.33*edge)*inclusions*film;
    m.roughness -= select(.074,.195,nacre)+.19*inclusions;
  } else if(plush){
    m.sheen += .16*relief*dust.g+.083*close*bed.r;
    m.albedo *= .93+.11*bed.r+.046*twist;
  }
  // Quenched points of light sit on the raised, better-polished crossings.
  let spark = saturate(micro*(.42+.58*depthAccent)+.29*gold);
  m.emission += .11*spark*film;
  m.roughness -= .14*gold+.19*fineMask+.136*spark;
  m.metallic = max(m.metallic,.26*fineMask+.17*gold+.36*spark);
  let reliefScale = select(1.,.28,glass || kind==6u || kind==7u);
  height += reliefScale*(.0048*crest*close+.0027*relief*(stitchWeight*stitch+.39*dots)
      +.0012*textile*twill+.0015*nap+.00072*fibre+.0011*twist*textile);
  // Dyed islands have a broken metallic edge. Contact and flex change
  // the glint locally, while the outline stays in the original material.
  let worn=selvedge*smoothstep(.11,.67,bed.g+.28*dust.b)*close;
  let pearls=smoothstep(.42,.74,dots+grain*.37)*island*relief;
  let lacquer=smoothstep(.28,.7,zone.y+.19*nap-.11*island);
  let gilt=mix(mix(tint.rgb,accent,.78),vec3f(1.,.61,.16),.53);
  m.albedo=mix(max(m.albedo,vec3f(0.))*(.73+.34*patchwork+.13*zone.y),
    mix(gilt,film,.32),saturate(.77*worn+.49*pearls));
  m.roughness+=.106-.238*lacquer-.154*worn+.061*compression-.037*tension;
  m.metallic=max(m.metallic,.53*worn+.31*pearls);
  m.sheen+=.17*(1.-lacquer)*patchwork;
  m.emission+=gilt*(.13*pearls+.18*worn)*(.67+zone.z);
  m.emission += .085*moving*(worn+.53*gold+.46*pearls)*glossDye;
  height=height*(.46+.77*patchwork+.27*zone.y)+.0044*worn+.0026*pearls;
  height*=1.+.18*compression-.15*tension;
  m.normal = tissueNormal(p, n, uv, height);
  // Keep the fibres tangent to the bumped normal. Approximate the variance
  // of unresolved normals by widening the GGX lobe in squared slope space.
  let corrected=m.axis-m.normal*dot(m.axis,m.normal);
  m.axis=corrected*inverseSqrt(max(dot(corrected,corrected),1e-20));
  let lowpass = .0013*(1.-close)+.0014*(1.-min(warpVis,weftVis))*textile;
  let kernel = min(.042,.083*normalVariance+lowpass);
  let rough = clamp(m.roughness+.059*nap,.174,.91);
  m.roughness = min(.93,sqrt(sqrt(rough*rough*rough*rough+kernel)));
  return m;
}

// Unit incident radiance. Anisotropic GGX with correlated Smith masking.
// A separate Charlie distribution and Neubelt visibility model the fabric nap.
fn illuminate(m: Tissue, v: vec3f, l: vec3f, thickness: f32) -> vec3f {
  let h = (l + v) * inverseSqrt(max(dot(l + v, l + v), 0.00001));
  let nv = clamp(dot(m.normal, v), 0.015, 1.0);
  let cosL = dot(m.normal, l);
  let nl = max(0.0, cosL);
  let nh = clamp(dot(m.normal, h), 0.0, 1.0);
  let vh = clamp(dot(v, h), 0.0, 1.0);
  let invPi = 0.318309886;
  let alpha = m.roughness * m.roughness;
  let alpha2 = alpha * alpha;
  let ht = dot(m.axis, h);
  // Preserve lobe area as the silk stretches. Use the same tangent frame
  // for the distribution and both masking terms, including at a fold.
  let am = 1.0 - 0.63 * m.satin;
  let tangent2 = min(1.0 - nh * nh, ht * ht);
  let bitangent2 = max(0.0, 1.0 - nh * nh - tangent2);
  let denom = tangent2 / am + bitangent2 * am + nh * nh * alpha2;
  let distribution = invPi * alpha2 / (denom * denom);
  let vt=dot(m.axis,v);
  let lt=dot(m.axis,l);
  let reciprocal=1./am;
  let tangentV = max(0.,(1.-nv*nv)*reciprocal+(am-reciprocal)*vt*vt);
  let tangentL = max(0.,(1.-nl*nl)*reciprocal+(am-reciprocal)*lt*lt);
  let visibility = .5/max(.0001,nl*sqrt(nv*nv+alpha2*tangentV)+
                                nv*sqrt(nl*nl+alpha2*tangentL));
  let f0 = mix((0.033 - 0.012 * m.sheen)*m.interference,
               min(vec3f(0.99), m.albedo), m.metallic);
  let f = 1.0 - vh;
  let fresnel = f0 + (1.0 - f0) * f * f * f * f * f;
  // Compress the very brightest reflections by a common scale, preserving
  // their colour instead of clipping each channel independently.
  let spec = distribution * visibility * fresnel * nl;
  let brightest=max(spec.r,max(spec.g,spec.b));
  let specular = spec/(1.+.36*max(0.,brightest-.63));
  let invR = 1.0 / alpha;
  let charlie = 0.5 * invPi * (2.0 + invR) * pow(max(0.0, 1.0 - nh * nh), 0.5 * invR);
  let neubelt = 0.25 / (nl + nv - nl * nv);
  let sheenTint = mix(sqrt(max(vec3f(0.),m.albedo)), vec3f(1.0), 0.18);
  let brushed = 1.+m.satin*(.23-.71*tangent2);
  let napLight = m.sheen * sheenTint * mix(vec3f(1.),m.interference,.47) * charlie * neubelt * nl * brushed;

  // Shallow diffusion softens the terminator. Attenuate the transmitted
  // back lobe per colour through the local thickness of the moving surface.
  let wrap = 0.42 * m.transmission;
  let diffuse = max(0.0, cosL + wrap) / ((1.0 + wrap) * (1.0 + wrap));
  let through = max(0.0, -cosL);
  let scattering = max(0.0, -dot(l, v));
  let path = (0.055 + thickness * 1.72) / (0.61 + 0.39 * through);
  let extinction = vec3f(1.34, 1.41, 1.54) * (1.05 - 0.85 * min(vec3f(1.0), m.albedo));
  let transmitted = exp(-path * extinction) * through * m.transmission * (0.33 + 0.82 * scattering * scattering);
  return specular + napLight + (1.0 - m.metallic) * (1.0 - fresnel) * invPi *
      (diffuse * m.albedo + transmitted * sheenTint);
}
`
