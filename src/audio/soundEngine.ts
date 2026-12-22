/**
 * Procedural WebAudio synthesizer for Errant Realm.
 * Zero external files — every interaction cue is synthesized on the fly.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private getReadyContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.8);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Slightly warm filtered noise for organic parchment & wood textures.
      data[i] = (last + 0.12 * white) / 1.12;
      last = data[i];
      data[i] *= 2.8;
    }
    this.noiseBuffer = buffer;
  }

  /** Soft wooden tick when ray hovers a card, Garrick, or chest. */
  public playHover(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.04, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Crisp parchment rustle on quest card grab. */
  public playParchmentRustle(): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(2900, now + 0.09);
    bp.frequency.exponentialRampToValueAtTime(1200, now + 0.2);
    bp.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.11);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    src.connect(bp).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.24);
  }

  /** Heavy wax stamp thud on quest accept. */
  public playWaxStamp(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.36, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);

    if (this.noiseBuffer) {
      const click = ctx.createBufferSource();
      click.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 820;
      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.18, now);
      cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      click.connect(lp).connect(cGain).connect(ctx.destination);
      click.start(now);
      click.stop(now + 0.08);
    }
  }

  /** Rapid triple card-shuffle rustle for NEW QUESTS. */
  public playShuffle(): void {
    for (let i = 0; i < 3; i++) {
      setTimeout(() => this.playParchmentRustle(), i * 75);
    }
  }

  /** Arcane hum when proof verdict counts up or treasure chest materializes. */
  public playMagicMaterialize(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [220, 330, 440, 554.37];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      const t = now + idx * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t + 0.45);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  /** Subtle ticking chime during DM confidence score count-up. */
  public playVerdictTick(progress: number): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340 + progress * 380, now);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  /** Wooden hinge creak when opening the treasure chest lid. */
  public playChestCreak(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.linearRampToValueAtTime(164, now + 0.25);
    osc.frequency.linearRampToValueAtTime(132, now + 0.55);

    lfo.frequency.setValueAtTime(26, now);
    lfoGain.gain.setValueAtTime(18, now);
    lfo.connect(lfoGain).connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.value = 460;
    filter.Q.value = 4.2;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);

    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.64);
    lfo.stop(now + 0.64);
  }

  /** Sparkling coin/gold shimmer on loot reveal. */
  public playCoinShimmer(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [1174.66, 1479.98, 1760.0, 2349.32, 2637.02];
    freqs.forEach((f, idx) => {
      const t = now + idx * 0.052;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.55);
    });
  }

  /** Deep tavern war-drum hit + golden fifth horn swell on LEVEL UP. */
  public playLevelUp(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Deep drum
    const drum = ctx.createOscillator();
    const drumGain = ctx.createGain();
    drum.type = 'sine';
    drum.frequency.setValueAtTime(112, now);
    drum.frequency.exponentialRampToValueAtTime(38, now + 0.48);
    drumGain.gain.setValueAtTime(0.0001, now);
    drumGain.gain.linearRampToValueAtTime(0.52, now + 0.014);
    drumGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    drum.connect(drumGain).connect(ctx.destination);
    drum.start(now);
    drum.stop(now + 0.76);

    // Golden brass chord swell
    const chord = [293.66, 440.0, 587.33, 739.99];
    chord.forEach((freq, i) => {
      const t = now + 0.08 + i * 0.055;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200, t);
      lp.frequency.linearRampToValueAtTime(2400, t + 0.35);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.1);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
      osc.connect(lp).connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.2);
    });
  }

  /** Warm low murmur chime when Garrick speaks a rumor. */
  public playRumor(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitches = [196, 220, 174.6];
    pitches.forEach((p, idx) => {
      const t = now + idx * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(p, t);
      osc.frequency.exponentialRampToValueAtTime(p * 0.92, t + 0.075);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.08, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.1);
    });
  }

  /** Celebratory ember-glow chord arpeggio when daily streak bonus triggers. */
  public playStreakBonusChime(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((freq, i) => {
      const t = now + i * 0.068;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.76);
    });
  }

  /** Crisp arcane whoosh when throwing a quest-completion orb at the Golden Slime. */
  public playOrbThrow(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.24);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  /** Gelatinous golden pop when an orb impacts the Golden Slime or splits it. */
  public playSlimeHit(isSplit = false): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isSplit ? 240 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(isSplit ? 620 : 410, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(82, now + (isSplit ? 0.34 : 0.2));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(isSplit ? 0.24 : 0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (isSplit ? 0.36 : 0.22));
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (isSplit ? 0.38 : 0.24));
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }
}
