// Left rubber soles. The renderer mirrors the impressions for the right foot.
(() => {
  'use strict';

  const width = 126, height = 300;
  const ball = 'M76 4 C45 4 15 26 7 68 C2 100 9 135 16 166 Q18 175 26 174 ' +
    'L83 168 Q89 167 93 158 C103 133 119 112 121 80 C124 40 112 4 76 4 Z';
  const heel = 'M20 212 Q20 205 26 205 L92 200 Q99 200 100 208 ' +
    'C107 253 113 291 68 296 C17 300 18 271 20 212 Z';

  function tread(ctx, type) {
    ctx.fillStyle = '#000';
    ctx.fill(new Path2D(ball + heel));
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineJoin = ctx.lineCap = 'round';
    const cut = (w, d) => {
      ctx.lineWidth = w;
      ctx.stroke(new Path2D(d));
    };

    // The flex channels curve around the ball of the foot. The outer lugs
    // hold the most ink, with small breaks where the rubber rolls off.
    const fore = 'M36 174 Q33 152 27 114 C17 53 44 24 76 24 ' +
      'C99 24 106 49 101 81 C96 109 72 145 71 171';
    const rear = 'M38 202 Q37 234 39 259 C41 285 89 283 87 251 L81 198';
    cut(3.2, fore + rear);
    for (const [x,y,dx,dy] of [
      [40,39,-22,-19],[60,27,-12,-32],[82,24,7,-28],[99,41,25,-16],
      [26,71,-26,-6],[103,68,26,-12],[54,276,-5,30],[78,273,11,30]
    ]) cut(3.5, 'M' + x + ' ' + y + 'l' + dx + ' ' + dy);

    for (let i = 0; i < 4; i++) {
      const y = 90 + i * 23;
      cut(3.3, 'M0 ' + y + 'l' + (25 + i * 3) + ' 5');
      cut(3.3, 'M' + (98 - i * 8) + ' ' + y + 'l31 -10');
    }
    for (const y of [221, 247]) {
      cut(3.3, 'M8 ' + y + 'l30 6');
      cut(3.3, 'M85 ' + (y - 1) + 'l32 -11');
    }

    ctx.save();
    ctx.clip(new Path2D(fore + 'Z' + rear + 'Z'));
    for (let y = 38; y <= 169; y += type === 1 ? 15 : 20) {
      const x = 77 - y * 0.16;
      if (type === 1) cut(2.6, 'M15 ' + (y + 9) + 'l100 -22');
      else cut(3.4, 'M18 ' + (y + 16) + 'L' + x + ' ' + y + 'l56 12');
    }
    if (type !== 1) cut(3, 'M72 33Q61 101 52 163');
    for (let y = 214; y <= 273; y += 19) {
      cut(3.6, 'M32 ' + (y - 4) + 'l29 9 30 -14');
    }
    ctx.restore();
  }

  function impression(type, random) {
    const stamp = document.createElement('canvas');
    stamp.width = width;
    stamp.height = height;
    const ctx = stamp.getContext('2d', {willReadFrequently:true});
    ctx.save();
    tread(ctx, type);
    ctx.restore();
    const mask = ctx.getImageData(0, 0, width, height).data;
    const ink = ctx.createImageData(width, height);
    const noise = Float32Array.from({length: 1024}, () => random() - .5);
    function grain(x, y) {
      const i = x | 0, j = y | 0, u = x - i, v = y - j;
      const k = (i + j * 37) & 1023;
      return (noise[k] * (1-u) + noise[(k+1)&1023] * u) * (1-v)
           + (noise[(k+37)&1023] * (1-u) + noise[(k+38)&1023] * u) * v;
    }

    // A dry patch leaves islands of exposed paper. A wet patch bleeds
    // across the edge of the tread and carries flecks out into the gaps.
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const fibre = random();
        const pressure = grain(x/28, y/28) + .8 * grain(x/8, y/8);
        const spread = fibre < .035 ? 12 : 1.5;
        const u = Math.round(x + 2.5 * grain(x/7, y/7) + spread * (random()-.5));
        const v = Math.round(y + 2.5 * grain(x/6, y/5) + spread * (random()-.5));
        if (u < 0 || u >= width || v < 0 || v >= height) continue;
        const density = pressure + grain(x/3, y/3) * .66 + random() * .5;
        const amount = Math.max(0, Math.min(1, 1.02 + density - (fibre > .978 ? 1.1 : 0)));
        ink.data[(y * width + x) * 4 + 3] = mask[(v * width + u) * 4 + 3] * amount;
      }
    }
    ctx.putImageData(ink, 0, 0);
    return stamp;
  }

  window.makeSoles = () => {
    let seed = 50223;
    const random = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    return Array.from({length: 8}, (_, i) => impression(i % 2, random));
  };
})();
