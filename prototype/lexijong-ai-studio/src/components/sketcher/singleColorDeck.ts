import { whenSyncSettled } from './githubSync.ts';

/**
 * One-time deck (Leis, 12-25 EST, test only, NOT the main game): "Cantonese - STUDY (single color)" = a copy of STUDY in which every set is one color.
 * It carries config.noMix = ['color'] (the setting behind the DECK EDIT "no mixing" checkbox, shared/deckConfig.ts) and leaves out what single-color sets can never make:
 *  - the P0 set ("All Different": every property different), the SP0 hand types (SP0 / S, SP0 - S) and the Specials set (4 different specials),
 *    together with their scoring lines and claim rules (found by their settings: a slot whose color must differ, or a set kind that is only set_0same, or the Specials row).
 * Everything else is copied as it is (tiles, points, descriptions, settings, on/off). Odds and examples are NOT copied (they live in the results saves, by deck id),
 * so the new deck shows nothing out of date and is simply asked to calculate. STUDY and every other deck are untouched. Runs once; the flag is a synced save.
 */
export const SINGLE_COLOR_DECK_ID = 'deck_j965e8ahq7d_singlecolor';
const STUDY_ID = 'deck_j965e8ahq7d';
const FLAG = 'chromajong.seeded.singlecolordeck.20261225';
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';

interface Slot { kinds?: string[]; props?: Record<string, { rel?: string }>; size?: number }
const needsMixed = (slots: Slot[] | undefined): boolean =>
  !!slots && slots.some((s) => (s.kinds?.length ?? 0) > 0 && s.kinds!.every((k) => k === 'set_0same') && (s.size ?? 3) >= 3 || (s.size ?? 3) >= 3 && s.props?.color?.rel === 'diff');

/** The specials set row: its tiles are four specials of different colors. */
const mixedRow = (r: { tiles?: Array<{ key: string }> }): boolean => {
  const colors = new Set((r.tiles ?? []).map((t) => t.key.split('_')[0]));
  return (r.tiles?.length ?? 0) >= 3 && colors.size > 1;
};

type Any = Record<string, any>;
export function makeSingleColorDeck(study: { id: string; name?: string; workspace: Any }): Any {
  const ws = structuredClone(study.workspace) as Any;
  const dropRows = new Set<string>((ws.rows ?? []).filter((r: Any) => r.kind === 'set' && mixedRow(r)).map((r: Any) => r.id));
  const dropCons = new Set<string>((ws.constructors ?? []).filter((c: Any) => needsMixed(c.spec?.slots)).map((c: Any) => c.id));
  ws.rows = (ws.rows ?? []).filter((r: Any) => !dropRows.has(r.id));
  ws.constructors = (ws.constructors ?? []).filter((c: Any) => !dropCons.has(c.id));
  const sc = ws.scoring ?? {};
  const keepId = (id: string): boolean => ![...dropRows].some((r) => id === `row:${r}` || id === `claim:${r}`) && ![...dropCons].some((c) => id === `con:${c}` || id === `hcon:${c}` || id === `claim:con:${c}`);
  for (const k of ['customSetRules', 'customHandRules', 'claimRules']) if (Array.isArray(sc[k])) sc[k] = sc[k].filter((x: Any) => keepId(String(x.id)));
  const fitsSingleColor = (ex: string[][]): boolean => ex.every((g) => g.length < 3 || new Set(g.map((t) => t.split('_')[0])).size === 1);
  for (const c of ws.constructors as Any[]) {
    if (c.savedExamples) delete c.savedExamples;
    if (Array.isArray(c.manual)) c.manual = c.manual.filter(fitsSingleColor);
  }
  ws.config = { ...(ws.config ?? {}), noMix: ['color'] }; // the saved setting behind the DECK EDIT checkbox (shared/deckConfig.ts)
  return { ...structuredClone({ ...study, workspace: undefined }), id: SINGLE_COLOR_DECK_ID, name: 'Cantonese - STUDY (single color)', workspace: ws };
}

export function seedSingleColorDeck(): void {
  void (async () => {
    try {
      if (localStorage.getItem(FLAG)) return;
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(FLAG)) return;
      const raw = localStorage.getItem(VARIANTS_KEY);
      if (!raw) return;
      const st = JSON.parse(raw) as { variants?: Any[]; activeId?: string };
      if (!Array.isArray(st.variants)) return;
      if (st.variants.some((v) => v.id === SINGLE_COLOR_DECK_ID)) { localStorage.setItem(FLAG, '1'); return; }
      const study = st.variants.find((v) => v.id === STUDY_ID);
      if (!study?.workspace) return; // STUDY not there (yet): try next start
      const deck = makeSingleColorDeck(study as { id: string; workspace: Any });
      localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants: [...st.variants, deck] })); // STUDY stays the open/main deck (activeId unchanged)
      localStorage.setItem(FLAG, '1');
      window.location.reload();
    } catch {
      /* tried again next start */
    }
  })();
}
