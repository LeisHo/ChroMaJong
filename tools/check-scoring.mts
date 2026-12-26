/**
 * Does the game accept and pay every hand type the way the sketcher says? Reads a DECODED saves bundle (tools/decode-saves.mjs) and, for each deck,
 * plays every saved example of every switched-on hand type through the real win check.
 * Usage: bun tools/check-scoring.mts <decoded.json> [deck name part]
 * Reported: examples the win check refuses, types no example of which is paid under their own name, types whose points never pay,
 * and types that have points but no whole-hand conditions and ordinary groups (they pay on nearly any hand).
 */
import fs from 'node:fs';
const R = new URL('../prototype/lexijong-ai-studio/', import.meta.url).pathname;
const keys = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).keys as Record<string, string>;
const store = new Map(Object.entries(keys));
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i], get length() { return store.size; } };
const G = await import(R + 'shared/deckGame.ts');
const P = await import(R + 'shared/mauveProbability.ts');
const D = await import(R + 'src/deckPlay.ts');
const C = await import(R + 'src/components/sketcher/resultCache.ts');
let bad = 0;
for (const d of D.loadPlayableDecks()) {
  if (process.argv[3] && !d.name.toLowerCase().includes(process.argv[3].toLowerCase())) continue;
  G.setDeckGame(d);
  console.log(`\n${d.name} (minimum ${d.scoring.minWinPoints}, max ${d.scoring.maxPoints || 'none'})`);
  for (const st of d.studies ?? []) {
    if (st.kind !== 'hand' || st.off || !st.points || st.spec.hand?.jackpot) continue;
    const h = st.spec.hand;
    const slots = st.spec.uniform ? [st.spec.slots[0]] : st.spec.slots.slice(0, st.spec.numSets);
    const sets = slots.filter((s: any) => P.slotSize(s) >= 3);
    const plain = sets.length > 0 && sets.every((s: any) => s.kinds.length >= 3 && !(s.sharedCounts?.length) && Object.values(s.props).every((p: any) => p.rel === 'any' && !p.values.length));
    const free = plain && Object.values(h.props).every((m) => m === 'any') && !h.family && !h.rainbow && !h.allSpecials && !h.allSpecialsOwn && !h.matchTypes && !h.matchValues && !h.noRepeats && !h.distinctSets && !h.repeatSets && !h.pureMin && !h.specialTriplesMin && !P.sharedNeed(h);
    if (free) { bad++; console.log(`  !! ${st.name}: ${st.points} points with no rules, so nearly any hand gets them`); }
    const ex = new Map<string, string[][]>();
    const saved = C.getCachedResult(C.calcKey(st.spec, d.deck, d.allDiff, d.dealSize, d.cfg, d.scoring))?.result?.examples ?? [];
    for (const e of [...(st.manual ?? []), ...saved, ...C.getGenExamples(st.id), ...(st.savedExamples?.examples ?? [])]) if (P.isCompleteHand(st.spec, e) && P.handFitsType(st.spec, e)) ex.set(JSON.stringify(e), e);
    let refused = 0, paid = 0;
    const instead = new Map<string, number>();
    for (const e of ex.values()) {
      const quads = e.filter((g) => g.length === 4);
      const w = G.deckEvaluate(e.filter((g) => g.length !== 4).flat(), { selfDraw: true, concealed: true, exposed: quads, ignoreMin: true });
      if (!w) refused++;
      else if (w.lines.some((l: any) => l.label === st.name)) paid++;
      else for (const l of w.lines) if (!['Concealed', 'Self-draw', 'Win'].includes(l.label)) instead.set(l.label, (instead.get(l.label) ?? 0) + 1);
    }
    if (refused) { bad++; console.log(`  !! ${st.name}: the game refuses ${refused} of ${ex.size} examples`); }
    if (ex.size && !paid && refused < ex.size) { bad++; console.log(`  -- ${st.name} (${st.points}): none of its ${ex.size} examples pay it; they pay ${[...instead].sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]).join(', ')}`); }
  }
}
console.log(bad ? `\n${bad} notes` : '\nAll fine');
