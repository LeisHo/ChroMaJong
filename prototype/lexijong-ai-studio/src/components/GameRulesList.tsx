import { useState } from 'react';
import { MAUVE_SCORING } from '../../shared/mauveScoring.ts';
import { useDevValues } from '../devpanel/devSettings.ts';
import { setRulesList, useRulesList, type RuleItem } from '../devpanel/rulesList.ts';
/** Built-in game rules that do not depend on the tiles of a deck (read only). Shown in the lobby and the Set Sketcher. */
export const GAME_RULES: string[] = [
  `Any player may claim a discard that completes the winning hand, whatever the set type.`,
  `Triples: any player may claim. Other sets: next player only, unless a set row or type says otherwise.`,
  `Only sets of 3 are claimed from a discard. 4-tile sets follow their own set type.`,
  `A 2-tile group is always an identical pair. A pair is only completed by the winning tile.`,
  `Pairs are ignored by set-level rules but count for whole-hand conditions.`,
  `Winning on a claimed discard: the discarder pays. Self-draw: the other players split the payment.`,
  `Hand types stack unless their rules contradict. Set-kind tiers (1-match, 2-match, triples, quads) never stack with each other.`,
  `An "Any" hand type replaces "All" ones. "w/o Special Tiles" replaces "+ Special Tiles". A type switched off is ignored.`,
  `A hand dealt complete wins at once and pays {dealt} points, whatever it holds.`,
  `Locking in: no set claims, and the hand cannot change. A locked hand may still make or claim a quad (drawn 4th tile, 4th tile on an exposed Triple, or a discard) if its winning tiles stay the same. It keeps the quad points and draws a replacement tile.`,
  `Lock within your first few draws (3 by default, the lock turn's draw counts) and winning earns an extra bonus point.`,
  `A claimed or drawn 4th tile follows the 4-tile set type: draw a replacement if it says so.`,
  `Points are whole numbers. Totals are clamped to Max points allowable.`,
];

/** `dealtWin`: the deck's points for a hand dealt complete (not set = the default). */
export function GameRulesList({ className = 'text-[11px]', dealtWin }: { className?: string; dealtWin?: number }) {
  const dev = useDevValues();
  const custom = useRulesList();
  const [dragId, setDragId] = useState<string | null>(null);
  const editing = typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode') && dev.chkUiTextEdit === true;
  const base: RuleItem[] = GAME_RULES.map((_, i) => ({ id: 'b' + i }));
  // A saved list is shown as saved (display only).
  const items: RuleItem[] = custom ? custom.filter((c) => !c.id.startsWith('b') || GAME_RULES[Number(c.id.slice(1))] !== undefined) : base;
  const textOf = (it: RuleItem) => (it.id.startsWith('b') ? GAME_RULES[Number(it.id.slice(1))].replace('{dealt}', String(dealtWin ?? MAUVE_SCORING.dealtWinDefault)) : it.text ?? '');
  const commit = (l: RuleItem[]) => setRulesList(l);
  const move = (from: string, to: string) => {
    if (from === to) return;
    const l = items.filter((x) => x.id !== from);
    const at = l.findIndex((x) => x.id === to);
    const moved = items.find((x) => x.id === from);
    if (!moved) return;
    l.splice(at < 0 ? l.length : at, 0, moved);
    commit(l);
  };
  return (
    <div>
      <ul className={`list-disc pl-5 space-y-1 text-[#BCD6C6] ${className}`}>
        {items.map((it) => (
          <li
            key={it.id}
            draggable={editing}
            onDragStart={() => setDragId(it.id)}
            onDragOver={(e) => editing && e.preventDefault()}
            onDrop={() => dragId && move(dragId, it.id)}
            onDragEnd={() => setDragId(null)}
            className={editing ? 'cursor-grab outline outline-1 outline-dashed outline-[#C48A3F]/50 rounded px-1' : ''}
          >
            {editing && !it.id.startsWith('b') ? (
              <input
                data-no-apptext
                value={it.text ?? ''}
                onChange={(e) => commit(items.map((x) => (x.id === it.id ? { ...x, text: e.target.value } : x)))}
                className="w-[85%] rounded bg-black/30 border border-white/15 px-1.5 py-0.5 text-[#F5F0E1]"
              />
            ) : (
              textOf(it)
            )}
            {editing && (
              <button data-no-apptext type="button" onClick={() => commit(items.filter((x) => x.id !== it.id))} className="ml-2 text-[#C82828] font-bold" title="Delete this line">
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <button
          data-no-apptext
          type="button"
          onClick={() => commit([...items, { id: 'n' + Date.now().toString(36), text: 'New rule' }])}
          className="mt-2 px-2.5 py-1 rounded-lg bg-[#C48A3F] text-[#17211E] text-xs font-bold"
        >
          Add rule
        </button>
      )}
    </div>
  );
}
