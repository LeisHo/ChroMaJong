import { whenSyncSettled } from './githubSync.ts';
import { REWORKED_DECK_ID } from './reworkedHandTypesDeck.ts';

/**
 * One-time deck (Leis, 12-26 EST, voice): "Cantonese - COLOR (one property)" = an exact copy of Leis's saved "Cantonese - COLOR" deck
 * (as it is when this runs, so his edits come along) with ONE rule change: DeckConfig.oneProperty. A winning hand's regular tiles
 * (specials ignored, the pair counts) must all share one color, or one shape, or one fill. The rule itself lives in shared/mauveProbability.ts
 * (onePropertyHolds) and is used by the win check (deckGame.ts), the odds and example counting and the hand-type payout.
 * Every set type, hand type and row of the copy gets its own id (the source id + "_op"), so nothing done here can reach COLOR and the results
 * cache keeps separate entries. Saved examples and results are not copied (the results cache is nearly full); calculate the odds in the copy.
 * Added once (a flag): deleting the deck later keeps it deleted.
 */
export const ONE_PROPERTY_DECK_ID = 'deck_j965e8ahq7d_oneprop';
export const ONE_PROPERTY_DECK_NAME = 'Cantonese - COLOR (one property)';
const FLAG = 'chromajong.seeded.onepropdeck.20261226';
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
const SUF = '_op';
const RELOADS = 'chromajong.onepropdeck.reloads';

type Any = Record<string, any>;
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');


/**
 * What COLOR will look like after the clean-up and the P0 claim change (Leis, 12-26): the copy is made from that, whether or not COLOR itself has been changed yet.
 * COLOR itself is never touched here. (The same rules as oneTimeFixes.ts; kept here so this seed does not depend on that change being live.)
 *  - the old-named hand types that are still switched off are left out of the copy;
 *  - a P0 set type that says "next player only" becomes claimable from anyone.
 */
const OLD_TYPE_IDS = new Set([
  'c_m21zlp65mv3_rw', 'c_we58lbdxui9_rw', 'c_g66h77eqfqu_rw', 'c_p4mo1jq2jbu_rw',
  'c_hwi8iluz33z_rw', 'c_os9gt4ppz3x_rw', 'c_qz8yq3q41l8_rw', 'c_rnl2isogih0_rw',
  'c_ts03930iqee_rw', 'c_ucp8x78ki05_rw', 'c_l3r7jlnu1lu_rw', 'c_rgfk0rokecx_rw',
  'c_sj3wmc4dxe7_rw', 'c_oojxheq9hhj_rw', 'c_iynz8eu97wl_rw', 'c_erw13wfjmgo_rw',
  'c_4jrfv6b76a7_rw', 'c_akvehtrqzun_rw', 'c_ad5ein82s7z_rw', 'c_uw8e7x5lno8_rw',
  'c_cljk2rzwxus_rw', 'c_pomnfnppwbo_rw', 'c_e13lhb1zqbm_rw', 'c_s3ogpjcldre_rw',
  'c_qknqmjt7za1_rw', 'c_t42ndp1qreo_rw', 'c_c293cpqchvy_rw', 'c_3y80sy0iaif_rw',
  'c_d82iabpnyh7_rw', 'c_bq1thjdsq1u_rw', 'c_mkl9wzq5ada_rw', 'c_i43punyzokt_rw',
]);
export function colorAsItWillBe(deck: Any): Any {
  const ws: Any = deck.workspace;
  if (!ws) return deck;
  const cons: Any[] = ws.constructors ?? [];
  const gone = new Set(cons.filter((c) => OLD_TYPE_IDS.has(c.id) && c.off === true).map((c) => c.id as string));
  const isGone = (r: Any): boolean => !!r && (gone.has(r.conId) || gone.has(String(r.id ?? '').replace(/^hcon:/, '')));
  const p0Need = (c: Any): boolean => c?.kind === 'set' && String(c.name ?? '').trim() === 'P0' && c.claim === 'next' && !c.claimAnySeeded && (c.spec?.slots?.[0]?.kinds ?? []).join() === 'set_0same';
  const p0 = new Set(cons.filter(p0Need).map((c) => `con:${c.id}`));
  const sc: Any | undefined = ws.scoring;
  return {
    ...deck,
    workspace: {
      ...ws,
      constructors: cons.filter((c) => !gone.has(c.id)).map((c) => (p0Need(c) ? { ...c, claim: 'any', claimAnySeeded: true } : c)),
      ...(sc ? { scoring: { ...sc,
        ...(Array.isArray(sc.customHandRules) ? { customHandRules: sc.customHandRules.filter((r: Any) => !isGone(r)) } : {}),
        ...(Array.isArray(sc.claimRules) ? { claimRules: sc.claimRules.filter((r: Any) => !isGone(r)).map((r: Any) => (p0.has(r.rowId) && r.scope === 'next' ? { ...r, scope: 'any' } : r)) } : {}) } } : {}),
    },
  };
}

/** A copy of a workspace in which every set type, hand type and row has its own id (the source id without "_rw" + suffix), also inside the "hcon:" / "con:" / "claim:" lines of the scoring. Saved examples are not copied. */
export function withFreshIds(workspace: Any, suffix: string): Any {
  const ws: Any = structuredClone(workspace);
  delete ws.savedExamples;
  const ids = [...(ws.constructors ?? []), ...(ws.rows ?? [])].map((x: Any) => String(x.id)).filter(Boolean);
  // Longest ids first; an id is replaced wherever it stands as a whole value or after a prefix like "hcon:" / "con:" / "claim:".
  let text = JSON.stringify(ws);
  for (const id of [...new Set(ids)].sort((a, b) => b.length - a.length)) {
    const fresh = id.replace(/_rw$/, '') + suffix;
    text = text.replace(new RegExp(`(["':])${esc(id)}(?=["'])`, 'g'), `$1${fresh}`);
  }
  return JSON.parse(text) as Any;
}

/** Copy a COLOR deck: new deck id and name, fresh ids for every set type, hand type and row, the one-property rule on. */
export function makeOnePropertyDeck(source: Any): Any {
  const out: Any = withFreshIds(source.workspace ?? {}, SUF);
  // Jackpots (Leis, 12-26): switched off everywhere; they can never win under this rule anyway (three colors in one hand).
  for (const c of out.constructors ?? []) if (String(c.id).startsWith('c_jackpot_')) c.off = true;
  out.config = { ...(out.config ?? {}), oneProperty: true };
  return { id: ONE_PROPERTY_DECK_ID, name: ONE_PROPERTY_DECK_NAME, workspace: out };
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** The jackpot seed has run for COLOR in this browser (its flag, whatever version, is set; it sets it only once its result is stored). */
export const jackpotSeeded = (): boolean => {
  const prefix = `chromajong.seeded.jackpot.${REWORKED_DECK_ID}.`;
  for (let i = 0; i < localStorage.length; i++) if ((localStorage.key(i) ?? '').startsWith(prefix)) return true;
  return false;
};
export const readVariants = (): { variants?: Any[]; activeId?: string } | null => {
  const raw = localStorage.getItem(VARIANTS_KEY);
  if (!raw) return null;
  const st = JSON.parse(raw) as { variants?: Any[]; activeId?: string };
  return Array.isArray(st.variants) ? st : null;
};

/**
 * Waits until COLOR is ready: the jackpot seed has run for it (its flag); the clean-up and the P0 claim change are applied here to the copy's source
 * (colorAsItWillBe), so it does not matter whether they have been written back yet.
 * The flag is set only once a later start SEES the deck in the stored list: when DECK EDIT is the open page its in-memory list can overwrite
 * what the seed wrote, and then the deck is simply made again.
 */
export function seedOnePropertyDeck(): void {
  void (async () => {
    try {
      if (localStorage.getItem(FLAG)) return;
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(FLAG)) return;
      let st = readVariants();
      if (st?.variants?.some((v) => v.id === ONE_PROPERTY_DECK_ID)) { localStorage.setItem(FLAG, '1'); return; } // stored, seen: done
      for (let i = 0; i < 120 && !(jackpotSeeded() && readVariants()?.variants?.some((v) => v.id === REWORKED_DECK_ID)); i++) await sleep(500);
      if (localStorage.getItem(FLAG)) return;
      st = readVariants();
      const color = st?.variants?.find((v) => v.id === REWORKED_DECK_ID);
      if (!st || !color?.workspace || !jackpotSeeded()) return; // COLOR not ready (yet): try next start
      if (st.variants!.some((v) => v.id === ONE_PROPERTY_DECK_ID)) return;
      const copy = makeOnePropertyDeck(colorAsItWillBe(color));
      localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants: [...st.variants!, copy] })); // activeId unchanged
      if (!readVariants()?.variants?.some((v) => v.id === ONE_PROPERTY_DECK_ID)) return; // not stored: try next start
      const n = Number(sessionStorage.getItem(RELOADS) ?? 0); // at most 3 reloads per session, whatever happens
      if (n >= 3) return;
      sessionStorage.setItem(RELOADS, String(n + 1));
      window.location.reload();
    } catch {
      /* tried again next start */
    }
  })();
}
