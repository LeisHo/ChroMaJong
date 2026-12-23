import { replaceListOnPurpose, whenSyncSettled } from './githubSync.ts';

/**
 * One-time restore (2026-12-23): the four decks lost on 12-23 at 3:49-3:53 AM EST (Classic, Cantonese, Cantonese - STUDY, Cantonese - STUDY copy) go back
 * into the deck list under their own ids, exactly as saved at 3:53 AM (project files: saves/all-saves-plain-2026-12-23-0353AM-last-good.json). A deck of the same id
 * that is already there is left alone, nothing else is touched (tile looks, dev panel, results stay as they are), and the untouched starter "Deck 1" is removed.
 * The old delete marks (key ...deleted.v1) are not used any more (the marks now live in ...deleted.v2), so the restored decks are not taken for deleted.
 * Runs once per account: the flag is a synced save.
 */
const FLAG = 'chromajong.seeded.restore.lostdecks.20261223';
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
interface Deck { id: string; name?: string }
interface Store { activeId?: string; variants: Deck[] }

export function restoreLostDecks(): void {
  void (async () => {
    try {
      if (localStorage.getItem(FLAG)) return;
      // Wait for the first check with GitHub: the saves (and this flag) may only arrive with it. If it fails, try next start.
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(FLAG)) return;
      const r = await fetch('/devpanel/restore-decks-20261223.json', { cache: 'no-store' });
      if (!r.ok) return;
      const seed = (await r.json()) as Store;
      if (!seed || !Array.isArray(seed.variants) || seed.variants.length === 0) return;
      let st: Store = { variants: [] };
      try {
        const raw = localStorage.getItem(VARIANTS_KEY);
        if (raw) st = JSON.parse(raw) as Store;
      } catch {
        /* an unreadable list: the restored decks are written fresh */
      }
      if (!Array.isArray(st.variants)) st = { ...st, variants: [] };
      const have = new Set(st.variants.map((v) => v.id));
      const back = seed.variants.filter((v) => !have.has(v.id));
      if (back.length === 0 && !st.variants.some((v) => v.name === 'Deck 1')) {
        localStorage.setItem(FLAG, '1');
        return;
      }
      const kept = st.variants.filter((v) => v.name !== 'Deck 1');
      const variants = [...kept, ...back];
      const activeId = variants.some((v) => v.id === st.activeId) ? st.activeId : variants.some((v) => v.id === seed.activeId) ? seed.activeId : variants[0].id;
      replaceListOnPurpose(VARIANTS_KEY, JSON.stringify({ ...st, variants, activeId }), st.variants.filter((v) => v.name === 'Deck 1').map((v) => v.id));
      localStorage.setItem(FLAG, '1');
      // The deck list on screen is the old one: show the restored decks.
      window.location.reload();
    } catch {
      /* tried again next start */
    }
  })();
}
