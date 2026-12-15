import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import { TILE_META, TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';
import { activeScoring, claimScopeFor, classifyTriple, copiesOf, groupMatchesSlot, makeGroup, scoreTileGroups, slotSize, type DeckSpec } from '../../../shared/mauveProbability.ts';
import type { ClaimRule } from '../../../shared/deckScoring.ts';
import { exploreHand, isJackpotKeys } from './handExplorer.ts';
import { SketchTile } from './SketchTile.tsx';

/**
 * Test play of a sketcher deck: you and three bots, on the sketcher's own engine (the deck's tiles, copies,
 * deal size, scoring and custom set rules). Not the live game: no claiming of discards except to win, no lock-in.
 */

const SEAT_NAMES = ['You', 'Bot 1', 'Bot 2', 'Bot 3'];

interface Discard {
  key: string;
  from: number;
}
interface WinResult {
  winner: number;
  selfDraw: boolean;
  from: number | null;
  groups: string[][];
  lines: Array<{ label: string; points: number }>;
  total: number;
  jackpot: boolean;
}
interface MeldOption {
  pair: [string, string];
  label: string;
  /** A set of 4: the third tile from your hand (the claimed tile makes the fourth). */
  extra?: string;
  drawExtra?: boolean;
}
interface Game {
  /** Sets you claimed from discards (shown apart; your hand is no longer concealed). */
  melds: string[][];
  meldOptions: MeldOption[];
  wall: string[];
  hands: string[][];
  discards: Discard[];
  turn: number;
  phase: 'discard' | 'claim' | 'over';
  drawn: string | null; // the tile the human just drew (kept apart)
  claim: Discard | null;
  result: WinResult | null;
  msg: string;
}

const shuffle = <T,>(a: T[]): T[] => {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** The best winning split of these tiles with its points, or null when the tiles do not win. */
function evaluateWin(keys: string[], allDiff: boolean, selfDraw: boolean, concealed = true, fours: string[][] = []): WinResult | null {
  const S = activeScoring();
  const n = keys.length;
  if (n < 3 || n % 3 !== 0) return null;
  const extras: Array<{ label: string; points: number }> = [];
  if (S.baseWinPoints) extras.push({ label: 'Win', points: S.baseWinPoints });
  if (S.concealed && concealed) extras.push({ label: 'Concealed', points: S.concealed });
  if (selfDraw && S.selfDraw) extras.push({ label: 'Self-draw', points: S.selfDraw });
  const extraTotal = extras.reduce((s, e) => s + e.points, 0);
  if (n === 12 && isJackpotKeys(keys)) {
    const total = S.jackpot.points;
    if (total < S.minWinPoints) return null;
    return { winner: -1, selfDraw, from: null, groups: [keys], lines: [{ label: S.jackpot.label, points: total }], total, jackpot: true };
  }
  const ex = exploreHand(keys, allDiff);
  if (!ex.arrangementsSearched || ex.arrangements.length === 0) return null;
  let best: WinResult | null = null;
  for (const arr of ex.arrangements) {
    const groups = [...arr.map((g) => g.map((i) => keys[i])), ...fours];
    const hp = scoreTileGroups(groups, allDiff);
    const total = hp.total + extraTotal;
    if (!best || total > best.total) {
      best = {
        winner: -1,
        selfDraw,
        from: null,
        groups,
        lines: [...(hp.setPoints ? [{ label: 'Sets', points: hp.setPoints }] : []), ...hp.bonuses, ...extras],
        total,
        jackpot: false,
      };
    }
  }
  if (best && best.total < S.minWinPoints) return null;
  return best;
}

/** The rule of a 4-tile set (claim scope, extra draw, exposing on your turn) these four tiles make, if any. */
function fourRuleFor(keys: string[]): ClaimRule | undefined {
  const rules = (activeScoring().claimRules ?? []).filter((r) => slotSize(r.slot) === 4);
  if (rules.length === 0 || keys.length !== 4) return undefined;
  const ix = keys.map((k) => TYPE_INDEX[k]);
  if (ix.some((i) => i === undefined)) return undefined;
  const g = makeGroup(ix);
  return rules.find((r) => groupMatchesSlot(g, r.slot));
}
const threesOf = (melds: string[][]) => melds.filter((m) => m.length !== 4).flat();
const foursOf = (melds: string[][]) => melds.filter((m) => m.length === 4);

const tripleCache = new Map<string, boolean>();
function isSet(a: string, b: string, c: string, allDiff: boolean): boolean {
  const id = [a, b, c].sort().join('+') + (allDiff ? '!' : '');
  const hit = tripleCache.get(id);
  if (hit !== undefined) return hit;
  const r = classifyTriple([a, b, c], allDiff) !== null;
  if (tripleCache.size > 200000) tripleCache.clear();
  tripleCache.set(id, r);
  return r;
}

/** Sets the human could claim from this discard (a pure triple by anyone, other sets by the next player only, unless a set row says otherwise). Only sets of 3 are ever claimed this way; a pair is only ever completed by a winning tile. */
function meldOptionsFor(hand: string[], key: string, from: number, allDiff: boolean): MeldOption[] {
  const out: MeldOption[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < hand.length; i++)
    for (let j = i + 1; j < hand.length; j++) {
      const sig = [hand[i], hand[j]].sort().join('+');
      if (seen.has(sig)) continue;
      const c = classifyTriple([hand[i], hand[j], key], allDiff);
      if (!c || (c.kind as string) === 'custom') continue;
      const ov = claimScopeFor([hand[i], hand[j], key]);
      const scope = ov ?? (c.kind === 'pure_triple' ? 'any' : 'next');
      if (scope === 'none' || (scope === 'next' && from !== 3)) continue;
      seen.add(sig);
      out.push({ pair: [hand[i], hand[j]], label: c.label });
    }
  // Sets of 4: three tiles from your hand and the discard (who may claim it comes from the set's own rule).
  const seen4 = new Set<string>();
  for (let i = 0; i < hand.length; i++)
    for (let j = i + 1; j < hand.length; j++)
      for (let k = j + 1; k < hand.length; k++) {
        const sig = [hand[i], hand[j], hand[k]].sort().join('+');
        if (seen4.has(sig)) continue;
        const rule = fourRuleFor([hand[i], hand[j], hand[k], key]);
        if (!rule || rule.scope === 'none' || (rule.scope === 'next' && from !== 3)) continue;
        seen4.add(sig);
        out.push({ pair: [hand[i], hand[j]], extra: hand[k], label: rule.name || 'set of 4', drawExtra: !!rule.drawExtra });
      }
  return out;
}

/** Bot choice: throw the tile whose removal leaves the most sets and almost-sets. */
function botDiscard(hand: string[], allDiff: boolean, typeKeys: string[]): number {
  let bestI = 0;
  let bestScore = -Infinity;
  const seen = new Set<string>();
  for (let i = 0; i < hand.length; i++) {
    if (seen.has(hand[i])) continue;
    seen.add(hand[i]);
    const rest = hand.filter((_k, x) => x !== i);
    let score = 0;
    for (let a = 0; a < rest.length; a++)
      for (let b = a + 1; b < rest.length; b++) {
        let waits = 0;
        for (const t of typeKeys) if (isSet(rest[a], rest[b], t, allDiff)) waits++;
        score += Math.min(waits, 6) * 0.3;
        for (let c = b + 1; c < rest.length; c++) if (isSet(rest[a], rest[b], rest[c], allDiff)) score += 3;
      }
    score += Math.random() * 0.5;
    if (score > bestScore) {
      bestScore = score;
      bestI = i;
    }
  }
  return bestI;
}

function newGame(deck: DeckSpec, dealSize: number): Game {
  const wall: string[] = [];
  TYPES.forEach((t, i) => {
    for (let c = 0; c < copiesOf(i, deck); c++) wall.push(t.key);
  });
  const w = shuffle(wall);
  const per = Math.max(2, dealSize - 1);
  const hands = [0, 1, 2, 3].map(() => w.splice(0, per));
  const first = w.shift() ?? null;
  if (first) hands[0].push(first);
  return { melds: [], meldOptions: [], wall: w, hands, discards: [], turn: 0, phase: 'discard', drawn: first, claim: null, result: null, msg: 'Your turn: discard a tile, or declare a win.' };
}

export function PlayTest({ deck, dealSize, allDiff, deckName, why, onClose }: { deck: DeckSpec; dealSize: number; allDiff: boolean; deckName: string; why?: string; onClose: () => void }) {
  const [g, setG] = useState<Game>(() => newGame(deck, dealSize));
  const gRef = useRef(g);
  gRef.current = g;
  const typeKeys = useMemo(() => TYPES.filter((_t, i) => copiesOf(i, deck) > 0).map((t) => t.key), [deck]);
  const S = activeScoring();

  const humanWin = useMemo(() => (g.phase === 'discard' && g.turn === 0 && g.hands[0].length % 3 === 0 ? evaluateWin([...g.hands[0], ...threesOf(g.melds)], allDiff, true, g.melds.length === 0, foursOf(g.melds)) : null), [g, allDiff]);
  const claimWin = useMemo(() => (g.phase === 'claim' && g.claim ? evaluateWin([...g.hands[0], ...threesOf(g.melds), g.claim.key], allDiff, false, g.melds.length === 0, foursOf(g.melds)) : null), [g, allDiff]);

  const finish = useCallback((game: Game, winner: number, res: WinResult, from: number | null, key?: string): Game => {
    const hands = game.hands.map((h) => [...h]);
    if (key) hands[winner].push(key);
    const who = SEAT_NAMES[winner];
    const how = from === null ? 'by self-draw' : `on ${SEAT_NAMES[from]}'s discard`;
    return { ...game, hands, phase: 'over', drawn: null, claim: null, result: { ...res, winner, from, selfDraw: from === null }, msg: `${who} won ${how}.` };
  }, []);

  /** A discard by `from`: the human may claim a win, then the bots; otherwise the next seat draws. */
  const afterDiscard = useCallback(
    (game: Game, from: number, key: string): Game => {
      const discards = [...game.discards, { key, from }];
      let cur: Game = { ...game, discards };
      for (let step = 1; step <= 3; step++) {
        const q = (from + step) % 4;
        if (q === 0) {
          const w = evaluateWin([...cur.hands[0], ...threesOf(cur.melds), key], allDiff, false, cur.melds.length === 0, foursOf(cur.melds));
          const opts = meldOptionsFor(cur.hands[0], key, from, allDiff);
          if (w || opts.length > 0) return { ...cur, phase: 'claim', claim: { key, from }, meldOptions: opts, msg: w ? `${SEAT_NAMES[from]} discarded a tile that wins for you.` : `${SEAT_NAMES[from]} discarded a tile you can claim for a set.` };
        } else {
          const w = evaluateWin([...cur.hands[q], key], allDiff, false);
          if (w) {
            cur = { ...cur, discards: discards.slice(0, -1) };
            return finish(cur, q, w, from, key);
          }
        }
      }
      return nextTurn(cur, (from + 1) % 4);
    },
    [allDiff, finish]
  );

  /** Seat `p` draws. A bot then wins or discards; the human gets the tile apart and the move. */
  const nextTurn = useCallback(
    (game: Game, p: number): Game => {
      if (game.wall.length === 0) return { ...game, phase: 'over', turn: p, drawn: null, msg: 'The wall is empty: no winner.' };
      const wall = [...game.wall];
      const tile = wall.shift() as string;
      const hands = game.hands.map((h) => [...h]);
      hands[p].push(tile);
      const cur: Game = { ...game, wall, hands, turn: p, phase: 'discard', drawn: p === 0 ? tile : null, claim: null, meldOptions: [], msg: p === 0 ? 'Your turn: discard a tile, or declare a win.' : `${SEAT_NAMES[p]} is thinking…` };
      if (p !== 0) {
        const w = evaluateWin(hands[p], allDiff, true);
        if (w) return finish(cur, p, w, null);
      }
      return cur;
    },
    [allDiff, finish]
  );

  // Bots move after a short pause.
  useEffect(() => {
    if (g.phase !== 'discard' || g.turn === 0) return;
    const t = window.setTimeout(() => {
      const cur = gRef.current;
      if (cur.phase !== 'discard' || cur.turn === 0) return;
      const hand = cur.hands[cur.turn];
      const i = botDiscard(hand, allDiff, typeKeys);
      const key = hand[i];
      const hands = cur.hands.map((h, x) => (x === cur.turn ? h.filter((_k, y) => y !== i) : h));
      setG(afterDiscard({ ...cur, hands }, cur.turn, key));
    }, 650);
    return () => window.clearTimeout(t);
  }, [g, allDiff, typeKeys, afterDiscard]);

  const discard = (index: number) => {
    if (g.phase !== 'discard' || g.turn !== 0) return;
    const key = g.hands[0][index];
    const hands = g.hands.map((h, x) => (x === 0 ? h.filter((_k, y) => y !== index) : h));
    setG(afterDiscard({ ...g, hands, drawn: null }, 0, key));
  };
  const declare = () => {
    if (humanWin) setG(finish(g, 0, humanWin, null));
  };
  const claim = () => {
    if (g.claim && claimWin) setG(finish({ ...g, discards: g.discards.slice(0, -1) }, 0, claimWin, g.claim.from, g.claim.key));
  };
  const claimMeld = (opt: MeldOption) => {
    if (!g.claim) return;
    const hand = [...g.hands[0]];
    for (const k of opt.extra ? [...opt.pair, opt.extra] : opt.pair) hand.splice(hand.indexOf(k), 1);
    const wall = [...g.wall];
    let drawn: string | null = null;
    if (opt.extra && opt.drawExtra && wall.length > 0) {
      drawn = wall.shift() as string;
      hand.push(drawn);
    }
    setG({
      ...g,
      hands: g.hands.map((h, x) => (x === 0 ? hand : h)),
      wall,
      melds: [...g.melds, opt.extra ? [opt.pair[0], opt.pair[1], opt.extra, g.claim.key] : [opt.pair[0], opt.pair[1], g.claim.key]],
      discards: g.discards.slice(0, -1),
      turn: 0,
      phase: 'discard',
      drawn,
      claim: null,
      meldOptions: [],
      msg: `You claimed a set (${opt.label}).${drawn ? ' You drew an extra tile.' : ''} Discard a tile.`,
    });
  };
  const pass = () => {
    if (!g.claim) return;
    // The bots may still win on that discard; otherwise play goes on.
    const { key, from } = g.claim;
    let cur: Game = { ...g, phase: 'discard', claim: null, meldOptions: [] };
    for (let step = 1; step <= 3; step++) {
      const q = (from + step) % 4;
      if (q === 0) continue;
      const w = evaluateWin([...cur.hands[q], key], allDiff, false);
      if (w) return setG(finish({ ...cur, discards: cur.discards.slice(0, -1) }, q, w, from, key));
    }
    cur = nextTurn(cur, (from + 1) % 4);
    setG(cur);
  };

  /** Sets of 4 you hold on your own turn that may be exposed (then you draw a tile). */
  const exposeOptions = useMemo(() => {
    const out: Array<{ idx: number[]; label: string }> = [];
    if (g.phase !== 'discard' || g.turn !== 0) return out;
    const h = g.hands[0];
    const seen = new Set<string>();
    for (let a = 0; a < h.length; a++)
      for (let b = a + 1; b < h.length; b++)
        for (let c = b + 1; c < h.length; c++)
          for (let d = c + 1; d < h.length; d++) {
            const keys = [h[a], h[b], h[c], h[d]];
            const sig = [...keys].sort().join('+');
            if (seen.has(sig)) continue;
            const rule = fourRuleFor(keys);
            if (!rule || !rule.exposeOnTurn) continue;
            seen.add(sig);
            out.push({ idx: [a, b, c, d], label: rule.name || 'set of 4' });
          }
    return out;
  }, [g]);
  const exposeOnTurn = (o: { idx: number[]; label: string }) => {
    const h = g.hands[0];
    const tiles = o.idx.map((i) => h[i]);
    const rest = h.filter((_k, i) => !o.idx.includes(i));
    const wall = [...g.wall];
    let drawn: string | null = null;
    if (wall.length > 0) {
      drawn = wall.shift() as string;
      rest.push(drawn);
    }
    setG({ ...g, hands: g.hands.map((x, i) => (i === 0 ? rest : x)), wall, melds: [...g.melds, tiles], drawn, msg: `You exposed a set (${o.label}) and drew a tile. Discard a tile.` });
  };

  const hand = g.hands[0];
  const drawnIndex = g.drawn !== null && g.turn === 0 ? hand.length - 1 : -1;
  const sortedIdx = useMemo(() => {
    const idx = hand.map((_k, i) => i).filter((i) => i !== drawnIndex);
    const order = new Map(TYPES.map((t, i) => [t.key, i]));
    idx.sort((a, b) => (order.get(hand[a]) ?? 0) - (order.get(hand[b]) ?? 0));
    return idx;
  }, [hand, drawnIndex]);

  const jackpotAvail = S.jackpot.enabled && TYPES.some((t) => t.special === 'clover') && TYPES.some((t) => t.special === 'moon') && TYPES.some((t) => t.special === 'sun');
  const notes = [
    why ? `Light test game: the full game table can't play this deck (${why}).` : '',
    'You can claim sets and wins from discards (bots only win), no lock-in.',
    jackpotAvail ? '' : 'No jackpot in this deck (needs 3 properties with 3 values each, plus Clover, Moon and Sun).',
    S.customSetRules.length > 0 ? `${S.customSetRules.length} custom set rule${S.customSetRules.length === 1 ? '' : 's'} in play.` : '',
  ].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 bg-[#071A12]/95 overflow-y-auto" role="dialog" aria-label="Test play">
      <div className="max-w-5xl mx-auto p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-base">Test play · {deckName}</h2>
          <span className="text-xs text-[#8DB8A2] tabular-nums">wall {g.wall.length} · deal {dealSize} · min {S.minWinPoints} pts</span>
          <button type="button" onClick={() => setG(newGame(deck, dealSize))} className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:border-white/30">
            <RotateCcw className="w-3.5 h-3.5" /> New game
          </button>
          <button type="button" onClick={onClose} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs bg-[#C82828] text-[#F5F0E1] font-bold" aria-label="Close test play">
            <X className="w-3.5 h-3.5" /> Close
          </button>
        </div>
        <div className="text-[11px] text-[#8DB8A2]">{notes.join(' ')}</div>

        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((p) => (
            <div key={p} className={`rounded-xl border p-2 text-xs ${g.turn === p && g.phase === 'discard' ? 'border-[#C48A3F] bg-[#14402F]' : 'border-white/10 bg-[#0C2A1D]'}`}>
              <div className="font-semibold">{SEAT_NAMES[p]}</div>
              <div className="text-[#8DB8A2] tabular-nums">{g.hands[p].length} tiles</div>
              <div className="flex gap-0.5 mt-1 flex-wrap">
                {g.hands[p].map((_k, i) => (
                  <span key={i} className="inline-block w-3 h-4 rounded-sm bg-[#1D6A47] border border-white/20" />
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0C2A1D] p-2">
          <div className="text-[11px] text-[#8DB8A2] mb-1">Discards</div>
          <div className="flex flex-wrap gap-1 min-h-[44px]">
            {g.discards.map((d, i) => (
              <div key={i} className="relative" title={`${SEAT_NAMES[d.from]}`}>
                <SketchTile tile={TILE_META[d.key]} size="dict" />
              </div>
            ))}
            {g.discards.length === 0 && <span className="text-[11px] text-white/30">none yet</span>}
          </div>
        </div>

        <div className="text-sm font-semibold text-[#C48A3F]">{g.msg}</div>

        {g.phase === 'claim' && g.claim && (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-400/40 bg-emerald-400/10 p-2">
            <SketchTile tile={TILE_META[g.claim.key]} size="sm" />
            <div className="text-xs">
              {claimWin ? (
                <>
                  Win on this tile for <strong className="tabular-nums">{claimWin.total}</strong> pts
                </>
              ) : (
                'Claim it for a set'
              )}
            </div>
            {claimWin && (
              <button type="button" onClick={claim} className="px-3 py-1.5 rounded-lg text-xs bg-emerald-500 text-black font-bold">
                Win
              </button>
            )}
            {g.meldOptions.map((o, i) => (
              <button key={i} type="button" onClick={() => claimMeld(o)} className="px-3 py-1.5 rounded-lg text-xs bg-[#C48A3F] text-black font-bold">
                Claim {o.label}
              </button>
            ))}
            <button type="button" onClick={pass} className="px-3 py-1.5 rounded-lg text-xs border border-white/20">
              Pass
            </button>
          </div>
        )}

        <div className="rounded-xl border border-[#C48A3F]/50 bg-[#0F3324] p-3">
          {g.melds.length > 0 && (
            <div className="flex flex-wrap gap-3 mb-2">
              {g.melds.map((m, mi) => (
                <div key={mi} className="flex gap-0.5 opacity-90">
                  {m.map((k, ti) => (
                    <SketchTile key={ti} tile={TILE_META[k]} size="xs" />
                  ))}
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-end gap-1.5">
            {sortedIdx.map((i) => (
              <SketchTile key={`${i}${hand[i]}`} tile={TILE_META[hand[i]]} size="sm" onClick={g.phase === 'discard' && g.turn === 0 ? () => discard(i) : undefined} />
            ))}
            {drawnIndex >= 0 && (
              <span className="ml-3">
                <SketchTile tile={TILE_META[hand[drawnIndex]]} size="sm" onClick={() => discard(drawnIndex)} />
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            {g.phase === 'discard' && g.turn === 0 && (
              <>
                <button type="button" onClick={declare} disabled={!humanWin} className="px-3 py-1.5 rounded-lg font-bold bg-emerald-500 text-black disabled:opacity-30">
                  Declare win{humanWin ? ` (${humanWin.total} pts)` : ''}
                </button>
                {exposeOptions.map((o, i) => (
                  <button key={i} type="button" onClick={() => exposeOnTurn(o)} className="px-3 py-1.5 rounded-lg text-xs bg-[#C48A3F] text-black font-bold">
                    Expose {o.label} and draw
                  </button>
                ))}
                <span className="text-[#8DB8A2]">Click a tile to discard it.</span>
              </>
            )}
          </div>
        </div>

        {g.result && (
          <div className="rounded-xl border-2 border-yellow-400 bg-yellow-400/10 p-3 space-y-2">
            <div className="text-sm font-bold text-yellow-200">
              {SEAT_NAMES[g.result.winner]} won · <span className="tabular-nums">{g.result.total}</span> pts
              {g.result.from !== null ? ` · ${SEAT_NAMES[g.result.from]} pays all` : ' · the others split it'}
            </div>
            <div className="flex flex-wrap gap-3">
              {g.result.groups.map((grp, gi) => (
                <div key={gi} className="flex gap-0.5">
                  {grp.map((k, ti) => (
                    <SketchTile key={ti} tile={TILE_META[k]} size="xs" />
                  ))}
                </div>
              ))}
            </div>
            <div className="text-xs text-[#D0E4D8]">{g.result.lines.map((l) => `${l.label} ${l.points >= 0 ? '+' : ''}${l.points}`).join(' · ')}</div>
          </div>
        )}
      </div>
    </div>
  );
}
