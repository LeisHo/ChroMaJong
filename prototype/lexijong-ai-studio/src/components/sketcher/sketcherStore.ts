import type { ConstructorSpec, DeckSpec, PropName } from '../../../shared/mauveProbability.ts';
import type { TileTypeKey } from '../../../shared/mauveTypes.ts';
import type { DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import type { TileLook } from './tileLook.ts';

export interface PlacedTile {
  uid: string;
  key: TileTypeKey;
  x: number;
  y: number;
}

export type StudyKind = 'set' | 'hand';

export interface StudyRow {
  id: string;
  name: string;
  /** Sets mode: the tiles form one set (or group). Hands mode: gaps between tiles split the hand into groups. */
  kind?: StudyKind;
  /** Tiles this row is meant to hold (set: size of the set, hand: hand size). Defaults: set 3, hand = Deal size. */
  handSize?: number;
  /** Set rows: the point value you give this set (blank = the game's own value). */
  points?: number;
  /** Set rows: who may claim a discard to make this set (blank = the game's own rule). */
  claim?: 'any' | 'next' | 'none';
  /** Set rows of 4+: draw a tile after exposing it / may expose it on your own turn (unchecked by default). */
  drawExtra?: boolean;
  exposeOnTurn?: boolean;
  /** One time (12-22): "can be exposed on turn" was switched on for this Specials row; set so a later choice is never overridden. */
  exposeSeeded?: boolean;
  /** Switched off: not part of the deck's rules (no points, claims or win checks); odds can still be calculated. */
  off?: boolean;
  /** Public description (text for players, for building displays later) and the user's own private description of what this set / hand should be. */
  description?: string;
  userDescription?: string;
  /** An example started with Add example that does not hold all its tiles yet. */
  unfinished?: boolean;
  /** Tiles whose type is not in the current deck: kept here (never deleted) and put back if the type returns. */
  parked?: Array<{ uid: string; key: TileTypeKey; x: number }>;
  tiles: Array<{ uid: string; key: TileTypeKey; x: number }>;
}

export interface ConstructorStudy {
  id: string;
  name: string;
  kind?: StudyKind;
  /** Sets mode: the point value you give this set type (blank = the game's own value). */
  points?: number;
  /** Left out of the automatic points-from-probability scaling when false (default: included). */
  autoPoints?: boolean;
  /** Sets mode: who may claim a discard to complete this set type (blank = the game's own rule). Only for 3-tile sets. */
  claim?: 'any' | 'next' | 'none';
  /** Set types of 4+ tiles: draw a tile after exposing it / may expose it on your own turn (unchecked by default). */
  drawExtra?: boolean;
  exposeOnTurn?: boolean;
  /** Switched off: not part of the deck's rules (no points, claims or win checks); odds can still be calculated. */
  off?: boolean;
  /** Public description: optional text for players, shown in the startup page's deck panel and in How to play. */
  description?: string;
  /** User's description: Leis's private, longer notes on what this type should be (compared with its rules later). Never shown to players, never saved with the main deck, not part of any calculation key. */
  userDescription?: string;
  /** Examples made by hand inside this type's card (each a list of groups of tile keys). */
  manual?: string[][][];
  /** Set once the one-time default for the 4-tile set types had its turn. */
  migrated4?: boolean;
  spec: ConstructorSpec;
}

export interface Workspace {
  version: 1;
  /** Properties, extra tiles and specials of this deck (default: color / number / shape, 27 types + Clover, Moon, Sun). */
  config?: DeckConfig;
  /** Scoring rules of this deck (default: the game's). */
  scoring?: DeckScoring;
  deck: DeckSpec;
  dealSize: number;
  showDuplicates: boolean;
  sortOrder: PropName[];
  /** Tile pool as a matrix: on/off and the axis properties. */
  matrix?: { on: boolean; x: PropName; y: PropName };
  /** Which kind of study is shown: sets or hands. */
  mode?: 'sets' | 'hands';
  display?: PlacedTile[];
  /** This deck's own tile look (colors, borders, shapes, fills, 3D, patterns); a deck without one shows the picked tile style. */
  tileLook?: TileLook;
  rows: StudyRow[];
  constructors: ConstructorStudy[];
}

export interface SavedStudy {
  id: string;
  name: string;
  savedAt: string;
  workspace: Workspace;
}

const WS_KEY = 'mauvejaune.sketcher.workspace.v1';
const STUDIES_KEY = 'mauvejaune.sketcher.studies.v1';

export function makeUid(prefix = 'u'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-3)}`;
}

export function loadWorkspace(): Workspace | null {
  try {
    const raw = localStorage.getItem(WS_KEY);
    if (!raw) return null;
    const ws = JSON.parse(raw) as Workspace;
    return ws && ws.version === 1 ? ws : null;
  } catch {
    return null;
  }
}

export function saveWorkspace(ws: Workspace): void {
  try {
    localStorage.setItem(WS_KEY, JSON.stringify(ws));
  } catch {
    /* storage full or blocked: ignore */
  }
}

export function loadStudies(): SavedStudy[] {
  try {
    const raw = localStorage.getItem(STUDIES_KEY);
    const list = raw ? (JSON.parse(raw) as SavedStudy[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveStudies(list: SavedStudy[]): void {
  try {
    localStorage.setItem(STUDIES_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Accepts a single saved study, a list of them, or a bare workspace. */
export function parseImport(text: string): SavedStudy[] {
  const data = JSON.parse(text);
  const asStudy = (x: any): SavedStudy | null => {
    if (x && x.workspace && x.workspace.version === 1) {
      return { id: makeUid('study'), name: String(x.name ?? 'Imported study'), savedAt: String(x.savedAt ?? new Date().toISOString()), workspace: x.workspace };
    }
    if (x && x.version === 1 && Array.isArray(x.rows)) {
      return { id: makeUid('study'), name: 'Imported study', savedAt: new Date().toISOString(), workspace: x };
    }
    return null;
  };
  if (Array.isArray(data)) return data.map(asStudy).filter((s): s is SavedStudy => Boolean(s));
  if (data && Array.isArray(data.studies)) return data.studies.map(asStudy).filter((s: SavedStudy | null): s is SavedStudy => Boolean(s));
  const one = asStudy(data);
  return one ? [one] : [];
}

// ---------------------------------------------------------------------------
// Deck variants: several named decks, each with its own workspace (tiles, specials, deal size, rules, studies)
// ---------------------------------------------------------------------------

export interface DeckVariant {
  id: string;
  name: string;
  workspace: Workspace;
}
export interface VariantStore {
  activeId: string;
  variants: DeckVariant[];
}
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';

export function loadVariantStore(fallback: () => Workspace): VariantStore {
  try {
    const raw = localStorage.getItem(VARIANTS_KEY);
    if (raw) {
      const st = JSON.parse(raw) as VariantStore;
      if (st && Array.isArray(st.variants) && st.variants.length > 0) {
        return { activeId: st.variants.some((v) => v.id === st.activeId) ? st.activeId : st.variants[0].id, variants: st.variants };
      }
    }
  } catch {
    /* fall through */
  }
  const id = makeUid('deck');
  return { activeId: id, variants: [{ id, name: 'Deck 1', workspace: loadWorkspace() ?? fallback() }] };
}

export function saveVariantStore(st: VariantStore): void {
  try {
    localStorage.setItem(VARIANTS_KEY, JSON.stringify(st));
  } catch {
    /* ignore */
  }
}
