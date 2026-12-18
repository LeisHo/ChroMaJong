import type { MarkOption, MarkedAnalysis, MarkedProjection } from '../../shared/mauveMarks.ts';
import { TILE_META_BY_KEY } from '../../shared/mauveEngine.ts';
import type { MauveTile, TileTypeKey } from '../../shared/mauveTypes.ts';
import { MauveTileView } from './MauveTileView.tsx';

/** One colour per marked pair, so tiles in the hand and rows in the panel match. */
export const MARK_COLORS = ['#F5C451', '#6EA8FF', '#5EE2A0', '#D9A0FF'] as const;
export const MARK_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function completionTile(key: TileTypeKey): MauveTile {
  const meta = TILE_META_BY_KEY[key];
  return {
    id: `need_${key}`,
    key,
    color: meta.color,
    count: meta.count,
    shape: meta.shape,
    special: meta.special,
  };
}

function ProjectionLine({
  projection,
  minPoints,
  heading,
}: {
  projection: MarkedProjection;
  minPoints: number;
  heading: string;
}) {
  const { selfDraw, claim, complete } = projection;
  return (
    <div className="space-y-1">
      <div className="text-xs font-bold text-[#F5F0E1]">{heading}</div>
      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs tabular-nums">
        <span className={selfDraw.meetsMinimum ? 'text-emerald-300 font-bold' : 'text-[#C48A3F] font-bold'}>
          Self-draw: {selfDraw.total} pts
        </span>
        <span className={claim.meetsMinimum ? 'text-emerald-300 font-bold' : 'text-[#C48A3F] font-bold'}>
          Claimed discard: {claim.total} pts
        </span>
        <span className="text-[#8DB8A2]">need {minPoints}+ to win</span>
      </div>
      {selfDraw.bonuses.length > 0 && (
        <div className="text-[11px] text-[#BCD6C6]">
          {selfDraw.bonuses.map((b) => `${b.label} +${b.points}`).join(' · ')}
        </div>
      )}
      {!complete && (
        <div className="text-[11px] text-[#8DB8A2]">
          Projection: the rest of your hand is not complete yet. This counts concealed, self-draw and
          value patterns (single color, two numbers...) over the tiles you hold now. Set-type bonuses
          (all 1-match, Triples...) are not counted until every set is made.
        </div>
      )}
    </div>
  );
}

/** Shown right after two tiles are right-clicked: pick which tile/set you are waiting for. */
export function MarkPicker({
  options,
  chosenKey,
  onPick,
}: {
  options: MarkOption[];
  chosenKey: TileTypeKey | null;
  onPick: (key: TileTypeKey) => void;
}) {
  return (
    <div
      data-mark-picker="1"
      className="rounded-xl bg-[#0C2A1D]/95 border border-white/20 p-3 space-y-2 text-left shadow-2xl max-w-sm"
    >
      {options.length === 0 ? (
        <div className="text-xs text-[#C48A3F]">
          These two tiles cannot be completed into a set (specials only pair with identical specials).
        </div>
      ) : (
        <>
          <div className="text-xs font-bold text-[#F5F0E1]">What are you waiting for?</div>
          {options.map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => onPick(o.key)}
              className={`w-full flex items-center gap-3 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                chosenKey === o.key ? 'border-[#F5C451] bg-[#12392A]' : 'border-white/15 hover:bg-[#12392A]'
              }`}
            >
              <MauveTileView tile={completionTile(o.key)} size="dict" showCode={false} />
              <span className="text-xs text-[#DCEBE2] leading-snug">
                <strong className="text-[#F5F0E1]">{o.label}</strong> makes a{' '}
                <strong className="text-[#F5F0E1]">{o.setLabel}</strong> set
                <span className="block text-[#BCD6C6]">
                  {o.unseen} unseen ·{' '}
                  {o.claimScope === 'any_pong' ? 'any player may claim' : 'next player only'}
                </span>
              </span>
            </button>
          ))}
          <div className="text-[11px] text-[#8DB8A2]">Click anywhere else to keep the default.</div>
        </>
      )}
    </div>
  );
}

/** Compact, always-on summary of the groups you are building. */
export function MarkSummary({
  analysis,
  minPoints,
}: {
  analysis: MarkedAnalysis;
  minPoints: number;
}) {
  const { groups, combined } = analysis;
  const proj = combined ?? (groups.length === 1 ? groups[0].alone : null);
  return (
    <div className="rounded-xl bg-[#0C2A1D]/95 border border-white/20 p-2.5 space-y-1.5 text-left shadow-2xl max-w-sm">
      {groups.map((g, gi) => (
        <div key={gi} className="flex items-center gap-2 text-xs text-[#DCEBE2]">
          {g.complete ? (
            <span>
              <strong className="text-[#F5F0E1]">{g.setLabel}</strong> · all three tiles in hand ·{' '}
              {g.claimScope === 'any_pong' ? 'any player' : 'next player only'}
            </span>
          ) : g.completionKey ? (
            <>
              <MauveTileView tile={completionTile(g.completionKey)} size="dict" showCode={false} />
              <span>
                <strong className="text-[#F5F0E1]">{g.completionLabel}</strong> · {g.setLabel} ·{' '}
                {g.unseen} unseen ·{' '}
                {g.claimScope === 'any_pong' ? 'any player' : 'next player only'}
              </span>
            </>
          ) : (
            <span className="text-[#C48A3F]">A group that cannot become a set</span>
          )}
        </div>
      ))}
      {proj && (
        <div className="text-xs tabular-nums text-[#BCD6C6] border-t border-white/10 pt-1.5">
          {proj.complete ? 'Hand worth' : 'Projected'}{' '}
          <strong className={proj.selfDraw.meetsMinimum ? 'text-emerald-300' : 'text-[#C48A3F]'}>
            {proj.selfDraw.total} pts
          </strong>{' '}
          self-drawn,{' '}
          <strong className={proj.claim.meetsMinimum ? 'text-emerald-300' : 'text-[#C48A3F]'}>
            {proj.claim.total} pts
          </strong>{' '}
          claimed (need {minPoints}+)
        </div>
      )}
      <div className="text-[11px] text-[#8DB8A2]">Right-click a grouped tile to undo the group.</div>
    </div>
  );
}
