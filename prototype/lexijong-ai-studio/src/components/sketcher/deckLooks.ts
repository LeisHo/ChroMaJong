import { showDeckLook, type TileLook } from './tileLook.ts';
import { loadPlayableDecks, resolveMainDeck } from '../../deckPlay.ts';
import { getDevValues } from '../../devpanel/devSettings.ts';
import { whenSyncSettled } from './githubSync.ts';
import { STUDY_DECK_ID } from './oneTimeFixes.ts';
import { readVariants, sleep } from './onePropertyDeck.ts';
import { YESTERDAY_TILE_LOOK } from './yesterdayTileLook.ts';
import { EXPANDED_DECK_ID, withExpandedLook } from './expandedDeck.ts';

/** Leis's visual-test deck: it keeps the look as it is today (the edits of 12-26 were meant for it only). */
const STYLE_TESTS_DECK_ID = 'deck_hxcmdg9pu6b';
const TODAY_STYLE_ID = 'look_1226_today';

/**
 * The tile look belongs to each deck (Leis, 12-26): workspace.tileLook inside the deck's entry in mauvejaune.sketcher.variants.v1.
 * A deck without one shows the picked tile style's look (so nothing changes) and gets its own with its first edit.
 */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
const STYLES_KEY = 'mauvejaune.tilestyles.v1';
const FLAG = 'chromajong.seeded.decklooks.20261226';
const RELOADS = 'chromajong.decklooks.reloads';

/** Pages other than Deck edit show the main deck's look (the same deck every page opens on). */
export function showMainDeckLook(): void {
  try {
    let id: string | null = null;
    try { id = resolveMainDeck(loadPlayableDecks(), getDevValues())?.id ?? null; } catch { /* none */ }
    const raw = localStorage.getItem(VARIANTS_KEY);
    const vs = (raw ? (JSON.parse(raw) as { variants?: Any[] }).variants : undefined) ?? [];
    const v = vs.find((x) => x.id === (id ?? STUDY_DECK_ID));
    showDeckLook(v?.workspace?.tileLook as TileLook | undefined);
  } catch {
    /* the picked style stays */
  }
}

function styleLook(): TileLook | undefined {
  try {
    const st = JSON.parse(localStorage.getItem(STYLES_KEY) ?? 'null') as { styles?: Any[]; activeId?: string } | null;
    return st?.styles?.find((x) => x.id === st.activeId)?.look ?? st?.styles?.[0]?.look;
  } catch {
    return undefined;
  }
}

/** Today's look stays available as a saved style (nothing is lost): added once, never overwritten. */
function keepTodayAsStyle(look: TileLook): void {
  try {
    const st = JSON.parse(localStorage.getItem(STYLES_KEY) ?? 'null') as { styles?: Any[]; activeId?: string } | null;
    if (!st?.styles || st.styles.some((x) => x.id === TODAY_STYLE_ID)) return;
    st.styles.push({ id: TODAY_STYLE_ID, name: 'Look of 12-26 (before each deck got its own)', base: 'b', look: structuredClone(look) });
    localStorage.setItem(STYLES_KEY, JSON.stringify(st));
  } catch {
    /* ignore */
  }
}
/**
 * One time: every deck that has no tile look of its own gets a copy of the look the picked style shows today, so nothing changes visually.
 * Only decks without a look are filled, a look that exists is never rewritten. The flag is set once a later start sees every deck with its look.
 */
export function seedDeckLooks(): void {
  void (async () => {
    try {
      if (localStorage.getItem(FLAG)) return;
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(FLAG)) return;
      await sleep(1500); // the other one-time deck seeds go first
      const st = readVariants();
      const look = styleLook();
      if (!st?.variants?.length || !look) return;
      const missing = st.variants.filter((v: Any) => v.workspace && !v.workspace.tileLook);
      if (!missing.length) { localStorage.setItem(FLAG, '1'); return; }
      // Deck Style Tests keeps today's look; COLOR EXPANDED gets yesterday's plus its three 3D tiles; every other deck gets yesterday's look (Leis, 12:04 PM UTC 12-26).
      const lookFor = (id: string): TileLook => {
        if (id === STYLE_TESTS_DECK_ID) return structuredClone(look);
        if (id === EXPANDED_DECK_ID) return withExpandedLook(structuredClone(YESTERDAY_TILE_LOOK)) as TileLook;
        return structuredClone(YESTERDAY_TILE_LOOK);
      };
      const variants = st.variants.map((v: Any) => (v.workspace && !v.workspace.tileLook ? { ...v, workspace: { ...v.workspace, tileLook: lookFor(v.id) } } : v));
      keepTodayAsStyle(look);
      localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants }));
      const back = readVariants();
      if (back?.variants?.some((v: Any) => v.workspace && !v.workspace.tileLook)) return; // not stored: next start
      const n = Number(sessionStorage.getItem(RELOADS) ?? 0);
      if (n >= 3) return;
      sessionStorage.setItem(RELOADS, String(n + 1));
      window.location.reload();
    } catch {
      /* tried again next start */
    }
  })();
}

const SCRIBBLE_FLAG = 'chromajong.seeded.noscribble.20261226';

/**
 * One time (Leis, 12-26): the Scribbles pattern is gone. Its one tile (the blue Scribbles special in Deck Style Tests) is taken out of that
 * deck once, after a backup; a later deletion or re-add by Leis is never touched again. Other copies that still hold a scribble tile keep it
 * (drawn as before, never a crash).
 */
export function removeScribbleTile(): void {
  void (async () => {
    try {
      if (localStorage.getItem(SCRIBBLE_FLAG)) return;
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(SCRIBBLE_FLAG)) return;
      await sleep(2500);
      const st = readVariants();
      if (!st?.variants?.length) return;
      const hit = (x: Any) => x?.symbol === 'scribble';
      const variants = st.variants.map((v: Any) => {
        if (v.id !== STYLE_TESTS_DECK_ID || !v.workspace) return v;
        const ws = v.workspace;
        const specials = (ws.config?.specials ?? []).filter((x: Any) => !hit(x));
        const display = (ws.display ?? []).filter((d: Any) => !/_scribble_/.test(String(d?.key)));
        if (specials.length === (ws.config?.specials ?? []).length && display.length === (ws.display ?? []).length) return v;
        return { ...v, workspace: { ...ws, config: { ...ws.config, specials }, display } };
      });
      localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants }));
      localStorage.setItem(SCRIBBLE_FLAG, '1');
    } catch {
      /* tried again next start */
    }
  })();
}

const RING_FLAG = 'chromajong.seeded.solidring.20261226';
/** The color decks that get the white border + thin tile-color line on Solid tiles (Leis 12-26; the setting is per deck, in Tile look). */
const SOLID_RING_DECKS = ['deck_j965e8ahq7d_reworked', 'deck_j965e8ahq7d_oneprop', 'deck_j965e8ahq7d_expanded', 'deck_u6tz1pej87y'];
/** One time: switch the Solid-tile border on in those decks. Only decks that have their own look and no choice made yet; a look Leis set by hand on the Solid fill is not touched (the rule steps aside for it). */
export function seedSolidRing(): void {
  void (async () => {
    try {
      if (localStorage.getItem(RING_FLAG)) return;
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(RING_FLAG)) return;
      await sleep(3000);
      const st = readVariants();
      if (!st?.variants?.length) return;
      if (st.variants.some((v: Any) => SOLID_RING_DECKS.includes(v.id) && v.workspace && !v.workspace.tileLook)) return; // the per-deck look is not there yet: next start
      const todo = st.variants.filter((v: Any) => SOLID_RING_DECKS.includes(v.id) && v.workspace?.tileLook && v.workspace.tileLook.solidRing === undefined);
      if (todo.length) {
        const variants = st.variants.map((v: Any) => (todo.includes(v) ? { ...v, workspace: { ...v.workspace, tileLook: { ...v.workspace.tileLook, solidRing: true } } } : v));
        localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants }));
      }
      localStorage.setItem(RING_FLAG, '1');
      if (todo.length && !sessionStorage.getItem('chromajong.solidring.reloaded')) { sessionStorage.setItem('chromajong.solidring.reloaded', '1'); window.location.reload(); }
    } catch {
      /* tried again next start */
    }
  })();
}
