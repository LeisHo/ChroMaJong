import type { DeckConfig } from '../../../shared/deckConfig.ts';

/** The decks these one-time fixes apply to: the Cantonese deck and its study copy. */
const FIX_DECKS = new Set(['deck_a0y4kyxufza', 'deck_j965e8ahq7d']);

interface Row { kind?: string; name?: string; exposeOnTurn?: boolean; exposeSeeded?: boolean }
interface Ctor { name?: string; id?: string; off?: boolean; offSeeded?: boolean; spec: { hand: { sameProp?: boolean; sharedProps?: number; matchTypes?: string } } }
interface HasWorkspace { id: string; name?: string; workspace: { rows?: Row[]; config?: DeckConfig; constructors?: Ctor[] } }

/** The study deck's four "WS=P2" types need two shared properties (Leis: the number after P is how many). Only while they still hold the old "one in common" setting. */
const WS_P2 = new Set(['WS=P2 / S', 'WS=P2 +* S', 'WS=P2 + P3 / S', 'WS=P2 + P3 +* S']);
/** Leis: the pair-free SP0 type that allows no specials at all is named with "- S". Only while it still has the old name. */
const renameNeed = (c: Ctor) => (c.name ?? '').trim() === 'SP0 *S';
/** Leis, 12-25 (7:54 PM EST): the study deck's "Nico - S" hand type is switched off, once. Switched off, not deleted; a later choice to turn it on is kept (offSeeded). Found by id, name as a second check. */
const NICO_S_ID = 'c_s3ogpjcldre';
const nicoNeed = (c: Ctor) => c.id === NICO_S_ID && (c.name ?? '').trim() === 'Nico - S' && !c.off && !c.offSeeded;
const wsNeed = (c: Ctor) => WS_P2.has((c.name ?? '').trim()) && c.spec.hand.sameProp === true && !c.spec.hand.sharedProps && !c.spec.hand.matchTypes;

/**
 * Leis, 12-26 (voice): in the new decks ("Cantonese - STUDY (single color)" and "Cantonese - COLOR") a P0 set can be claimed from anybody's discard, once.
 * Only a P0 set type that still says "next player only" is changed (a claim setting Leis chose himself, or any, none, is never touched); the type is marked so a later choice of "next" sticks.
 * P1 stays "next", the claim order is untouched. The game reads the claim rule (claimRules scope), so bots and both tables follow it.
 */
const P0_CLAIM_DECKS = new Set(['deck_j965e8ahq7d_singlecolor', 'deck_j965e8ahq7d_reworked']);
const p0Need = (c: any): boolean => c?.kind === 'set' && (c.name ?? '').trim() === 'P0' && c.claim === 'next' && !c.claimAnySeeded && (c.spec?.slots?.[0]?.kinds ?? []).join() === 'set_0same';
export const p0ClaimAny = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  const cons: any[] | undefined = ws?.constructors;
  if (!P0_CLAIM_DECKS.has(v.id) || !cons?.some(p0Need)) return v;
  const ids = new Set(cons.filter(p0Need).map((c) => `con:${c.id}`));
  const sc = ws.scoring;
  return {
    ...v,
    workspace: {
      ...ws,
      constructors: cons.map((c) => (p0Need(c) ? { ...c, claim: 'any', claimAnySeeded: true } : c)),
      ...(sc && Array.isArray(sc.claimRules) ? { scoring: { ...sc, claimRules: sc.claimRules.map((r: any) => (ids.has(r.rowId) && r.scope === 'next' ? { ...r, scope: 'any' } : r)) } } : {}),
    },
  };
};
/** Every deck fix that must reach the saved data on start (not only while the sketcher is open). */
export const applyColorDeckFixes = <V extends HasWorkspace>(v: V): V => p0ClaimAny(v);

/**
 * One-time changes written into a deck's own data (so they sync and a later choice is never overridden):
 * - the Specials set row can be exposed on your own turn (marked on the row);
 * - every special tile can form a Triple (marked on the special), like the Clovers;
 * - (study deck only) the four WS=P2 hand types need 2 shared properties.
 * A deck that needs neither is returned as it is.
 */
export function withOneTimeFixes<V extends HasWorkspace>(variants: V[]): V[] {
  return variants.map((v) => {
    v = applyColorDeckFixes(v);
    // Leis, 12-25 (9:48 PM EST): the visual-test duplicate is renamed once; only while it still has the old name, so a later rename sticks. Name only.
    if (v.id === 'deck_hxcmdg9pu6b' && (v.name ?? '').trim() === 'Cantonese - STUDY copy') v = { ...v, name: 'Deck Style Tests' };
    if (!FIX_DECKS.has(v.id) || !v.workspace) return v;
    const ws = v.workspace;
    const rowsNeed = ws.rows?.some((r) => r.kind === 'set' && r.name === 'Specials' && !r.exposeSeeded);
    const specialsNeed = ws.config?.specials?.some((s) => !s.triple && !s.tripleSeeded);
    const wsFix = v.id === 'deck_j965e8ahq7d' && ws.constructors?.some((c) => wsNeed(c) || renameNeed(c) || nicoNeed(c));
    if (!rowsNeed && !specialsNeed && !wsFix) return v;
    return {
      ...v,
      workspace: {
        ...ws,
        ...(rowsNeed ? { rows: ws.rows!.map((r) => (r.kind === 'set' && r.name === 'Specials' && !r.exposeSeeded ? { ...r, exposeOnTurn: true, exposeSeeded: true } : r)) } : {}),
        ...(wsFix ? { constructors: ws.constructors!.map((c) => { if (nicoNeed(c)) return { ...c, off: true, offSeeded: true }; if (renameNeed(c)) return { ...c, name: 'SP0 - S' }; if (!wsNeed(c)) return c; const { sameProp: _s, ...hand } = c.spec.hand; return { ...c, spec: { ...c.spec, hand: { ...hand, sharedProps: 2 } } }; }) } : {}),
        ...(specialsNeed ? { config: { ...ws.config!, specials: ws.config!.specials.map((s) => (!s.triple && !s.tripleSeeded ? { ...s, triple: true, tripleSeeded: true } : s)) } } : {}),
      },
    };
  });
}

/**
 * Leis, 12-23: the six "Cantonese - STUDY (other copy)" decks (and one later accidental copy) that a sync bug made are removed, for good, by id (never by name). Backups of them and of the whole save are in
 * mauvejaune-setup/saves/. Any other deck (a duplicate made on purpose) is left alone.
 */
export const REMOVED_DECK_IDS = new Set([
  'deck_j965e8ahq7d_other_1s9ce',
  'deck_j965e8ahq7d_other_xoqbq',
  'deck_j965e8ahq7d_other_kibn5',
  'deck_j965e8ahq7d_other_1r68z',
  'deck_j965e8ahq7d_other_1rql8',
  'deck_j965e8ahq7d_other_eacyd',
  // Leis, 12-25 (9:49 PM EST): the accidental copy of the visual-test deck. Backup: mauvejaune-setup/saves/deck_hxcmdg9pu6b_other_uu2gp-backup-2026-12-25.json.
  'deck_hxcmdg9pu6b_other_uu2gp',
  // Leis, 12-26 (11:05 PM EST): two more accidental copies. Backup: mauvejaune-setup/saves/accidental-copies-backup-2026-12-26.json.
  'deck_hxcmdg9pu6b_other_16bxr',
  'deck_j965e8ahq7d_singlecolor_other_1vd21',
]);
/**
 * 12-26: "Cantonese - COLOR" was marked deleted by mistake (a tab that loaded before the seed wrote its old list back, which counted as a delete; Leis never saw the deck).
 * These ids are never treated as deleted, whatever the delete records (own or GitHub's) say.
 */
export const NOT_DELETED_DECK_IDS = new Set(['deck_j965e8ahq7d_reworked']);
/** The deck that is opened when the open one was removed. */
export const STUDY_DECK_ID = 'deck_j965e8ahq7d';
export const notRemovedDeck = (i: { id: string }): boolean => !REMOVED_DECK_IDS.has(i.id);
