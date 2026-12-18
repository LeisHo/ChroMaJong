/** Built-in game rules that do not depend on the tiles of a deck (read only). Shown in the lobby and the Set Sketcher. */
export const GAME_RULES: string[] = [
  `Any player may claim a discard that completes the winning hand, whatever the set type.`,
  `Pure triples: any player may claim. Other sets: next player only, unless a set row or type says otherwise.`,
  `Only sets of 3 are claimed from a discard. 4-tile sets follow their own set type.`,
  `A 2-tile group is always an identical pair. A pair is only completed by the winning tile.`,
  `Pairs are ignored by set-level rules but count for whole-hand conditions.`,
  `Winning on a claimed discard: the discarder pays. Self-draw: the other players split the payment.`,
  `Hand types stack unless their rules contradict. Set-kind tiers (1-match, 2-match, triples, quads) never stack with each other.`,
  `An "Any" hand type replaces "All" ones. "w/o Special Tiles" replaces "+ Special Tiles". A type switched off is ignored.`,
  `A hand dealt complete wins at once for the max points.`,
  `Locking in: no meld claims, only a winning draw ends it.`,
  `A claimed or drawn 4th tile follows the 4-tile set type: draw a replacement if it says so.`,
  `Points are whole numbers. Totals are clamped to Max points allowable.`,
];

export function GameRulesList({ className = 'text-[11px]' }: { className?: string }) {
  return (
    <ul className={`list-disc pl-5 space-y-1 text-[#BCD6C6] ${className}`}>
      {GAME_RULES.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  );
}
