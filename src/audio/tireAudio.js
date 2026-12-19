export class TireAudioEngine {
  constructor() {
    this.ctx = null;
    this.noiseGain = null;
    this.whistleGain = null;
    this.whistleOsc = null;
    this.filter = null;
    this.ready = false;
  }

  unlock() {
    if (this.ready) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.08;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 1.4;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0;

    const whistleOsc = ctx.createOscillator();
    whistleOsc.type = 'triangle';
    whistleOsc.frequency.value = 1450;

    const whistleGain = ctx.createGain();
    whistleGain.gain.value = 0;

    noise.connect(filter).connect(noiseGain).connect(ctx.destination);
    whistleOsc.connect(whistleGain).connect(ctx.destination);

    noise.start();
    whistleOsc.start();

    this.ctx = ctx;
    this.filter = filter;
    this.noiseGain = noiseGain;
    this.whistleOsc = whistleOsc;
    this.whistleGain = whistleGain;
    this.ready = true;
  }

  update(lateralSlip, surface) {
    if (!this.ready || !this.ctx) return;
    const now = this.ctx.currentTime;
    const normSlip = Math.min(1, Math.max(0, (lateralSlip - 0.8) / 8));
    const whistleAmt = lateralSlip > surface.squealThreshold
      ? Math.min(0.12, (lateralSlip - surface.squealThreshold) * 0.025)
      : 0;

    this.filter.frequency.setTargetAtTime(surface.scrubMix > 0.5 ? 650 + normSlip * 700 : 1200 + normSlip * 900, now, 0.05);
    this.noiseGain.gain.setTargetAtTime(normSlip * surface.scrubMix * 0.35, now, 0.05);
    this.whistleOsc.frequency.setTargetAtTime(1350 + normSlip * 550, now, 0.05);
    this.whistleGain.gain.setTargetAtTime(whistleAmt, now, 0.05);
  }
}
