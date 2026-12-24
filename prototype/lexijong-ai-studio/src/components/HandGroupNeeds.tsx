import { Check } from 'lucide-react';
import { TILE_META_BY_KEY } from '../../shared/mauveEngine.ts';
import type { TileTypeKey } from '../../shared/mauveTypes.ts';
import { completionTile } from './MauveMarkedSets.tsx';
import { MauveTileView } from './MauveTileView.tsx';

/**
 * Under a group of tiles in the hand (3D table): a check mark for a finished set, else small pictures of the tiles that finish it. It hangs under the
 * group without taking up room, and is never wider than the group: what doesn't fit is counted. A tile with no copies left is faded.
 */
const TILE = 24, GAP = 2;
export function HandGroupNeeds({ count, tileWidth, gap, done, next }: { count: number; tileWidth: number; gap: number; done: boolean; next: Array<{ key: TileTypeKey; left: number }> }) {
  if (!done && !next.length) return null;
  const width = count * tileWidth + (count - 1) * gap, room = Math.max(1, Math.floor((width + GAP) / (TILE + GAP)));
  const shown = next.length > room ? next.slice(0, Math.max(1, room - 1)) : next;
  const text = done ? 'A set' : `Next: ${next.map((n) => `${TILE_META_BY_KEY[n.key]?.label ?? n.key} (${n.left} left)`).join(', ')}`;
  return (
    <span className="absolute left-0 top-full mt-1 flex items-center justify-center pointer-events-none" style={{ width, gap: GAP }} role="img" aria-label={text} data-needs={done ? 'set' : next.length}>
      {done
        ? <span className="w-[18px] h-[18px] rounded-full bg-emerald-400 text-[#07221A] inline-flex items-center justify-center"><Check className="w-3 h-3" strokeWidth={4} /></span>
        : shown.map((n) => <span key={n.key} className="shrink-0" style={{ opacity: n.left ? 1 : 0.35 }}><MauveTileView tile={completionTile(n.key)} size="dict" showCode={false} /></span>)}
      {!done && next.length > shown.length && <span className="shrink-0 text-[11px] leading-none font-bold tabular-nums text-[#F5F0E1]" style={{ width: TILE }}>+{next.length - shown.length}</span>}
    </span>
  );
}
