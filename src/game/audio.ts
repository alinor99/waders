export class SoundFX {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastHissAt = 0;
  private lastDigAt = 0;

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    volume = 0.12
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  private noise(duration: number, filterFreq: number, volume = 0.1, bandpass = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = bandpass ? 'bandpass' : 'lowpass';
    filter.frequency.value = filterFreq;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  assignSkill(): void {
    this.tone(420, 660, 0.08, 'triangle', 0.11);
  }

  dig(): void {
    const now = performance.now();
    if (now - this.lastDigAt < 110) return;
    this.lastDigAt = now;
    this.noise(0.06, 650, 0.06, true);
  }

  buildBrick(lowWarning = false): void {
    this.tone(lowWarning ? 740 : 320, lowWarning ? 820 : 280, 0.055, 'square', 0.06);
  }

  steelClink(): void {
    this.tone(1180, 920, 0.09, 'square', 0.09);
  }

  explosion(): void {
    this.noise(0.32, 340, 0.22);
    this.tone(120, 32, 0.28, 'sawtooth', 0.16);
  }

  ziplineAnchor(): void {
    this.tone(540, 980, 0.11, 'sawtooth', 0.09);
  }

  lavaHiss(): void {
    const now = performance.now();
    if (now - this.lastHissAt < 160) return;
    this.lastHissAt = now;
    this.noise(0.11, 2400, 0.06, true);
  }

  switchUnlock(): void {
    this.tone(523, 523, 0.09, 'triangle', 0.12);
    setTimeout(() => this.tone(659, 659, 0.09, 'triangle', 0.12), 75);
    setTimeout(() => this.tone(784, 1046, 0.18, 'triangle', 0.13), 150);
  }

  unitSaved(): void {
    this.tone(587, 880, 0.12, 'sine', 0.1);
  }

  splat(): void {
    this.tone(210, 75, 0.14, 'sawtooth', 0.11);
  }

  rewind(): void {
    this.tone(620, 340, 0.12, 'sine', 0.1);
  }

  win(): void {
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, idx) => {
      setTimeout(() => this.tone(f, f * 1.02, 0.18, 'triangle', 0.13), idx * 110);
    });
  }

  lose(): void {
    const notes = [392, 349, 311, 261];
    notes.forEach((f, idx) => {
      setTimeout(() => this.tone(f, f * 0.96, 0.2, 'sawtooth', 0.1), idx * 130);
    });
  }
}
