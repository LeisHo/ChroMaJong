import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { activeDeckGame, isDeckMode, setDeckGame, type DeckGameDef } from '../../../shared/deckGame.ts';
import { DEFAULT_MAUVE_CLOCK } from '../../../shared/mauveClock.ts';
import { computeUnseenMauveCounts } from '../../../shared/mauveEngine.ts';
import { MAUVE_SCORING } from '../../../shared/mauveScoring.ts';
import type { MauvePlayerState, MauveRoomState, MauveTile } from '../../../shared/mauveTypes.ts';
import { devGame, getDevValues } from '../../devpanel/devSettings.ts';
import { useLocalMauveGame, type LocalMauveSetupConfig } from '../../hooks/useLocalMauveGame.ts';
import { soundFX } from '../../utils/sound.ts';
import { MauveRulesModal, MauveTileBagModal } from '../MauveModals.tsx';
import { MauveTableArena } from '../MauveTableArena.tsx';
import { buildDeckSkin } from '../sketcher/PlayGame.tsx';
import { TileSkinContext } from '../tileSkin.ts';
import { overrideIdentity } from '../../devpanel/identitySettings.ts';
import type { DieFace } from '../../../shared/identity.ts';
import { faceKey } from './chipArt.tsx';
import { hkSkin } from './hkSkin.tsx';
import { HK_WIND_NAMES, hkSeatWind } from '../../../shared/hkMahjong.ts';
import { THREE_PROPS, type IdentitySettings } from '../../../shared/identity.ts';
import { botDraws, drawnDealer, mayDraw, newDealerDraw, takeDealerTile, type DealerDraw } from '../../../shared/dealerDraw.ts';
import type { DealerAsk, DealerTiles, GameTile, GameView, IdPlan, Slot, TableScene } from './tableScene.ts';
import './play.css';

/**
 * Gameplay mode of the 3D table page: a real local game (the main game's own rules, deck, bots, scoring and controls) that is played on the 3D table.
 * The main game's own screen lies over the table without its walls, tiles and panels: its buttons and texts are used as they are, and your tiles
 * stand exactly where its hand would show them, so nothing about playing is built a second time.
 */

/** The game's players go around the table clockwise, as at a real one: the next player sits on your left. */
const seatOf = (i: number) => (4 - i) % 4;
/** The player colors of the game (utils/playerColors.ts), by player. */
const PLAYER_COLORS = ['#fbbf24', '#38bdf8', '#fb7185', '#34d399'];
const BLANK = { hand: [], sets: [] };

/** Identities rolled with dice, as the table needs them. */
function idsOf(state: MauveRoomState): GameView['ids'] {
  const id = state.identity;
  if (!id || id.family === 'seats' || !id.roll) return undefined;
  if (id.roll.three) {
    const key = (value: string | null, k: number) => (value ? faceKey({ kind: 'value', prop: THREE_PROPS[k], value }) : null);
    return { roll: id.roll.id, seats: [], three: id.roll.three.throws.map((t) => ({ seat: seatOf(t.player), keys: t.shown.map(key) })) };
  }
  const seats: IdPlan['seats'] = [null, null, null, null];
  id.players.forEach((p, i) => {
    const value = p.parts.find((x) => x.t === 'value' || x.t === 'role'), part = value ?? p.parts[0];
    if (!part) return;
    const rolls = part.t === 'value' || (part.t === 'clover' && part.source === 'rolled');
    seats[seatOf(i)] = { key: part.t === 'value' || part.t === 'role' ? faceKey({ kind: 'value', prop: part.prop, value: part.value }) : 'clover', rolls };
  });
  return { roll: id.roll.id, seats };
}
/** The game's dealer, and whether the game rolled a die for it this round. `first` = a die picked who deals first. */
function dealerOf(state: MauveRoomState, first: boolean): GameView['dealer'] {
  const id = state.identity;
  if (first && state.roundNumber === 1) return { seat: seatOf(state.players.findIndex((p) => p.id === starterOf(state))), rolled: true };
  if (!id || id.dealer === null) return undefined;
  return { seat: seatOf(id.dealer), rolled: Boolean(id.roll && id.roll.dealerRoll !== null && id.roll.round === state.roundNumber) };
}
/** One AI player keeps the hand apart by color, with the specials on their own. Who it is and the order of the groups are drawn once per game. */
interface Habit { player: number; order: string[] }
const newHabit = (tiles: Array<{ color: string; special?: string }>): Habit => {
  const order = [...new Set(tiles.map(kindOf))];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return { player: 1 + Math.floor(Math.random() * 3), order };
};
const kindOf = (t: { color: string; special?: string }): string => (t.special ? 'special' : t.color);
const groupIn = (h: Habit, t: MauveTile): number => Math.max(0, h.order.indexOf(kindOf(t)));
function viewOf(state: MauveRoomState, viewerId: string, typeOf: Map<string, number>, game: number, first: boolean, habit: Habit): GameView {
  const show = (t: MauveTile): GameTile => ({ id: t.id, type: typeOf.get(t.key) ?? -1 });
  const seats: GameView['seats'] = [BLANK, BLANK, BLANK, BLANK];
  state.players.forEach((p, i) => {
    seats[seatOf(i)] = { hand: p.concealedHand.map((t) => (p.id === viewerId ? show(t) : i === habit.player ? { id: t.id, type: -1, group: groupIn(habit, t) } : { id: t.id, type: -1 })), sets: [...(p.flowers?.length ? [p.flowers.map(show)] : []), ...p.exposedMelds.map((m) => m.tiles.map(show))] };
  });
  const by = new Map(state.players.map((p, i) => [p.id, seatOf(i)]));
  const discards = state.discardHistory.map((d) => ({ ...show(d.tile), by: by.get(d.playerId) ?? 0 }));
  if (state.pendingDiscard) discards.push({ ...show(state.pendingDiscard.tile), by: by.get(state.pendingDiscard.fromPlayerId) ?? 0 });
  const w = state.phase === 'ROUND_OVER' && state.winBreakdown?.winType !== 'wall_draw' ? state.winBreakdown : null;
  let win: GameView['win'] = null;
  if (w) {
    const p = state.players.find((x) => x.id === w.winnerId) as MauvePlayerState;
    const own = new Set([...p.concealedHand, ...p.exposedMelds.flatMap((m) => m.tiles)].map((t) => t.id));
    const groups = w.sets.map((g) => g.tiles.map(show)), used = new Set(groups.flat().map((t) => t.id));
    const rest = [...p.concealedHand, ...p.exposedMelds.flatMap((m) => m.tiles)].filter((t) => !used.has(t.id)).map(show);
    if (rest.length) groups.push(rest);
    win = { seat: by.get(p.id) ?? 0, groups, last: groups.flat().find((t) => !own.has(t.id))?.id ?? p.newTileId ?? '' };
  }
  return {
    round: `${game}:${state.roundNumber}`,
    bag: Object.entries(state.initialTileCounts).flatMap(([k, n]) => Array<number>(n).fill(typeOf.get(k) ?? 0)),
    hand: state.ruleConfig.targetTiles - 1, starter: seatOf(state.players.findIndex((p) => p.id === starterOf(state))),
    seats, discards, win, ids: idsOf(state), dealer: dealerOf(state, first),
    colors: state.colorCodeDiscardsByPlayer ? [0, 1, 2, 3].map((seat) => PLAYER_COLORS[seatOf(seat)]) : null,
  };
}
const starters = new WeakMap<object, string>();
/** Who started the round: whoever is to play in its first state. The dealt tile counts are one object per round, so they tell the rounds apart. */
function starterOf(state: MauveRoomState): string {
  const key = state.initialTileCounts;
  if (!starters.has(key)) starters.set(key, state.players[state.activePlayerIndex]?.id ?? state.players[0].id);
  return starters.get(key)!;
}

let games = 0;

// Set once, at the start of the game: from then on only the deal goes around. What an identity is worth stays as set in the dev panel.
const ONCE = { enabled: true, dealerStarts: true, animOn: false, cycleRounds: 1e9 };
/** Everyone has a color, a shape and a fill of their own. Three small badges leave room for the name. */
const THREE: Partial<IdentitySettings> = { ...ONCE, family: 'three', badgeSize: 14 };
/** The dealer is the Clover, the others have the other specials: as drawn, or clockwise in the usual order. */
const seatsAs = (order: string[] | null): Partial<IdentitySettings> => ({ ...ONCE, family: 'seats', ...(order ? { seatOrder: order as [string, string, string] } : {}) });

type Specials = Array<{ key: string; color: string; special?: string }>;
/** One tile per player to draw from: you and three AI players. Null when the deck has no Clover or too few specials. */
const newDraw = (tiles: Specials): DealerDraw | null => newDealerDraw([false, true, true, true], tiles.flatMap((t) => t.special ?? []));
/** What the table may know of it. */
const shownOf = (d: DealerDraw, tiles: Specials): DealerTiles => {
  const dealer = drawnDealer(d);
  return { by: d.by.map((p) => (p === null ? null : seatOf(p))), yours: mayDraw(d).includes(0), dealer: dealer === null ? null : seatOf(dealer), types: dealer === null ? null : d.hidden.map((special) => tiles.findIndex((t) => t.special === special)) };
};
/** The specials the others drew, clockwise from the one with the Clover. */
const orderOf = (d: DealerDraw): string[] => [1, 2, 3].map((k) => d.hidden[d.by.indexOf((drawnDealer(d)! + k) % 4)]);
/** The same drawing on its own, for the animation button. */
export function trialDraw(tiles: Specials, onOrder: (order: string[]) => void): DealerAsk | null {
  let d = newDraw(tiles);
  return d && { now: () => shownOf(d!, tiles), take: (place) => { d = takeDealerTile(d!, 0, place); }, next: () => { d = botDraws(d!); }, open: () => onOrder(orderOf(d!)), done: () => {} };
}
/** Drawn again only for the game's own changes: the page around it changes often. */
export const PlayLayer = memo(function PlayLayer({ scene, tiles, deck, running, round, testing, idFaces, idBy, order, onOrder, setup, onExit, onDealing }: {
  scene: TableScene; tiles: Specials; deck: DeckGameDef | null;
  /** From the table: whether it still plays something, and which round lies on it. */
  running: boolean; round: string;
  /** The animation buttons are being used: the game waits. */
  testing: boolean;
  /** The sides of the identity dice while they are switched on. */
  idFaces: DieFace[] | null;
  /** How the identities are set: three dice each, drawing the specials, or a die for the dealer alone. The way the first dealer is found is read once, when the game starts. */
  idBy: 'three' | 'draw' | 'die' | 'each';
  /** The specials drawn, clockwise from the dealer. */
  order: string[] | null; onOrder: (order: string[] | null) => void;
  /** The game was started on the startup page: its players, deck and rules. Read once, when the game starts. */
  setup?: LocalMauveSetupConfig;
  onExit: () => void; onDealing: (v: boolean) => void;
}) {
  const [no] = useState(() => ++games);
  // The six-sided die picks the first dealer (Hong Kong Mahjong has its own way).
  const [dealerDie] = useState(() => (idBy === 'die' || idBy === 'three') && deck?.variant !== 'hk');
  const [habit] = useState(() => newHabit(tiles));
  const [now, setNow] = useState('');
  const hold = testing || running || round !== now;
  const game = useLocalMauveGame({ hold });
  const { state, viewerId, startLocalMauveGame, resetLocalMauve } = game;

  // The identity dice of this page: the game's own rolled identities, with this die. What a match is worth and everything else stays as set in the dev panel.
  // Laid over those settings only while this game runs, and before it starts. A change counts from the next round on.
  useLayoutEffect(() => {
    if (idBy !== 'each') { overrideIdentity(idBy === 'three' ? THREE : seatsAs(order)); return; }
    overrideIdentity(idFaces && {
      enabled: true, family: 'rolled', dieColor: true, dieShape: true, dieFill: true, dieCount: false, facesPerValue: 1, cloverFaces: idFaces.filter((f) => f.kind === 'clover').length,
      animOn: false, // the dice roll on the table
    });
  }, [idFaces, idBy, order]);
  useEffect(() => () => overrideIdentity(null), []);

  // Drawing for the first dealer. The game is set up behind it, so its whole screen is there, and starts afresh with the dealer who was drawn.
  const [draw, setDraw] = useState<DealerDraw | null>(null), [open, setOpen] = useState(false);
  const drawNow = useRef<DealerDraw | null>(null), begin = useRef<(firstDealer?: number) => void>(() => {});
  const putDraw = useCallback((d: DealerDraw | null) => { drawNow.current = d; setDraw(d); }, []);
  const ask = useMemo((): DealerAsk => ({
    now: () => {
      return shownOf(drawNow.current!, tiles);
    },
    take: (place) => putDraw(takeDealerTile(drawNow.current!, 0, place)),
    next: () => putDraw(botDraws(drawNow.current!)),
    open: () => setOpen(true),
    done: () => { const d = drawNow.current; if (!d) return;
      const o = orderOf(d) as [string, string, string];
      overrideIdentity(seatsAs(o)); onOrder(o); // before the round is set up
      begin.current(drawnDealer(d) ?? undefined); putDraw(null);
    },
  }), [tiles, putDraw, onOrder]);

  // The same setup the lobby starts with: its defaults, then the dev panel's game settings. Always four players, for the four sides of the table.
  useEffect(() => {
    const before = activeDeckGame();
    const wasMuted = soundFX.isMuted();
    const d = devGame(getDevValues()).def, hints = getDevValues().chkGsHints !== false;
    begin.current = (firstDealer) => startLocalMauveGame(setup ? { ...setup, firstDealer, showRulesOnScreen: false, centerDiscardPool: true } : {
      firstDealer,
      playMode: 'solo', playerNames: ['You', '', '', ''],
      presetId: d.Preset ?? 'standard_12', minWinPoints: d.MinWinPoints ?? MAUVE_SCORING.minWinPointsDefault, maxPoints: MAUVE_SCORING.maxPointsDefault,
      specialCopiesPerTile: d.SpecialCopies ?? MAUVE_SCORING.specialCopiesDefault,
      allDifferentNextPlayerOnly: d.AllDifferentNextOnly ?? true, allDifferentCountsPoints: d.AllDifferentPoints ?? false,
      showRulesOnScreen: false, // it would lie over the table; the Guide button opens it
      helperEnabledByIndex: [hints, hints, hints, hints],
      centerDiscardPool: true, centerDiscardSorted: d.CenterSorted ?? false, colorCodeDiscardsByPlayer: hints && (d.ColorCodeDiscards ?? true),
      clock: {
        ...DEFAULT_MAUVE_CLOCK,
        ...(d.ClockEnabled !== undefined ? { enabled: d.ClockEnabled } : {}), ...(d.TurnSeconds !== undefined ? { turnSeconds: d.TurnSeconds } : {}),
        ...(d.DrawSeconds !== undefined ? { drawSeconds: d.DrawSeconds } : {}), ...(d.PauseMs !== undefined ? { pauseMs: d.PauseMs } : {}),
        ...(d.ClaimSeconds !== undefined ? { claimSeconds: d.ClaimSeconds } : {}),
      },
      // A deck brings its own hand size and points, as in the main game (App.tsx, deckSetup).
      ...(deck ? {
        deck, presetId: deck.dealSize <= 9 ? 'quick_9' as const : 'standard_12' as const, minWinPoints: deck.scoring.minWinPoints,
        maxPoints: deck.scoring.maxPoints && deck.scoring.maxPoints > 0 ? deck.scoring.maxPoints : 200, allDifferentCountsPoints: deck.allDiff,
      } : {}),
    });
    onOrder(null);
    begin.current(dealerDie ? Math.floor(Math.random() * 4) : undefined);
    if (idBy === 'draw' && activeDeckGame()?.variant !== 'hk') putDraw(newDraw(tiles));
    return () => {
      resetLocalMauve();
      setDeckGame(before); // a game waiting on the main page keeps its deck
      soundFX.setMuted(wasMuted);
      scene.leaveGame();
    };
    // Once per game: another deck starts another PlayLayer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const root = useRef<HTMLDivElement>(null);
  const live = useRef<{ hand: MauveTile[]; newId?: string | null; full: number }>({ hand: [], full: 13 });
  const viewer = state?.players.find((p) => p.id === viewerId);
  live.current = { hand: viewer?.concealedHand ?? [], newId: viewer?.newTileId, full: state ? state.ruleConfig.targetTiles - 1 : 13 };
  /** Where the game's hand shows each tile right now. Also gives that hand the size and place of the table's own hand settings. */
  const slots = useCallback((): Map<string, Slot> => {
    const out = new Map<string, Slot>(), el = root.current;
    if (!el) return out;
    const box = el.getBoundingClientRect(), fit = el.querySelector<HTMLElement>('.mm-fit'), { hand, newId, full } = live.current;
    if (fit) {
      const sp = scene.handSpace(), wide = box.width >= 900, room = fit.clientWidth, air = wide ? 116 : 44;
      const most = (room - air - full * sp.gap) / (full + 1.1);
      const w = Math.max(14, wide ? Math.min(sp.w, most) : most); // a phone needs the whole width
      const free = room - air - (hand.length + 1.1) * (w + sp.gap);
      const put = (k: string, v: number) => { const x = `${Math.round(v * 10) / 10}px`; if (el.style.getPropertyValue(k) !== x) el.style.setProperty(k, x); };
      put('--t3w', w); put('--t3h', (w * sp.h) / sp.w); put('--t3gap', sp.gap); put('--t3low', Math.max(36, sp.low));
      put('--t3x', Math.max(0, Math.min(sp.shift, free / 2)));
    }
    el.querySelectorAll<HTMLElement>('.mm-rack [data-slot]').forEach((s) => {
      const at = s.dataset.slot!.split(':').pop()!, id = at === 'new' ? newId : hand[Number(at)]?.id, t = s.querySelector('[data-tsize]');
      if (!id || !t) return;
      const r = t.getBoundingClientRect();
      if (r.width) out.set(id, { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height, held: s.style.zIndex === '20' });
    });
    return out;
  }, [scene]);

  // Every change of the game goes to the table, which plays it. Tiles moved around in your own hand are followed through `slots` alone.
  const typeOf = useMemo(() => new Map(tiles.map((t, i) => [t.key, i])), [tiles]);
  const sent = useRef('');
  useLayoutEffect(() => {
    if (!state || !viewerId) return;
    const v = viewOf(state, viewerId, typeOf, no, dealerDie, habit);
    const sig = JSON.stringify({ ...v, bag: 0, seats: v.seats.map((x, seat) => ({ hand: seat ? x.hand.map((t) => t.id) : x.hand.map((t) => t.id).sort(), sets: x.sets })) });
    scene.touch();
    if (draw) {
      if (!sent.current) { scene.enterGame(v, slots, ask); sent.current = 'draw'; setNow(v.round); }
      return;
    }
    if (sig === sent.current) return;
    if (!sent.current) scene.enterGame(v, slots); else scene.show(v);
    sent.current = sig;
    setNow(v.round);
  }, [state, viewerId, typeOf, scene, slots, no, draw, ask]);

  const dealing = Boolean(state) && round !== now;
  useEffect(() => { onDealing(dealing && !testing && !draw); return () => onDealing(false); }, [dealing, testing, draw, onDealing]);

  const [muted, setMuted] = useState(() => soundFX.isMuted());
  const [pool, setPool] = useState(false);
  const [rules, setRules] = useState(false);
  const skin = useMemo(() => (state && isDeckMode() ? (activeDeckGame()?.variant === 'hk' ? hkSkin : buildDeckSkin()) : null), [Boolean(state), state?.roundNumber]); // eslint-disable-line react-hooks/exhaustive-deps
  const unseen = useMemo(() => (state && viewerId ? computeUnseenMauveCounts(state, viewerId) : null), [state, viewerId]);
  // While the table catches up, nobody may draw yet.
  // Until the first dealer is drawn, nothing of the round behind it may show.
  const shown = useMemo(() => {
    if (!state || !(hold || draw)) return state;
    const wait = { ...state, drawUnlockAt: Date.now() + 3_600_000 };
    return draw ? { ...wait, identity: undefined, phase: 'TURN_DRAW' as const, winBreakdown: null, logs: [], players: state.players.map((p) => ({ ...p, score: 0 })) } : wait;
  }, [state, hold, draw]);
  if (!shown || !viewerId) return null;
  const hk = shown.ruleConfig.hk;
  const drawn = draw && drawnDealer(draw), said = !draw ? '' : drawn !== null && !open ? 'Everyone turns theirs over' : drawn !== null ? (drawn === 0 ? 'You have the Clover: you deal first' : `${shown.players[drawn].name.replace(' (Bot)', '')} has the Clover and deals first`)
    : mayDraw(draw).includes(0) ? 'Pick a tile. Whoever gets the Clover deals first' : 'The others pick theirs';
  const touch = () => scene.touch();
  const press = (e: PointerEvent) => scene.touch(700, e.buttons > 0);
  return (
    <TileSkinContext.Provider value={skin}>
      <div
        ref={root}
        className={`t3-play ${dealing ? 't3-dealing' : ''} ${testing ? 't3-testing' : ''}`}
        onPointerMove={press} onPointerDown={press} onPointerUp={press} onPointerCancel={press} onPointerOut={touch} onTransitionEnd={touch}
      >
        {hk && (
          <div className="absolute left-3 top-11 z-[5] pointer-events-none rounded-lg bg-[#0C2A1D]/85 border border-white/15 px-2.5 py-1 text-xs leading-5 text-[#DCEBE2]" data-testid="hk-winds">
            <div className="font-bold">{HK_WIND_NAMES[hk.wind]} round · Dealer: {shown.players[hk.dealer]?.name.replace(' (Bot)', '')}</div>
            <div>{shown.players.map((p, i) => `${p.id === viewerId ? 'You' : p.name.replace(' (Bot)', '')}: ${HK_WIND_NAMES[hkSeatWind(hk, i, shown.players.length)]}`).join(' · ')}</div>
          </div>
        )}
        {said && !testing && <div role="status" className="absolute left-1/2 -translate-x-1/2 bottom-12 z-[5] pointer-events-none rounded-lg bg-[#0C2A1D]/90 border border-white/15 px-3 py-1.5 text-sm font-semibold text-[#F2F7F4] whitespace-nowrap">{said}</div>}
        <MauveTableArena
          state={shown} viewerId={viewerId} privacyLockedForId={null} muted={muted}
          onToggleMute={() => { soundFX.setMuted(!muted); setMuted(!muted); }}
          onUnlockPrivacy={game.unlockPrivacy}
          onDrawTile={() => game.performDraw()} onDiscardTile={game.performDiscard} onDeclareWin={game.declareWin}
          onAddKong={game.addKong} onExposeSet={game.exposeSet}
          onClaimWin={() => game.claimWin(viewerId)} onClaimMeld={(kind, ids) => game.claimMeld(viewerId, kind, ids)} onPassClaim={() => game.passClaim(viewerId)}
          onReorderHand={(ids, breaks, free) => game.reorderHand(viewerId, ids, breaks, free)}
          onNextRound={game.nextRound} onLeave={onExit} onOpenTiles={() => setPool(true)} onOpenRules={() => setRules(true)}
          clickTwiceToDiscard
          handGroups
        />
      </div>
      {unseen && <MauveTileBagModal open={pool} onClose={() => setPool(false)} initialCounts={shown.initialTileCounts} unseenCounts={unseen} wallCount={shown.wallCount} />}
      <MauveRulesModal open={rules} onClose={() => setRules(false)} ruleConfig={shown.ruleConfig} />
    </TileSkinContext.Provider>
  );
});
