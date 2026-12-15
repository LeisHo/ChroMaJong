import { useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { TILE_META_BY_KEY } from '../../shared/mauveEngine.ts';
import type { MauveDiscardRecord } from '../../shared/mauveTypes.ts';
import { MauveTileView } from './MauveTileView.tsx';

const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;
const CELL_W = isPhone() ? 28 : 48;
const CELL_H = isPhone() ? 36 : 60;
const CENTER_COLS = 3;
const CENTER_ROWS = 2;

/**
 * The shared discard pool as a fixed grid. Every discard owns one slot for the whole round
 * (its index in the discard order), so tiles never shift or reflow when others arrive.
 * The middle of the grid is reserved for the big latest-discard tile; the slots flow around it.
 * The big tile has no slot in the pile until play continues, then it glides into its slot.
 */
export function MauveDiscardPool({
  records,
  colorCode,
  center,
}: {
  records: MauveDiscardRecord[];
  colorCode: boolean;
  center: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cols = Math.max(1, Math.floor(size.w / CELL_W));
  const rows = Math.max(1, Math.floor(size.h / CELL_H));
  const rsvCols = Math.min(CENTER_COLS, cols);
  const rsvRows = Math.min(CENTER_ROWS, rows);
  const c0 = Math.floor((cols - rsvCols) / 2);
  const r0 = Math.floor((rows - rsvRows) / 2);

  // Free cells in reading order, skipping the reserved middle.
  const cells: Array<[number, number]> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const inCenter = c >= c0 && c < c0 + rsvCols && r >= r0 && r < r0 + rsvRows;
      if (!inCenter) cells.push([c, r]);
    }
  }

  const gridW = cols * CELL_W;
  const gridH = rows * CELL_H;

  return (
    <div ref={ref} className="relative flex-1 min-w-0 h-full overflow-hidden">
      <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2" style={{ width: gridW, height: gridH }}>
        {size.w > 0 &&
          records.map((rec, i) => {
            const cell = cells[i];
            if (!cell) return null;
            return (
              <div
                key={rec.tile.id}
                className="absolute flex items-center justify-center"
                style={{ left: cell[0] * CELL_W, top: cell[1] * CELL_H, width: CELL_W, height: CELL_H }}
              >
                {/* Same layoutId as the big latest-discard tile: it glides here when play continues */}
                <motion.div
                  layoutId={`pool-${rec.tile.id}`}
                  transition={{ duration: 0.45, ease: [0.22, 0.8, 0.3, 1] }}
                >
                  <MauveTileView
                    tile={rec.tile}
                    size="sm"
                    role="discard"
                    showCode={false}
                    playerColorIndex={colorCode ? rec.seatIndex : undefined}
                    title={`${TILE_META_BY_KEY[rec.tile.key].label} — ${rec.playerName} (#${rec.seq})`}
                  />
                </motion.div>
              </div>
            );
          })}
        <div
          className="absolute flex items-center justify-center"
          style={{ left: c0 * CELL_W, top: r0 * CELL_H, width: rsvCols * CELL_W, height: rsvRows * CELL_H }}
        >
          {center}
        </div>
      </div>
    </div>
  );
}
