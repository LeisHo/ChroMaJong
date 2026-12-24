import { isSoundOn, type SoundKey } from '../devpanel/soundSettings.ts';

/**
 * Real recorded tile sounds in public/sounds/ (CC0 Freesound excerpts; sources in public/sounds/LICENSES.txt).
 * They load on first use; until a clip has loaded, the synthesized fallback plays instead.
 */
type Clip =
  | 'shuffle' | 'tile-discard' | 'tile-discard-2'
  | 'tile-draw-1' | 'tile-draw-2' | 'tile-draw-3' | 'tile-draw-4'
  | 'tile-claim-1' | 'tile-claim-2'
  | 'roll-two-dice-1' | 'roll-two-dice-2' | 'roll-two-dice-3'
  | 'dice-roll-1' | 'dice-roll-2' | 'dice-roll-3';

const ALL_CLIPS: Clip[] = [
  'shuffle', 'tile-discard', 'tile-discard-2', 'tile-draw-1', 'tile-draw-2', 'tile-draw-3', 'tile-draw-4', 'tile-claim-1', 'tile-claim-2',
  'roll-two-dice-1', 'roll-two-dice-2', 'roll-two-dice-3', 'dice-roll-1', 'dice-roll-2', 'dice-roll-3',
];
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const drawClip = (): Clip => pick(['tile-draw-1', 'tile-draw-2', 'tile-draw-3', 'tile-draw-4'] as Clip[]);

class TabletopAudio {
  private clips: Partial<Record<Clip, AudioBuffer>> = {};
  private loading = new Set<Clip>();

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

  private loadClip(ctx: AudioContext, name: Clip): void {
    if (this.clips[name] || this.loading.has(name)) return;
    this.loading.add(name);
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    fetch(`${base}sounds/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => {
        this.clips[name] = buf;
      })
      .catch(() => {})
      .finally(() => this.loading.delete(name));
  }

  /** Plays a recorded clip; returns false (so the caller can use the synthesized fallback) when it has not loaded. */
  private clip(ctx: AudioContext, name: Clip, t: number, vol = 1, rate = 1): boolean {
    const buf = this.clips[name];
    if (!buf) {
      this.loadClip(ctx, name);
      return false;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(g);
    g.connect(ctx.destination);
    src.start(t);
    return true;
  }

  /** Start fetching the recordings (call once the first sound is about to be needed). */
  public preload(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    ALL_CLIPS.forEach((c) => this.loadClip(ctx, c));
  }

  private noiseBuf(ctx: AudioContext): AudioBuffer {
    if (!this.noise) {
      const len = Math.floor(ctx.sampleRate * 0.5);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    return this.noise;
  }

  /**
   * One mahjong tile hitting a table, built from synthesized layers (no recorded samples):
   * a very short bright click, a few damped inharmonic resonances (the hard resin/bone body of the tile),
   * and a low dull thud from the table. `size` scales loudness and the weight of the thud.
   */
  private tile(ctx: AudioContext, t: number, opts: { pitch?: number; vol?: number; size?: number } = {}): void {
    const { pitch = 1, vol = 0.5, size = 1 } = opts;
    const out = ctx.createGain();
    out.gain.value = vol;
    out.connect(ctx.destination);
    // 1. Click: ~4 ms of high-passed noise.
    const click = ctx.createBufferSource();
    click.buffer = this.noiseBuf(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500 * pitch;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(1, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.006);
    click.connect(hp);
    hp.connect(cg);
    cg.connect(out);
    click.start(t, Math.random() * 0.3);
    click.stop(t + 0.01);
    // 2. Body: damped resonances, slightly random so no two tiles sound the same.
    [[1650, 0.55, 0.035], [2780, 0.4, 0.028], [4300, 0.28, 0.02], [6100, 0.12, 0.012]].forEach(([f, a, d]) => {
      const fr = f * pitch * (0.96 + Math.random() * 0.08);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = fr;
      g.gain.setValueAtTime(a, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + d * (0.8 + 0.4 * size));
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + d * 1.5 + 0.02);
    });
    // 3. Table thud: low band-passed noise plus a quick low sine drop.
    const th = ctx.createBufferSource();
    th.buffer = this.noiseBuf(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.5 * size, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + 0.03 * size);
    th.connect(lp);
    lp.connect(tg);
    tg.connect(out);
    th.start(t, Math.random() * 0.3);
    th.stop(t + 0.12);
    this.tone(ctx, t, 180, 0.06, 0.4 * size, 'sine', 90);
  }

  /** A tile sliding on the table: short band-passed noise sweep. */
  private slide(ctx: AudioContext, t: number, dur: number, vol: number): void {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(1200, t);
    bp.frequency.linearRampToValueAtTime(2600, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    src.start(t, Math.random() * 0.2);
    src.stop(t + dur + 0.02);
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
    if (this.clip(ctx, drawClip(), now, 0.7, pitchMultiplier * (0.95 + Math.random() * 0.1))) return;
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
      this.tile(ctx, t + 0.5, { vol: 0.6, size: 2, pitch: 0.7 });
      this.tone(ctx, t + 0.5, 130, 0.5, 0.14, 'sine', 80);
    }
  }

  public playClaim(set: boolean, mine: boolean): void {
    const ctx = this.getContext(mine ? (set ? 'MyTileClaimedSet' : 'MyTileClaimed') : set ? 'ClaimSet' : 'Claim');
    if (!ctx) return;
    const t = ctx.currentTime;
    const rate = mine ? 0.85 : 1;
    const first = pick(['tile-claim-1', 'tile-claim-2'] as Clip[]);
    if (this.clip(ctx, first, t, mine ? 0.8 : 1, rate)) {
      if (set) this.clip(ctx, first === 'tile-claim-1' ? 'tile-claim-2' : 'tile-claim-1', t + 0.5, mine ? 0.8 : 1, rate);
      return;
    }
    if (!mine) {
      this.tile(ctx, t, { vol: 0.45, pitch: 1.1 });
      this.tile(ctx, t + 0.09, { vol: 0.5, pitch: 1 });
      this.tone(ctx, t + 0.16, 880, 0.22, 0.07);
      if (set) {
        this.tile(ctx, t + 0.18, { vol: 0.5, pitch: 0.95 });
        this.seq(ctx, t + 0.26, [1108.7, 1318.5], 0.08, 0.3, 0.07);
      }
    } else {
      // Lower and softer: it was your tile.
      this.tile(ctx, t, { vol: 0.4, pitch: 0.8, size: 1.3 });
      this.seq(ctx, t + 0.1, [440, 349.23], 0.12, 0.28, 0.08, 'triangle');
      if (set) {
        this.tile(ctx, t + 0.2, { vol: 0.4, pitch: 0.75, size: 1.3 });
        this.tone(ctx, t + 0.34, 261.63, 0.4, 0.09, 'triangle');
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

  /** Shuffling the wall: tiles washing around on the table, many overlapping clacks and slides. */
  public playRoundStart(): void {
    const ctx = this.getContext('RoundStart');
    if (!ctx) return;
    const t = ctx.currentTime;
    if (this.clip(ctx, 'shuffle', t, 1)) return;
    const total = 1.5;
    for (let i = 0; i < 6; i++) this.slide(ctx, t + i * 0.22 + Math.random() * 0.1, 0.35, 0.09);
    for (let i = 0; i < 48; i++) {
      const at = t + Math.pow(Math.random(), 0.8) * total;
      this.tile(ctx, at, { vol: 0.1 + Math.random() * 0.16, pitch: 0.8 + Math.random() * 0.5, size: 0.6 });
    }
    this.tile(ctx, t + total + 0.1, { vol: 0.4, pitch: 1 });
    this.tile(ctx, t + total + 0.18, { vol: 0.35, pitch: 1.1 });
  }

  /**
   * A die rolled on a wooden table (recorded, CC0; see public/sounds/LICENSES.txt). `variant` 0..2 picks one of three rolls,
   * `rate` speeds it up or slows it down (the tumble length), `vol` is 0..1.5. Falls back to a few synthesized clacks until loaded.
   */
  public playDiceRoll(opts: { variant?: number; rate?: number; vol?: number } = {}): void {
    const ctx = this.getContext('DiceRoll');
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = Math.abs(Math.round(opts.variant ?? Math.floor(Math.random() * 3))) % 3;
    const vol = opts.vol ?? 1;
    if (this.clip(ctx, `roll-two-dice-${v + 1}` as Clip, t, vol, opts.rate ?? 1)) return;
    for (let i = 0; i < 7; i++) this.tile(ctx, t + i * 0.09 + Math.random() * 0.04, { vol: (0.2 + Math.random() * 0.15) * vol, pitch: 1 + Math.random() * 0.5, size: 0.5 });
  }

  /**
   * One impact of a rolling die (a short slice of the recorded rolls), timed by the animation to a bounce.
   * `strength` 0..1 picks the slice (hard knocks first, soft rattles last) and the volume; `rate` pitch/speed; `vol` 0..1.5.
   */
  public playDiceHit(opts: { strength?: number; rate?: number; vol?: number; pick?: number } = {}): void {
    const ctx = this.getContext('DiceRoll');
    if (!ctx) return;
    const SLICES: Array<[Clip, number, number]> = [
      ['dice-roll-1', 0.33, 0.2], ['dice-roll-3', 0.07, 0.17], ['dice-roll-2', 0.07, 0.17], ['dice-roll-2', 0.2, 0.15],
      ['dice-roll-3', 0.27, 0.15], ['dice-roll-3', 0.42, 0.14], ['dice-roll-1', 0.44, 0.22],
    ];
    const st = Math.max(0, Math.min(1, opts.strength ?? 1));
    const i = Math.min(SLICES.length - 1, Math.max(0, Math.round((1 - st) * (SLICES.length - 1)) + (opts.pick ?? 0)));
    const [name, offset, dur] = SLICES[i];
    const buf = this.clips[name];
    if (!buf) {
      this.loadClip(ctx, name);
      this.tile(ctx, ctx.currentTime, { vol: (0.25 + 0.3 * st) * (opts.vol ?? 1), pitch: 1 + Math.random() * 0.5, size: 0.5 });
      return;
    }
    const t = ctx.currentTime;
    const rate = opts.rate ?? 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const vol = (opts.vol ?? 1) * (0.35 + 0.65 * Math.pow(st, 0.7));
    g.gain.setValueAtTime(vol, t);
    g.gain.setValueAtTime(vol, t + Math.max(0, dur / rate - 0.05));
    g.gain.linearRampToValueAtTime(0, t + dur / rate);
    src.connect(g);
    g.connect(ctx.destination);
    src.start(t, offset, dur);
  }

  /** Drawing: a tile slides out of the wall and is picked up. */
  public playDraw(): void {
    const ctx = this.getContext('Draw');
    if (!ctx) return;
    const t = ctx.currentTime;
    if (this.clip(ctx, drawClip(), t, 1)) return;
    this.slide(ctx, t, 0.09, 0.12);
    this.tile(ctx, t + 0.1, { vol: 0.2, pitch: 1.15, size: 0.5 });
  }

  /** Discarding: a tile slapped down on the table. */
  public playDiscard(): void {
    const ctx = this.getContext('Discard');
    if (!ctx) return;
    const t = ctx.currentTime;
    if (this.clip(ctx, pick(['tile-discard', 'tile-discard-2'] as Clip[]), t, 1)) return;
    this.tile(ctx, t, { vol: 0.75, pitch: 0.95, size: 1.6 });
  }
}

export const soundFX = new TabletopAudio();
