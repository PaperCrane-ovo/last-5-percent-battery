import type { SimEvent, SimState } from './types';

/**
 * 6-Set Pure Web Audio API Procedural Synthesizer (zero external audio files):
 *  1. Adaptive Rain: Paul Kellet pink noise + BiquadFilterNode (400Hz tunnel <-> 2800Hz heavy rain)
 *  2. Lo-Fi Rainy-Night Playlist: 4-chord warm electric piano loop; hard gain=0 cutoff on kill
 *  3. Hardware & Process SFX: switch click, swipe-kill slice, 0.8s long-press freeze charge + lock
 *  4. Rogue Raid Dual-Frequency Alarm: piercing alternating 1240Hz/1680Hz bursts
 *  5. Last 1% Weak Current Hum: subtle 50Hz (+100Hz harmonic) electrical sag hum
 *  6. Shutdown Power-Down Sweep: downward capacitor discharge pitch drop (460Hz -> 36Hz)
 */

// Lo-Fi 4-chord progression (Fmaj7 -> Em7 -> Dm7 -> Cmaj7) in Hz
const LOFI_CHORDS: ReadonlyArray<readonly number[]> = [
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [164.81, 196.0, 246.94, 293.66], // Em7
  [146.83, 174.61, 220.0, 261.63], // Dm7
  [130.81, 196.0, 246.94, 329.63], // Cmaj7
];

class AudioSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private unlocked = false;
  private muted = false;

  // 1. Adaptive Rain nodes
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;

  // 2. Lo-Fi Music nodes
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicTimerId: number | null = null;
  private chordIndex = 0;
  private musicEnabled = true;

  // 3. Freeze charge continuous oscillator
  private freezeOscA: OscillatorNode | null = null;
  private freezeOscB: OscillatorNode | null = null;
  private freezeGain: GainNode | null = null;

  // 5. 1% 50Hz hum nodes
  private humGain: GainNode | null = null;
  private humOsc50: OscillatorNode | null = null;
  private humOsc100: OscillatorNode | null = null;

  private lastShutdownPlayed = false;

  public unlock(): boolean {
    if (typeof window === 'undefined') return false;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtx) return false;

    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.setupGraph();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }

      // Confirmation chirp for lock-screen kernel takeover
      this.playUnlockChirp();
      this.unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  public isUnlocked(): boolean {
    return this.unlocked && this.ctx !== null;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(nextMuted ? 0 : 0.85, now, 0.03);
  }

  private setupGraph(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;

    // Master output gain
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.85;
    master.connect(ctx.destination);
    this.masterGain = master;

    // --- 1. Adaptive Rain (Paul Kellet Pink Noise -> Biquad Lowpass) ---
    const sampleRate = ctx.sampleRate;
    const durationSec = 4;
    const bufferSize = sampleRate * durationSec;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = noiseBuffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
      b6 = white * 0.115926;
    }

    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuffer;
    rainSrc.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'lowpass';
    rainFilter.frequency.value = 1400;
    rainFilter.Q.value = 0.7;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.06;

    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(master);
    rainSrc.start();

    this.rainSource = rainSrc;
    this.rainFilter = rainFilter;
    this.rainGain = rainGain;

    // --- 2. Lo-Fi Electric Piano Channel ---
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 1150;
    musicFilter.Q.value = 0.6;

    const musicGain = ctx.createGain();
    musicGain.gain.value = 0.14;

    musicFilter.connect(musicGain);
    musicGain.connect(master);

    this.musicFilter = musicFilter;
    this.musicGain = musicGain;
    this.startLofiLoop();

    // --- 5. Last 1% 50Hz Weak Current Hum ---
    const humGain = ctx.createGain();
    humGain.gain.value = 0;

    const osc50 = ctx.createOscillator();
    osc50.type = 'sine';
    osc50.frequency.value = 50;

    const osc100 = ctx.createOscillator();
    osc100.type = 'triangle';
    osc100.frequency.value = 100;
    const harmonicGain = ctx.createGain();
    harmonicGain.gain.value = 0.28;

    osc50.connect(humGain);
    osc100.connect(harmonicGain);
    harmonicGain.connect(humGain);
    humGain.connect(master);

    osc50.start();
    osc100.start();

    this.humGain = humGain;
    this.humOsc50 = osc50;
    this.humOsc100 = osc100;
  }

  private startLofiLoop(): void {
    if (this.musicTimerId !== null) return;
    // Play first chord shortly after unlock
    this.playNextLofiChord();
    this.musicTimerId = window.setInterval(() => {
      this.playNextLofiChord();
    }, 2200);
  }

  private playNextLofiChord(): void {
    if (!this.ctx || !this.musicFilter || !this.musicEnabled) return;
    if (this.ctx.state !== 'running') return;

    const chord = LOFI_CHORDS[this.chordIndex % LOFI_CHORDS.length];
    this.chordIndex += 1;

    const now = this.ctx.currentTime;
    chord.forEach((freq, idx) => {
      if (!this.ctx || !this.musicFilter) return;
      // Gentle arpeggiated Rhodes strum
      const start = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const noteGain = this.ctx.createGain();

      osc.type = idx === 0 ? 'triangle' : 'sine';
      // Subtle Lo-Fi warm detune
      osc.frequency.setValueAtTime(freq, start);
      osc.detune.setValueAtTime((idx - 1.5) * 4.5, start);

      noteGain.gain.setValueAtTime(0.0001, start);
      noteGain.gain.linearRampToValueAtTime(0.18 / chord.length, start + 0.05);
      noteGain.gain.exponentialRampToValueAtTime(0.0008, start + 2.05);

      osc.connect(noteGain);
      noteGain.connect(this.musicFilter);

      osc.start(start);
      osc.stop(start + 2.1);
    });
  }

  /** Instantaneous hard gain=0 cutoff when music process is killed */
  public cutMusicHard(): void {
    this.musicEnabled = false;
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(0, now);
  }

  /** Restores music & resets shutdown latch when restarting a run */
  public resetForRun(musicAlive: boolean): void {
    this.lastShutdownPlayed = false;
    this.musicEnabled = musicAlive;
    this.stopFreezeCharge(false);
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(musicAlive ? 0.14 : 0, now);
  }

  /**
   * Synchronizes continuous ambient layers (adaptive rain, Lo-Fi hard cut, 1% 50Hz hum)
   * and triggers one-shot event SFX from the latest simulation tick.
   */
  public syncWithSim(sim: SimState): void {
    if (!this.ctx || !this.unlocked) return;
    const now = this.ctx.currentTime;

    // 1. Adaptive Rain Filter: 400Hz muffled inside subway tunnel <-> 2800Hz heavy storm outside
    if (this.rainFilter && this.rainGain) {
      const targetFreq = sim.inTunnel ? 400 : 950 + sim.rainIntensity * 1950;
      const targetGain = sim.inTunnel ? 0.045 : 0.045 + sim.rainIntensity * 0.095;
      this.rainFilter.frequency.setTargetAtTime(targetFreq, now, 0.35);
      this.rainGain.gain.setTargetAtTime(targetGain, now, 0.35);
    }

    // 2. Lo-Fi Playlist sync (hard cut on music process removal or game over)
    const musicAlive = !sim.isGameOver && sim.processes.some((p) => p.type === 'music');
    if (!musicAlive && this.musicEnabled) {
      this.cutMusicHard();
    } else if (musicAlive && !this.musicEnabled && this.musicGain) {
      this.musicEnabled = true;
      this.musicGain.gain.setTargetAtTime(0.14, now, 0.12);
    }

    // 5. 50Hz Weak Current Hum at <= 1% battery (stays tense during Act 5 choice!)
    if (this.humGain) {
      const humTarget =
        !sim.isGameOver && (sim.displayPercent <= 1 || sim.act === 5) ? 0.036 : 0;
      this.humGain.gain.setTargetAtTime(humTarget, now, 0.2);
    }

    // Process one-shot simulation events emitted this tick
    for (const ev of sim.lastEvents) {
      this.handleSimEvent(ev);
    }

    if (sim.isGameOver && !this.lastShutdownPlayed) {
      this.lastShutdownPlayed = true;
      this.playShutdown();
    }
  }

  private handleSimEvent(ev: SimEvent): void {
    switch (ev.type) {
      case 'music_cut':
        this.cutMusicHard();
        break;
      case 'rogue_spawn':
      case 'rogue_revive':
        this.playRogueAlarm(ev.detail === 'short_video');
        break;
      case 'cold_start':
      case 'takeover':
        this.playColdStartSpike();
        break;
      case 'boss_msg':
        this.playBossNotify();
        break;
      case 'task_complete':
        this.playTaskComplete();
        break;
      case 'puddle_trip':
        this.playPuddleSplash();
        break;
      case 'act5_choice':
        this.playRogueAlarm(false);
        break;
      case 'ending_triggered':
        if (ev.detail === 'C') {
          this.playTaskComplete();
        }
        break;
      case 'shutdown':
        if (!this.lastShutdownPlayed) {
          this.lastShutdownPlayed = true;
          this.playShutdown();
        }
        break;
      default:
        break;
    }
  }

  private playUnlockChirp(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.1);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /** Hardware toggle tactile switch click */
  public playToggleClick(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1120, now);
      osc.frequency.exponentialRampToValueAtTime(290, now + 0.028);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.036);
    } catch {
      // no-op
    }
  }

  /** Crisp swipe-to-kill cut SFX */
  public playProcessKill(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(72, now + 0.095);
      gain.gain.setValueAtTime(0.085, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.11);
    } catch {
      // no-op
    }
  }

  /** 0.8s long-press freeze charging hum */
  public startFreezeCharge(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    this.stopFreezeCharge(false);
    try {
      const now = this.ctx.currentTime;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.07, now + 0.06);

      const oscA = this.ctx.createOscillator();
      oscA.type = 'sine';
      oscA.frequency.setValueAtTime(220, now);

      const oscB = this.ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.setValueAtTime(330, now);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(this.masterGain);

      oscA.start(now);
      oscB.start(now);

      this.freezeOscA = oscA;
      this.freezeOscB = oscB;
      this.freezeGain = gain;
    } catch {
      // no-op
    }
  }

  public updateFreezeCharge(ratio: number): void {
    if (!this.ctx || !this.freezeOscA || !this.freezeOscB) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    const now = this.ctx.currentTime;
    this.freezeOscA.frequency.setTargetAtTime(220 + clamped * 620, now, 0.03);
    this.freezeOscB.frequency.setTargetAtTime(330 + clamped * 930, now, 0.03);
  }

  public stopFreezeCharge(completed: boolean): void {
    if (this.ctx && this.freezeGain) {
      const now = this.ctx.currentTime;
      try {
        this.freezeGain.gain.cancelScheduledValues(now);
        this.freezeGain.gain.setTargetAtTime(0.0001, now, 0.02);
        this.freezeOscA?.stop(now + 0.06);
        this.freezeOscB?.stop(now + 0.06);
      } catch {
        // ignore
      }
    }
    this.freezeOscA = null;
    this.freezeOscB = null;
    this.freezeGain = null;

    if (completed) {
      this.playFreezeLockChime();
    }
  }

  private playFreezeLockChime(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [880, 1318.5, 1760].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.025);
      g.gain.setValueAtTime(0.06, now + i * 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28 + i * 0.025);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.025);
      osc.stop(now + 0.32 + i * 0.025);
    });
  }

  /** Piercing dual-frequency alarm on rogue raid */
  public playRogueAlarm(stealth = false): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (stealth) {
      // Short subtle low ping for stealth short_video sneak-in
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.12);
      g.gain.setValueAtTime(0.035, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.15);
      return;
    }

    // 3 rapid alternating dual-tone intrusion bursts
    const freqs = [1240, 1680, 1240, 1680];
    freqs.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.085;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.048, start);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.08);
    });
  }

  private playColdStartSpike(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.28);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  private playBossNotify(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [784, 1046.5].forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.09;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.075, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  private playTaskComplete(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.08;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  private playPuddleSplash(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.22);
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  /** Downward power-off current sweep on 0% shutdown */
  public playShutdown(): void {
    this.cutMusicHard();
    this.stopFreezeCharge(false);
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.humGain) {
      this.humGain.gain.cancelScheduledValues(now);
      this.humGain.gain.setValueAtTime(0, now);
    }

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(460, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.85);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + 0.85);

    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + 0.92);
  }

  public dispose(): void {
    if (this.musicTimerId !== null) {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
    try {
      this.rainSource?.stop();
      this.humOsc50?.stop();
      this.humOsc100?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}

export const audioSynth = new AudioSynth();
