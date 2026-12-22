import { buildTypes, type DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import type { DeckSpec } from '../../../shared/mauveProbability.ts';
import type { Workspace } from './sketcherStore.ts';
import { calcKey, exportDeckEntries, getGenExamples, getLastResult, getCachedResult, importDeckEntries } from './resultCache.ts';
import { getTileLook } from './tileLook.ts';
import { GAME_RULES_TEXT_KEY } from './GameRulesText.tsx';

/**
 * One deck as one file: the whole workspace (tiles, properties, rules, points, descriptions, set and hand types), every saved result
 * (odds, even out-of-date ones, with their examples) and a readable dictionary of the examples of each type, tiles written out in words.
 */
export const DECK_FILE_KIND = 'chromajong-deck';

export function buildDeckFile(a: { name: string; workspace: Workspace; config: DeckConfig; scoring: DeckScoring; deck: DeckSpec; allDiff: boolean; dealSize: number }): Record<string, unknown> {
  const { workspace: ws, config, scoring, deck, allDiff, dealSize } = a;
  const label = new Map(buildTypes(config).map((t) => [t.key, t.label]));
  const words = (ex: string[][]) => ex.map((g) => g.map((k) => label.get(k) ?? k));
  const studies = ws.constructors ?? [];
  const keyed = studies.map((c) => ({ id: c.id, specJson: calcKey(c.spec, deck, allDiff, dealSize, config, scoring) }));
  const entries = exportDeckEntries(keyed);
  const dictionary = studies.map((c, i) => {
    const cur = getCachedResult(keyed[i].specJson);
    const last = getLastResult(c.id);
    const r = cur?.result ?? last?.result;
    const sameAsCurrent = Boolean(cur);
    const sig = (ex: string[][]) => ex.map((g) => [...g].sort().join('.')).sort().join('|');
    const seen = new Set<string>();
    const examples: Array<{ source: string; hand: string[][] }> = [];
    const add = (list: string[][][] | undefined, source: string) => {
      for (const ex of list ?? []) {
        if (seen.has(sig(ex))) continue;
        seen.add(sig(ex));
        examples.push({ source, hand: words(ex) });
      }
    };
    add(r?.examples as string[][][] | undefined, 'calculated');
    add(getGenExamples(c.id), 'generated');
    add(c.manual, 'made by hand');
    const saved = (c as unknown as { savedExamples?: { examples?: string[][][] } }).savedExamples;
    add(saved?.examples, 'saved with the deck');
    return {
      name: c.name,
      kind: c.kind ?? (c.spec.numSets > 1 ? 'hand' : 'set'),
      points: c.points,
      on: !c.off,
      publicDescription: c.description ?? '',
      usersDescription: (c as unknown as { userDescription?: string }).userDescription ?? '',
      odds: r
        ? { probability: r.p, oneIn: r.p > 0 ? Math.round(1 / r.p) : null, status: sameAsCurrent ? 'current' : 'out of date (calculated for an earlier version of the deck or rules)' }
        : { status: 'not calculated' },
      examples,
    };
  });
  // The sets and hands built by hand (rows): name, both descriptions and the tiles in words.
  const rowsOut = (ws.rows ?? []).map((r) => {
    const x = r as unknown as { name: string; kind?: string; description?: string; userDescription?: string; points?: number; tiles: Array<{ key: string; x?: number }> };
    return {
      name: x.name,
      kind: x.kind ?? 'hand',
      points: x.points,
      publicDescription: x.description ?? '',
      usersDescription: x.userDescription ?? '',
      tiles: (x.tiles ?? []).map((t) => label.get(t.key) ?? t.key),
    };
  });
  let generalNotes = '';
  try {
    generalNotes = JSON.parse(localStorage.getItem(GAME_RULES_TEXT_KEY) ?? '""') as string;
  } catch {
    /* none */
  }
  return {
    kind: DECK_FILE_KIND,
    version: 1,
    exportedAt: new Date().toISOString(),
    name: a.name,
    readme: 'A ChroMaJong deck. "workspace" is the deck itself, "results" the saved calculations (odds and examples), "dictionary" lists every set and hand type with its examples in words. Import it with the Import button of the Set Sketcher: it is added as a new deck and nothing else changes.',
    dictionary,
    setsAndHandsBuiltByHand: rowsOut,
    tiles: buildTypes(config).map((t) => ({ key: t.key, label: t.label })),
    workspace: ws,
    results: entries,
    generalNotes,
    tileLook: getTileLook(),
  };
}

/** Reads a deck file: the workspace and the results to add. Returns null when the text is not a deck file. */
export function readDeckFile(text: string): { name: string; workspace: Workspace; results: Record<string, { t: number; sig?: string; r: string }> } | null {
  try {
    const v = JSON.parse(text) as { kind?: string; name?: string; workspace?: Workspace; results?: Record<string, { t: number; sig?: string; r: string }> };
    if (v.kind !== DECK_FILE_KIND || !v.workspace || !Array.isArray(v.workspace.rows)) return null;
    return { name: v.name ?? 'Imported deck', workspace: v.workspace, results: v.results ?? {} };
  } catch {
    return null;
  }
}
export { importDeckEntries };
