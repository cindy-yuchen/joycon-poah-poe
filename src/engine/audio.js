/**
 * Procedural Web Audio synthesizer for authentic temple acoustics:
 *  - Hardwood Jiaobei (红木筊杯) clack & bouncing rattles
 *  - Auspicious bronze temple bell (圣杯)
 *  - Playful woodblock double-knock (笑杯)
 *  - Deep resonant temple gong (阴杯)
 */
export class TempleAudio {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Crisp lacquered rosewood clack sound when moon blocks bounce on altar.
   */
  playWoodClack(intensity = 0.75, pitchShift = 1.0) {
    const ctx = this._ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    const gainScale = Math.max(0.12, Math.min(1.0, intensity));

    // 1. Short wooden cavity resonance partials
    const freqs = [590 * pitchShift, 1140 * pitchShift, 2080 * pitchShift];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f * 1.08, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.94, now + 0.055);

      const amp = (idx === 0 ? 0.34 : idx === 1 ? 0.22 : 0.1) * gainScale;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + (idx === 0 ? 0.095 : 0.055));

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    });

    // 2. Crisp impact transient burst (filtered noise)
    const bufferSize = Math.floor(ctx.sampleRate * 0.03);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1650 * pitchShift;
    filter.Q.value = 2.6;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.45 * gainScale, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
  }

  /**
   * Ceremonial chime tailored to the divination verdict.
   */
  playVerdict(type) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (type === 'sheng' || type === 'li') {
      // Bright auspicious pentatonic bronze temple chime (C5, G5, D6)
      const notes = type === 'li' ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 783.99, 1174.66];
      notes.forEach((freq, idx) => {
        const t = now + idx * 0.075;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(freq * 2.01, t);

        const overGain = ctx.createGain();
        overGain.gain.setValueAtTime(0.06, t);
        overGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.6);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.18 / (idx * 0.35 + 1), t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0005, t + 1.9);

        osc.connect(gain);
        overtone.connect(overGain);
        overGain.connect(gain);
        gain.connect(ctx.destination);

        osc.start(t);
        overtone.start(t);
        osc.stop(t + 2.0);
        overtone.stop(t + 2.0);
      });
    } else if (type === 'xiao') {
      // Playful temple wooden fish (木鱼) double knock
      this.playWoodClack(0.75, 1.25);
      setTimeout(() => this.playWoodClack(0.65, 1.48), 145);
    } else {
      // Deep resonant bronze bell / gong for 阴杯
      const baseFreq = 146.83; // D3
      [1, 1.5, 2.38].forEach((ratio, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(baseFreq * ratio, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * ratio * 0.985, now + 1.8);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(idx === 0 ? 0.24 : 0.08, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0006, now + 1.8);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 1.9);
      });
    }
  }
}
