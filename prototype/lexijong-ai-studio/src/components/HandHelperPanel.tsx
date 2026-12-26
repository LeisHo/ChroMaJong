import { useEffect, useRef, useState } from 'react';
import { analyzeHand, type HelperResult } from '../../shared/handHelper.ts';
import { TILE_META_BY_KEY } from '../../shared/mauveEngine.ts';
import type { MauveExposedMeld, MauveRuleConfig, MauveTile, TileTypeKey } from '../../shared/mauveTypes.ts';
import { MauveTileView } from './MauveTileView.tsx';
import { completionTile } from './MauveMarkedSets.tsx';

/**
 * Run a heavy computation after the screen has had time to draw (animations stay smooth), and only when its signature
 * changes. Until the answer for the current signature is ready this returns null.
 */
export function useDeferred<T>(compute: () => T, sig: string, enabled: boolean): T | null {
  const [val, setVal] = useState<{ sig: string; v: T } | null>(null);
  const ref = useRef(compute);
  ref.current = compute;
  useEffect(() => {
    if (!enabled) return;
    const h = setTimeout(() => setVal({ sig, v: ref.current() }), 350);
    return () => clearTimeout(h);
  }, [sig, enabled]);
  return enabled && val && val.sig === sig ? val.v : null;
}

export const meldsSig = (melds: MauveExposedMeld[]): string => melds.map((m) => m.tiles.map((t) => t.key).join('+')).join('|');
export const unseenSig = (u: Record<TileTypeKey, number>): string => Object.keys(u).sort().map((k) => `${k}:${u[k as TileTypeKey]}`).join(',');

export function useHandAnalysis(
  enabled: boolean,
  concealed: MauveTile[],
  melds: MauveExposedMeld[],
  rule: MauveRuleConfig,
  _unseen?: Record<TileTypeKey, number>,
  locked: boolean | 'early' = false
): HelperResult | null {
  // Tile availability is not part of the answer, so the display does not redraw when opponents draw or discard.
  const sig = `${concealed.map((t) => t.key).sort().join(',')}#${meldsSig(melds)}#${rule.minWinPoints}:${rule.targetTiles}:${locked}${rule.identityMin ? `#id${rule.identityMin.playerIndex}:${rule.identityMin.state.round}:${rule.identityMin.state.roll?.id ?? ''}` : ''}`;
  return useDeferred(() => {
    const plenty = Object.fromEntries(Object.keys(TILE_META_BY_KEY).map((k) => [k, 99])) as Record<TileTypeKey, number>;
    return analyzeHand(concealed, melds, rule, plenty, 120, locked);
  }, sig, enabled);
}

const name = (k: TileTypeKey) => TILE_META_BY_KEY[k]?.label ?? k;

/** One line: what the hand needs. `who` is set for opponents. */
export function describeResult(r: HelperResult, who?: string): { tone: 'good' | 'warn' | 'bad' | 'info'; text: string; detail?: string[] } {
  const subj = who ?? 'Hand';
  if (r.status === 'win') return { tone: 'good', text: `${subj} complete (${r.bestPoints} pts)` };
  if (r.status === 'impossible') {
    const last = (r.concealed ?? 99) <= 2;
    return {
      tone: 'bad',
      text: last
        ? who
          ? `${subj}: last tile can't win`
          : `Last tile can't win: hand can't reach ${r.min} pts${r.bestPoints != null ? ` (best ${r.bestPoints})` : ''}`
        : who
          ? `${subj} can't reach ${r.min} pts`
          : `Can't reach ${r.min} pts with these sets${r.bestPoints != null ? ` (best ${r.bestPoints})` : ''}`,
    };
  }
  if (r.status === 'winnable') {
    const detail = r.needs.slice(0, 5).map((n) => {
      const tiles = n.keys.map(name).join(' + ');
      const sets = n.setLabels.length ? ` \u2192 ${n.setLabels.join(', ')}` : '';
      return `${tiles}${sets} (${n.points} Points)`;
    });
    return {
      tone: r.away === 1 ? 'warn' : 'info',
      text: r.away === 1 ? `${subj}: 1 tile away` : r.away === 2 ? `${subj}: 2 tiles away` : `${subj}: ${r.away} tiles away`,
      detail,
    };
  }
  return { tone: 'info', text: '' };
}

const TONE: Record<string, string> = {
  good: 'text-emerald-300',
  warn: 'text-[#E6A735]',
  bad: 'text-[#ff8a8a]',
  info: 'text-[#BCD6C6]',
};

const tileRow = (keys: TileTypeKey[]) =>
  keys.map((k, i) => <MauveTileView key={i} tile={completionTile(k)} size="dict" showCode={false} />);

/** Own hand only: shown when exactly one tile completes a winning hand. */
export function HandCheckStrip({
  result,
  unseen,
  totals,
  compact,
}: {
  result: HelperResult | null;
  unseen: Record<TileTypeKey, number>;
  totals: Record<TileTypeKey, number>;
  /** One short row per needed tile (no full hand layouts), so the strip stays small beside the hand in the player panel. */
  compact?: number;
}) {
  if (!result) return null;
  if (result.status === 'impossible') {
    const d = describeResult(result);
    return <div className={`text-[11px] font-semibold ${TONE[d.tone]}`}>{d.text}</div>;
  }
  if (result.status !== 'winnable' || result.away !== 1) return null;
  const needs = [...result.needs.filter((n) => n.keys.length === 1)]
    .sort((a, b) => (unseen[b.keys[0]] ?? 0) - (unseen[a.keys[0]] ?? 0));
  if (needs.length === 0) return null;
  if (compact) {
    // Every winning tile, as small chips: copies left / total, the tile, its points (SD = only by self-draw). Details in the tooltip.
    return (
      <div className="space-y-1">
        <div className="text-[11px] font-bold tracking-wide text-[#E6A735] leading-tight">1 TILE AWAY FROM WINNING HAND</div>
        <div className="flex flex-wrap gap-x-2.5 gap-y-1">
          {needs.map((n) => {
            const key = n.keys[0];
            return (
              <span
                key={key}
                title={`${n.handType}${n.propNotes.length > 0 ? ` \u00B7 ${n.propNotes.join(' \u00B7 ')}` : ''} \u00B7 ${n.points} pt${n.points === 1 ? '' : 's'}${n.selfDrawOnly ? ' \u00B7 self-draw only' : ''}`}
                className="inline-flex items-center gap-1 leading-none"
              >
                <span className="text-[10px] tabular-nums text-[#BCD6C6]">
                  {unseen[key] ?? 0}/{totals[key] ?? '?'}
                </span>
                <span className="inline-flex shrink-0">{tileRow([key])}</span>
                <span className="text-[10px] font-semibold text-[#DCEBE2]">
                  {n.points}pt{n.selfDrawOnly && <span className="ml-0.5 font-bold text-[#E6A735]">SD</span>}
                </span>
              </span>
            );
          })}
        </div>
        {needs.some((n) => n.selfDrawOnly) && <div className="text-[9px] text-[#BCD6C6] leading-none">SD = only by drawing it yourself</div>}
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="text-[12px] font-bold tracking-wide text-[#E6A735]">1 TILE AWAY FROM WINNING HAND</div>
      {needs.map((n) => {
        const key = n.keys[0];
        const newGroup = n.layout.find((g) => g.isNew);
        const own = newGroup ? [...newGroup.keys] : [];
        const at = own.indexOf(key);
        if (at >= 0) own.splice(at, 1);
        const rest = n.layout.filter((g) => !g.isNew);
        return (
          <div key={key} className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="text-[11px] tabular-nums text-[#BCD6C6]">
                  {unseen[key] ?? 0}/{totals[key] ?? '?'}
                </span>
                {tileRow([key])}
              </span>
              {own.length > 0 && <span className="inline-flex items-center gap-0.5">{tileRow(own)}</span>}
              {rest.map((g, i) => (
                <span key={i} className="inline-flex items-center gap-0.5">
                  {tileRow(g.keys)}
                </span>
              ))}
            </div>
            <div className="text-[10px] font-semibold tracking-wide text-[#DCEBE2]">
              {n.handType}
              {n.propNotes.length > 0 ? ` \u00B7 ${n.propNotes.join(' \u00B7 ')}` : ''}
            </div>
            <div className="text-[11px] text-[#BCD6C6]">
              {n.points} {n.points === 1 ? 'Point' : 'Points'}
              {n.selfDrawOnly && <span className="ml-2 font-bold tracking-wide text-[#E6A735]">SELF-DRAW ONLY</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
