import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DraftText } from './DraftText.tsx';
import { applySaves, parseBundle } from './savesBundle.ts';
import { markSamePropSeeded, markSpecialSetsSeeded, seedSamePropStudies, seedSpecialSets, switchOnPlusSpecials, bumpSpecialsTooPoints, zeroSpecialQuad, seedCloverQuad, markCloverQuadSeeded, countQuadsInHandTypes } from './seedStudies.ts';
import {
  ArrowLeft,
  ChevronDown,
  ArrowUpDown,
  Copy as CopyIcon,
  Download,
  GripVertical,
  LayoutGrid,
  Minus,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { TILE_META as TILE_META_BY_KEY, TYPES as ALL_MAUVE_TILE_TYPES, PROP_NAME, VALUE_OPTIONS, DEFAULT_CONFIG, specialGroups, specialIndexOf, moveSpecial, groupDefs, renameSpecialGroup, deleteSpecialGroup, type DeckConfig } from '../../../shared/deckConfig.ts';
import { normalizeScoring, defaultScoring, type DeckScoring } from '../../../shared/deckScoring.ts';
import {
  PROPS,
  defaultSlot,
  activateDeck,
  activeScoring,
  classifyTriple,
  DEFAULT_DECK,
  copiesOf,
  countVector,
  defaultCopiesOf,
  deckSize,
  scoreTileGroups,
  type HandPoints,
  formatOdds,
  oddsContainedInDeal,
  oddsExactDraw,
  TYPE_INDEX,
  type DeckSpec,
  type PropName,
} from '../../../shared/mauveProbability.ts';
import type { MauveSetKind, TileTypeKey } from '../../../shared/mauveTypes.ts';
import { setCacheScope } from './resultCache.ts';
import { mixExceptionKind, type SlotRule } from '../../../shared/mauveProbability.ts';
import type { ClaimRule, CustomSetRule, CustomHandRule } from '../../../shared/deckScoring.ts';
import { SketchTile as MauveTileView } from './SketchTile.tsx';
import { followTilePick, useLookedKey } from './tilePicker.ts';
import { useDevValues, getDevValues } from '../../devpanel/devSettings.ts';
import { buildDeckFile, readDeckFile, importDeckEntries } from './deckFile.ts';
import { ConstructorPanel } from './ConstructorPanel.tsx';
import { GameRulesNotes } from './GameRulesText.tsx';
import { AddTilesPanel } from './AddTilesPanel.tsx';
import { carryExamplesToDeck } from './carryExamples.ts';
import { TileLookPanel } from './TileLookPanel.tsx';
import { RulesPanel } from './RulesPanel.tsx';
import { ScoreBench } from './ScoreBench.tsx';
import { RankHands } from './RankHands.tsx';
import { PlayTest } from './PlayTest.tsx';
import { PlayGame, whyNotPlayable } from './PlayGame.tsx';
import { AllSavesButtons } from './AllSavesButtons.tsx';
import { clearExploreCache, exploreHand, isJackpotKeys } from './handExplorer.ts';
import { CopyHandButton, CopyExampleButton } from './CopyHandButton.tsx';
import { setDeckLookSink, showDeckLook, type TileLook } from './tileLook.ts';
import { showMainDeckLook } from './deckLooks.ts';
import { withOneTimeFixes, notRemovedDeck, STUDY_DECK_ID } from './oneTimeFixes.ts';
import { declareDeckDeleted } from './githubSync.ts';
import { loadPlayableDecks, resolveMainDeck } from '../../deckPlay.ts';
import { analyzeChange, migrateWorkspace, normalizeSpec, scoringWithProps } from './deckMigrate.ts';
import {
  downloadJson,
  loadVariantStore,
  makeUid,
  saveVariantStore,
  type ConstructorStudy,
  type DeckVariant,
  type PlacedTile,
  type StudyKind,
  type StudyRow,
  type Workspace,
} from './sketcherStore.ts';

const CELL_W = 50;
const CELL_H = 66;
const GAP = 4;
const ROW_H = 74;
/** Feature 1 grid: every tile sits in a cell; drops snap to the nearest cell. */
const PITCH_X = CELL_W + GAP;
const PITCH_Y = CELL_H + 10;
/** The special that follows special `j` in its group's display order, skipping the one being moved (null = j is last). */
function afterIndex(cfg: DeckConfig, groupId: string, j: number, moving: number): number | null {
  const gs = specialGroups(cfg);
  const list = ((gs.find((g) => g.id === groupId) ?? (gs.length === 1 ? gs[0] : undefined))?.specials ?? []).filter((x) => x !== cfg.specials[moving]);
  const at = list.indexOf(cfg.specials[j]);
  return at >= 0 && at + 1 < list.length ? cfg.specials.indexOf(list[at + 1]) : null;
}

function cellOf(t: { x: number; y: number }): { col: number; row: number } {
  return { col: Math.max(0, Math.round((t.x - 4) / PITCH_X)), row: Math.max(0, Math.round((t.y - 4) / PITCH_Y)) };
}
function atCell(col: number, row: number): { x: number; y: number } {
  return { x: 4 + col * PITCH_X, y: 4 + row * PITCH_Y };
}
/** Feature 1 spacing: tiles sit in rows; a small fixed gap (steps of GAP_STEP, at most MAX_GAP) can sit before any tile. */
const GAP_STEP = 4;
const MAX_GAP = 20;
const clampGap = (g: number) => (g < 6 ? 0 : Math.max(0, Math.min(MAX_GAP, Math.round(g / GAP_STEP) * GAP_STEP)));

/** Gaps of a row's tiles (sorted by x): the space before each tile beyond the natural packed position. */
function rowGaps(list: PlacedTile[]): number[] {
  const gaps: number[] = [];
  let natural = 4;
  for (const t of list) {
    const g = clampGap(t.x - natural);
    gaps.push(g);
    natural = natural + g + PITCH_X;
  }
  return gaps;
}
function assembleRow(list: PlacedTile[], gaps: number[], y: number): PlacedTile[] {
  let x = 4;
  return list.map((t, i) => {
    x += gaps[i];
    const out = { ...t, x, y };
    x += PITCH_X;
    return out;
  });
}
/** Close empty rows and large gaps: rows become consecutive, gaps small. */
function packDisplay(tiles: PlacedTile[]): PlacedTile[] {
  const byRow = new Map<number, PlacedTile[]>();
  for (const t of tiles) {
    const r = cellOf(t).row;
    if (!byRow.has(r)) byRow.set(r, []);
    byRow.get(r)!.push(t);
  }
  const out: PlacedTile[] = [];
  [...byRow.keys()]
    .sort((a, b) => a - b)
    .forEach((r, ri) => {
      const list = byRow.get(r)!.sort((a, b) => a.x - b.x);
      out.push(...assembleRow(list, rowGaps(list), 4 + ri * PITCH_Y));
    });
  return out;
}
/** Drop a tile at (lx, ly): it joins the nearest row at the place its centre falls; a small drag past its natural spot adds a gap, dragging back removes it. */
function dropIntoDisplay(prev: PlacedTile[], uid: string, lx: number, ly: number): PlacedTile[] {
  const moved = prev.find((t) => t.uid === uid);
  if (!moved) return prev;
  const r = Math.max(0, Math.round((ly - 4) / PITCH_Y));
  // Take the tile out of its row first, keeping the gaps its neighbours had.
  const srcRow = cellOf(moved).row;
  const srcList = prev.filter((t) => cellOf(t).row === srcRow).sort((a, b) => a.x - b.x);
  const srcGaps = rowGaps(srcList);
  const keep = srcList.map((t, k) => k).filter((k) => srcList[k].uid !== uid);
  const srcPlaced = assembleRow(keep.map((k) => srcList[k]), keep.map((k) => srcGaps[k]), 4 + srcRow * PITCH_Y);
  const others = [...prev.filter((t) => cellOf(t).row !== srcRow), ...srcPlaced];
  const row = others.filter((t) => cellOf(t).row === r).sort((a, b) => a.x - b.x);
  const gaps = rowGaps(row);
  const packed = assembleRow(row, gaps, 4 + r * PITCH_Y);
  const centre = lx + CELL_W / 2;
  let i = 0;
  // Decide the place by where the neighbours were on screen when the drag started.
  const origX = prev.filter((t) => t.uid !== uid && cellOf(t).row === r).map((t) => t.x).sort((a, b) => a - b);
  while (i < packed.length && origX[i] + CELL_W / 2 < centre) i++;
  const natural = i === 0 ? 4 : packed[i - 1].x + PITCH_X;
  const g = i === 0 ? 0 : clampGap(lx - natural);
  const list = [...row.slice(0, i), moved, ...row.slice(i)];
  const newGaps = [...gaps.slice(0, i), g, ...gaps.slice(i)];
  const placed = assembleRow(list, newGaps, 4 + r * PITCH_Y);
  const rest = others.filter((t) => cellOf(t).row !== r);
  return packDisplay([...rest, ...placed]);
}

const PROP_LABEL = PROP_NAME;

function rankOf(key: TileTypeKey, p: PropName): number {
  const t = TILE_META_BY_KEY[key];
  const vals = (VALUE_OPTIONS[p] ?? []).map((o) => o.value);
  const i = vals.indexOf(t?.props[p] ?? '');
  return i < 0 ? 999 : i;
}

/** Sort rank for the tile display: all special tiles share one "special" shape category. */
function sortRank(key: TileTypeKey, p: PropName): number {
  return p === 'shape' && TILE_META_BY_KEY[key]?.special ? 1000 : rankOf(key, p);
}

function layoutDisplay(
  showDuplicates: boolean,
  order: PropName[],
  width: number,
  deck: DeckSpec
): PlacedTile[] {
  const keys: TileTypeKey[] = [];
  for (const m of ALL_MAUVE_TILE_TYPES) {
    const n = showDuplicates ? Math.max(1, copiesOf(TYPE_INDEX[m.key], deck)) : 1;
    for (let i = 0; i < n; i++) keys.push(m.key);
  }
  keys.sort((a, b) => {
    // Special tiles always come last, in their own block.
    const sa = TILE_META_BY_KEY[a]?.special ? 1 : 0;
    const sb = TILE_META_BY_KEY[b]?.special ? 1 : 0;
    if (sa !== sb) return sa - sb;
    for (const p of order) {
      const d = sortRank(a, p) - sortRank(b, p);
      if (d) return d;
    }
    return 0;
  });
  const perLine = Math.max(3, Math.floor((width - 8) / (CELL_W + GAP)));
  const out: PlacedTile[] = [];
  let x = 0;
  let r = 0;
  let prevGroup: number | null = null;
  for (const key of keys) {
    const g = TILE_META_BY_KEY[key]?.special ? 10000 : sortRank(key, order[0]);
    if (prevGroup !== null && g !== prevGroup) {
      x = 0;
      r++;
    } else if (x >= perLine) {
      x = 0;
      r++;
    }
    out.push({ uid: makeUid('d'), key, ...atCell(x, r) });
    x++;
    prevGroup = g;
  }
  return out;
}

/** Row spacing (features 2 and 3): tiles are packed from x = 0; a small gap (steps of 4, up to 24) can sit before a tile. A gap of 12 or more splits a hand into groups. */
const ROW_PITCH = CELL_W + GAP;
const ROW_MAX_GAP = 24;
const rowGap = (g: number) => (g < 6 ? 0 : Math.max(0, Math.min(ROW_MAX_GAP, Math.round(g / GAP_STEP) * GAP_STEP)));
function rowGapsOf(sorted: StudyRow['tiles']): number[] {
  const gaps: number[] = [];
  let natural = 0;
  for (const t of sorted) {
    const g = rowGap(t.x - natural);
    gaps.push(g);
    natural += g + ROW_PITCH;
  }
  return gaps;
}
function assembleTiles(list: StudyRow['tiles'], gaps: number[]): StudyRow['tiles'] {
  let x = 0;
  return list.map((t, i) => {
    x += gaps[i];
    const out = { ...t, x };
    x += ROW_PITCH;
    return out;
  });
}
/** Snap a row: sorted by x, no overlaps, no gap bigger than a small spacer. */
function resolveRow(tiles: StudyRow['tiles']): StudyRow['tiles'] {
  const sorted = [...tiles].sort((a, b) => a.x - b.x);
  return assembleTiles(sorted, rowGapsOf(sorted));
}
/** Take a tile out; the tiles after it close up (a group split before it is kept). */
function removeRowTile(tiles: StudyRow['tiles'], uid: string): StudyRow['tiles'] {
  const sorted = [...tiles].sort((a, b) => a.x - b.x);
  const gaps = rowGapsOf(sorted);
  const k = sorted.findIndex((t) => t.uid === uid);
  if (k < 0) return resolveRow(tiles);
  if (k + 1 < sorted.length) gaps[k + 1] = k === 0 ? 0 : Math.max(gaps[k + 1], gaps[k]);
  sorted.splice(k, 1);
  gaps.splice(k, 1);
  return assembleTiles(sorted, gaps);
}
/** Put a tile into a row: by where its centre falls (against the neighbours' places when the drag began); a small offset past its natural spot becomes a gap. */
function insertRowTile(tiles: StudyRow['tiles'], nt: { uid: string; key: TileTypeKey }, lx?: number, origXs?: number[]): StudyRow['tiles'] {
  const sorted = [...tiles].sort((a, b) => a.x - b.x);
  const gaps = rowGapsOf(sorted);
  let i = sorted.length;
  let g = 0;
  if (lx !== undefined) {
    const packed = assembleTiles(sorted, gaps);
    const xs = origXs ? [...origXs].sort((a, b) => a - b) : sorted.map((t) => t.x);
    const centre = lx + CELL_W / 2;
    i = 0;
    while (i < sorted.length && (xs[i] ?? packed[i].x) + CELL_W / 2 < centre) i++;
    const natural = i === 0 ? 0 : packed[i - 1].x + ROW_PITCH;
    g = i === 0 ? 0 : rowGap(lx - natural);
  }
  const list = [...sorted.slice(0, i), { ...nt, x: 0 }, ...sorted.slice(i)];
  return assembleTiles(list, [...gaps.slice(0, i), g, ...gaps.slice(i)]);
}

function packRow(tiles: StudyRow['tiles']): StudyRow['tiles'] {
  return [...tiles].sort((a, b) => a.x - b.x).map((t, i) => ({ ...t, x: i * (CELL_W + GAP) }));
}

/** Two tiles further apart than this (in row pixels) belong to different groups. */
const GROUP_SPLIT_PX = CELL_W + GAP + 12;
const GROUP_GAP_EXTRA = 24;

type RowTile = StudyRow['tiles'][number];

/** Groups of a row: one group for a set row, otherwise split wherever the user left a gap. */
function splitGroups(tiles: RowTile[], oneGroup: boolean): RowTile[][] {
  const sorted = [...tiles].sort((a, b) => a.x - b.x);
  if (oneGroup) return sorted.length ? [sorted] : [];
  const groups: RowTile[][] = [];
  let cur: RowTile[] = [];
  sorted.forEach((t, i) => {
    if (i > 0 && t.x - sorted[i - 1].x >= GROUP_SPLIT_PX) {
      groups.push(cur);
      cur = [];
    }
    cur.push(t);
  });
  if (cur.length) groups.push(cur);
  return groups;
}

/** Lay the tiles out in groups of the given sizes (a gap between groups); leftover tiles join the last group. */
function layoutBySizes(tiles: RowTile[], sizes: number[]): RowTile[] {
  const sorted = [...tiles].sort((a, b) => a.x - b.x);
  const out: RowTile[] = [];
  let x = 0;
  let i = 0;
  const list = sizes.filter((n) => n > 0);
  for (let g = 0; g < list.length && i < sorted.length; g++) {
    for (let k = 0; k < list[g] && i < sorted.length; k++, i++) {
      out.push({ ...sorted[i], x });
      x += CELL_W + GAP;
    }
    x += GROUP_GAP_EXTRA;
  }
  while (i < sorted.length) {
    out.push({ ...sorted[i], x });
    x += CELL_W + GAP;
    i++;
  }
  return out;
}

function defaultSizes(n: number, size = 3): number[] {
  const out: number[] = [];
  let left = n;
  while (left > 0) {
    out.push(Math.min(size, left));
    left -= size;
  }
  return out;
}

function propSame(keys: TileTypeKey[], p: PropName): boolean {
  const vals = keys.map((k) => rankOf(k, p));
  return vals.every((x) => x === vals[0]);
}

/** The slot rule that matches groups like this one (same relations between its tiles). */
function slotFromKeys(keys: TileTypeKey[]): { slot: SlotRule; mixed: boolean; anySpecial: boolean; allSpecial: boolean } | null {
  const n = keys.length;
  const metas = keys.map((k) => TILE_META_BY_KEY[k]);
  if (n < 1 || metas.some((m) => !m)) return null;
  const slot = defaultSlot(n);
  if (n === 3) slot.kinds = ['pure_triple', ...PROPS.map((_p, i) => `set_${i}same`)] as MauveSetKind[];
  const allSpecial = metas.every((m) => m.special);
  const anySpecial = metas.some((m) => m.special);
  slot.specials = allSpecial ? 'only' : anySpecial ? 'allow' : 'exclude';
  let mixed = false;
  for (const p of PROPS) {
    const vals = metas.map((m) => m.props[p]);
    const d = new Set(vals).size;
    const rel = d === 1 ? 'same' : d === n ? 'diff' : 'mixed';
    if (rel === 'mixed') mixed = true;
    slot.props[p] = { rel, values: allSpecial ? [...new Set(vals)] : [] };
  }
  if (n === 3 && PROPS.includes('count') && !anySpecial) {
    const ns = metas.map((m) => Number(m.props.count)).sort((x, y) => x - y);
    slot.sequence = ns[1] === ns[0] + 1 && ns[2] === ns[1] + 1;
  }
  return { slot, mixed, anySpecial, allSpecial };
}

/** A set row with typed points becomes a custom scoring rule: every group with the same pattern scores those points. */
function ruleFromRow(row: StudyRow): CustomSetRule | null {
  if (row.kind !== 'set' || row.points === undefined || row.tiles.length < 3) return null;
  const r = slotFromKeys([...row.tiles].sort((a, b) => a.x - b.x).map((t) => t.key));
  if (!r) return null;
  return { id: `row:${row.id}`, name: row.name || 'Set', points: row.points, slot: r.slot, makesSet: row.tiles.length === 3 && (r.mixed || (r.anySpecial && !r.allSpecial)), rowId: row.id };
}

/** A hand row with typed points becomes a hand rule: a hand that holds groups matching every group of the row scores those points once. */
function handRuleFromRow(row: StudyRow): CustomHandRule | null {
  if (row.kind === 'set' || row.points === undefined) return null;
  const slots: SlotRule[] = [];
  for (const g of splitGroups(row.tiles, false)) {
    const r = slotFromKeys(g.map((t) => t.key));
    if (r) slots.push(r.slot);
  }
  if (slots.length === 0) return null;
  return { id: `hrow:${row.id}`, name: row.name || 'Hand', points: row.points, slots, rowId: row.id };
}

interface GroupInfo {
  size: number;
  label: string;
  tone: 'set' | 'bad' | 'info';
}

function describeGroup(keys: TileTypeKey[], allDiff: boolean): GroupInfo {
  const n = keys.length;
  if (n === 1) return { size: 1, label: 'Single tile', tone: 'info' };
  const shared = PROPS.filter((p) => propSame(keys, p));
  if (n === 3) {
    const rule = classifyTriple(keys, allDiff);
    if (!rule) return { size: 3, label: '', tone: 'info' };
    // Name the matching properties: "1-match: color", "2-match: color, shape".
    const m = /^set_(\d+)same$/.exec(rule.kind);
    const names = shared.map((p) => PROP_LABEL[p].toLowerCase()).join(', ');
    return { size: 3, label: m && Number(m[1]) > 0 && names ? `${m[1]}-match: ${names}` : rule.label, tone: 'set' };
  }
  const sharedText = shared.length ? `shares ${shared.map((p) => PROP_LABEL[p].toLowerCase()).join(' + ')}` : 'shares nothing';
  if (n === 2) {
    return { size: 2, label: shared.length === PROPS.length ? 'Identical pair' : `Pair, ${sharedText}`, tone: 'info' };
  }
  return { size: n, label: `${n} tiles, ${sharedText}`, tone: 'info' };
}

interface RowAnalysis {
  over: string[];
  exact: ReturnType<typeof oddsExactDraw> | null;
  contained: ReturnType<typeof oddsContainedInDeal> | null;
  groups: Array<GroupInfo & { keys: TileTypeKey[] }>;
  points: HandPoints | null;
  complete: string | null;
}

function completeHandText(keys: TileTypeKey[], _deck: DeckSpec, allDiff: boolean): string | null {
  const k = keys.length;
  if (k < 3 || k % 3 !== 0 || k > 15) return null;
  const S = activeScoring();
  if (isJackpotKeys(keys)) {
    return `Jackpot hand: ${S.jackpot.points} pts${S.jackpot.winningTileMustBeSelfDrawn ? ' (winning tile must be self-drawn)' : ''}`;
  }
  const ex = exploreHand(keys, allDiff);
  if (!ex.arrangementsSearched || ex.arrangements.length === 0) return `Does not split into ${k / 3} sets`;
  let best = -Infinity;
  let bestLabels = '';
  for (const arr of ex.arrangements) {
    const groups = arr.map((g) => g.map((ix) => keys[ix]));
    const pts = scoreTileGroups(groups, allDiff).total;
    if (pts > best) {
      best = pts;
      bestLabels = groups.map((g) => classifyTriple(g, allDiff)?.label ?? '?').join(', ');
    }
  }
  const claim = best + S.baseWinPoints + S.concealed;
  return `Complete hand, best split (${bestLabels}): ${claim + S.selfDraw} pts self-drawn, ${claim} on a claimed discard (both fully concealed)`;
}

function analyzeRow(row: StudyRow, deck: DeckSpec, dealSize: number, allDiff: boolean): RowAnalysis {
  const kind: StudyKind = row.kind ?? 'hand';
  const groupsT = splitGroups(row.tiles, kind === 'set');
  const keys = groupsT.flat().map((t) => t.key);
  const v = countVector(keys);
  const over: string[] = [];
  v.forEach((n, i) => {
    if (n > copiesOf(i, deck)) over.push(`${ALL_MAUVE_TILE_TYPES[i].label} x${n} (only ${copiesOf(i, deck)} in the deck)`);
  });
  const groups = groupsT.map((g) => {
    const gk = g.map((t) => t.key);
    return { ...describeGroup(gk, allDiff), keys: gk };
  });
  if (keys.length === 0) return { over, exact: null, contained: null, groups, points: null, complete: null };
  const target = row.handSize ?? (kind === 'set' ? 3 : dealSize);
  const dealFor = kind === 'hand' ? target : dealSize;
  const exact = oddsExactDraw(keys, deck);
  const contained = keys.length <= dealFor ? oddsContainedInDeal(keys, dealFor, deck) : null;
  const points = kind === 'hand' ? scoreTileGroups(groups.map((g) => g.keys), allDiff) : null;
  const complete = kind === 'hand' && keys.length === target ? completeHandText(keys, deck, allDiff) : null;
  return { over, exact, contained, groups, points, complete };
}

type DragSrc =
  | { from: 'display'; uid: string; key: TileTypeKey }
  | { from: 'row'; rowId: string; uid: string; key: TileTypeKey };

interface DragState {
  src: DragSrc;
  startX: number;
  startY: number;
  offX: number;
  offY: number;
  x: number;
  y: number;
  moved: boolean;
}

function defaultWorkspace(): Workspace {
  return {
    version: 1,
    config: DEFAULT_CONFIG,
    scoring: defaultScoring(),
    deck: { ...DEFAULT_DECK },
    dealSize: 12,
    showDuplicates: false,
    sortOrder: ['color', 'shape', 'count'],
    mode: 'hands',
    rows: [{ id: makeUid('row'), name: 'Hand 1', kind: 'hand', tiles: [] }],
    constructors: [],
  };
}

/** Activates the deck a workspace describes and cleans the workspace up for it (unknown tiles dropped, rules completed). */
export function prepareWorkspace(raw: Workspace): Workspace & { config: DeckConfig; scoring: DeckScoring } {
  const config = raw.config ?? DEFAULT_CONFIG;
  const scoring0 = scoringWithProps(normalizeScoring(raw.scoring), config.props);
  // One time: the "No specials" bonus is 0 by default now.
  const scoring = typeof localStorage !== 'undefined' && !localStorage.getItem('chromajong.seeded.nospecials0.v1') ? { ...scoring0, noSpecials: 0 } : scoring0;
  activateDeck(config, scoring);
  clearExploreCache();
  const known = (k: string) => TYPE_INDEX[k] !== undefined;
  const sortOrder = [...(raw.sortOrder ?? []).filter((p) => config.props.includes(p)), ...config.props.filter((p) => !(raw.sortOrder ?? []).includes(p))];
  return {
    ...raw,
    config,
    scoring,
    sortOrder,
    deck: raw.deck ?? { ...DEFAULT_DECK },
    dealSize: raw.dealSize ?? 12,
    display: raw.display?.filter((t) => known(t.key)),
    // Studies saved before Sets / Hands modes: a row of 3 tiles or fewer is a set.
    // Tiles of a type missing from this deck are set aside in the row, never deleted, and come back when the type does.
    rows: (raw.rows ?? []).map((r) => {
      const all = [...r.tiles, ...(r.parked ?? []).filter((p) => !r.tiles.some((t) => t.uid === p.uid))];
      const tiles = all.filter((t) => known(t.key)).sort((a, b) => a.x - b.x);
      const parked = all.filter((t) => !known(t.key));
      return {
        ...r,
        ...(r.name === 'CLOVERS' && r.points && seedingSpecialSets(raw.constructors) ? { points: 0 } : {}),
        ...(r.name === 'CLOVERS' && !r.points && typeof localStorage !== 'undefined' && !localStorage.getItem('chromajong.seeded.cloverquad.v1') ? { points: 1 } : {}),
        kind: r.kind ?? ((r.tiles.length > 3 ? 'hand' : 'set') as StudyKind),
        tiles,
        parked: parked.length ? parked : undefined,
      };
    }),
    constructors: countQuadsInHandTypes(seedCloverQuad(zeroSpecialQuad(bumpSpecialsTooPoints(switchOnPlusSpecials(seedSpecialSets(seedSamePropStudies((raw.constructors ?? []).map((c) => {
      const kind = c.kind ?? ((c.spec.numSets > 1 ? 'hand' : 'set') as StudyKind);
      const spec = normalizeSpec(c.spec, config.props);
      // One time: the 4-tile set types that already exist get claiming, the extra draw and exposing on your turn switched on. Everything else stays unchecked.
      const four = kind === 'set' && (spec.slots[0]?.size ?? 3) === 4 && !c.migrated4;
      return { ...c, kind, spec, migrated4: true, ...(four ? { claim: c.claim ?? ('any' as const), drawExtra: true, exposeOnTurn: true } : {}) };
    })))))), scoring.customSetRules as never)),
  };
}

const seedingSpecialSets = (cs?: Array<{ name: string; kind?: string }>): boolean => typeof localStorage !== 'undefined' && !localStorage.getItem('chromajong.seeded.specialsets.v1') && !!cs?.some((c) => c.name === 'QUAD') && !cs.some((c) => c.name === 'SPECIAL TRIPLE');

export function SetSketcher({ onBack }: { onBack: () => void }) {
  const store0 = useMemo(() => {
    const st = loadVariantStore(defaultWorkspace);
    const kept = st.variants.filter(notRemovedDeck);
    const activeId = kept.some((v) => v.id === st.activeId) ? st.activeId : (kept.find((v) => v.id === STUDY_DECK_ID)?.id ?? kept[0]?.id ?? st.activeId);
    // Deck edit opens on the main deck (chosen in the dev panel, found by id); not found = the last one used, as before. Display only: the saved
    // open deck is left alone until a deck is switched here (see the save below), so opening the page never counts as a change.
    let mainId: string | null = null;
    try { mainId = resolveMainDeck(loadPlayableDecks(), getDevValues())?.id ?? null; } catch { /* none */ }
    const shownId = mainId && kept.some((v) => v.id === mainId) ? mainId : activeId;
    return { ...st, activeId: shownId, storedActiveId: st.activeId, variants: withOneTimeFixes(kept) };
  }, []);
  const [variants, setVariants] = useState<DeckVariant[]>(store0.variants);
  const [activeVariantId, setActiveVariantId] = useState(store0.activeId);
  const switchedRef = useRef(false);
  if (activeVariantId !== store0.activeId) switchedRef.current = true;
  const initial = useMemo(() => prepareWorkspace((store0.variants.find((v) => v.id === store0.activeId) ?? store0.variants[0]).workspace), [store0]);
  const [config, setConfig] = useState<DeckConfig>(initial.config);
  const configRef = useRef(config);
  configRef.current = config;
  const [scoring, setScoring] = useState<DeckScoring>(initial.scoring);
  // The tile look of this deck (workspace.tileLook): edits in Tile look go here, never into a named style.
  const [deckLook, setDeckLook] = useState<TileLook | undefined>(initial.tileLook);
  // The engine works on the active deck: switch it during render so every child sees it.
  activateDeck(config, scoring);
  setCacheScope(activeVariantId, ALL_MAUVE_TILE_TYPES.map((t) => t.key as string)); // results and generated examples are stored by deck id + type id (resultCache.ts)
  useEffect(() => () => setCacheScope(''), []);
  const lastScoringRef = useRef(scoring);
  if (lastScoringRef.current !== scoring) {
    lastScoringRef.current = scoring;
    clearExploreCache(); // points inside cached hand explorations are out of date
  }
  const [pendingChange, setPendingChange] = useState<{ cfg: DeckConfig; details: string[]; label: string } | null>(null);
  const [collapsedF4, setCollapsedF4] = useState(true);
  const [collapsedRank, setCollapsedRank] = useState(true);
  const [collapsedBench, setCollapsedBench] = useState(true);
  const [collapsedTiles, setCollapsedTiles] = useState(true);
  /** Standard / Special tile groups in "All tiles" can each be folded away (browser-only view setting). */
  const lookedKey = useLookedKey();
  // One size for the example tiles of Sets, Hands, Set types and Hand types (dev panel: sliderUiSketchTiles, % of the Set types size).
  const devVals = useDevValues();
  const skTile = Number(devVals.sliderUiSketchTiles);
  const skTileZoom = Number.isFinite(skTile) && skTile > 0 ? skTile / 100 : 1;
  const [tileGroups, setTileGroups] = useState<{ std: boolean; special: boolean }>(() => {
    try { const v = JSON.parse(localStorage.getItem('cmj.ui.tilegroups') || 'null'); if (v && typeof v === 'object') return { std: !!v.std, special: !!v.special }; } catch { /* default */ }
    return { std: false, special: false };
  });
  const toggleTileGroup = (g: 'std' | 'special') => setTileGroups((c) => {
    const n = { ...c, [g]: !c[g] };
    try { localStorage.setItem('cmj.ui.tilegroups', JSON.stringify(n)); } catch { /* ignore */ }
    return n;
  });
  const [matrix, setMatrix] = useState<{ on: boolean; x: PropName; y: PropName }>(
    () => (initial.matrix as { on: boolean; x: PropName; y: PropName } | undefined) ?? { on: false, x: 'count', y: 'color' }
  );
  const [playing, setPlaying] = useState(false);
  const [mode, setMode] = useState<'sets' | 'hands'>('hands');
  const [explore, setExplore] = useState<{ rowId: string; view: 'sets' | 'arr'; i: number } | null>(null);
  const originalsRef = useRef<Record<string, StudyRow['tiles']>>({});
  const [collapsed, setCollapsed] = useState<{ f1: boolean; f2: boolean; f3: boolean }>({ f1: true, f2: true, f3: true });
  const [collapsedRows, setCollapsedRows] = useState<Set<string>>(new Set());
  /** Rows already seen: every row starts collapsed the first time it shows up (new examples the user adds start open). */
  const seenRowsRef = useRef<Set<string>>(new Set());
  const toggleRowCollapsed = (id: string) =>
    setCollapsedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [sortDrag, setSortDrag] = useState<PropName | null>(null);
  const [ctx, setCtx] = useState<{ key: TileTypeKey; x: number; y: number } | null>(null);
  const ctxRef = useRef<HTMLDivElement>(null);
  const [deck, setDeck] = useState<DeckSpec>(initial.deck);
  const [dealSize, setDealSize] = useState<number>(initial.dealSize);
  // All-different sets are never switched on or off globally: a set or hand type allows them by ticking "All different", and not ticking it means they are not allowed.
  const allDiff = true;
  const [showDuplicates, setShowDuplicates] = useState(initial.showDuplicates);
  const [, setRecalcTick] = useState(0);
  const [sortOrder, setSortOrder] = useState<PropName[]>(initial.sortOrder as PropName[]);
  const [display, setDisplay] = useState<PlacedTile[]>(() => packDisplay(initial.display ?? []));
  const displayRef2 = useRef(display);
  displayRef2.current = display;
  const [rows, setRows] = useState<StudyRow[]>(initial.rows);
  const [constructors, setConstructors] = useState<ConstructorStudy[]>(initial.constructors);
  useEffect(() => markSamePropSeeded(constructors), [constructors]);
  useEffect(() => markSpecialSetsSeeded(constructors), [constructors]);
  useEffect(() => markCloverQuadSeeded(constructors), [constructors]);
  useEffect(() => { try { localStorage.setItem('chromajong.seeded.nospecials0.v1', '1'); } catch { /* ignore */ } }, []);
  // New types made after the one-time 4-tile default stay unchecked: mark them as handled.
  useEffect(() => {
    if (constructors.some((c) => !c.migrated4)) setConstructors((p) => p.map((c) => (c.migrated4 ? c : { ...c, migrated4: true })));
  }, [constructors]);
  // Points typed on a set row are a scoring rule of the deck (feature 4), used by every hand; hand rows give hand rules.
  useEffect(() => {
    // Duplicated rows have the same pattern: only the first one counts, so points are not paid twice.
    const uniq = <T,>(list: T[], sig: (r: T) => string): T[] => {
      const seen = new Set<string>();
      return list.filter((r) => (seen.has(sig(r)) ? false : (seen.add(sig(r)), true)));
    };
    const onCons = constructors.filter((c) => !c.off);
    const onRows = rows.filter((r) => !r.off);
    const setTypes = onCons
      .filter((c) => (c.kind ?? 'hand') === 'set' && c.points !== undefined && c.points !== 0 && c.spec.slots[0])
      .map((c): CustomSetRule => ({ id: `con:${c.id}`, name: c.name || 'Set type', points: c.points as number, slot: c.spec.slots[0], rowId: `con:${c.id}` }));
    const want = uniq([...onRows.map(ruleFromRow).filter((r): r is CustomSetRule => r !== null), ...setTypes], (r) => JSON.stringify(r.slot));
    const fromTypes = onCons
      .filter((c) => (c.kind ?? 'hand') === 'hand' && c.points !== undefined && c.points !== 0)
      .map((c): CustomHandRule => ({
        id: `hcon:${c.id}`,
        name: c.name || 'Hand type',
        points: c.points as number,
        slots: c.spec.uniform ? Array.from({ length: c.spec.numSets }, () => c.spec.slots[0]) : c.spec.slots.slice(0, c.spec.numSets),
        conId: c.id,
        hand: c.spec.hand,
      }));
    const wantH = [...uniq(onRows.map(handRuleFromRow).filter((r): r is CustomHandRule => r !== null), (r) => JSON.stringify(r.slots)), ...fromTypes];
    const wantC: ClaimRule[] = [];
    for (const row of onRows) {
      const n = row.tiles.length;
      if (row.kind !== 'set' || n < 3 || (!row.claim && !(n >= 4 && (row.drawExtra || row.exposeOnTurn)))) continue;
      const r = slotFromKeys([...row.tiles].sort((a, b) => a.x - b.x).map((t) => t.key));
      if (r) wantC.push({ id: `claim:${row.id}`, name: row.name || 'Set', slot: r.slot, scope: row.claim ?? (n >= 4 ? 'any' : 'none'), rowId: row.id, ...(n >= 4 ? { drawExtra: !!row.drawExtra, exposeOnTurn: !!row.exposeOnTurn } : {}) });
    }
    for (const c of onCons) {
      const sl = c.spec.slots[0];
      const n = sl?.size ?? 3;
      if ((c.kind ?? 'hand') !== 'set' || !sl || n < 3 || (!c.claim && !(n >= 4 && (c.drawExtra || c.exposeOnTurn)))) continue;
      wantC.push({ id: `claim:con:${c.id}`, name: c.name || 'Set type', slot: sl, scope: c.claim ?? (n >= 4 ? 'any' : 'none'), rowId: `con:${c.id}`, ...(n >= 4 ? { drawExtra: !!c.drawExtra, exposeOnTurn: !!c.exposeOnTurn } : {}) });
    }
    setScoring((prev) => {
      if (JSON.stringify(prev.claimRules ?? []) !== JSON.stringify(wantC)) prev = { ...prev, claimRules: wantC };
      const cur = prev.customSetRules.filter((r) => r.rowId);
      const curH = (prev.customHandRules ?? []).filter((r) => r.rowId || r.conId);
      if (JSON.stringify(cur) === JSON.stringify(want) && JSON.stringify(curH) === JSON.stringify(wantH)) return prev;
      return {
        ...prev,
        customSetRules: [...prev.customSetRules.filter((r) => !r.rowId), ...want],
        customHandRules: [...(prev.customHandRules ?? []).filter((r) => !r.rowId && !r.conId), ...wantH],
      };
    });
  }, [rows, constructors, scoring.customSetRules, scoring.customHandRules]);
  const [activeRowId, setActiveRowId] = useState<string | null>(initial.rows[0]?.id ?? null);
  /** The example whose tile picker (opened by Add example or a click on an empty slot) is open. */
  const [pickerRowId, setPickerRowId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [rowDrag, setRowDrag] = useState<{ id: string; over: number | null } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const displayRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const relayout = useCallback(
    (dups = showDuplicates, order = sortOrder, d = deck) => {
      const w = displayRef.current?.clientWidth ?? 900;
      setDisplay(layoutDisplay(dups, order, w, d));
    },
    [showDuplicates, sortOrder, deck]
  );

  // First layout once the canvas has a width
  useEffect(() => {
    if (display.length === 0) relayout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tile look edits belong to the deck being edited; leaving Deck edit shows the main deck's look again.
  useEffect(() => {
    setDeckLookSink((look) => setDeckLook(look));
    showDeckLook(initial.tileLook);
    return () => {
      setDeckLookSink(null);
      showMainDeckLook();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave the workspace
  useEffect(() => {
    const ws: Workspace = { version: 1, config, scoring, deck, dealSize, showDuplicates, sortOrder, matrix, mode, display, rows, constructors, ...(deckLook ? { tileLook: deckLook } : {}) };
    const t = setTimeout(() => setVariants((vs) => vs.map((v) => (v.id === activeVariantId ? { ...v, workspace: ws } : v))), 300);
    return () => clearTimeout(t);
  }, [config, scoring, deck, dealSize, showDuplicates, sortOrder, matrix, mode, display, rows, constructors, deckLook, activeVariantId]);
  useEffect(() => {
    // Until a deck is switched in here, the saved open deck stays what it was (the main deck shown at the start is not written).
    const t = setTimeout(() => saveVariantStore({ activeId: switchedRef.current ? activeVariantId : store0.storedActiveId, variants }), 200);
    return () => clearTimeout(t);
  }, [variants, activeVariantId]);

  // Close the tile-count menu on any outside click or Escape
  useEffect(() => {
    if (!ctx) return;
    const down = (e: MouseEvent) => {
      if (!ctxRef.current?.contains(e.target as Node)) setCtx(null);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setCtx(null);
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [ctx]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(t);
  }, [notice]);

  const displayHeight = useMemo(
    () => Math.max(CELL_H + 12, ...display.map((t) => t.y + CELL_H + 10)),
    [display]
  );

  // ---------------- tile actions ----------------
  const addToRow = useCallback((rowId: string | null, key: TileTypeKey, x?: number) => {
    setRows((prev) => {
      let rs = prev;
      let id = rowId;
      const wantKind = mode === 'sets' ? 'set' : 'hand';
      if (!id || rs.find((r) => r.id === id)?.kind !== wantKind) {
        // The active row belongs to the other mode: use the last row of this mode instead.
        const alt = [...rs].reverse().find((r) => r.kind === wantKind);
        id = alt ? alt.id : null;
        if (alt) setActiveRowId(alt.id);
      }
      if (!id || !rs.some((r) => r.id === id)) {
        id = makeUid('row');
        rs = [...rs, { id, name: `${mode === 'sets' ? 'Set' : 'Hand'} ${rs.filter((r) => r.kind === (mode === 'sets' ? 'set' : 'hand')).length + 1}`, kind: mode === 'sets' ? 'set' : 'hand', tiles: [] }];
        setActiveRowId(id);
      }
      return rs.map((r) => {
        if (r.id !== id) return r;
        return { ...r, tiles: insertRowTile(r.tiles, { uid: makeUid('t'), key }, x) };
      });
    });
  }, [mode]);

  const removeFromRow = (rowId: string, uid: string) =>
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, tiles: removeRowTile(r.tiles, uid) } : r)));

  const onPointerMove = useCallback((e: PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const moved = d.moved || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 5;
    const next = { ...d, x: e.clientX, y: e.clientY, moved };
    dragRef.current = next;
    if (moved) setDrag(next);
  }, []);

  /** Place a special tile in a group at the pointer: the order and group are saved with the deck (DeckConfig.groups / SpecialDef.group, order); tile numbers never change. */
  const moveSpecialTile = (key: string, zoneGroup: string, px: number, py: number, zone: HTMLElement) => {
    const cfg = configRef.current;
    const groupId = zoneGroup === 'all' ? groupDefs(cfg)[0].id : zoneGroup;
    const m = TILE_META_BY_KEY[key];
    const idx = specialIndexOf(cfg, m?.special, m?.color, m?.specialFill, m?.fillWild);
    if (idx < 0) return;
    let before: number | null = null;
    let best = Infinity;
    zone.querySelectorAll<HTMLElement>('[data-sptile]').forEach((el) => {
      const k = el.dataset.sptile!;
      if (k === key) return;
      const r = el.getBoundingClientRect();
      const d = Math.hypot(px - (r.left + r.width / 2), py - (r.top + r.height / 2));
      if (d >= best) return;
      best = d;
      const mm = TILE_META_BY_KEY[k];
      const j = specialIndexOf(cfg, mm?.special, mm?.color, mm?.specialFill, mm?.fillWild);
      // before this tile when the pointer is above it or left of its middle; otherwise after it (= before the one after, found below)
      const isBefore = py < r.top || (py <= r.bottom && px < r.left + r.width / 2);
      before = isBefore ? j : -(j + 2);
    });
    const next = before !== null && (before as number) < 0 ? afterIndex(cfg, groupId, -((before as number) + 2), idx) : before;
    const nc = moveSpecial(cfg, idx, groupId, next);
    if (nc === cfg) return;
    setConfig(nc);
    // free layout: the specials of every group stand in one row each, in their new order
    const stdBottom = Math.max(0, ...displayRef2.current.filter((t) => !TILE_META_BY_KEY[t.key]?.special).map((t) => t.y));
    const groups = specialGroups(nc);
    setDisplay((prev) =>
      prev.map((t) => {
        const mm = TILE_META_BY_KEY[t.key];
        if (!mm?.special) return t;
        const d = nc.specials[specialIndexOf(nc, mm.special, mm.color, mm.specialFill, mm.fillWild)];
        const gi = groups.findIndex((g) => g.specials.includes(d));
        if (gi < 0) return t;
        return { ...t, x: 4 + groups[gi].specials.indexOf(d) * PITCH_X, y: stdBottom + PITCH_Y * (1 + gi) };
      })
    );
  };

  const finishDrag = useCallback(
    (e: PointerEvent) => {
      window.removeEventListener('pointermove', onPointerMove);
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d) return;
      const { src } = d;
      if (!d.moved) {
        // A click: display tile -> add to the active row; row tile -> remove it
        if (src.from === 'display') addToRow(activeRowIdRef.current, src.key);
        else {
          setActiveRowId(src.rowId);
          removeFromRow(src.rowId, src.uid);
        }
        return;
      }
      // A special tile dragged over a group of special tiles: it goes there, in the place under the pointer (display only, no rule reads it).
      if (src.from === 'display' && TILE_META_BY_KEY[src.key]?.special) {
        const sg = document
          .elementsFromPoint(e.clientX, e.clientY)
          .map((el) => (el as HTMLElement).closest?.('[data-spgroup]') as HTMLElement | null)
          .find(Boolean);
        if (sg) {
          moveSpecialTile(src.key, sg.dataset.spgroup!, e.clientX, e.clientY, sg);
          return;
        }
      }
      const zone = document
        .elementsFromPoint(e.clientX, e.clientY)
        .map((el) => (el as HTMLElement).closest?.('[data-dropzone]') as HTMLElement | null)
        .find(Boolean);
      const rect = zone?.getBoundingClientRect();
      const lx = rect ? e.clientX - rect.left - d.offX + (zone!.scrollLeft || 0) : 0;
      const ly = rect ? e.clientY - rect.top - d.offY + (zone!.scrollTop || 0) + (Number(zone!.dataset.yoff) || 0) : 0;
      const zoneType = zone?.dataset.dropzone;
      const targetRowId = zone?.dataset.rowId;

      if (src.from === 'display') {
        if (zoneType === 'display' && rect) {
          setDisplay((prev) => dropIntoDisplay(prev, src.uid, lx, ly));
        } else if (zoneType === 'row' && targetRowId) {
          setActiveRowId(targetRowId);
          addToRow(targetRowId, src.key, lx - 4);
        }
        return;
      }
      // from a row
      if (zoneType === 'row' && targetRowId) {
        setActiveRowId(targetRowId);
        setRows((prev) =>
          prev.map((r) => {
            if (r.id === src.rowId && r.id === targetRowId) {
              const orig = r.tiles.filter((t) => t.uid !== src.uid).map((t) => t.x);
              return { ...r, tiles: insertRowTile(removeRowTile(r.tiles, src.uid), { uid: src.uid, key: src.key }, Math.max(0, lx - 4), orig) };
            }
            if (r.id === src.rowId) return { ...r, tiles: removeRowTile(r.tiles, src.uid) };
            if (r.id === targetRowId)
              return { ...r, tiles: insertRowTile(r.tiles, { uid: src.uid, key: src.key }, Math.max(0, lx - 4)) };
            return r;
          })
        );
      } else {
        // dropped outside every row: take it out of the row
        removeFromRow(src.rowId, src.uid);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addToRow, onPointerMove]
  );

  const activeRowIdRef = useRef(activeRowId);
  activeRowIdRef.current = activeRowId;

  const startDrag = (e: React.PointerEvent, src: DragSrc) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    dragRef.current = {
      src,
      startX: e.clientX,
      startY: e.clientY,
      offX: e.clientX - rect.left,
      offY: e.clientY - rect.top,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishDrag, { once: true });
  };

  useEffect(
    () => () => {
      window.removeEventListener('pointermove', onPointerMove);
    },
    [onPointerMove]
  );

  // ---------------- rows ----------------
  const addRow = () => {
    const id = makeUid('row');
    seenRowsRef.current.add(id);
    const kind: StudyKind = mode === 'sets' ? 'set' : 'hand';
    setRows((prev) => [...prev, { id, name: `${kind === 'set' ? 'Set' : 'Hand'} ${prev.filter((r) => r.kind === kind).length + 1}`, kind, tiles: [] }]);
    setActiveRowId(id);
  };
  /** Add example: a new row that stays "unfinished" until it holds all its tiles; empty slots and deck tiles both add to it. */
  const addExample = () => {
    const id = makeUid('row');
    const kind: StudyKind = mode === 'sets' ? 'set' : 'hand';
    setRows((prev) => [...prev, { id, name: `Example ${prev.length + 1}`, kind, unfinished: true, tiles: [] }]);
    setActiveRowId(id);
    setPickerRowId(id);
    setCollapsedRows((prev) => {
      const n = new Set(prev);
      n.delete(id);
      return n;
    });
  };
  /** Add example from a type's card: a new unfinished example named after the type, sized like the type. */
  const startExampleFor = (label: string, kind: StudyKind, size: number) => {
    const id = makeUid('row');
    seenRowsRef.current.add(id);
    setMode(kind === 'set' ? 'sets' : 'hands');
    setRows((prev) => [...prev, { id, name: `${label} example`, kind, unfinished: true, tiles: [], ...(kind === 'hand' ? { handSize: size } : {}) }]);
    setActiveRowId(id);
    setPickerRowId(id);
    setCollapsed((c) => ({ ...c, f2: false }));
    setCollapsedRows((prev) => {
      const n = new Set(prev);
      n.delete(id);
      return n;
    });
  };
  useEffect(() => {
    const fresh = rows.filter((r) => !seenRowsRef.current.has(r.id)).map((r) => r.id);
    if (!fresh.length) return;
    fresh.forEach((id) => seenRowsRef.current.add(id));
    setCollapsedRows((prev) => new Set([...prev, ...fresh]));
  }, [rows]);
  // An unfinished example becomes finished once it holds all its tiles.
  useEffect(() => {
    if (!rows.some((r) => r.unfinished && r.tiles.length >= (r.handSize ?? (r.kind === 'set' ? 3 : dealSize)))) return;
    setRows((prev) => prev.map((r) => (r.unfinished && r.tiles.length >= (r.handSize ?? (r.kind === 'set' ? 3 : dealSize)) ? { ...r, unfinished: undefined } : r)));
    setPickerRowId((id) => (id && rows.find((r) => r.id === id && r.tiles.length >= (r.handSize ?? (r.kind === 'set' ? 3 : dealSize))) ? null : id));
  }, [rows, dealSize]);
  // The tile picker closes on a click anywhere else (the example stays unfinished and can be resumed by clicking it).
  useEffect(() => {
    if (!pickerRowId) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest?.('[data-row-picker], [data-ghost-slot], [data-dropzone]')) setPickerRowId(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPickerRowId(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [pickerRowId]);
  const revertRow = (id: string) => {
    const orig = originalsRef.current[id];
    if (orig) patchRow(id, { tiles: orig });
    delete originalsRef.current[id];
    setExplore((e) => (e && e.rowId === id ? null : e));
  };
  /** Rearrange a row into one of its winning splits (remembering the original so it can be reverted). */
  const applyArrangement = (row: StudyRow, base: StudyRow['tiles'], arrangement: number[][]) => {
    if (!originalsRef.current[row.id]) originalsRef.current[row.id] = row.tiles;
    const baseSorted = [...base].sort((a, b) => a.x - b.x);
    const seq = arrangement.flat().map((ix, n) => ({ ...baseSorted[ix], x: n * (CELL_W + GAP) }));
    patchRow(row.id, { tiles: layoutBySizes(seq, arrangement.map((g) => g.length)) });
  };
  const addExampleRow = (keys: string[], name: string) => {
    // Only tiles of this deck (known type, enough copies) go into an example.
    const used: Record<string, number> = {};
    keys = keys.filter((k) => {
      const ix = TYPE_INDEX[k];
      if (ix === undefined) return false;
      used[k] = (used[k] ?? 0) + 1;
      return used[k] <= copiesOf(ix, deck);
    });
    if (keys.length === 0) return;
    const id = makeUid('row');
    const tiles = layoutBySizes(keys.map((key, i) => ({ uid: makeUid('t'), key, x: i * (CELL_W + GAP) })), [3, 3, 3, 3]);
    setRows((prev) => [...prev, { id, name, kind: 'hand', handSize: keys.length, tiles }]);
    setMode('hands');
    setActiveRowId(id);
  };
  const patchRow = (id: string, patch: Partial<StudyRow>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const setRowSize = (row: StudyRow, n: number) => {
    const size = Math.max(1, Math.min(30, Math.round(n)));
    patchRow(row.id, { handSize: size });
  };

  // ---------------- deck copies (right-click a tile) ----------------
  const setCopies = (key: TileTypeKey, n: number) => {
    const copies = Math.max(0, Math.min(20, Math.round(Number.isFinite(n) ? n : 0)));
    const def = defaultCopiesOf(TYPE_INDEX[key], deck);
    const perTile = { ...(deck.perTile ?? {}) };
    if (copies === def) delete perTile[key];
    else perTile[key] = copies;
    const next: DeckSpec = { ...deck, perTile: Object.keys(perTile).length ? perTile : undefined };
    setDeck(next);
    if (showDuplicates) relayout(true, sortOrder, next);
  };
  const resetCopies = () => {
    const next: DeckSpec = { ...deck, perTile: undefined };
    setDeck(next);
    if (showDuplicates) relayout(true, sortOrder, next);
  };
  const deleteRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
    if (activeRowId === id) setActiveRowId(null);
  };
  const renameRow = (id: string, name: string) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, name } : r)));
  const tidyRow = (id: string) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, tiles: packRow(r.tiles) } : r)));
  const duplicateRow = (id: string) =>
    setRows((prev) => {
      const i = prev.findIndex((r) => r.id === id);
      if (i < 0) return prev;
      const copy = { ...prev[i], id: makeUid('row'), name: `${prev[i].name} (copy)`, tiles: prev[i].tiles.map((t) => ({ ...t, uid: makeUid('t') })) };
      return [...prev.slice(0, i + 1), copy, ...prev.slice(i + 1)];
    });
  /** Copy one group of a hand row right after itself (as a new group of the same hand). */
  const duplicateGroup = (rowId: string, gi: number) =>
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const sorted = [...r.tiles].sort((a, b) => a.x - b.x);
        const gaps = rowGapsOf(sorted);
        const group = splitGroups(sorted, r.kind === 'set')[gi];
        if (!group) return r;
        const last = sorted.findIndex((t) => t.uid === group[group.length - 1].uid);
        const copies = group.map((t) => ({ ...t, uid: makeUid('t') }));
        const tiles = [...sorted.slice(0, last + 1), ...copies, ...sorted.slice(last + 1)];
        const g2 = [...gaps.slice(0, last + 1), ROW_MAX_GAP, ...copies.slice(1).map(() => 0), ...gaps.slice(last + 1)];
        const cap = r.handSize ?? dealSize;
        return { ...r, tiles: assembleTiles(tiles, g2), handSize: Math.max(cap, tiles.length) };
      })
    );
  const [rowSortDesc, setRowSortDesc] = useState(true);
  /** Order this mode's rows by how likely they are to be drawn (most likely first; empty rows last). Click again to flip. */
  const sortRowsByProbability = () => {
    const kindOf = (r: StudyRow): StudyKind => r.kind ?? 'hand';
    const want: StudyKind = mode === 'sets' ? 'set' : 'hand';
    setRows((prev) => {
      const mine = prev.filter((r) => kindOf(r) === want);
      const score = new Map(mine.map((r) => [r.id, r.tiles.length === 0 ? null : analyzeRow(r, deck, dealSize, allDiff).exact?.p ?? null]));
      const sorted = [...mine].sort((a, b) => {
        const x = score.get(a.id), y = score.get(b.id);
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        return rowSortDesc ? y - x : x - y;
      });
      let k = 0;
      return prev.map((r) => (kindOf(r) === want ? sorted[k++] : r));
    });
    setRowSortDesc((d) => !d);
  };
  const moveRow = (id: string, toIndex: number) =>
    setRows((prev) => {
      const from = prev.findIndex((r) => r.id === id);
      if (from < 0) return prev;
      const next = [...prev];
      const [r] = next.splice(from, 1);
      next.splice(Math.max(0, Math.min(next.length, toIndex > from ? toIndex - 1 : toIndex)), 0, r);
      return next;
    });

  // ---------------- studies ----------------
  const currentWorkspace = (): Workspace => ({ version: 1, config, scoring, deck, dealSize, showDuplicates, sortOrder, matrix, mode, display, rows, constructors, ...(deckLook ? { tileLook: deckLook } : {}) });
  const applyWorkspace = (raw: Workspace) => {
    const ws = prepareWorkspace(raw);
    setConfig(ws.config);
    setScoring(ws.scoring);
    setDeck(ws.deck);
    setDealSize(ws.dealSize);
    setShowDuplicates(Boolean(ws.showDuplicates));
    setSortOrder(ws.sortOrder as PropName[]);
    if (ws.matrix) setMatrix(ws.matrix as { on: boolean; x: PropName; y: PropName });
    setMode(ws.mode ?? 'hands');
    setRows(ws.rows);
    setConstructors(ws.constructors);
    setDeckLook(ws.tileLook);
    showDeckLook(ws.tileLook);
    setExplore(null);
    originalsRef.current = {};
    setActiveRowId(ws.rows[0]?.id ?? null);
    if (ws.display && ws.display.length) setDisplay(packDisplay(ws.display));
    else relayout(Boolean(ws.showDuplicates), ws.sortOrder as PropName[], ws.deck);
  };

  // ---------------- deck variants ----------------
  const flushActive = (): DeckVariant[] => variants.map((v) => (v.id === activeVariantId ? { ...v, workspace: currentWorkspace() } : v));
  const switchVariant = (id: string) => {
    if (id === activeVariantId) return;
    const list = flushActive();
    const target = list.find((v) => v.id === id);
    if (!target) return;
    setVariants(list);
    setActiveVariantId(id);
    applyWorkspace(target.workspace);
  };
  const addVariant = (ws: Workspace, name: string) => {
    const id = makeUid('deck');
    setVariants([...flushActive(), { id, name, workspace: ws }]);
    setActiveVariantId(id);
    applyWorkspace(ws);
  };
  const activeVariant = variants.find((v) => v.id === activeVariantId);
  const uniqueName = (base: string) => {
    let n = base;
    let i = 2;
    while (variants.some((v) => v.name === n)) n = `${base} ${i++}`;
    return n;
  };
  const renameVariant = (name: string) => setVariants((vs) => vs.map((v) => (v.id === activeVariantId ? { ...v, name } : v)));
  const deleteVariant = () => {
    if (variants.length <= 1) return;
    const rest = variants.filter((v) => v.id !== activeVariantId);
    declareDeckDeleted(activeVariantId);
    setVariants(rest);
    setActiveVariantId(rest[0].id);
    applyWorkspace(rest[0].workspace);
  };

  // ---------------- deck rules (properties, added tiles, specials) ----------------
  /** Change the deck. If it would break tiles or rules already set up, ask first (and offer to keep the old deck as it is). */
  const requestConfig = (cfg: DeckConfig, label: string) => {
    const impact = analyzeChange(currentWorkspace(), config, cfg);
    if (impact.lostTiles + impact.lostRules > 0) {
      setPendingChange({ cfg, details: impact.details, label });
      return;
    }
    applyConfigHere(cfg);
  };
  const applyConfigHere = (cfg: DeckConfig) => {
    carryExamplesToDeck(currentWorkspace(), config, cfg);
    applyWorkspace({ ...migrateWorkspace(currentWorkspace(), config, cfg), display: undefined });
  };
  const applyConfigAsNewDeck = (cfg: DeckConfig) => {
    carryExamplesToDeck(currentWorkspace(), config, cfg);
    const migrated = { ...migrateWorkspace(currentWorkspace(), config, cfg), display: undefined };
    addVariant(migrated, uniqueName(`${activeVariant?.name ?? 'Deck'} (changed)`));
  };
  /** Export: the open deck as one file (rules, points, tiles, every calculation and a readable dictionary of examples). */
  const exportDeck = () => {
    const name = activeVariant?.name ?? 'Deck';
    downloadJson(`chromajong-deck-${name.replace(/[^a-z0-9-_]+/gi, '_')}.json`, buildDeckFile({ name, workspace: currentWorkspace(), config, scoring, deck, allDiff, dealSize }));
    setNotice(`Exported "${name}" with its calculations and examples`);
  };
  /** Import: a deck file becomes a new deck (never replaces one) with its odds and examples in place. A saves file loads all saves. */
  const importFile = async (file: File) => {
    try {
      const text = await file.text();
      const dk = readDeckFile(text);
      if (dk) {
        const nm = uniqueName(dk.name);
        const n = importDeckEntries(dk.results);
        addVariant(dk.workspace, nm);
        setNotice(`Imported "${nm}" as a new deck with ${n} saved results. Nothing else changed.`);
        return;
      }
      // A file made by "Export all saves": load everything from it.
      const n = applySaves(parseBundle(text));
      setNotice(`Imported ${n} saves, reloading...`);
      setTimeout(() => window.location.reload(), 600);
    } catch {
      setNotice('Could not read that file');
    }
  };

  const setPrimary = (p: PropName) => {
    const order = [p, ...sortOrder.filter((x) => x !== p)];
    setSortOrder(order);
    relayout(showDuplicates, order);
  };

  const mProps = config.props as PropName[];
  // The matrix has one block per colour; its two axes are the other properties (Leis: colours side by side, each a 3x3 of shape by fill).
  const axisProps: PropName[] = mProps.includes('color' as PropName) && mProps.length >= 3 ? mProps.filter((p) => p !== 'color') : mProps;
  const mxProp: PropName = axisProps.includes(matrix.x) ? matrix.x : axisProps.includes('shape' as PropName) ? ('shape' as PropName) : axisProps[0];
  const myProp: PropName = axisProps.includes(matrix.y) && matrix.y !== mxProp ? matrix.y : axisProps.find((p) => p !== mxProp) ?? axisProps[0];
  const stdValues = (p: PropName) => {
    const have = new Set(display.filter((t) => !TILE_META_BY_KEY[t.key]?.special).map((t) => TILE_META_BY_KEY[t.key]?.props[p]));
    return (VALUE_OPTIONS[p] ?? []).filter((o) => have.has(o.value));
  };


  const displayTile = (t: PlacedTile, inMatrix: boolean, yOff = 0) => {
        const ti = TYPE_INDEX[t.key];
        const copies = copiesOf(ti, deck);
        const edited = copies !== defaultCopiesOf(ti, deck);
        return (
          <div
            key={t.uid}
            data-sptile={TILE_META_BY_KEY[t.key]?.special ? t.key : undefined}
            onPointerDown={(e) => startDrag(e, { from: 'display', uid: t.uid, key: t.key })}
            onClick={() => { followTilePick(TILE_META_BY_KEY[t.key]); }}
            onContextMenu={(e) => {
              e.preventDefault();
              setCtx({ key: t.key, x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 190) });
            }}
            className={`${inMatrix ? '' : 'absolute'} cursor-grab active:cursor-grabbing select-none rounded-lg ${lookedKey === t.key ? 'ring-2 ring-white' : edited ? 'ring-2 ring-[#C48A3F]/80' : ''}`}
            style={{
              ...(inMatrix ? { position: 'relative' as const } : { left: t.x, top: t.y - yOff }),
              width: CELL_W,
              height: CELL_H,
              touchAction: 'none',
              opacity: drag?.src.uid === t.uid && drag.src.from === 'display' ? 0.35 : copies === 0 ? 0.3 : 1,
            }}
            title={`${TILE_META_BY_KEY[t.key].label}: ${copies} in the deck (right-click to change)`}
          >
            <MauveTileView tile={TILE_META_BY_KEY[t.key]} size="sm" />
            <span
              className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-[18px] text-center pointer-events-none shadow ${
                copies === 0 ? 'bg-red-500 text-white' : edited ? 'bg-[#C82828] text-[#F5F0E1]' : 'bg-[#14402F] text-[#F4F1EA] border border-white/20'
              }`}
            >
              {copies}
            </span>
          </div>
        );
  };

  const stdDisplay = display.filter((t) => !TILE_META_BY_KEY[t.key]?.special);
  const spDisplay = display.filter((t) => TILE_META_BY_KEY[t.key]?.special);
  const spTop = spDisplay.length ? Math.min(...spDisplay.map((t) => t.y)) - 4 : 0;
  const stdHeight = Math.max(CELL_H + 12, ...stdDisplay.map((t) => t.y + CELL_H + 10));
  const spHeight = Math.max(CELL_H + 12, ...spDisplay.map((t) => t.y - spTop + CELL_H + 10));
  // Special tiles listed apart under "Flat" / "3D" subtitles when the deck has both groups (shared/deckConfig.ts specialGroups); any other deck: one block, as before
  const spGroups = specialGroups(config).map((g) => {
    const defOf = (t: PlacedTile) => {
      const m = TILE_META_BY_KEY[t.key];
      return config.specials[specialIndexOf(config, m?.special, m?.color, m?.specialFill, m?.fillWild)];
    };
    const tiles = spDisplay
      .filter((t) => { const d = defOf(t); return g.specials.length === config.specials.length ? true : d ? g.specials.includes(d) : g === specialGroups(config)[0]; })
      .sort((a, b) => g.specials.indexOf(defOf(a)) - g.specials.indexOf(defOf(b)));
    const top = tiles.length ? Math.min(...tiles.map((t) => t.y)) - 4 : 0;
    return { ...g, tiles, top, height: Math.max(CELL_H + 12, ...tiles.map((t) => t.y - top + CELL_H + 10)) };
  }).filter((g) => g.tiles.length > 0 || (config.groups?.length ?? 0) > 1);
  /** Subtitle of a group; a group the deck stores can be renamed (click) and, once empty, deleted. */
  const subtitle = (label: string, id?: string, empty?: boolean) =>
    label ? (
      <div data-tx="sp-group" className="mt-1 mb-0.5 flex items-center gap-2 text-[11px] font-semibold tracking-wide text-[#9CC4AE]">
        <span
          className={id && config.groups?.length ? 'cursor-text hover:text-white' : ''}
          title={id && config.groups?.length ? 'Click to rename this group' : undefined}
          onClick={() => {
            if (!id || !config.groups?.length) return;
            const n = window.prompt('Name of this group', label);
            if (n && n.trim()) setConfig((c) => renameSpecialGroup(c, id, n));
          }}
        >
          {label}
        </span>
        {empty && id && config.groups?.length ? (
          <button type="button" className="text-[10px] px-1 rounded border border-white/20 hover:bg-white/10" title="Delete this empty group" onClick={() => {
            // Rules that name this group: warn first; deleting clears their group choice (they then take specials from any group).
            const names: string[] = [];
            const uses = (sl?: SlotRule) => !!sl?.specialGroups?.includes(id);
            for (const c of constructors) if (c.spec.slots.some(uses) || uses(c.spec.shared)) names.push(c.name || 'Unnamed type');
            for (const r of scoring.customSetRules ?? []) if (!r.rowId && !r.id.startsWith('con:') && uses(r.slot)) names.push(r.name || 'Set rule');
            if (names.length && !window.confirm(`These rules take their specials only from "${label}": ${names.slice(0, 8).join(', ')}${names.length > 8 ? ' ...' : ''}.\n\nDeleting the group clears that choice (they will accept specials from any group) and their results need a Recalculate. Delete it?`)) return;
            if (names.length) {
              const clear = (sl: SlotRule): SlotRule => (uses(sl) ? { ...sl, specialGroups: sl.specialGroups!.filter((x) => x !== id).length ? sl.specialGroups!.filter((x) => x !== id) : undefined } : sl);
              setScoring((sc) => ({ ...sc, customSetRules: (sc.customSetRules ?? []).map((r) => (r.rowId || r.id.startsWith('con:') ? r : { ...r, slot: clear(r.slot) })) }));
              setConstructors((cs) => cs.map((c) => ({ ...c, spec: { ...c.spec, slots: c.spec.slots.map(clear), ...(c.spec.shared ? { shared: clear(c.spec.shared) } : {}) } })));
            }
            setConfig((c) => deleteSpecialGroup(c, id));
          }}>
            Delete group
          </button>
        ) : null}
      </div>
    ) : null;
  /** Real tile counts of the deck as it is now: copies per type, grouped ("4 × 26 + 2 × 1 = 106"). */
  const mixOf = (special: boolean) => {
    const by = new Map<number, number>();
    let total = 0;
    for (const m of ALL_MAUVE_TILE_TYPES) {
      if (!!TILE_META_BY_KEY[m.key]?.special !== special) continue;
      const c = copiesOf(TYPE_INDEX[m.key], deck);
      if (c <= 0) continue;
      by.set(c, (by.get(c) ?? 0) + 1);
      total += c;
    }
    return { parts: [...by.entries()].sort((x, y) => y[0] - x[0]), total };
  };
  const stdMix = mixOf(false);
  const spMix = mixOf(true);
  const mixText = (m: { parts: [number, number][]; total: number }) =>
    m.parts.length === 0 ? '0' : `${m.parts.map(([c, n]) => `${c} × ${n}`).join(' + ')}${m.parts.length > 1 || m.parts[0][0] === 1 ? '' : ''} = ${m.total}`;
  const groupHeader = (g: 'std' | 'special', title: string, count: number) => (
    <button
      type="button"
      onClick={() => toggleTileGroup(g)}
      aria-expanded={!tileGroups[g]}
      className="flex items-center gap-1.5 mb-1 mt-1 text-xs font-semibold text-[#C48A3F] hover:text-[#E9C98F]"
    >
      <ChevronDown className={`w-4 h-4 transition-transform ${tileGroups[g] ? '-rotate-90' : ''}`} />
      {title}
      <span className="text-[11px] font-normal text-[#7FAA94] tabular-nums">{count} {count === 1 ? 'tile' : 'tiles'}</span>
    </button>
  );

  const N = deckSize(deck);
  const overrideCount = Object.keys(deck.perTile ?? {}).length;
  const rowKind: StudyKind = mode === 'sets' ? 'set' : 'hand';
  const visibleRows = rows.filter((r) => (r.kind ?? 'hand') === rowKind);

  return (
    <div className="min-h-screen bg-[#0C2A1D] text-[#F4F1EA] pb-24" style={{ touchAction: drag ? 'none' : undefined }}>
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#0C2A1D]/95 backdrop-blur border-b border-white/10">
        <div className="max-w-[1400px] mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">Deck edit</h1>
          <span className="text-xs text-[#8DB8A2]">
            <strong data-tx="page-sub" className="text-[#C48A3F] text-sm tabular-nums">{N} tiles in the deck</strong> · <span data-tx="page-tert">{ALL_MAUVE_TILE_TYPES.length} types</span>
            {overrideCount > 0 && (
              <span data-tx="page-oth">
                {' '}
                · {overrideCount} tile {overrideCount === 1 ? 'type' : 'types'} edited{' '}
                <button type="button" onClick={resetCopies} className="underline hover:text-white">
                  reset
                </button>
              </span>
            )}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5" data-no-apptext>
              Hand size
              <input
                type="number"
                min={1}
                max={60}
                step={1}
                value={dealSize}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  if (e.target.value !== '' && n >= 1 && n <= 60) setDealSize(n);
                }}
                aria-label="Deal size"
                className="w-16 bg-[#12392A] border border-white/15 rounded-lg px-2 py-1 tabular-nums"
              />
              tiles
            </label>
          </div>
        </div>
        <div className="max-w-[1400px] mx-auto px-4 pb-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#8DB8A2]">Deck</span>
          <select value={activeVariantId} onChange={(e) => switchVariant(e.target.value)} aria-label="Deck" className="bg-[#12392A] border border-white/15 rounded-lg px-2 py-1.5">
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <DraftText value={activeVariant?.name ?? ''} onCommit={(v) => renameVariant(v)} aria-label="Deck name" className="bg-[#12392A] border border-white/15 rounded-lg px-2 py-1.5 w-44" />
          <button type="button" onClick={() => addVariant({ ...defaultWorkspace(), rows: [{ id: makeUid('row'), name: 'Hand 1', kind: 'hand', tiles: [] }] }, uniqueName('Deck'))} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-white/30">
            <Plus className="w-3.5 h-3.5" /> New deck
          </button>
          <button type="button" onClick={() => addVariant({ ...currentWorkspace(), display: undefined }, uniqueName(`${activeVariant?.name ?? 'Deck'} copy`))} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-white/30">
            <CopyIcon className="w-3.5 h-3.5" /> Duplicate
          </button>
          <button type="button" onClick={deleteVariant} disabled={variants.length <= 1} title="Delete this deck" className="p-1.5 rounded-lg hover:bg-red-500/20 text-red-300 disabled:opacity-30">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setPlaying(true)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1B6B44] text-[#F5F0E1] font-bold hover:bg-[#238156]" title="Test play this deck against 3 bots">
            <Play className="w-3.5 h-3.5" /> Play this deck
          </button>
          <span className="mx-2 h-5 border-l border-white/15" />
          <button type="button" onClick={exportDeck} title="Save this deck as one file: tiles, rules, points, all calculations and examples" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-white/30">
            <Download className="w-3.5 h-3.5" /> Export deck
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-white/30">
            <Upload className="w-3.5 h-3.5" /> Import deck
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
          <AllSavesButtons />
          {notice && <span className="text-emerald-300">{notice}</span>}
        </div>
      </header>

      <div className="flex items-start">
      <main data-sketcher-main className="max-w-[1400px] mx-auto px-4 pt-4 space-y-6 min-w-0 flex-1" style={{ ['--sk-tile' as string]: skTileZoom }}>
        {/* Sets / Hands mode */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-[#8DB8A2]">Studying</span>
          <div className="inline-flex rounded-xl overflow-hidden border border-white/15 text-sm">
            {(['sets', 'hands'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-5 py-2 ${mode === m ? 'bg-[#C82828] text-[#F5F0E1] font-bold' : 'bg-[#12392A] hover:bg-[#14402F]'}`}
              >
                {m === 'sets' ? 'Sets' : 'Hands'}
              </button>
            ))}
          </div>
        </div>

        {/* Feature 1: tile display */}
        <section className="rounded-2xl bg-[#0C2A1D] border border-white/10 p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2 mb-3">
<button type="button" onClick={() => setCollapsed((c) => ({ ...c, f1: !c.f1 }))} className="p-1 rounded hover:bg-white/10" aria-label="Collapse or expand this section" aria-expanded={!collapsed.f1} title={collapsed.f1 ? 'Expand' : 'Collapse'}>
              <ChevronDown className={`w-4 h-4 transition-transform ${collapsed.f1 ? '-rotate-90' : ''}`} />
            </button>
            <h2 className="font-semibold text-sm mr-2">1 · All tiles</h2>
            <span data-tx="sub-sub" className="text-xs px-2 py-1 rounded-lg bg-[#C82828]/15 text-[#C48A3F] font-semibold tabular-nums" title="Total tiles in the deck">
              Deck total: {N}
            </span>
            <span data-tx="sub-sub" className="text-xs px-2 py-1 rounded-lg bg-white/5 text-[#F4F1EA] tabular-nums" title="Standard tiles in the deck, counted from the tiles as they are now">
              Standard tiles: {mixText(stdMix)}
            </span>
            <span data-tx="sub-sub" className="text-xs px-2 py-1 rounded-lg bg-white/5 text-[#F4F1EA] tabular-nums" title="Special tiles in the deck, counted from the tiles as they are now">
              Special tiles: {mixText(spMix)}
            </span>
          </div>
            {!collapsed.f1 && (
          <div className="flex flex-wrap items-center gap-2 mb-3">
              <>
            <div className="inline-flex rounded-lg overflow-hidden border border-white/15 text-xs">
              <button
                type="button"
                onClick={() => {
                  setShowDuplicates(false);
                  relayout(false);
                }}
                className={`px-3 py-1.5 ${!showDuplicates ? 'bg-[#C82828] text-[#F5F0E1] font-bold' : 'bg-[#12392A]'}`}
              >
                One of each ({ALL_MAUVE_TILE_TYPES.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDuplicates(true);
                  relayout(true);
                }}
                className={`px-3 py-1.5 ${showDuplicates ? 'bg-[#C82828] text-[#F5F0E1] font-bold' : 'bg-[#12392A]'}`}
              >
                With duplicates ({N})
              </button>
            </div>
            <div className="inline-flex rounded-lg overflow-hidden border border-white/15 text-xs">
              <button type="button" onClick={() => setMatrix((m) => ({ ...m, on: false }))} className={`px-3 py-1.5 ${!matrix.on ? 'bg-[#C82828] text-[#F5F0E1] font-bold' : 'bg-[#12392A]'}`}>Grid</button>
              <button type="button" onClick={() => setMatrix((m) => ({ ...m, on: true }))} className={`px-3 py-1.5 ${matrix.on ? 'bg-[#C82828] text-[#F5F0E1] font-bold' : 'bg-[#12392A]'}`}>Matrix</button>
            </div>
            {matrix.on && (
              <>
                {([['x', mxProp, 'X axis'], ['y', myProp, 'Y axis']] as const).map(([ax, cur, label]) => (
                  <label key={ax} className="inline-flex items-center gap-1 text-xs text-[#8DB8A2]">
                    {label}
                    <select
                      value={cur}
                      onChange={(e) => {
                        const v = e.target.value as PropName;
                        setMatrix((m) => {
                          const other = ax === 'x' ? myProp : mxProp;
                          const o = other === v ? cur : other;
                          return ax === 'x' ? { ...m, x: v, y: o } : { ...m, y: v, x: o };
                        });
                      }}
                      className="bg-[#12392A] border border-white/15 rounded-lg px-2 py-1.5 text-xs text-[#F5F0E1]"
                    >
                      {axisProps.map((p) => <option key={p} value={p}>{PROP_LABEL[p]}</option>)}
                    </select>
                  </label>
                ))}
              </>
            )}
            {!matrix.on && <span className="text-xs text-[#8DB8A2] ml-2">Sort by</span>}
            {!matrix.on && sortOrder.map((p, i) => (
              <button
                key={p}
                type="button"
                draggable
                title="Sort priority (drag to reorder)"
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', p);
                  setSortDrag(p);
                }}
                onDragEnd={() => setSortDrag(null)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!sortDrag || sortDrag === p) return;
                  const order = sortOrder.filter((x) => x !== sortDrag);
                  order.splice(sortOrder.indexOf(p), 0, sortDrag);
                  setSortOrder(order);
                  relayout(showDuplicates, order);
                  setSortDrag(null);
                }}
                onClick={() => setPrimary(p)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border cursor-grab ${
                  i === 0 ? 'border-[#C48A3F] text-[#C48A3F]' : 'border-white/15 hover:border-white/30'
                } ${sortDrag === p ? 'opacity-40' : ''}`}
              >
                <GripVertical className="w-3 h-3 opacity-60" />
                <span className="tabular-nums opacity-70">{i + 1}</span>
                {PROP_LABEL[p]}
              </button>
            ))}
            {!matrix.on && <button
              type="button"
              onClick={() => relayout()}
              className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:border-white/30"
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Re-arrange
            </button>}
              </>
          </div>
            )}
          {!collapsed.f1 && (
            <>
          <TileLookPanel />
          <AddTilesPanel config={config} collapsed={collapsedTiles} onToggleCollapsed={() => setCollapsedTiles((c) => !c)} onRequest={requestConfig}
            copiesStd={deck.copiesPerTile}
            copiesSpecial={deck.specialCopies}
            onDefaultCopies={(n) => {
              const d: DeckSpec = { ...deck, copiesPerTile: n, specialCopies: n };
              setDeck(d);
              if (showDuplicates) relayout(true, sortOrder, d);
            }}
          />
          {matrix.on ? (
            <div className="overflow-x-auto rounded-xl bg-[#0C2A1D] border border-white/5 p-2">
              {groupHeader('std', 'Standard tiles', stdDisplay.length)}
              {!tileGroups.std && (() => {
                // One 3x3 block per colour (axis 1 by axis 2 of the other two properties), side by side, no property labels. Only when colour is not itself one of the axes.
                const split = mProps.includes('color') && mxProp !== 'color' && myProp !== 'color';
                const blocks: Array<{ key: string; filter: (m: { props: Record<string, string> }) => boolean }> = split
                  ? stdValues('color').map((cv) => ({ key: cv.value, filter: (m) => m.props.color === cv.value }))
                  : [{ key: 'all', filter: () => true }];
                const rest = mProps.filter((p) => p !== mxProp && p !== myProp && !(split && p === 'color'));
                return (
                  <div className="flex flex-nowrap items-start gap-3" style={{ justifyContent: 'flex-start' }}>
                    {blocks.map((blk) => (
                      <div key={blk.key} className="grid gap-1 shrink-0" style={{ gridTemplateColumns: `repeat(${stdValues(mxProp).length}, max-content)` }}>
                        {stdValues(myProp).map((yo) => (
                          <Fragment key={yo.value}>
                            {stdValues(mxProp).map((xo) => {
                              const cell = display
                                .filter((t) => {
                                  const m = TILE_META_BY_KEY[t.key];
                                  return m && !m.special && m.props[mxProp] === xo.value && m.props[myProp] === yo.value && blk.filter(m as never);
                                })
                                .sort((a, b) => {
                                  for (const p of rest) {
                                    const d = rankOf(a.key, p) - rankOf(b.key, p);
                                    if (d) return d;
                                  }
                                  return 0;
                                });
                              const lines: PlacedTile[][] = [];
                              let prev: string | null = null;
                              for (const t of cell) {
                                const v = rest.length ? TILE_META_BY_KEY[t.key].props[rest[0]] : '';
                                if (prev === null || v !== prev) lines.push([]);
                                lines[lines.length - 1].push(t);
                                prev = v;
                              }
                              return (
                                <div key={xo.value} className="flex flex-col gap-1 p-1 rounded-lg bg-black/20 border border-white/5 min-h-[78px]" style={{ minWidth: CELL_W + 8 }}>
                                  {lines.map((ln, i) => (
                                    <div key={i} className="flex flex-wrap gap-1">
                                      {ln.map((t) => displayTile(t, true))}
                                    </div>
                                  ))}
                                </div>
                              );
                            })}
                          </Fragment>
                        ))}
                      </div>
                    ))}
                  </div>
                );
              })()}
              {display.some((t) => TILE_META_BY_KEY[t.key]?.special) && (
                <div className="mt-2 pt-2 border-t border-white/10">
                  {groupHeader('special', 'Special tiles', spDisplay.length)}
                  {!tileGroups.special && spGroups.map((g) => (
                    <Fragment key={g.id}>
                      {subtitle(g.label, g.id, g.tiles.length === 0)}
                      <div data-spgroup={g.id} className="flex flex-wrap gap-1.5 min-h-[40px]">
                        {g.tiles.map((t) => displayTile(t, true))}
                      </div>
                    </Fragment>
                  ))}
                </div>
              )}
            </div>
          ) : (
          <div ref={displayRef} className="w-full">
            {groupHeader('std', 'Standard tiles', stdDisplay.length)}
            {!tileGroups.std && (
              <div
                data-dropzone="display"
                className="relative w-full overflow-x-auto rounded-xl bg-[#0C2A1D] border border-white/5"
                style={{ height: stdHeight }}
              >
                {stdDisplay.map((t) => displayTile(t, false))}
              </div>
            )}
            {spDisplay.length > 0 && (
              <>
                <div className="mt-3" />
                {groupHeader('special', 'Special tiles', spDisplay.length)}
                {!tileGroups.special && spGroups.map((g) => (
                  <Fragment key={g.id}>
                    {subtitle(g.label, g.id, g.tiles.length === 0)}
                    <div
                      data-dropzone="display"
                      data-spgroup={g.id}
                      data-yoff={g.top}
                      className="relative w-full overflow-x-auto rounded-xl bg-[#0C2A1D] border border-white/5"
                      style={{ height: g.height }}
                    >
                      {g.tiles.map((t) => displayTile(t, false, g.top))}
                    </div>
                  </Fragment>
                ))}
              </>
            )}
          </div>
          )}
            </>
          )}
        </section>

        {/* Feature 2: rows */}
        <section className="rounded-2xl bg-[#0C2A1D] border border-white/10 p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2 mb-3">
<button type="button" onClick={() => setCollapsed((c) => ({ ...c, f2: !c.f2 }))} className="p-1 rounded hover:bg-white/10" aria-label="Collapse or expand this section" aria-expanded={!collapsed.f2} title={collapsed.f2 ? 'Expand' : 'Collapse'}>
              <ChevronDown className={`w-4 h-4 transition-transform ${collapsed.f2 ? '-rotate-90' : ''}`} />
            </button>
            <h2 className="font-semibold text-sm mr-2">2 · {mode === 'sets' ? 'Sets' : 'Hands'}</h2>
            {collapsed.f2 && <span data-tx="sub-sub" className="text-[11px] text-[#7FAA94]">{visibleRows.length} {visibleRows.length === 1 ? 'row' : 'rows'}</span>}
            {!collapsed.f2 && (
              <>
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs bg-[#C82828] text-[#F5F0E1] font-bold"
            >
              <Plus className="w-3.5 h-3.5" /> Add {mode === 'sets' ? 'set' : 'hand'} row
            </button>
            <button
              type="button"
              onClick={addExample}
              title="Start an example: click an empty slot to pick a tile, or click tiles in the deck. Leave it half done and click it later to continue."
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-[#C48A3F]/60 text-[#E9C98F] hover:bg-white/10 font-semibold"
            >
              <Plus className="w-3.5 h-3.5" /> Add example
            </button>
            <button
              type="button"
              onClick={sortRowsByProbability}
              title={rowSortDesc ? 'Sort rows by probability, most likely first' : 'Sort rows by probability, least likely first'}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10"
            >
              <ArrowUpDown className="w-3.5 h-3.5" /> Sort by probability
            </button>
            <button type="button" onClick={() => setCollapsedRows(new Set(rows.map((r) => r.id)))} className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10">
              Collapse all
            </button>
            <button type="button" onClick={() => setCollapsedRows(new Set())} className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10">
              Expand all
            </button>
              </>
            )}
          </div>

          {!collapsed.f2 && (
            <>
          <div className="space-y-2">
            {visibleRows.length === 0 && (
              <p className="text-xs text-[#8DB8A2]">No {mode === 'sets' ? 'set' : 'hand'} rows</p>
            )}
            {visibleRows.map((row, idx) => {
              const kind: StudyKind = row.kind ?? 'hand';
              const a = analyzeRow(row, deck, dealSize, allDiff);
              const sortedTiles = [...row.tiles].sort((x, y) => x.x - y.x);
              const nTiles = sortedTiles.length;
              const target = row.handSize ?? (kind === 'set' ? 3 : dealSize);
              const dealFor = kind === 'hand' ? target : dealSize;
              const ghostCount = Math.max(0, target - nTiles);
              const lastX = sortedTiles.length ? sortedTiles[sortedTiles.length - 1].x : -(CELL_W + GAP);
              const isActive = row.id === activeRowId;
              const rowCollapsed = collapsedRows.has(row.id);
              const width = Math.max(lastX + CELL_W + (CELL_W + GAP) * ghostCount, 0) + CELL_W * 2;
              const exactF = a.exact ? formatOdds(a.exact.p) : null;
              const contF = a.contained ? formatOdds(a.contained.p) : null;
              const groupsT = splitGroups(row.tiles, kind === 'set');
              // Hand explorer: every possible set, every winning split, jackpot check
              const exBase = originalsRef.current[row.id] ?? row.tiles;
              const exSorted = [...exBase].sort((x, y) => x.x - y.x);
              const ex = kind === 'hand' && nTiles >= 3 && a.over.length === 0 ? exploreHand(exSorted.map((t) => t.key), allDiff) : null;
              const rowExplore = explore && explore.rowId === row.id ? explore : null;
              const curSet = ex && rowExplore?.view === 'sets' ? ex.sets[rowExplore.i % Math.max(1, ex.sets.length)] : null;
              const curArr = ex && rowExplore?.view === 'arr' ? ex.arrangements[rowExplore.i % Math.max(1, ex.arrangements.length)] : null;
              const hlUids = new Set<string>(curSet ? curSet.idx.map((ix) => exSorted[ix]?.uid) : []);
              const jackpotRow = isJackpotKeys(sortedTiles.map((t) => t.key));
              const autoPts = a.groups.length === 1 && a.groups[0].tone === 'set' ? (scoreTileGroups([a.groups[0].keys], allDiff).setPoints) : 0;
              return (
                <div
                  key={row.id}
                  onClick={() => setActiveRowId(row.id)}
                  onDragOver={(e) => {
                    if (!rowDrag) return;
                    e.preventDefault();
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    const over = e.clientY < r.top + r.height / 2 ? idx : idx + 1;
                    if (rowDrag.over !== over) setRowDrag({ ...rowDrag, over });
                  }}
                  onDrop={(e) => {
                    if (!rowDrag) return;
                    e.preventDefault();
                    if (rowDrag.over !== null) {
                      const before = visibleRows[rowDrag.over];
                      moveRow(rowDrag.id, before ? rows.findIndex((r) => r.id === before.id) : rows.length);
                    }
                    setRowDrag(null);
                  }}
                  className={`relative rounded-xl border p-2 transition-colors ${
                    isActive ? 'border-[#C48A3F] bg-[#14402F]' : 'border-white/10 bg-[#0C2A1D] hover:border-white/25'
                  }`}
                >
                  {rowDrag && rowDrag.over === idx && (
                    <div className="absolute -top-1.5 left-0 right-0 h-0.5 bg-[#C82828] rounded" />
                  )}
                  {rowDrag && rowDrag.over === idx + 1 && idx === visibleRows.length - 1 && (
                    <div className="absolute -bottom-1.5 left-0 right-0 h-0.5 bg-[#C82828] rounded" />
                  )}
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRowCollapsed(row.id);
                      }}
                      className="p-1 rounded hover:bg-white/10"
                      aria-label="Collapse or expand this row"
                      aria-expanded={!rowCollapsed}
                      title={rowCollapsed ? 'Expand' : 'Collapse'}
                    >
                      <ChevronDown className={`w-4 h-4 transition-transform ${rowCollapsed ? '-rotate-90' : ''}`} />
                    </button>
                    <span
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', row.id);
                        setRowDrag({ id: row.id, over: null });
                      }}
                      onDragEnd={() => setRowDrag(null)}
                      className="cursor-grab text-[#5F8F77] hover:text-white"
                      title="Drag to reorder rows"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>
                    <DraftText
                      value={row.name}
                      onCommit={(v) => renameRow(row.id, v)}
                      onClick={(e) => e.stopPropagation()}
                      onFocus={() => setActiveRowId(row.id)}
                      className="bg-transparent border-b border-white/15 focus:border-[#C48A3F] outline-none text-sm font-medium px-1 py-0.5 w-44"
                      aria-label="Row name"
                    />
                    <DraftText
                      value={row.description ?? ''}
                      onCommit={(v) => { setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, description: v || undefined } : r))); }}
                      onClick={(e) => e.stopPropagation()}
                      onFocus={() => setActiveRowId(row.id)}
                      placeholder="Public description (optional)"
                      title="Public description: the text players see with this set or hand"
                      className="bg-transparent border-b border-white/15 focus:border-[#C48A3F] outline-none text-[11px] text-[#D0E4D8] px-1 py-0.5 flex-[1_1_220px] min-w-[160px] max-w-[420px]"
                      aria-label="Public description"
                    />
                    {!rowCollapsed && <span className="inline-flex items-center gap-1 text-[11px] text-[#BCD6C6]" onClick={(e) => e.stopPropagation()}>
                      {kind === 'set' ? 'Set size' : 'Hand size'}
                      <button type="button" title="One fewer tile" onClick={() => setRowSize(row, target - 1)} className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 inline-flex items-center justify-center">
                        <Minus className="w-3 h-3" />
                      </button>
                      <strong className="tabular-nums text-[#C48A3F] w-5 text-center">{target}</strong>
                      <button type="button" title="One more tile" onClick={() => setRowSize(row, target + 1)} className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 inline-flex items-center justify-center">
                        <Plus className="w-3 h-3" />
                      </button>
                      <span className="text-[#8DB8A2]">({nTiles} placed)</span>
                    </span>}
                    {isActive && <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#C82828] text-[#F5F0E1] font-semibold">active</span>}
                    {row.unfinished && <span className="text-[10px] px-1.5 py-0.5 rounded border border-dashed border-[#C48A3F] text-[#E9C98F] font-semibold" title="Click this example to keep building it">Unfinished: {nTiles} of {target}</span>}
                    <div className="ml-auto flex items-center gap-1">
                      {kind === 'hand' && !rowCollapsed && (
                        <>
                          <label className="inline-flex items-center gap-1 text-[11px] text-[#8DB8A2]" onClick={(e) => e.stopPropagation()} title="Group sizes (Enter)">
                            Groups
                            <input
                              key={groupsT.map((g) => g.length).join('-')}
                              defaultValue={groupsT.map((g) => g.length).join(' ')}
                              onKeyDown={(e) => {
                                if (e.key !== 'Enter') return;
                                const sizes = (e.currentTarget.value.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0);
                                if (sizes.length) patchRow(row.id, { tiles: layoutBySizes(row.tiles, sizes) });
                              }}
                              className="w-24 bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-[11px] font-mono"
                              aria-label="Group sizes"
                            />
                          </label>
                          <button type="button" title="Split into sets of 3" onClick={(e) => { e.stopPropagation(); patchRow(row.id, { tiles: layoutBySizes(row.tiles, defaultSizes(nTiles)) }); }} className="px-2 py-1 rounded-lg text-[11px] hover:bg-white/10 border border-white/10">
                            Split in 3s
                          </button>
                        </>
                      )}
                      {!rowCollapsed && (
                        <button type="button" title="Close up gaps" onClick={(e) => { e.stopPropagation(); tidyRow(row.id); }} className="p-1.5 rounded-lg hover:bg-white/10">
                          <LayoutGrid className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button type="button" title={row.off ? 'Off: not part of the deck. Click to switch on' : 'On: part of the deck. Click to switch off (keeps it, odds still work)'} onClick={(e) => { e.stopPropagation(); patchRow(row.id, { off: !row.off }); }} className={`px-2 py-1 rounded-lg text-[11px] border ${row.off ? 'border-white/10 text-[#8DB8A2]' : 'border-emerald-400/50 text-emerald-300'}`}>
                        {row.off ? 'Off' : 'On'}
                      </button>
                      <button type="button" title="Recalculate this row: odds and points are worked out again" onClick={(e) => { e.stopPropagation(); clearExploreCache(); setRecalcTick((t) => t + 1); }} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border border-white/10 hover:bg-white/10">
                        Recalculate
                      </button>
                      <button type="button" title="Duplicate row" onClick={(e) => { e.stopPropagation(); duplicateRow(row.id); }} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border border-white/10 hover:bg-white/10">
                        <CopyIcon className="w-3.5 h-3.5" /> Duplicate row
                      </button>
                      <button type="button" title="Delete row" onClick={(e) => { e.stopPropagation(); deleteRow(row.id); }} className="p-1.5 rounded-lg hover:bg-red-500/20 text-red-300">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {rowCollapsed && (
                    <div className="text-[11px] font-mono tabular-nums text-[#D0E4D8] flex flex-wrap items-center gap-x-4 gap-y-1">
                      <div className="flex items-center gap-2 flex-wrap" style={{ zoom: 'var(--sk-tile, 1)' }}>
                        {groupsT.map((g, gi) => (
                          <div key={gi} className="flex gap-0.5 p-1 rounded-lg bg-[#12392A] border border-white/10">
                            {g.map((t) => (
                              <MauveTileView key={t.uid} tile={TILE_META_BY_KEY[t.key]} size="md" />
                            ))}
                          </div>
                        ))}
                      </div>
                      {a.over.length > 0 ? (
                        <span className="text-red-300">impossible</span>
                      ) : (
                        exactF && (
                          <span>
                            odds <strong className="text-[#C48A3F]">{exactF.oneIn}</strong>
                          </span>
                        )
                      )}
                      {kind === 'hand' && a.points && (
                        <span>
                          points <strong className="text-emerald-300">{a.points.total}</strong>
                        </span>
                      )}
                      {kind === 'set' && (
                        <span>
                          points <strong className="text-emerald-300">{row.points ?? autoPts}</strong>
                        </span>
                      )}
                      {a.groups[0] && kind === 'set' && <span className="font-sans">{a.groups[0].label}</span>}
                    </div>
                  )}
                  {!rowCollapsed && (
                    <>
                  <div className="grid gap-2 text-[11px] text-[#8DB8A2]" onClick={(e) => e.stopPropagation()}>
                    <label className="block" title="Private: only in the sketcher, never shown to players or saved with the main deck. Describe what you want this to be.">
                      User's description
                      <DraftText
                        multiline
                        value={row.userDescription ?? ''}
                        onCommit={(v) => { setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, userDescription: v || undefined } : r))); }}
                        rows={2}
                        placeholder="What should this be? (private, longer notes)"
                        aria-label="User's description"
                        className="mt-0.5 w-full resize-y bg-[#0A2418] border border-white/10 focus:border-[#C48A3F] outline-none rounded-lg px-2 py-1 text-[12px] text-[#E4F0E8] leading-snug"
                      />
                    </label>
                  </div>
                  <div className="overflow-x-auto rounded-lg bg-[#0C2A1D]">
                    <div
                      data-dropzone="row"
                      data-row-id={row.id}
                      className="relative"
                      style={{ height: ROW_H + (kind === 'hand' ? 38 : 20), minWidth: '100%', width }}
                    >
                      {nTiles === 0 && (
                        <div className="absolute inset-0 flex items-center pl-3 text-[11px] text-[#5F8F77] pointer-events-none">
                          {isActive ? 'Add tiles' : ''}
                        </div>
                      )}
                      {Array.from({ length: ghostCount }, (_, gi) => (
                        <div
                          key={`ghost${gi}`}
                          data-ghost-slot
                          onClick={(e) => { e.stopPropagation(); setActiveRowId(row.id); setPickerRowId(row.id); }}
                          title="Click to pick a tile for this slot"
                          className="absolute top-1 rounded-[9px] border-2 border-dashed border-white/15 hover:border-[#C48A3F] hover:text-[#C48A3F] cursor-pointer flex items-center justify-center text-[10px] text-white/20"
                          style={{ left: lastX + (CELL_W + GAP) * (gi + 1) + 4, width: CELL_W, height: CELL_H }}
                        >
                          {nTiles + gi + 1}
                        </div>
                      ))}
                      {row.tiles.map((t) => (
                        <div
                          key={t.uid}
                          onPointerDown={(e) => startDrag(e, { from: 'row', rowId: row.id, uid: t.uid, key: t.key })}
                          className={`absolute top-1 cursor-grab select-none rounded-lg ${hlUids.has(t.uid) ? 'ring-2 ring-yellow-300 shadow-[0_0_14px_rgba(253,224,71,0.7)]' : jackpotRow ? 'ring-1 ring-yellow-400/60' : ''}`}
                          style={{
                            left: t.x + 4,
                            width: CELL_W,
                            height: CELL_H,
                            touchAction: 'none',
                            opacity: drag?.src.uid === t.uid ? 0.35 : 1,
                          }}
                          title={`${TILE_META_BY_KEY[t.key].label} (click to remove)`}
                        >
                          <MauveTileView tile={TILE_META_BY_KEY[t.key]} size="sm" />
                        </div>
                      ))}
                      {groupsT.map((g, gi) => {
                        const info = a.groups[gi];
                        if (!info) return null;
                        const left = g[0].x + 4;
                        const w = g[g.length - 1].x - g[0].x + CELL_W;
                        const color = info.tone === 'set' ? '#34D399' : info.tone === 'bad' ? '#F87171' : '#8DB8A2';
                        return (
                          <div key={gi} className="absolute pointer-events-none" style={{ left, width: w, top: CELL_H + 6 }}>
                            <div className="h-1 rounded-b border-x border-b" style={{ borderColor: color }} />
                            {info.label !== '' && (
                              <div className="text-[10px] leading-tight text-center truncate" style={{ color }} title={info.label}>
                                {info.size}: {info.label}
                              </div>
                            )}
                            {kind === 'hand' && (
                              <button
                                type="button"
                                title="Duplicate this group"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => { e.stopPropagation(); duplicateGroup(row.id, gi); }}
                                className="pointer-events-auto mx-auto flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-[#BCD6C6] hover:bg-white/10"
                              >
                                <CopyIcon className="w-3 h-3" /> duplicate
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {pickerRowId === row.id && ghostCount > 0 && (
                    <div data-row-picker className="mt-1.5 rounded-lg border border-[#C48A3F]/50 bg-[#0A2418] p-2" onClick={(e) => e.stopPropagation()}>
                      <div className="text-[10px] text-[#8DB8A2] mb-1">Click a tile to add it as tile {nTiles + 1} of {target}. Click anywhere else to leave the example unfinished.</div>
                      <div className="flex flex-wrap gap-1">
                        {ALL_MAUVE_TILE_TYPES.filter((t) => defaultCopiesOf(TYPE_INDEX[t.key], deck) > 0).map((t) => (
                          <button key={t.key} type="button" onClick={() => addToRow(row.id, t.key)} title={t.label} className="rounded-md hover:ring-2 hover:ring-[#C48A3F]">
                            <MauveTileView tile={TILE_META_BY_KEY[t.key]} size="dict" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {(
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#D0E4D8]" onClick={(e) => e.stopPropagation()}>
                      <span>{kind === 'set' ? 'Points for this set:' : 'Points for this hand:'}</span>
                      <input
                        type="number"
                        step="1"
                        value={row.points ?? ''}
                        placeholder={kind === 'set' ? String(autoPts) : '0'}
                        onChange={(e) => patchRow(row.id, { points: e.target.value === '' ? undefined : Math.round(Number(e.target.value)) })}
                        className="w-20 bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-[11px] font-mono"
                        aria-label={kind === 'set' ? 'Points for this set' : 'Points for this hand'}
                      />
                      <span className="text-[#8DB8A2]">
                        {row.points === undefined ? (kind === 'set' ? `(game ${autoPts})` : '(no rule)') : kind === 'set' ? 'rule in 4: every matching set in a hand scores this' : 'rule in 4: a hand with these groups scores this'}
                      </span>
                      {row.points !== undefined && (
                        <button type="button" onClick={() => patchRow(row.id, { points: undefined })} className="underline text-[#8DB8A2] hover:text-white">
                          remove rule
                        </button>
                      )}
                    </div>
                  )}

                  {kind === 'set' && row.tiles.length > 0 && row.tiles.length < 3 && (
                    <div className="mt-1.5 text-[11px] text-[#8DB8A2]">
                      {row.tiles.length === 2 ? 'A pair can only be claimed from a discard to win.' : 'A single tile can only be claimed from a discard to win.'}
                    </div>
                  )}
                  {kind === 'set' && (row.tiles.length === 0 || row.tiles.length >= 3) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#D0E4D8]" onClick={(e) => e.stopPropagation()}>
                      <span>Claim a discard for this set:</span>
                      <select
                        value={row.claim ?? ''}
                        onChange={(e) => patchRow(row.id, { claim: (e.target.value || undefined) as 'any' | 'next' | 'none' | undefined })}
                        className="bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-[11px]"
                        aria-label="Who can claim this set"
                      >
                        <option value="">Game default</option>
                        <option value="any">Everyone</option>
                        <option value="next">Next player only</option>
                        <option value="none">Nobody</option>
                      </select>
                      {row.claim && <span className="text-[#8DB8A2]">applies in test play</span>}
                      <span className="text-[#8DB8A2]">A winning tile can always be claimed, whatever the set.</span>
                      {(() => {
                        // The Specials set keeps the deck-wide no-mixing exception (it used to be a box in Rules).
                        const r0 = row.tiles.length >= 4 ? slotFromKeys([...row.tiles].sort((x, y) => x.x - y.x).map((t) => t.key)) : null;
                        if (!r0 || mixExceptionKind(r0.slot) !== 'specials' || !(config.noMix ?? []).includes('color')) return null;
                        const on = (config.noMixAllow ?? []).includes('specials');
                        return (
                          <label className="inline-flex items-center gap-1 cursor-pointer" title="With no mixing of colors on, this set may still mix colors">
                            <input type="checkbox" checked={on} onChange={(e) => { const cur = (config.noMixAllow ?? []).filter((x) => x !== 'specials'); const next = (e.target.checked ? [...cur, 'specials' as const] : cur).sort(); applyConfigHere({ ...config, noMixAllow: next.length ? next : undefined }); }} />
                            Sets can be mixed colors
                          </label>
                        );
                      })()}
                      {true && (
                        <>
                          <label className="inline-flex items-center gap-1 cursor-pointer" title="After you expose this set, draw one more tile, then discard">
                            <input type="checkbox" checked={!!row.drawExtra} onChange={(e) => patchRow(row.id, { drawExtra: e.target.checked })} />
                            Draw an extra tile after exposing
                          </label>
                          <label className="inline-flex items-center gap-1 cursor-pointer" title="If you hold all these tiles on your own turn you may expose them, then draw a tile">
                            <input type="checkbox" checked={!!row.exposeOnTurn} onChange={(e) => patchRow(row.id, { exposeOnTurn: e.target.checked })} />
                            Can be exposed on my turn
                          </label>
                          {row.tiles.length > 0 && row.tiles.length < 4 && <span className="text-[#8DB8A2]">(used when the set has 4 tiles)</span>}
                        </>
                      )}
                    </div>
                  )}

                  {nTiles > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[11px] font-mono tabular-nums text-[#D0E4D8]">
                      {a.over.length > 0 ? (
                        <span className="text-red-300">Impossible: {a.over.join('; ')}</span>
                      ) : (
                        <>
                          {exactF && (
                            <span title={`${a.exact!.ways.toLocaleString()} of ${a.exact!.total.toLocaleString()} possible ${nTiles}-tile draws`}>
                              {`${nTiles}/${N}`}:{' '}
                              <strong className="text-[#C48A3F]">{exactF.oneIn}</strong> ({exactF.pct})
                            </span>
                          )}
                          {contF && nTiles < dealFor && (
                            <span title={`${a.contained!.ways.toLocaleString()} of ${a.contained!.total.toLocaleString()} possible ${dealFor}-tile deals`}>
                              {dealFor}/{N}: <strong className="text-emerald-300">{contF.oneIn}</strong> ({contF.pct})
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {jackpotRow && (
                    <div className="mt-2 rounded-xl border-2 border-yellow-400 bg-yellow-400/10 p-2.5 space-y-1.5 shadow-[0_0_18px_rgba(250,204,21,0.25)]">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-yellow-200">
                        ★ JACKPOT: {scoring.jackpot.label} <span className="tabular-nums">{scoring.jackpot.points} pts</span>
                      </div>
                      <div className="flex flex-wrap items-end gap-3">
                        {[sortedTiles.filter((t) => !TILE_META_BY_KEY[t.key].special), sortedTiles.filter((t) => TILE_META_BY_KEY[t.key].special)].map((grp, gi) => (
                          <div key={gi} className="space-y-0.5">
                            <div className="flex gap-0.5">
                              {grp.map((t) => (
                                <MauveTileView key={t.uid} tile={TILE_META_BY_KEY[t.key]} size="dict" />
                              ))}
                            </div>
                            <div className="text-[10px] text-yellow-100/70">{gi === 0 ? '9 tiles, no three make a set' : 'the three specials'}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {ex && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#D0E4D8]" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        disabled={ex.sets.length === 0}
                        onClick={() => setExplore({ rowId: row.id, view: 'sets', i: rowExplore?.view === 'sets' ? rowExplore.i + 1 : 0 })}
                        className="px-2.5 py-1 rounded-lg border border-yellow-300/50 hover:bg-yellow-300/10 disabled:opacity-40"
                        title="All possible sets"
                      >
                        Possible sets: <strong className="tabular-nums text-yellow-200 text-sm">{ex.sets.length}</strong>
                      </button>
                      {ex.arrangementsSearched && (
                        <button
                          type="button"
                          disabled={ex.arrangements.length === 0}
                          onClick={() => {
                            const next = rowExplore?.view === 'arr' ? rowExplore.i + 1 : 0;
                            const arr = ex.arrangements[next % ex.arrangements.length];
                            applyArrangement(row, exBase, arr);
                            setExplore({ rowId: row.id, view: 'arr', i: next });
                          }}
                          className="px-2.5 py-1 rounded-lg border border-emerald-300/50 hover:bg-emerald-300/10 disabled:opacity-40"
                          title="All winning splits"
                        >
                          Winning hands: <strong className="tabular-nums text-emerald-200 text-sm">{ex.arrangements.length}{ex.arrangementsCapped ? '+' : ''}</strong>
                        </button>
                      )}
                      {originalsRef.current[row.id] && (
                        <button type="button" onClick={() => revertRow(row.id)} className="px-2.5 py-1 rounded-lg bg-[#C82828] text-[#F5F0E1] font-bold">
                          Revert hand
                        </button>
                      )}
                      {curSet && (
                        <span>
                          Set {(rowExplore!.i % ex.sets.length) + 1}/{ex.sets.length}: <strong>{curSet.label}</strong> ·{' '}
                          <strong className="text-yellow-200 tabular-nums">{curSet.points}</strong> pts
                        </span>
                      )}
                      {curArr && (
                        <span>
                          Hand {(rowExplore!.i % ex.arrangements.length) + 1}/{ex.arrangements.length} ·{' '}
                          <strong className="text-emerald-200 tabular-nums">
                            {scoreTileGroups(curArr.map((g) => g.map((ix) => exSorted[ix].key)), allDiff).total}
                          </strong>{' '}
                          pts
                        </span>
                      )}
                    </div>
                  )}

                  {kind === 'hand' && nTiles > 0 && a.points && (
                    <div className="mt-1 text-[11px] text-[#D0E4D8] space-y-0.5">
                      <div>
                        <span className="text-[#8DB8A2]">Points so far: </span>
                        <strong className="text-emerald-300 text-sm tabular-nums">{a.points.total}</strong>
                        <span className="text-[#8DB8A2]">
                          {' '}
                          {a.points.bonuses.length > 0 ? '· ' : ''}
                        </span>
                        {a.points.bonuses.map((b) => `${b.label} +${b.points}`).join(' · ')}
                      </div>
                      <div className="text-[#7FAA94] tabular-nums">
                        Win +{scoring.baseWinPoints} · concealed +{scoring.concealed} · self-draw +{scoring.selfDraw} · locked +{scoring.lockedWin} · locked early +{scoring.earlyLock ?? 1} (first {scoring.earlyLockDraws ?? 3} draws)
                      </div>
                      {a.complete && <div className="font-sans text-[#B0D0BE]">{a.complete}</div>}
                      <div className="flex flex-wrap gap-1">
                        <CopyHandButton groups={a.groups.map((g) => g.keys)} allDiff={allDiff} ctx={{ dealSize }} />
                        <CopyExampleButton groups={a.groups.map((g) => g.keys)} />
                      </div>
                    </div>
                  )}
                  {kind === 'set' && nTiles > 0 && a.groups[0] && (
                    <div className="mt-1 text-[11px] font-sans text-[#B0D0BE]">{a.groups[0].label}</div>
                  )}
                    </>
                  )}
                </div>
              );
            })}
          </div>

            </>
          )}
        </section>

        {/* Feature 3: constructor */}
        <ConstructorPanel collapsed={collapsed.f3} onToggleCollapsed={() => setCollapsed((c) => ({ ...c, f3: !c.f3 }))} deck={deck} allDiff={allDiff} dealSize={dealSize} mode={mode} studies={constructors} onChange={setConstructors} config={config} scoring={scoring} onScoring={setScoring} onAddExample={addExampleRow} onStartExample={startExampleFor} onConfig={(c) => applyConfigHere(c)} />

        <ScoreBench mode={mode} dealSize={dealSize} deck={deck} scoring={scoring} allDiff={allDiff} collapsed={collapsedBench} onToggleCollapsed={() => setCollapsedBench((c) => !c)} />
        <RulesPanel scoring={scoring} config={config} collapsed={collapsedF4} onToggleCollapsed={() => setCollapsedF4((c) => !c)} onScoring={setScoring} onConfig={(c) => applyConfigHere(c)} />
        <RankHands deck={deck} scoring={scoring} config={config} allDiff={allDiff} dealSize={dealSize} studies={constructors} collapsed={collapsedRank} onToggleCollapsed={() => setCollapsedRank((c) => !c)} />
      </main>
      <GameRulesNotes />
      </div>

      {pendingChange && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-[#14402F] border border-white/20 shadow-2xl p-4 space-y-3">
            <div className="font-semibold">This change affects your work</div>
            <ul className="text-sm text-[#DCEBE2] list-disc pl-5 space-y-1">
              {pendingChange.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
            <div className="text-sm">Keep the current deck and make a new one?</div>
            <div className="flex flex-wrap gap-2 justify-end text-sm">
              <button type="button" onClick={() => setPendingChange(null)} className="px-3 py-1.5 rounded-lg border border-white/20 hover:bg-white/10">
                Cancel
              </button>
              <button type="button" onClick={() => { const c = pendingChange.cfg; setPendingChange(null); applyConfigHere(c); }} className="px-3 py-1.5 rounded-lg border border-white/20 hover:bg-white/10">
                Change this deck
              </button>
              <button type="button" onClick={() => { const c = pendingChange.cfg; setPendingChange(null); applyConfigAsNewDeck(c); }} className="px-3 py-1.5 rounded-lg bg-[#C82828] text-[#F5F0E1] font-bold">
                New deck
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right-click menu: copies of one tile in the deck */}
      {ctx && (
        <div
          ref={ctxRef}
          className="fixed z-50 w-56 rounded-xl bg-[#14402F] border border-white/20 shadow-2xl p-3 space-y-2"
          style={{ left: ctx.x, top: ctx.y }}
        >
          <div className="flex items-center gap-2">
            <MauveTileView tile={TILE_META_BY_KEY[ctx.key]} size="sm" />
            <div className="text-xs">
              <div className="font-semibold">{TILE_META_BY_KEY[ctx.key].label}</div>
              <div className="text-[#8DB8A2]">copies in the deck</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setCopies(ctx.key, copiesOf(TYPE_INDEX[ctx.key], deck) - 1)} className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 inline-flex items-center justify-center">
              <Minus className="w-4 h-4" />
            </button>
            <input
              type="number"
              min={0}
              max={20}
              value={copiesOf(TYPE_INDEX[ctx.key], deck)}
              onChange={(e) => setCopies(ctx.key, Number(e.target.value))}
              className="w-16 text-center bg-[#12392A] border border-white/20 rounded-lg py-1 font-mono text-base"
              aria-label="Copies in the deck"
            />
            <button type="button" onClick={() => setCopies(ctx.key, copiesOf(TYPE_INDEX[ctx.key], deck) + 1)} className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 inline-flex items-center justify-center">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#8DB8A2]">
            <button type="button" onClick={() => setCopies(ctx.key, defaultCopiesOf(TYPE_INDEX[ctx.key], deck))} className="underline hover:text-white">
              Reset to {defaultCopiesOf(TYPE_INDEX[ctx.key], deck)}
            </button>
            <span>Deck total: {N}</span>
          </div>
        </div>
      )}

      {playing && (() => {
        const why = whyNotPlayable(config, deck, dealSize, scoring);
        return why === null
          ? <PlayGame cfg={config} deck={deck} dealSize={dealSize} scoring={scoring} allDiff={allDiff} onClose={() => setPlaying(false)} />
          : <PlayTest deck={deck} dealSize={dealSize} allDiff={allDiff} deckName={activeVariant?.name ?? 'Deck'} why={why} onClose={() => setPlaying(false)} />;
      })()}

      {/* Drag ghost */}
      {drag && drag.moved && (
        <div
          className="fixed z-50 pointer-events-none drop-shadow-2xl"
          style={{ left: drag.x - drag.offX, top: drag.y - drag.offY, width: CELL_W, height: CELL_H }}
        >
          <MauveTileView tile={TILE_META_BY_KEY[drag.src.key]} size="sm" selected />
        </div>
      )}
    </div>
  );
}
