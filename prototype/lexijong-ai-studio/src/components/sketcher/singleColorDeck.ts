import { whenSyncSettled } from './githubSync.ts';
import { getGenExamples, putGenExamples } from './resultCache.ts';

/**
 * One-time deck (Leis, 12-25/26 EST, a test, NOT the main game): "Cantonese - STUDY (single color)" = a copy of STUDY in which every set is one color,
 * except the two Leis keeps: the all-different set (P0) and the Specials set (4 different specials).
 *  - config.noMix = ['color'] (the "No mixing of colors" box of DECK EDIT) and config.noMixAllow = ['p0', 'specials'] (the two exceptions, see shared/deckConfig.ts).
 *  - SP0 hand types ("every set is P0, the pair left out"): "SP0 / S" (specials allowed) pays 2 and is switched on, "SP0 - S" (no specials) pays 3.
 *  - Every set type, hand type and set row of the copy has its own id (STUDY's id + "_sc") so nothing it does to examples, results or notes can reach STUDY.
 *  - Examples: public/devpanel/single-color-examples.json holds the examples already saved anywhere in the project that still fit this deck's rules
 *    for their type (checked with the deck's own rules, and not also paid by a higher or rarer type); they join each type's own example list.
 * Odds are not copied (the old numbers don't hold here): Recalculate gives them.
 * Runs once for a deck that is not there yet (not again if Leis removed it) and once more for a deck made by the first version (the previous seed),
 * which had left P0, SP0 and the Specials set out: those come back, Leis's own edits stay.
 */
export const SINGLE_COLOR_DECK_ID = 'deck_j965e8ahq7d_singlecolor';
const STUDY_ID = 'deck_j965e8ahq7d';
const SUF = '_sc';
const FLAG_V1 = 'chromajong.seeded.singlecolordeck.20261225';
const FLAG = 'chromajong.seeded.singlecolordeck.20261226b';
const FLAG_EX = 'chromajong.seeded.singlecolordeck.examples.20261226';
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
const SP0_ALLOWED = 'c_ucp8x78ki05'; // STUDY's "SP0 / S"
const SP0_NONE = 'c_rgfk0rokecx'; // STUDY's "SP0 - S"
const ALLOWED_POINTS = 2;
const NONE_POINTS = 3;

type Any = Record<string, any>;

/** Every id of a row / type gets the suffix (also inside `row:`, `hcon:`, `claim:con:` ... lines of the scoring). Ids that already have it are left alone. */
function withOwnIds(ws: Any): Any {
  const ids = [...(ws.rows ?? []).map((r: Any) => r.id), ...(ws.constructors ?? []).map((c: Any) => c.id)].filter((id: string) => typeof id === 'string' && !id.endsWith(SUF));
  let text = JSON.stringify(ws);
  for (const id of ids) text = text.replace(new RegExp(`\\b${id}\\b`, 'g'), id + SUF);
  return JSON.parse(text) as Any;
}

/** The copy of STUDY this deck starts from (own ids, options set, SP0 types as Leis asked). */
function baseFrom(study: { workspace: Any }): Any {
  const ws = withOwnIds(structuredClone(study.workspace) as Any);
  ws.config = { ...(ws.config ?? {}), noMix: ['color'], noMixAllow: ['p0', 'specials'] };
  const cons: Any[] = ws.constructors ?? [];
  const sc: Any = (ws.scoring ??= {});
  sc.customHandRules ??= [];
  const set = (baseId: string, points: number, on: boolean): void => {
    const id = baseId + SUF;
    const c = cons.find((x) => x.id === id);
    if (!c) return;
    c.points = points;
    if (on) delete c.off;
    const rule = { id: `hcon:${id}`, name: c.name, points, slots: c.spec.uniform ? Array.from({ length: c.spec.numSets }, () => c.spec.slots[0]) : c.spec.slots.slice(0, c.spec.numSets), conId: id, hand: c.spec.hand };
    const at = sc.customHandRules.findIndex((r: Any) => r.id === rule.id);
    if (at >= 0) sc.customHandRules[at] = { ...sc.customHandRules[at], points };
    else if (on) sc.customHandRules.push(rule);
  };
  set(SP0_ALLOWED, ALLOWED_POINTS, true);
  set(SP0_NONE, NONE_POINTS, false);
  delete ws.savedExamples;
  return ws;
}

export function makeSingleColorDeck(study: { id: string; name?: string; workspace: Any }): Any {
  return { id: SINGLE_COLOR_DECK_ID, name: 'Cantonese - STUDY (single color)', workspace: baseFrom(study) };
}

/** An existing copy (made by the first version, or by Leis's edits since): put back what was left out, keep everything else. */
export function upgradeSingleColorDeck(deck: Any, study: { workspace: Any }): Any {
  const base = baseFrom(study);
  const mine = withOwnIds(structuredClone(deck.workspace) as Any);
  const rows: Any[] = (mine.rows ??= []);
  const cons: Any[] = (mine.constructors ??= []);
  const sc: Any = (mine.scoring ??= {});
  const addedRows: string[] = [];
  const addedCons: string[] = [];
  base.rows.forEach((r: Any, i: number) => { if (!rows.some((x) => x.id === r.id) && rows.length < base.rows.length + 5) { rows.splice(Math.min(i, rows.length), 0, r); addedRows.push(r.id); } });
  base.constructors.forEach((c: Any, i: number) => { if (!cons.some((x) => x.id === c.id) && (c.id === 'c_j1nhr358o8j' + SUF || c.id === SP0_ALLOWED + SUF || c.id === SP0_NONE + SUF)) { cons.splice(Math.min(i, cons.length), 0, c); addedCons.push(c.id); } });
  const want = (list: string, id: string): void => {
    const b = (base.scoring?.[list] ?? []).find((x: Any) => x.id === id);
    sc[list] ??= [];
    if (b && !sc[list].some((x: Any) => x.id === id)) sc[list].push(b);
  };
  for (const r of addedRows) { want('customSetRules', `row:${r}`); want('claimRules', `claim:${r}`); }
  for (const c of addedCons) { want('customHandRules', `hcon:${c}`); want('claimRules', `claim:con:${c}`); want('customSetRules', `con:${c}`); }
  mine.config = { ...(mine.config ?? {}), noMix: mine.config?.noMix ?? ['color'], noMixAllow: mine.config?.noMixAllow ?? ['p0', 'specials'] };
  return { ...deck, workspace: mine };
}

/** Examples that fit (made offline, one list per type id of this deck) join each type's own list; nothing already there is removed. */
async function seedExamples(): Promise<boolean> {
  if (localStorage.getItem(FLAG_EX)) return true;
  const r = await fetch('/devpanel/single-color-examples.json', { cache: 'no-store' });
  if (!r.ok) return false;
  const byId = (await r.json()) as Record<string, string[][][]>;
  const sig = (ex: string[][]): string => ex.map((g) => [...g].sort().join('.')).sort().join('|');
  for (const [id, list] of Object.entries(byId)) {
    const have = getGenExamples(id);
    const seen = new Set(have.map(sig));
    const add = list.filter((x) => !seen.has(sig(x)));
    if (add.length) putGenExamples(id, [...have, ...add].slice(0, 50));
  }
  localStorage.setItem(FLAG_EX, '1');
  return true;
}

export function seedSingleColorDeck(): void {
  void (async () => {
    try {
      if (localStorage.getItem(FLAG) && localStorage.getItem(FLAG_EX)) return;
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(FLAG) && localStorage.getItem(FLAG_EX)) return;
      let changed = false;
      if (!localStorage.getItem(FLAG)) {
        const raw = localStorage.getItem(VARIANTS_KEY);
        if (!raw) return;
        const st = JSON.parse(raw) as { variants?: Any[]; activeId?: string };
        if (!Array.isArray(st.variants)) return;
        const study = st.variants.find((v) => v.id === STUDY_ID);
        if (!study?.workspace) return; // STUDY not there (yet): try next start
        const have = st.variants.find((v) => v.id === SINGLE_COLOR_DECK_ID);
        if (have) {
          localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants: st.variants.map((v) => (v.id === SINGLE_COLOR_DECK_ID ? upgradeSingleColorDeck(v, study as { workspace: Any }) : v)) }));
          changed = true;
        } else if (!localStorage.getItem(FLAG_V1)) {
          localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants: [...st.variants, makeSingleColorDeck(study as { id: string; workspace: Any })] })); // STUDY stays the open deck (activeId unchanged)
          changed = true;
        } // else: Leis removed the deck on purpose, it does not come back
        localStorage.setItem(FLAG, '1');
      }
      const hasDeck = (JSON.parse(localStorage.getItem(VARIANTS_KEY) ?? '{}') as { variants?: Any[] }).variants?.some((v) => v.id === SINGLE_COLOR_DECK_ID);
      if (hasDeck) await seedExamples().catch(() => false);
      else localStorage.setItem(FLAG_EX, '1');
      if (changed) window.location.reload();
    } catch {
      /* tried again next start */
    }
  })();
}
