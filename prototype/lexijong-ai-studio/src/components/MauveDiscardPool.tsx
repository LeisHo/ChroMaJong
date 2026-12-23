import { useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { TILE_META_BY_KEY } from '../../shared/mauveEngine.ts';
import type { MauveDiscardRecord } from '../../shared/mauveTypes.ts';
import { MauveTileView } from './MauveTileView.tsx';
import { getSeatColor } from '../utils/playerColors.ts';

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
  view = 'order',
  seats = [],
  latestId = null,
  toggle = null,
}: {
  records: MauveDiscardRecord[];
  colorCode: boolean;
  center: React.ReactNode;
  /** 'order' = thrown order; 'player' = grouped by who discarded, in the fixed seat order given by `seats`. */
  view?: 'order' | 'player';
  seats?: Array<{ id: string; name: string; seatIndex: number }>;
  latestId?: string | null;
  /** The view switch, placed at the bottom right of the area. */
  toggle?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // Where the opponents' panels sit above this area, so each player's discards can sit right under their own panel.
  const [panels, setPanels] = useState<Array<{ x: number; w: number }>>([]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
      const pr = el.getBoundingClientRect();
      const next = Array.from(document.querySelectorAll('.mm-opps > *')).map((e) => {
        const r = e.getBoundingClientRect();
        return { x: Math.round(r.left - pr.left), w: Math.round(r.width) };
      });
      setPanels((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  // Compact layout: used on short windows and for the "by player" view. Every tile has the same size from the first discard on, chosen so that the most discards a round
  // can really hold fits without scrolling (the wall is 72 tiles after the deal, one discard per draw, so about 72 in all and 19 per player).
  // The latest big discard sits at the left of the area.
  const NEED = 74;
  const PER_PLAYER = 19;
  // Phone: a narrow area. A bar on top holds the latest discard and the view switch; below it each player has a row (or two) of their own, in seat order with you last.
  if (size.w > 0 && size.w < 520 && view === 'order') {
    const BAR = 24;
    const avH = Math.max(40, size.h - BAR);
    let tw = 8;
    for (let t = 22; t >= 8; t--) {
      const cwt = t + 2;
      const cht = Math.round(t / 0.8) + 1;
      if (Math.floor((size.w - 2) / cwt) * Math.floor(avH / cht) >= NEED) { tw = t; break; }
    }
    const th = Math.round(tw / 0.8);
    const cw = tw + 2;
    const ch = th + 1;
    const cols = Math.max(1, Math.floor((size.w - 2) / cw));
    return (
      <div ref={ref} className="relative flex-1 min-w-0 h-full overflow-hidden mm-pool-flat" style={{ ['--pw' as string]: `${tw}px`, ['--ph' as string]: `${th}px` }}>
        <div className="absolute left-0 top-0 right-0 flex items-center justify-between gap-2 mm-pool-bar" style={{ height: BAR }}>
          <div style={{ width: 18, height: BAR, position: 'relative' }}>
            <div style={{ position: 'absolute', left: 0, top: 0, width: 80, height: 104, transform: `scale(${(BAR - 2) / 104})`, transformOrigin: 'left top' }}>{center}</div>
          </div>
          {toggle}
        </div>
        {records.map((rec, i) => (
          <div key={rec.tile.id} className="absolute flex items-center justify-center" style={{ left: (i % cols) * cw + 1, top: BAR + Math.floor(i / cols) * ch, width: cw, height: ch }}>
            <MauveTileView tile={rec.tile} size="sm" role="discard" showCode={false} playerColorIndex={colorCode ? rec.seatIndex : undefined} highlighted={latestId === rec.tile.id} title={`${TILE_META_BY_KEY[rec.tile.key].label} — ${rec.playerName} (#${rec.seq})`} />
          </div>
        ))}
      </div>
    );
  }
  if (size.w > 0 && size.w < 520 && view === 'player') {
    const BAR = 24;
    const NAME_W = 48;
    const avH = Math.max(40, size.h - BAR);
    const order = [...seats.slice(1), ...seats.slice(0, 1)];
    const nS = Math.max(1, order.length);
    const pick = (k: number) => {
      const perLine = Math.ceil(PER_PLAYER / k);
      const cwk = Math.floor((size.w - NAME_W - 2) / perLine);
      const chk = Math.floor(avH / (nS * k));
      const twk = Math.min(cwk - 2, Math.round((chk - 1) * 0.8));
      return { k, perLine, cwk, chk, twk };
    };
    const a = pick(1);
    const b = pick(2);
    const best = b.twk > a.twk + 1 ? b : a;
    const tw = Math.max(8, best.twk);
    const th = Math.round(tw / 0.8);
    return (
      <div ref={ref} className="relative flex-1 min-w-0 h-full overflow-hidden mm-pool-flat" style={{ ['--pw' as string]: `${tw}px`, ['--ph' as string]: `${th}px` }}>
        <div className="absolute left-0 top-0 right-0 flex items-center justify-between gap-2 mm-pool-bar" style={{ height: BAR }}>
          <div style={{ width: 18, height: BAR, position: 'relative' }}>
            <div style={{ position: 'absolute', left: 0, top: 0, width: 80, height: 104, transform: `scale(${(BAR - 2) / 104})`, transformOrigin: 'left top' }}>{center}</div>
          </div>
          {toggle}
        </div>
        {order.map((seat, oi) => {
          const mine = records.filter((r) => r.playerId === seat.id);
          const isMe = seat.id === seats[0]?.id;
          const y0 = BAR + oi * best.k * best.chk;
          return (
            <div key={seat.id}>
              <div className="absolute flex items-center gap-1 overflow-hidden text-[9px] font-bold text-[#DCEBE2] whitespace-nowrap" style={{ left: 0, top: y0, width: NAME_W - 2, height: best.chk }}>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getSeatColor(seat.seatIndex).swatchClass}`} />
                <span className="truncate">{isMe ? 'You' : seat.name.split(' ')[0]}</span>
              </div>
              {mine.map((rec, i) => {
                const line = Math.floor(i / best.perLine);
                const col = i % best.perLine;
                return (
                  <div key={rec.tile.id} className="absolute flex items-center justify-center" style={{ left: NAME_W + col * best.cwk, top: y0 + line * best.chk, width: best.cwk, height: best.chk }}>
                    <MauveTileView tile={rec.tile} size="sm" role="discard" showCode={false} highlighted={latestId === rec.tile.id} title={`${TILE_META_BY_KEY[rec.tile.key].label} — ${rec.playerName} (#${rec.seq})`} />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    );
  }

  if (size.w > 0 && (view === 'player' || size.h < 150)) {
    const FEAT_W = 44;
    const TOG_W = 72;
    const NAME_W = 58;
    const spatial = view === 'player';
    const opps = seats.slice(1);
    const nOpp = Math.max(1, opps.length);
    // A column per opponent: the horizontal span of that opponent's panel (equal split when the panels can't be measured).
    const cols0 = opps.map((_, i) => {
      const pn = panels.length === opps.length ? panels[i] : { x: Math.floor((i * size.w) / nOpp), w: Math.floor(size.w / nOpp) };
      const x = Math.max(2, pn.x + 2);
      return { x, w: Math.max(60, Math.min(size.w - x, pn.w - 4)) };
    });
    const colMin = cols0.length ? Math.min(...cols0.map((c) => c.w)) : size.w;
    const myW = size.w - 4 - (FEAT_W + TOG_W + 14);
    const gwOrder = size.w - FEAT_W - 8 - TOG_W;
    let rowsN = 5;
    let th = 12;
    let oppRows = 1;
    for (let r = spatial ? 2 : 1; r <= 5; r++) {
      const bandRows = spatial ? r + 1 : r;
      const t = Math.min(64, Math.floor(size.h / bandRows) - 2);
      const cwr = Math.round(t * 0.8) + 3;
      const fits = spatial
        ? Math.floor((colMin - NAME_W) / cwr) + (r - 1) * Math.floor(colMin / cwr) >= PER_PLAYER && Math.floor((myW - NAME_W) / cwr) >= PER_PLAYER
        : r * Math.floor(gwOrder / cwr) >= NEED;
      if (t >= 12 && fits) { rowsN = bandRows; oppRows = r; th = t; break; }
      if (r === 5) { rowsN = spatial ? 6 : 5; oppRows = 5; th = Math.max(12, t); }
    }
    const tw = Math.round(th * 0.8);
    const cw = tw + 3;
    const ch = Math.floor(size.h / rowsN);
    const colsN = Math.max(1, Math.floor(gwOrder / cw));
    // Latest discard: two rows tall at the bottom right (only the second rows of the opponents' groups run beside it, and they never get that far), one row when the rows are few.
    const featH = spatial ? Math.max(24, (oppRows >= 2 ? 2 : 1) * ch - 2) : Math.min(size.h - 4, 104);
    const featScale = Math.max(0.3, Math.min(1, featH / 104, FEAT_W / 80));
    const tileEl = (rec: MauveDiscardRecord, left: number, top: number, w: number) => (
      <div key={rec.tile.id} className="absolute flex items-center justify-center" style={{ left, top, width: w, height: ch }}>
        <motion.div layoutId={`pool-${rec.tile.id}`} transition={{ duration: 0.45, ease: [0.22, 0.8, 0.3, 1] }}>
          <MauveTileView
            tile={rec.tile}
            size="sm"
            role="discard"
            showCode={false}
            playerColorIndex={view !== 'player' && colorCode ? rec.seatIndex : undefined}
            highlighted={latestId === rec.tile.id}
            title={`${TILE_META_BY_KEY[rec.tile.key].label} — ${rec.playerName} (#${rec.seq})`}
          />
        </motion.div>
      </div>
    );
    const nameTag = (seat: { id: string; name: string; seatIndex: number }, isMe: boolean, x0: number, y0: number) => (
      <div className="absolute flex items-start gap-1 overflow-hidden text-[10px] font-bold text-[#DCEBE2] whitespace-nowrap pt-1" style={{ left: x0, top: y0, width: NAME_W - 4, height: ch }} title={`${seat.name}'s discards`}>
        <span className={`w-2 h-2 mt-[3px] rounded-full shrink-0 ${getSeatColor(seat.seatIndex).swatchClass}`} />
        <span className="truncate">{isMe ? 'You' : seat.name.split(' ')[0]}</span>
      </div>
    );
    return (
      <div ref={ref} className="relative flex-1 min-w-0 h-full overflow-hidden mm-pool-flat" style={{ ['--pw' as string]: `${tw}px`, ['--ph' as string]: `${th}px` }}>
        {spatial ? (
          <>
            {seats.map((seat, si) => {
              const mine = records.filter((r) => r.playerId === seat.id);
              const isMe = si === 0;
              const c = isMe ? { x: 2, w: myW } : cols0[si - 1];
              const y0 = isMe ? oppRows * ch : 0;
              const firstRowCols = Math.max(1, Math.floor((c.w - NAME_W) / cw));
              const fullCols = Math.max(1, Math.floor(c.w / cw));
              return (
                <div key={seat.id}>
                  {nameTag(seat, isMe, c.x, y0)}
                  {mine.map((rec, i) => {
                    const row = i < firstRowCols ? 0 : 1 + Math.floor((i - firstRowCols) / fullCols);
                    const colI = i < firstRowCols ? i : (i - firstRowCols) % fullCols;
                    return tileEl(rec, c.x + (row === 0 ? NAME_W : 0) + colI * cw, y0 + row * ch, cw);
                  })}
                </div>
              );
            })}
            <div className="absolute flex items-center justify-center" style={{ right: TOG_W + 12, bottom: 0, width: FEAT_W, height: featH }}>
              <div style={{ width: 80, height: 104, transform: `scale(${featScale})`, transformOrigin: 'center' }}>{center}</div>
            </div>
          </>
        ) : (
          <>
            <div className="absolute left-0 top-1/2 -translate-y-1/2 flex items-center justify-center" style={{ width: FEAT_W, height: featH }}>
              <div style={{ width: 80, height: 104, transform: `scale(${featScale})`, transformOrigin: 'center' }}>{center}</div>
            </div>
            <div className="absolute top-0" style={{ left: FEAT_W + 8, width: gwOrder, height: size.h }}>
              {records.map((rec, i) => tileEl(rec, (i % colsN) * cw, Math.floor(i / colsN) * ch, cw))}
            </div>
          </>
        )}
        {toggle && <div className="absolute right-1 bottom-0 flex items-end justify-end" style={{ minWidth: TOG_W - 6, height: spatial ? (oppRows >= 2 ? 2 : 1) * ch : size.h }}><div className="w-max min-w-full">{toggle}</div></div>}
      </div>
    );
  }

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
