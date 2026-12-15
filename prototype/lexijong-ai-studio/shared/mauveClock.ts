/**
 * Turn clocks. All three values are lobby settings.
 *  - drawSeconds: how long the player to move has to draw (starts after the pause that follows a discard).
 *    On timeout the tile is drawn for them.
 *  - turnSeconds: how long they have to discard once they hold the new tile. On timeout the newly drawn
 *    tile is discarded (or the last tile after a claim; a locked hand discards its only legal tile).
 *  - pauseMs: pause after a discard before anyone may draw. Applies whether or not the clock is on.
 * claimSeconds: how long other players have to claim a discard (default 15 s). The claim window is separate: no player clock runs during it, and the next clock starts after it.
 */
export interface MauveClockConfig {
  enabled: boolean;
  turnSeconds: number;
  drawSeconds: number;
  pauseMs: number;
  claimSeconds: number;
}

export const DEFAULT_MAUVE_CLOCK: MauveClockConfig = {
  enabled: true,
  turnSeconds: 20,
  drawSeconds: 10,
  pauseMs: 1500,
  claimSeconds: 15,
};

export function normalizeClock(c?: Partial<MauveClockConfig> | null): MauveClockConfig {
  const d = DEFAULT_MAUVE_CLOCK;
  const num = (v: unknown, lo: number, hi: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb;
  return {
    enabled: typeof c?.enabled === 'boolean' ? c.enabled : d.enabled,
    turnSeconds: num(c?.turnSeconds, 1, 600, d.turnSeconds),
    drawSeconds: num(c?.drawSeconds, 1, 600, d.drawSeconds),
    pauseMs: num(c?.pauseMs, 0, 30000, d.pauseMs),
    claimSeconds: num(c?.claimSeconds, 1, 120, d.claimSeconds),
  };
}

interface ClockStateLike {
  phase: string;
  activePlayerIndex: number;
  roundNumber: number;
  discardHistory: unknown[];
  players: Array<{ concealedHand: unknown[]; exposedMelds: unknown[]; concealedCount?: number }>;
  clock?: MauveClockConfig;
  drawUnlockAt?: number;
}

/** Changes whenever a new clock should start (a new decision for a new player). */
export function clockKey(s: ClockStateLike): string {
  if (s.phase !== 'TURN_DRAW' && s.phase !== 'TURN_DISCARD') return '';
  const p = s.players[s.activePlayerIndex];
  const held = p ? p.concealedHand.length + p.exposedMelds.length : 0;
  return `${s.phase}|${s.roundNumber}|${s.activePlayerIndex}|${s.discardHistory.length}|${held}`;
}

/** When the active player's clock runs out (ms epoch), or 0 when no clock applies. */
export function computeDeadline(s: ClockStateLike, now: number): number {
  const c = s.clock;
  if (!c || !c.enabled) return 0;
  if (s.phase === 'TURN_DRAW') return Math.max(now, s.drawUnlockAt ?? 0) + c.drawSeconds * 1000;
  if (s.phase === 'TURN_DISCARD') return now + c.turnSeconds * 1000;
  return 0;
}
