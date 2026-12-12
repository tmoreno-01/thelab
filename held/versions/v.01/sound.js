// A touch excites three bands of the same noise: cloth, chest and a higher resonance.
// No running sound source. The room goes quiet when the last impression fades.
class ContactSound {
  async enable() {
    clearTimeout(this.sleep);
    if (!this.context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error('Web Audio unavailable');
      this.setup(new Audio());
    }
    const c = this.context;
    this.active = true;
    this.volume.gain.setTargetAtTime(1, c.currentTime, .05);
    await c.resume();
  }

  disable() {
    if (!this.active) return;
    this.active = false;
    const c = this.context;
    this.volume.gain.setTargetAtTime(0, c.currentTime, .035);
    this.sleep = setTimeout(() => c.suspend(), 240);
  }

  setup(c) {
    this.context = c;
    this.next = 0;
    this.volume = c.createGain();
    this.volume.gain.value = 0;
    this.volume.connect(c.destination);

    // Damped noise for the contacts and a diffuse, receding stereo reflection.
    const noise = (channels, seconds, decay) => {
      const buffer = c.createBuffer(channels, Math.ceil(c.sampleRate * seconds), c.sampleRate);
      const smoothing = 1 - Math.exp(-2 * Math.PI * 650 / c.sampleRate);
      for (let k = 0; k < channels; k++) {
        const channel = buffer.getChannelData(k);
        let v = 0;
        for (let i = 0; i < channel.length; i++) {
          v += smoothing * (Math.random() * 2 - 1 - v);
          channel[i] = v * (decay ? (1 - i / channel.length) ** 4 : 1);
        }
      }
      return buffer;
    };
    this.fibre = noise(1, 5, false);
    const room = c.createConvolver();
    room.buffer = noise(2, 2.6, true);
    const wet = c.createGain();
    wet.gain.value = .48;
    this.bus = c.createGain();
    this.bus.gain.value = Math.sqrt(c.sampleRate / 48000);
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -18;
    limit.knee.value = 12;
    limit.ratio.value = 5;
    this.bus.connect(room).connect(wet).connect(limit);
    this.bus.connect(limit).connect(this.volume);
  }

  pulse(scene, x, strength) {
    if (!this.active || !(strength > 0)) return;
    const c = this.context;
    const t = c.currentTime;
    if (t < this.next) return; // Merge near-simultaneous impacts in crowds.
    this.next = t + .12;

    // Body frequency, attack, release, friction centre.
    const [hz, rise, fall, air] = ({
      embrace: [65, .34, 2.4, 530],
      surge: [73, .13, 1.6, 780],
      lift: [87, .47, 2.8, 430],
      struggle: [69, .04, .85, 1120],
      dance: [55, .07, 1.1, 840],
      giant: [49, .51, 3.2, 390],
      alone: [98, .22, 2.2, 690]
    })[scene];
    const pressure = Math.sqrt(Math.min(1, strength));
    const pitch = hz * (.97 + Math.random() * .06);
    const release = fall * (.75 + Math.random() * .35);
    const source = c.createBufferSource();
    source.buffer = this.fibre;
    const pan = c.createStereoPanner();
    pan.pan.value = 1.25 * (Math.max(0, Math.min(1, x)) - .5);
    pan.connect(this.bus);

    const band = (frequency, q, level, attack, tail, drift) => {
      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = q;
      filter.frequency.setValueAtTime(frequency, t);
      filter.frequency.exponentialRampToValueAtTime(frequency * drift, t + attack + tail);
      const envelope = c.createGain();
      envelope.gain.setValueAtTime(0, t);
      envelope.gain.linearRampToValueAtTime(level * pressure, t + attack);
      envelope.gain.exponentialRampToValueAtTime(.0001, t + attack + tail);
      source.connect(filter).connect(envelope).connect(pan);
    };
    band(pitch, 13, 1.75, rise, release, .94);
    band(pitch * 2.01, 10, .74, rise * .8, release, 1.03);
    band(air * (.8 + Math.random() * .4), 1.1, .19, rise * .55, release * .75, .53);
    source.start(t, Math.random() * .75, rise + release);
  }
}
