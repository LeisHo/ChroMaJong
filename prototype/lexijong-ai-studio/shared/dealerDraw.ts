/**
 * The first dealer of a game is drawn: one tile per player lies face down, all different specials, one of them the Clover. Everyone takes one,
 * and whoever has the Clover deals. People take theirs first, in any order: the first to reach for a tile gets it. The AI players choose among
 * what is left. Only this file and whoever turns the tiles over at the end look at `hidden`; a choice is made from `by` alone.
 */
export interface DealerDraw {
  /** The special under each place. */
  hidden: string[];
  /** Which player took the tile of each place, or null while it is free. */
  by: Array<number | null>;
  bots: boolean[];
  clover: string;
}

const shuffled = <T>(list: T[], rng: () => number): T[] => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

/** `bots`: per player whether it is an AI player. Null when the deck has no Clover or fewer different specials than there are players. */
export function newDealerDraw(bots: boolean[], specials: string[], clover = 'clover', rng: () => number = Math.random): DealerDraw | null {
  const others = [...new Set(specials)].filter((x) => x !== clover);
  if (!specials.includes(clover) || bots.length < 2 || others.length < bots.length - 1) return null;
  return { hidden: shuffled([clover, ...shuffled(others, rng).slice(0, bots.length - 1)], rng), by: bots.map(() => null), bots, clover };
}
/** The players who may take a tile now: all people who have none yet, and only after them the AI players. */
export function mayDraw(d: DealerDraw): number[] {
  const left = d.bots.map((_b, i) => i).filter((i) => !d.by.includes(i)), people = left.filter((i) => !d.bots[i]);
  return people.length ? people : left;
}
/** A player takes the tile of a place. The same draw comes back when that is not possible: taken already, not their turn, or they have one. */
export function takeDealerTile(d: DealerDraw, player: number, place: number): DealerDraw {
  if (d.by[place] !== null || !mayDraw(d).includes(player)) return d;
  return { ...d, by: d.by.map((x, i) => (i === place ? player : x)) };
}
/** The next AI player takes one of the free tiles, blindly. Nothing happens while a person still has to choose. */
export function botDraws(d: DealerDraw, rng: () => number = Math.random): DealerDraw {
  const bot = mayDraw(d).find((i) => d.bots[i]), free = d.by.map((x, i) => (x === null ? i : -1)).filter((i) => i >= 0);
  return bot === undefined ? d : takeDealerTile(d, bot, free[Math.floor(rng() * free.length)]);
}
/** Who has the Clover, once everyone has a tile. */
export function drawnDealer(d: DealerDraw): number | null {
  return d.by.includes(null) ? null : d.by[d.hidden.indexOf(d.clover)];
}
