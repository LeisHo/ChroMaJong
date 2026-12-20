import { isSoundOn, type SoundKey } from '../devpanel/soundSettings.ts';

class TabletopAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noise: AudioBuffer | null = null;

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private getContext(key?: SoundKey): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (key && !isSoundOn(key)) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(ctx: AudioContext, t: number, freq: number, dur: number, vol: number, type: OscillatorType = 'sine', endFreq?: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** A mahjong tile on a table: a short burst of filtered noise plus a low knock. */
  private tile(ctx: AudioContext, t: number, opts: { freq?: number; vol?: number; decay?: number; knock?: number } = {}): void {
    const { freq = 2200, vol = 0.35, decay = 0.05, knock = 170 } = opts;
    if (!this.noise) {
      const len = Math.floor(ctx.sampleRate * 0.12);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    src.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    src.start(t);
    src.stop(t + decay + 0.02);
    this.tone(ctx, t, knock * 1.6, decay * 1.2, vol * 0.55, 'sine', knock);
  }

  private seq(ctx: AudioContext, t: number, notes: number[], gap: number, dur: number, vol: number, type: OscillatorType = 'sine'): void {
    notes.forEach((f, i) => this.tone(ctx, t + i * gap, f, dur, vol, type));
  }

  // ----- existing sounds -----
  /** Selecting, rearranging and sorting tiles in your own hand. */
  public playTileClack(pitchMultiplier = 1): void {
    const ctx = this.getContext('TileHandle');
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520 * pitchMultiplier, now);
    osc.frequency.exponentialRampToValueAtTime(140 * pitchMultiplier, now + 0.055);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  /** You have a claim available on the current discard. */
  public playClaimAlert(): void {
    const ctx = this.getContext('ClaimChance');
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25].forEach((freq, idx) => this.tone(ctx, now + idx * 0.07, freq, 0.18, 0.1));
  }

  /** You win. */
  public playWinChord(): void {
    const ctx = this.getContext('Win');
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => this.tone(ctx, now + idx * 0.06, freq, 0.48, 0.11, 'triangle'));
  }

  // ----- game event sounds -----
  public playOtherWin(onMyDiscard: boolean): void {
    const ctx = this.getContext(onMyDiscard ? 'OtherWinMyDiscard' : 'OtherWin');
    if (!ctx) return;
    const t = ctx.currentTime;
    this.seq(ctx, t, [659.25, 587.33, 493.88], 0.14, 0.4, 0.1, 'triangle');
    if (onMyDiscard) {
      this.tile(ctx, t + 0.5, { freq: 900, vol: 0.4, decay: 0.09, knock: 110 });
      this.tone(ctx, t + 0.5, 130, 0.5, 0.14, 'sine', 80);
    }
  }

  public playClaim(set: boolean, mine: boolean): void {
    const ctx = this.getContext(mine ? (set ? 'MyTileClaimedSet' : 'MyTileClaimed') : set ? 'ClaimSet' : 'Claim');
    if (!ctx) return;
    const t = ctx.currentTime;
    if (!mine) {
      this.tile(ctx, t, { freq: 2600, vol: 0.3, decay: 0.04 });
      this.tile(ctx, t + 0.07, { freq: 2000, vol: 0.34, decay: 0.05 });
      this.tone(ctx, t + 0.14, 880, 0.22, 0.09);
      if (set) {
        this.tile(ctx, t + 0.17, { freq: 1700, vol: 0.34, decay: 0.05 });
        this.seq(ctx, t + 0.24, [1108.7, 1318.5], 0.08, 0.3, 0.08);
      }
    } else {
      // Lower and softer: it was your tile.
      this.tile(ctx, t, { freq: 1400, vol: 0.34, decay: 0.07, knock: 130 });
      this.seq(ctx, t + 0.08, [440, 349.23], 0.12, 0.28, 0.09, 'triangle');
      if (set) {
        this.tile(ctx, t + 0.2, { freq: 1200, vol: 0.34, decay: 0.07, knock: 120 });
        this.tone(ctx, t + 0.34, 261.63, 0.4, 0.1, 'triangle');
      }
    }
  }

  public playCountdown(secondsLeft: number): void {
    const ctx = this.getContext('Countdown');
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, secondsLeft <= 1 ? 1320 : 990, secondsLeft <= 1 ? 0.16 : 0.08, 0.12, 'square');
  }

  public playAllSpecials(): void {
    const ctx = this.getContext('AllSpecials');
    if (!ctx) return;
    const t = ctx.currentTime;
    this.seq(ctx, t, [392, 523.25, 659.25, 783.99, 1046.5, 1318.5], 0.09, 0.7, 0.11, 'triangle');
    this.tone(ctx, t + 0.6, 196, 1.0, 0.1, 'sine');
  }

  public playClover(): void {
    const ctx = this.getContext('Clover');
    if (!ctx) return;
    const t = ctx.currentTime;
    this.seq(ctx, t, [1174.7, 1568, 1976, 2349.3], 0.065, 0.3, 0.07, 'sine');
  }

  /** Shuffling the wall: many tiles clacking against each other. */
  public playRoundStart(): void {
    const ctx = this.getContext('RoundStart');
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 26; i++) {
      this.tile(ctx, t + i * 0.045 + Math.random() * 0.035, {
        freq: 1500 + Math.random() * 1800,
        vol: 0.12 + Math.random() * 0.14,
        decay: 0.03 + Math.random() * 0.03,
        knock: 130 + Math.random() * 90,
      });
    }
    this.tile(ctx, t + 1.35, { freq: 1800, vol: 0.3, decay: 0.06 });
  }

  public playDraw(): void {
    const ctx = this.getContext('Draw');
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tile(ctx, t, { freq: 2800, vol: 0.2, decay: 0.035, knock: 200 });
  }

  public playDiscard(): void {
    const ctx = this.getContext('Discard');
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tile(ctx, t, { freq: 1500, vol: 0.5, decay: 0.07, knock: 120 });
  }
}

export const soundFX = new TabletopAudio();
