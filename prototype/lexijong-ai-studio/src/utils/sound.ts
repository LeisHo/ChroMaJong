import { isSoundOn, soundVolume, type SoundKey } from '../devpanel/soundSettings.ts';

/**
 * Real recorded tile sounds in public/sounds/ (CC0 Freesound excerpts; sources in public/sounds/LICENSES.txt).
 * They load on first use; until a clip has loaded, the synthesized fallback plays instead.
 */
type Clip =
  | 'shuffle-a' | 'shuffle-b' | 'shuffle-c' | 'shuffle-d' | 'shuffle-e' | 'shuffle-g' | 'shuffle-h' | 'tile-discard' | 'tile-discard-2'
  | 'tile-draw-1' | 'tile-draw-2' | 'tile-draw-3' | 'tile-draw-4'
  | 'tile-claim-a'
  | 'roll-two-dice-1' | 'roll-two-dice-2' | 'roll-two-dice-3';

const SHUFFLE_CLIPS: Clip[] = ['shuffle-a', 'shuffle-b', 'shuffle-c', 'shuffle-d', 'shuffle-e', 'shuffle-g', 'shuffle-h'];
const ALL_CLIPS: Clip[] = [
  ...SHUFFLE_CLIPS, 'tile-discard', 'tile-discard-2', 'tile-draw-1', 'tile-draw-2', 'tile-draw-3', 'tile-draw-4', 'tile-claim-a',
  'roll-two-dice-1', 'roll-two-dice-2', 'roll-two-dice-3',
];
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const drawClip = (): Clip => pick(['tile-draw-1', 'tile-draw-2', 'tile-draw-3', 'tile-draw-4'] as Clip[]);

class TabletopAudio {
  private quietUntil = 0;
  private unlockBound = false;
  private shuffleRun = 0;
  private shuffleGain: GainNode | null = null;
  private clips: Partial<Record<Clip, AudioBuffer>> = {};
  private loading = new Map<Clip, Promise<void>>();

  private ctx: AudioContext | null = null;
  private busNode: AudioNode | null = null;
  /** Volume multiplier of the sound being started (master x its own slider, 1 = 100%). */
  private mult = 1;
  private muted = false;

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private getContext(key?: SoundKey): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (key && !isSoundOn(key)) return null;
    this.mult = soundVolume(key);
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

  /** Everything plays through one limiter, so volumes above 100% get louder without crackling. */
  private bus(ctx: AudioContext): AudioNode {
    if (!this.busNode) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -4;
      comp.knee.value = 4;
      comp.ratio.value = 20;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      comp.connect(ctx.destination);
      this.busNode = comp;
    }
    return this.busNode;
  }

  private tone(ctx: AudioContext, t: number, freq: number, dur: number, vol: number, type: OscillatorType = 'sine', endFreq?: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    gain.gain.setValueAtTime(vol * this.mult, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(this.bus(ctx));
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private loadClip(ctx: AudioContext, name: Clip): Promise<void> {
    const inflight = this.loading.get(name);
    if (inflight) return inflight;
    if (this.clips[name]) return Promise.resolve();
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    const p = fetch(`${base}sounds/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => {
        this.clips[name] = buf;
      })
      .catch(() => {})
      .finally(() => this.loading.delete(name));
    this.loading.set(name, p);
    return p;
  }

  /**
   * Plays a recorded clip (only the recordings chosen for the game, never a generated stand-in).
   * If it has not loaded yet it plays as soon as it has, or stays silent if it cannot be loaded.
   */
  private clip(ctx: AudioContext, name: Clip, t: number, vol = 1, rate = 1): void {
    const m = this.mult;
    const start = (buf: AudioBuffer) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = vol * m;
      src.connect(g);
      g.connect(this.bus(ctx));
      src.start(Math.max(t, ctx.currentTime));
    };
    const buf = this.clips[name];
    if (buf) start(buf);
    else
      this.loadClip(ctx, name).then(() => {
        const b = this.clips[name];
        if (b && !this.muted) start(b);
      });
  }

  /** Start fetching the recordings (call once the first sound is about to be needed). */
  public preload(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    // Short clips first, then the long shuffle ones, one after the other so they don't fight for the connection.
    const order: Clip[] = [...ALL_CLIPS.filter((c) => !SHUFFLE_CLIPS.includes(c)), ...SHUFFLE_CLIPS];
    order.reduce((p, c) => p.then(() => this.loadClip(ctx, c)), Promise.resolve());
    // Browsers keep audio suspended until the first tap or key press: wake it then, so the first sound isn't late.
    if (!this.unlockBound) {
      this.unlockBound = true;
      const unlock = () => {
        this.getContext();
        ['pointerdown', 'keydown', 'touchend'].forEach((e) => window.removeEventListener(e, unlock));
      };
      ['pointerdown', 'keydown', 'touchend'].forEach((e) => window.addEventListener(e, unlock, { passive: true }));
    }
  }

  private seq(ctx: AudioContext, t: number, notes: number[], gap: number, dur: number, vol: number, type: OscillatorType = 'sine'): void {
    notes.forEach((f, i) => this.tone(ctx, t + i * gap, f, dur, vol, type));
  }

  // ----- existing sounds -----
  /** Selecting, rearranging and sorting tiles in your own hand. */
  public playTileClack(pitchMultiplier = 1): void {
    if (Date.now() < this.quietUntil) return;
    const ctx = this.getContext('TileHandle');
    if (!ctx) return;
    const now = ctx.currentTime;
    this.clip(ctx, drawClip(), now, 0.7, pitchMultiplier * (0.95 + Math.random() * 0.1));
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
    if (onMyDiscard) this.tone(ctx, t + 0.5, 130, 0.5, 0.14, 'sine', 80);
  }

  public playClaim(set: boolean, mine: boolean): void {
    const ctx = this.getContext(mine ? (set ? 'MyTileClaimedSet' : 'MyTileClaimed') : set ? 'ClaimSet' : 'Claim');
    if (!ctx) return;
    // One claim sound: always the same clip at normal speed and volume (the toggles still pick which claims play it).
    this.clip(ctx, 'tile-claim-a', ctx.currentTime, 1, 1);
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

  /**
   * Round start / shuffle: 2 or 3 layers of the one-person shuffling clips, each layer chaining random clips from random
   * start points, overlapping so they never start or stop together. Keeps going for `seconds`, then fades out fast.
   */
  public playRoundStart(seconds = 4): void {
    const ctx = this.getContext('RoundStart');
    if (!ctx) return;
    const m = this.mult;
    this.quietUntil = Date.now() + seconds * 1000 + 300; // no other tile knocks over the shuffle
    this.stopShuffle(0.08);
    const run = ++this.shuffleRun;
    // Start as soon as two of the shuffle clips are ready (all seven are only needed for more variety).
    const ready = () => SHUFFLE_CLIPS.filter((c) => this.clips[c]).length;
    SHUFFLE_CLIPS.forEach((c) => void this.loadClip(ctx, c));
    new Promise<void>((resolve) => {
      let waited = 0;
      const check = () => {
        if (ready() >= 2 || waited > 30000) return resolve();
        waited += 50;
        setTimeout(check, 50);
      };
      check();
    }).then(() => {
      if (run !== this.shuffleRun || this.muted) return;
      const bufs = SHUFFLE_CLIPS.map((c) => this.clips[c]).filter((b): b is AudioBuffer => Boolean(b));
      if (bufs.length === 0) return;
      const t0 = ctx.currentTime;
      const end = t0 + seconds;
      const master = ctx.createGain();
      master.gain.setValueAtTime(m, t0);
      master.gain.setValueAtTime(m, end - 0.12);
      master.gain.linearRampToValueAtTime(0, end); // quick fade out so it never just cuts
      master.connect(this.bus(ctx));
      this.shuffleGain = master;
      const lanes = Math.random() < 0.5 ? 2 : 3;
      for (let l = 0; l < lanes; l++) {
        let t = t0 + Math.random() * 0.7; // layers start at different moments
        while (t < end - 0.05) {
          const buf = bufs[Math.floor(Math.random() * bufs.length)];
          const len = Math.min(buf.duration, 1.6 + Math.random() * 2.4);
          const offset = Math.random() * Math.max(0, buf.duration - len);
          const fade = Math.min(0.25, len / 3);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.75 / Math.sqrt(lanes / 2), t + fade);
          g.gain.setValueAtTime(0.75 / Math.sqrt(lanes / 2), t + len - fade);
          g.gain.linearRampToValueAtTime(0, t + len);
          src.connect(g);
          g.connect(master);
          src.start(t, offset, len);
          t += len - fade * (0.6 + Math.random() * 0.8); // the next clip overlaps the end of this one
        }
      }
    });
  }

  private stopShuffle(fade: number): void {
    const g = this.shuffleGain;
    if (!g || !this.ctx) return;
    const now = this.ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(g.gain.value, now);
    g.gain.linearRampToValueAtTime(0, now + fade);
    this.shuffleGain = null;
  }

  /**
   * One roll of the dice: a recording chosen by the project owner (roll-two-dice-1..3 in public/sounds/).
   * `variant` 0..2 picks one (random when left out), `rate` fits it to the tumble, `vol` is 0..1.5.
   */
  public playDiceRoll(opts: { variant?: number; rate?: number; vol?: number } = {}): void {
    const ctx = this.getContext('DiceRoll');
    if (!ctx) return;
    const v = Math.abs(Math.round(opts.variant ?? Math.floor(Math.random() * 3))) % 3;
    this.clip(ctx, `roll-two-dice-${v + 1}` as Clip, ctx.currentTime, opts.vol ?? 1, opts.rate ?? 1);
  }

  /** Drawing a tile: a random one of the four chosen recordings. */
  public playDraw(): void {
    const ctx = this.getContext('Draw');
    if (!ctx) return;
    this.clip(ctx, drawClip(), ctx.currentTime, 1);
  }

  /** Discarding a tile: a random one of the chosen discard recordings. */
  public playDiscard(): void {
    const ctx = this.getContext('Discard');
    if (!ctx) return;
    this.clip(ctx, pick(['tile-discard', 'tile-discard-2'] as Clip[]), ctx.currentTime, 1);
  }
}

export const soundFX = new TabletopAudio();
