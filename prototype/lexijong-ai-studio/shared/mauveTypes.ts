export type TileColor = 'red' | 'blue' | 'yellow';
export type TileCount = 1 | 2 | 3;
export type StandardTileShape = 'circle' | 'triangle' | 'square';
export type SpecialTileShape = 'clover' | 'moon' | 'sun';
export type TileShape = StandardTileShape | SpecialTileShape;

// Canonical key format: `${color}_${count}_${shape}` (27 standard + 3 special = 30 combinations).
// Fill was dropped in the 3-property deck (color, number, shape).
// The Set Sketcher can build other decks (more properties, numbers, shapes), so the type is a plain string.
export type TileTypeKey = string;

export type MauveSetKind =
  | 'pure_triple' // 3/3 properties match (3 identical tiles), any player may Pong
  | 'set_2same'   // 2 properties match, 1 all different, next player only
  | 'set_1same'   // 1 property matches, 2 all different, next player only
  | 'set_0same';  // nothing matches, all 3 all different (optional), next player only

export type MauveSortAxis = 'color' | 'count' | 'shape';

export type MauvePresetId = 'standard_12' | 'quick_9';

import type { HkSeat, HkTable } from './hkMahjong.ts';

export interface MauveRuleConfig {
  /** Real Hong Kong Mahjong only (hkMahjong.ts): who deals and the prevailing wind. */
  hk?: HkTable;
  /** Set only on a per-player copy (hkRuleFor): that player's seat wind and flowers. */
  hkSeat?: HkSeat;
  presetId: MauvePresetId;
  targetTiles: number;
  minWinPoints: number;
  /** Set only on a per-player copy (see ruleForPlayer in identity.ts): lets win checks count that player's identity bonus toward the minimum. */
  identityMin?: { state: IdentityState; playerIndex: number };
  /** Most points any win can be worth; higher totals are clamped. A hand dealt complete pays the deck's own number instead (DeckScoring.dealtWin), under this cap. */
  maxPoints: number;
  copiesPerTile: number;
  specialCopiesPerTile: number;
  allDifferentNextPlayerOnly: boolean;
  /** Optional "all different" set kind is enabled (counts as a set). */
  allDifferentCountsPoints: boolean;
}

export interface MauveTile {
  id: string;
  color: TileColor;
  count: TileCount;
  shape: TileShape;
  special?: SpecialTileShape;
  key: TileTypeKey;
}

export interface MauveExposedMeld {
  id: string;
  setKind: MauveSetKind;
  label: string;
  points: number;
  tiles: MauveTile[];
  claimedKey: TileTypeKey;
  fromPlayerId: string;
  /** A Triple upgraded to 4 tiles with a self-drawn 4th tile (+1 point; draw a replacement tile). */
  kong?: boolean;
  /** Made from the player's own concealed hand, so it does not break the concealed bonus. */
  concealedKong?: boolean;
}

export interface MauvePlayerState {
  id: string;
  name: string;
  isBot: boolean;
  seatIndex: number;
  connected: boolean;
  concealedCount: number;
  concealedHand: MauveTile[];
  /** Real Hong Kong Mahjong: flowers and seasons set aside, face up (each was replaced by a tile from the wall). */
  flowers?: MauveTile[];
  concealedBreaks: number[];
  exposedMelds: MauveExposedMeld[];
  discards: MauveTile[];
  score: number;
  ready: boolean;
  /** Hand locked in while one tile from winning: no changes, only a winning draw ends it. */
  locked?: boolean;
  /** Tiles this player has drawn from the wall this round (replacement draws included). */
  draws?: number;
  /** The draw count when the hand was locked (the draw of the lock turn counts). */
  lockedDraws?: number;
  /** Sorted tile keys of the hand at the moment it was locked; only the other tile may be discarded. */
  lockedKeys?: string[];
  /** The tile just drawn (always the last tile of the hand, shown apart from the rest). Opponents only see that one exists. */
  newTileId?: string | null;
  /**
   * Order of the hand as opaque per-tile tokens (no faces, no real ids), so opponents can watch
   * tiles being rearranged. Filled in by the server when it sends state to other players.
   */
  concealedOrder?: string[];
}

export interface MauvePendingDiscard {
  tile: MauveTile;
  fromPlayerId: string;
  fromPlayerName: string;
  nextClockwisePlayerId: string;
  turnNumber: number;
  passedPlayerIds: string[];
  claimExpiresAt: number;
  /** Where the tile came from in the discarder's hand: position among the other tiles, or the newly drawn tile. */
  fromSlot?: number;
  fromNew?: boolean;
}

export interface MauveSetBreakdown {
  setKind: MauveSetKind;
  label: string;
  points: number;
  tiles: MauveTile[];
  isExposed: boolean;
}

export interface MauveWinBreakdown {
  winnerId: string;
  winnerName: string;
  sets: MauveSetBreakdown[];
  winType: 'self_draw' | 'claim_win' | 'wall_draw';
  /** Won with the "Truly Bad Hand" jackpot. */
  isJackpotWin?: boolean;
  dealtByPlayerId?: string;
  dealtByPlayerName?: string;
  /** Base points from the sets themselves (0 under the current scoring brief). */
  setPoints: number;
  concealedBonus: number;
  selfDrawBonus: number;
  /** +2 when the winning hand was locked in. */
  lockedBonus?: number;
  handBonuses?: Array<{ label: string; points: number }>;
  totalAwarded: number;
  /** Who paid the winner. Self-draw: all others split; claimed discard: the discarder pays it all. */
  payments?: Array<{ playerId: string; playerName: string; amount: number }>;
}

export interface MauveDiscardRecord {
  tile: MauveTile;
  playerId: string;
  playerName: string;
  seatIndex: number;
  seq: number;
  fromSlot?: number;
  fromNew?: boolean;
}

export interface MauveLogEntry {
  id: string;
  text: string;
  tone: 'neutral' | 'claim' | 'win' | 'draw';
  timestamp: number;
}

import type { MauveClockConfig } from './mauveClock.ts';
import type { IdentityState } from './identity.ts';

export interface MauveRoomState {
  gameKind: 'mauve';
  roomId: string;
  playMode: 'solo' | 'online' | 'pass_and_play';
  ruleConfig: MauveRuleConfig;
  showRulesOnScreen: boolean;
  helperByPlayer: Record<string, boolean>;
  centerDiscardPool: boolean;
  centerDiscardSorted: boolean;
  colorCodeDiscardsByPlayer: boolean;
  maxPlayers: number;
  hostPlayerId: string;
  phase: 'LOBBY' | 'TURN_DRAW' | 'TURN_DISCARD' | 'CLAIM_WINDOW' | 'ROUND_OVER';
  roundNumber: number;
  /** Seat / rolled identities of this round (dev panel group "Identity & Dealer"); absent while that is off. */
  identity?: IdentityState;
  /** Who was drawn to deal first in this game; absent when nobody drew for it. */
  firstDealer?: number;
  turnNumber: number;
  /** Set when a discard was claimed as a set: until the claimer discards, a win is a claimed-discard win (the discarder pays, no self-draw bonus). */
  claimedMeldFrom?: { turn: number; fromPlayerId: string };
  /** Shown to the player for a few seconds, e.g. when a bot's claim outranked theirs. */
  claimNotice?: { text: string; at: number };
  activePlayerIndex: number;
  players: MauvePlayerState[];
  wallCount: number;
  initialTileCounts: Record<TileTypeKey, number>;
  discardHistory: MauveDiscardRecord[];
  /** Time (ms epoch) before which nobody may draw: the pause after a discard. */
  drawUnlockAt?: number;
  /** Lobby clock settings (see mauveClock.ts). */
  clock?: MauveClockConfig;
  /** When the active player's clock runs out (ms epoch); 0 = no clock running. */
  turnDeadline?: number;
  /** Sender's clock when the state was sent, so clients can correct for clock skew. */
  serverNow?: number;
  /** Server only: salt for the opaque hand-order tokens. Never sent to players. */
  tokenSalt?: string;
  pendingDiscard: MauvePendingDiscard | null;
  winBreakdown: MauveWinBreakdown | null;
  logs: MauveLogEntry[];
}

export interface MauveMeldOption {
  setKind: MauveSetKind;
  label: string;
  points: number;
  claimScope: 'any_pong' | 'next_only' | 'any_all_diff';
  usedConcealedIds: string[];
  tiles: MauveTile[];
}

export interface MauveWaitSuggestion {
  key: TileTypeKey;
  color: TileColor;
  count: TileCount;
  shape: TileShape;
  special?: SpecialTileShape;
  remainingInUnseen: number;
  bestSetPoints: number;
  meetsThreshold: boolean;
  isJackpotWin?: boolean;
  sets: Array<{ setKind: MauveSetKind; label: string; points: number; tiles: MauveTile[] }>;
}

export interface MauveComboGroup {
  setKind: MauveSetKind | 'pair_hint';
  label: string;
  points: number;
  tileIds: string[];
  isComplete: boolean;
  neededKeys: TileTypeKey[];
}

export interface MauveHandComboOption {
  groups: MauveComboGroup[];
  leftoverTileIds: string[];
  orderedTileIds: string[];
  breaks: number[];
  totalSetPoints: number;
  matchedCount: number;
  meetsThreshold: boolean;
}

export type MauveClientWsMessage =
  | {
      type: 'mauve_create_room';
      playerName: string;
      presetId: MauvePresetId;
      minWinPoints?: number;
      maxPoints?: number;
      specialCopiesPerTile?: number;
      allDifferentNextPlayerOnly?: boolean;
      allDifferentCountsPoints?: boolean;
      maxPlayers: number;
      botFill: number;
      showRulesOnScreen?: boolean;
      defaultHelper?: boolean;
      centerDiscardPool?: boolean;
      centerDiscardSorted?: boolean;
      colorCodeDiscardsByPlayer?: boolean;
      clock?: Partial<MauveClockConfig>;
    }
  | { type: 'mauve_join_room'; roomId: string; playerName: string; playerId?: string }
  | {
      type: 'mauve_update_room_settings';
      presetId?: MauvePresetId;
      minWinPoints?: number;
      maxPoints?: number;
      specialCopiesPerTile?: number;
      allDifferentNextPlayerOnly?: boolean;
      allDifferentCountsPoints?: boolean;
      maxPlayers?: number;
      showRulesOnScreen?: boolean;
      centerDiscardPool?: boolean;
      centerDiscardSorted?: boolean;
      colorCodeDiscardsByPlayer?: boolean;
      clock?: Partial<MauveClockConfig>;
      toggleHelperForPlayerId?: string;
    }
  | { type: 'mauve_add_bot' }
  | { type: 'mauve_remove_bot'; botId: string }
  | { type: 'mauve_start_game' }
  | { type: 'mauve_draw_tile' }
  | { type: 'mauve_discard_tile'; tileId: string; lock?: boolean }
  | { type: 'mauve_add_kong' }
  | { type: 'mauve_declare_win' }
  | { type: 'mauve_claim_win' }
  | { type: 'mauve_claim_meld'; setKind: MauveSetKind; usedConcealedIds: string[] }
  | { type: 'mauve_pass_claim' }
  | { type: 'mauve_reorder_hand'; tileIds: string[]; breaks?: number[] }
  | { type: 'mauve_next_round' };

export type MauveServerWsMessage =
  | { type: 'mauve_room_joined'; roomId: string; playerId: string; state: MauveRoomState }
  | { type: 'mauve_state_update'; state: MauveRoomState }
  | { type: 'mauve_error'; message: string };

/** Pause after a discard before the next player may draw, so everyone can watch the tile land. */
export const MAUVE_DISCARD_PAUSE_MS = 1500;

/** "4 sets" for a 12-tile hand, "4 sets + pair" for 14. */
export function handSetsLabel(targetTiles: number): string {
  const n = Math.floor(targetTiles / 3);
  return `${n} ${n === 1 ? 'set' : 'sets'}${targetTiles % 3 === 2 ? ' + pair' : ''}`;
}
