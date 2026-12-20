import { useEffect, useRef } from 'react';
import type { MauveRoomState } from '../../shared/mauveTypes.ts';
import { soundFX } from './sound.ts';

const SPECIAL_SHAPES = ['clover', 'moon', 'sun'];

/** Plays the table sounds by comparing each new game state with the one before it. */
export function useGameSounds(state: MauveRoomState, viewerId: string, countdown: number | null): void {
  const prev = useRef<MauveRoomState | null>(null);

  useEffect(() => {
    soundFX.preload();
  }, []);

  useEffect(() => {
    const p = prev.current;
    prev.current = state;
    if (!p) {
      if (state.phase !== 'LOBBY' && state.phase !== 'ROUND_OVER' && state.discardHistory.length === 0) soundFX.playRoundStart();
      return;
    }
    if (p === state) return;
    const started = (p.phase === 'LOBBY' || p.phase === 'ROUND_OVER') && state.phase !== 'LOBBY' && state.phase !== 'ROUND_OVER';
    if (started || (state.roundNumber !== p.roundNumber && state.phase !== 'ROUND_OVER')) {
      soundFX.playRoundStart();
      return;
    }

    // Round over with a winner.
    if (state.phase === 'ROUND_OVER' && p.phase !== 'ROUND_OVER') {
      const w = state.winBreakdown;
      if (w && w.winType !== 'wall_draw') {
        if (w.winnerId === viewerId) soundFX.playWinChord();
        else soundFX.playOtherWin(w.winType === 'claim_win' && p.pendingDiscard?.fromPlayerId === viewerId);
      }
      return;
    }

    // Melds that appeared: claims, kongs, specials.
    let claimed = false;
    let claimSet = false;
    let clover = false;
    let allSpecials = false;
    for (const pl of state.players) {
      const before = p.players.find((x) => x.id === pl.id);
      if (!before || pl.exposedMelds.length <= before.exposedMelds.length) continue;
      const added = pl.exposedMelds.filter((m) => !before.exposedMelds.some((b) => b.id === m.id));
      for (const m of added) {
        if (m.setKind === 'pure_triple' && m.tiles.some((t) => t.shape === 'clover')) clover = true;
        if (p.pendingDiscard && m.fromPlayerId === p.pendingDiscard.fromPlayerId && !state.pendingDiscard) {
          claimed = true;
          if (m.setKind === 'pure_triple' || m.kong) claimSet = true;
        }
      }
      const have = (ms: typeof pl.exposedMelds) => new Set(ms.filter((m) => m.setKind === 'pure_triple').map((m) => m.tiles[0]?.shape as string));
      const nowSet = have(pl.exposedMelds);
      const beforeSet = have(before.exposedMelds);
      if (SPECIAL_SHAPES.every((k) => nowSet.has(k)) && !SPECIAL_SHAPES.every((k) => beforeSet.has(k))) allSpecials = true;
    }
    if (claimed) soundFX.playClaim(claimSet, p.pendingDiscard?.fromPlayerId === viewerId);
    if (allSpecials) soundFX.playAllSpecials();
    else if (clover) soundFX.playClover();
    if (claimed || allSpecials || clover) return;

    if (state.discardHistory.length > p.discardHistory.length) {
      soundFX.playDiscard();
      return;
    }
    if (state.wallCount < p.wallCount && state.phase !== 'ROUND_OVER') soundFX.playDraw();
  }, [state, viewerId]);

  const lastBeep = useRef<number | null>(null);
  useEffect(() => {
    if (countdown === null || countdown < 1 || countdown > 5) {
      lastBeep.current = null;
      return;
    }
    if (lastBeep.current === countdown) return;
    lastBeep.current = countdown;
    soundFX.playCountdown(countdown);
  }, [countdown]);
}
