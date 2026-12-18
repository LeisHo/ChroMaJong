import { useEffect, useRef, useState } from 'react';
import { analyzeHand, type HelperResult } from '../../shared/handHelper.ts';
import { TILE_META_BY_KEY } from '../../shared/mauveEngine.ts';
import type { MauveExposedMeld, MauveRuleConfig, MauveTile, TileTypeKey } from '../../shared/mauveTypes.ts';
import { HELPER_KEYS, setHelperFlag, type HelperFlags } from '../devpanel/helperSettings.ts';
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
  unseen: Record<TileTypeKey, number>
): HelperResult | null {
  const sig = `${concealed.map((t) => t.key).sort().join(',')}#${meldsSig(melds)}#${rule.minWinPoints}:${rule.targetTiles}#${enabled ? unseenSig(unseen) : ''}`;
  return useDeferred(() => analyzeHand(concealed, melds, rule, unseen, 120), sig, enabled);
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
      return `${tiles}${sets} (${n.points}pt, ${n.left} left)`;
    });
    return {
      tone: r.away === 1 ? 'warn' : 'info',
      text: r.away === 1 ? `${subj}: 1 tile away` : r.away === 2 ? `${subj}: 2 tiles away` : `${subj}: ${r.away} tiles away`,
      detail,
    };
  }
  return { tone: 'info', text: r.partial ? `${subj}: far from winning` : `${subj}: not close yet` };
}

const TONE: Record<string, string> = {
  good: 'text-emerald-300',
  warn: 'text-[#E6A735]',
  bad: 'text-[#ff8a8a]',
  info: 'text-[#BCD6C6]',
};

export function HandCheckStrip({ result }: { result: HelperResult | null }) {
  if (!result) return null;
  const d = describeResult(result);
  const needs = result.status === 'winnable' ? result.needs.slice(0, 5) : [];
  return (
    <div className="text-[11px] leading-snug space-y-1">
      <div className={`font-semibold ${TONE[d.tone]}`}>{d.text}</div>
      {needs.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="text-[#BCD6C6]">Need:</span>
          {needs.map((n, i) => (
            <span key={i} className="inline-flex items-center gap-1" title={`${n.keys.map(name).join(' + ')}${n.setLabels.length ? ` \u2192 ${n.setLabels.join(', ')}` : ''}`}>
              {n.keys.map((k, j) => (
                <span key={j} className="inline-flex items-center gap-1">
                  {j > 0 && <span className="text-[#8DB8A2]">+</span>}
                  <MauveTileView tile={completionTile(k)} size="dict" showCode={false} />
                </span>
              ))}
              <span className="text-[10px] text-[#8DB8A2]">
                {n.points}pt{n.setLabels.length ? ` ${n.setLabels.join(', ')}` : ''} · {n.left} left
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function OpponentWaitLine({ result }: { result: HelperResult | null }) {
  if (!result) return null;
  const d = describeResult(result, 'Hand');
  const needs = result.status === 'winnable' ? result.needs.slice(0, 3) : [];
  return (
    <div className="text-[10px] leading-tight px-1 pt-1">
      <span className={`font-semibold ${TONE[d.tone]}`}>{d.text}</span>
      {needs.length > 0 && (
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 ml-1.5 align-middle">
          {needs.map((n, i) => (
            <span key={i} className="inline-flex items-center gap-0.5">
              {n.keys.map((k, j) => (
                <span key={j} className="inline-flex items-center gap-0.5">
                  {j > 0 && <span className="text-[#8DB8A2]">+</span>}
                  <MauveTileView tile={completionTile(k)} size="dict" showCode={false} />
                </span>
              ))}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

/** Small on/off chips so the aids can be switched while playing. */
export function HelperToggles({ flags }: { flags: HelperFlags }) {
  return (
    <div className="flex flex-wrap gap-1">
      {HELPER_KEYS.map((h) => (
        <button
          key={h.key}
          type="button"
          onClick={() => setHelperFlag(h.key, !flags[h.key])}
          className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors ${
            flags[h.key] ? 'bg-[#C48A3F] text-[#1C1C1C] border-[#C48A3F]' : 'bg-transparent text-[#BCD6C6] border-white/20'
          }`}
        >
          {h.label}
        </button>
      ))}
    </div>
  );
}
