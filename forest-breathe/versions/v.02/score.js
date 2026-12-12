// All sound is made here. The suspended context keeps its place between breaths.
const random = (lo, hi) => lo + Math.random() * (hi - lo);
const root = 73.416; // D2

function sway(ctx, param, hz, depth) {
  const wave = ctx.createOscillator();
  const gain = ctx.createGain();
  wave.frequency.value = hz;
  gain.gain.value = depth;
  wave.connect(gain).connect(param);
  wave.start();
}

export class Score {
  async start() {
    clearTimeout(this.sleep);
    if (!this.ctx) this.build();
    this.active = true;
    this.output.gain.setTargetAtTime(0.94, this.ctx.currentTime, 0.44);
    await this.ctx.resume();
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.output.gain.setTargetAtTime(0, this.ctx.currentTime, 0.085);
    this.sleep = setTimeout(() => {
      if (!this.active) this.ctx.suspend();
    }, 760);
  }

  build() {
    const c = this.ctx = new AudioContext();
    this.next = 0;
    this.output = c.createGain();
    this.output.gain.value = 0;
    this.output.connect(c.destination);
    this.grove = c.createGain();
    this.grove.connect(this.output);

    // Diffuse stereo reflections with a short gap before the first return.
    const walls = c.createConvolver();
    const impulse = c.createBuffer(2, Math.floor(c.sampleRate * 2.6), c.sampleRate);
    for (let side = 0; side < 2; side++) {
      const samples = impulse.getChannelData(side);
      let air = 0;
      for (let i = Math.floor(0.048 * c.sampleRate); i < samples.length; i++) {
        air = 0.74 * air + random(-1, 1);
        samples[i] = air * (1 - i / samples.length) ** 4;
      }
    }
    walls.buffer = impulse;
    const wet = c.createGain();
    wet.gain.value = 0.82;
    this.grove.connect(walls).connect(wet).connect(this.output);

    // Slightly detuned bowed partials swell on independent clocks.
    const bow = c.createPeriodicWave(new Float32Array(9),
      new Float32Array([0, 1, 0.36, 0.17, 0.08, 0.052, 0.027, 0.011, 0.008]));
    for (const [ratio, level, rate] of [[1, .051, .081], [1.5, .032, .063], [2.25, .022, .037], [4, .011, .049]]) {
      for (const side of [-1, 1]) {
        const tone = c.createOscillator();
        const gain = c.createGain();
        const pan = c.createStereoPanner();
        tone.setPeriodicWave(bow);
        tone.frequency.value = root * ratio;
        tone.detune.value = side * random(1.5, 4);
        sway(c, tone.detune, random(.09, .26), 1.7);
        gain.gain.value = level;
        sway(c, gain.gain, rate + side * .003, level * .79);
        pan.pan.value = side * .56;
        tone.connect(gain).connect(pan).connect(this.grove);
        tone.start();
      }
    }

    // Wind through the leaves. Two drifting bands share a buffer but run out of phase.
    const noise = c.createBuffer(1, c.sampleRate * 5, c.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = random(-1, 1);
    for (const side of [-1, 1]) {
      const wind = c.createBufferSource();
      const filter = c.createBiquadFilter();
      const level = c.createGain();
      const pan = c.createStereoPanner();
      wind.buffer = noise;
      wind.loop = true;
      wind.playbackRate.value = 0.88 + side * 0.06;
      filter.type = 'bandpass';
      filter.frequency.value = 1050;
      filter.Q.value = .74;
      sway(c, filter.frequency, .057 + side * .012, 680);
      level.gain.value = .029;
      sway(c, level.gain, .095 - side * .008, .018);
      pan.pan.value = side * .8;
      wind.connect(filter).connect(level).connect(pan).connect(this.output);
      wind.start();
    }
  }

  signal(x, strength, green) {
    if (!this.active || this.ctx.currentTime < this.next) return;
    const c = this.ctx;
    const time = c.currentTime + .015;
    this.next = time + .35;
    const pan = c.createStereoPanner();
    pan.pan.value = (x - .5) * 1.6;
    pan.connect(this.grove);
    const pitch = root * [3, 4, 4.5, 5, 6, 8][Math.min(5,Math.floor(green*6))];
    const ring = (ratio, delay, rise, decay, level) => {
      const tone = c.createOscillator();
      const gain = c.createGain();
      const t = time + delay;
      tone.frequency.value = pitch * ratio;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(level * (.38 + .62 * strength), t + rise);
      gain.gain.exponentialRampToValueAtTime(.00001, t + rise + decay);
      tone.connect(gain).connect(pan);
      tone.start(t);
      tone.stop(t + rise + decay);
    };
    ring(1, 0, .039, 4.7, .062);
    ring(2.007, .018, .043, 3.2, .032);
    ring(2.028, .042, .086, 2.9, .018);
    ring(3.97, 0, .002, .38, .022);
    for (let n = 0; n < 3; n++) {
      ring(random(3, 6.2), random(.02, .53), .001, .059, random(.004, .016));
    }
    // A quiet answering harmonic shakes loose from some notes.
    if (Math.random() < .6) {
      const delay = random(.26, .71);
      ring(3, delay, .11, 3.4, .023);
      ring(3.025, delay, .16, 2.8, .016);
    }
  }
}
