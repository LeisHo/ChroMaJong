import { activeDeckGame } from '../../shared/deckGame.ts';
import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import {
  allMauveTileTypes,
  COLOR_LABEL,
  MAUVE_HAND_BONUS_RULES,
  MAUVE_SCORING,
  SHAPE_LABEL,
  STANDARD_TILE_SHAPES,
  SET_EXAMPLE_COMBOS,
  SET_RULES,
  SET_RULE_ORDER,
  SET_SAMPLE_KEYS,
  TILE_COLORS,
  TILE_META_BY_KEY,
  getBonusExampleHands,
  getHandBonusProbability,
  getSetRulePoints,
  getSingleSetProbability,
} from '../../shared/mauveEngine.ts';
import type {
  MauveRuleConfig,
  MauveSetKind,
  TileColor,
  TileTypeKey,
} from '../../shared/mauveTypes.ts';
import { handSetsLabel } from '../../shared/mauveTypes.ts';
import { activeScoring } from '../../shared/mauveProbability.ts';
import { MauveTileView } from './MauveTileView.tsx';
import { describeHandProps, describeSetType, HowToPlayModal } from './DeckRulesList.tsx';

interface MauveTileBagModalProps {
  open: boolean;
  onClose: () => void;
  initialCounts: Record<TileTypeKey, number>;
  unseenCounts: Record<TileTypeKey, number>;
  wallCount: number;
}

export function MauveTileBagModal({
  open,
  onClose,
  initialCounts,
  unseenCounts,
  wallCount,
}: MauveTileBagModalProps) {
  const [colorFilter, setColorFilter] = useState<TileColor | 'all'>('red');
  if (!open) return null;

  const totalInitial = Object.values(initialCounts).reduce((a, b) => a + b, 0);
  const totalUnseen = Object.values(unseenCounts).reduce((a, b) => a + b, 0);
  const activeColors: TileColor[] = colorFilter === 'all' ? TILE_COLORS : [colorFilter];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl rounded-2xl bg-[#0C2A1D] border border-white/15 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 gap-4">
          <div>
            <h2 className="text-xl font-semibold text-[#F5F0E1]">
              Tile Pool
            </h2>
            <p className="text-xs text-[#BCD6C6] mt-0.5 tabular-nums">
              {wallCount} in wall · {totalUnseen} unseen · {allMauveTileTypes().length} tile types ({totalInitial} total tiles)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tile tracker"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#BCD6C6] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3 flex items-center gap-1.5 flex-wrap">
          {(['red', 'blue', 'yellow', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setColorFilter(tab)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                colorFilter === tab
                  ? 'bg-[#C82828] text-[#F5F0E1]'
                  : 'bg-[#12392A] text-[#BCD6C6] hover:text-white'
              }`}
            >
              {tab === 'all' ? 'All 30 Types' : `${COLOR_LABEL[tab]} (10)`}
            </button>
          ))}
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-5">
          {activeColors.map((col) => {
            const specialTiles = allMauveTileTypes().filter(
              (m) => m.color === col && Boolean(m.special)
            );
            return (
              <div key={col} className="space-y-3">
                {colorFilter === 'all' && (
                  <h3 className="text-sm font-semibold text-[#F5F0E1] border-b border-white/10 pb-1">
                    {COLOR_LABEL[col]} Family (10 types)
                  </h3>
                )}
                {STANDARD_TILE_SHAPES.map((shape) => {
                  const groupTiles = allMauveTileTypes().filter(
                    (m) => m.color === col && m.shape === shape && !m.special
                  );
                  return (
                    <div key={`${col}_${shape}`} className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[#B0D0BE]">
                        {COLOR_LABEL[col]} · {SHAPE_LABEL[shape]}
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5">
                        {groupTiles.map((meta) => {
                          const start = initialCounts[meta.key] ?? 0;
                          const left = unseenCounts[meta.key] ?? 0;
                          const depleted = left === 0;
                          return (
                            <div
                              key={meta.key}
                              title={`${meta.label}: ${left}/${start} unseen`}
                              className={`rounded-lg p-1.5 border flex flex-col items-center gap-1 transition-opacity ${
                                depleted
                                  ? 'bg-neutral-800/80 border-neutral-700/60 text-neutral-500 opacity-45 grayscale'
                                  : 'bg-[#12392A] border-white/12'
                              }`}
                            >
                              <MauveTileView tile={meta} size="xs" showCode={false} />
                              <span
                                className={`text-[11px] font-mono tabular-nums font-bold ${
                                  left === 0
                                    ? 'line-through text-neutral-400'
                                    : left === 1
                                      ? 'text-[#C48A3F]'
                                      : 'text-emerald-300'
                                }`}
                              >
                                {left}/{start}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {specialTiles.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[#C48A3F]">
                      {COLOR_LABEL[col]} Special Honor (+1 pt Triple)
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5">
                      {specialTiles.map((meta) => {
                        const start = initialCounts[meta.key] ?? 0;
                        const left = unseenCounts[meta.key] ?? 0;
                        const depleted = left === 0;
                        return (
                          <div
                            key={meta.key}
                            title={`${meta.label}: ${left}/${start} unseen`}
                            className={`rounded-lg p-1.5 border flex flex-col items-center gap-1 transition-opacity ${
                              depleted
                                ? 'bg-neutral-800/80 border-neutral-700/60 text-neutral-500 opacity-45 grayscale'
                                : 'bg-[#12392A] border-[#C48A3F]/35'
                            }`}
                          >
                            <MauveTileView tile={meta} size="xs" showCode={false} />
                            <span
                              className={`text-[11px] font-mono tabular-nums font-bold ${
                                left === 0
                                  ? 'line-through text-neutral-400'
                                  : left === 1
                                    ? 'text-[#C48A3F]'
                                    : 'text-emerald-300'
                              }`}
                            >
                              {left}/{start}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <p className="text-xs text-[#B0D0BE]">
            27 standard tile types (color x number x shape) + 3 specials (Red 4-Leaf Clover, Blue Moon, Yellow Sun) = 30 tile types, 4 copies each by default (120 tiles).
          </p>
        </div>
      </div>
    </div>
  );
}

export function MauveRulesModal({
  open,
  onClose,
  ruleConfig,
}: {
  open: boolean;
  onClose: () => void;
  ruleConfig?: MauveRuleConfig;
}) {
  const [expandedKind, setExpandedKind] = useState<MauveSetKind | null>(null);
  const [expandedBonusId, setExpandedBonusId] = useState<string | null>(null);
  if (!open) return null;
  // A game with a sketcher deck shows that deck's own rules and points; the page below is the built-in game's.
  const deck = activeDeckGame();
  if (deck && deck.variant !== 'hk') return <HowToPlayModal open onClose={onClose} deck={deck} />;

  const targetTiles = ruleConfig?.targetTiles ?? 12;
  const minPts = ruleConfig?.minWinPoints ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#0C2A1D] border border-white/15 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="text-xl font-semibold text-[#F5F0E1]">How ChroMaJong Works</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#BCD6C6] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm text-[#DCEBE2] max-h-[78vh] overflow-y-auto leading-relaxed">
          <div>
            <h3 className="font-semibold text-[#F5F0E1] mb-1">
              01. {27 * (ruleConfig?.copiesPerTile ?? 4) + 3 * (ruleConfig?.specialCopiesPerTile ?? 4)} Tiles (27 types + 3 specials)
            </h3>
            <p className="text-[#BCD6C6]">
              Each tile has a <strong className="text-[#F5F0E1]">Color</strong> (Red, Blue,
              Yellow), a <strong className="text-[#F5F0E1]">Number</strong> (1, 2, 3) and a{' '}
              <strong className="text-[#F5F0E1]">Shape</strong> (Circle, Triangle, Square), 4 copies
              each. Plus the specials{' '}
              <strong className="text-[#F5F0E1]">Red 4-Leaf Clover</strong>,{' '}
              <strong className="text-[#F5F0E1]">Blue Moon</strong> and{' '}
              <strong className="text-[#F5F0E1]">Yellow Sun</strong> ({ruleConfig?.specialCopiesPerTile ?? 4} copies each).
              Specials count as number 1, keep their color, and only form Triples with themselves.
              For a set, each property must be all the same or all different.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="font-semibold text-[#F5F0E1]">
              02. Set kinds (tap any kind for examples)
            </h3>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {SET_RULE_ORDER.map((kind) => {
                const rule = SET_RULES[kind];
                const pts = getSetRulePoints(kind, ruleConfig);
                const sample = SET_SAMPLE_KEYS[kind].map((k) => TILE_META_BY_KEY[k]);
                const odds = getSingleSetProbability(kind, ruleConfig?.copiesPerTile ?? 4, ruleConfig?.specialCopiesPerTile ?? 4);
                const isExpanded = expandedKind === kind;
                const examples = SET_EXAMPLE_COMBOS[kind];
                return (
                  <div
                    key={rule.kind}
                    className={`rounded-xl bg-[#12392A] border transition-colors ${
                      isExpanded ? 'border-[#C48A3F]/60 sm:col-span-2' : 'border-white/10 hover:border-white/25'
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedKind((cur) => (cur === kind ? null : kind))}
                      className="w-full p-3 space-y-2 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F5F0E1] text-xs inline-flex items-center gap-1">
                          <span>{rule.label}</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-[#8DB8A2] transition-transform ${
                              isExpanded ? 'rotate-180 text-[#C48A3F]' : ''
                            }`}
                          />
                        </span>
                        <span className="font-mono text-xs font-bold text-[#C48A3F]">
                          {kind === 'set_0same' && !ruleConfig?.allDifferentCountsPoints
                            ? 'Off'
                            : pts > 0
                              ? `${pts} ${pts === 1 ? 'pt' : 'pts'}`
                              : rule.claimScope === 'any_pong'
                                ? 'Any player'
                                : 'Next player'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {sample.map((t, idx) => (
                          <MauveTileView key={idx} tile={t} size="dict" showCode={false} />
                        ))}
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-[#DCEBE2]">
                        3 random tiles make one: 1 in {Math.round(odds.oneIn).toLocaleString()} ({odds.percentText})
                      </p>
                    </button>

                    {isExpanded && (
                      <div className="px-3 pb-3 pt-2 border-t border-white/10 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#C48A3F]">
                          Example Combinations
                        </div>
                        <div className="grid sm:grid-cols-2 gap-1.5">
                          {examples.map((combo, cIdx) => (
                            <div
                              key={cIdx}
                              className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#14402F] border border-white/8"
                            >
                              <span className="text-[10px] font-mono text-[#7FAA94] w-3">
                                {cIdx + 1}.
                              </span>
                              <div className="flex items-center gap-1">
                                {combo.map((key, tIdx) => (
                                  <MauveTileView
                                    key={tIdx}
                                    tile={TILE_META_BY_KEY[key]}
                                    size="dict"
                                    showCode={false}
                                  />
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="font-semibold text-[#C48A3F] mb-1">
              03. Claim Priority
            </h3>
            <ul className="space-y-1.5 text-xs text-[#D0E4D8] pl-4 list-disc">
              <li>
                <strong className="text-[#F5F0E1]">Jackpot ({MAUVE_SCORING.jackpot.label}):</strong>{' '}
                takes priority over other claims.{' '}
                {MAUVE_SCORING.jackpot.winningTileMustBeSelfDrawn
                  ? 'Every tile, the winning one included, must be self-drawn.'
                  : 'Every tile but the winning one must be self-drawn.'}
              </li>
              <li>
                <strong className="text-[#F5F0E1]">Claim to Win:</strong> Any player completing{' '}
                {handSetsLabel(targetTiles)} worth <strong className="text-[#C48A3F]">{minPts}+ pts</strong>.
              </li>
              <li>
                <strong className="text-[#F5F0E1]">Triple (Pong):</strong> Any player
                claims to expose 3 identical tiles.
              </li>
              <li>
                <strong className="text-[#F5F0E1]">Other sets:</strong> Next player clockwise only
                (All Different follows the table toggle).
              </li>
              <li>
                <strong className="text-[#F5F0E1]">Winning tile:</strong> Any player can claim a discard that
                completes their winning hand, whatever type of set it finishes.
              </li>
              <li>
                <strong className="text-[#F5F0E1]">4th tile:</strong> Self-draw the 4th identical tile of a
                Triple you hold and add it for +{MAUVE_SCORING.kongBonus}. You then draw a replacement tile.
              </li>
              <li>
                <strong className="text-[#F5F0E1]">Payment:</strong> self-draw, every other player
                pays an equal share; claimed discard, the discarder pays the whole amount.
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-[#C48A3F] mb-1">
              04. Points (+1 each time a pattern is half as likely · bonuses add up · tap for an example)
            </h3>
            <div className="rounded-xl bg-[#12392A] border border-white/10 divide-y divide-white/8">
              {MAUVE_HAND_BONUS_RULES.map((b) => {
                const odds = getHandBonusProbability(b.id);
                const isExpanded = expandedBonusId === b.id;
                const examples = isExpanded ? getBonusExampleHands(b.id, targetTiles) : [];
                return (
                  <div key={b.id} className={isExpanded ? 'bg-[#14402F]' : ''}>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedBonusId((cur) => (cur === b.id ? null : b.id))}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2 text-xs text-left hover:bg-white/5 transition-colors"
                    >
                      <div>
                        <div className="text-[#F5F0E1] font-medium inline-flex items-center gap-1.5">
                          <span>{b.label}</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-[#8DB8A2] transition-transform ${
                              isExpanded ? 'rotate-180 text-[#C48A3F]' : ''
                            }`}
                          />
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#8DB8A2]">
                          {b.description} · Share of wins (sim): {odds.oneInText}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-[#C48A3F] shrink-0">
                        {b.pointsText}
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="px-3 pb-3 pt-2 border-t border-white/10 space-y-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#C48A3F]">
                          Example hand
                        </div>
                        <div className="space-y-2">
                          {examples.map((ex, exIdx) => (
                            <div
                              key={exIdx}
                              className="rounded-lg bg-[#0C2A1D] border border-white/10 p-2 space-y-1.5"
                            >
                              <div className="text-[11px] text-[#BCD6C6] font-medium">
                                {exIdx + 1}. {ex.tag}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {ex.sets.map((setKeys, sIdx) => (
                                  <div
                                    key={sIdx}
                                    className="inline-flex items-center gap-0.5 p-1 rounded-md bg-[#0C2A1D] border border-white/8"
                                  >
                                    {setKeys.map((k, tIdx) => (
                                      <MauveTileView
                                        key={tIdx}
                                        tile={TILE_META_BY_KEY[k]}
                                        size="dict"
                                        showCode={false}
                                      />
                                    ))}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Deck mode: the deck's own set rules and hand types with their points (read from the active scoring). */
export function DeckGuide({ minPts }: { minPts: number }) {
  const S = activeScoring();
  const def = activeDeckGame();
  // Names and descriptions are the ones typed in the sketcher for the deck being played: the public description only (never the private one),
  // nothing app-made when there is none, and only types that are switched on.
  const study = (id: string | undefined) => (id ? def?.studies?.find((x) => x.id === id) : undefined);
  const setInfo = (r: { rowId?: string; id: string; name?: string }) => {
    const rid = r.rowId ?? r.id;
    const st = rid.startsWith('con:') ? study(rid.slice(4)) : undefined;
    const row = rid.startsWith('row:') ? def?.rows?.find((x) => x.id === rid.slice(4)) : def?.rows?.find((x) => x.id === rid);
    return { off: !!st?.off, name: st?.name ?? row?.name ?? r.name, desc: (st?.description ?? row?.description ?? '').trim() };
  };
  const sets = S.customSetRules.filter((r) => r.points).map((r) => ({ r, i: setInfo(r) })).filter((x) => !x.i.off);
  const hands = (S.customHandRules ?? [])
    .filter((r) => r.points)
    .map((r) => ({ r, st: study(r.conId) }))
    .filter((x) => !x.st?.off)
    .map((x) => ({ r: x.r, name: x.st?.name ?? x.r.name, desc: (x.st?.description ?? '').trim() }));
  return (
    <div className="rounded-xl bg-[#12392A]/85 border border-white/10 p-2.5 space-y-2">
      <div className="text-xs font-semibold text-[#C48A3F]">This deck&apos;s scoring (need {minPts}+ pts)</div>
      {sets.length > 0 && (
        <div className="space-y-0.5">
          <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Sets</div>
          {sets.map(({ r, i }) => (
            <div key={r.id}>
              <div className="flex justify-between text-[11px] text-[#D0E4D8]"><span>{i.name || 'Set'}</span><span className="text-[#C48A3F] tabular-nums">+{r.points}</span></div>
              {i.desc && <div className="text-[10px] text-[#8DB8A2] leading-tight whitespace-pre-line">{i.desc}</div>}
            </div>
          ))}
        </div>
      )}
      {hands.length > 0 && (
        <div className="space-y-0.5">
          <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Hands</div>
          {hands.map((h) => (
            <div key={h.r.id}>
              <div className="flex justify-between text-[11px] text-[#D0E4D8]"><span>{h.name || 'Hand'}</span><span className="text-[#C48A3F] tabular-nums">+{h.r.points}</span></div>
              {h.desc && <div className="text-[10px] text-[#8DB8A2] leading-tight whitespace-pre-line">{h.desc}</div>}
            </div>
          ))}
        </div>
      )}
      <div className="text-[10px] text-[#8DB8A2]">Win {S.baseWinPoints >= 0 ? '+' : ''}{S.baseWinPoints} · concealed +{S.concealed} · self-draw +{S.selfDraw} · locked +{S.lockedWin} · locked early +{S.earlyLock ?? 1} (first {S.earlyLockDraws ?? 3} draws){(S.maxPoints ?? 0) > 0 ? ` · max ${S.maxPoints}` : ''}</div>
      {sets.length === 0 && hands.length === 0 && <div className="text-[11px] text-[#8DB8A2]">No point rules yet: sets and hands score from the bonuses only.</div>}
    </div>
  );
}
