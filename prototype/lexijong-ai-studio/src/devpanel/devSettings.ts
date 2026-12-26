import { useSyncExternalStore } from 'react';
import { markPanelLayoutSettled, setRemotePanelLayout } from './panelLayout.ts';
import { setRemoteAppText } from './appText.ts';
import { storeChanged } from './changeBus.ts';
import { setRemoteRulesList } from './rulesList.ts';
import { setRemoteBlockLayout } from './blockLayout.ts';
import { STUDY_DECK_ID } from '../components/sketcher/oneTimeFixes.ts';

/**
 * The app's side of the dev panel (public/devpanel/). The panel keeps its settings as a flat map of control id -> value
 * ("controls" in its saved state). This module holds that map for the app, whether or not the panel is open:
 *  - in a browser that has the panel's own save (localStorage), that save;
 *  - otherwise the copy kept in GitHub (api/save-settings.js), so players get the locked game defaults and UI look too;
 *  - while the panel is open, its live edits (window.chromaDev.set).
 */
export type DevVals = Record<string, string | number | boolean>;

const LOCAL_KEY = 'chromajong.devpanel.v1';
const CACHE_KEY = 'chromajong.synccache.devsettings'; // "chromajong.sync*" keys are not part of the saves bundle
const REMOTE = 'https://chromajong.vercel.app/api/save-settings';

let vals: DevVals = {};
type RemoteDeck = { id: string; name: string; workspace: Record<string, unknown>; examples?: Record<string, { examples: string[][][]; diverse?: string[][] }> };
const DECK_CACHE_KEY = 'chromajong.synccache.maindeck';
let remoteMainDeck: RemoteDeck | null = null;
/** The main deck saved with the dev panel settings on GitHub (null until loaded or if none was saved). */
export function getRemoteMainDeck(): RemoteDeck | null {
  return remoteMainDeck;
}
const VISUAL_MARK = 'chromajong.syncvisual';
/**
 * Tile looks and styles saved with the main deck. A browser with its own (never synced) look keeps it; otherwise the synced
 * look is written and the page reloads once so the tile style store picks it up.
 */
function takeRemoteVisuals(v: unknown) {
  if (!v || typeof v !== 'object') return;
  try {
    const keys = v as Record<string, unknown>;
    const text = JSON.stringify(keys);
    const own = localStorage.getItem('mauvejaune.tilestyles.v1') !== null && localStorage.getItem(VISUAL_MARK) === null;
    if (own || localStorage.getItem(VISUAL_MARK) === text) return;
    for (const [k, val] of Object.entries(keys)) if (typeof val === 'string' && (k.startsWith('mauvejaune.') || k.startsWith('chromajong.'))) localStorage.setItem(k, val);
    localStorage.setItem(VISUAL_MARK, text);
    window.location.reload();
  } catch {
    /* ignore */
  }
}
function takeRemoteDeck(d: unknown) {
  if (d && typeof d === 'object' && typeof (d as RemoteDeck).id === 'string' && (d as RemoteDeck).workspace) {
    remoteMainDeck = d as RemoteDeck;
    try {
      localStorage.setItem(DECK_CACHE_KEY, JSON.stringify(d));
    } catch {
      /* storage full: not needed */
    }
  }
}
const subs = new Set<() => void>();

function emit() {
  subs.forEach((f) => f());
  applyUiOverrides();
}
/** For code outside React that must follow the dev panel values (no timers). */
export function onDevValues(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}
export function setDevValue(id: string, v: string | number | boolean): void {
  if (vals[id] === v) return;
  vals = { ...vals, [id]: v };
  emit();
}
function setAll(next: DevVals) {
  vals = { ...vals, ...next };
  emit();
}
export function getDevValues(): DevVals {
  return vals;
}
export function useDevValues(): DevVals {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => vals,
    () => vals
  );
}

/** Edit modes always start off after a refresh, even when saved while on. */
const noModes = (v: DevVals): DevVals => ({ ...v, chkUiPanelEdit: false, chkUiTextEdit: false });
const read = (key: string): DevVals | null => {
  try {
    const raw = localStorage.getItem(key);
    const p = raw ? JSON.parse(raw) : null;
    return p && typeof p === 'object' && p.controls && typeof p.controls === 'object' ? noModes(p.controls as DevVals) : null;
  } catch {
    return null;
  }
};

let remoteTextClasses: TextClasses | null = null;
const LAYOUT_CACHE_KEY = 'chromajong.layoutcache.v1';
/** A dev panel Save refreshes the caches the next load starts from, so it never starts from the settings before the Save. */
function cacheSaved(payload: { controls?: DevVals; extra?: Record<string, unknown> }): void {
  try {
    const x = payload?.extra ?? {};
    if (payload?.controls) localStorage.setItem(CACHE_KEY, JSON.stringify({ controls: payload.controls, extra: { textClasses: x.textClasses ?? null } }));
    localStorage.setItem(LAYOUT_CACHE_KEY, JSON.stringify({ panelLayout: x.panelLayout, appText: x.appText, rulesList: x.rulesList, blockLayout: x.blockLayout }));
    const d = x.mainDeck as RemoteDeck | undefined;
    if (d && typeof d.id === 'string' && d.workspace) localStorage.setItem(DECK_CACHE_KEY, JSON.stringify(d));
  } catch {
    /* storage full: not needed */
  }
}
async function fetchRemote(url: string): Promise<DevVals | null> {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    const p = await r.json();
    if (p && p.extra) {
      takeRemoteDeck(p.extra.mainDeck);
      takeRemoteVisuals(p.extra.visuals);
      remoteTextClasses = normTextClasses(p.extra.textClasses);
      setRemotePanelLayout(p.extra.panelLayout);
      setRemoteAppText(p.extra.appText);
      setRemoteRulesList(p.extra.rulesList);
      setRemoteBlockLayout(p.extra.blockLayout);
      // Kept so the next load shows the saved layout and texts at once, not the default for a second or two.
      try {
        const { panelLayout, appText, rulesList, blockLayout } = p.extra;
        localStorage.setItem(LAYOUT_CACHE_KEY, JSON.stringify({ panelLayout, appText, rulesList, blockLayout }));
      } catch {
        /* storage full: not needed */
      }
      // Annotations saved from the dev panel: a browser that has none of its own takes the saved ones.
      try {
        if (p.extra.annotations && !localStorage.getItem('chromajong.annotations')) {
          localStorage.setItem('chromajong.annotations', JSON.stringify(p.extra.annotations));
          window.dispatchEvent(new Event('chroma:annotations-loaded'));
        }
      } catch {
        /* ignore */
      }
    }
    if (!(p && p.controls && typeof p.controls === 'object')) return null;
    const ctl = noModes(p.controls as DevVals);
    // One-time change (Leis, 12-25 8:26 PM EST): the main deck is "Cantonese - STUDY". Settings saved before that moment that still name the old default
    // deck (Cantonese) are read as STUDY; any Save after it (a later choice, even Cantonese again) is taken as it is.
    const saved = typeof p.savedAt === 'string' ? Date.parse(p.savedAt) : NaN;
    if (ctl.selectGsMainDeck === 'deck_a0y4kyxufza' && !(saved >= MAIN_STUDY_FROM)) ctl.selectGsMainDeck = STUDY_DECK_ID;
    return ctl;
  } catch {
    return null;
  }
}
/** 2026-12-26 01:26 UTC. */
const MAIN_STUDY_FROM = Date.UTC(2026, 11, 26, 1, 26, 0);

export function initDevSettings(): void {
  if (typeof window === 'undefined') return;
  (window as unknown as { chromaDev: unknown }).chromaDev = {
    set: setDevValue,
    get: () => vals,
    setTextClasses,
    getTextClasses: () => textClasses,
    textClassOf,
    pathOf,
    cacheSaved,
  };
  try {
    const c = localStorage.getItem(DECK_CACHE_KEY);
    if (c) takeRemoteDeck(JSON.parse(c));
  } catch {
    /* ignore */
  }
  try {
    const lc = localStorage.getItem(LAYOUT_CACHE_KEY);
    if (lc) {
      const x = JSON.parse(lc);
      setRemotePanelLayout(x.panelLayout);
      setRemoteAppText(x.appText);
      setRemoteRulesList(x.rulesList);
      setRemoteBlockLayout(x.blockLayout);
    }
  } catch {
    /* ignore */
  }
  const local = read(LOCAL_KEY);
  const cached = read(CACHE_KEY);
  if (cached) setAll(cached);
  if (local) setAll(local); // this browser's own dev panel save wins over the shared copy
  const localTc = readTextClasses(LOCAL_KEY);
  const cachedTc = readTextClasses(CACHE_KEY);
  if (localTc ?? cachedTc) setTextClasses(localTc ?? cachedTc);
  startTextTagger();
  // A Save in another tab of this site shows here too, without a refresh.
  window.addEventListener('storage', (e) => {
    if (e.key !== LOCAL_KEY) return;
    const next = read(LOCAL_KEY);
    if (next) setAll(next);
    const tc = readTextClasses(LOCAL_KEY);
    if (tc) setTextClasses(tc);
  });
  const isLocalHost = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  void (async () => {
    const remote = (await fetchRemote('/api/save-settings')) ?? (isLocalHost ? await fetchRemote(REMOTE) : null);
    markPanelLayoutSettled();
    if (!remote) return;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ controls: remote, extra: { textClasses: remoteTextClasses } }));
    } catch {
      /* storage full: not needed */
    }
    setAll(local ? { ...remote, ...local } : remote);
    if (!localTc && remoteTextClasses) setTextClasses(remoteTextClasses);
  })();
}

// ---------------------------------------------------------------- game setup

export interface DevGame {
  /** Dev panel default of each game setting (only the ones the panel has a value for). */
  def: Partial<{
    PlayerCount: number;
    BotFill: number;
    Preset: 'standard_12' | 'quick_9';
    MinWinPoints: number;
    SpecialCopies: number;
    AllDifferentNextOnly: boolean;
    AllDifferentPoints: boolean;
    ClockEnabled: boolean;
    TurnSeconds: number;
    DrawSeconds: number;
    PauseMs: number;
    ClaimSeconds: number;
    ShowGuide: boolean;
    CenterDiscardPool: boolean;
    CenterSorted: boolean;
    ColorCodeDiscards: boolean;
    Hints: boolean;
  }>;
  /** Settings players cannot change (the lock checkbox is on). */
  lock: Record<string, boolean>;
}

const GAME_KEYS: Array<[keyof DevGame['def'], 'sliderGs' | 'selectGs' | 'chkGs']> = [
  ['PlayerCount', 'sliderGs'],
  ['BotFill', 'sliderGs'],
  // Hand size is not a setting: it comes from the deck in use (a saved old 'Preset' value is ignored).
  ['MinWinPoints', 'sliderGs'],
  ['SpecialCopies', 'sliderGs'],
  ['AllDifferentNextOnly', 'chkGs'],
  ['AllDifferentPoints', 'chkGs'],
  ['ClockEnabled', 'chkGs'],
  ['TurnSeconds', 'sliderGs'],
  ['DrawSeconds', 'sliderGs'],
  ['PauseMs', 'sliderGs'],
  ['ClaimSeconds', 'sliderGs'],
  ['ShowGuide', 'chkGs'],
  ['CenterDiscardPool', 'chkGs'],
  ['CenterSorted', 'chkGs'],
  ['ColorCodeDiscards', 'chkGs'],
  ['Hints', 'chkGs'],
];

const GATED = new Set<string>(['MinWinPoints', 'SpecialCopies', 'AllDifferentNextOnly', 'AllDifferentPoints', 'ShowGuide', 'CenterDiscardPool', 'CenterSorted', 'ColorCodeDiscards', 'Hints', 'HandCheck', 'SetLabels', 'OppSetLabels', 'OppWaits', 'ClockEnabled', 'TurnSeconds', 'DrawSeconds', 'ClaimSeconds', 'PauseMs']);

export function devGame(v: DevVals): DevGame {
  const def: Record<string, unknown> = {};
  const lock: Record<string, boolean> = {};
  for (const [key, prefix] of GAME_KEYS) {
    const x = v[prefix + key];
    if (x === undefined) continue;
    if (key === 'Preset' && x !== 'standard_12' && x !== 'quick_9') continue;
    def[key] = x;
    // A setting not shown to players (its "Show to players" circle is off) is fixed to the dev panel value.
    if (v['chkGsLock' + key] === true || (GATED.has(key) && v['chkGsShow' + key] !== true)) lock[key] = true;
  }
  return { def: def as DevGame['def'], lock };
}

// ---------------------------------------------------------------- UI look

/** Tailwind arbitrary colors the app uses, by the dev panel color control that restyles them. */
const COLOR_MAP: Array<{ id: string; hexes: string[]; def: string }> = [
  { id: 'colorUiBackground', hexes: ['#0C2A1D'], def: '#0C2A1D' },
  { id: 'colorUiPanel', hexes: ['#12392A'], def: '#12392A' },
  { id: 'colorUiPanelAlt', hexes: ['#14402F'], def: '#14402F' },
  { id: 'colorUiAccent', hexes: ['#C48A3F'], def: '#C48A3F' },
  { id: 'colorUiHighlight', hexes: ['#E6A735'], def: '#E6A735' },
  { id: 'colorUiText', hexes: ['#F5F0E1', '#FAF6EE'], def: '#F5F0E1' },
  { id: 'colorUiTextSoft', hexes: ['#BCD6C6', '#D0E4D8', '#DCEBE2'], def: '#BCD6C6' },
  { id: 'colorUiMuted', hexes: ['#8DB8A2', '#8AA99C'], def: '#8DB8A2' },
  { id: 'colorUiDanger', hexes: ['#C82828'], def: '#C82828' },
];
const COLOR_UTILS: Array<[string, string]> = [
  ['bg', 'background-color'],
  ['text', 'color'],
  ['border', 'border-color'],
  ['ring', '--tw-ring-color'],
  ['fill', 'fill'],
  ['stroke', 'stroke'],
  ['from', '--tw-gradient-from'],
  ['via', '--tw-gradient-via'],
  ['to', '--tw-gradient-to'],
];
const RADII: Record<string, number> = { sm: 0.25, md: 0.375, lg: 0.5, xl: 0.75, '2xl': 1, '3xl': 1.5 };


/**
 * Text types of the dev panel's UI > Text group, in CSS order (later rules win ties): each is a selector for the
 * kind of text it restyles.
 */
const TEXT_TYPES: Array<{ key: string; sel: string }> = [
  // Body: any text in the panels that is not a header, label, button or small print (low specificity, so the others win).
  { key: 'Body', sel: 'html body :is(p, li, td, th, dd, div, span):not(button *, label *, h1 *, h2 *, h3 *, [data-tx], [data-tx] *, [data-txc] *, [data-tsize] *, svg *, .font-display, [data-tx="game-title"], :has([data-tx]))' },
  { key: 'Labels', sel: 'html body label' },
  { key: 'Buttons', sel: 'html body button' },
  { key: 'SmallPrint', sel: 'html body :is([class~="text-[9px]"], [class~="text-[10px]"], [class~="text-[11px]"]):not([data-tx])' },
  { key: 'PageHeader', sel: 'html body h1:not(.font-display)' },
  { key: 'PageOther', sel: 'html body :is(h1 ~ p, [data-tx="page-oth"])' },
  { key: 'PageSub', sel: 'html body :is(h1 + p, [data-tx="page-sub"])' },
  { key: 'PageTertiary', sel: 'html body :is(p:has(+ h1), [data-tx="page-tert"])' },
  { key: 'SubHeader', sel: 'html body :is(h2, h3)' },
  { key: 'SubOther', sel: 'html body :is(h2 ~ p, h3 ~ p, [data-tx="sub-oth"])' },
  { key: 'SubSub', sel: 'html body :is(h2 + p, h3 + p, [data-tx="sub-sub"])' },
  { key: 'SubTertiary', sel: 'html body :is(p:has(+ h2, + h3), [data-tx="sub-tert"])' },
  { key: 'SubSubHeader', sel: 'html body [data-tx="ssh"]' },
  { key: 'SubSubSub', sel: 'html body [data-tx="ssh-sub"]' },
  { key: 'SubSubTertiary', sel: 'html body [data-tx="ssh-tert"]' },
  { key: 'SubSubOther', sel: 'html body [data-tx="ssh-oth"]' },
  { key: 'GameTitle', sel: 'html body :is(span.font-display, .mm-title, [data-tx="game-title"])' },
];

/**
 * The dev panel's own UI is never restyled by the app's text types: it keeps the template's fonts and sizes
 * (its own "Dev Panel" group controls those). Zero specificity, so the text type rules keep their weight.
 */
const NOT_DEV_PANEL = ':not(:where(#dev-panel-host, #dev-panel-host *, .dev-hotkey-modal, .dev-hotkey-modal *, .dev-undock-panel, .dev-undock-panel *))';

// ---------------------------------------------------------------- text family editor

/**
 * Text classes picked by hand in the dev panel's text family editor: `assign` maps a text element (its DOM path) to a
 * text type key, and `custom` holds text types Leis added (they appear in the panel's Text group with the same settings).
 * The element gets data-txc="<key>", which the text type rules below match. Saved with the dev panel settings (extra).
 */
export interface TextClasses {
  assign: Record<string, string>;
  custom: Array<{ key: string; name: string; parent: string }>;
}
let textClasses: TextClasses = { assign: {}, custom: [] };

function normTextClasses(v: unknown): TextClasses | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Partial<TextClasses>;
  const assign: Record<string, string> = {};
  if (o.assign && typeof o.assign === 'object') for (const [k, x] of Object.entries(o.assign)) if (typeof x === 'string' && x) assign[k] = x;
  const custom = Array.isArray(o.custom)
    ? o.custom.filter((c) => c && typeof c.key === 'string' && /^[A-Za-z0-9]+$/.test(c.key)).map((c) => ({ key: c.key, name: String(c.name ?? c.key), parent: String(c.parent ?? '') }))
    : [];
  return { assign, custom };
}
function readTextClasses(key: string): TextClasses | null {
  try {
    const raw = localStorage.getItem(key);
    const p = raw ? JSON.parse(raw) : null;
    return p && p.extra ? normTextClasses(p.extra.textClasses) : null;
  } catch {
    return null;
  }
}
export function setTextClasses(v: unknown): void {
  const t = normTextClasses(v);
  if (!t) return;
  textClasses = t;
  applyUiOverrides();
  scheduleTag();
  storeChanged();
}

const DEV_UI = '#dev-panel-host, .dev-hotkey-modal, .dev-undock-panel';
/** A stable-ish CSS path for a page element (ids where the app has them, else tag + position under its parent). */
export function pathOf(el: Element): string {
  const parts: string[] = [];
  let e: Element | null = el;
  while (e && e !== document.body && e !== document.documentElement) {
    const parent: Element | null = e.parentElement;
    if (!parent) break;
    if (e.id && /^[A-Za-z][\w-]*$/.test(e.id) && !/\d{3,}/.test(e.id)) {
      parts.unshift('#' + e.id);
      return parts.join(' > ');
    }
    const tag = e.tagName.toLowerCase();
    const same = Array.from(parent.children).filter((c) => c.tagName === e!.tagName);
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(e) + 1})` : tag);
    e = parent;
  }
  parts.unshift('body');
  return parts.join(' > ');
}

/** The text type an element shows as: its hand-picked class, else the first built-in type whose rule matches it. */
export function textClassOf(el: Element): { key: string; how: 'assigned' | 'auto' | 'inherited' | 'none'; from?: Element } {
  const own = (x: Element): { key: string; how: 'assigned' | 'auto' } | null => {
    const a = x.getAttribute('data-txc');
    if (a) return { key: a, how: 'assigned' };
    for (let i = TEXT_TYPES.length - 1; i >= 0; i--) {
      try {
        if (x.matches(TEXT_TYPES[i].sel)) return { key: TEXT_TYPES[i].key, how: 'auto' };
      } catch {
        /* selector the browser can't test */
      }
    }
    return null;
  };
  const mine = own(el);
  if (mine) return mine;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const up = own(p);
    if (up) return { key: up.key, how: 'inherited', from: p };
  }
  return { key: '', how: 'none' };
}

let tagQueued = false;
function tagNow() {
  tagQueued = false;
  const want = new Map<Element, string>();
  for (const [path, key] of Object.entries(textClasses.assign)) {
    try {
      const el = document.querySelector(path);
      if (el && !el.closest(DEV_UI)) want.set(el, key);
    } catch {
      /* bad path */
    }
  }
  document.querySelectorAll('[data-txc]').forEach((el) => {
    if (!want.has(el) && !el.closest(DEV_UI)) el.removeAttribute('data-txc');
  });
  want.forEach((k, el) => {
    if (el.getAttribute('data-txc') !== k) el.setAttribute('data-txc', k);
  });
}
function scheduleTag() {
  if (tagQueued || typeof requestAnimationFrame === 'undefined') return;
  tagQueued = true;
  requestAnimationFrame(tagNow);
}
function startTextTagger() {
  const go = () => {
    // Attributes are not watched, so tagging never triggers itself.
    new MutationObserver(scheduleTag).observe(document.body, { childList: true, subtree: true });
    scheduleTag();
  };
  if (document.body) go();
  else document.addEventListener('DOMContentLoaded', go, { once: true });
}

let styleEl: HTMLStyleElement | null = null;
export function applyUiOverrides(): void {
  if (typeof document === 'undefined') return;
  const css: string[] = [];
  for (const c of COLOR_MAP) {
    const v = vals[c.id];
    if (typeof v !== 'string' || v.toLowerCase() === c.def.toLowerCase()) continue;
    for (const hex of c.hexes) {
      for (const [util, prop] of COLOR_UTILS) css.push(`[class~="${util}-[${hex}]" i]{${prop}:${v} !important}`);
    }
    if (c.id === 'colorUiBackground') css.push(`html body{background-color:${v}}`);
    if (c.id === 'colorUiText') css.push(`html body{color:${v}}`);
  }
  const scale = Number(vals.sliderUiScale);
  if (Number.isFinite(scale) && scale !== 100) css.push(`html{font-size:${(16 * scale) / 100}px}`);
  const tile = Number(vals.sliderUiTileScale);
  if (Number.isFinite(tile) && tile !== 100) css.push(`[data-tsize]{zoom:${tile / 100}}`);
  const baseTile = Number.isFinite(tile) && tile > 0 ? tile : 100;
  for (const [k, role] of [['OppHand', 'oppHand'], ['OppExposed', 'oppExposed'], ['PlayerHand', 'playerHand'], ['PlayerExposed', 'playerExposed'], ['Discard', 'discard'], ['Latest', 'latest'], ['Drawn', 'drawn']]) {
    const r = Number(vals['sliderUiTile' + k]);
    if (Number.isFinite(r) && r > 0 && r !== 100) css.push(`[data-trole="${role}"]{zoom:${((baseTile * r) / 10000).toFixed(4)}}`);
  }
  for (const [id, place, attr] of [['sliderUiTileDeckPanel', 'deckPanel', 'tgroup'], ['sliderUiTileDeckPanelB', 'deckPanel', 'tgroupb'], ['sliderUiTileDeckSets', 'deckPanel', 'tgroupset'], ['sliderUiTileHowTo', 'howTo', 'tgroup'], ['sliderUiTileHowToB', 'howTo', 'tgroupb'], ['sliderUiTileHowToB', 'howTo', 'tgroupset'], ['sliderUiTileFullDeck', 'fullDeck', 'tgroup'], ['sliderUiInfoTiles', 'deckPanel', 'tinfo']]) {
    const own = Number.isFinite(Number(vals[id])) && Number(vals[id]) > 0 ? Number(vals[id]) : null;
    // Set displays without a saved size of their own look like the hand displays did before they were split.
    const r = own ?? (id === 'sliderUiTileDeckSets' && Number(vals.sliderUiTileDeckPanelB) > 0 ? Number(vals.sliderUiTileDeckPanelB) : 100);
    // The startup panel's tiles start at half size (100% on this slider = that half size).
    // B (example) tiles are the same size as the A tiles of their panel at 100%.
    const z = place === 'deckPanel' ? r / 200 : r / 100;
    // Objects of the startup panels are drawn through a portal into the panel's host, outside the data-tileplace element.
    const host = place === 'deckPanel' ? `,[data-block-host="deck"] [data-${attr}]` : '';
    // --fit-own (tileFit.ts: a panel narrower than its tile displays scales them down further, 1 when there is room).
    css.push(`[data-tileplace="${place}"] [data-${attr}]${host}{zoom:calc(${z.toFixed(4)} * var(--fit-own, 1))}`);
  }
  // Tile and set spacing of the tile displays (dev panel UI > Sizes): custom properties the displays read, with today's values as their fallbacks.
  const sp = (id: string): string | null => (vals[id] !== undefined && vals[id] !== '' && Number.isFinite(Number(vals[id])) ? `${Number(vals[id])}px` : null);
  // Gaps are plain rules on [data-g] elements (not inherited custom properties): changing one restyles only those elements, so a slider drag does not restyle every tile.
  const gapRules = (scope: string[] | null, tg: number, sg: number, st: number) => {
    const rules: Array<[string, string, string]> = [
      ['ht', 'column-gap', `${tg}px`], ['ht2', 'column-gap', `${tg * 2}px`], ['hs', 'column-gap', `calc(${sg}px * var(--fit-hand, 1))`], ['hs2', 'column-gap', `calc(${sg * 2}px * var(--fit-hand, 1))`],
      ['st', 'column-gap', `${st}px`], ['stp', 'column-gap', `max(2px, calc(${st}px * var(--pd-sp, 1)))`],
    ];
    for (const [k, prop, v] of rules) css.push(`${scope ? scope.map((x) => `${x} [data-g="${k}"]`).join(',') : `[data-g="${k}"]`}{${prop}:${v}}`);
  };
  const num = (id: string, d: number) => (sp(id) ? Number(vals[id]) : d);
  gapRules(null, 2, 4, 6);
  css.push('[data-g="ft"]{column-gap:6px}[data-g="ftg"]{gap:6px}[data-g="fs"]{column-gap:12px}');
  gapRules(['[data-block-host="deck"]', '[data-tileplace="deckPanel"]'], num('sliderUiHandTileGap', 2), num('sliderUiHandSetGap', 4), num('sliderUiSetTileGap', 6));
  gapRules(['[data-tileplace="howTo"]'], num('sliderUiHowHandTileGap', 2), num('sliderUiHowHandSetGap', 4), num('sliderUiHowSetTileGap', 6));
  {
    const ft = num('sliderUiFullTileGap', 6);
    const fs = num('sliderUiFullSetGap', 12);
    const h = '[data-block-host="fulldeck"]';
    css.push(`${h} [data-g="ft"]{column-gap:${ft}px}${h} [data-g="ftg"]{gap:${ft}px}${h} [data-g="fs"]{column-gap:${fs}px}`);
  }
  const sk = Number(vals.sliderUiSketchWidth);
  if (Number.isFinite(sk) && sk > 0 && sk !== 1400) css.push(`[data-sketcher-main]{max-width:${sk}px}`);
  const round = Number(vals.sliderUiRadius);
  if (Number.isFinite(round) && round !== 100) {
    css.push(`:root{${Object.entries(RADII).map(([k, r]) => `--radius-${k}:${((r * round) / 100).toFixed(3)}rem`).join(';')}}`);
  }
  const allTypes = [
    ...TEXT_TYPES.map((t) => ({ key: t.key, sel: `${t.sel}:not([data-txc])${NOT_DEV_PANEL}, html body [data-txc="${t.key}"]${NOT_DEV_PANEL}` })),
    ...textClasses.custom.map((c) => ({ key: c.key, sel: `html body [data-txc="${c.key}"]${NOT_DEV_PANEL}` })),
  ];
  for (const t of allTypes) {
    const decl: string[] = [];
    const font = vals['selectUiFont' + t.key];
    if (typeof font === 'string' && font) decl.push(`font-family:"${font}",system-ui,sans-serif !important`);
    const size = Number(vals['sliderUiSize' + t.key]);
    if (Number.isFinite(size) && size > 0) decl.push(`font-size:${size}px !important`);
    const weight = Number(vals['sliderUiWeight' + t.key]);
    if (Number.isFinite(weight) && weight > 0) decl.push(`font-weight:${weight} !important`);
    const ls = Number(vals['sliderUiSpacing' + t.key]);
    if (Number.isFinite(ls) && ls > -2) decl.push(`letter-spacing:${ls}px !important`);
    if (vals['chkUiItalic' + t.key] === true) decl.push('font-style:italic !important');
    if (vals['chkUiUpper' + t.key] === true) decl.push('text-transform:uppercase !important');
    else if (vals['chkUiLower' + t.key] === true) decl.push('text-transform:lowercase !important');
    else if (vals['chkUiCaps' + t.key] === true) decl.push('text-transform:capitalize !important');
    if (decl.length) css.push(`${t.sel}{${decl.join(';')}}`);
  }
  if (css.length === 0 && !styleEl) return;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'chroma-dev-overrides';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = css.join('\n');
}

// ---------------------------------------------------------------- the panel itself (dev only)

/**
 * The panel's files (css, html, three scripts) are NOT loaded at startup. In dev mode only a plain DEV button is shown;
 * the first click on it (or on SAVE) loads the panel. DEV then opens it; SAVE loads it closed, waits for the saved settings, and saves.
 */
let panelLoad: Promise<void> | null = null;
const STUB_ID = 'devToggleBtn';
function loadScript(src: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`could not load ${src}`));
    document.body.appendChild(s);
  });
}
/** Loads the dev panel once. open=false keeps it hidden (the panel itself is visible by default in dev mode). */
export function loadDevPanel(open: boolean): Promise<void> {
  if (panelLoad) {
    if (open) panelLoad = panelLoad.then(() => showDevPanel());
    return panelLoad;
  }
  panelLoad = (async () => {
    try {
      const [css, html] = await Promise.all([fetch('/devpanel/dev-panel.css').then((r) => r.text()), fetch('/devpanel/dev-panel.html').then((r) => r.text())]);
      document.getElementById(STUB_ID)?.remove(); // the panel brings its own DEV button
      const style = document.createElement('style');
      style.id = 'dev-panel-css';
      style.textContent = css;
      document.head.appendChild(style);
      const host = document.createElement('div');
      host.id = 'dev-panel-host';
      host.innerHTML = html;
      if (!open) host.querySelector('#devPanel')?.classList.add('hidden');
      document.body.appendChild(host);
      for (const src of ['/devpanel/chroma-identity-panel.js', '/devpanel/chroma-dev-settings.js', '/devpanel/dev-panel.js']) await loadScript(src);
      if (!open) document.getElementById('devPanel')?.classList.add('hidden');
      else {
        // The panel's own restore may leave it hidden: opening is what the click asked for.
        showDevPanel();
        const st = () => (window as unknown as { chromaSettingsStatus?: { load: string } }).chromaSettingsStatus?.load;
        for (let i = 0; i < 50 && st() !== 'ok' && st() !== 'failed'; i++) await new Promise((r) => setTimeout(r, 100));
        showDevPanel();
      }
    } catch (e) {
      console.warn('dev panel not loaded', e);
      panelLoad = null;
      throw e;
    }
  })();
  return panelLoad;
}
function showDevPanel() {
  document.getElementById('devPanel')?.classList.remove('hidden');
}
export const devPanelLoaded = () => panelLoad !== null;

export function loadDevPanelIfAllowed(): void {
  if (typeof window === 'undefined') return;
  const allowed =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    new URLSearchParams(window.location.search).get('dev') === '1';
  if (!allowed) return;
  document.documentElement.classList.add('dev-mode');
  const b = document.createElement('button');
  b.id = STUB_ID;
  b.textContent = 'DEV';
  b.setAttribute('data-no-apptext', '');
  b.style.cssText =
    'position:fixed;bottom:10px;right:10px;z-index:100000;background:var(--dev-accent-color,#0ff);color:#000;border:none;border-radius:4px;padding:6px 10px;font-family:monospace;font-size:11px;font-weight:bold;cursor:pointer;opacity:0.85';
  b.addEventListener('click', () => {
    b.textContent = 'LOADING...';
    void loadDevPanel(true).catch(() => { b.textContent = 'DEV'; });
  });
  document.body.appendChild(b);
}
