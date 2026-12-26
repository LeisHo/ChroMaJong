import { useEffect, useMemo, useRef, useState } from 'react';
import { DraftText } from './DraftText.tsx';
import { TileGroupBuilder } from './TileGroupBuilder.tsx';
import { CopyHandButton, CopyExampleButton, CopyAllExamplesButton, type buildHandReport } from './CopyHandButton.tsx';
import { ArrowUpDown, ChevronDown, Copy, Minus, Play, Plus, Power, RotateCw, Sparkles } from 'lucide-react';
import { TILE_META as TILE_META_BY_KEY, PROP_NAME, COLOR_HEX, buildTypes, groupDefs, specialGroups, type DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import {
  defaultPropRule,
  jackpotPatterns,
  mixExceptionKind,
  jackpotSpecialIdx,
  TYPES,
  TYPE_INDEX,
  copiesOf,
  MAX_ENUMERATION,
  MAX_GROUP_SIZE,
  PROPS,
  VALUE_OPTIONS,
  adaptSlotToSize,
  binom,
  deriveSharedSlots,
  defaultHandRule,
  type HandRule,
  defaultSlot,
  deckSize,
  estimateEnumeration,
  formatOdds,
  jackpotWays,
  ratio,
  scoreTileGroups,
  groupMatchesSlot,
  makeGroup,
  explainHandMismatch,
  handRuleReplaces,
  quadsOn,
  handFitsType,
  isCompleteHand,
  activeScoring,
  slotSize,
  sharedNeed,
  specTileCount,
  explainImpossible,
  tallyExamples,
  type ConstructorResult,
  type ConstructorSpec,
  type DeckSpec,
  type HandPropMode,
  type PropName,
  type PropRule,
  type RelMode,
  type SlotRule,
} from '../../../shared/mauveProbability.ts';
import { outrankedBy, outrankedByName } from '../../../shared/outranked.ts';
import { fallbackFor } from '../../../shared/exampleFallback.ts';
import type { TileColor } from '../../../shared/mauveTypes.ts';
import { MauveTileGlyph } from '../MauveTileView.tsx';
import { SketchTile as MauveTileView } from './SketchTile.tsx';

type MauveSetKind = string;
const pr = (rule: SlotRule, p: PropName): PropRule => rule.props[p] ?? defaultPropRule();
import { typePoints } from '../../../shared/typePoints.ts';
import { adoptLegacyGen, calcKey, exampleSig, getArchive, getCachedResult, getCarried, getExampleState, getGenExamples, getLastResult, pointsSig, putArchive, putCachedResult, putExampleState, putGenExamples, seedArchiveFromResults, setLastResult } from './resultCache.ts';
import { handFacts, textHash } from './exampleArchive.ts';
import { handConflicts, newConflict, noMixClash } from './handConflicts.ts';
import { carriedCandidates } from './carryExamples.ts';
import { makeUid, type ConstructorStudy, type StudyKind } from './sketcherStore.ts';

const PROP_LABEL = PROP_NAME;
/** Values shown so far in calculated examples (all hand and set types), so new examples favor the least-shown ones. */
const exampleTally: Record<string, number> = {};
/** Ids of hand/set types added this session (they start expanded). */
const justAdded = new Set<string>();

export function resetExampleBalance(): void {
  for (const k of Object.keys(exampleTally)) delete exampleTally[k];
}
/** Set kinds for the active deck: Triple, then sets sharing N-1 ... 0 properties. */
/** The "Pairs Count" box as shown: its own value once it has been clicked, otherwise how the type already treated the pair (checked when the pair counts in a whole-hand rule it has). */
function pairsCountShown(h: HandRule): boolean {
  if (h.pairsCount !== undefined) return h.pairsCount;
  return PROPS.some((p) => (h.props[p] ?? 'any') !== 'any') || Boolean(h.family) || Boolean(h.allSpecials) || Boolean(h.noRepeats) || h.distinctSets;
}

function kindOptions(): Array<{ kind: MauveSetKind; label: string }> {
  const P = PROPS.length;
  return [
    { kind: 'pure_triple', label: 'Triple' },
    ...Array.from({ length: P }, (_x, i) => {
      const n = P - 1 - i;
      return { kind: `set_${n}same`, label: n === 0 ? 'All different' : `${n}-match` };
    }),
  ];
}
const HAND_MODES: Array<{ mode: HandPropMode; label: string }> = [
  { mode: 'any', label: 'Any' },
  { mode: 'single', label: 'One value' },
  { mode: 'two', label: 'Exactly 2' },
  { mode: 'max_two', label: '2 or fewer' },
  { mode: 'three', label: 'All 3+' },
  { mode: 'four', label: 'All 4+' },
  { mode: 'not_single', label: 'Not one' },
];

const AUTO_RUN_LIMIT = 400_000;
/** A type keeps at most this many saved examples; Recalculate adds new ones up to it. */
export const MAX_EXAMPLES = 50;
/** Recalculate all runs the quick types first and the huge ones (counted by sampling random deals) last. */
const byWorkSize = (list: ConstructorStudy[], deck: DeckSpec): string[] =>
  list.map((x, i) => ({ id: x.id, i, e: estimateEnumeration(x.spec, deck) })).sort((p, q) => p.e - q.e || p.i - q.i).map((x) => x.id);

// ---------------------------------------------------------------------------
// Presets (Leis's examples and the brief's patterns)
// ---------------------------------------------------------------------------

/** The odds to use for a result: sampled when the exact count hit its limit and enough deals qualified. */
/** Time budget of Generate examples (ms): its progress bar follows it. */
const GEN_MS = 2500;
const GEN_PER_CLICK = 8;

/**
 * The odds to show for a result. A count that stopped at its limit is only a part of the answer and is never the odds: the sampled estimate is used
 * (with how few deals qualified when there are only a few); with no sample at all there are no odds yet (undefined).
 */
const bestP = (r?: { p: number; truncated?: boolean; sampled?: { p: number; hits: number; samples: number } }): number | undefined => {
  if (!r) return undefined;
  if (!r.truncated) return r.p;
  if (!r.sampled) return undefined;
  return r.sampled.hits > 0 ? r.sampled.p : 3 / Math.max(1, r.sampled.samples);
};
/** Odds raised where a type that accepts everything another type accepts would otherwise look rarer (set by the panel). */
let ODDS_ADJ: Record<string, number> = {};

/** Point breakdown of one example: set points plus each bonus line. */
function ExampleBreakdown({ groups, allDiff, ctx }: { groups: string[][]; allDiff: boolean; ctx?: Parameters<typeof buildHandReport>[2] }) {
  const hp = scoreTileGroups(groups, allDiff);
  return (
    <div className="rounded-lg bg-[#0C2A1D] border border-white/10 px-2 py-1 text-[11px] text-[#BCD6C6] space-y-0.5">
      {hp.bonuses.map((b, i) => (
        <div key={i}>
          {b.label}: <strong className="text-emerald-300 tabular-nums">{b.points >= 0 ? '+' : ''}{b.points}</strong>
        </div>
      ))}
      <div className="border-t border-white/10 pt-0.5">
        Total <strong className="text-emerald-300 tabular-nums">{hp.total}</strong> pts
      </div>
      <div className="flex flex-wrap gap-1">
        <CopyHandButton groups={groups} allDiff={allDiff} ctx={ctx} />
        <CopyExampleButton groups={groups} title={ctx?.typeName} />
      </div>
    </div>
  );
}

function slot(patch: Partial<SlotRule> & { props?: Partial<SlotRule['props']> } = {}): SlotRule {
  const base = defaultSlot();
  return { ...base, ...patch, props: { ...base.props, ...(patch.props ?? {}) } };
}

const kindOfSpec = (spec: ConstructorSpec): StudyKind => (spec.numSets > 1 ? 'hand' : 'set');


// ---------------------------------------------------------------------------
// Visual summary
// ---------------------------------------------------------------------------

type Desc = { kind: 'fixed'; value: string } | { kind: 'var'; label: string; options: string[] } | { kind: 'any'; options: string[] };

/** Describe what each of the 3 tiles in a set looks like for one property. */
function describeProp(rule: SlotRule['props'][PropName], prop: PropName): [Desc, Desc, Desc] {
  const all = (VALUE_OPTIONS[prop] ?? []).map((o) => o.value).filter((v) => prop !== 'shape' || !['clover', 'moon', 'sun'].includes(v));
  const opts = rule.values.length ? rule.values : all;
  if (rule.rel === 'same') {
    if (opts.length === 1) {
      const d: Desc = { kind: 'fixed', value: opts[0] };
      return [d, d, d];
    }
    const d: Desc = { kind: 'var', label: 'A', options: opts };
    return [d, d, d];
  }
  if (rule.rel === 'diff') {
    if (opts.length === 3) return opts.map((v) => ({ kind: 'fixed', value: v }) as Desc) as [Desc, Desc, Desc];
    return ['A', 'B', 'C'].map((l) => ({ kind: 'var', label: l, options: opts }) as Desc) as [Desc, Desc, Desc];
  }
  if (opts.length === 1) {
    const d: Desc = { kind: 'fixed', value: opts[0] };
    return [d, d, d];
  }
  const d: Desc = { kind: 'any', options: opts };
  return [d, d, d];
}

function SchemaTile({ color, count, shape }: { color: Desc; count: Desc; shape: Desc }) {
  const allFixed = color.kind === 'fixed' && count.kind === 'fixed' && shape.kind === 'fixed';
  if (allFixed) {
    const key = `${color.value}_${count.value}_${shape.value}` as keyof typeof TILE_META_BY_KEY;
    const meta = TILE_META_BY_KEY[key] ?? TILE_META_BY_KEY[`${color.value}_1_${shape.value}` as keyof typeof TILE_META_BY_KEY];
    if (meta) return <MauveTileView tile={meta} size="md" />;
  }
  const colorHex = color.kind === 'fixed' ? COLOR_HEX[color.value] : null;
  const bg = '#F5EFE2';
  const band =
    color.kind === 'fixed'
      ? null
      : `linear-gradient(90deg, ${color.options
          .map((c, i, a) => `${COLOR_HEX[c]} ${(i / a.length) * 100}%, ${COLOR_HEX[c]} ${((i + 1) / a.length) * 100}%`)
          .join(', ')})`;
  const glyphShape = shape.kind === 'fixed' ? shape.value : null;
  const glyphCount = count.kind === 'fixed' ? Number(count.value) : 1;
  return (
    <div
      className="relative w-12 h-[64px] sm:w-[58px] sm:h-[76px] rounded-[9px] border-2 border-dashed border-[#8DB8A2] overflow-hidden flex items-center justify-center"
      style={{ background: bg }}
    >
      {band && <div className="absolute top-0 left-0 right-0 h-1.5" style={{ background: band }} />}
      {glyphShape && !['clover', 'moon', 'sun'].includes(glyphShape) ? (
        <div className="w-full h-full p-1">
          <MauveTileGlyph
            color={(color.kind === 'fixed' ? color.value : 'blue') as TileColor}
            count={glyphCount as 1 | 2 | 3}
            shape={glyphShape as 'circle'}
            className={`w-full h-full overflow-visible ${colorHex ? '' : 'opacity-40 grayscale'}`}
          />
        </div>
      ) : glyphShape ? (
        <MauveTileView tile={TILE_META_BY_KEY[`${glyphShape === 'clover' ? 'red' : glyphShape === 'moon' ? 'blue' : 'yellow'}_1_${glyphShape}` as keyof typeof TILE_META_BY_KEY]} size="sm" />
      ) : (
        <span className="text-2xl font-bold" style={{ color: colorHex ?? '#2E7A53' }}>
          {count.kind === 'fixed' ? count.value : <span className="text-sm font-semibold">any</span>}
        </span>
      )}
    </div>
  );
}

function relText(rule: SlotRule['props'][PropName]): string {
  const v = rule.values.length ? ` (${rule.values.join(' or ')})` : '';
  if (rule.rel === 'same') return `all the same${v}`;
  if (rule.rel === 'diff') return `all different${v}`;
  if (rule.rel === 'mixed') return `two the same, one different${v}`;
  return rule.values.length ? `any of ${rule.values.join(' / ')}` : 'any';
}

function SlotSummary({ rule, index, uniform, numSets }: { rule: SlotRule; index: number; uniform: boolean; numSets: number }) {
  const size = slotSize(rule);
  // A Triple is 3 identical tiles: show every property as "same".
  const pureOnly = rule.kinds.length === 1 && rule.kinds[0] === 'pure_triple';
  const asSame = (r: SlotRule['props'][PropName]) => (pureOnly ? { ...r, rel: 'same' as RelMode } : r);
  const d = {
    color: describeProp(asSame(rule.props.color), 'color'),
    count: describeProp(asSame(rule.props.count), 'count'),
    shape: describeProp(asSame(rule.props.shape), 'shape'),
  };
  const onlySpecial = rule.specials === 'only';
  return (
    <div className="rounded-xl bg-[#0C2A1D] border border-white/10 p-2 space-y-1.5">
      <div className="text-[10px] uppercase tracking-wide text-[#C48A3F] font-semibold">
        {uniform
          ? numSets > 1
            ? `Applies to each of the ${numSets} groups (${size} ${size === 1 ? 'tile' : 'tiles'} each)`
            : size === 3
              ? 'The set'
              : `The group (${size} ${size === 1 ? 'tile' : 'tiles'})`
          : `Group ${index + 1} (${size} ${size === 1 ? 'tile' : 'tiles'})`}
      </div>
      <div className="flex items-center gap-1">
        {onlySpecial ? (
          ['clover', 'moon', 'sun']
            .filter((s) => !pr(rule, 'shape').values.length || pr(rule, 'shape').values.includes(s))
            .slice(0, 1)
            .map((s) => Array.from({ length: size }, (_x, i) => i).map((i) => (
              <MauveTileView key={`${s}${i}`} tile={TILE_META_BY_KEY[`${s === 'clover' ? 'red' : s === 'moon' ? 'blue' : 'yellow'}_1_${s}` as keyof typeof TILE_META_BY_KEY]} size="md" />
            )))
        ) : (
          Array.from({ length: size }, (_x, i) => <SchemaTile key={i} color={d.color[i % 3]} count={d.count[i % 3]} shape={d.shape[i % 3]} />)
        )}
      </div>
      <div className="text-[10px] text-[#BCD6C6] leading-snug">
        {size === 3
          ? rule.kinds.map((k) => kindOptions().find((o) => o.kind === k)?.label).join(' / ') || 'no set kinds'
          : rule.sharedCounts && rule.sharedCounts.length
            ? `${rule.sharedCounts.join(' or ')} of 3 properties the same`
            : 'any tiles'}
        {rule.sequence ? ' · in sequence' : ''}
        {rule.specials === 'exclude' ? ' · no specials' : rule.specials === 'only' ? ' · specials only' : ''}
        <br />
        {PROPS.map((p) => `${PROP_LABEL[p]}: ${relText(pr(rule, p))}`).join(' · ')}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

function Chip({ on, onClick, children, disabled, title }: { on: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`px-2 py-1 rounded-md text-[11px] border transition-colors ${disabled ? 'opacity-35 cursor-not-allowed ' : ''}${
        on ? 'bg-[#C82828] text-[#F5F0E1] border-[#C48A3F] font-bold' : 'bg-[#12392A] border-white/15 hover:border-white/30'
      }`}
    >
      {children}
    </button>
  );
}

export function SlotEditor({ rule, onChange, allDiff, hideSize, hideSpecials, kindBlock, mustExistOffer, identityOffer, specialGroupDefs }: { specialGroupDefs?: Array<{ id: string; name: string }>; mustExistOffer?: boolean; identityOffer?: boolean; rule: SlotRule; onChange: (r: SlotRule) => void; allDiff: boolean; hideSize?: boolean; hideSpecials?: boolean; kindBlock?: (kinds: MauveSetKind[]) => string | null }) {
  const toggleKind = (k: MauveSetKind) =>
    onChange({ ...rule, kinds: rule.kinds.includes(k) ? rule.kinds.filter((x) => x !== k) : [...rule.kinds, k] });
  const setProp = (p: PropName, patch: Partial<SlotRule['props'][PropName]>) =>
    onChange({ ...rule, props: { ...rule.props, [p]: { ...pr(rule, p), ...patch } } });
  const size = slotSize(rule);
  const toggleShared = (n: number) => {
    const cur = rule.sharedCounts ?? [];
    onChange({ ...rule, sharedCounts: cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort() });
  };
  return (
    <div className="space-y-2">
      {!hideSize && (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-[#8DB8A2] w-16">Tiles</span>
        <button type="button" onClick={() => onChange({ ...rule, size: Math.max(1, size - 1) })} className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 inline-flex items-center justify-center" aria-label="Fewer tiles in this group">
          <Minus className="w-3 h-3" />
        </button>
        <input
          type="number"
          min={1}
          max={MAX_GROUP_SIZE}
          value={size}
          onChange={(e) => onChange({ ...rule, size: Math.max(1, Math.min(MAX_GROUP_SIZE, Math.round(Number(e.target.value) || 1))) })}
          className="w-14 text-center bg-[#12392A] border border-white/20 rounded-md py-0.5 font-mono text-xs"
          aria-label="Tiles in this group"
        />
        <button type="button" onClick={() => onChange({ ...rule, size: Math.min(MAX_GROUP_SIZE, size + 1) })} className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 inline-flex items-center justify-center" aria-label="More tiles in this group">
          <Plus className="w-3 h-3" />
        </button>
        <span className="text-[11px] text-[#5F8F77]">{size === 3 ? 'set' : size === 2 ? 'pair' : size === 1 ? 'single' : 'group'}</span>
      </div>
      )}
      {size === 3 ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-[#8DB8A2] w-16">Set kind</span>
          {kindOptions().map((o) => (
            <Chip key={o.kind} on={rule.kinds.includes(o.kind)} onClick={() => toggleKind(o.kind)} disabled={!!kindBlock?.(rule.kinds.includes(o.kind) ? rule.kinds.filter((x) => x !== o.kind) : [...rule.kinds, o.kind])} title={kindBlock?.(rule.kinds.includes(o.kind) ? rule.kinds.filter((x) => x !== o.kind) : [...rule.kinds, o.kind]) ?? undefined}>
              {o.label}
            </Chip>
          ))}
        </div>
      ) : (
        size > 1 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-[#8DB8A2] w-16">Same in</span>
            {Array.from({ length: PROPS.length + 1 }, (_x, n) => n).map((n) => (
              <Chip key={n} on={(rule.sharedCounts ?? []).includes(n)} onClick={() => toggleShared(n)}>
                {n === PROPS.length ? (size === 2 ? '3 properties (identical pair)' : '3 properties (identical)') : `${n} ${n === 1 ? 'property' : 'properties'}`}
              </Chip>
            ))}
          </div>
        )
      )}
      {identityOffer && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" title="Every tile of this group must match the player's own identity (the property ticked). A player who has no such property cannot make this group. Odds and examples have no player: they count a group made of one value of the property, so the chance for one particular player is lower (about that divided by the number of values).">
          <span className="text-[#8DB8A2] w-16">Must Match Identity</span>
          {(['color', 'shape', 'fill'] as const).map((q) => (
            <label key={q} className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(rule.matchIdentity?.[q])}
                onChange={(e) => {
                  const mi = { ...(rule.matchIdentity ?? {}), [q]: e.target.checked || undefined };
                  onChange({ ...rule, matchIdentity: mi.color || mi.shape || mi.fill ? mi : undefined });
                }}
              />
              {q === 'color' ? 'Color' : q === 'shape' ? 'Shape' : 'Fill'}
            </label>
          ))}
        </div>
      )}
      {mustExistOffer && size <= 2 && (
        <label className="flex flex-wrap items-center gap-1.5 text-[11px] cursor-pointer" title={`The ${size === 1 ? 'tile' : 'tiles'} of this ${size === 1 ? 'single' : 'pair'} must also be in one of the hand's sets of 3 or 4. Applies to every group of ${size} ${size === 1 ? 'tile' : 'tiles'} in this hand type.`}>
          <span className="w-16" />
          <input type="checkbox" checked={Boolean(rule.mustExist)} onChange={(e) => onChange({ ...rule, mustExist: e.target.checked || undefined })} />
          Must Be an Existing Tile
          <span className="text-[#5F8F77]">(also in one of the sets of 3 or 4)</span>
        </label>
      )}
      {!hideSpecials && <div className="flex flex-wrap items-center gap-1">
        <span className="text-[11px] text-[#8DB8A2] w-16">Specials</span>
        {(['allow', 'exclude', 'only'] as const).map((s) => (
          <Chip key={s} on={rule.specials === s} onClick={() => onChange({ ...rule, specials: s })}>
            {s === 'allow' ? 'Allowed' : s === 'exclude' ? 'None' : 'Only specials'}
          </Chip>
        ))}
      </div>}
      {!hideSpecials && rule.specials === 'only' && specialGroupDefs && specialGroupDefs.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" title="Which group of special tiles the specials of this group come from. Any group = no limit.">
          <span className="text-[#8DB8A2] w-16">Special group</span>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={!rule.specialGroups?.length} onChange={() => onChange({ ...rule, specialGroups: undefined })} />
            Any group
          </label>
          {specialGroupDefs.map((g) => (
            <label key={g.id} className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(rule.specialGroups?.includes(g.id))}
                onChange={(e) => {
                  const cur = (rule.specialGroups ?? []).filter((x) => x !== g.id);
                  const next = e.target.checked ? [...cur, g.id] : cur;
                  onChange({ ...rule, specialGroups: next.length ? next : undefined });
                }}
              />
              {g.name}
            </label>
          ))}
        </div>
      )}
      {PROPS.includes('count') && (
        <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
          <span className="w-16 text-[#8DB8A2]">Numbers</span>
          <input type="checkbox" checked={Boolean(rule.sequence)} onChange={(e) => onChange({ ...rule, sequence: e.target.checked })} />
          In sequence (1-2-3)
        </label>
      )}
      {PROPS.map((p) => (
        <div key={p} className="flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-[#8DB8A2] w-16">{PROP_LABEL[p]}</span>
          {(['any', 'same', 'diff'] as RelMode[]).map((r) => (
            <Chip key={r} on={pr(rule, p).rel === r} onClick={() => setProp(p, { rel: r })}>
              {r === 'any' ? 'Any' : r === 'same' ? 'All same' : 'All different'}
            </Chip>
          ))}
          <span className="text-[11px] text-[#5F8F77] mx-1">values</span>
          {(VALUE_OPTIONS[p] ?? []).map((o) => (
            <Chip
              key={o.value}
              on={pr(rule, p).values.includes(o.value)}
              onClick={() =>
                setProp(p, {
                  values: pr(rule, p).values.includes(o.value)
                    ? pr(rule, p).values.filter((x) => x !== o.value)
                    : [...pr(rule, p).values, o.value],
                })
              }
            >
              {p === 'color' ? <span className="inline-block w-2.5 h-2.5 rounded-full mr-1 align-middle border border-white/40" style={{ background: COLOR_HEX[o.value] }} /> : null}
              {o.label}
            </Chip>
          ))}
        </div>
      ))}
    </div>
  );
}

interface RunState {
  status: 'idle' | 'running' | 'done' | 'error';
  progress: number;
  phase?: 'sampling';
  result?: ConstructorResult;
  error?: string;
  specJson?: string;
  /** The result came from the saved results and its points table was made with other point values. */
  /** Point values the points table was made with. */
  resultSig?: string;
  /** The result shown is the type's last one, made for an earlier deck or rules (cache key of that result). */
  outdatedKey?: string;
}

/** Probability of each hand type of the deck (by id), set by the panel before its cards render: an example must not also fit a higher-paying or rarer type. */
let OUTRANK_ODDS: Record<string, number> = {};
let OUTRANK_SIG = '';
/** For a type whose every hand also fits a switched-on type that scores more (or is rarer): that type's name, by id (from the rules, not from examples). */
let OUTRANK_COVER: Record<string, string> = {};

/**
 * Examples (Leis, 12-26; shared/exampleFallback.ts, one switch): in the decks the switch names, a type with at least one hand of its own shows only such hands; a type with none shows hands that
 * fit it but are paid as a higher type (labelled under the example). The hands known for the type are the saved generated ones and the last result's.
 */
const PROPER_MEMO = new Map<string, boolean>();
function hasProperExample(deck: DeckSpec, study: ConstructorStudy, allDiff: boolean): boolean {
  const pool: string[][][] = [...getGenExamples(study.id), ...((getLastResult(study.id)?.result.examples as string[][][] | undefined) ?? [])];
  const key = `${study.id}|${pool.length}|${OUTRANK_SIG}|${study.points}|${study.off}|${JSON.stringify(study.spec).length}`;
  const hit = PROPER_MEMO.get(key);
  if (hit !== undefined) return hit;
  const r = pool.some((e) => exampleFitsStrict(e, deck, study, allDiff, false));
  if (PROPER_MEMO.size > 400) PROPER_MEMO.clear();
  PROPER_MEMO.set(key, r);
  return r;
}
function exampleFits(ex: string[][], deck: DeckSpec, study: ConstructorStudy, allDiff: boolean): boolean {
  if (exampleFitsStrict(ex, deck, study, allDiff, false)) return true;
  if (!fallbackFor(study.id) || (study.kind ?? 'hand') !== 'hand' || !study.points || study.off) return false;
  return !hasProperExample(deck, study, allDiff) && exampleFitsStrict(ex, deck, study, allDiff, true);
}
/** "(will be scored as ...)": the type(s) that really pay a shown hand when it is not a hand of this type's own. Worked out from the rules and points as they are now. */
function scoredAsLabel(ex: string[][], study: ConstructorStudy, allDiff: boolean): string | null {
  if (!fallbackFor(study.id) || (study.kind ?? 'hand') !== 'hand' || !study.points || study.off) return null;
  try {
    const sc = scoreTileGroups(ex, allDiff);
    if ((sc.paidTypes ?? []).includes(study.id) && !outrankedBy(ex, study.id, OUTRANK_ODDS)) return null;
    const names = (sc.matchedTypes ?? []).filter((m) => m.id && (sc.paidTypes ?? []).includes(m.id)).map((m) => m.name);
    return names.length ? names.join(' + ') : null;
  } catch {
    return null;
  }
}
/** An example still fits when every tile exists in the deck with enough copies and (for a hand type) the hand is paid under this type (allowOutranked: or fits it but is paid as a higher type). */
function exampleFitsStrict(ex: string[][], deck: DeckSpec, study: ConstructorStudy, allDiff: boolean, allowOutranked: boolean): boolean {
  const used: Record<string, number> = {};
  for (const g of ex) for (const k of g) {
    const ix = TYPE_INDEX[k];
    if (ix === undefined) return false;
    used[k] = (used[k] ?? 0) + 1;
    if (used[k] > copiesOf(ix, deck)) return false;
  }
  if (study.kind === 'set') {
    // A set type's example is one group: it must fit the set type's own pattern under the deck's rules (so "no mixing" decks never show a mixed set).
    try {
      const slot = study.spec.slots[0];
      for (const g of ex) {
        if (g.length < 3 || !slot || g.length !== (slot.size ?? 3)) continue;
        if (!groupMatchesSlot(makeGroup(g.map((k) => TYPE_INDEX[k])), slot)) return false;
      }
    } catch {
      return false;
    }
    return true;
  }
  if ((study.kind ?? 'hand') === 'hand') {
    try {
      // A type with points is checked by being paid under it; a type with no points (or switched off) is never paid, so its examples are checked against its rules.
      if (!isCompleteHand(study.spec, ex)) return false;
      if (study.spec.hand?.jackpot) return handFitsType(study.spec, ex); // a jackpot is paid by its own rule, never by scoreTileGroups
      if (study.points && !study.off) {
        if ((scoreTileGroups(ex, allDiff).paidTypes ?? []).includes(study.id) && !outrankedBy(ex, study.id, OUTRANK_ODDS)) return true;
        return allowOutranked && handFitsType(study.spec, ex);
      }
      return handFitsType(study.spec, ex);
    } catch {
      return false;
    }
  }
  return true;
}

function StudyCard({
  study,
  deck,
  allDiff,
  dealSize,
  config,
  scoring,
  onChange,
  onPatch,
  onDelete,
  onDuplicate,
  onApplyToAll,
  collapseSignal,
  recalcCurrent,
  onRecalcDone,
  onStartExample,
  rangeValue,
  cancelSignal = 0,
  onBusy,
  queued = false,
  onCancelQueued,
  onConfig,
}: {
  onConfig?: (c: DeckConfig) => void;
  queued?: boolean;
  onCancelQueued?: (id: string) => void;
  cancelSignal?: number;
  onBusy?: (id: string, busy: boolean) => void;
  rangeValue?: number | null;
  onStartExample?: (label: string, kind: StudyKind, size: number) => void;
  onApplyToAll?: (patch: Partial<ConstructorStudy>) => void;
  study: ConstructorStudy;
  deck: DeckSpec;
  config: DeckConfig;
  scoring: DeckScoring;
  allDiff: boolean;
  dealSize: number;
  onChange: (s: ConstructorStudy) => void;
  /** Changes only the given fields of this card's type in the current list (for text that is committed after a delay). */
  onPatch: (patch: Partial<ConstructorStudy>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  /** Collapse all / expand all: every card follows the latest signal. */
  collapseSignal: { n: number; open: boolean };
  /** Recalculate all: the one type that should be recalculating now (null = none). */
  recalcCurrent: string | null;
  onRecalcDone: () => void;
}) {
  const { spec } = study;
  // Cards start collapsed; one the user has just added starts open.
  const [open, setOpen] = useState(justAdded.has(study.id));
  // The "Any n of these" choice made while "Same properties in every set" is still off (it applies when that box is ticked).
  const [wantN, setWantN] = useState<number | null>(null);
  useEffect(() => {
    if (collapseSignal.n > 0) setOpen(collapseSignal.open);
  }, [collapseSignal.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [slotTab, setSlotTab] = useState(0);
  const [exCycle, setExCycle] = useState(0);
  const [run, setRun] = useState<RunState>(() => {
    // A type whose deck or rules changed keeps showing its last result (out of date) until it is recalculated.
    const hit = getCachedResult(calcKey(study.spec, deck, allDiff, dealSize, config, scoring));
    if (hit) return { status: 'idle', progress: 0 };
    const last = getLastResult(study.id);
    return last ? { status: 'done', progress: 1, result: last.result, specJson: last.key, resultSig: last.sig, outdatedKey: last.key } : { status: 'idle', progress: 0 };
  });
  /** Examples made by Generate examples (no odds), per calculation input. */
  const [genEx, setGenEx] = useState<string[][][]>([]);
  const [genState, setGenState] = useState<{ busy: boolean; msg?: string }>({ busy: false });
  /** Generate examples progress (0..1): the builder works for a fixed time budget, so the bar follows the clock. */
  const [genProgress, setGenProgress] = useState(0);
  /** Some examples no longer fit (they went to the archive) and Generate examples has not refilled the list since. */
  const [exStale, setExStale] = useState(false);
  const genWorkerRef = useRef<Worker | null>(null);
  const beforeRunRef = useRef<RunState | null>(null);
  useEffect(() => {
    if (!genState.busy) { setGenProgress(0); return; }
    const t0 = Date.now();
    const id = setInterval(() => setGenProgress(Math.min(0.97, (Date.now() - t0) / GEN_MS)), 100);
    return () => clearInterval(id);
  }, [genState.busy]);
  // Old examples carried over to a changed deck (each with candidate tiles): the first candidate the real scorer pays under this type is used.
  const [carryTick, setCarryTick] = useState(0);
  const carriedEx = useMemo(() => {
    const fit: string[][][] = [];
    const misfit: string[][][] = [];
    for (const cands of carriedCandidates(study.id, config)) {
      const good = cands.find((c) => exampleFits(c, deck, study, allDiff));
      if (good) fit.push(good);
      else if (cands[0]) misfit.push(cands[0]);
    }
    return { fit, misfit };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [study.id, study.spec, study.points, study.off, deck, scoring, carryTick]);
  useEffect(() => setCarryTick((t) => t + 1), [config]); // eslint-disable-line react-hooks/exhaustive-deps
  const workerRef = useRef<Worker | null>(null);
  const jobRef = useRef(0);
  const recalcRef = useRef(false);
  // Hands with 4-tile groups (kong-like, draw a tile after exposing) may need more tiles than the deal: the deal grows to fit.
  const hasQuad = spec.uniform ? slotSize(spec.slots[0]) >= 4 : spec.slots.slice(0, spec.numSets).some((x) => slotSize(x) >= 4);
  const dealSizeBase = dealSize;
  dealSize = hasQuad ? Math.max(dealSizeBase, specTileCount(spec)) : dealSizeBase;
  const specJson = calcKey(spec, deck, allDiff, dealSize, config, scoring);
  const sigNow = pointsSig(scoring);
  const estimate = useMemo(() => estimateEnumeration(spec, deck), [specJson]); // eslint-disable-line react-hooks/exhaustive-deps

  /** In "same for all groups" mode with mixed sizes, the per-group rules are always derived from the shared rule. */
  const rederive = (sp: ConstructorSpec): ConstructorSpec => (sp.sharedAll && !sp.uniform ? { ...sp, slots: deriveSharedSlots(sp) } : sp);
  const setSpec = (patch: Partial<ConstructorSpec>) => onChange({ ...study, spec: rederive({ ...spec, ...patch }) });

  const [showPts, setShowPts] = useState(true);
  const [building, setBuilding] = useState<string[][] | null>(null);
  const [openManual, setOpenManual] = useState<number | null>(null);
  const [openEx, setOpenEx] = useState<number | null>(null);
  const tooManyTiles = specTileCount(spec) > dealSize;
  const start = (force = false) => {
    if (tooManyTiles) {
      workerRef.current?.terminate();
      // The earlier result (if any) stays on screen, out of date.
      setRun((r) => ({ status: 'error', progress: 0, error: `Impossible: the groups need ${specTileCount(spec)} tiles but the deal is ${dealSize}.`, specJson: r.result ? r.specJson : specJson, ...(r.result ? { result: r.result, resultSig: r.resultSig } : {}) }));
      return;
    }
    const hit = force ? null : getCachedResult(specJson);
    if (hit) {
      workerRef.current?.terminate();
      setRun({ status: 'done', progress: 1, result: hit.result, specJson, resultSig: hit.sig });
      setLastResult(study.id, specJson);
      return;
    }
    // Recalculating keeps the type's earlier examples (also those found for other tiles or rules) and looks for more, up to MAX_EXAMPLES in all.
    // Earlier examples that still fit come first; the ones that no longer fit are kept after them (marked, not counted) while there is room.
    const earlier = getCachedResult(specJson)?.result ?? (run.result as ConstructorResult | undefined) ?? getLastResult(study.id)?.result;
    const genPrev = [...getGenExamples(study.id), ...carriedEx.fit, ...carriedEx.misfit];
    const fitsNow = (ex: string[][]): boolean => exampleFits(ex, deck, study, allDiff);
    const prevAllEx: string[][][] = [...(((earlier?.examples as string[][][] | undefined) ?? [])), ...genPrev];
    // Examples that no longer fit leave this type's list for the shared archive (nothing is deleted; other types can use them).
    const droppedNow = prevAllEx.filter((e) => !fitsNow(e));
    if (droppedNow.length) putArchive(droppedNow.map((g) => ({ g, f: handFacts(g) })));
    const prevEx: string[][][] = prevAllEx.filter(fitsNow).slice(0, MAX_EXAMPLES);
    const prevResult = prevEx.length ? (earlier ?? ({} as ConstructorResult)) : undefined;
    workerRef.current?.terminate();
    const w = new Worker(new URL('./constructorWorker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    const jobId = ++jobRef.current;
    // Recalculating keeps the old result on screen (display and examples) while the new one is worked out.
    const shownBefore = getCachedResult(specJson)?.result ?? (run.result as ConstructorResult | undefined);
    beforeRunRef.current = run;
    setRun({ status: 'running', progress: 0, specJson: shownBefore && run.specJson !== specJson ? run.specJson : specJson, ...(shownBefore ? { result: shownBefore, resultSig: getCachedResult(specJson)?.sig ?? run.resultSig } : {}) });
    const recalcFail = (msg: string) => {
      w.terminate();
      if (jobRef.current !== jobId) return;
      setRun((r) => ({ status: 'error', progress: 0, error: msg, specJson: r.result ? r.specJson : specJson, ...(r.result ? { result: r.result, resultSig: r.resultSig } : {}) }));
    };
    w.onerror = (ev) => { ev.preventDefault?.(); recalcFail('The calculation program could not run. Refresh the page (the site was probably updated) and try again.'); };
    w.onmessageerror = () => recalcFail('The calculation program could not run. Refresh the page and try again.');
    w.onmessage = (e) => {
      if (e.data.jobId !== jobId) return;
      if (typeof e.data.progress === 'number') setRun((r) => ({ ...r, progress: e.data.progress, phase: e.data.phase }));
      if (e.data.result) {
        let result = e.data.result;
        // Recalculating only counts: no new examples are looked for here (Generate examples does that). The earlier ones stay.
        if (!prevResult) result = { ...result, examples: [] };
        if (prevResult) {
          // Earlier examples that still fit stay, new ones are added after them, and earlier ones that no longer fit fill what is left (up to MAX_EXAMPLES).
          const sig = (ex: string[][]) => ex.map((g) => [...g].sort().join('.')).sort().join('|');
          const seen = new Set<string>();
          const merged: string[][][] = [];
          const add = (x: string[][]) => {
            if (merged.length >= MAX_EXAMPLES || seen.has(sig(x))) return;
            seen.add(sig(x));
            merged.push(x);
          };
          prevEx.filter((x) => exampleFits(x, deck, study, allDiff)).forEach(add);
          prevEx.forEach(add);
          result = { ...result, examples: merged };
        }
        tallyExamples(exampleTally, result.examples);
        // After recalculating, the collapsed card shows a different example (the first new one).
        if (prevResult) setExCycle(Math.min(prevEx.length, Math.max(0, (result.examples?.length ?? 1) - 1)) + 1);
        setRun({ status: 'done', progress: 1, result, specJson, resultSig: sigNow });
        putCachedResult(specJson, result, sigNow);
        setLastResult(study.id, specJson);
        w.terminate();
      }
      if (e.data.error) {
        setRun((r) => ({ status: 'error', progress: 0, error: e.data.error, specJson: r.result ? r.specJson : specJson, ...(r.result ? { result: r.result, resultSig: r.resultSig } : {}) }));
        w.terminate();
      }
    };
    const balance = { ...exampleTally };
    if (prevResult) tallyExamples(balance, prevEx as never);
    w.postMessage({ jobId, spec, deck, allDiff, dealSize, balance, studyId: study.id, config, scoring, maxExamples: 1 });
  };

  /** Generate examples: build hands from the rules (fast, no odds). They join the type's examples (up to MAX_EXAMPLES) and survive reloads and sync. */
  const generateExamples = () => {
    if (genState.busy) return;
    const w = new Worker(new URL('./constructorWorker.ts', import.meta.url), { type: 'module' });
    genWorkerRef.current = w;
    const jobId = ++jobRef.current;
    setGenState({ busy: true });
    const own = getCachedResult(specJson)?.result ?? (run.result as ConstructorResult | undefined);
    const haveAll: string[][][] = [...((own?.examples as string[][][] | undefined) ?? []), ...genEx, ...carriedEx.fit];
    const have = haveAll.filter((e) => exampleFits(e, deck, study, allDiff));
    const space = Math.max(0, MAX_EXAMPLES - have.length);
    /** One click adds at most this many (archive and newly built together). */
    const room = Math.min(study.kind === 'set' ? MAX_EXAMPLES : GEN_PER_CLICK, space);
    // Room is made by passing over the ones that no longer fit; with 50 that fit already, nothing new is added.
    if (space === 0) {
      putExampleState(study.id, { basis: exBasis, stale: false, done: true });
      setExStale(false);
      setGenState({ busy: false, msg: `Already ${have.length} examples that fit.` });
      w.terminate();
      return;
    }
    // Hands already in the archive (made for any hand type) that fit this type come first.
    const haveSigs = new Set(haveAll.map(exampleSig));
    const fromArchive: string[][][] = [];
    const tA = Date.now();
    const archAll = getArchive().map((a) => a.g).filter((g) => !haveSigs.has(exampleSig(g)));
    for (let i = archAll.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [archAll[i], archAll[j]] = [archAll[j], archAll[i]]; }
    for (const g of archAll) {
      if (fromArchive.length >= room || Date.now() - tA > 1500) break;
      if (exampleFits(g, deck, study, allDiff)) fromArchive.push(g);
    }
    const onGenInner = (e: { data: { jobId: number; generated?: { examples: string[][][]; ms: number; note?: string }; error?: string } }) => {
      if (e.data.jobId !== jobId) return;
      const out = e.data.generated as { examples: string[][][]; ms: number; note?: string } | undefined;
      if (out) {
        const sig = (ex: string[][]) => ex.map((g) => [...g].sort().join('.')).sort().join('|');
        const seen = new Set(haveAll.map(sig));
        const fresh = [...fromArchive, ...out.examples.filter((x) => !seen.has(sig(x)))];
        putArchive(fresh.map((g) => ({ g, f: handFacts(g) })));
        const cached = getCachedResult(specJson);
        if (cached) {
          // A calculated type: the new examples join its result (odds untouched).
          const merged: string[][][] = [];
          const sg = new Set<string>();
          const add = (x: string[][]) => { if (merged.length < MAX_EXAMPLES && !sg.has(sig(x))) { sg.add(sig(x)); merged.push(x); } };
          (cached.result.examples as string[][][]).filter((x) => exampleFits(x, deck, study, allDiff)).forEach(add);
          fresh.forEach(add);
          const next = { ...cached.result, examples: merged };
          putCachedResult(specJson, next, cached.sig);
          setRun((r) => (r.specJson === specJson ? { ...r, result: next } : r));
          setExCycle(Math.min(have.length, Math.max(0, merged.length - 1)) + 1);
        } else {
          const next = [...genEx.filter((x) => exampleFits(x, deck, study, allDiff)), ...fresh].slice(0, MAX_EXAMPLES);
          putGenExamples(study.id, next);
          setGenEx(next);
          setExCycle(Math.min(genEx.length, Math.max(0, next.length - 1)) + 1);
        }
        tallyExamples(exampleTally, fresh as never);
        putExampleState(study.id, { basis: exBasis, stale: false, done: true });
        setExStale(false);
        setGenState({ busy: false, msg: fresh.length ? `Added ${fresh.length}${fresh.length < room ? ` (fewer than ${room} found)` : ''} in ${(out.ms / 1000).toFixed(1)}s.` : out.note ?? 'No new examples found.' });
        w.terminate();
      }
      if (e.data.error) {
        setGenState({ busy: false, msg: `Error: ${e.data.error}` });
        w.terminate();
      }
    };
    const WORKER_GONE = 'The calculation program could not run. Refresh the page (the site was probably updated) and try again.';
    let genDone = false;
    const failGen = (msg: string) => {
      if (genDone) return;
      genDone = true;
      clearTimeout(genWatch);
      w.terminate();
      if (jobRef.current !== jobId) return; // cancelled meanwhile
      setGenState({ busy: false, msg: `Error: ${msg}` });
    };
    // Whatever goes wrong while handling the answer (full storage, bad data) ends in a message, never in a bar stuck at 97%.
    const onGen = (e: Parameters<typeof onGenInner>[0]) => {
      if (genDone || e.data.jobId !== jobId) return;
      try {
        if (e.data.generated || e.data.error) { genDone = true; clearTimeout(genWatch); }
        onGenInner(e);
      } catch (err) {
        genDone = false;
        failGen(`could not save the new examples (${String((err as Error)?.message ?? err).slice(0, 120)}). Refresh the page and try again.`);
      }
    };
    // Safety net: the search stops itself after a few seconds, so no answer within a minute means the worker is stuck or gone.
    const genWatch = setTimeout(() => failGen('no answer from the calculation program after 60 seconds. Refresh the page and try again.'), 60000);
    w.onerror = (ev) => { ev.preventDefault?.(); failGen(WORKER_GONE); };
    w.onmessageerror = () => failGen(WORKER_GONE);
    w.onmessage = onGen as never;
    if (fromArchive.length >= room) {
      clearTimeout(genWatch);
      w.terminate();
      onGen({ data: { jobId, generated: { examples: [], ms: Date.now() - tA } } });
      return;
    }
    w.postMessage({ jobId, gen: { want: room - fromArchive.length, existing: [...haveAll, ...fromArchive], name: study.name, ...(study.points && !study.off ? { oddsById: OUTRANK_ODDS } : { unpaid: true }) }, spec, deck, allDiff, dealSize, studyId: study.id, config, scoring });
  };

  useEffect(() => {
    const hit = getCachedResult(specJson);
    adoptLegacyGen(study.id, specJson);
    setGenEx(getGenExamples(study.id));
    if (hit) {
      setRun({ status: 'done', progress: 1, result: hit.result, specJson, resultSig: hit.sig });
      setLastResult(study.id, specJson);
      return;
    }
    if (tooManyTiles || estimate <= AUTO_RUN_LIMIT) {
      const t = setTimeout(() => start(), 250);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specJson]);
  useEffect(() => () => workerRef.current?.terminate(), []);

  // Recalculate all: this card runs when it is the current one, ignoring the saved result, and reports back when done.
  useEffect(() => {
    if (recalcCurrent === study.id) {
      recalcRef.current = true;
      start(true);
    } else if (recalcRef.current) {
      // cancelled (or the queue moved on): stop and show the saved result again
      recalcRef.current = false;
      workerRef.current?.terminate();
      const hit = getCachedResult(specJson);
      setRun(hit ? { status: 'done', progress: 1, result: hit.result, specJson, resultSig: hit.sig } : { status: 'idle', progress: 0 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recalcCurrent]);
  useEffect(() => {
    if (recalcRef.current && recalcCurrent === study.id && ((run.status === 'done' && run.specJson === specJson) || run.status === 'error')) {
      recalcRef.current = false;
      onRecalcDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.status]);

  // A result made for other tiles / rules is still shown, with Recalculate highlighted (outdated); stale = nothing to show.
  const outdated = run.specJson !== specJson && !!run.result;
  const stale = run.specJson !== specJson && !run.result;
  // Examples only use tiles that exist in this deck (known type, with enough copies); anything else is dropped.
  const res = useMemo(() => {
    const r = run.result;
    if (!r) return r;
    const ok = (groups: string[][] | undefined) => {
      if (!groups) return true;
      const used: Record<string, number> = {};
      for (const g of groups) for (const k of g) {
        const ix = TYPE_INDEX[k];
        if (ix === undefined) return false;
        used[k] = (used[k] ?? 0) + 1;
        if (used[k] > copiesOf(ix, deck)) return false;
      }
      return true;
    };
    const allEx = (r.examples ?? []) as string[][][];
    let examples = (r.examples ?? []).filter((e) => ok(e as string[][]));
    // A hand that also qualifies for a higher-scoring hand type is paid under that one, so it isn't an example of this type.
    let diverseIn = r.diverseExample;
    let paidInstead: string[] = [];
    // (A switched-off type is not in the scoring at all, so there is nothing to check its examples against.)
    if ((study.kind ?? 'hand') === 'hand') {
      const paid = Boolean(study.points) && !study.off;
      const mine = (e: string[][]) => {
        try {
          return isCompleteHand(study.spec, e) && (paid ? (scoreTileGroups(e, allDiff).paidTypes ?? []).includes(study.id) && !outrankedBy(e, study.id, OUTRANK_ODDS) : handFitsType(study.spec, e));
        } catch {
          return false;
        }
      };
      const raw = examples;
      const kept = examples.filter((e) => mine(e as string[][]));
      if (!paid) {
        // nothing is paid under this type: the examples that fit its rules stay, the others are not shown (they go to the archive)
      } else if (!kept.length && raw.length) {
        if (!r.exChecked) {
          paidInstead = ['__old'];
        } else {
          // Every example hand is paid under other hand types: name the ones that really take this type's place.
          const own = (activeScoring().customHandRules ?? []).find((x) => x.conId === study.id);
          const names = new Set<string>();
          for (const e of raw.slice(0, 8)) {
            const hp = scoreTileGroups(e as string[][], allDiff);
            const paid = (activeScoring().customHandRules ?? []).filter((x) => x.conId && x.conId !== study.id && (hp.paidTypes ?? []).includes(x.conId));
            const rep = own ? paid.filter((x) => handRuleReplaces(x, own)) : [];
            for (const x of rep.length ? rep : paid) names.add(x.name || 'another hand type');
          }
          paidInstead = [...names];
        }
      }
      examples = kept;
      if (diverseIn && !mine(diverseIn as string[][])) diverseIn = undefined;
    }
    const diverse = diverseIn && ok(diverseIn as string[][]) ? diverseIn : examples[0] as typeof r.diverseExample;
    // Saved examples that no longer fit (a tile left the deck, rules changed) are kept, shown dimmed, and never counted.
    const misfit = allEx.filter((e) => !examples.includes(e as never));
    return { ...r, examples, diverseExample: diverse, paidInstead, misfit };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.result, deck, study.off, study.points, study.spec, scoring.customHandRules, OUTRANK_SIG]);
  const kind: StudyKind = study.kind ?? 'hand';
  const startExampleBtn = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setBuilding([]);
      }}
      title="Make your own example of this type here: click tiles to fill it in and see its points"
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] normal-case tracking-normal border border-[#C48A3F]/60 text-[#E9C98F] hover:bg-white/10 font-semibold"
    >
      <Plus className="w-3 h-3" /> Add example
    </button>
  );
  const m = spec.uniform ? spec.numSets : Math.min(spec.numSets, spec.slots.length);
  // The Specials dropdown of a hand type: Not Scored = specials may be in the hand but are ignored when it is checked; Scored = they may be
  // in the hand and must fit its rules; Not Allowed = no specials. Sets that mix settings ("Only specials", or some groups with and some
  // without) keep their per-group buttons: 'custom'.
  const specialsMode: 'scored' | 'notScored' | 'none' | 'custom' = (() => {
    const sl = spec.uniform ? [spec.slots[0]] : spec.slots.slice(0, m);
    if (sl.length > 0 && sl.every((x) => x.specials === 'exclude')) return 'none';
    if (sl.length > 0 && sl.every((x) => x.specials === 'allow')) return spec.hand.specialsFree ? 'notScored' : 'scored';
    // Stored as sets of 3+ allow specials, the pair excludes them, "don't count" on: plays exactly like Not Scored (tested), so it reads that way.
    const big = sl.filter((x) => slotSize(x) >= 3);
    if (spec.hand.specialsFree && big.length > 0 && big.every((x) => x.specials === 'allow') && sl.every((x) => slotSize(x) >= 3 || x.specials === 'exclude')) return 'notScored';
    return 'custom';
  })();
  /** Why a whole-hand option cannot be set (it would clash with the current settings), or null. */
  const hb = (patch: Partial<HandRule>): string | null => newConflict(spec, { ...spec, hand: { ...spec.hand, ...patch } });
  const clashes = kind === 'hand' ? handConflicts(spec) : [];
  const noMixText = noMixClash(spec, config.noMix, config.noMixAllow);
  // "Specials only" from a special group that holds no special in this deck (or was deleted): no hand can match.
  const emptyGroupText = (() => {
    const live = new Map(specialGroups(config).map((g) => [g.id, g.specials.length]));
    for (const sl of [...spec.slots, ...(spec.shared ? [spec.shared] : [])]) {
      if (sl.specials !== 'only' || !sl.specialGroups?.length) continue;
      if (sl.specialGroups.every((id) => !live.get(id))) return `The special group chosen here has no special tiles in this deck, so no hand can match.`;
    }
    return null;
  })();
  const setSpecialsMode = (v: 'scored' | 'notScored' | 'none') =>
    setSpec({
      slots: spec.slots.map((x) => ({ ...x, specials: v === 'none' ? ('exclude' as const) : ('allow' as const) })),
      // A newly Scored type starts with "Specials set counts" unticked (the Specials set must fit the matches like any special).
      hand: { ...spec.hand, specialsFree: v === 'notScored', specialsSetCounts: v === 'scored' ? false : undefined },
    });
  // What the collapsed card shows: the result (even an out-of-date one), or just generated examples when nothing was calculated.
  // Which generated examples fit the deck and rules now: worked out once per change (it used to run on every redraw, for up to 50 examples of every type).
  const genSplit = useMemo(() => {
    const fit: string[][][] = [];
    const mis: string[][][] = [];
    for (const e of genEx) (exampleFits(e, deck, study, allDiff) ? fit : mis).push(e);
    return { fit, mis };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genEx, deck, study.spec, study.kind, allDiff, config, scoring]);
  const genFit = useMemo(() => {
    const seen = new Set<string>();
    return [...genSplit.fit, ...carriedEx.fit].filter((e) => {
      const k = JSON.stringify(e);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [genSplit, carriedEx]);
  const cRes = res && !stale && res.diverseExample ? res : genFit.length ? ({ examples: genFit, diverseExample: genFit[0] } as unknown as typeof res) : res && !stale ? res : undefined;
  // Generated / carried-over examples that do not fit the current deck or rules: kept, shown dimmed.
  const genMisfit = [...genSplit.mis, ...carriedEx.misfit];
  // The rules and deck the examples depend on (points amounts and other settings that cannot change which hands fit are left out).
  const exBasis = useMemo(
    () => textHash(JSON.stringify({ spec: study.spec, deck, allDiff, props: config.props })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [study.spec, deck, allDiff, config]
  );
  // The basis written before points were left out of it (it also held whether the type had points): the same rules with the same points state
  // still count as current, so changing what the basis holds does not make every type look out of date once.
  const exBasisOld = useMemo(
    () => textHash(JSON.stringify({ spec: study.spec, deck, allDiff, props: config.props, paid: Boolean(study.points) && !study.off })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [study.spec, deck, allDiff, config, study.points, study.off]
  );
  const basisIsCurrent = (b: string | undefined): boolean => b !== undefined && (b === exBasis || b === exBasisOld);
  // Examples that no longer fit move to the shared archive (kept, never shown here). The examples are out of date only when some were
  // dropped this way and Generate examples has not refilled the list for the current rules since.
  const resMisfit = ((res as { misfit?: string[][][] } | undefined)?.misfit ?? []) as string[][][];
  // Typing or changing points (or switching the type on or off) never makes the examples "out of date": hands that stop being paid by this
  // type go to the archive quietly. Only a change of the type's rules or the deck can ask for Generate examples. Declared before the effect below.
  const prevPts = useRef({ points: study.points, off: study.off, basis: exBasis });
  useEffect(() => {
    const moved = prevPts.current.points !== study.points || prevPts.current.off !== study.off;
    const sameRules = prevPts.current.basis === exBasis;
    prevPts.current = { points: study.points, off: study.off, basis: exBasis };
    if (moved && sameRules && !exStale) putExampleState(study.id, { basis: exBasis, stale: false, done: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [study.points, study.off, exBasis]);
  useEffect(() => {
    if (kind !== 'hand') return;
    const dropped = [...resMisfit, ...genMisfit];
    if (dropped.length) putArchive(dropped.map((g) => ({ g, f: handFacts(g) })));
    const st = getExampleState(study.id);
    // A type that still has at least NEED fitting examples (from its calculated result, its generated list or carried ones) is not out of date because
    // of older ones that no longer fit: those are in the archive already (nothing is lost), so they leave this type's own list and it counts as current.
    const fitting = (res?.examples?.length ?? 0) + genFit.length;
    if (dropped.length > 0 && fitting >= 8 && !(st?.done && basisIsCurrent(st.basis))) {
      const ownMisfit = genEx.filter((e) => !exampleFits(e, deck, study, allDiff));
      // Only hands confirmed to be in the archive (read back from it) leave this type's list. If any is not there, nothing is removed and the type stays as it was.
      const archived = new Set(getArchive().map((a) => exampleSig(a.g)));
      const allSafe = ownMisfit.every((e) => archived.has(exampleSig(e)));
      if (allSafe) {
        if (ownMisfit.length) {
          const keep = genEx.filter((e) => exampleFits(e, deck, study, allDiff));
          putGenExamples(study.id, keep);
          setGenEx(keep);
        }
      } else {
        setExStale(true);
        return;
      }
      putExampleState(study.id, { basis: exBasis, stale: false, done: true });
      setExStale(false);
      return;
    }
    setExStale(dropped.length > 0 && !(st?.done && basisIsCurrent(st.basis)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res, genMisfit.length, exBasis, genState.busy, study.points, study.off]);
  /** Odds-or-examples missing: no hands to show for this type at all. */
  /** No example because every hand of this type also fits a type that scores more (or is rarer): said on the card instead of showing a wrong hand. */
  // Said only when the rules prove it (handRuleReplaces: every hand of the type also fits that type). Hands found by a search prove nothing: one hand made of quads is enough to
  // blame Quads (Leis 12-26), so a found hand only gets a softer note (hands found so far).
  const coveredBy = useMemo(() => {
    if (kind !== 'hand' || !study.points || study.off) return null;
    return OUTRANK_COVER[study.id] ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [study.points, study.off, study.spec, OUTRANK_SIG, OUTRANK_COVER[study.id]]);
  const foundCover = useMemo(() => {
    if (kind !== 'hand' || !study.points || study.off || coveredBy) return null;
    try {
      for (const e of [...resMisfit, ...genMisfit]) {
        if (!isCompleteHand(study.spec, e) || !handFitsType(study.spec, e)) continue;
        const n = outrankedByName(e, study.id, OUTRANK_ODDS);
        if (n) return n;
      }
    } catch { /* no note */ }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resMisfit.length, genMisfit.length, study.points, study.off, study.spec, OUTRANK_SIG, coveredBy]);
  const noExamples = kind === 'hand' && (res?.examples?.length ?? 0) === 0 && genFit.length === 0 && !coveredBy;
  // Cancel: stops this card's calculation and example search; the earlier odds and examples stay as they were.
  /** Stops this card's calculation and example search (earlier odds and examples stay). */
  const cancelThis = () => {
    const wasQueueCurrent = recalcRef.current;
    recalcRef.current = false;
    if (workerRef.current && run.status === 'running') {
      workerRef.current.terminate();
      const hit = getCachedResult(specJson);
      const b = beforeRunRef.current;
      setRun(hit ? { status: 'done', progress: 1, result: hit.result, specJson, resultSig: hit.sig } : b && b.status !== 'running' ? b : { status: 'idle', progress: 0 });
      // In a Recalculate-all queue the queue moves on to the next type.
      if (wasQueueCurrent && recalcCurrent === study.id) onRecalcDone();
    }
    if (genState.busy) {
      genWorkerRef.current?.terminate();
      jobRef.current++;
      setGenState({ busy: false, msg: 'Cancelled.' });
    }
  };
  useEffect(() => {
    if (cancelSignal === 0) return;
    cancelThis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cancelSignal]);
  useEffect(() => {
    onBusy?.(study.id, run.status === 'running' || genState.busy);
    return () => onBusy?.(study.id, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.status, genState.busy]);
  /** A row of example hands (tiles that left the deck show as a small label, so an old example never breaks the page). */
  // Tiles of earlier decks (a property added or removed since): drawn from the old properties with today's look settings.
  const oldTiles = useMemo(() => {
    const m: Record<string, (typeof TILE_META_BY_KEY)[string]> = {};
    const cfgs: DeckConfig[] = [];
    const from = getCarried(study.id)?.from as DeckConfig | undefined;
    if (from?.props) cfgs.push(from);
    for (const p of config.props) cfgs.push({ ...config, props: config.props.filter((x) => x !== p) } as DeckConfig);
    try {
      for (const c of cfgs) for (const t of buildTypes(c)) if (!(t.key in m)) m[t.key] = t;
    } catch {
      /* a configuration that cannot be built draws nothing */
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [study.id, config, carryTick]);
  const tileFor = (k: string) => TILE_META_BY_KEY[k] ?? oldTiles[k];
  // What the game pays for this type, read from its examples with the current points (a switched-off type is not in the scoring: only its own points).
  const pays = useMemo(() => {
    if (kind !== 'hand') return null;
    try {
      return typePoints(study, study.off ? [] : [...((res?.examples ?? []) as string[][][]), ...genFit], scoring, allDiff);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, study.points, study.off, study.spec, res?.examples, genFit, scoring, allDiff]);
  const exRow = (list: string[][][], dim = false) => (
    <div className={`flex flex-wrap gap-2 ${dim ? 'opacity-50' : ''}`}>
      {list.map((ex, i) => (
        <div key={i} className="flex gap-1 p-1 rounded-lg bg-[#0C2A1D] border border-white/8 items-center">
          {ex.map((set, si) => (
            <div key={si} className="flex gap-0.5 pr-1 border-r last:border-r-0 border-white/10">
              {set.map((k, ti) => (tileFor(k) ? <MauveTileView key={ti} tile={tileFor(k)} size="dict" /> : <span key={ti} title="This tile is no longer in the deck" className="px-1 text-[9px] font-mono text-amber-200 border border-amber-400/40 rounded">{k}</span>))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
  const rawP = res ? bestP(res as Parameters<typeof bestP>[0]) : undefined;
  const adjP = ODDS_ADJ[study.id];
  const raisedP = rawP !== undefined && adjP !== undefined && adjP > rawP ? adjP : undefined;
  const fo = res && (rawP !== undefined || raisedP !== undefined) ? formatOdds(raisedP ?? (rawP as number)) : null;
  const slots = spec.uniform ? [spec.slots[0]] : spec.slots.slice(0, m);
  const totalTiles = specTileCount(spec);

  // How many Triples the group rules already force (always) or allow (maybe).
  const groupRules = spec.uniform ? Array.from({ length: m }, () => spec.slots[0]) : spec.slots.slice(0, m);
  let pureAlways = 0;
  let pureMaybe = 0;
  for (const r of groupRules) {
    if (slotSize(r) !== 3) continue;
    const onlyPure = r.kinds.length === 1 && r.kinds[0] === 'pure_triple';
    if (onlyPure) pureAlways++;
    else if (r.kinds.includes('pure_triple')) pureMaybe++;
  }
  const pureFixed = pureAlways === pureMaybe + pureAlways;
  const pureImplied = pureAlways;
  // A stale min/max from before the group rules fixed the count would make the result empty: reset it.
  useEffect(() => {
    if (pureFixed && (spec.hand.pureMin !== 0 || spec.hand.pureMax < 6)) {
      onChange({ ...study, spec: { ...spec, hand: { ...spec.hand, pureMin: 0, pureMax: 6 } } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pureFixed, spec.hand.pureMin, spec.hand.pureMax]);

  // One rule per group is needed as soon as groups differ in size.
  const asPerGroup = (sp: ConstructorSpec): ConstructorSpec => {
    if (!sp.uniform) return { ...sp, slots: sp.slots.slice(0, sp.numSets) };
    return { ...sp, uniform: false, slots: Array.from({ length: sp.numSets }, () => JSON.parse(JSON.stringify(sp.slots[0]))) };
  };
  const growHand = () => {
    if (kind === 'set') {
      const sz = Math.min(MAX_GROUP_SIZE, slotSize(spec.slots[0]) + 1);
      setSpec({ slots: [{ ...spec.slots[0], size: sz }, ...spec.slots.slice(1)] });
      return;
    }
    const sp = asPerGroup(spec);
    const slotsN = [...sp.slots];
    const last = slotsN[slotsN.length - 1];
    if (slotSize(last) < 3) slotsN[slotsN.length - 1] = { ...last, size: slotSize(last) + 1 };
    else if (slotsN.length < 8) slotsN.push(defaultSlot(1));
    else return;
    onChange({ ...study, spec: { ...sp, slots: slotsN, numSets: slotsN.length } });
  };
  const shrinkHand = () => {
    if (kind === 'set') {
      const sz = Math.max(1, slotSize(spec.slots[0]) - 1);
      setSpec({ slots: [{ ...spec.slots[0], size: sz }, ...spec.slots.slice(1)] });
      return;
    }
    const sp = asPerGroup(spec);
    const slotsN = [...sp.slots];
    const last = slotsN[slotsN.length - 1];
    if (slotSize(last) > 1) slotsN[slotsN.length - 1] = { ...last, size: slotSize(last) - 1 };
    else if (slotsN.length > 1) slotsN.pop();
    else return;
    onChange({ ...study, spec: { ...sp, slots: slotsN, numSets: slotsN.length } });
  };
  const groupSizesText = slots.map((r) => slotSize(r)).join(' + ');
  // "N groups of S tiles" rows, read from the group sizes in order (runs of the same size).
  const sizes = (spec.uniform ? Array.from({ length: m }, () => slotSize(spec.slots[0])) : spec.slots.slice(0, m).map((x) => slotSize(x)));
  const comp: Array<{ size: number; count: number }> = [];
  for (const z of sizes) {
    const last = comp[comp.length - 1];
    if (last && last.size === z) last.count++;
    else comp.push({ size: z, count: 1 });
  }
  const MAX_GROUPS = 14;
  const applyComp = (rows: Array<{ size: number; count: number }>) => {
    const sz = rows.flatMap((r) => Array.from({ length: Math.max(0, r.count) }, () => r.size)).slice(0, MAX_GROUPS);
    if (sz.length === 0) return;
    const sp = asPerGroup(spec);
    const slotsN = sz.map((size, i) => (sp.slots[i] ? { ...sp.slots[i], size, ...(size === 3 ? {} : {}) } : defaultSlot(size)));
    const same = sz.every((x) => x === sz[0]);
    const uniform = spec.uniform && same;
    onChange({ ...study, spec: rederive({ ...sp, uniform, slots: uniform ? [slotsN[0], ...slotsN.slice(1)] : slotsN, numSets: sz.length, hand: { ...sp.hand, pureMax: Math.max(sp.hand.pureMax, sz.filter((x) => x === 3).length) } }) });
  };

  const updateSlot = (i: number, r: SlotRule) => {
    const next = [...spec.slots];
    if (spec.bySize && !spec.uniform) {
      // Every group of the same size gets this rule.
      const was = slotSize(next[i]);
      for (let j = 0; j < Math.min(next.length, m); j++) if (slotSize(next[j]) === was) next[j] = JSON.parse(JSON.stringify(r));
    } else next[i] = r;
    // "Must Be an Existing Tile" is one setting per group size.
    if (Boolean(r.mustExist) !== Boolean(spec.slots[i]?.mustExist) && slotSize(r) <= 2) {
      for (let j = 0; j < next.length; j++) if (slotSize(next[j]) === slotSize(r)) next[j] = { ...next[j], mustExist: r.mustExist };
    }
    setSpec({ slots: next });
  };
  /** "Sets can be mixed colors": every group of 3 or more tiles of this type is exempt from the deck's no-mixing rule. */
  // The All Different set type (P0) and the Specials set keep the deck-wide exception that used to be two boxes in Rules (DeckConfig.noMixAllow).
  const exKind = kind === 'set' ? mixExceptionKind(spec.slots[0]) : null;
  const setMixColors = (on: boolean) =>
    exKind && onConfig
      ? onConfig({ ...config, noMixAllow: ((c) => (c.length ? c : undefined))([...(config.noMixAllow ?? []).filter((x) => x !== exKind), ...(on ? [exKind] : [])].sort()) })
      : onChange({
      ...study,
      spec: {
        ...spec,
        slots: spec.slots.map((x) => (slotSize(x) >= 3 ? { ...x, mixColors: on || undefined } : x)),
        ...(spec.shared ? { shared: { ...spec.shared, mixColors: on || undefined } } : {}),
      },
    });
  const colorRuleOn = (config.noMix ?? []).includes('color');
  const mixOn = exKind ? (config.noMixAllow ?? []).includes(exKind) : spec.slots.some((x) => slotSize(x) >= 3 && x.mixColors);

  return (
    // content-visibility: cards scrolled out of view are not laid out or painted, so typing in one card does not make the browser redo the others.
    <div className="rounded-xl bg-[#0C2A1D] border border-white/10" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 900px' }}>
      <div className="flex flex-wrap items-center gap-2 p-2.5 border-b border-white/10">
        {/* Points: a bookmark-style tab on the left edge of the card header. */}
        <label className="flex items-center self-stretch -ml-2.5 -my-2.5 mr-0 pl-2 pr-2 rounded-r-xl bg-[#C48A3F]/25 border-y border-r border-[#C48A3F]/50 text-[#F3EAC2]" title={kind === 'set' ? 'Points (blank = game value)' : 'Points for a hand of this type (added to its score)'}>
          <DraftText
            type="number"
            step="1"
            value={study.points === undefined ? '' : String(study.points)}
            placeholder={kind !== 'set' ? '0' : String(Math.max(0, ...(spec.slots[0]?.kinds ?? []).map((k) => (scoring.setBasePoints as Record<string, number>)[k] ?? 0)))}
            onCommit={(v) => onPatch({ points: v === '' ? undefined : Math.round(Number(v)) })}
            className="w-14 bg-transparent border-0 outline-none text-lg font-bold font-mono text-center"
            aria-label={kind === 'set' ? 'Points for this set type' : 'Points for this hand type'}
          />
        </label>
        <button type="button" onClick={() => setOpen((o) => !o)} className="p-1 rounded hover:bg-white/10" aria-label="Toggle editor">
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        <DraftText
          value={study.name}
          onCommit={(v) => onPatch({ name: v })}
          // Hand types: the title is as wide as its text, so the description gets the rest of the row, or the next row when the title is long.
          styleFor={(d) => (kind === 'hand' ? { width: `${Math.max(14, d.length + 3)}ch`, maxWidth: '100%' } : undefined)}
          className={`bg-transparent border-b border-white/15 focus:border-[#C48A3F] outline-none text-sm ${kind === 'hand' ? 'font-bold' : 'font-medium'} px-1 py-0.5 min-w-[160px] ${kind === 'hand' ? 'flex-none' : 'flex-1'}`}
          aria-label="Study name"
        />
        <DraftText
          value={study.description ?? ''}
          onCommit={(v) => onPatch({ description: v || undefined })}
          placeholder="Public description (optional)"
          title="Public description: the text players see with this type (startup page deck panel, How to play)"
          className="bg-transparent border-b border-white/15 focus:border-[#C48A3F] outline-none text-[11px] text-[#D0E4D8] px-1 py-0.5 flex-[1_1_260px] min-w-[200px]"
          aria-label="Public description"
        />
        {kind === 'hand' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[#D0E4D8]" title="Where this hand type's odds sit among this deck's hand types: 1.00 = the least probable, 0.00 = the most probable (log scale of the odds). Blank until its odds are calculated.">
            PRV:
            <span className="font-mono text-[#F3EAC2] min-w-[2.2rem]">{rangeValue == null ? '' : rangeValue.toFixed(2)}</span>
            {rangeValue != null && (() => {
              // A suggestion only: whole points from 1 (Point Range 0) rising evenly to 10 (Point Range 1), or to the deck's max points when one is set.
              // It never sets or changes any points and is not part of any saved result.
              const top = (scoring.maxPoints ?? 0) > 0 ? (scoring.maxPoints as number) : 10;
              const sug = Math.max(1, Math.round(1 + rangeValue * (top - 1)));
              return (
                <span className="text-[#BCD6C6]" title={`Suggested points: 1 at Point Range 0 up to ${top} at Point Range 1${(scoring.maxPoints ?? 0) > 0 ? " (the deck's max points)" : ''}. Only a suggestion: it never changes your points.`}>
                  SP:<span className="font-mono text-[#F3EAC2]">{sug}</span>
                </span>
              );
            })()}
          </span>
        )}
        {kind === 'set' && slotSize(spec.slots[0]) >= 3 && (
          <label className="inline-flex items-center gap-1 text-[11px] text-[#D0E4D8]" title="Who may claim a discard to complete this set. A winning tile can always be claimed.">
            Claim a discard
            <select
              value={study.claim ?? ''}
              onChange={(e) => onChange({ ...study, claim: (e.target.value || undefined) as 'any' | 'next' | 'none' | undefined })}
              className="bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-[11px]"
              aria-label="Who can claim this set type"
            >
              <option value="">Game default</option>
              <option value="any">Everyone</option>
              <option value="next">Next player only</option>
              <option value="none">Nobody</option>
            </select>
          </label>
        )}
        {kind === 'set' && slotSize(spec.slots[0]) >= 4 && (
          <>
            <label className="inline-flex items-center gap-1 text-[11px] text-[#D0E4D8] cursor-pointer" title="After you expose this set (claimed or on your turn), draw one more tile, then discard">
              <input type="checkbox" checked={!!study.drawExtra} onChange={(e) => onChange({ ...study, drawExtra: e.target.checked })} />
              Draw an extra tile after exposing
            </label>
            <label className="inline-flex items-center gap-1 text-[11px] text-[#D0E4D8] cursor-pointer" title="If you hold all its tiles on your own turn you may expose them, then draw a tile">
              <input type="checkbox" checked={!!study.exposeOnTurn} onChange={(e) => onChange({ ...study, exposeOnTurn: e.target.checked })} />
              Can be exposed on my turn
            </label>
          </>
        )}
        {kind === 'set' && slotSize(spec.slots[0]) >= 3 && onApplyToAll && (
          <button type="button" onClick={() => onApplyToAll({ claim: study.claim, ...(slotSize(spec.slots[0]) >= 4 ? { drawExtra: !!study.drawExtra, exposeOnTurn: !!study.exposeOnTurn } : {}) })} title="Copy these claim settings to every set type" className="px-2 py-1 rounded-lg text-[11px] border border-white/10 hover:bg-white/10">
            Apply to all set types
          </button>
        )}
        {res && !stale && fo && (
          <span className="text-xs font-mono tabular-nums text-[#C48A3F]">
            {fo.oneIn} <span className="text-[#8DB8A2]">({fo.pct})</span>
            {outdated && <span className="ml-1 text-[10px] font-sans text-red-300" title="Made for earlier tiles or rules. Press Recalculate to update.">odds out of date</span>}
          </span>
        )}
        <button type="button" title={study.off ? 'Off: not part of the deck. Click to switch on' : 'On: part of the deck. Click to switch off (keeps it, odds still work)'} onClick={() => onChange({ ...study, off: !study.off })} aria-label={study.off ? 'Off' : 'On'} className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-[11px] border ${study.off ? 'border-white/10 text-[#8DB8A2]' : 'border-emerald-400/50 text-emerald-300'}`}>
          <Power className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => { if (run.status === 'running') { cancelThis(); return; } if (queued) { onCancelQueued?.(study.id); return; } resetExampleBalance(); start(true); }}
          title={(run.status === 'running' || queued ? 'Cancel. ' : 'Recalculate. ') + (outdated ? 'Out of date: the tiles or rules changed since this was calculated. The old odds and examples are kept until you recalculate.' : 'Calculate this type again from scratch, ignoring the saved result')}
          aria-label="Recalculate" className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-[11px] border disabled:opacity-40 ${outdated || stale ? 'border-red-500 bg-red-600/30 text-red-200 font-semibold hover:bg-red-600/45 ring-1 ring-red-500/70' : 'border-white/10 hover:bg-white/10'}`}
        >
          {run.status === 'running' || queued ? <Minus className="w-4 h-4" /> : <RotateCw className="w-4 h-4" />}
        </button>
        {(
          <button
            type="button"
            disabled={run.status === 'running' && !genState.busy}
            onClick={() => (genState.busy ? cancelThis() : generateExamples())}
            title={'Generate examples. ' + (exStale ? "Some of this type's examples no longer fit its rules (they are in the archive). Press to fill the list again." : noExamples ? 'No examples yet. Press to make some.' : "Build example hands straight from this type's rules (archived hands that fit come first). Quick: it does not count odds.")}
            aria-label="Generate examples" className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-[11px] border disabled:opacity-40 ${exStale || noExamples ? 'border-red-500 bg-red-600/30 text-red-200 font-semibold hover:bg-red-600/45 ring-1 ring-red-500/70' : 'border-white/10 hover:bg-white/10'}`}
          >
            {genState.busy ? <Minus className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
          </button>
        )}
        {genState.msg && <span className="text-[11px] text-[#BCD6C6]">{genState.msg}</span>}
        {noMixText && <span className="text-[10px] font-sans font-semibold text-red-300" title={noMixText}>not possible in this deck (no mixing)</span>}
        {emptyGroupText && <span className="text-[10px] font-sans font-semibold text-red-300" title={emptyGroupText}>not possible in this deck (empty special group)</span>}
        {clashes.length > 0 && <span className="text-[10px] font-sans text-amber-300" title={clashes.map((c) => c.text).join('\n')}>settings clash: {clashes[0].text}{clashes.length > 1 ? ` (+${clashes.length - 1} more)` : ''}</span>}
        {exStale && <span className="text-[10px] font-sans text-red-300" title="Some examples no longer fit this type's rules or the deck. Press Generate examples.">examples out of date</span>}
        {open && startExampleBtn}
        <button type="button" onClick={onDuplicate} title="Duplicate" aria-label="Duplicate" className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[11px] border border-white/10 hover:bg-white/10">
          <Copy className="w-4 h-4" />
        </button>
        <button type="button" onClick={onDelete} title="Delete" aria-label="Delete" className="inline-flex items-center justify-center w-7 h-7 rounded-lg hover:bg-red-500/20 text-red-300">
          <Minus className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
        {open && (
          <div className="space-y-3">
            <label className="block text-[11px] text-[#8DB8A2]" title="Private: only in the sketcher, never shown to players or saved with the main deck. Describe what you want this type to be, to compare with its rules later.">
              User's description
              <DraftText
                multiline
                value={study.userDescription ?? ''}
                onCommit={(v) => onPatch({ userDescription: v || undefined })}
                rows={3}
                placeholder="What should this type be? (private, longer notes)"
                aria-label="User's description"
                className="mt-0.5 w-full resize-y bg-[#0A2418] border border-white/10 focus:border-[#C48A3F] outline-none rounded-lg px-2 py-1 text-[12px] text-[#E4F0E8] leading-snug"
              />
            </label>
            {spec.slots.some((x) => slotSize(x) >= 3) && (
              <label className={`flex flex-wrap items-center gap-1.5 text-[11px] ${colorRuleOn ? 'cursor-pointer' : 'opacity-50'}`} title={colorRuleOn ? `The sets of this ${kind === 'set' ? 'set type' : 'hand type'} may have tiles of different colors, although the deck allows only one color per set.` : 'Only has an effect when "Only 1 Color per Set" is ticked above the types.'}>
                <input type="checkbox" checked={mixOn} disabled={!colorRuleOn} onChange={(e) => setMixColors(e.target.checked)} />
                Sets can be mixed colors
                {!colorRuleOn && <span className="text-[#5F8F77]">(not applicable: the deck has no color rule)</span>}
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-[#8DB8A2] w-16">{kind === 'set' ? 'Set size' : 'Hand size'}</span>
              <button type="button" title="One fewer tile" onClick={shrinkHand} className="w-7 h-7 rounded-md bg-white/10 hover:bg-white/20 inline-flex items-center justify-center">
                <Minus className="w-3.5 h-3.5" />
              </button>
              <strong className="tabular-nums text-[#C48A3F] text-sm w-6 text-center">{totalTiles}</strong>
              <button type="button" title="One more tile" onClick={growHand} className="w-7 h-7 rounded-md bg-white/10 hover:bg-white/20 inline-flex items-center justify-center">
                <Plus className="w-3.5 h-3.5" />
              </button>
              <span className="text-[#8DB8A2]">
                tiles{kind === 'hand' ? `: groups ${groupSizesText}` : ''}
                
              </span>
            </div>
            {kind === 'hand' && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]" role="group" aria-label="Build the hand from groups">
                <span className="text-[#8DB8A2] w-16">Build</span>
                {comp.map((row, i) => (
                  <span key={i} className="inline-flex items-center gap-1 rounded-lg bg-[#12392A] border border-white/10 px-1.5 py-1">
                    <input
                      type="number"
                      min={1}
                      max={MAX_GROUPS}
                      value={row.count}
                      aria-label={`Number of groups, row ${i + 1}`}
                      onChange={(e) => applyComp(comp.map((r, k) => (k === i ? { ...r, count: Math.max(1, Math.min(MAX_GROUPS, Math.round(Number(e.target.value) || 1))) } : r)))}
                      className="w-11 bg-[#0C2A1D] border border-white/15 rounded px-1 py-0.5 font-mono"
                    />
                    <span className="text-[#8DB8A2]">x</span>
                    <select
                      value={row.size}
                      aria-label={`Tiles per group, row ${i + 1}`}
                      onChange={(e) => applyComp(comp.map((r, k) => (k === i ? { ...r, size: Number(e.target.value) } : r)))}
                      className="bg-[#0C2A1D] border border-white/15 rounded px-1 py-0.5"
                    >
                      {Array.from({ length: MAX_GROUP_SIZE }, (_x, k) => k + 1).map((n) => (
                        <option key={n} value={n}>
                          {n === 3 ? '3 (set)' : n === 2 ? '2 (pair)' : n === 1 ? '1 (single)' : `${n} tiles`}
                        </option>
                      ))}
                    </select>
                    {comp.length > 1 && (
                      <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => applyComp(comp.filter((_r, k) => k !== i))} className="p-0.5 rounded hover:bg-white/10">
                        <Minus className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
                <button type="button" onClick={() => applyComp([...comp, { size: 2, count: 1 }])} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-white/15 hover:bg-white/10">
                  <Plus className="w-3 h-3" /> Add groups
                </button>
                <span className="text-[#8DB8A2]">= <strong className="text-[#C48A3F] tabular-nums">{totalTiles}</strong> tiles</span>
              </div>
            )}
            {kind === 'hand' && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-[#8DB8A2] w-16">Groups</span>
                {spec.uniform &&
                  [1, 2, 3, 4, 5, 6].map((n) => (
                    <Chip
                      key={n}
                      on={m === n}
                      onClick={() => {
                        const s2 = [...spec.slots];
                        while (s2.length < n) s2.push(defaultSlot());
                        setSpec({ numSets: n, slots: s2, hand: { ...spec.hand, pureMax: Math.max(spec.hand.pureMax, n) } });
                      }}
                    >
                      {n} x {slotSize(spec.slots[0])}
                    </Chip>
                  ))}
                <Chip
                  on={spec.uniform || !!spec.sharedAll}
                  onClick={() => {
                    const zs = spec.slots.slice(0, m).map((x) => slotSize(x));
                    if (spec.uniform || spec.sharedAll) return;
                    if (zs.every((z) => z === zs[0])) return setSpec({ uniform: true, bySize: false, slots: [spec.slots[0], ...spec.slots.slice(1)] });
                    // Mixed sizes: one rule for every group, written for the triples and adapted to each size.
                    const ref = spec.slots.slice(0, m).find((x) => slotSize(x) === 3) ?? spec.slots[0];
                    onChange({ ...study, spec: rederive({ ...spec, uniform: false, bySize: false, sharedAll: true, shared: JSON.parse(JSON.stringify(ref)) }) });
                  }}
                >
                  Same for all groups
                </Chip>
                <Chip
                  on={!spec.uniform && !spec.bySize && !spec.sharedAll}
                  onClick={() => {
                    const sp = asPerGroup(spec);
                    onChange({ ...study, spec: { ...sp, bySize: false, sharedAll: false } });
                  }}
                >
                  Per group
                </Chip>
                {!spec.uniform && (
                  <Chip
                    on={!!spec.bySize && !spec.sharedAll}
                    onClick={() => {
                      if (spec.bySize && !spec.sharedAll) return setSpec({ bySize: false });
                      // Each size takes the rule of its first group.
                      const next = [...spec.slots];
                      for (let j = 0; j < Math.min(next.length, m); j++) {
                        const first = next.findIndex((x, k) => k < m && slotSize(x) === slotSize(next[j]));
                        if (first !== j) next[j] = JSON.parse(JSON.stringify(next[first]));
                      }
                      setSpec({ bySize: true, sharedAll: false, slots: next });
                    }}
                  >
                    Same for each size
                  </Chip>
                )}
              </div>
            )}
            {!spec.uniform && !spec.bySize && !spec.sharedAll && (
              <div className="flex flex-wrap gap-1">
                {Array.from({ length: m }, (_, i) => (
                  <Chip key={i} on={slotTab === i} onClick={() => setSlotTab(i)}>
                    Group {i + 1} ({slotSize(spec.slots[i])})
                  </Chip>
                ))}
              </div>
            )}
            {!spec.uniform && spec.bySize && !spec.sharedAll && (
              <div className="flex flex-wrap gap-1">
                {Array.from(new Set(spec.slots.slice(0, m).map((x) => slotSize(x)))).map((z) => (
                  <Chip key={z} on={slotSize(spec.slots[Math.min(slotTab, m - 1)]) === z} onClick={() => setSlotTab(spec.slots.slice(0, m).findIndex((x) => slotSize(x) === z))}>
                    {spec.slots.slice(0, m).filter((x) => slotSize(x) === z).length} x {z}-tile groups
                  </Chip>
                ))}
              </div>
            )}
            <div className="rounded-lg bg-[#0C2A1D] border border-white/10 p-2.5">
              <SlotEditor
                rule={spec.sharedAll && !spec.uniform ? spec.shared ?? spec.slots[0] : spec.uniform ? spec.slots[0] : spec.slots[Math.min(slotTab, m - 1)]}
                onChange={(r) => (spec.sharedAll && !spec.uniform ? setSpec({ shared: r }) : updateSlot(spec.uniform ? 0 : Math.min(slotTab, m - 1), r))}
                allDiff={allDiff}
                hideSize={!!spec.sharedAll && !spec.uniform}
                mustExistOffer={kind === 'hand' && spec.slots.some((x) => slotSize(x) >= 3)}
                identityOffer={kind === 'hand'}
                specialGroupDefs={groupDefs(config)}
                hideSpecials={kind === 'hand' && m > 1 && specialsMode !== 'custom'}
                kindBlock={kind === 'hand' && m > 1 ? (kinds) => newConflict(spec, spec.sharedAll && !spec.uniform ? { ...spec, shared: { ...(spec.shared ?? spec.slots[0]), kinds }, slots: spec.slots.map((x) => (slotSize(x) === 3 ? { ...x, kinds } : x)) } : { ...spec, slots: spec.slots.map((x, i) => (spec.uniform || i === Math.min(slotTab, m - 1) ? { ...x, kinds } : x)) }) : undefined}
              />
            </div>
            {spec.sharedAll && !spec.uniform && (
              <div className="rounded-lg bg-[#0C2A1D] border border-white/10 p-2.5 space-y-1.5 text-[11px] text-[#D0E4D8]">
                <div className="font-semibold text-[#DCEBE2]">One rule for every group</div>
                <div className="text-[#8DB8A2]">Written for {slotSize(spec.shared ?? spec.slots[0])}-tile groups and adapted to each size. A pair is always 2 identical tiles.</div>
                {Array.from(new Set(spec.slots.slice(0, m).map((x) => slotSize(x)))).map((z) => {
                  const cnt = spec.slots.slice(0, m).filter((x) => slotSize(x) === z).length;
                  const ad = adaptSlotToSize(spec.shared ?? spec.slots[0], z);
                  if (z !== 2 && ad.dropped.length === 0) return null;
                  return (
                    <div key={z} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="w-40">
                        {z}-tile groups ({cnt}x)
                      </span>
                      {z === 2 && (
                        <span className="text-[#8DB8A2]">always 2 identical tiles; the set rule does not apply, but the tiles count in whole-hand conditions</span>
                      )}
                      {ad.dropped.length > 0 && <span className="text-amber-300/90">skipped here: {ad.dropped.join('; ')}</span>}
                    </div>
                  );
                })}
              </div>
            )}
            {kind === 'hand' && m > 1 && (
              <div className="rounded-lg bg-[#0C2A1D] border border-white/10 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#DCEBE2]">
                  Whole hand
                  {(() => {
                    // How many of these must hold. Applies to the color/shape/fill rows below (when two or more have a rule) and, with
                    // "Same properties in every set" ticked, to how many properties every set must have in common.
                    const P = PROPS.length;
                    const nSet = PROPS.filter((p) => (spec.hand.props[p] ?? 'any') !== 'any').length;
                    const rowsOn = nSet > 1;
                    const sharedOn = Boolean(spec.hand.sameProp || spec.hand.sharedProps || spec.hand.matchTypes);
                    const sharedN = spec.hand.matchTypes ? null : sharedNeed(spec.hand) || null;
                    const rowsN = spec.hand.propsMin ?? (spec.hand.propsOr ? 1 : nSet);
                    const pick = (n: number) => {
                      const hand: HandRule = { ...spec.hand };
                      if (rowsOn) { const r = Math.min(n, nSet); hand.propsOr = r === 1; hand.propsMin = r >= nSet ? undefined : r; }
                      if (sharedOn) { hand.sharedProps = Math.min(n, P); delete hand.sameProp; delete hand.matchTypes; }
                      setWantN(n);
                      if (rowsOn || sharedOn) setSpec({ hand });
                    };
                    const rowsEq = rowsN >= nSet ? P : rowsN;
                    const shownN = rowsOn && sharedOn ? (sharedN === rowsEq ? rowsEq : null) : sharedOn ? sharedN : rowsOn ? rowsEq : wantN;
                    const opts = [1, ...Array.from({ length: Math.max(0, P - 2) }, (_x, i) => i + 2), P];
                    return (
                      <span className="inline-flex flex-wrap items-center gap-1 font-normal">
                        {opts.map((n) => {
                          const why = sharedOn || !rowsOn ? hb({ sharedProps: n }) : null;
                          const on = shownN === n || (n === P && shownN !== null && shownN >= P);
                          return (
                            <Chip key={n} on={on} disabled={!on && Boolean(why)} title={why ?? undefined} onClick={() => pick(n)}>
                              {n >= P ? 'All of these' : `Any ${n} of these`}
                            </Chip>
                          );
                        })}
                      </span>
                    );
                  })()}
                </div>
                {PROPS.map((p) => (
                  <div key={p} className="flex flex-wrap items-center gap-1">
                    <span className="text-[11px] text-[#8DB8A2] w-16">{PROP_LABEL[p]}</span>
                    {HAND_MODES.map((h) => (
                      <Chip
                        key={h.mode}
                        on={spec.hand.props[p] === h.mode}
                        onClick={() => setSpec({ hand: { ...spec.hand, props: { ...spec.hand.props, [p]: h.mode } } })}
                      >
                        {h.label}
                      </Chip>
                    ))}
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#DCEBE2]">
                  <label className="inline-flex items-center gap-1 cursor-pointer" title="Every shape in the hand is made only of straight lines">
                    <input type="checkbox" checked={spec.hand.family === 'straight'} onChange={(e) => setSpec({ hand: { ...spec.hand, family: e.target.checked ? 'straight' : undefined } })} />
                    Only straight lines
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer" title="Every shape in the hand is made only of curves (circle, clover, moon, heart, swirl, squiggle, semicircle, dog, dot, sphere, quarter / half / 3/4 circle)">
                    <input type="checkbox" checked={spec.hand.family === 'curved'} onChange={(e) => setSpec({ hand: { ...spec.hand, family: e.target.checked ? 'curved' : undefined } })} />
                    Only curves
                  </label>
                </div>
                <label className="flex items-center gap-1.5 text-[11px] text-[#DCEBE2]" title="Not Scored: Clover, Moon and Sun may be in the hand, may replace any group as a Triple, and are ignored when checking whether the hand qualifies. Scored: they may be in the hand and must fit the rules. Not Allowed: no specials. This does not govern the Specials set (4 different special tiles).">
                  Specials
                  <select
                    value={specialsMode}
                    onChange={(e) => setSpecialsMode(e.target.value as 'scored' | 'notScored' | 'none')}
                    className="bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-[11px]"
                  >
                    <option value="notScored">Not Scored</option>
                    <option value="scored">Scored</option>
                    <option value="none" disabled={!!newConflict(spec, { ...spec, slots: spec.slots.map((x) => ({ ...x, specials: 'exclude' as const })) })} title="Not available while the hand must hold specials">Not Allowed</option>
                    {specialsMode === 'custom' && <option value="custom" disabled>Custom (per group below)</option>}
                  </select>
                </label>
                {specialsMode === 'scored' && (
                  <label className="flex items-center gap-1.5 text-[11px] text-[#DCEBE2]" title="Ticked: the Specials set (Plus, Swirl, Squiggle and Clover, one each) may be in the hand and is ignored when checking whether it qualifies. Unticked: its tiles must fit the property matches like every other special, so a hand with the Specials set does not count here.">
                    <input type="checkbox" checked={spec.hand.specialsSetCounts !== false} onChange={(e) => setSpec({ hand: { ...spec.hand, specialsSetCounts: e.target.checked ? undefined : false } })} />
                    Specials set counts
                  </label>
                )}
                <label className="flex items-center gap-1.5 text-[11px] text-[#DCEBE2]" title="Ticked: this hand type never adds to another hand type. If a hand also fits other types it pays either this type alone or the other types' normal total, whichever is higher. Quads hand types still add to it.">
                  <input type="checkbox" checked={Boolean(spec.hand.noStack)} onChange={(e) => setSpec({ hand: { ...spec.hand, noStack: e.target.checked ? true : undefined } })} />
                  Never stacks (Quads still add)
                </label>
                {specialsMode === 'custom' && (
                  <label className="flex items-center gap-1.5 text-[11px] text-[#DCEBE2]" title="Clover, Moon and Sun Triples may replace any group, in any number, and are ignored by the conditions above">
                    <input type="checkbox" checked={Boolean(spec.hand.specialsFree)} onChange={(e) => setSpec({ hand: { ...spec.hand, specialsFree: e.target.checked } })} />
                    Specials don't count
                  </label>
                )}
                
                <label className="flex items-center gap-1.5 text-[11px] text-[#DCEBE2]" title="The hand holds every special tile (Clover, Moon, Sun...) in a group of any size: pair, triple or quad. Optionally never as the pair.">
                  Specials in the hand
                  <select
                    value={spec.hand.allSpecialsOwn && spec.hand.allSpecials ? 'own' : spec.hand.allSpecials ?? ''}
                    onChange={(e) => setSpec({ hand: { ...spec.hand, allSpecials: (e.target.value === 'own' ? 'any' : e.target.value || undefined) as 'any' | 'notPair' | undefined, allSpecialsOwn: e.target.value === 'own' ? true : undefined } })}
                    className="bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-[11px]"
                  >
                    <option value="">No condition</option>
                    <option value="any" disabled={!!newConflict(spec, { ...spec, hand: { ...spec.hand, allSpecials: 'any' } })} title={newConflict(spec, { ...spec, hand: { ...spec.hand, allSpecials: 'any' } }) ?? undefined}>Contains every special, any group size</option>
                    <option value="notPair" disabled={!!newConflict(spec, { ...spec, hand: { ...spec.hand, allSpecials: 'notPair' } })} title={newConflict(spec, { ...spec, hand: { ...spec.hand, allSpecials: 'notPair' } }) ?? undefined}>Contains every special, none as the pair</option>
                    <option value="own">Contains every special, each in its own group (not the Specials set)</option>
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {pureFixed ? (
                    <span className="basis-full text-[#B0D0BE]">
                      Triples: exactly {pureImplied} of {m}
                    </span>
                  ) : (
                    <>
                  <label className="inline-flex items-center gap-1" title="Triple = 3 identical tiles">
                    Triples: at least
                    <select
                      value={spec.hand.pureMin}
                      onChange={(e) => setSpec({ hand: { ...spec.hand, pureMin: Number(e.target.value) } })}
                      className="bg-[#12392A] border border-white/15 rounded px-1"
                    >
                      {Array.from({ length: m + 1 }, (_, i) => <option key={i} value={i} disabled={i !== spec.hand.pureMin && !!hb({ pureMin: i })} title={hb({ pureMin: i }) ?? undefined}>{i}</option>)}
                    </select>
                    and at most
                    <select
                      value={Math.min(spec.hand.pureMax, m)}
                      onChange={(e) => setSpec({ hand: { ...spec.hand, pureMax: Number(e.target.value) } })}
                      className="bg-[#12392A] border border-white/15 rounded px-1"
                    >
                      {Array.from({ length: m + 1 }, (_, i) => <option key={i} value={i} disabled={i !== Math.min(spec.hand.pureMax, m) && !!hb({ pureMax: i })} title={hb({ pureMax: i }) ?? undefined}>{i}</option>)}
                    </select>
                  </label>
                  
                    </>
                  )}
                  {pureAlways + pureMaybe > 0 && (
                  <label className="inline-flex items-center gap-1" title="3 identical special tiles">
                    Special triples: at least
                    <select
                      value={spec.hand.specialTriplesMin}
                      onChange={(e) => setSpec({ hand: { ...spec.hand, specialTriplesMin: Number(e.target.value) } })}
                      className="bg-[#12392A] border border-white/15 rounded px-1"
                    >
                      {Array.from({ length: Math.max(TYPES.filter((t) => t.special).length, spec.hand.specialTriplesMin) + 1 }, (_x, i) => i).map((i) => <option key={i} value={i} disabled={i !== spec.hand.specialTriplesMin && !!hb({ specialTriplesMin: i })} title={hb({ specialTriplesMin: i }) ?? undefined}>{i}</option>)}
                    </select>
                  </label>
                  )}
                  {(() => {
                    const on = Boolean(spec.hand.sameProp || spec.hand.sharedProps || spec.hand.matchTypes);
                    const nSet = PROPS.filter((p) => (spec.hand.props[p] ?? 'any') !== 'any').length;
                    const rowsN = spec.hand.propsMin ?? (spec.hand.propsOr ? 1 : nSet);
                    const n = nSet > 1 ? (rowsN >= nSet ? PROPS.length : rowsN) : wantN ?? 1;
                    const why = !on ? hb({ sharedProps: n }) : null;
                    return (
                      <label className="inline-flex items-center gap-1 cursor-pointer" title="Every set matches on the properties picked with the buttons above (e.g. Any 2: every set matches on the same two properties, such as color and shape). The values may differ from set to set, and a set may match on more. Pairs are ignored.">
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={!on && Boolean(why)}
                          onChange={(e) => {
                            const hand: HandRule = { ...spec.hand };
                            delete hand.sameProp; delete hand.matchTypes; delete hand.sharedProps;
                            if (e.target.checked) hand.sharedProps = n;
                            setSpec({ hand });
                          }}
                        />
                        Same properties in every set
                        {spec.hand.matchTypes && <span className="text-[#E9C98F]">(saved as: exactly the same ones in every set)</span>}
                        {on && !spec.hand.matchTypes && <span className="text-[#8DB8A2]">({sharedNeed(spec.hand) >= PROPS.length ? 'all' : `any ${sharedNeed(spec.hand)}`})</span>}
                      </label>
                    );
                  })()}
                  <label className="inline-flex items-center gap-1" title="How many different values the matched properties take across the sets, whichever properties they are.">
                    Values of the matched properties
                    <select
                      value={spec.hand.matchValues ?? ''}
                      onChange={(e) => setSpec({ hand: { ...spec.hand, matchValues: (e.target.value || undefined) as HandRule['matchValues'] } })}
                      className="bg-[#12392A] border border-white/15 rounded px-1"
                    >
                      <option value="">Any</option>
                      <option value="one">1 value</option>
                      <option value="two">2 values</option>
                      <option value="max_two">1 or 2 values</option>
                      <option value="diff">Different (3)</option>
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={spec.hand.distinctSets}
                      disabled={!spec.hand.distinctSets && !!hb({ distinctSets: true })}
                      title={!spec.hand.distinctSets ? hb({ distinctSets: true }) ?? undefined : undefined}
                      onChange={(e) => setSpec({ hand: { ...spec.hand, distinctSets: e.target.checked } })}
                    />
                    No repeated set
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer" title="No tile appears twice in the hand, except the two identical tiles of the pair. The pair's tile can not appear in any other set either, and there are no Triples of identical tiles">
                    <input
                      type="checkbox"
                      checked={Boolean(spec.hand.noRepeats)}
                      disabled={!spec.hand.noRepeats && !!hb({ noRepeats: true })}
                      title={!spec.hand.noRepeats ? hb({ noRepeats: true }) ?? undefined : undefined}
                      onChange={(e) => setSpec({ hand: { ...spec.hand, noRepeats: e.target.checked || undefined } })}
                    />
                    No repeated tiles
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer" title="On: the pair (2 identical tiles) must also satisfy the whole-hand rules (properties, shapes, specials, no repeats, matched values) for the hand to qualify. Off: the pair is ignored by the whole-hand rules. Existing hand types start with the setting that matches how they already worked.">
                    <input
                      type="checkbox"
                      checked={pairsCountShown(spec.hand)}
                      onChange={(e) => setSpec({ hand: { ...spec.hand, pairsCount: e.target.checked } })}
                    />
                    Pairs Count
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer" title="At least this many sets in the hand are exactly the same (same tiles)">
                    Repeated sets
                    <select
                      className="bg-[#0F2A1E] border border-[#2E5A44] rounded px-1"
                      value={spec.hand.repeatSets ?? 0}
                      onChange={(e) => setSpec({ hand: { ...spec.hand, repeatSets: Number(e.target.value) > 1 ? Number(e.target.value) : undefined } })}
                    >
                      {[0, 2, 3, 4, 5, 6].map((i) => <option key={i} value={i} disabled={i !== (spec.hand.repeatSets ?? 0) && !!hb({ repeatSets: i > 1 ? i : undefined })} title={hb({ repeatSets: i > 1 ? i : undefined }) ?? undefined}>{i === 0 ? 'off' : `at least ${i}`}</option>)}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer" title="At least this many sets are each a single value of one property (all red, all blue, all yellow...), every one a different value. Other properties don't matter.">
                    Single-value sets, all different
                    <select
                      className="bg-[#0F2A1E] border border-[#2E5A44] rounded px-1"
                      value={spec.hand.rainbow?.min ?? 0}
                      onChange={(e) => {
                        const min = Number(e.target.value);
                        setSpec({ hand: { ...spec.hand, rainbow: min > 0 ? { prop: spec.hand.rainbow?.prop ?? 'any', min } : undefined } });
                      }}
                    >
                      {[0, 1, 2, 3, 4].map((i) => <option key={i} value={i} disabled={i !== (spec.hand.rainbow?.min ?? 0) && !!hb({ rainbow: i > 0 ? { prop: spec.hand.rainbow?.prop ?? 'any', min: i } : undefined })} title={hb({ rainbow: i > 0 ? { prop: spec.hand.rainbow?.prop ?? 'any', min: i } : undefined }) ?? undefined}>{i === 0 ? 'off' : `at least ${i}`}</option>)}
                    </select>
                    {spec.hand.rainbow && (
                      <select
                        className="bg-[#0F2A1E] border border-[#2E5A44] rounded px-1"
                        value={spec.hand.rainbow.prop}
                        onChange={(e) => setSpec({ hand: { ...spec.hand, rainbow: { ...spec.hand.rainbow!, prop: e.target.value as PropName | 'any' } } })}
                      >
                        <option value="any">any property</option>
                        {PROPS.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    )}
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

        <div className={`space-y-3 ${open ? '' : 'lg:col-span-2'}`}>
          {!open ? (
            <div className="rounded-xl bg-[#0A2418] border border-white/10 p-3 space-y-2">
              {genState.busy && <div className="text-xs text-[#BCD6C6]">Generating examples… {Math.round(genProgress * 100)}%</div>}
              {run.status === 'running' && <div className="text-xs text-[#BCD6C6]">{run.phase === 'sampling' ? 'Estimating odds from random deals' : 'Counting'}… {Math.round(run.progress * 100)}%</div>}
              {cRes && cRes.diverseExample ? (
                <>
                  {(() => {
                    const n = (cRes.examples?.length ?? 0) + 1;
                    const cur = (exCycle % n === 0 ? cRes.diverseExample : (cRes.examples as string[][][])[(exCycle % n) - 1]) as string[][];
                    return (
                      <div className="flex flex-wrap items-start gap-3">
                        <div
                          className={`flex flex-wrap gap-2 ${n > 1 ? 'cursor-pointer' : ''}`}
                          style={{ zoom: 'var(--sk-tile, 1)' }}
                          onClick={() => setExCycle((c) => c + 1)}
                          title={n > 1 ? 'Click to show another example' : undefined}
                        >
                          {cur.map((g, gi) => (
                            <div key={gi} className="flex gap-0.5 p-1 rounded-lg bg-[#12392A] border border-white/10">
                              {g.map((k, ti) => (
                                <MauveTileView key={ti} tile={TILE_META_BY_KEY[k]} size="md" />
                              ))}
                            </div>
                          ))}
                        </div>
                        <div className="min-w-[200px] flex-1">
                          {(() => {
                            const as = scoredAsLabel(cur, study, allDiff);
                            return as ? <div className="text-xs font-semibold text-amber-300 mb-1">(will be scored as {as})</div> : null;
                          })()}
                          <ExampleBreakdown groups={cur} allDiff={allDiff} ctx={{ typeName: study.name, typeId: study.id, spec, dealSize }} />
                        </div>
                      </div>
                    );
                  })()}
                </>
              ) : (
                run.status !== 'running' && (
                  <div className="text-xs text-[#8DB8A2] space-y-2">
                    {res && !stale && res.combos === 0
                      ? `Impossible: ${explainImpossible(spec, deck, dealSize)}`
                      : res && !stale && res.paidInstead?.length
                        ? res.paidInstead[0] === '__old'
                          ? 'These saved examples were found before examples were checked against this type. Press Recalculate to find new ones.'
                          : `No example: hands of this type are paid under ${res.paidInstead.join(' / ')} instead.`
                        : res && !stale
                          ? 'No example saved for this type yet. Press Recalculate.'
                          : 'No saved result for this type in this browser yet. Press Recalculate (or wait for the sync to finish).'}
                  </div>
                )
              )}
            </div>
          ) : (
            <>
          <div className="grid sm:grid-cols-2 gap-2">
            {slots.map((r, i) => (
              <SlotSummary key={i} rule={r} index={i} uniform={spec.uniform} numSets={m} />
            ))}
            {m > 1 && (PROPS.some((p) => spec.hand.props[p] !== 'any') || spec.hand.pureMin > 0 || spec.hand.pureMax < m || spec.hand.specialTriplesMin > 0 || spec.hand.distinctSets || spec.hand.noRepeats || spec.hand.rainbow || spec.hand.repeatSets || spec.hand.sameProp || spec.hand.matchTypes || spec.hand.matchValues || spec.hand.specialsFree || spec.hand.allSpecials || spec.hand.quadsAsTriples || spec.hand.family) ? (
              <div className="rounded-xl bg-[#0C2A1D] border border-white/10 p-2 text-[11px] text-[#BCD6C6] space-y-0.5">
                <div className="text-[10px] uppercase tracking-wide text-[#C48A3F] font-semibold">Whole hand</div>
                {PROPS.filter((p) => spec.hand.props[p] !== 'any').map((p, i) => (
                  <div key={p}>
                    {i > 0 && (spec.hand.propsOr || spec.hand.propsMin !== undefined) ? 'or ' : ''}{PROP_LABEL[p]}: {HAND_MODES.find((h) => h.mode === spec.hand.props[p])?.label.toLowerCase()}
                  </div>
                ))}
                {(spec.hand.pureMin > 0 || spec.hand.pureMax < m) && (
                  <div>
                    Triples (3 identical tiles): at least {spec.hand.pureMin}, at most {Math.min(spec.hand.pureMax, m)}
                  </div>
                )}
                {spec.hand.specialTriplesMin > 0 && <div>Special triples: at least {spec.hand.specialTriplesMin}</div>}
                {spec.hand.distinctSets && <div>No set repeated</div>}
                {spec.hand.noRepeats && <div>No tile repeated (a pair is allowed)</div>}
                {spec.hand.pairsCount !== undefined && <div>{spec.hand.pairsCount ? 'The pair must also meet these rules' : 'The pair is ignored by these rules'}</div>}
                {sharedNeed(spec.hand) > 0 && !spec.hand.matchTypes && <div>{sharedNeed(spec.hand) === 1 ? 'Every set matches on the same property' : sharedNeed(spec.hand) >= PROPS.length ? 'Every set matches on all properties' : `Every set matches on the same ${sharedNeed(spec.hand)} properties (or more)`}</div>}
                {spec.hand.matchTypes && <div>The same properties match in every set</div>}
                {spec.hand.matchValues && <div>Values of the matched properties: {({ one: '1 value', two: '2 values', max_two: '1 or 2 values', diff: 'different (3)' } as const)[spec.hand.matchValues]}</div>}
                {spec.hand.repeatSets && <div>At least {spec.hand.repeatSets} identical sets</div>}
                {spec.hand.rainbow && <div>At least {spec.hand.rainbow.min} sets each one value of {spec.hand.rainbow.prop === 'any' ? 'a property' : spec.hand.rainbow.prop}, all different values</div>}
                {spec.hand.family && <div>Only {spec.hand.family === 'straight' ? 'straight lines' : 'curves'}: every shape in the hand</div>}
                {spec.hand.specialsFree && <div>Specials may replace any group and are ignored</div>}
                
                {spec.hand.allSpecials && <div>Contains every special{spec.hand.allSpecials === 'notPair' ? ', none as the pair' : spec.hand.allSpecialsOwn ? ', each in its own group' : ', any group size'}</div>}
              </div>
            ) : null}
          </div>

          <div className="rounded-xl bg-[#0C2A1D] border border-white/10 p-3 space-y-2">
            {building && (
              <TileGroupBuilder
                deck={deck}
                allDiff={allDiff}
                sizes={slots.map((r) => slotSize(r))}
                groups={building}
                onChange={setBuilding}
                onDone={() => { onChange({ ...study, manual: [...(study.manual ?? []), building.filter((g) => g.length > 0)] }); setBuilding(null); }}
                doneLabel="Save example"
              />
            )}
            {(study.manual ?? []).length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-[#8DB8A2]">Your examples <CopyAllExamplesButton hands={(study.manual ?? []).map((ex, i) => ({ groups: ex, title: `${study.name} ${i + 1}` }))} /></div>
                <div className="flex flex-wrap gap-2">
                  {(study.manual ?? []).map((ex, i) => (
                    <div key={i} className="space-y-1">
                      <div className="flex gap-1 p-1 rounded-lg bg-[#0C2A1D] border border-[#C48A3F]/40 items-center cursor-pointer hover:border-white/30" title="Click for the point breakdown" onClick={() => setOpenManual((v) => (v === i ? null : i))}>
                        {ex.map((set, si) => (
                          <div key={si} className="flex gap-0.5 pr-1 border-r last:border-r-0 border-white/10">
                            {set.map((k, ti) => <MauveTileView key={ti} tile={TILE_META_BY_KEY[k]} size="dict" />)}
                          </div>
                        ))}
                        <span className="text-[10px] text-emerald-300 font-mono pl-1">{scoreTileGroups(ex, allDiff).total} pts</span>
                        <button type="button" title="Delete this example" onClick={(e) => { e.stopPropagation(); onChange({ ...study, manual: (study.manual ?? []).filter((_x, k) => k !== i) }); setOpenManual(null); }} className="p-0.5 rounded hover:bg-red-500/20 text-red-300">
                          <Minus className="w-3 h-3" />
                        </button>
                      </div>
                      {(() => {
                        const why = (study.kind ?? 'hand') === 'hand' ? explainHandMismatch(spec, ex, study.id) : null;
                        return why ? <div className="max-w-md text-[11px] text-amber-300 leading-snug">Not scored as this type: {why}</div> : null;
                      })()}
                      {openManual === i && <ExampleBreakdown groups={ex} allDiff={allDiff} ctx={{ typeName: study.name, typeId: study.id, spec, dealSize }} />}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {genState.busy && (
              <div className="space-y-1">
                <div className="text-xs text-[#BCD6C6]">Generating examples… {Math.round(genProgress * 100)}%</div>
                <div className="h-1.5 rounded bg-white/10 overflow-hidden">
                  <div className="h-full bg-[#3E9B6E]" style={{ width: `${Math.round(genProgress * 100)}%` }} />
                </div>
              </div>
            )}
            {run.status === 'running' && (
              <div className="space-y-1">
                <div className="text-xs text-[#BCD6C6]">{run.phase === 'sampling' ? 'Count hit its limit, estimating odds from random deals' : 'Counting every combination'}… {Math.round(run.progress * 100)}%</div>
                <div className="h-1.5 rounded bg-white/10 overflow-hidden">
                  <div className="h-full bg-[#C82828]" style={{ width: `${Math.round(run.progress * 100)}%` }} />
                </div>
              </div>
            )}
            {(run.status === 'idle' || ((stale || outdated) && run.status !== 'running')) && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#BCD6C6]">
                <span>
                  {estimate.toLocaleString()} combinations
                  {estimate > MAX_ENUMERATION ? ` (over ${MAX_ENUMERATION.toLocaleString()}: it counts that many and gives a lower bound)` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => start()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#C82828] text-[#F5F0E1] font-semibold"
                >
                  <Play className="w-3.5 h-3.5" /> Calculate
                </button>
              </div>
            )}
            {run.status === 'error' && <div className="text-xs text-red-300">Error: {run.error}</div>}
            {outdated && (
              <div className="text-[11px] text-amber-300">Out of date: the tiles or rules changed after this was calculated. Showing the last odds and examples; press Recalculate to update them.</div>
            )}
            {kind === 'hand' && pays && (
              <div className="rounded-lg bg-[#0C2A1D] border border-white/10 p-2 space-y-1">
                <div className="text-[11px] text-[#DCEBE2]">
                  <span className="font-semibold">Points</span>{' '}
                  <strong className="text-emerald-300 tabular-nums">{pays.min === pays.max ? pays.min : `${pays.min} to ${pays.max}`}</strong>
                  {pays.hands > 0 && <span className="text-[#8DB8A2]"> in its {pays.hands === 1 ? 'example' : `${pays.hands} examples`}, as the game pays them</span>}
                  {pays.min === pays.max ? ': ' : '. The lowest '}{pays.reach}
                </div>
                <div className="text-[10px] text-[#7FAA94]">
                  Win +{scoring.baseWinPoints} · concealed +{scoring.concealed} · self-draw +{scoring.selfDraw} · locked +{scoring.lockedWin} · locked early +{scoring.earlyLock ?? 1} (first {scoring.earlyLockDraws ?? 3} draws)
                </div>
              </div>
            )}
            {(!(res && !stale && fo) || outdated) && genFit.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Generated and carried-over examples ({genFit.length}){outdated || !res ? ' · not part of the odds' : ''}</div>
                {exRow(genFit)}
              </div>
            )}
            {res && !stale && fo && (
              <div className="space-y-2">
                <div className="text-sm">
                  <strong className="text-[#C48A3F] font-mono">{fo.oneIn}</strong>{' '}
                  <span className="text-[#8DB8A2] font-mono text-xs">({fo.pct})</span>
                </div>
                <div className="text-[11px] text-[#BCD6C6] font-mono tabular-nums">
                  {res.combos.toLocaleString()} combos · {res.ways.toLocaleString()} / {res.total.toLocaleString()} draws
                  {res.truncated && (res.sampled ? (res.sampled.hits >= 20 ? ` · estimate, not an exact count: sampled from ${res.sampled.samples.toLocaleString()} deals (±${((res.sampled.se / res.sampled.p) * 100).toFixed(1)}%)` : ` · rough estimate: only ${res.sampled.hits} of ${res.sampled.samples.toLocaleString()} sampled deals qualified (at most about this rare)`) : ' · not counted yet: the count was cut short, press Recalculate')}
                  {raisedP !== undefined && ' · shown at least as common as a stricter type it contains'}
                </div>
                <div className="text-[11px] text-amber-300">
                  {(res?.examples?.length ?? 0) === 0 && genFit.length === 0 && coveredBy ? `No example hands: every hand of this type also fits ${coveredBy}, which scores more or is rarer.` : (res?.examples?.length ?? 0) === 0 && genFit.length === 0 && foundCover ? `No hand of its own found yet: the hands found so far were paid as ${foundCover}. Press Generate examples to search again.` : ''}
                </div>
                {res.expectedInDeal !== undefined && (
                  <div className="text-[11px] text-emerald-300 font-mono tabular-nums">
                    {dealSize}-tile deal: avg {res.expectedInDeal.toFixed(3)} per hand
                    {res.inDealAtLeastOne && (
                      <>
                        {' '}
                        · at least one: <strong>≈ {formatOdds(res.inDealAtLeastOne.p).pct}</strong> ({formatOdds(res.inDealAtLeastOne.p).oneIn}, est. ±{(res.inDealAtLeastOne.se * 100).toFixed(2)}%)
                      </>
                    )}
                  </div>
                )}
                {res.byKindPattern.length > 1 && (
                  <table className="w-full text-[11px] font-mono tabular-nums">
                    <tbody>
                      {res.byKindPattern.slice(0, 8).map((row) => (
                        <tr key={row.label} className="border-t border-white/5">
                          <td className="py-0.5 pr-2 font-sans text-[#D0E4D8]">{row.label}</td>
                          <td className="py-0.5 pr-2 text-right text-[#8DB8A2]">{row.combos.toLocaleString()}</td>
                          <td className="py-0.5 text-right text-[#C48A3F]">{formatOdds(row.p).oneIn}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {res.examples.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-[#8DB8A2]">Examples <CopyAllExamplesButton hands={res.examples.slice(0, MAX_EXAMPLES).map((ex, i) => ({ groups: ex as string[][], title: `${study.name} ${i + 1}` }))} /></div>
                    <div className="flex flex-wrap gap-2">
                      {res.examples.slice(0, MAX_EXAMPLES).map((ex, i) => (
                        <div key={i} className="space-y-1">
                        <div
                          onClick={() => setOpenEx((v) => (v === i ? null : i))}
                          title="Click for the point breakdown"
                          className="flex gap-1 p-1 rounded-lg bg-[#0C2A1D] border border-white/8 items-center cursor-pointer hover:border-white/30"
                        >
                          {ex.map((set, si) => (
                            <div key={si} className="flex gap-0.5 pr-1 border-r last:border-r-0 border-white/10">
                              {set.map((k, ti) => (
                                <MauveTileView key={ti} tile={TILE_META_BY_KEY[k]} size="dict" />
                              ))}
                            </div>
                          ))}
                          {kind === 'hand' && (
                            <span className="text-[10px] text-emerald-300 font-mono pl-1">{scoreTileGroups(ex, allDiff).total} pts</span>
                          )}
                        </div>
                        {openEx === i && <ExampleBreakdown groups={ex as string[][]} allDiff={allDiff} ctx={{ typeName: study.name, typeId: study.id, spec, dealSize }} />}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {res.combos === 0 && <div className="text-xs text-[#8DB8A2]">Impossible: {explainImpossible(spec, deck, dealSize)}</div>}
              </div>
            )}
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function JackpotCard({
  deck,
  scoring,
  onScoring,
  onAddExample,
}: {
  deck: DeckSpec;
  scoring: DeckScoring;
  onScoring: (s: DeckScoring) => void;
  onAddExample: (keys: string[], label: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [jpCycle, setJpCycle] = useState(0);
  const pats = jackpotPatterns();
  if (pats.length === 0) return null;
  const jackpotSpecialKeys = () => jackpotSpecialIdx().map((i) => TYPES[i].key);
  const ways = jackpotWays(deck);
  const total = binom(deckSize(deck), 12);
  const f = formatOdds(ratio(ways, total));
  const specials = jackpotSpecialKeys();
  const exampleAt = (i: number) => [...pats[i].map((ix) => TYPES[ix].key), ...specials];
  const nEx = Math.min(6, pats.length);
  const idxs = Array.from({ length: nEx }, (_x, i) => Math.floor((i * pats.length) / nEx));
  const hand = (keys: string[], size: 'dict' | 'sm') => (
    <div className="flex items-center gap-2 flex-wrap">
      {[keys.slice(0, 3), keys.slice(3, 6), keys.slice(6, 9), keys.slice(9)].map((g, gi) => (
        <div key={gi} className="flex gap-0.5">
          {g.map((k, i) => (
            <MauveTileView key={`${k}${i}`} tile={TILE_META_BY_KEY[k]} size={size} />
          ))}
        </div>
      ))}
    </div>
  );
  return (
    <div className="rounded-xl bg-[#0C2A1D] border border-yellow-400/40 p-3 text-xs text-[#BCD6C6] space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} className="p-1 rounded hover:bg-white/10" aria-label="Collapse or expand the jackpot" aria-expanded={open}>
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        <span className="font-semibold text-yellow-200 text-sm">★ {scoring.jackpot.label}</span>
        <span className="tabular-nums font-semibold text-emerald-300">{scoring.jackpot.points} pts</span>
        <strong className="text-[#C48A3F] font-mono">{f.oneIn}</strong>
        <span className="font-mono text-[#8DB8A2]">({f.pct})</span>
        {!open && <div className="ml-auto cursor-pointer" title="Click to show another example" onClick={() => setJpCycle((n) => n + 1)}>{hand(exampleAt(idxs[jpCycle % idxs.length]), 'dict')}</div>}
      </div>
      {open && (
        <>
          <div>
            Set-free, all 3 values of 2 properties, 1 of each special tile. Fully self-drawn, {scoring.jackpot.winningTileMustBeSelfDrawn ? 'including' : 'except'} the winning one.
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={scoring.jackpot.winningTileMustBeSelfDrawn}
              onChange={(e) => onScoring({ ...scoring, jackpot: { ...scoring.jackpot, winningTileMustBeSelfDrawn: e.target.checked } })}
            />
            Winning tile must be self-drawn
          </label>
          <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Examples ({pats.length.toLocaleString()} patterns)</div>
          <div className="grid lg:grid-cols-2 gap-2">
            {idxs.map((i) => (
              <button
                key={i}
                type="button"
                onClick={() => onAddExample(exampleAt(i), `Jackpot example ${i + 1}`)}
                title="Add to the hand rows"
                className="text-left rounded-lg bg-[#0F3324] hover:bg-[#14402F] p-2"
              >
                {hand(exampleAt(i), 'dict')}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function ConstructorPanel({
  collapsed = false,
  onToggleCollapsed,
  deck,
  allDiff,
  dealSize,
  mode,
  studies,
  onChange,
  config,
  scoring,
  onScoring,
  onAddExample,
  onStartExample,
  onConfig,
}: {
  onConfig?: (c: DeckConfig) => void;
  onStartExample?: (label: string, kind: StudyKind, size: number) => void;
  config: DeckConfig;
  scoring: DeckScoring;
  onScoring: (s: DeckScoring) => void;
  onAddExample: (keys: string[], label: string) => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  deck: DeckSpec;
  allDiff: boolean;
  dealSize: number;
  mode: 'sets' | 'hands';
  studies: ConstructorStudy[];
  onChange: (s: ConstructorStudy[] | ((prev: ConstructorStudy[]) => ConstructorStudy[])) => void;
}) {
  const kind: StudyKind = mode === 'sets' ? 'set' : 'hand';
  const shown = studies.filter((s) => (s.kind ?? kindOfSpec(s.spec)) === kind);
  // "Hide Disabled Types": only hides the switched-off cards from the list; odds, points, rules and the saved data are untouched.
  const [hideOff, setHideOff] = useState<boolean>(() => { try { return localStorage.getItem('cmj.ui.hideoff') === '1'; } catch { return false; } });
  const setHideOffSaved = (v: boolean) => { setHideOff(v); try { localStorage.setItem('cmj.ui.hideoff', v ? '1' : '0'); } catch { /* ignore */ } };
  const add = (name: string, spec: ConstructorSpec) =>
    {
      const id = makeUid('c');
      justAdded.add(id);
      onChange([...studies, { id, name, kind: kindOfSpec(spec), spec }]);
    }
  const [sortDesc, setSortDesc] = useState(true);
  const [collapseSignal, setCollapseSignal] = useState({ n: 0, open: true });
  const [recalc, setRecalc] = useState<{ ids: string[]; i: number } | null>(null);
  const recalcCurrent = recalc ? recalc.ids[recalc.i] ?? null : null;
  /** Types with no saved result for their current rules, deck and points. */
  const uncalculated = shown.filter((x) => !getCachedResult(calcKey(x.spec, deck, allDiff, dealSize, config, scoring)));
  const recalcName = shown.find((x) => x.id === recalcCurrent)?.name ?? '';
  const [, bumpResults] = useState(0);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [cancelSig, setCancelSig] = useState(0);
  const onBusy = (id: string, b: boolean) => setBusyIds((prev) => { if (prev.has(id) === b) return prev; const n = new Set(prev); if (b) n.add(id); else n.delete(id); return n; });
  const cancelAll = () => { setRecalc(null); setCancelSig((n) => n + 1); };
  // One-time: every example already saved goes into the example archive (they also stay where they are).
  useEffect(() => {
    try {
      if (localStorage.getItem('chromajong.seeded.exarchive.v1')) return;
      localStorage.setItem('chromajong.seeded.exarchive.v1', '1');
      seedArchiveFromResults(handFacts);
    } catch { /* optional */ }
  }, []);
  useEffect(() => {
    const f = () => bumpResults((n) => n + 1);
    window.addEventListener('mauvejaune-results-changed', f);
    return () => window.removeEventListener('mauvejaune-results-changed', f);
  }, []);
  // Point Range Value: 0..1 position of each calculated hand type on the log of its odds (1 = least probable).
  const rangeValues = new Map<string, number>();
  if (kind === 'hand') {
    const od: Record<string, number> = {};
    for (const x of shown) { const pp = bestP(getCachedResult(calcKey(x.spec, deck, allDiff, dealSize, config, scoring))?.result); if (pp && pp > 0) od[x.id] = pp; }
    // A type that accepts everything another type accepts is never rarer than it: where an estimate says otherwise, the estimate is raised.
    const adjMap: Record<string, number> = {};
    try {
      const rl = shown.map((x) => { const q = quadsOn(x.spec); return { id: x.id, rule: { id: `hcon:${x.id}`, name: x.name, points: 1, slots: x.spec.uniform ? Array.from({ length: x.spec.numSets }, () => x.spec.slots[0]) : x.spec.slots, conId: x.id, hand: q.hand } }; });
      for (let pass = 0; pass < 3; pass++) {
        for (const lo of rl) for (const hi of rl) {
          if (lo === hi || od[hi.id] === undefined || od[lo.id] === undefined) continue;
          if (od[lo.id] < od[hi.id] && handRuleReplaces(hi.rule as never, lo.rule as never, true)) { od[lo.id] = od[hi.id]; adjMap[lo.id] = od[hi.id]; }
        }
      }
    } catch { /* containment is a safeguard only */ }
    ODDS_ADJ = adjMap;
    const cover: Record<string, string> = {};
    try {
      const on = shown.filter((x) => x.points && !x.off).map((x) => ({ x, rule: { id: `hcon:${x.id}`, name: x.name, points: x.points ?? 0, slots: x.spec.uniform ? Array.from({ length: x.spec.numSets }, () => x.spec.slots[0]) : x.spec.slots, conId: x.id, hand: quadsOn(x.spec).hand } }));
      for (const me of on) for (const o of on) {
        if (o === me) continue;
        const higher = (o.x.points ?? 0) > (me.x.points ?? 0) || ((o.x.points ?? 0) === (me.x.points ?? 0) && od[o.x.id] !== undefined && od[me.x.id] !== undefined && od[o.x.id] < od[me.x.id]);
        if (higher && handRuleReplaces(me.rule as never, o.rule as never, true)) { cover[me.x.id] = o.x.name.trim(); break; }
      }
    } catch { /* note only */ }
    OUTRANK_COVER = cover;
    OUTRANK_ODDS = od;
    OUTRANK_SIG = Object.entries(od).map(([k, v]) => `${k}:${v.toExponential(3)}`).join('|');
    const ps = shown.map((x) => ({ id: x.id, p: bestP(getCachedResult(calcKey(x.spec, deck, allDiff, dealSize, config, scoring))?.result) ?? 0 })).filter((r) => r.p > 0);
    if (ps.length > 0) {
      const Ls = ps.map((r) => Math.log(1 / r.p));
      const lo = Math.min(...Ls), hi = Math.max(...Ls);
      ps.forEach((r, i) => rangeValues.set(r.id, hi === lo ? 1 : (Ls[i] - lo) / (hi - lo)));
    }
  }
  /** Most likely first, from the calculated (saved) results; types not calculated yet go last. Click again to flip. */
  const sortByProbability = () => {
    const pOf = (s: ConstructorStudy): number | null =>
      bestP(getCachedResult(calcKey(s.spec, deck, allDiff, dealSize, config, scoring))?.result) ?? null;
    const mine = studies.filter((s) => (s.kind ?? kindOfSpec(s.spec)) === kind);
    const score = new Map(mine.map((s) => [s.id, pOf(s)]));
    const sorted = [...mine].sort((a, b) => {
      const x = score.get(a.id), y = score.get(b.id);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return sortDesc ? y - x : x - y;
    });
    let k = 0;
    onChange(studies.map((s) => ((s.kind ?? kindOfSpec(s.spec)) === kind ? sorted[k++] : s)));
    setSortDesc((d) => !d);
  };
  // A new hand type starts at the deck's own hand size: sets of 3, plus a pair (or one set of 4) to fill the rest. A hand size of 12 keeps four sets of 3.
  const newHandSizes = (n: number): number[] => {
    const sets = Math.max(1, Math.floor(n / 3));
    const rest = n - sets * 3;
    if (rest === 0) return Array.from({ length: sets }, () => 3);
    if (rest === 2) return [...Array.from({ length: sets }, () => 3), 2];
    return [...Array.from({ length: Math.max(0, sets - 1) }, () => 3), 4]; // rest 1
  };
  const newBlank = () => {
    const sizes = kind === 'set' ? [3] : newHandSizes(Math.max(3, Math.min(dealSize || 12, 30)));
    const same = sizes.every((z) => z === sizes[0]);
    onChange([
      ...studies,
      {
        id: makeUid('c'),
        name: `${kind === 'set' ? 'Set type' : 'Hand type'} ${shown.length + 1}`,
        kind,
        spec: {
          numSets: kind === 'set' ? 1 : same ? sizes.length : sizes.length,
          uniform: kind === 'set' || same,
          slots: kind === 'set' || same ? [{ ...defaultSlot(), kinds: defaultSlot().kinds }] : sizes.map((z) => defaultSlot(z)),
          hand: { ...defaultHandRule(), pureMax: Math.max(defaultHandRule().pureMax, sizes.filter((z) => z === 3).length) },
        },
      },
    ]);
  };

  return (
    <section className="rounded-2xl bg-[#0C2A1D] border border-white/10 p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {onToggleCollapsed && (
          <button type="button" onClick={onToggleCollapsed} className="p-1 rounded hover:bg-white/10" aria-label="Collapse or expand this section" aria-expanded={!collapsed} title={collapsed ? 'Expand' : 'Collapse'}>
            <ChevronDown className={`w-4 h-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
          </button>
        )}
        <h2 className="font-semibold text-sm mr-2">3 · {mode === 'sets' ? 'Set' : 'Hand'} types</h2>
        {!collapsed && (
          <>
        {onConfig && config.props.includes('color') && (
          <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs border border-white/15 cursor-pointer" title="Every set of 3 or 4 tiles has one single color (the deck's no-mixing rule for colors). A set type or hand type can be made an exception with its own Sets can be mixed colors box. Off = the normal rules.">
            <input
              type="checkbox"
              checked={(config.noMix ?? []).includes('color')}
              onChange={(e) => {
                const cur = (config.noMix ?? []).filter((x) => x !== 'color');
                const next = e.target.checked ? [...cur, 'color'] : cur;
                onConfig({ ...config, noMix: next.length ? next : undefined });
              }}
            />
            Only 1 Color per Set
          </label>
        )}
        <button type="button" onClick={newBlank} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs bg-[#C82828] text-[#F5F0E1] font-bold">
          <Plus className="w-3.5 h-3.5" /> New {mode === 'sets' ? 'set' : 'hand'} type
        </button>
        <button type="button" onClick={sortByProbability} title={sortDesc ? 'Sort by probability, most likely first (calculated types)' : 'Sort by probability, least likely first'} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10">
          <ArrowUpDown className="w-3.5 h-3.5" /> Sort by probability
        </button>
        {recalc ? (
          <button type="button" onClick={() => setRecalc(null)} title="Click to stop the whole Recalculate all queue" className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs border border-red-500 bg-red-600/20 text-red-100 hover:bg-red-600/35">
            Recalculating {Math.min(recalc.i + 1, recalc.ids.length)} of {recalc.ids.length}: {recalcName} · click to cancel
          </button>
        ) : (
          <button type="button" disabled={shown.length === 0} onClick={() => { resetExampleBalance(); setRecalc({ ids: byWorkSize(shown, deck), i: 0 }); }} title="Recalculate every type here one after another, ignoring the saved results" className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10 disabled:opacity-40">
            Recalculate all
          </button>
        )}
        {(busyIds.size > 0 || recalc) && (
          <button type="button" onClick={cancelAll} title="Stop every calculation and example search that is running, and the queue" className="px-3 py-1.5 rounded-lg text-xs border border-red-500 bg-red-600/30 text-red-100 font-semibold hover:bg-red-600/45">
            Cancel
          </button>
        )}
        <CopyAllExamplesButton
          label="Copy all examples"
          hands={(() => {
            const seen = new Set<string>();
            const out: Array<{ groups: string[][]; title: string }> = [];
            for (const st of shown) {
              const cached = getCachedResult(calcKey(st.spec, deck, allDiff, dealSize, config, scoring))?.result?.examples as string[][][] | undefined;
              const list = [...(st.manual ?? []), ...(cached ?? []).slice(0, MAX_EXAMPLES)];
              list.forEach((ex, i) => {
                const sig = ex.map((g) => [...g].sort().join('+')).sort().join('|');
                if (seen.has(sig)) return;
                seen.add(sig);
                out.push({ groups: ex, title: `${st.name} ${i + 1}` });
              });
            }
            return out;
          })()}
        />
        {!recalc && (
          <button
            type="button"
            disabled={uncalculated.length === 0}
            onClick={() => { resetExampleBalance(); setRecalc({ ids: byWorkSize(uncalculated, deck), i: 0 }); }}
            title="Calculate only the types that have no result yet, one after another"
            className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10 disabled:opacity-40"
          >
            Recalculate uncalculated{uncalculated.length > 0 ? ` (${uncalculated.length})` : ''}
          </button>
        )}
        <label className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs cursor-pointer select-none" title="Hide the types that are switched off. Only the list changes.">
          <input type="checkbox" checked={hideOff} onChange={(e) => setHideOffSaved(e.target.checked)} />
          Hide Disabled Types
        </label>
        <button type="button" onClick={() => setCollapseSignal((c) => ({ n: c.n + 1, open: false }))} className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10">
          Collapse all
        </button>
        <button type="button" onClick={() => setCollapseSignal((c) => ({ n: c.n + 1, open: true }))} className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10">
          Expand all
        </button>
          </>
        )}
      </div>
      {!collapsed && (
        <>
      {mode === 'hands' && <JackpotCard deck={deck} scoring={scoring} onScoring={onScoring} onAddExample={onAddExample} />}
      {shown.length === 0 && <p className="text-xs text-[#8DB8A2]">No {mode === 'sets' ? 'set' : 'hand'} types</p>}
      {shown.filter((s) => !(hideOff && s.off)).map((s) => (
        <StudyCard
          key={s.id}
          onConfig={onConfig}
          collapseSignal={collapseSignal}
          recalcCurrent={recalcCurrent}
          onRecalcDone={() => setRecalc((r) => (r && r.ids[r.i] === s.id ? (r.i + 1 >= r.ids.length ? null : { ...r, i: r.i + 1 }) : r))}
          study={s}
          rangeValue={rangeValues.get(s.id) ?? null}
          cancelSignal={cancelSig}
          onBusy={onBusy}
          queued={!!recalc && recalc.ids.indexOf(s.id) > recalc.i}
          onCancelQueued={(id) => setRecalc((r) => { if (!r) return r; const at = r.ids.indexOf(id); if (at <= r.i) return r; const ids = r.ids.filter((x) => x !== id); return ids.length <= r.i ? null : { ids, i: r.i }; })}
          onStartExample={onStartExample}
          deck={deck}
          allDiff={allDiff}
          dealSize={dealSize}
          config={config}
          scoring={scoring}
          onChange={(next) => onChange(studies.map((x) => (x.id === s.id ? next : x)))}
          onPatch={(patch) => onChange((prev) => prev.map((x) => (x.id === s.id ? { ...x, ...patch } : x)))}
          onDelete={() => onChange(studies.filter((x) => x.id !== s.id))}
          onApplyToAll={(patch) =>
            onChange(studies.map((x) => ((x.kind ?? 'hand') === 'set' && slotSize(x.spec.slots[0]) >= 3 ? { ...x, claim: patch.claim, ...(slotSize(x.spec.slots[0]) >= 4 ? { drawExtra: patch.drawExtra ?? false, exposeOnTurn: patch.exposeOnTurn ?? false } : {}) } : x)))
          }
          onDuplicate={() => {
            const i = studies.findIndex((x) => x.id === s.id);
            const copy = { ...s, id: makeUid('c'), name: `${s.name} (copy)`, spec: JSON.parse(JSON.stringify(s.spec)) };
            onChange([...studies.slice(0, i + 1), copy, ...studies.slice(i + 1)]);
          }}
        />
      ))}
        </>
      )}
    </section>
  );
}
