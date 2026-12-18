/**
 * Procedural Web Audio API sound engine for Series A Live Input Mode.
 * Zero external audio assets; unlocks cleanly on first user gesture.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private thrusterBuffer: AudioBuffer | null = null;
  private thrusterFilter: BiquadFilterNode | null = null;
  private thrusterGain: GainNode | null = null;
  private _muted = false;

  get muted(): boolean {
    return this._muted;
  }

  set muted(value: boolean) {
    this._muted = value;
    if (value) this.stopThruster();
  }

  toggleMute(): boolean {
    this._muted = !this._muted;
    if (this._muted) this.stopThruster();
    return this._muted;
  }

  private stopThruster(): void {
    if (this.ctx && this.thrusterGain) {
      this.thrusterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.025);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this._muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.05);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.ctx;
  }

  unlock(): void {
    this.ensureContext();
  }

  /**
   * Crisp 18ms optical micro-switch click:
   * high-pass filtered noise burst at 1500Hz * pitchMultiplier + tight 185Hz sine tactile body thud.
   */
  playSwitchClick(pitchMultiplier = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 1. High-pass filtered noise transient (18ms)
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(1500 * pitchMultiplier, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.18, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.02);

    // 2. Tight 185Hz sine tactile body thud
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(185 * pitchMultiplier, now);
    osc.frequency.exponentialRampToValueAtTime(92 * pitchMultiplier, now + 0.018);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.14, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.022);
  }

  /**
   * Face-button-specific optical micro-switch click (A: 1.00, B: 1.09, X: 0.93, Y: 1.17).
   */
  playFaceSwitch(buttonIndex: number): void {
    const pitches = [1.0, 1.09, 0.93, 1.17];
    this.playSwitchClick(pitches[buttonIndex] ?? 1.0);
  }

  /**
   * Sharper, higher-pitched tactile shoulder click (~1.35x) for LB / RB optical bumpers.
   */
  playBumperClick(): void {
    this.playSwitchClick(1.35);
  }

  /**
   * Mechanical metallic trigger stop click:
   * 2400Hz crisp transient at 1.2mm hair-trigger stop; deeper 900Hz click at 8.0mm full travel.
   */
  playTriggerStop(isHairTrigger: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const freq = isHairTrigger ? 2400 : 900;
    const duration = isHairTrigger ? 0.022 : 0.036;

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.42, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isHairTrigger ? 0.16 : 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.005);
  }

  /**
   * Low-end sub-bass resonant thump (65Hz -> 38Hz over 90ms) synchronized with grip vibration.
   */
  playHapticPulse(intensity = 0.8): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const clamped = Math.max(0.1, Math.min(1, intensity));

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(65, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.09);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28 * clamped, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /**
   * Subtle, clean futuristic harmonic sweep (280ms) played when launching Live Input Mode.
   */
  playBootScan(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(320, now);
    osc1.frequency.exponentialRampToValueAtTime(960, now + 0.26);

    const osc2 = ctx.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(480, now);
    osc2.frequency.exponentialRampToValueAtTime(1440, now + 0.28);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.29);
    osc2.stop(now + 0.29);
  }

  /**
   * Continuous filtered-noise pressurized thruster whoosh:
   * band-pass filter sweeps 220Hz -> 980Hz, gain tracks max(lt, rt) via setTargetAtTime.
   */
  updateThruster(intensity: number): void {
    if (this._muted || !this.ctx || this.ctx.state !== "running") {
      this.stopThruster();
      return;
    }

    const clamped = Math.max(0, Math.min(1, intensity));
    if (clamped < 0.015) {
      this.stopThruster();
      return;
    }

    const ctx = this.ctx;
    if (!this.thrusterGain || !this.thrusterFilter) {
      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * 1.5);
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.06 * white) / 1.06;
        data[i] = lastOut * 2.4 + white * 0.35;
      }
      this.thrusterBuffer = buffer;

      const src = ctx.createBufferSource();
      src.buffer = this.thrusterBuffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(220, ctx.currentTime);
      filter.Q.setValueAtTime(1.8, ctx.currentTime);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(ctx.currentTime);

      this.thrusterFilter = filter;
      this.thrusterGain = gain;
    }

    const now = ctx.currentTime;
    const targetFreq = 220 + (980 - 220) * Math.pow(clamped, 0.85);
    const targetGain = 0.095 * clamped;
    this.thrusterFilter.frequency.setTargetAtTime(targetFreq, now, 0.04);
    this.thrusterGain.gain.setTargetAtTime(targetGain, now, 0.04);
  }
}

export const soundEngine = new SoundEngine();
