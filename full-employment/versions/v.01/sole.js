// Ink transfer from a right shoe, heel at the left. Mirror across the long axis for the other foot.
function makeSole(seed = 1) {
  const canvas = document.createElement('canvas');
  const w = 512, h = 224;
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', {willReadFrequently:true});
  const heel = new Path2D('M136 56 Q141 56 141 63 Q133 122 138 179 Q138 184 132 185 C58 191 13 179 12 123 C11 70 45 47 136 56 Z');
  const sole = new Path2D('M206 89 C249 85 284 28 339 23 C372 19 440 33 478 53 Q502 65 499 90 C491 133 434 180 377 195 C333 206 272 176 235 171 Q215 167 193 168 Q186 168 188 161 L198 96 Q199 90 206 89 Z');
  const stroke = (path, width, alpha) => {
    g.lineWidth = width;
    g.globalAlpha = alpha;
    g.stroke(path);
  };

  // Raised welt, interrupted stitch and heel tacks.
  for (const shape of [heel, sole]) {
    g.save();
    g.fill(shape);
    g.clip(shape);
    g.globalCompositeOperation = 'destination-out';
    stroke(shape, 21, .52);
    g.globalCompositeOperation = 'source-over';
    stroke(shape, 15, .99);
    g.globalCompositeOperation = 'destination-out';
    g.setLineDash(shape === heel ? [4, 14] : [6, 4]);
    stroke(shape, shape === heel ? 35 : 30, .74);
    g.globalCompositeOperation = 'source-over';
    stroke(shape, 25, .92);
    g.restore();
  }

  // Thin cut channels across the rubber.
  const chevrons = new Path2D();
  for (let i=0; i<560; i+=19) {
    chevrons.moveTo(i, 20);
    chevrons.lineTo(i-26, 64);
    chevrons.lineTo(i-8, 109);
    chevrons.lineTo(i-43, 154);
    chevrons.lineTo(i-24, 198);
  }

  for (const [path, x, y] of [[heel,81,122],[sole,342,112]]) {
    g.save();
    g.globalCompositeOperation = 'destination-out';
    g.translate(x, y);
    g.scale(.74,.78);
    g.translate(-x, -y);
    g.clip(path);
    stroke(chevrons, 3.4, .49);
    g.restore();
  }

  // Roughen the edge and break up the ink at the scales of wear, grit and paper grain.
  const noise = new Float32Array(16384);
  for (let i=0; i<noise.length; i++) {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    noise[i] = seed / 4294967296 - .5;
  }
  function field(x, y, offset) {
    const ix = x|0, iy = y|0, a = (ix + 257*iy + offset) & 16383;
    const u = x-ix, v = y-iy;
    return (noise[a]*(1-u) + noise[(a+1)&16383]*u)*(1-v)
         + (noise[(a+257)&16383]*(1-u) + noise[(a+258)&16383]*u)*v;
  }
  const pixels = g.createImageData(w,h);
  const ink = g.getImageData(0,0,w,h).data;
  for (let y=4; y<h-4; y++) {
    for (let x=4; x<w-4; x++) {
      const n = y*w + x;
      const grit = noise[(n*67)&16383];
      const fleck = field(x/2, y/2, 673);
      const dx = field(x/7,y/7,1170)*2.7 + grit*1.2 + fleck;
      const dy = field(x/8,y/8,8847)*2.7 + noise[(n*13)&16383]*1.2 - fleck;
      const dust = Math.max(0, Math.abs(grit)+fleck*.4-.47)*105;
      const X = Math.round(x + dx + dust*noise[(n+3147)&16383]);
      const Y = Math.round(y + dy + dust*noise[(n+1273)&16383]);
      if (X<0 || X>=w || Y<0 || Y>=h) continue;
      const black = ink[(Y*w+X)*4+3];
      if (!black) continue;
      const wear = field(x/44,y/44,2400) + .8*field(x/11,y/11,6472) + field(x/3,y/3,10448);
      const grain = wear + noise[(n+53)&16383];
      pixels.data[n*4+3] = Math.min(255, black*(1.03-.15*wear)) * (1 - Math.max(0,grain-.59)*3.8);
    }
  }
  g.putImageData(pixels,0,0);
  return canvas;
}
