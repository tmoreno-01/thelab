// The close sounds and the distant crowds share the same shoe and mop samples.
// All samples are synthesised locally, once the listener opts in.
class FloorSound {
  constructor() {
    this.enabled = false;
    this.count = 0;
    this.pace = 1;
    this.zoom = 0;
  }

  async setEnabled(on) {
    clearTimeout(this.sleep);
    this.enabled = on;
    if (!on) {
      if (this.ctx) {
        this.mix();
        this.sleep = setTimeout(() => this.ctx.suspend().catch(() => {}), 650);
      }
      return false;
    }
    try {
      this.ctx ||= new AudioContext();
      await this.ctx.resume();
      if (!this.enabled) return false;
      if (!this.gate) this.build(this.ctx);
      this.mix();
      return true;
    } catch {
      this.enabled = false;
      return false;
    }
  }

  build(ctx) {
    const rate = 24000;
    const random = Math.random;
    const noise = () => 2 * random() - 1;

    // Heel strike and the much softer slap of the sole on a hard floor.
    function shoe(data) {
      for (const [offset, power] of [[0, 1], [.052 + .032 * random(), .47]]) {
        const pitch = .83 + .33 * random();
        const start = Math.floor(offset * rate);
        for (const [hz, weight, decay] of [[88,.46,.024],[166,.31,.013],[312,.28,.012],
          [478,.2,.009],[875,.31,.008],[1740,.28,.005],[2810,.27,.004]]) {
          const frequency = Math.PI * 2 * hz * pitch * (1 + .12 * noise());
          const phase = Math.PI * noise();
          for (let i = 0; i < rate * decay * 6; i++) {
            const t = i / rate;
            data[start + i] += power * weight * Math.sin(t * frequency + phase) * Math.exp(-t / decay);
          }
        }
        let scuff = 0;
        for (let i = 0; i < rate * .19; i++) {
          const t = i / rate;
          scuff += .17 * (noise() - scuff);
          data[start + i] += power * (noise() * .93 * Math.exp(-t / .005) +
            scuff * (1.7 * Math.exp(-t / .014) + .14 * Math.exp(-t / .061)));
        }
      }
    }

    // Fibres dragging in two passes. Vary the contact pressure and surface grain.
    function cloth(data) {
      let low = 0, mid = 0, grain = 0;
      const turn = .42 + .16 * random();
      for (let i = 0; i < data.length; i++) {
        const f = i / data.length;
        const u = f < turn ? f / turn : (f - turn) / (1 - turn);
        const speed = Math.sin(Math.PI * u);
        grain += .011 * (noise() - grain);
        mid += (.12 + .24 * speed) * (noise() - mid);
        low += .067 * (mid - low);
        data[i] = (mid - low) * speed * (1 + grain * 4) * (f < turn ? 1 : .74);
      }
    }

    function sample(create, length, peak) {
      const buffer = ctx.createBuffer(1, Math.round(length * rate), rate);
      const data = buffer.getChannelData(0);
      create(data);
      let max = 0;
      for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
      for (let i = 0; i < data.length; i++) data[i] *= peak / max;
      return buffer;
    }
    this.sounds = {
      step: Array.from({length: 6}, () => sample(shoe, .42, .39)),
      wipe: Array.from({length: 4}, () => sample(cloth, .51 + .11 * random(), .16))
    };

    const hall = ctx.createConvolver();
    const roomRate = ctx.sampleRate;
    const tail = ctx.createBuffer(2, Math.round(roomRate * .75), roomRate);
    for (let side = 0; side < 2; side++) {
      const data = tail.getChannelData(side);
      let reflection = 0;
      for (let i = 0; i < data.length; i++) {
        reflection += (.48 * rate / roomRate) * (noise() - reflection);
        if (i > roomRate * .018) data[i] = reflection * .017 * Math.exp(-7.8 * i / roomRate);
      }
    }
    hall.normalize = false;
    hall.buffer = tail;
    this.gate = ctx.createGain();
    this.gate.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 5;
    this.gate.connect(limiter).connect(ctx.destination);
    hall.connect(this.gate);
    this.places = Array.from({length: 9}, (_, i) => {
      const node = ctx.createStereoPanner();
      node.pan.value = (i - 4) * .21;
      node.connect(this.gate);
      node.connect(hall);
      return node;
    });

    // Out-of-phase loops with the end of each footfall wrapped through the seam.
    // The cost of the far field stays fixed as the workforce grows.
    this.crowd = [-1, 1].map(side => {
      const length = side < 0 ? 7.61 : 8.93;
      const loop = ctx.createBufferSource();
      loop.buffer = sample(data => {
        for (let n = 0; n < length * 62; n++) {
          const bank = random() < .21 ? this.sounds.wipe : this.sounds.step;
          const src = bank[Math.floor(random() * bank.length)].getChannelData(0);
          const start = Math.floor(random() * data.length);
          const stress = (.62 + .28 * Math.sin(34 * Math.PI * start / data.length)) * (.2 + random());
          let filtered = 0;
          for (let i = 0; i < src.length; i++) {
            filtered += .23 * (src[i] - filtered);
            data[(start + i) % data.length] += filtered * stress;
          }
        }
      }, length, .28);
      loop.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      loop.connect(gain).connect(this.places[4 + side * 3]);
      loop.start();
      return {loop, gain};
    });
    this.next = {step: 0, wipe: 0};
  }

  update(count, pace, zoom) {
    this.count = count;
    this.pace = pace;
    this.zoom = zoom;
    if (this.enabled && this.gate) this.mix();
  }

  mix() {
    const now = this.ctx.currentTime;
    const playing = this.enabled && this.count > 0;
    if (playing !== this.playing) {
      this.playing = playing;
      const level = this.gate.gain;
      level.cancelScheduledValues(now);
      level.setValueAtTime(level.value, now);
      level.linearRampToValueAtTime(playing ? 1 : 0, now + .085);
      if (!playing) {
        for (const {gain} of this.crowd) gain.gain.setTargetAtTime(0, now, .02);
        this.lastBed = 0;
      }
    }
    if (!playing) return;
    const mass = Math.min(1, Math.max(0, Math.log(this.count / 4) / 6.4));
    const bed = mass * (1 - .48 * this.zoom);
    if (this.lastPace === this.pace && Math.abs(bed - this.lastBed) < .01) return;
    this.lastPace = this.pace;
    this.lastBed = bed;
    for (const {loop, gain} of this.crowd) {
      gain.gain.setTargetAtTime(bed, now, .24);
      loop.playbackRate.setTargetAtTime(this.pace === 1 ? 1 : 1.17, now, .22);
    }
  }

  impact(kind, pan, volume) {
    if (!this.playing || volume < .02) return;
    const now = this.ctx.currentTime;
    if (now < this.next[kind]) return;
    this.next[kind] = now + (kind === 'step' ? .052 : .17) * (.7 + .7 * Math.random()) / Math.sqrt(this.pace);
    const bank = this.sounds[kind];
    const voice = this.ctx.createBufferSource();
    voice.buffer = bank[Math.floor(Math.random() * bank.length)];
    voice.playbackRate.value = (.88 + .23 * Math.random()) * (this.pace > 1 ? 1.2 : 1);
    const gain = this.ctx.createGain();
    const distance = 1 / Math.sqrt(1 + Math.min(12, this.count - 1) * (.48 - .22 * this.zoom));
    gain.gain.value = volume * distance;
    voice.connect(gain).connect(this.places[4 + Math.round(4 * pan)]);
    voice.start();
  }
}
