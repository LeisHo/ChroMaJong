import { useSyncExternalStore } from 'react';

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
type RemoteDeck = { id: string; name: string; workspace: Record<string, unknown> };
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

const read = (key: string): DevVals | null => {
  try {
    const raw = localStorage.getItem(key);
    const p = raw ? JSON.parse(raw) : null;
    return p && typeof p === 'object' && p.controls && typeof p.controls === 'object' ? (p.controls as DevVals) : null;
  } catch {
    return null;
  }
};

async function fetchRemote(url: string): Promise<DevVals | null> {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    const p = await r.json();
    if (p && p.extra) {
      takeRemoteDeck(p.extra.mainDeck);
      takeRemoteVisuals(p.extra.visuals);
    }
    return p && p.controls && typeof p.controls === 'object' ? (p.controls as DevVals) : null;
  } catch {
    return null;
  }
}

export function initDevSettings(): void {
  if (typeof window === 'undefined') return;
  (window as unknown as { chromaDev: unknown }).chromaDev = { set: setDevValue, get: () => vals };
  try {
    const c = localStorage.getItem(DECK_CACHE_KEY);
    if (c) takeRemoteDeck(JSON.parse(c));
  } catch {
    /* ignore */
  }
  const local = read(LOCAL_KEY);
  const cached = read(CACHE_KEY);
  if (cached) setAll(cached);
  if (local) setAll(local); // this browser's own dev panel save wins over the shared copy
  const isLocalHost = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  void (async () => {
    const remote = (await fetchRemote('/api/save-settings')) ?? (isLocalHost ? await fetchRemote(REMOTE) : null);
    if (!remote) return;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ controls: remote }));
    } catch {
      /* storage full: not needed */
    }
    setAll(local ? { ...remote, ...local } : remote);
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
  }>;
  /** Settings players cannot change (the lock checkbox is on). */
  lock: Record<string, boolean>;
}

const GAME_KEYS: Array<[keyof DevGame['def'], 'sliderGs' | 'selectGs' | 'chkGs']> = [
  ['PlayerCount', 'sliderGs'],
  ['BotFill', 'sliderGs'],
  ['Preset', 'selectGs'],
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
];

export function devGame(v: DevVals): DevGame {
  const def: Record<string, unknown> = {};
  const lock: Record<string, boolean> = {};
  for (const [key, prefix] of GAME_KEYS) {
    const x = v[prefix + key];
    if (x === undefined) continue;
    if (key === 'Preset' && x !== 'standard_12' && x !== 'quick_9') continue;
    def[key] = x;
    if (v['chkGsLock' + key] === true) lock[key] = true;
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
  { key: 'Body', sel: 'html body :is(p, li, td, th, dd, div, span):not(button *, label *, h1 *, h2 *, h3 *, [data-tx], [data-tx] *, [data-tsize] *, svg *, .font-display, [data-tx="game-title"], :has([data-tx]))' },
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
  const round = Number(vals.sliderUiRadius);
  if (Number.isFinite(round) && round !== 100) {
    css.push(`:root{${Object.entries(RADII).map(([k, r]) => `--radius-${k}:${((r * round) / 100).toFixed(3)}rem`).join(';')}}`);
  }
  for (const t of TEXT_TYPES) {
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
    if (vals['chkUiCaps' + t.key] === true) decl.push('text-transform:capitalize !important');
    if (decl.length) css.push(`${t.sel}${NOT_DEV_PANEL}{${decl.join(';')}}`);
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

export function loadDevPanelIfAllowed(): void {
  if (typeof window === 'undefined') return;
  const allowed =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    new URLSearchParams(window.location.search).get('dev') === '1';
  if (!allowed) return;
  document.documentElement.classList.add('dev-mode');
  void (async () => {
    try {
      const [css, html] = await Promise.all([fetch('/devpanel/dev-panel.css').then((r) => r.text()), fetch('/devpanel/dev-panel.html').then((r) => r.text())]);
      const style = document.createElement('style');
      style.id = 'dev-panel-css';
      style.textContent = css;
      document.head.appendChild(style);
      const host = document.createElement('div');
      host.id = 'dev-panel-host';
      host.innerHTML = html;
      document.body.appendChild(host);
      for (const src of ['/devpanel/chroma-dev-settings.js', '/devpanel/dev-panel.js']) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement('script');
          s.src = src;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error(`could not load ${src}`));
          document.body.appendChild(s);
        });
      }
    } catch (e) {
      console.warn('dev panel not loaded', e);
    }
  })();
}
