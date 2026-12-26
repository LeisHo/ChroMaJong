/**
 * "Marked sets": the player right-clicks two tiles of their own hand to say "I am building a set
 * from these". This works out which tile completes each marked pair, what that set is, how many
 * copies are still unseen, and what the whole hand would score if it won with those completions.
 * Purely a private helper: nothing here changes the game state.
 */
import {
  TILE_META_BY_KEY,
  classifyThreeTiles,
  findWinningMauvePartition,
  SET_RULES,
} from './mauveEngine.ts';
import { MAUVE_SCORING, computeMauvePatternBonuses } from './mauveScoring.ts';
import { isDeckMode } from './deckGame.ts';
import { activeScoring } from './mauveProbability.ts';
import type {
  MauveExposedMeld,
  MauveRuleConfig,
  MauveSetKind,
  MauveTile,
  TileTypeKey,
} from './mauveTypes.ts';

export interface MarkedScore {
  total: number;
  meetsMinimum: boolean;
  bonuses: Array<{ label: string; points: number }>;
}

export interface MarkedProjection {
  /** true: the rest of the hand also forms sets, so this is the real score of a winning hand. */
  complete: boolean;
  selfDraw: MarkedScore;
  claim: MarkedScore;
}

export interface MarkedGroupInfo {
  /** The two marked tiles, plus the third when the player marked a whole set. */
  tiles: MauveTile[];
  /** All three tiles are in the hand: nothing to wait for. */
  complete?: boolean;
  completionKey: TileTypeKey | null;
  completionLabel: string | null;
  setKind: MauveSetKind | null;
  setLabel: string | null;
  claimScope: 'any_pong' | 'next_only' | null;
  unseen: number;
  /** What the hand would be worth if only this pair were completed. */
  alone: MarkedProjection | null;
}

export interface MarkedAnalysis {
  groups: MarkedGroupInfo[];
  /** A marked tile still waiting for its partner. */
  pending: MauveTile | null;
  /** All marked groups completed together. */
  combined: MarkedProjection | null;
}

function virtualTile(key: TileTypeKey): MauveTile | null {
  const meta = TILE_META_BY_KEY[key];
  if (!meta) return null;
  return {
    id: `mark_${meta.key}`,
    color: meta.color,
    count: meta.count,
    shape: meta.shape,
    special: meta.special,
    key: meta.key,
  };
}

function subsets<T>(items: T[], size: number, limit = 800): T[][] {
  const out: T[][] = [];
  const cur: T[] = [];
  const rec = (start: number) => {
    if (out.length >= limit) return;
    if (cur.length === size) {
      out.push([...cur]);
      return;
    }
    for (let i = start; i < items.length; i++) {
      if (items.length - i < size - cur.length) break;
      cur.push(items[i]);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

type Triple = [MauveTile, MauveTile, MauveTile];

function projectHand(
  hand: MauveTile[],
  exposed: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  triples: Triple[]
): MarkedProjection | null {
  if (triples.length === 0) return null;
  const exposedCount = exposed.reduce((s, m) => s + m.tiles.length, 0);
  const target = ruleConfig.targetTiles + exposed.filter((m) => m.tiles.length > 3).length - exposedCount;
  const need = target - 3 * triples.length;
  if (need < 0) return null;
  const handIds = new Set(hand.map((t) => t.id));
  const markedIds = new Set(triples.flatMap((t) => [t[0].id, t[1].id, ...(handIds.has(t[2].id) ? [t[2].id] : [])]));
  const rest = hand.filter((t) => !markedIds.has(t.id));
  const fixed = triples.flat();
  const min = ruleConfig.minWinPoints;

  let best: { self: ReturnType<typeof findWinningMauvePartition>; claim: ReturnType<typeof findWinningMauvePartition> } | null = null;
  if (rest.length >= need) {
    for (const pick of subsets(rest, need)) {
      const tiles = [...fixed, ...pick];
      const self = findWinningMauvePartition(tiles, exposed, ruleConfig, { selfDraw: true });
      if (!self) continue;
      const claim = findWinningMauvePartition(tiles, exposed, ruleConfig, { selfDraw: false });
      if (
        !best ||
        Number(self.meetsThreshold) > Number(best.self!.meetsThreshold) ||
        (self.meetsThreshold === best.self!.meetsThreshold && self.totalSetPoints > best.self!.totalSetPoints)
      ) {
        best = { self, claim };
      }
    }
  }
  if (best && best.self) {
    const toScore = (r: NonNullable<typeof best.self>): MarkedScore => ({
      total: r.totalSetPoints,
      meetsMinimum: r.meetsThreshold,
      bonuses: [
        ...(r.score.concealedBonus ? [{ label: 'Concealed', points: r.score.concealedBonus }] : []),
        ...(r.score.selfDrawBonus ? [{ label: 'Self-draw', points: r.score.selfDrawBonus }] : []),
        ...r.score.handBonuses,
      ],
    });
    const selfScore = toScore(best.self);
    const claimScore = best.claim ? toScore(best.claim) : { ...selfScore, total: selfScore.total - best.self.score.selfDrawBonus };
    return { complete: true, selfDraw: selfScore, claim: claimScore };
  }

  // The rest of the hand is not complete yet. Project conservatively: count the value patterns
  // (single color, two numbers, ...) over everything you would hold, and leave out the set-type
  // bonuses (all 1-match, Triple tiers, ...) until the whole hand is made of sets.
  const exposedTiles = exposed.flatMap((m) => m.tiles);
  const heldTiles = [...fixed, ...rest, ...exposedTiles];
  const valuePatterns = computeMauvePatternBonuses(
    [{ setKind: 'set_1same', tiles: heldTiles }],
    ruleConfig
  ).filter((b) => /^(Single |2 (Colors|Numbers|Shapes|Fills))/.test(b.label));
  const concealed = exposed.every((m) => m.concealedKong);
  // The deck's own Concealed / Self-draw / Win points (the built-in ones only without a deck).
  const S = isDeckMode() ? activeScoring() : MAUVE_SCORING;
  const mk = (selfDraw: boolean): MarkedScore => {
    const bonuses = [
      ...(concealed && S.concealed ? [{ label: 'Concealed', points: S.concealed }] : []),
      ...(selfDraw && S.selfDraw ? [{ label: 'Self-draw', points: S.selfDraw }] : []),
      ...(S.baseWinPoints ? [{ label: 'Win', points: S.baseWinPoints }] : []),
      ...valuePatterns,
    ];
    const total = bonuses.reduce((n, b) => n + b.points, 0);
    return { total, meetsMinimum: total >= min, bonuses };
  };
  return { complete: false, selfDraw: mk(true), claim: mk(false) };
}

export interface MarkOption {
  key: TileTypeKey;
  label: string;
  setKind: MauveSetKind;
  setLabel: string;
  claimScope: 'any_pong' | 'next_only';
  unseen: number;
}

/** Every tile that would turn this pair into a set. */
export function getMarkOptions(
  a: MauveTile,
  b: MauveTile,
  unseenCounts: Record<TileTypeKey, number>,
  ruleConfig: MauveRuleConfig
): MarkOption[] {
  // Try every tile type as the third tile: works for the standard deck and for any sketcher deck
  // (where a pair can have several thirds, including a third identical tile).
  const out: MarkOption[] = [];
  for (const key of Object.keys(TILE_META_BY_KEY)) {
    const vt = virtualTile(key);
    const rule = vt ? classifyThreeTiles(a, b, vt, ruleConfig) : null;
    if (!vt || !rule) continue;
    out.push({
      key,
      label: TILE_META_BY_KEY[key].label,
      setKind: rule.kind,
      setLabel: rule.label ?? SET_RULES[rule.kind].label,
      claimScope: SET_RULES[rule.kind].claimScope,
      unseen: unseenCounts[key] ?? 0,
    });
  }
  // Most available first; an identical third (Triple) is listed before the rest on ties.
  return out.sort((x, y) => y.unseen - x.unseen);
}

export interface MarkedPair {
  tileIds: [string, string];
  /** A third tile of the hand, when the player marked a whole set (3 tiles). */
  thirdId?: string;
  /** The tile the player chose to wait for (null: use the only possible one). */
  completionKey?: TileTypeKey | null;
}

/** Works out each pair's chosen completion and what the whole hand would score. */
export function analyzeMarkedGroups(
  hand: MauveTile[],
  exposed: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  unseenCounts: Record<TileTypeKey, number>,
  pairs: MarkedPair[]
): MarkedAnalysis {
  const byId = new Map(hand.map((t) => [t.id, t]));
  const groups: MarkedGroupInfo[] = [];
  const triples: Triple[] = [];
  for (const pair of pairs) {
    const a = byId.get(pair.tileIds[0]);
    const b = byId.get(pair.tileIds[1]);
    if (!a || !b) continue;
    const c = pair.thirdId ? byId.get(pair.thirdId) : undefined;
    if (c) {
      const rule = classifyThreeTiles(a, b, c, ruleConfig);
      if (rule) {
        const triple: Triple = [a, b, c];
        triples.push(triple);
        groups.push({
          tiles: [a, b, c],
          complete: true,
          completionKey: c.key ?? null,
          completionLabel: null,
          setKind: rule.kind,
          setLabel: rule.label ?? SET_RULES[rule.kind].label,
          claimScope: SET_RULES[rule.kind].claimScope,
          unseen: 0,
          alone: projectHand(hand, exposed, ruleConfig, [triple]),
        });
        continue;
      }
    }
    const options = getMarkOptions(a, b, unseenCounts, ruleConfig);
    const chosen = options.find((o) => o.key === pair.completionKey) ?? options[0];
    const vt = chosen ? virtualTile(chosen.key) : null;
    if (!chosen || !vt) {
      groups.push({
        tiles: [a, b],
        completionKey: null,
        completionLabel: null,
        setKind: null,
        setLabel: null,
        claimScope: null,
        unseen: 0,
        alone: null,
      });
      continue;
    }
    const triple: Triple = [a, b, vt];
    triples.push(triple);
    groups.push({
      tiles: [a, b],
      completionKey: chosen.key,
      completionLabel: chosen.label,
      setKind: chosen.setKind,
      setLabel: chosen.setLabel,
      claimScope: chosen.claimScope,
      unseen: chosen.unseen,
      alone: projectHand(hand, exposed, ruleConfig, [triple]),
    });
  }
  return {
    groups,
    pending: null,
    combined: triples.length > 1 ? projectHand(hand, exposed, ruleConfig, triples) : null,
  };
}
