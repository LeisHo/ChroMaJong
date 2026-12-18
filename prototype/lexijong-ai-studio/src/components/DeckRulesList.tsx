import { X } from 'lucide-react';
import { MAUVE_SCORING, SET_RULES } from '../../shared/mauveEngine.ts';
import type { DeckGameDef } from '../../shared/deckGame.ts';
import { GameRulesList } from './GameRulesList.tsx';

const KINDS = ['pure_triple', 'set_2same', 'set_1same', 'set_0same'] as const;

function Row({ name, pts }: { name: string; pts?: number }) {
  return (
    <div className="flex justify-between gap-3 text-xs text-[#D0E4D8]">
      <span>{name}</span>
      {pts !== undefined && <span className="text-[#C48A3F] tabular-nums font-mono">+{pts}</span>}
    </div>
  );
}

/** Set types and hand types of the selected deck (or the built-in game) with their points. */
export function DeckRulesList({ deck }: { deck: DeckGameDef | null; allDifferentCountsPoints?: boolean }) {
  const S = deck?.scoring;
  const sets = S ? S.customSetRules.filter((r) => r.points) : [];
  const hands = S ? (S.customHandRules ?? []).filter((r) => r.points) : [];
  return (
    <div className="mt-6 pt-5 border-t border-white/10 space-y-5">
      <div className="space-y-1.5">
        <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Set types</div>
        {deck ? (
          <>
            {KINDS.filter((k) => (S?.setBasePoints[k] ?? 0) > 0).map((k) => (
              <Row key={k} name={SET_RULES[k].label} pts={S?.setBasePoints[k]} />
            ))}
            {sets.map((r) => (
              <Row key={r.id} name={r.name || 'Set'} pts={r.points} />
            ))}
            {sets.length === 0 && !KINDS.some((k) => (S?.setBasePoints[k] ?? 0) > 0) && <Row name="No points per set" />}
          </>
        ) : (
          KINDS.filter((k) => k !== 'set_0same').map((k) => <Row key={k} name={SET_RULES[k].label} />)
        )}
      </div>
      <div className="space-y-1.5">
        <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Hand types</div>
        {deck ? (
          hands.length ? hands.map((r) => <Row key={r.id} name={r.name || 'Hand'} pts={r.points} />) : <Row name="None" />
        ) : (
          <Row name="Built-in hand bonuses" />
        )}
      </div>
      <div className="space-y-1.5">
        <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Bonuses</div>
        <Row name="Concealed" pts={S?.concealed ?? MAUVE_SCORING.concealed} />
        <Row name="Self-draw" pts={S?.selfDraw ?? MAUVE_SCORING.selfDraw} />
        <Row name="Locked win" pts={S?.lockedWin ?? MAUVE_SCORING.lockedWin} />
      </div>
    </div>
  );
}

/** "How to play" panel opened from the startup page. */
export function HowToPlayModal({ open, onClose, deck }: { open: boolean; onClose: () => void; deck: DeckGameDef | null }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#0C2A1D] border border-white/15 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="text-xl font-semibold text-[#F5F0E1]">How to play</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#BCD6C6] hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-5 text-sm text-[#DCEBE2] max-h-[78vh] overflow-y-auto leading-relaxed">
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Goal</h3>
            <p className="text-[#BCD6C6]">Build a full hand of sets (and a pair, if the deck uses one) and reach the minimum points. Each turn you draw a tile, then discard one.</p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Sets</h3>
            <p className="text-[#BCD6C6]">A set of 3 tiles: for each property, all three tiles are the same or all different. Three identical tiles are a Pure Triple. Other sets depend on how many properties match.</p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Claiming</h3>
            <p className="text-[#BCD6C6]">When someone discards, you may claim it to finish a set. Claim rules are in the list below.</p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Rules</h3>
            <GameRulesList className="text-xs" />
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Scoring{deck ? `: ${deck.name}` : ''}</h3>
            <DeckRulesList deck={deck} />
          </div>
        </div>
      </div>
    </div>
  );
}
