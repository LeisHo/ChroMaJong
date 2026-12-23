import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Bot, SkipForward } from 'lucide-react';
import { buildRollSteps, type DieFace, type IdentitySettings, type RollStep } from '../../shared/identity.ts';
import type { MauveRoomState } from '../../shared/mauveTypes.ts';
import { getSeatColor } from '../utils/playerColors.ts';
import { soundFX } from '../utils/sound.ts';
import { IdentityBadge, SharedValuesStrip, ValueIcon } from './IdentityBadge.tsx';
import { SymbolIcon } from './sketcher/SketchTile.tsx';

/** Rolls already shown (or skipped) in this page session, so the animation never plays twice. */
const PLAYED = new Set<string>();

/** One face of the dealer die: a ring of seats with the winning seat marked. No text. */
function SeatFace({ k, n, size }: { k: number; n: number; size: number }) {
  return (
    <svg width={size} height={size} viewBox="-1.2 -1.2 2.4 2.4" aria-hidden="true">
      {Array.from({ length: n }, (_x, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        return <circle key={i} cx={Math.cos(a) * 0.8} cy={Math.sin(a) * 0.8} r={i === k ? 0.3 : 0.17} fill={i === k ? '#E6B44C' : '#9CA3AF'} stroke={i === k ? '#7a5a12' : 'none'} strokeWidth={0.05} />;
      })}
      <circle r={0.2} fill="#4B5563" />
    </svg>
  );
}

function faceOf(step: RollStep, i: number, size: number) {
  if (step.kind === 'dealer') return <SeatFace k={i} n={step.sides} size={size} />;
  if (step.kind === 'role') return <ValueIcon prop={step.prop} value={step.faceValues[i]} size={size} />;
  const f: DieFace = step.faces[i];
  return f.kind === 'clover' ? <SymbolIcon symbol="clover" className="w-full h-full block" bg="#0F9D58" /> : <ValueIcon prop={f.prop} value={f.value} size={size} />;
}
const sidesOf = (step: RollStep): number => (step.kind === 'dealer' ? step.sides : step.kind === 'role' ? step.faceValues.length : step.faces.length);

/** The die's outline: a regular polygon with as many sides as the die has faces (a square for 6, a circle past 12). */
function DieOutline({ sides, size, polygon }: { sides: number; size: number; polygon: boolean }) {
  const pts: string[] = [];
  const n = Math.min(12, Math.max(3, sides));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    pts.push(`${(Math.cos(a) * 48 + 50).toFixed(1)},${(Math.sin(a) * 48 + 50).toFixed(1)}`);
  }
  return (
    <svg className="absolute inset-0" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="idDieGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FBF6EA" />
          <stop offset="1" stopColor="#D9CFB8" />
        </linearGradient>
      </defs>
      {!polygon || sides === 6 ? <rect x="3" y="3" width="94" height="94" rx="18" fill="url(#idDieGrad)" stroke="#8a7a55" strokeWidth="2.5" /> : sides > 12 || sides < 3 ? <circle cx="50" cy="50" r="47" fill="url(#idDieGrad)" stroke="#8a7a55" strokeWidth="2.5" /> : <polygon points={pts.join(' ')} fill="url(#idDieGrad)" stroke="#8a7a55" strokeWidth="2.5" strokeLinejoin="round" />}
    </svg>
  );
}

/**
 * The roll before a cycle: the dealer die, then one die per player (or per role) thrown in order, with sounds. Only pictures on
 * the dice. Click, Esc, Space or Enter skips it. It is a fixed layer over the table, so nothing underneath moves; the game
 * waits (drawUnlockAt, set when the round is dealt) until it is over.
 */
export function IdentityRollOverlay({ state, settings: S }: { state: MauveRoomState; settings: IdentitySettings }) {
  const st = state.identity;
  const roll = st?.roll ?? null;
  const active = S.enabled && S.animOn && !!st && !!roll && roll.round === state.roundNumber && !PLAYED.has(roll.id);
  const steps = useMemo(() => (st && active ? buildRollSteps(st, S) : []), [st, active, S]);
  const [closed, setClosed] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);
  const [shown, setShown] = useState(0);
  const [phase, setPhase] = useState<'tumble' | 'hold' | 'gap' | 'end'>('tumble');
  const timers = useRef<number[]>([]);
  const rollId = roll?.id ?? '';
  const k = 100 / Math.max(1, S.animSpeed);

  const clear = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  const at = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  const finish = useCallback(() => {
    clear();
    if (rollId) PLAYED.add(rollId);
    setClosed(rollId);
    window.dispatchEvent(new Event('chroma:identity-roll-done'));
  }, [rollId]);

  // The sequence: for each die a tumble (faces flicker, slowing down), the result held, a short gap; then the end pause.
  useEffect(() => {
    if (!active || steps.length === 0) return;
    setClosed(null);
    let cancelled = false;
    let t0 = 0;
    const tumble = S.animTumbleMs * k;
    const hold = S.animHoldMs * k;
    const gap = S.animGapMs * k;
    const runStep = (i: number) => {
      if (cancelled) return;
      if (i >= steps.length) {
        setPhase('end');
        if (S.animAuto) at(finish, S.animEndMs * k);
        return;
      }
      const step = steps[i];
      const sides = sidesOf(step);
      setIdx(i);
      setPhase('tumble');
      setShown(Math.floor(Math.random() * sides));
      soundFX.playDiceRoll({ variant: S.soundVariety ? i + Math.floor(Math.random() * 3) : 0, rate: (S.animSpeed / 100) * (1 + ((Math.random() * 2 - 1) * S.soundRateVar) / 100), vol: S.soundVol / 100 });
      if (S.soundSecond && tumble >= 1000) at(() => soundFX.playDiceRoll({ variant: i + 1 + Math.floor(Math.random() * 2), rate: 1.1 * (S.animSpeed / 100), vol: (S.soundVol / 100) * 0.7 }), tumble * 0.55);
      t0 = performance.now();
      const tick = () => {
        if (cancelled) return;
        const el = performance.now() - t0;
        if (el >= tumble) {
          setShown(step.face);
          setPhase('hold');
          at(() => {
            setPhase('gap');
            at(() => runStep(i + 1), gap);
          }, hold);
          return;
        }
        const p = el / Math.max(1, tumble);
        setShown((prev) => {
          let nx = Math.floor(Math.random() * sides);
          if (sides > 1 && nx === prev) nx = (nx + 1) % sides;
          return nx;
        });
        at(tick, 45 + 230 * p * p);
      };
      at(tick, 60);
    };
    at(() => runStep(0), 250 * k);
    return () => {
      cancelled = true;
      clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, rollId]);

  // Skip: click, Esc, Space, Enter.
  useEffect(() => {
    if (!active || closed === rollId || !S.animSkip) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, closed, rollId, S.animSkip, finish]);

  if (!active || closed === rollId || !st || steps.length === 0) return null;
  const step = steps[Math.min(idx, steps.length - 1)];
  const sides = sidesOf(step);
  const size = S.animDieSize;
  const doneCount = phase === 'end' ? steps.length : idx + (phase === 'hold' || phase === 'gap' ? 1 : 0);
  const doneSteps = steps.slice(0, doneCount);
  const dealerDone = !steps.some((x) => x.kind === 'dealer') || doneSteps.some((x) => x.kind === 'dealer');
  const rolledSeats = new Set(doneSteps.filter((x) => x.kind === 'die').map((x) => x.seat));
  const revealed = (seat: number): boolean => {
    if (phase === 'end') return true;
    if (st.family === 'seats') return dealerDone;
    if (st.family === 'rolled') return rolledSeats.has(seat) || (dealerDone && st.dealer === seat && steps.every((x) => x.kind !== 'die' || x.seat !== seat));
    return false;
  };
  const sharedShown = st.family === 'roles' && st.shared ? st.shared.filter((sv) => doneSteps.some((x) => x.kind === 'role' && x.prop === sv.prop)) : [];
  const tumbling = phase === 'tumble';

  return (
    <div
      role="dialog"
      aria-label="Dice roll"
      data-id-roll="1"
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-6 bg-black/60 backdrop-blur-[2px]"
      onClick={() => S.animSkip && finish()}
    >
      <div className="relative" style={{ width: size, height: size }}>
        <motion.div
          key={`${rollId}-${idx}`}
          className="absolute inset-0"
          initial={{ y: -size * 0.9, rotate: -260, scale: 0.6, opacity: 0 }}
          animate={{ y: [-size * 0.9, 0, -size * 0.18, 0, -size * 0.06, 0], rotate: [-260, 0, 200, 420, 560, 720], scale: [0.6, 1, 1, 1, 1, 1], opacity: 1 }}
          transition={{ duration: Math.max(0.2, (S.animTumbleMs * k) / 1000), ease: 'easeOut' }}
        >
          <DieOutline sides={sides} size={size} polygon={S.animPolygon} />
          <motion.div
            className="absolute flex items-center justify-center"
            style={{ inset: size * 0.2 }}
            animate={phase === 'hold' ? { scale: [1, 1.12, 1] } : { scale: 1 }}
            transition={{ duration: 0.35 }}
          >
            <div className="w-full h-full">{faceOf(step, shown, size * 0.6)}</div>
          </motion.div>
        </motion.div>
      </div>

      {st.family === 'roles' && S.animSeats && (
        <div className="min-h-[28px] flex items-center">{sharedShown.length > 0 && <SharedValuesStrip values={sharedShown} size={28} />}</div>
      )}

      {S.animSeats && (
        <div className="flex items-center gap-3">
          {state.players.map((p, seat) => {
            const you = tumbling || phase === 'hold' ? step.seat === seat : false;
            const isDealerShown = dealerDone && st.dealer === seat;
            return (
              <div
                key={p.id}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 border transition-colors ${you ? 'bg-[#17452F] border-[#E6B44C]' : 'bg-[#0C2A1D]/85 border-white/10'}`}
                style={{ minWidth: 150 }}
              >
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${getSeatColor(p.seatIndex).swatchClass}`} aria-hidden="true" />
                {p.isBot && <Bot className="w-3.5 h-3.5 text-[#C48A3F] shrink-0" />}
                <span className="text-xs font-semibold text-[#F5F0E1] truncate flex-1 min-w-0">{p.name}</span>
                <span className="inline-block" style={{ width: 26, height: 26 }}>
                  {revealed(seat) ? <IdentityBadge identity={st.players[seat]} size={26} dealerChip /> : isDealerShown ? <IdentityBadge identity={{ parts: [], dealer: true }} size={26} /> : null}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {phase === 'end' && !S.animAuto && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            finish();
          }}
          className="w-14 h-14 rounded-full bg-[#C82828] hover:bg-[#DB3A3A] border border-white/30 flex items-center justify-center shadow-lg"
          aria-label="Start the round"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <polygon points="6,3 21,12 6,21" fill="#F5F0E1" />
          </svg>
        </button>
      )}

      {S.animSkip && (
        <span className="absolute bottom-4 right-4 text-[#F5F0E1]/70" aria-hidden="true" title="Click or press Space to skip">
          <SkipForward className="w-6 h-6" />
        </span>
      )}
    </div>
  );
}
