import { OLD_VERY_SPECIAL_ID, specialsFamilyTypes } from './specialsFamily.ts';
import { OLD_JACKPOT_IDS, jackpotThreeTypes } from './jackpot3.ts';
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
/**
 * Leis, 12-26 (typed, EST night): in "Cantonese - COLOR" and "Cantonese - COLOR (one property)" the hand types that came from the old STUDY deck are removed
 * (the old names: SP.., WS.., W.., Nico, and SP1 / S too). Kept: every set type (P0, P1, P2, P3 / T, Q), the Clovers and Specials rows, the hand types with new names
 * (All Different, Triples, Curves, Quads, ...) and the four jackpots. Only a listed type that is still SWITCHED OFF is removed, by exact id, in that deck only;
 * one Leis switched on stays. Removed on every start (a stale tab or an older GitHub copy that brings one back is cleaned again, like the P0 change).
 * Backups: mauvejaune-setup/saves/ (deck_j965e8ahq7d_reworked-backup-*, deck_j965e8ahq7d_oneprop-backup-*).
 */
const OLD_STUDY_TYPE_IDS: Record<string, Set<string>> = {
  deck_j965e8ahq7d_reworked: new Set([
  'c_3y80sy0iaif_rw', 'c_4jrfv6b76a7_rw', 'c_ad5ein82s7z_rw', 'c_akvehtrqzun_rw',
  'c_bq1thjdsq1u_rw', 'c_c293cpqchvy_rw', 'c_cljk2rzwxus_rw', 'c_d82iabpnyh7_rw',
  'c_e13lhb1zqbm_rw', 'c_erw13wfjmgo_rw', 'c_g66h77eqfqu_rw', 'c_hwi8iluz33z_rw',
  'c_i43punyzokt_rw', 'c_iynz8eu97wl_rw', 'c_l3r7jlnu1lu_rw', 'c_m21zlp65mv3_rw',
  'c_mkl9wzq5ada_rw', 'c_oojxheq9hhj_rw', 'c_os9gt4ppz3x_rw', 'c_p4mo1jq2jbu_rw',
  'c_pomnfnppwbo_rw', 'c_qknqmjt7za1_rw', 'c_qz8yq3q41l8_rw', 'c_rgfk0rokecx_rw',
  'c_rnl2isogih0_rw', 'c_s3ogpjcldre_rw', 'c_sj3wmc4dxe7_rw', 'c_t42ndp1qreo_rw',
  'c_ts03930iqee_rw', 'c_ucp8x78ki05_rw', 'c_uw8e7x5lno8_rw', 'c_we58lbdxui9_rw',
    'c_vd2053mna5f_rw', // SP1 / S
  ]),
  deck_j965e8ahq7d_oneprop: new Set(['c_vd2053mna5f_op']), // the copy never had the other 32
};
export const dropOldStudyTypes = <V extends HasWorkspace>(v: V): V => {
  const list = OLD_STUDY_TYPE_IDS[v.id];
  const ws: any = v.workspace;
  const cons: any[] | undefined = ws?.constructors;
  if (!list || !cons?.some((c) => list.has(c.id) && c.off === true)) return v;
  const gone = new Set(cons.filter((c) => list.has(c.id) && c.off === true).map((c) => c.id as string));
  const isGone = (r: any): boolean => !!r && (gone.has(r.conId) || gone.has(String(r.id ?? '').replace(/^hcon:/, '')));
  const sc = ws.scoring;
  return {
    ...v,
    workspace: {
      ...ws,
      constructors: cons.filter((c) => !gone.has(c.id)),
      ...(sc ? { scoring: { ...sc,
        ...(Array.isArray(sc.customHandRules) ? { customHandRules: sc.customHandRules.filter((r: any) => !isGone(r)) } : {}),
        ...(Array.isArray(sc.claimRules) ? { claimRules: sc.claimRules.filter((r: any) => !isGone(r)) } : {}) } } : {}),
    },
  };
};

/**
 * Leis, 12-26 (voice + typed "all differents arent allowed in 33"): 33 does not allow all-different (P0) sets, like 3 and 333. In "Cantonese - COLOR" and "Cantonese - COLOR (one property)" only, by exact id, once
 * (each type is marked noP0Seeded, so a later choice sticks): set_0same leaves the allowed kinds of 33 (the type and its rule in customHandRules), and the descriptions of 33, 3 and 333 say so.
 * A description Leis has edited (it no longer starts with the generated text) is left as it is. Points are not touched.
 */
const NOP0_DECKS = new Set(['deck_j965e8ahq7d_reworked', 'deck_j965e8ahq7d_oneprop']);
const NOP0_ID = /^c_rw_(varied|fullrange|every)_(sn|ns)(_pr)?_(rw|op)$/;
const NOP0_NOTE = ' (all-different P0 sets not allowed)';
const NOP0_SENTENCE = ' All-different sets (P0) are not allowed.';
const NOP0_TEXT: Record<string, [string, string]> = {
  varied: ['Every set has all different shapes or all different fills', 'Every set, not counting the pair, has three different shapes or three different fills.'],
  fullrange: ['Across the hand, every shape or every fill is present', 'Across the whole hand, all three shapes are present, or all three fills are present.'],
  every: ['Across the hand, every color, every shape and every fill is present', 'Across the whole hand, all three colors (red, blue, yellow), all three shapes and all three fills are present.'],
};
const noP0Need = (c: any): boolean => c?.kind === 'hand' && NOP0_ID.test(c.id ?? '') && !c.noP0Seeded;
const noP0Fix = (c: any): any => {
  const key = NOP0_ID.exec(c.id)![1];
  const [d0, u0] = NOP0_TEXT[key];
  const spec = c.spec && key === 'varied' ? { ...c.spec, slots: c.spec.slots.map((sl: any) => (Array.isArray(sl.kinds) && sl.kinds.includes('set_0same') ? { ...sl, kinds: sl.kinds.filter((k: string) => k !== 'set_0same') } : sl)) } : c.spec;
  return {
    ...c,
    spec,
    noP0Seeded: true,
    ...(typeof c.description === 'string' && c.description.startsWith(d0) ? { description: d0 + NOP0_NOTE + c.description.slice(d0.length) } : {}),
    ...(typeof c.userDescription === 'string' && c.userDescription.startsWith(u0) ? { userDescription: c.userDescription.replace(u0, u0 + NOP0_SENTENCE) } : {}),
  };
};
export const noP0In33 = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  const cons: any[] | undefined = ws?.constructors;
  if (!NOP0_DECKS.has(v.id) || !cons?.some(noP0Need)) return v;
  const todo = new Set(cons.filter(noP0Need).map((c) => c.id as string));
  const sc = ws.scoring;
  const fixedCons = cons.map((c) => (todo.has(c.id) ? noP0Fix(c) : c));
  const byId = new Map(fixedCons.map((c) => [c.id, c]));
  return {
    ...v,
    workspace: {
      ...ws,
      constructors: fixedCons,
      ...(sc && Array.isArray(sc.customHandRules)
        ? { scoring: { ...sc, customHandRules: sc.customHandRules.map((r: any) => {
            const c: any = todo.has(r?.conId) ? byId.get(r.conId) : null;
            if (!c || /^c_rw_varied_/.test(c.id) === false) return r;
            return { ...r, slots: (r.slots ?? []).map((sl: any) => (Array.isArray(sl.kinds) && sl.kinds.includes('set_0same') ? { ...sl, kinds: sl.kinds.filter((k: string) => k !== 'set_0same') } : sl)) };
          }) } }
        : {}),
    },
  };
};

/**
 * Leis, 12-26 (saved at 5:25 AM EST in the copy "Cantonese - COLOR (other copy)", lost from COLOR itself when a stale tab kept its older version): two edits are put back into COLOR, once each, by exact id and only while
 * COLOR still holds the old value (a newer edit wins). Each is marked (restoredEdit) so a later choice sticks; a stale tab's old value is put back to the new one the next time it is merged or loaded.
 *  - "All Different - S" (c_rw_alldiff_ns_rw): 3 points (the type and its rule in customHandRules), was 2;
 *  - set type P2 (c_bcs2c2jv19t_rw): description "2 Shared Properties not counting color", was "Same Color, Same Shape OR Fill".
 */
const RESTORE_DECK = 'deck_j965e8ahq7d_reworked';
const P2_OLD = 'Same Color, Same Shape OR Fill';
const P2_NEW = '2 Shared Properties not counting color';
const restoreNeed = (c: any): boolean => !c?.restoredEdit && ((c?.id === 'c_rw_alldiff_ns_rw' && c.points === 2) || (c?.id === 'c_bcs2c2jv19t_rw' && c.description === P2_OLD));
export const restoreColorEdits = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  const cons: any[] | undefined = ws?.constructors;
  if (v.id !== RESTORE_DECK || !cons?.some(restoreNeed)) return v;
  const sc = ws.scoring;
  const ptsToo = cons.some((c) => restoreNeed(c) && c.id === 'c_rw_alldiff_ns_rw');
  return {
    ...v,
    workspace: {
      ...ws,
      constructors: cons.map((c) => (!restoreNeed(c) ? c : c.id === 'c_rw_alldiff_ns_rw' ? { ...c, points: 3, restoredEdit: true } : { ...c, description: P2_NEW, restoredEdit: true })),
      ...(sc && ptsToo && Array.isArray(sc.customHandRules) ? { scoring: { ...sc, customHandRules: sc.customHandRules.map((r: any) => (r?.conId === 'c_rw_alldiff_ns_rw' && r.points === 2 ? { ...r, points: 3 } : r)) } } : {}),
    },
  };
};

/**
 * Leis, 12-26 (7:18 AM EST, "Yeah, get rid of it"): the older hand type "JP" in "Cantonese - COLOR" that had no conditions (30 points for nearly any hand) is removed, by exact id, in that deck only.
 * The newer "JP" (c_jp_rw), a real jackpot with the same name, stays. Removed on every start, so an old tab or an older GitHub copy cannot bring it back.
 * Backup: mauvejaune-setup/saves/deck_j965e8ahq7d_reworked-backup-before-JP-removal-2026-12-26-1220Z.json.
 */
const BLANK_JP_ID = 'c_gxzcpaipfsi';
export const dropBlankJp = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  if (v.id !== 'deck_j965e8ahq7d_reworked' || !ws) return v;
  const isJp = (r: any): boolean => r?.id === BLANK_JP_ID || r?.id === `hcon:${BLANK_JP_ID}` || r?.conId === BLANK_JP_ID;
  const sc = ws.scoring;
  if (!ws.constructors?.some(isJp) && !sc?.customHandRules?.some(isJp)) return v;
  return {
    ...v,
    workspace: {
      ...ws,
      ...(Array.isArray(ws.constructors) ? { constructors: ws.constructors.filter((c: any) => !isJp(c)) } : {}),
      ...(Array.isArray(sc?.customHandRules) ? { scoring: { ...sc, customHandRules: sc.customHandRules.filter((r: any) => !isJp(r)) } } : {}),
    },
  };
};

/** Every deck fix that must reach the saved data on start (not only while the sketcher is open). */
export const applyColorDeckFixes = <V extends HasWorkspace>(v: V): V => noP0In33(p0ClaimAny(restoreColorEdits(dropBlankJp(dropOldStudyTypes(v)))));

/**
 * One-time changes written into a deck's own data (so they sync and a later choice is never overridden):
 * - the Specials set row can be exposed on your own turn (marked on the row);
 * - every special tile can form a Triple (marked on the special), like the Clovers;
 * - (study deck only) the four WS=P2 hand types need 2 shared properties.
 * A deck that needs neither is returned as it is.
 */
/**
 * Leis, 12-26: the Specials set (the four Flat specials) does not count in the "+* S" types (specials Scored): "Specials set counts" is unticked on them, once, by exact id,
 * in every deck that has them (the copies of one deck keep the ids of the original, the COLOR decks have their own). Every other type keeps the old behavior (ticked =
 * the setting is simply absent). The type is marked so that a later tick sticks.
 */
const SCORED_SS_IDS: Record<string, string[]> = {
 'deck_j965e8ahq7d': [
  'c_rnl2isogih0',
  'c_4jrfv6b76a7',
  'c_cljk2rzwxus',
  'c_qknqmjt7za1',
  'c_c293cpqchvy',
  'c_mkl9wzq5ada'
 ],
 'deck_hxcmdg9pu6b': [
  'c_rnl2isogih0',
  'c_4jrfv6b76a7',
  'c_cljk2rzwxus',
  'c_qknqmjt7za1',
  'c_c293cpqchvy',
  'c_mkl9wzq5ada'
 ],
 'deck_j965e8ahq7d_singlecolor': [
  'c_rnl2isogih0',
  'c_4jrfv6b76a7',
  'c_cljk2rzwxus',
  'c_qknqmjt7za1',
  'c_c293cpqchvy',
  'c_mkl9wzq5ada'
 ],
 'deck_j965e8ahq7d_reworked': [
  'c_rw_twovalues_sm_rw',
  'c_rw_twovalues_sm_pr_rw',
  'c_rw_onecolor_sm_rw',
  'c_rw_onecolor_sm_pr_rw'
 ],
 'deck_j965e8ahq7d_oneprop': [
  'c_rw_twovalues_sm_op',
  'c_rw_twovalues_sm_pr_op',
  'c_rw_onecolor_sm_op',
  'c_rw_onecolor_sm_pr_op'
 ],
 'deck_j965e8ahq7d_expanded': [
  'c_rw_twovalues_sm_ex',
  'c_rw_twovalues_sm_pr_ex',
  'c_rw_onecolor_sm_ex',
  'c_rw_onecolor_sm_pr_ex'
 ],
 'deck_u6tz1pej87y': [
  'c_rw_twovalues_sm_ex',
  'c_rw_twovalues_sm_pr_ex',
  'c_rw_onecolor_sm_ex',
  'c_rw_onecolor_sm_pr_ex'
 ]
};
/**
 * Leis, 12-26 9:00 AM EST: new base points for COLOR EXPANDED (1, 2, 3, 3, 4, 5, 6, 7, 9, 6 for the / S types) and the variations scored by rising probability (+ Pair, +* S, - S +1; for 3, 333 and 4Color+ the
 * easier "+ Pair" gets the plain type's points); variants of a type never stack. Once per deck, by exact id, and only where the box still holds the value it was seeded with (blank or the old value), so a number Leis typed stays.
 * Points live in the type (`points`) and in its hand rule (customHandRules, conId).
 */
const LADDER_DECKS = new Set(['deck_j965e8ahq7d_expanded', 'deck_u6tz1pej87y']);
const LADDER: Array<{ id: string; from: number | undefined; to: number }> = [
  { id: 'c_rw_alldiff_ns_ex', from: 3, to: 2 },
  { id: 'c_rw_alldiffunique_sn_ex', from: undefined, to: 2 },
  { id: 'c_rw_alldiffunique_ns_ex', from: undefined, to: 3 },
  { id: 'c_rw_onematch_sn_ex', from: 4, to: 3 },
  { id: 'c_rw_twovalues_sn_pr_ex', from: 3, to: 4 },
  { id: 'c_rw_twovalues_ns_pr_ex', from: 4, to: 5 },
  { id: 'c_rw_twovalues_sm_pr_ex', from: 4, to: 5 },
  { id: 'c_rw_fullrange_sn_ex', from: 1, to: 4 },
  { id: 'c_rw_fullrange_sn_pr_ex', from: 1, to: 4 },
  { id: 'c_rw_fullrange_ns_ex', from: 2, to: 5 },
  { id: 'c_rw_fullrange_ns_pr_ex', from: 2, to: 5 },
  { id: 'c_rw_varied_sn_ex', from: 2, to: 5 },
  { id: 'c_rw_varied_ns_ex', from: 2, to: 6 },
  { id: 'c_rw_every_sn_ex', from: 3, to: 6 },
  { id: 'c_rw_every_sn_pr_ex', from: 3, to: 6 },
  { id: 'c_rw_every_ns_ex', from: 4, to: 7 },
  { id: 'c_rw_every_ns_pr_ex', from: 3, to: 7 },
  { id: 'c_rw_fourcolorsclover_sm_ex', from: 4, to: 7 },
  { id: 'c_rw_fourcolorsclover_sm_pr_ex', from: 2, to: 7 },
  { id: 'c_rw_onecolor_sn_ex', from: 12, to: 9 },
  { id: 'c_rw_onecolor_sn_pr_ex', from: 12, to: 10 },
  { id: 'c_rw_onecolor_sm_ex', from: 7, to: 10 },
  { id: 'c_rw_onecolor_sm_pr_ex', from: undefined, to: 11 },
  { id: 'c_rw_onecolor_ns_ex', from: 17, to: 10 },
  { id: 'c_rw_onecolor_ns_pr_ex', from: 15, to: 11 },
];
/**
 * Leis, 12-26: every jackpot of COLOR EXPANDED and its copy is replaced by Jackpot, Jackpot Special and Jackpot Identity (jackpot3.ts), once per deck, the old ones by exact id
 * (a backup of both decks is in mauvejaune-setup/saves). Points of the new ones are blank. Their hand rules are left out until Leis sets points.
 */
export const jackpotsReplaceFix = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  if (!LADDER_DECKS.has(v.id) || !ws || ws.jackpot3Seeded) return v;
  const cons: any[] = ws.constructors ?? [];
  const old = new Set(OLD_JACKPOT_IDS);
  const fresh = jackpotThreeTypes().filter((t) => !cons.some((c) => c.id === t.id));
  const gone = cons.filter((c) => old.has(c.id)).map((c) => c.id);
  return {
    ...v,
    workspace: {
      ...ws,
      jackpot3Seeded: true,
      constructors: [...cons.filter((c) => !old.has(c.id)), ...fresh],
      ...(ws.scoring ? { scoring: { ...ws.scoring, customHandRules: (ws.scoring.customHandRules ?? []).filter((r: any) => !gone.includes(r.conId)) } } : {}),
    },
  };
};
/**
 * Leis, 12-26: Kind of Special, Very Special and Only Specials (specialsFamily.ts) replace the old Very Special in both COLOR EXPANDED decks, once per deck. The old type goes by exact id
 * (its results and examples stay in the results cache and the example archive). A type that is already there (a later edit of Leis) is left as it is.
 */
export const specialsFamilyFix = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  if (!LADDER_DECKS.has(v.id) || !ws || ws.specialsFamilySeeded) return v;
  const cons: any[] = ws.constructors ?? [];
  const fresh = specialsFamilyTypes().filter((t) => !cons.some((c) => c.id === t.id));
  const rules: any[] = ws.scoring?.customHandRules ?? [];
  const ruleOf = (c: any): any => ({ id: `hcon:${c.id}`, name: c.name, points: c.points, slots: c.spec.slots.slice(0, c.spec.numSets), conId: c.id, hand: c.spec.hand });
  return {
    ...v,
    workspace: {
      ...ws,
      specialsFamilySeeded: true,
      constructors: [...cons.filter((c) => c.id !== OLD_VERY_SPECIAL_ID), ...fresh],
      ...(ws.scoring ? { scoring: { ...ws.scoring, customHandRules: [...rules.filter((r) => r.conId !== OLD_VERY_SPECIAL_ID), ...fresh.filter((c) => (c.points ?? 0) > 0).map(ruleOf)] } } : {}),
    },
  };
};
/**
 * Leis, 12-26 9:41 AM EST: in a "+* S" type the pair counts, so "S2 +* S + Pair" and "One Color +* S + Pair" are the same rule as their plain types: switched off in both COLOR EXPANDED decks, once
 * (kept with their points; an off type has no hand rule). Examples stay in the cache. A later switch-on by Leis stays on.
 */
const TWIN_OFF = ['c_rw_twovalues_sm_pr_ex', 'c_rw_onecolor_sm_pr_ex'];
export const plusStarTwinsOffFix = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  if (!LADDER_DECKS.has(v.id) || !ws || ws.twinsOffSeeded) return v;
  const cons: any[] = ws.constructors ?? [];
  if (!cons.some((c) => TWIN_OFF.includes(c.id))) return v;
  return {
    ...v,
    workspace: {
      ...ws,
      twinsOffSeeded: true,
      constructors: cons.map((c) => (TWIN_OFF.includes(c.id) ? { ...c, off: true } : c)),
      ...(ws.scoring ? { scoring: { ...ws.scoring, customHandRules: (ws.scoring.customHandRules ?? []).filter((r: any) => !TWIN_OFF.includes(r.conId)) } } : {}),
    },
  };
};
/**
 * Leis, 12-26 (10:25 AM EST, "yeah"): the same twins off in COLOR and One property, once; kept with points and examples. Only a type that is still on: a later switch-on stays on.
 */
const TWIN_OFF_OTHER: Record<string, string[]> = {
  deck_j965e8ahq7d_reworked: ['c_rw_twovalues_sm_pr_rw', 'c_rw_onecolor_sm_pr_rw'],
  deck_j965e8ahq7d_oneprop: ['c_rw_twovalues_sm_pr_op', 'c_rw_onecolor_sm_pr_op'],
};
export const plusStarTwinsOffOtherFix = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  const ids = TWIN_OFF_OTHER[v.id];
  if (!ids || !ws || ws.twinsOffOtherSeeded) return v;
  const cons: any[] = ws.constructors ?? [];
  if (!cons.some((c) => ids.includes(c.id))) return v;
  return {
    ...v,
    workspace: {
      ...ws,
      twinsOffOtherSeeded: true,
      constructors: cons.map((c) => (ids.includes(c.id) && !c.off ? { ...c, off: true } : c)),
      ...(ws.scoring ? { scoring: { ...ws.scoring, customHandRules: (ws.scoring.customHandRules ?? []).filter((r: any) => !ids.includes(r.conId)) } } : {}),
    },
  };
};
/**
 * Leis, 12-26: Leis's copy of COLOR EXPANDED had the same type ids as the original (suffix "_ex"), so results and generated examples saved by type id brought the original deck's hands into the copy.
 * Once, as the last fix of the load, every id of the copy that ends in "_ex" ends in "_cx" instead (types, rows, rules, claim rules, examples inside the workspace). Nothing is dropped.
 * (Results and examples that sit in the results cache under the old ids belong to the original deck; the copy had none saved.)
 */
const COPY_DECK_ID = 'deck_u6tz1pej87y';
export const copyOwnIdsFix = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  if (v.id !== COPY_DECK_ID || !ws || ws.ownIdsSeeded) return v;
  const text = JSON.stringify(ws);
  const next = text.replace(/\b((?:c|row)_[a-z0-9_]*?)_ex\b/g, '$1_cx');
  return { ...v, workspace: { ...JSON.parse(next), ownIdsSeeded: true } };
};
/**
 * Leis, 12-26 (coordinator's pick, easy to undo: untick "can form Triples" on the three tiles): the three 3D specials of the ORIGINAL COLOR EXPANDED deck (checker, dots, chevron) can form Triples, like
 * the 3D specials of the copy (Kind of Special needs a Triple of each). Once, only for a 3D special whose Triples box is still off.
 */
export const triples3dFix = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  if (v.id !== 'deck_j965e8ahq7d_expanded' || !ws?.config?.specials || ws.triples3dSeeded) return v;
  const list: any[] = ws.config.specials;
  return { ...v, workspace: { ...ws, triples3dSeeded: true, config: { ...ws.config, specials: list.map((x) => ((x.group === '3d' || x.dimension === '3d') && !x.triple ? { ...x, triple: true, tripleSeeded: true } : x)) } } };
};
export const pointsLadderFix = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  if (!LADDER_DECKS.has(v.id) || !ws || ws.ladderSeeded) return v;
  const cons: any[] = ws.constructors ?? [];
  if (!cons.some((c) => LADDER.some((l) => l.id === c.id))) return v;
  const rules: any[] = ws.scoring?.customHandRules ?? [];
  const todo = LADDER.filter((l) => { const c = cons.find((x) => x.id === l.id); return c && (c.points ?? undefined) === l.from; });
  const to = (id: string) => todo.find((l) => l.id === id)?.to;
  return {
    ...v,
    workspace: {
      ...ws,
      ladderSeeded: true,
      constructors: cons.map((c) => (to(c.id) !== undefined ? { ...c, points: to(c.id) } : c)),
      ...(ws.scoring ? { scoring: { ...ws.scoring, customHandRules: [...rules.map((r) => (r.conId && to(r.conId) !== undefined ? { ...r, points: to(r.conId) } : r)),
        // a type that had no points had no hand rule yet: it gets the one the sketcher would build from the type
        ...todo.filter((l) => !rules.some((r) => r.conId === l.id)).map((l) => { const c = cons.find((x) => x.id === l.id); return { id: `hcon:${c.id}`, name: c.name, points: l.to, slots: c.spec.uniform ? Array.from({ length: c.spec.numSets }, () => c.spec.slots[0]) : c.spec.slots.slice(0, c.spec.numSets), conId: c.id, hand: c.spec.hand }; })] } } : {}),
    },
  };
};
/**
 * Leis, 12-26 (10:29 AM EST): Jackpot, Triples, Curves and Quads score 20 to 40: Triples 25, Curves 30, Quads 40, the three jackpots 20 / 21 / 22 (one more per harder step, the coordinator's pick).
 * Triples is more common than Curves by the odds (5.0e-10 against 2.7e-10 in the 14-tile count), so 25 and 30 stay in that order. Once, in both COLOR EXPANDED decks, and a box is only
 * changed while it still holds the value it had before this message (what Leis typed since stays). Changing points makes no odds out of date.
 */
const TOP_POINTS: Array<{ deck: string; id: string; from: number | undefined; to: number }> = [
  { deck: 'deck_j965e8ahq7d_expanded', id: 'c_5z52hkd5zpg_ex', from: 20, to: 25 },
  { deck: 'deck_j965e8ahq7d_expanded', id: 'c_nuxnol0kp9w_ex', from: 35, to: 40 },
  { deck: 'deck_j965e8ahq7d_expanded', id: 'c_jackpot3_ex', from: 35, to: 20 },
  { deck: 'deck_j965e8ahq7d_expanded', id: 'c_jackpot3s_ex', from: 35, to: 21 },
  { deck: 'deck_j965e8ahq7d_expanded', id: 'c_jackpot3i_ex', from: 35, to: 22 },
  { deck: 'deck_u6tz1pej87y', id: 'c_5z52hkd5zpg_ex', from: 30, to: 25 },
  { deck: 'deck_u6tz1pej87y', id: 'c_49ms7uouft1_ex', from: 40, to: 30 },
  { deck: 'deck_u6tz1pej87y', id: 'c_nuxnol0kp9w_ex', from: 50, to: 40 },
  { deck: 'deck_u6tz1pej87y', id: 'c_jackpot3_ex', from: undefined, to: 20 },
  { deck: 'deck_u6tz1pej87y', id: 'c_jackpot3s_ex', from: undefined, to: 21 },
  { deck: 'deck_u6tz1pej87y', id: 'c_jackpot3i_ex', from: undefined, to: 22 },
];
export const topPointsFix = <V extends HasWorkspace>(v: V): V => {
  const ws: any = v.workspace;
  if (!LADDER_DECKS.has(v.id) || !ws || ws.topPointsSeeded) return v;
  const cons: any[] = ws.constructors ?? [];
  const rules: any[] = ws.scoring?.customHandRules ?? [];
  const todo = TOP_POINTS.filter((l) => { const c = cons.find((x) => x.id === l.id); return l.deck === v.id && c && (c.points ?? undefined) === l.from; });
  if (!cons.some((c) => TOP_POINTS.some((l) => l.deck === v.id && l.id === c.id))) return v;
  const to = (id: string) => todo.find((l) => l.id === id)?.to;
  return {
    ...v,
    workspace: {
      ...ws,
      topPointsSeeded: true,
      constructors: cons.map((c) => (to(c.id) !== undefined ? { ...c, points: to(c.id) } : c)),
      ...(ws.scoring ? { scoring: { ...ws.scoring, customHandRules: [...rules.map((r) => (r.conId && to(r.conId) !== undefined ? { ...r, points: to(r.conId) } : r)),
        ...todo.filter((l) => !rules.some((r) => r.conId === l.id)).map((l) => { const c = cons.find((x) => x.id === l.id); return { id: `hcon:${c.id}`, name: c.name, points: l.to, slots: c.spec.uniform ? Array.from({ length: c.spec.numSets }, () => c.spec.slots[0]) : c.spec.slots.slice(0, c.spec.numSets), conId: c.id, hand: c.spec.hand }; })] } } : {}),
    },
  };
};
export const specialsSetFix = <V extends HasWorkspace>(v: V): V => {
  const ids = SCORED_SS_IDS[v.id];
  const ws: any = v.workspace;
  const cons: any[] | undefined = ws?.constructors;
  const need = (c: any): boolean => !!ids?.includes(c?.id) && !c.sscSeeded && c.spec?.hand && c.spec.hand.specialsSetCounts === undefined;
  if (!ids || !cons?.some(need)) return v;
  return { ...v, workspace: { ...ws, constructors: cons.map((c) => (need(c) ? { ...c, sscSeeded: true, spec: { ...c.spec, hand: { ...c.spec.hand, specialsSetCounts: false } } } : c)) } };
};

export function withOneTimeFixes<V extends HasWorkspace>(variants: V[]): V[] {
  return variants.map((v) => {
    v = applyColorDeckFixes(v);
    v = triples3dFix(v);
    v = specialsSetFix(v);
    v = pointsLadderFix(v);
    v = jackpotsReplaceFix(v);
    v = specialsFamilyFix(v);
    v = topPointsFix(v);
    v = plusStarTwinsOffFix(v);
    v = plusStarTwinsOffOtherFix(v);
    // copyOwnIdsFix is OFF (12-26): rewriting the copy deck ids broke the stale-browser test; decks are told apart by deck id in the lookups instead.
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
  // Leis, 12-26 (6:26 AM EST, typed "delete"): the two accidental COLOR copies. COLOR already holds his two edits. Backups: mauvejaune-setup/saves/color-other-copies-backup-2026-12-26-1126Z.json.
  'deck_j965e8ahq7d_reworked_other_okkvm',
  'deck_j965e8ahq7d_reworked_other_1czey',
]);
/**
 * 12-26: "Cantonese - COLOR" was marked deleted by mistake (a tab that loaded before the seed wrote its old list back, which counted as a delete; Leis never saw the deck).
 * These ids are never treated as deleted, whatever the delete records (own or GitHub's) say.
 */
export const NOT_DELETED_DECK_IDS = new Set(['deck_j965e8ahq7d_reworked']);
/** The deck that is opened when the open one was removed. */
export const STUDY_DECK_ID = 'deck_j965e8ahq7d';
export const notRemovedDeck = (i: { id: string }): boolean => !REMOVED_DECK_IDS.has(i.id);
