import { useMemo } from 'react';
import { analyzeHand, type HelperResult } from '../../shared/handHelper.ts';
import { TILE_META_BY_KEY } from '../../shared/mauveEngine.ts';
import type { MauveExposedMeld, MauveRuleConfig, MauveTile, TileTypeKey } from '../../shared/mauveTypes.ts';
import { HELPER_KEYS, setHelperFlag, type HelperFlags } from '../devpanel/helperSettings.ts';

export function useHandAnalysis(
  enabled: boolean,
  concealed: MauveTile[],
  melds: MauveExposedMeld[],
  rule: MauveRuleConfig,
  unseen: Record<TileTypeKey, number>
): HelperResult | null {
  return useMemo(() => (enabled ? analyzeHand(concealed, melds, rule, unseen) : null), [enabled, concealed, melds, rule, unseen]);
}

const name = (k: TileTypeKey) => TILE_META_BY_KEY[k]?.label ?? k;

/** One line: what the hand needs. `who` is set for opponents. */
export function describeResult(r: HelperResult, who?: string): { tone: 'good' | 'warn' | 'bad' | 'info'; text: string; detail?: string[] } {
  const subj = who ?? 'Hand';
  if (r.status === 'win') return { tone: 'good', text: `${subj} complete (${r.bestPoints} pts)` };
  if (r.status === 'impossible') {
    return {
      tone: 'bad',
      text: who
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
  return (
    <div className="text-[11px] leading-snug">
      <span className={`font-semibold ${TONE[d.tone]}`}>{d.text}</span>
      {d.detail && d.detail.length > 0 && (
        <span className="text-[#BCD6C6]"> {'\u00B7'} need: {d.detail.join(' | ')}</span>
      )}
    </div>
  );
}

export function OpponentWaitLine({ result }: { result: HelperResult | null }) {
  if (!result) return null;
  const d = describeResult(result, 'Hand');
  return (
    <div className="text-[10px] leading-tight px-1 pt-1">
      <span className={`font-semibold ${TONE[d.tone]}`}>{d.text}</span>
      {d.detail && d.detail.length > 0 && <span className="text-[#BCD6C6]"> {'\u00B7'} {d.detail.slice(0, 3).join(' | ')}</span>}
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
