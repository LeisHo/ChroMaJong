/**
 * Seat and rolled identities (dev panel group "Identity & Dealer").
 *
 * A separate layer on top of the game: it never writes to a deck, never touches odds or saves and is skipped completely
 * when the master switch is off. A round only carries an `IdentityState` (MauveRoomState.identity) while it is on; the win
 * screen adds the bonus as its own lines. Turning it off again leaves every score, deck and result exactly as before.
 *
 * Two families (one active at a time):
 *  - "seats": a die decides the dealer; the dealer is the Clover, then clockwise Swirl, Plus, Squiggle (order is a setting).
 *    Every seat except the dealer inherits the color and fill of its special.
 *  - "rolled": one die per player (a face for every property value, plus 0..n Clover faces) gives a single value as identity.
 *    Style A: everyone rolls. Style B: the rotating dealer is the Clover and the others keep their rolled value.
 *
 * Everything here is pure (no React, no storage), so it can be tested on its own and used by the server too.
 */
import { TILE_META, PROPS, VALUE_OPTIONS } from './deckConfig.ts';
import { activeDeckGame, isDeckMode } from './deckGame.ts';
import type { MauveTile } from './mauveTypes.ts';

// ---------------------------------------------------------------- settings

/** 'three': everyone rolls a color, a shape and a fill die and has those three values (chosen on the 3D table only, not in the dev panel). */
export type IdFamily = 'seats' | 'rolled' | 'roles' | 'three';
export type IdRolesScope = 'own' | 'shared';
export type IdRollTiming = 'cycle' | 'round';
export type IdStyle = 'A' | 'B';
export type IdSpecialsInChecks = 'skip' | 'own' | 'break';

export interface IdentitySettings {
  enabled: boolean;
  family: IdFamily;
  // schedule
  rollTiming: IdRollTiming;
  cycleRounds: number;
  // dealer
  dealerPick: 'random' | 'fixed';
  dealerSeat: number;
  dealerMoves: boolean;
  dealerKeeps: boolean;
  dealerStarts: boolean;
  // seat identities
  dealerSpecial: string;
  seatOrder: [string, string, string];
  seatExtra: 'none' | 'repeat';
  // seat bonuses
  seatTripleOn: boolean;
  seatTriplePts: number;
  seatQuadOn: boolean;
  seatQuadPts: number;
  seatColorOn: boolean;
  seatColorPts: number;
  seatFillOn: boolean;
  seatFillPts: number;
  seatStack: boolean;
  seatSetColorOn: boolean;
  seatSetColorPts: number;
  seatSetFillOn: boolean;
  seatSetFillPts: number;
  // rolled die
  style: IdStyle;
  styleBClover: 'replace' | 'stack';
  dieColor: boolean;
  dieShape: boolean;
  dieFill: boolean;
  dieCount: boolean;
  cloverFaces: number;
  facesPerValue: number;
  noDuplicates: boolean;
  cloverRepeat: boolean;
  rollRotate: boolean;
  // property roles (dealer = Clover; clockwise from the dealer Color, Shape, Fill each roll a die for their property)
  rolesScope: IdRolesScope;
  rolesOrder: [string, string, string];
  rolesFacesPerValue: number;
  rolesCloverPts: number;
  rolesCloverStackPts: number;
  rolesDealerStacks: boolean;
  rolesPts: number;
  rolesOwnBonus: boolean;
  rolesOwnPts: number;
  rolesHandOn: boolean;
  rolesSetOn: boolean;
  rolesStack: boolean;
  // rolled bonuses
  valHandOn: boolean;
  valHandPts: number;
  valSetOn: boolean;
  valSetPts: number;
  valStack: boolean;
  // clover points
  cloverDealerPts: number;
  cloverStackPts: number;
  cloverRolledPts: number;
  cloverRolledManyPts: number;
  cloverManyFaces: number;
  cloverQuadExtra: number;
  /** 'ontop': the listed Clover points are added to what the deck already pays; 'total': the listed points are the whole pay. */
  cloverMode: 'ontop' | 'total';
  /** What the deck itself pays for a Clover set (used only by 'total'). */
  cloverDeckPts: number;
  // what counts in a check
  specialsInChecks: IdSpecialsInChecks;
  pairCounts: boolean;
  minTiles: number;
  // scoring layer
  bonusOnDealt: boolean;
  bonusCap: boolean;
  /** The identity bonus counts toward the minimum win points. */
  bonusCountsToMin: boolean;
  bonusMax: number;
  // bots
  botOn: boolean;
  botKeep: number;
  botClaimOwn: boolean;
  // display
  showBadges: boolean;
  showOthers: boolean;
  badgeSize: number;
  showDealerChip: boolean;
  // roll animation and sound
  animOn: boolean;
  animSkip: boolean;
  animAuto: boolean;
  animSpeed: number;
  animTumbleMs: number;
  animHoldMs: number;
  animGapMs: number;
  animEndMs: number;
  animDieSize: number;
  animBounces: number;
  animBounceHeight: number;
  animSpin: number;
  animSeats: boolean;
  soundVol: number;
  soundVariety: boolean;
  soundRateVar: number;
}

export const ID_DEFAULTS: IdentitySettings = {
  enabled: false,
  family: 'seats',
  rollTiming: 'cycle',
  cycleRounds: 0,
  dealerPick: 'random',
  dealerSeat: 1,
  dealerMoves: true,
  dealerKeeps: false,
  dealerStarts: false,
  dealerSpecial: 'clover',
  seatOrder: ['swirl', 'plus', 'squiggle'],
  seatExtra: 'none',
  seatTripleOn: true,
  seatTriplePts: 1,
  seatQuadOn: true,
  seatQuadPts: 1,
  seatColorOn: true,
  seatColorPts: 1,
  seatFillOn: true,
  seatFillPts: 1,
  seatStack: true,
  seatSetColorOn: false,
  seatSetColorPts: 1,
  seatSetFillOn: false,
  seatSetFillPts: 1,
  style: 'A',
  styleBClover: 'replace',
  dieColor: true,
  dieShape: true,
  dieFill: true,
  dieCount: true,
  cloverFaces: 0,
  facesPerValue: 1,
  noDuplicates: false,
  cloverRepeat: true,
  rollRotate: false,
  rolesScope: 'own',
  rolesOrder: ['color', 'shape', 'fill'],
  rolesFacesPerValue: 2,
  rolesCloverPts: 3,
  rolesCloverStackPts: 2,
  rolesDealerStacks: false,
  rolesPts: 1,
  rolesOwnBonus: true,
  rolesOwnPts: 2,
  rolesHandOn: true,
  rolesSetOn: false,
  rolesStack: true,
  valHandOn: true,
  valHandPts: 1,
  valSetOn: false,
  valSetPts: 1,
  valStack: true,
  cloverDealerPts: 2,
  cloverStackPts: 1,
  cloverRolledPts: 2,
  cloverRolledManyPts: 1,
  cloverManyFaces: 3,
  cloverQuadExtra: 0,
  cloverMode: 'ontop',
  cloverDeckPts: 2,
  specialsInChecks: 'skip',
  pairCounts: true,
  minTiles: 3,
  bonusOnDealt: false,
  bonusCap: false,
  bonusCountsToMin: false,
  bonusMax: 0,
  botOn: true,
  botKeep: 25,
  botClaimOwn: true,
  showBadges: true,
  showOthers: true,
  badgeSize: 22,
  showDealerChip: true,
  animOn: true,
  animSkip: true,
  animAuto: true,
  animSpeed: 100,
  animTumbleMs: 1400,
  animHoldMs: 900,
  animGapMs: 400,
  animEndMs: 800,
  animDieSize: 170,
  animBounces: 4,
  animBounceHeight: 100,
  animSpin: 100,
  animSeats: true,
  soundVol: 100,
  soundVariety: true,
  soundRateVar: 8,
};

type Vals = Record<string, string | number | boolean>;
const num = (v: Vals, id: string, d: number): number => {
  const x = v[id];
  return typeof x === 'number' && Number.isFinite(x) ? x : d;
};
const bool = (v: Vals, id: string, d: boolean): boolean => (typeof v[id] === 'boolean' ? (v[id] as boolean) : d);
const pick = <T extends string>(v: Vals, id: string, ok: readonly T[], d: T): T => (typeof v[id] === 'string' && (ok as readonly string[]).includes(v[id] as string) ? (v[id] as T) : d);
const sym = (v: Vals, id: string, d: string): string => (typeof v[id] === 'string' && v[id] !== '' ? (v[id] as string) : d);

/** The dev panel's flat control map -> typed settings. A missing control falls back to its default, so old saves just work. */
export function readIdentitySettings(v: Vals): IdentitySettings {
  const D = ID_DEFAULTS;
  return {
    enabled: bool(v, 'chkIdEnabled', D.enabled),
    family: pick(v, 'selectIdFamily', ['seats', 'rolled', 'roles'], D.family),
    rollTiming: pick(v, 'selectIdRollTiming', ['cycle', 'round'], D.rollTiming),
    cycleRounds: Math.max(0, Math.round(num(v, 'sliderIdCycleRounds', D.cycleRounds))),
    dealerPick: pick(v, 'selectIdDealerPick', ['random', 'fixed'], D.dealerPick),
    dealerSeat: Math.max(1, Math.round(num(v, 'sliderIdDealerSeat', D.dealerSeat))),
    dealerMoves: bool(v, 'chkIdDealerMoves', D.dealerMoves),
    dealerKeeps: bool(v, 'chkIdDealerKeeps', D.dealerKeeps),
    dealerStarts: bool(v, 'chkIdDealerStarts', D.dealerStarts),
    dealerSpecial: sym(v, 'selectIdDealerSpecial', D.dealerSpecial),
    seatOrder: [sym(v, 'selectIdSeat1', D.seatOrder[0]), sym(v, 'selectIdSeat2', D.seatOrder[1]), sym(v, 'selectIdSeat3', D.seatOrder[2])],
    seatExtra: pick(v, 'selectIdSeatExtra', ['none', 'repeat'], D.seatExtra),
    seatTripleOn: bool(v, 'chkIdSeatTripleOn', D.seatTripleOn),
    seatTriplePts: num(v, 'sliderIdSeatTriplePts', D.seatTriplePts),
    seatQuadOn: bool(v, 'chkIdSeatQuadOn', D.seatQuadOn),
    seatQuadPts: num(v, 'sliderIdSeatQuadPts', D.seatQuadPts),
    seatColorOn: bool(v, 'chkIdSeatColorOn', D.seatColorOn),
    seatColorPts: num(v, 'sliderIdSeatColorPts', D.seatColorPts),
    seatFillOn: bool(v, 'chkIdSeatFillOn', D.seatFillOn),
    seatFillPts: num(v, 'sliderIdSeatFillPts', D.seatFillPts),
    seatStack: bool(v, 'chkIdSeatStack', D.seatStack),
    seatSetColorOn: bool(v, 'chkIdSeatSetColorOn', D.seatSetColorOn),
    seatSetColorPts: num(v, 'sliderIdSeatSetColorPts', D.seatSetColorPts),
    seatSetFillOn: bool(v, 'chkIdSeatSetFillOn', D.seatSetFillOn),
    seatSetFillPts: num(v, 'sliderIdSeatSetFillPts', D.seatSetFillPts),
    style: pick(v, 'selectIdStyle', ['A', 'B'], D.style),
    styleBClover: pick(v, 'selectIdStyleBClover', ['replace', 'stack'], D.styleBClover),
    dieColor: bool(v, 'chkIdDieColor', D.dieColor),
    dieShape: bool(v, 'chkIdDieShape', D.dieShape),
    dieFill: bool(v, 'chkIdDieFill', D.dieFill),
    dieCount: bool(v, 'chkIdDieCount', D.dieCount),
    cloverFaces: Math.max(0, Math.round(num(v, 'sliderIdCloverFaces', D.cloverFaces))),
    facesPerValue: Math.max(1, Math.round(num(v, 'sliderIdFacesPerValue', D.facesPerValue))),
    noDuplicates: bool(v, 'chkIdNoDuplicates', D.noDuplicates),
    cloverRepeat: bool(v, 'chkIdCloverRepeat', D.cloverRepeat),
    rollRotate: bool(v, 'chkIdRollRotate', D.rollRotate),
    rolesScope: pick(v, 'selectIdRolesScope', ['own', 'shared'], D.rolesScope),
    rolesOrder: [sym(v, 'selectIdRole1', D.rolesOrder[0]), sym(v, 'selectIdRole2', D.rolesOrder[1]), sym(v, 'selectIdRole3', D.rolesOrder[2])],
    rolesFacesPerValue: Math.max(1, Math.round(num(v, 'sliderIdRolesFaces', D.rolesFacesPerValue))),
    rolesCloverPts: num(v, 'sliderIdRolesCloverPts', D.rolesCloverPts),
    rolesCloverStackPts: num(v, 'sliderIdRolesCloverStackPts', D.rolesCloverStackPts),
    rolesDealerStacks: bool(v, 'chkIdRolesDealerStacks', D.rolesDealerStacks),
    rolesPts: num(v, 'sliderIdRolesPts', D.rolesPts),
    rolesOwnBonus: bool(v, 'chkIdRolesOwnBonus', D.rolesOwnBonus),
    rolesOwnPts: num(v, 'sliderIdRolesOwnPts', D.rolesOwnPts),
    rolesHandOn: bool(v, 'chkIdRolesHandOn', D.rolesHandOn),
    rolesSetOn: bool(v, 'chkIdRolesSetOn', D.rolesSetOn),
    rolesStack: bool(v, 'chkIdRolesStack', D.rolesStack),
    valHandOn: bool(v, 'chkIdValHandOn', D.valHandOn),
    valHandPts: num(v, 'sliderIdValHandPts', D.valHandPts),
    valSetOn: bool(v, 'chkIdValSetOn', D.valSetOn),
    valSetPts: num(v, 'sliderIdValSetPts', D.valSetPts),
    valStack: bool(v, 'chkIdValStack', D.valStack),
    cloverDealerPts: num(v, 'sliderIdCloverDealerPts', D.cloverDealerPts),
    cloverStackPts: num(v, 'sliderIdCloverStackPts', D.cloverStackPts),
    cloverRolledPts: num(v, 'sliderIdCloverRolledPts', D.cloverRolledPts),
    cloverRolledManyPts: num(v, 'sliderIdCloverRolledManyPts', D.cloverRolledManyPts),
    cloverManyFaces: Math.max(1, Math.round(num(v, 'sliderIdCloverManyFaces', D.cloverManyFaces))),
    cloverQuadExtra: num(v, 'sliderIdCloverQuadExtra', D.cloverQuadExtra),
    cloverMode: pick(v, 'selectIdCloverMode', ['ontop', 'total'], D.cloverMode),
    cloverDeckPts: num(v, 'sliderIdCloverDeckPts', D.cloverDeckPts),
    specialsInChecks: pick(v, 'selectIdSpecialsInChecks', ['skip', 'own', 'break'], D.specialsInChecks),
    pairCounts: bool(v, 'chkIdPairCounts', D.pairCounts),
    minTiles: Math.max(0, Math.round(num(v, 'sliderIdMinTiles', D.minTiles))),
    bonusOnDealt: bool(v, 'chkIdBonusOnDealt', D.bonusOnDealt),
    bonusCap: bool(v, 'chkIdBonusCap', D.bonusCap),
    bonusCountsToMin: bool(v, 'chkIdBonusCountsToMin', D.bonusCountsToMin),
    bonusMax: Math.max(0, num(v, 'sliderIdBonusMax', D.bonusMax)),
    botOn: bool(v, 'chkIdBotOn', D.botOn),
    botKeep: Math.max(0, num(v, 'sliderIdBotKeep', D.botKeep)),
    botClaimOwn: bool(v, 'chkIdBotClaimOwn', D.botClaimOwn),
    showBadges: bool(v, 'chkIdShowBadges', D.showBadges),
    showOthers: bool(v, 'chkIdShowOthers', D.showOthers),
    badgeSize: Math.max(8, num(v, 'sliderIdBadgeSize', D.badgeSize)),
    showDealerChip: bool(v, 'chkIdShowDealerChip', D.showDealerChip),
    animOn: bool(v, 'chkIdAnimOn', D.animOn),
    animSkip: bool(v, 'chkIdAnimSkip', D.animSkip),
    animAuto: bool(v, 'chkIdAnimAuto', D.animAuto),
    animSpeed: Math.max(1, num(v, 'sliderIdAnimSpeed', D.animSpeed)),
    animTumbleMs: Math.max(0, num(v, 'sliderIdAnimTumble', D.animTumbleMs)),
    animHoldMs: Math.max(0, num(v, 'sliderIdAnimHold', D.animHoldMs)),
    animGapMs: Math.max(0, num(v, 'sliderIdAnimGap', D.animGapMs)),
    animEndMs: Math.max(0, num(v, 'sliderIdAnimEnd', D.animEndMs)),
    animDieSize: Math.max(40, num(v, 'sliderIdAnimDieSize', D.animDieSize)),
    animBounces: num(v, 'sliderIdAnimBounces', D.animBounces),
    animBounceHeight: num(v, 'sliderIdAnimBounceHeight', D.animBounceHeight),
    animSpin: num(v, 'sliderIdAnimSpin', D.animSpin),
    animSeats: bool(v, 'chkIdAnimSeats', D.animSeats),
    soundVol: Math.max(0, num(v, 'sliderIdSoundVol', D.soundVol)),
    soundVariety: bool(v, 'chkIdSoundVariety', D.soundVariety),
    soundRateVar: Math.max(0, num(v, 'sliderIdSoundRateVar', D.soundRateVar)),
  };
}

// ---------------------------------------------------------------- the state kept on a round

/** One piece of a player's identity (Style B can stack a Clover on a rolled value). */
export type IdPart =
  | { t: 'seat'; symbol: string; color?: string; fill?: string; fillWild?: boolean }
  | { t: 'clover'; symbol: string; source: 'dealer' | 'rolled'; stacked: boolean }
  | { t: 'value'; prop: string; value: string }
  | { t: 'role'; prop: string; value: string };

export interface PlayerIdentity {
  parts: IdPart[];
  dealer: boolean;
}

export interface IdentityRoll {
  /** Unique per roll: the screen plays each roll's animation once. */
  id: string;
  /** The round this roll was made for. */
  round: number;
  /** Counts up with every new roll so the screen plays the animation once per roll. */
  seq: number;
  /** Seat of the dealer (rolled on a die with one side per seat), or null when no dealer was rolled. */
  dealerRoll: number | null;
  dealerSides: number;
  /** Faces rolled by each player (index into the die), in seat order, or null when nobody rolled a die. */
  faces: number[] | null;
  /** The identity each face of the die stands for (what the animation draws). */
  dieFaces: DieFace[];
  /** Property roles: the d6 each role holder rolled (faces are values, each on `rolesFacesPerValue` faces). */
  roleDice?: Array<{ seat: number; prop: string; faceValues: string[]; face: number }>;
  /** Three dice each: every throw, in order. */
  three?: ThreeRoll;
}

/** A value everybody can score from in a property-roles cycle. */
export interface SharedValue {
  prop: string;
  value: string;
}

export type DieFace = { kind: 'value'; prop: string; value: string } | { kind: 'clover' };

export interface IdentityState {
  v: 1;
  family: IdFamily;
  round: number;
  cycle: number;
  roundInCycle: number;
  dealer: number | null;
  rotation: number;
  /** Face index rolled by each player this cycle (rolled family), before the pass-around shift. */
  faces: number[];
  cloverFaces: number;
  /** Property roles: the values rolled for this cycle (they stay while the roles move with the dealer). */
  shared: SharedValue[] | null;
  players: PlayerIdentity[];
  roll: IdentityRoll | null;
  dealerStarts: boolean;
}

// ---------------------------------------------------------------- three dice each

export const THREE_PROPS = ['color', 'shape', 'fill'];
/** `values` = what each player ends up with, `throws` = every throw: who, and what the dice thrown showed (null = that die stays). Both in the order of THREE_PROPS. */
export interface ThreeRoll { values: string[][]; throws: Array<{ player: number; shown: Array<string | null> }> }
/**
 * Everyone in `order` rolls the three dice. A value somebody has already is rolled again, die by die, until it is a free one (Leis, 12-25).
 * Whoever comes when all values of a property are taken keeps what they roll.
 */
export function rollThree(order: number[], values: string[][], rng: () => number = Math.random): ThreeRoll {
  const out: ThreeRoll = { values: order.map(() => []), throws: [] }, taken = values.map(() => new Set<string>());
  for (const player of order) {
    const own: string[] = values.map(() => '');
    for (let open = values.map((_v, i) => i).filter((i) => values[i].length); open.length;) {
      const shown = values.map((list, i) => (open.includes(i) ? list[Math.floor(rng() * list.length)] : null));
      out.throws.push({ player, shown });
      open = open.filter((i) => { own[i] = shown[i]!; return taken[i].has(own[i]) && taken[i].size < values[i].length; });
    }
    own.forEach((v, i) => taken[i].add(v));
    out.values[player] = own;
  }
  return out;
}

// ---------------------------------------------------------------- the die

/** Faces of the single die: one per property value (times "faces per value"), then the Clover faces. */
export function buildDieFaces(S: IdentitySettings): DieFace[] {
  const out: DieFace[] = [];
  const allowed: Record<string, boolean> = { color: S.dieColor, shape: S.dieShape, fill: S.dieFill, count: S.dieCount };
  for (const p of PROPS) {
    if (allowed[p] === false) continue;
    for (const v of standardValues(p)) for (let k = 0; k < S.facesPerValue; k++) out.push({ kind: 'value', prop: p, value: v });
  }
  for (let i = 0; i < S.cloverFaces; i++) out.push({ kind: 'clover' });
  return out;
}

/** Values of a property that ordinary (non-special) tiles carry, in the deck's own order. */
export function standardValues(prop: string): string[] {
  const have = new Set<string>();
  for (const m of Object.values(TILE_META)) if (!m.special && m.props[prop] !== undefined) have.add(m.props[prop]);
  const ordered = (VALUE_OPTIONS[prop] ?? []).map((o) => o.value).filter((v) => have.has(v));
  for (const v of have) if (!ordered.includes(v)) ordered.push(v);
  return ordered;
}

const faceKey = (f: DieFace): string => (f.kind === 'clover' ? 'clover' : `${f.prop}:${f.value}`);

// ---------------------------------------------------------------- planning a round

export interface PlanOpts {
  rng?: () => number;
  /** Seat index of the winner of the round before (for "dealer keeps the deal after winning"). */
  prevWinnerIndex?: number | null;
  /** The first dealer of the game was drawn already (shared/dealerDraw.ts): no die is rolled for that. */
  firstDealer?: number;
}

function deckSpecial(symbol: string): { symbol: string; color?: string; fill?: string; fillWild?: boolean } | null {
  const sp = activeDeckGame()?.cfg.specials.find((s) => s.symbol === symbol);
  return sp ? { symbol: sp.symbol, color: sp.color, fill: sp.fill, fillWild: sp.fillWild } : null;
}

/**
 * The identities for a round. `prev` is the plan of the round before (undefined at the start of a game).
 * Returns undefined when the system is off, so a caller can store the result as-is.
 */
export function planIdentity(prev: IdentityState | undefined, roundNum: number, n: number, S: IdentitySettings, opts: PlanOpts = {}): IdentityState | undefined {
  if (!S.enabled || n < 2 || !isDeckMode()) return undefined;
  const rng = opts.rng ?? Math.random;
  const dieFaces = S.family === 'rolled' ? buildDieFaces(S) : [];
  if (S.family === 'rolled' && dieFaces.length === 0) return undefined;
  const hasDealer = S.family === 'seats' || S.family === 'roles' || S.family === 'three' || S.style === 'B';
  const cycleLen = S.cycleRounds > 0 ? S.cycleRounds : n;
  const cloverFaces = dieFaces.filter((f) => f.kind === 'clover').length;

  const keep = !!prev && prev.family === S.family && S.dealerKeeps && hasDealer && prev.dealer !== null && opts.prevWinnerIndex === prev.dealer && prev.players.length === n;
  // A new cycle (new dealer roll, cycle count up) starts only when the cycle ends. "Roll every round" only re-rolls the identities.
  const newCycle = !prev || prev.family !== S.family || prev.players.length !== n || (prev.faces.length !== n && S.family === 'rolled') || (!keep && prev.roundInCycle + 1 >= cycleLen);
  const reroll = newCycle || (S.rollTiming === 'round' && S.family !== 'seats');

  let cycle: number;
  let roundInCycle: number;
  let dealer: number | null = null;
  let rotation: number;
  let faces: number[];
  let shared: SharedValue[] | null = null;
  let roll: IdentityRoll | null;
  let dealerRoll: number | null = null;

  if (newCycle) {
    cycle = prev ? prev.cycle + 1 : 1;
    roundInCycle = 0;
    if (hasDealer) {
      const drawn = prev ? undefined : opts.firstDealer;
      dealer = drawn ?? (S.dealerPick === 'fixed' ? Math.min(n, Math.max(1, S.dealerSeat)) - 1 : Math.floor(rng() * n));
      dealerRoll = drawn !== undefined || S.dealerPick === 'fixed' ? null : dealer;
    }
  } else {
    cycle = prev!.cycle;
    roundInCycle = keep ? prev!.roundInCycle : prev!.roundInCycle + 1;
    dealer = hasDealer ? (keep || !S.dealerMoves ? prev!.dealer : (((prev!.dealer ?? 0) + 1) % n)) : null;
  }

  if (reroll) {
    rotation = 0;
    const seq = (prev?.roll?.seq ?? 0) + 1;
    faces = S.family === 'rolled' ? rollFaces(n, dieFaces, S, rng) : [];
    roll = { id: `${roundNum}-${seq}-${Math.random().toString(36).slice(2, 8)}`, round: roundNum, seq, dealerRoll, dealerSides: n, faces: S.family === 'rolled' ? faces : null, dieFaces };
    if (S.family === 'three') {
      const order = Array.from({ length: n }, (_x, k) => ((dealer ?? 0) + k) % n);
      roll.three = rollThree(order, THREE_PROPS.map(standardValues), rng);
    }
    if (S.family === 'roles') {
      shared = [];
      roll.roleDice = [];
      for (let k = 0; k < Math.min(3, n - 1); k++) {
        const prop = S.rolesOrder[k];
        const vals = standardValues(prop);
        if (vals.length === 0) continue;
        const faceValues: string[] = [];
        for (const v of vals) for (let j = 0; j < S.rolesFacesPerValue; j++) faceValues.push(v);
        const face = Math.floor(rng() * faceValues.length);
        shared.push({ prop, value: faceValues[face] });
        roll.roleDice.push({ seat: ((dealer ?? 0) + 1 + k) % n, prop, faceValues, face });
      }
    } else if (S.family === 'seats' && dealerRoll === null && !newCycle) {
      roll = prev!.roll;
    }
    // seats only roll the dealer: with no new cycle there is nothing new to show
    if (S.family === 'seats' && !newCycle) roll = prev!.roll;
  } else {
    rotation = prev!.rotation + (S.family === 'rolled' && S.rollRotate && !keep ? 1 : 0);
    faces = prev!.faces;
    shared = prev!.shared;
    roll = prev!.roll;
  }

  const players: PlayerIdentity[] = [];
  for (let i = 0; i < n; i++) {
    const isDealer = dealer === i;
    const parts: IdPart[] = [];
    if (S.family === 'seats') {
      const dist = (i - (dealer ?? 0) + n) % n;
      if (dist === 0) parts.push({ t: 'clover', symbol: S.dealerSpecial, source: 'dealer', stacked: false });
      else {
        const k = dist - 1;
        const symbol = k < 3 ? S.seatOrder[k] : S.seatExtra === 'repeat' ? S.seatOrder[k % 3] : '';
        const sp = symbol ? deckSpecial(symbol) : null;
        if (sp) parts.push({ t: 'seat', ...sp });
      }
    } else if (S.family === 'three') {
      roll?.three?.values[i]?.forEach((value, k) => { if (value) parts.push({ t: 'value', prop: THREE_PROPS[k], value }); });
    } else if (S.family === 'roles') {
      const dist = (i - (dealer ?? 0) + n) % n;
      if (dist === 0) parts.push({ t: 'clover', symbol: S.dealerSpecial, source: 'dealer', stacked: S.rolesDealerStacks });
      else if (dist <= 3) {
        const sv = shared?.find((x) => x.prop === S.rolesOrder[dist - 1]);
        if (sv) parts.push({ t: 'role', prop: sv.prop, value: sv.value });
      }
    } else {
      const face = dieFaces[faces[(((i - rotation) % n) + n) % n]];
      const own: IdPart | null = !face ? null : face.kind === 'clover' ? { t: 'clover', symbol: S.dealerSpecial, source: 'rolled', stacked: false } : { t: 'value', prop: face.prop, value: face.value };
      if (isDealer && S.style === 'B') {
        if (S.styleBClover === 'replace') parts.push({ t: 'clover', symbol: S.dealerSpecial, source: 'dealer', stacked: false });
        else {
          if (own && own.t === 'value') parts.push(own);
          parts.push({ t: 'clover', symbol: S.dealerSpecial, source: 'dealer', stacked: !!own && own.t === 'value' });
        }
      } else if (own) parts.push(own);
    }
    players.push({ parts, dealer: isDealer });
  }
  return { v: 1, family: S.family, round: roundNum, cycle, roundInCycle, dealer, rotation, faces, cloverFaces, shared, players, roll, dealerStarts: S.dealerStarts && hasDealer };
}

/** Everyone rolls the die in seat order. With "no shared values" a player re-rolls until their value is new (like at a real table). */
function rollFaces(n: number, die: DieFace[], S: IdentitySettings, rng: () => number): number[] {
  const out: number[] = [];
  const used = new Set<string>();
  for (let i = 0; i < n; i++) {
    let f = Math.floor(rng() * die.length);
    if (S.noDuplicates) {
      for (let tries = 0; tries < 200; tries++) {
        const key = faceKey(die[f]);
        if (!used.has(key) || (key === 'clover' && S.cloverRepeat)) break;
        f = Math.floor(rng() * die.length);
      }
    }
    used.add(faceKey(die[f]));
    out.push(f);
  }
  return out;
}

/**
 * The color, shape and fill a player stands for, however the identities were set: three dice give all three, a special gives its own (the shape is its
 * symbol, e.g. 'plus'; the Clover has no fill), a single die just the one it showed. A property the player doesn't have is left out.
 */
export function identityValues(st: IdentityState | undefined, playerIndex: number): { color?: string; shape?: string; fill?: string } {
  const out: Record<string, string | undefined> = {};
  for (const p of st?.players[playerIndex]?.parts ?? []) {
    if (p.t === 'value' || p.t === 'role') out[p.prop] = p.value;
    else {
      const sp = p.t === 'seat' ? p : deckSpecial(p.symbol);
      out.color ??= sp?.color; out.shape ??= p.symbol;
      if (p.t === 'seat') out.fill ??= p.fill;
    }
  }
  return out;
}

/** The seat that takes the first turn this round, or null to keep the game's own starter. */
export function identityStarter(st: IdentityState | undefined): number | null {
  return st && st.dealerStarts && st.dealer !== null ? st.dealer : null;
}

// ---------------------------------------------------------------- the bonus layer

export interface IdentityLine {
  label: string;
  points: number;
}
export interface IdentityBonus {
  lines: IdentityLine[];
  total: number;
}
const NONE: IdentityBonus = { lines: [], total: 0 };

export type SetLike = { tiles: Array<Pick<MauveTile, 'key'>> };

/** Display name of a value or symbol, with the deck's own spelling. */
export function valueLabel(prop: string, value: string): string {
  return VALUE_OPTIONS[prop]?.find((o) => o.value === value)?.label ?? value.charAt(0).toUpperCase() + value.slice(1);
}
export function symbolLabel(symbol: string): string {
  return symbol.charAt(0).toUpperCase() + symbol.slice(1);
}

/** How a tile stands against one property value: match, miss, or not counted at all. */
function tileState(key: string, prop: string, value: string, S: IdentitySettings): 'yes' | 'no' | 'skip' {
  const m = TILE_META[key];
  if (!m) return 'no';
  if (!m.special) return m.props[prop] === value ? 'yes' : 'no';
  if (S.specialsInChecks === 'skip') return 'skip';
  if (S.specialsInChecks === 'break') return 'no';
  if (prop === 'color') return m.props.color === value || m.color === value ? 'yes' : 'no';
  if (prop === 'fill') return m.fillWild ? 'yes' : m.specialFill === value ? 'yes' : m.specialFill ? 'no' : 'skip';
  return 'no';
}

/** Every counted tile in the hand matches (at least `minTiles` of them are counted). */
function wholeHand(sets: SetLike[], prop: string, value: string, S: IdentitySettings): boolean {
  let counted = 0;
  for (const s of sets) {
    if (s.tiles.length === 2 && !S.pairCounts) continue;
    for (const t of s.tiles) {
      const st = tileState(t.key, prop, value, S);
      if (st === 'no') return false;
      if (st === 'yes') counted++;
    }
  }
  return counted > 0 && counted >= S.minTiles;
}

/** How many sets (3 or 4 tiles, never the pair) have every counted tile matching. A set of only skipped tiles does not count. */
function matchingSets(sets: SetLike[], prop: string, value: string, S: IdentitySettings): number {
  let n = 0;
  for (const s of sets) {
    if (s.tiles.length < 3) continue;
    let yes = 0;
    let ok = true;
    for (const t of s.tiles) {
      const st = tileState(t.key, prop, value, S);
      if (st === 'no') { ok = false; break; }
      if (st === 'yes') yes++;
    }
    if (ok && yes > 0) n++;
  }
  return n;
}

const isSetOf = (s: SetLike, symbol: string): boolean => s.tiles.length >= 3 && s.tiles.every((t) => TILE_META[t.key]?.special === symbol);

/** Clover set points for this player's Clover part. */
export function cloverPoints(part: Extract<IdPart, { t: 'clover' }>, cloverFaces: number, S: IdentitySettings, family: IdFamily = 'seats'): number {
  if (family === 'roles') return part.stacked ? S.rolesCloverStackPts : S.rolesCloverPts;
  if (part.source === 'dealer') return part.stacked ? S.cloverStackPts : S.cloverDealerPts;
  return cloverFaces >= S.cloverManyFaces ? S.cloverRolledManyPts : S.cloverRolledPts;
}

/**
 * The identity bonus of a winning hand, as separate lines. `playerIndex` is the winner's seat. Never touches the base score:
 * the caller adds the lines to the win breakdown.
 */
export function identityBonus(st: IdentityState | undefined, playerIndex: number, sets: SetLike[], S: IdentitySettings): IdentityBonus {
  if (!S.enabled || !st || !isDeckMode()) return NONE;
  const me = st.players[playerIndex];
  if (!me || me.parts.length === 0) return NONE;
  const lines: IdentityLine[] = [];
  const add = (label: string, points: number) => {
    if (points !== 0) lines.push({ label, points });
  };
  for (const part of me.parts) {
    if (part.t === 'clover') {
      const base = cloverPoints(part, st.cloverFaces, S, st.family);
      for (const s of sets) {
        if (!isSetOf(s, part.symbol)) continue;
        const listed = base + (s.tiles.length >= 4 ? S.cloverQuadExtra : 0);
        // 'total': the deck already paid cloverDeckPts for this set, so the identity line only tops it up to the listed points (never negative).
        const pts = S.cloverMode === 'total' ? Math.max(0, listed - S.cloverDeckPts) : listed;
        add(`${symbolLabel(part.symbol)} set (${part.source === 'dealer' ? 'dealer' : 'rolled'}${S.cloverMode === 'total' ? ', listed total ' + listed : ''})`, pts);
      }
    } else if (part.t === 'seat') {
      for (const s of sets) {
        if (!isSetOf(s, part.symbol)) continue;
        if (s.tiles.length >= 4 ? S.seatQuadOn : S.seatTripleOn) add(`Own ${symbolLabel(part.symbol)} ${s.tiles.length >= 4 ? 'quad' : 'triple'}`, s.tiles.length >= 4 ? S.seatQuadPts : S.seatTriplePts);
      }
      const colorHand = !!part.color && S.seatColorOn && wholeHand(sets, 'color', part.color, S);
      const fillHand = !!part.fill && S.seatFillOn && wholeHand(sets, 'fill', part.fill, S);
      if (colorHand && fillHand && !S.seatStack) {
        if (S.seatColorPts >= S.seatFillPts) add(`Whole hand in my color (${valueLabel('color', part.color!)})`, S.seatColorPts);
        else add(`Whole hand in my fill (${valueLabel('fill', part.fill!)})`, S.seatFillPts);
      } else {
        if (colorHand) add(`Whole hand in my color (${valueLabel('color', part.color!)})`, S.seatColorPts);
        if (fillHand) add(`Whole hand in my fill (${valueLabel('fill', part.fill!)})`, S.seatFillPts);
      }
      if (part.color && S.seatSetColorOn) {
        const k = matchingSets(sets, 'color', part.color, S);
        if (k > 0) add(`${k} ${k === 1 ? 'set' : 'sets'} in my color`, k * S.seatSetColorPts);
      }
      if (part.fill && S.seatSetFillOn) {
        const k = matchingSets(sets, 'fill', part.fill, S);
        if (k > 0) add(`${k} ${k === 1 ? 'set' : 'sets'} in my fill`, k * S.seatSetFillPts);
      }
    } else if (part.t === 'role') {
      // handled below with the shared values
    } else {
      const name = valueLabel(part.prop, part.value);
      const hand = S.valHandOn && wholeHand(sets, part.prop, part.value, S);
      const k = S.valSetOn ? matchingSets(sets, part.prop, part.value, S) : 0;
      if (hand && (S.valStack || k === 0)) add(`Whole hand in my value (${name})`, S.valHandPts);
      else if (hand && k > 0) {
        // not stacking: the better of the two
        if (S.valHandPts >= k * S.valSetPts) add(`Whole hand in my value (${name})`, S.valHandPts);
        else add(`${k} ${k === 1 ? 'set' : 'sets'} in my value (${name})`, k * S.valSetPts);
        continue;
      }
      if (k > 0 && (S.valStack || !hand)) add(`${k} ${k === 1 ? 'set' : 'sets'} in my value (${name})`, k * S.valSetPts);
    }
  }
  if (st.family === 'roles' && st.shared) {
    const own = me.parts.find((p): p is Extract<IdPart, { t: 'role' }> => p.t === 'role');
    // own-only: just the value of my current role. shared: every rolled value (the dealer only when the Clover stacks with them).
    const list = S.rolesScope === 'own' ? (own ? [own] : []) : me.dealer && !S.rolesDealerStacks ? [] : st.shared;
    for (const sv of list) {
      const mine = !!own && own.prop === sv.prop && own.value === sv.value;
      const pts = mine && S.rolesOwnBonus && S.rolesScope === 'shared' ? S.rolesOwnPts : S.rolesPts;
      const name = valueLabel(sv.prop, sv.value);
      const hand = S.rolesHandOn && wholeHand(sets, sv.prop, sv.value, S);
      const k = S.rolesSetOn ? matchingSets(sets, sv.prop, sv.value, S) : 0;
      if (hand && k > 0 && !S.rolesStack) {
        if (pts >= k * pts) add(`Whole hand in ${mine ? 'my role value' : 'a shared value'} (${name})`, pts);
        else add(`${k} sets in ${mine ? 'my role value' : 'a shared value'} (${name})`, k * pts);
        continue;
      }
      if (hand) add(`Whole hand in ${mine ? 'my role value' : 'a shared value'} (${name})`, pts);
      if (k > 0) add(`${k} ${k === 1 ? 'set' : 'sets'} in ${mine ? 'my role value' : 'a shared value'} (${name})`, k * pts);
    }
  }
  let total = lines.reduce((a, l) => a + l.points, 0);
  if (S.bonusMax > 0 && total > S.bonusMax) {
    lines.push({ label: `Identity bonus limited to ${S.bonusMax}`, points: S.bonusMax - total });
    total = S.bonusMax;
  }
  return { lines: lines.map((l) => ({ ...l, label: `Identity: ${l.label}` })), total };
}

// ---------------------------------------------------------------- bots

let settingsProvider: (() => IdentitySettings) | null = null;
/** The app tells shared code (bots) where the live settings are; without it (server, tests) the system counts as off. */
export function setIdentitySettingsProvider(fn: (() => IdentitySettings) | null): void {
  settingsProvider = fn;
}
export function currentIdentitySettings(): IdentitySettings {
  return settingsProvider ? settingsProvider() : ID_DEFAULTS;
}

/**
 * How much a bot wants to keep a tile because it matches its identity (added to the hand score of the hand it keeps).
 * 0 when the system or the bot toggle is off.
 */
export function identityKeepValue(st: IdentityState | undefined, playerIndex: number, key: string, S: IdentitySettings): number {
  if (!S.enabled || !S.botOn || !st || S.botKeep <= 0) return 0;
  const me = st.players[playerIndex];
  const m = TILE_META[key];
  if (!me || !m) return 0;
  let v = 0;
  for (const part of me.parts) {
    if (part.t === 'seat') {
      if (m.special === part.symbol) v += 1;
      else if (!m.special) {
        if (part.color && m.props.color === part.color) v += 0.35;
        if (part.fill && m.props.fill === part.fill) v += 0.35;
      }
    } else if (part.t === 'clover') {
      if (m.special === part.symbol) v += 1;
    } else if (!m.special && m.props[part.prop] === part.value) v += part.t === 'role' && S.rolesScope === 'shared' ? 0.35 : 0.5;
  }
  if (st.family === 'roles' && S.rolesScope === 'shared' && st.shared && !m.special) for (const sv of st.shared) if (m.props[sv.prop] === sv.value && !me.parts.some((p) => p.t === 'role' && p.prop === sv.prop)) v += 0.2;
  return v * S.botKeep;
}

/** Does a bot want this set badly (a set of its own special or Clover)? */
export function identityWantsSet(st: IdentityState | undefined, playerIndex: number, keys: string[], S: IdentitySettings): boolean {
  if (!S.enabled || !S.botOn || !S.botClaimOwn || !st) return false;
  const me = st.players[playerIndex];
  if (!me) return false;
  return me.parts.some((p) => (p.t === 'seat' || p.t === 'clover') && keys.length >= 3 && keys.every((k) => TILE_META[k]?.special === p.symbol));
}

// ---------------------------------------------------------------- the roll, as a sequence of dice for the animation

export type RollStep =
  | { kind: 'dealer'; seat: number; sides: number; face: number }
  | { kind: 'die'; seat: number; faces: DieFace[]; face: number }
  | { kind: 'role'; seat: number; prop: string; faceValues: string[]; face: number };

/** The dice of a new roll in the order they are thrown: the dealer die first, then every player clockwise from the dealer. */
export function buildRollSteps(st: IdentityState, S: IdentitySettings): RollStep[] {
  const roll = st.roll;
  if (!roll) return [];
  const n = st.players.length;
  const steps: RollStep[] = [];
  if (roll.dealerRoll !== null && st.dealer !== null) steps.push({ kind: 'dealer', seat: roll.dealerRoll, sides: roll.dealerSides, face: roll.dealerRoll });
  if (st.family === 'rolled' && roll.faces) {
    const start = st.dealer ?? 0;
    for (let k = 0; k < n; k++) {
      const seat = (start + k) % n;
      // Style B with the Clover replacing the dealer's value: the dealer's own roll would not count, so it is not shown.
      if (S.style === 'B' && S.styleBClover === 'replace' && seat === st.dealer) continue;
      steps.push({ kind: 'die', seat, faces: roll.dieFaces, face: roll.faces[seat] });
    }
  }
  if (st.family === 'roles' && roll.roleDice) for (const d of roll.roleDice) steps.push({ kind: 'role', seat: d.seat, prop: d.prop, faceValues: d.faceValues, face: d.face });
  return steps;
}

/** How long the animation of these steps takes (ms), with the speed setting applied. */
export function rollAnimationMs(steps: RollStep[], S: IdentitySettings): number {
  if (!S.animOn || steps.length === 0) return 0;
  const k = 100 / Math.max(1, S.animSpeed);
  return Math.round((steps.length * (S.animTumbleMs + S.animHoldMs + S.animGapMs) + S.animEndMs) * k);
}

/**
 * Win checks for one player's hand (win, lock, waits, hints) use this copy of the rule config. It carries who the player is, for hand types that need
 * it (your own special, your color), and lets the identity bonus count toward the minimum win points when that setting is on (minBonusFor asks).
 * Without identities the very same config comes back.
 */
export function ruleForPlayer<T extends { identityMin?: { state: IdentityState; playerIndex: number } }>(rc: T, st: IdentityState | undefined, playerIndex: number): T {
  const S = currentIdentitySettings();
  if (!S.enabled || !st || playerIndex < 0) return rc;
  return { ...rc, identityMin: { state: st, playerIndex } };
}

/** Identity points that count toward the minimum for a read hand (0 unless the rule config carries `identityMin`). */
export function minBonusFor(rc: { identityMin?: { state: IdentityState; playerIndex: number } }, sets: SetLike[]): number {
  const im = rc.identityMin;
  if (!im) return 0;
  const S = currentIdentitySettings();
  if (!S.enabled || !S.bonusCountsToMin) return 0;
  return identityBonus(im.state, im.playerIndex, sets, S).total;
}
