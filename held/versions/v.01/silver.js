// The grey level on the plate is latent. The only input to exposure is press().
// The field runs at a coarser resolution than the silver grains it exposes.
const FW = 300, FH = 200;
class Exposure {
  constructor() {
    this.cells = new Float32Array(FW * FH);
  }
  setHand(img) {
    const tile = document.createElement('canvas');
    tile.width = 36;
    tile.height = 54;
    const ctx = tile.getContext('2d');
    ctx.drawImage(img, 0, 0, 36, 54);
    const pixels = ctx.getImageData(0, 0, 36, 54).data;
    this.hand = [];
    for (let i = 0; i < pixels.length / 4; i++) {
      if (pixels[4 * i] > 30) {
        this.hand.push({ x: i % 36 - 18, y: Math.floor(i / 36) - 33, weight: pixels[4 * i] / 255 });
      }
    }
    this.palm = img;
  }
  imprint(u, v, power) {
    if (!this.hand) return;
    const angle = Math.random() * 3 - 1.5;
    const scale = .58 + Math.random() * .42;
    const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
    const flip = Math.random() < .5 ? 1 : -1;
    for (const p of this.hand) {
      const x = Math.floor(u * FW + p.x * c * flip - p.y * s);
      const y = Math.floor(v * FH + p.x * s * flip + p.y * c);
      if (x < 0 || x >= FW || y < 0 || y >= FH) continue;
      const k = x + y * FW;
      this.cells[k] += (1 - this.cells[k]) * power * p.weight;
    }
  }
  fade(factor) {
    const data = this.cells;
    for (let i = 0; i < data.length; i++) data[i] *= factor;
  }
  press(u, v, radius, power) {
    const x = u * FW, y = v * FH, r = radius * FW;
    const left = Math.max(0, Math.floor(x - r)), right = Math.min(FW, x + r);
    const top = Math.max(0, Math.floor(y - r)), bottom = Math.min(FH, y + r);
    const rr = 1 / (r * r), data = this.cells;
    for (let j = top; j < bottom; j++) {
      const base = 1 - (y - j) ** 2 * rr;
      for (let i = left; i < right; i++) {
        const falloff = base - (x - i) ** 2 * rr;
        if (falloff > 0) {
          const k = i + j * FW;
          data[k] += (1 - data[k]) * Math.min(1, power * falloff * falloff);
        }
      }
    }
  }
}

const clamp = x => x < 0 ? 0 : x > 1 ? 1 : x;
function smooth(x) {
  x = clamp(x);
  return x * x * (3 - 2 * x);
}

// Several scales of clumping break up the perimeter of a developing print.
function makeGrain() {
  const noise = new Float32Array(FW * FH);
  for (let size = 32; size >= 1; size /= 2) {
    const stride = Math.ceil(FW / size) + 1;
    const grid = Float32Array.from({ length: stride * (Math.ceil(FH / size) + 1) }, () => Math.random() - .5);
    for (let y = 0; y < FH; y++) {
      const v = smooth((y % size) / size);
      for (let x = 0; x < FW; x++) {
        const u = smooth((x % size) / size);
        const k = Math.floor(y / size) * stride + Math.floor(x / size);
        noise[x + y * FW] += ((1 - u) * grid[k] + u * grid[k + 1]) * (1 - v)
          + ((1 - u) * grid[k + stride] + u * grid[k + stride + 1]) * v;
      }
    }
  }
  return noise;
}

class Silver {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.plate = document.createElement('canvas');
    this.print = this.plate.getContext('2d', { willReadFrequently: true });
    this.noise = makeGrain();
    this.field = new Exposure();
    this.dust = [];
    this.touches = [];
    this.index = 0;
  }
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2, 2160 / Math.max(w, h));
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    if (!this.scene) return;
    const portrait = w < h && w <= 720;
    const width = portrait ? Math.min(w * this.scene.portrait, h * 1.02) :
      Math.min(h * 1.35 * this.scene.scale, w * (this.scene.key === 'lift' ? .96 : 1.04));
    this.width = width * ratio;
    this.height = this.width / 1.5;
    this.left = (this.canvas.width - this.width) / 2 +
      (portrait && this.scene.key === 'giant' ? this.width * .11 : 0);
    this.top = this.canvas.height * (portrait ? .445 : .473) - this.height / 2;
    this.prepare();
  }
  point(event) {
    const box = this.canvas.getBoundingClientRect();
    const x = ((event.clientX - box.left) * this.canvas.width / box.width - this.left) / this.width;
    const y = ((event.clientY - box.top) * this.canvas.height / box.height - this.top) / this.height;
    return { x, y };
  }
  load(scene, image) {
    this.image = image;
    this.scene = scene;
    this.dust.length = 0;
    this.touches.length = 0;
    this.index = 0;
    this.field.cells.fill(0);
    this.resize();
  }
  prepare() {
    const w = this.plate.width = 3 * Math.round(Math.min(this.width, 1440) / 3);
    const h = this.plate.height = w / 1.5;
    const ctx = this.print;
    ctx.drawImage(this.image, 0, 0, w, h);
    this.frame = ctx.getImageData(0, 0, w, h);
    this.pixels = new Uint32Array(this.frame.data.buffer);
    const brightness = this.brightness = new Uint8Array(w * h);
    const grain = this.grain = new Float32Array(w * h);
    const sample = this.sample = new Uint16Array(w * h);
    const coarse = this.noise;
    const edge = this.scene.key === 'lift' ? .035 : .125;
    for (let y = 0, i = 0; y < h; y++) {
      const v = y / h;
      const shade = smooth(v / .105) * smooth((1 - v) / .18);
      for (let x = 0; x < w; x++, i++) {
        const u = x / w;
        const lum = this.frame.data[4 * i];
        this.pixels[i] = 0xff000000;
        if (lum < 7) continue;
        const j = Math.floor(v * FH) * FW + Math.floor(u * FW);
        const feather = shade * smooth(Math.min(u, 1 - u) / edge);
        brightness[i] = Math.min(255, (lum - 5) * 1.16 * feather);
        // Crystals at the boundary develop at slightly different pressures.
        const spread = 1 + 6 * Math.random() ** 3;
        const sx = Math.max(0, Math.min(FW - 1, Math.floor(u * FW + (Math.random() - .5) * spread)));
        const sy = Math.max(0, Math.min(FH - 1, Math.floor(v * FH + (Math.random() - .5) * spread)));
        sample[i] = sx + sy * FW;
        grain[i] = Math.random() * 1.3 - .65 + coarse[j] * .32;
      }
    }
  }
  develop() {
    const pressure = this.field.cells, pixels = this.pixels;
    const silver = this.brightness, grain = this.grain, sample = this.sample;
    for (let i = 0; i < silver.length; i++) {
      if (!silver[i]) continue;
      const f = pressure[sample[i]];
      let light = 0;
      if (f > .006) {
        // At low pressure isolated white grains survive as the midtones fall away.
        const crystal = grain[i];
        const density = f * 1.38 + crystal * (1.07 - f * .84) - .26;
        const exposure = Math.max(0, density) * Math.min(1, f * 9);
        light = Math.min(255, (silver[i] * 1.18 + 8) * exposure) | 0;
      }
      pixels[i] = 0xff000000 | light * 0x010101;
    }
    this.print.putImageData(this.frame, 0, 0);
  }
  // Fragments of the exposed surface are released into a weak rotating current.
  // Velocities, drag and perspective are integrated independently of the plate.
  shed(dt) {
    const w = this.plate.width, h = this.plate.height;
    const heat = this.field.cells;
    const energy = this.scene.key === 'struggle' ? 1.65 : 1;
    const budget = dt * (this.canvas.width < 900 ? 58000 : 98000);
    const cap = this.canvas.width < 900 ? 13000 : 28000;
    for (let n = 0; n < budget; n++) {
      const i = Math.floor(Math.random() * w * h);
      const b = this.brightness[i], f = heat[this.sample[i]];
      if (b < 15 || f < .024 || Math.random() > f * .75 + .18) continue;
      const p = this.dust[this.index] ??= {};
      this.index = (this.index + 1) % cap;
      const x = (i % w) / w - .5, y = Math.floor(i / w) / h - .5;
      const a = Math.random() * 2 * Math.PI;
      const speed = (.018 + .19 * Math.random() ** 2) * energy;
      p.x = x; p.y = y; p.z = 0;
      p.vx = Math.cos(a) * speed + x * .12;
      p.vy = Math.sin(a) * speed * 1.5 + y * .105 - .018;
      p.vz = Math.random() * .26 - .08;
      p.age = 0; p.life = .6 + Math.random() * 2.5;
      p.size = .68 + 1.28 * Math.random() ** 3;
      p.light = Math.min(1, (b + 30) / 155) * Math.min(1, f * 3);
    }
  }
  touch(point, t) {
    if (this.touches.length === 16) this.touches.shift();
    this.touches.push({ ...point, t, angle: Math.random() * .9 - .45 });
    this.field.press(point.x, point.y, .16, .8);
  }
  printHands(ctx, t) {
    if (!this.field.palm || !this.touches.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const w = Math.min(this.width * .16, this.canvas.width * .28);
    for (const touch of this.touches) {
      const age = t - touch.t;
      if (age > 4) continue;
      ctx.save();
      ctx.translate(this.left + touch.x * this.width, this.top + touch.y * this.height);
      ctx.rotate(touch.angle);
      ctx.globalAlpha = .54 * (1 - age / 4) ** 3;
      ctx.drawImage(this.field.palm, -w * .5, -w, w, w * 1.5);
      ctx.restore();
    }
    ctx.restore();
  }
  render(dt, t) {
    this.develop();
    const ctx = this.ctx, w = this.canvas.width, h = this.canvas.height;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(this.plate, this.left, this.top, this.width, this.height);
    this.printHands(ctx, t);
    this.scatter(dt, t, true);
  }
  scatter(dt, t, draw = false) {
    const ctx = this.ctx;
    this.shed(dt);
    ctx.fillStyle = '#fff';
    const drag = Math.exp(-dt * .76), size = Math.max(.84, Math.min(1.5, this.width / 1050));
    for (const p of this.dust) {
      if ((p.age += dt) >= p.life) continue;
      const flow = Math.sin(t * .9 + p.y * 13 + p.z * 8);
      p.vx = p.vx * drag + dt * .045 * flow;
      p.vy = p.vy * drag + dt * (.011 + .043 * Math.cos(p.x * 14 - t));
      p.vz *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (!draw) continue;
      const scale = 1 / (1 - p.z);
      const x = this.left + (.5 + p.x * scale) * this.width;
      const y = this.top + (.5 + p.y * scale) * this.height;
      const r = p.size * size * scale;
      ctx.globalAlpha = p.light * (1 - p.age / p.life) * .88;
      ctx.fillRect(x, y, r, r);
    }
    ctx.globalAlpha = 1;
  }
}
