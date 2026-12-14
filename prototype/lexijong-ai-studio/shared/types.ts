export type LexiconThemeId =
  | 'seasons'
  | 'orbit'
  | 'cards'
  | 'coffee'
  | 'colors'
  | 'gems'
  | 'fauna'
  | 'ocean'
  | 'kitchen'
  | 'sentences';

export type LexiconTier = 'Small' | 'Medium' | 'Hard' | 'Hardest';

export type PlayMode = 'solo' | 'online' | 'pass_and_play';

export type GamePhase =
  | 'LOBBY'
  | 'TURN_DRAW'
  | 'TURN_DISCARD'
  | 'CLAIM_WINDOW'
  | 'ROUND_OVER';

export interface Tile {
  id: string;
  letter: string; // 'A'-'Z'
  points: number;
}

export interface ExposedMeld {
  id: string;
  word: string;
  tiles: Tile[];
  claimedLetter: string;
  fromPlayerId: string;
}

export interface PlayerState {
  id: string;
  name: string;
  isBot: boolean;
  seatIndex: number;
  connected: boolean;
  concealedCount: number;
  concealedHand: Tile[]; // Empty for other players when sanitized
  concealedBreaks: number[]; // Indices (1..concealedCount-1) where a visual space precedes the tile
  exposedMelds: ExposedMeld[];
  discards: Tile[];
  score: number;
  ready: boolean;
}

export interface PendingDiscard {
  tile: Tile;
  fromPlayerId: string;
  fromPlayerName: string;
  turnNumber: number;
  passedPlayerIds: string[];
  claimExpiresAt: number;
}

export interface WinBreakdown {
  winnerId: string;
  winnerName: string;
  words: string[];
  tilesByWord: Tile[][];
  winType: 'self_draw' | 'claim_win' | 'wall_draw';
  dealtByPlayerId?: string;
  dealtByPlayerName?: string;
  basePoints: number;
  tilePoints: number;
  concealedBonus: number;
  selfDrawBonus: number;
  totalAwarded: number;
}

export interface DiscardRecord {
  tile: Tile;
  playerId: string;
  playerName: string;
  seatIndex: number;
  seq: number;
}

export interface GameLogEntry {
  id: string;
  text: string;
  tone: 'neutral' | 'claim' | 'win' | 'draw';
  timestamp: number;
}

export interface GameRoomState {
  roomId: string;
  playMode: PlayMode;
  themeId: LexiconThemeId;
  showLexiconOnScreen: boolean;
  wordHelperByPlayer: Record<string, boolean>;
  centerDiscardPool: boolean;
  centerDiscardAlpha: boolean;
  colorCodeDiscardsByPlayer: boolean;
  maxPlayers: number;
  hostPlayerId: string;
  phase: GamePhase;
  roundNumber: number;
  turnNumber: number;
  activePlayerIndex: number;
  players: PlayerState[];
  wallCount: number;
  initialLetterCounts: Record<string, number>;
  discardHistory: DiscardRecord[];
  pendingDiscard: PendingDiscard | null;
  winBreakdown: WinBreakdown | null;
  logs: GameLogEntry[];
}

export interface MeldOption {
  word: string;
  usedConcealedIds: string[];
  tiles: Tile[];
}

export interface WaitSuggestion {
  letter: string;
  remainingInUnseen: number;
  exampleWords: string[];
}

export type TileSlot =
  | { kind: 'tile'; tileId: string }
  | { kind: 'missing'; letter: string };

export interface WordGroupView {
  word: string;
  tileIds: string[];
  isPartial: boolean;
  slots: TileSlot[];
}

export interface HandComboOption {
  words: string[];
  groups: WordGroupView[];
  leftoverTileIds: string[];
  orderedTileIds: string[];
  breaks: number[];
  matchedCount: number;
  isCompleteWin: boolean;
}

export interface PivotWordResult {
  orderedTileIds: string[];
  breaks: number[];
  formedWords: string[];
  groups: WordGroupView[];
}

// WebSocket Protocol Messages
export type ClientWsMessage =
  | {
      type: 'create_room';
      playerName: string;
      themeId: LexiconThemeId;
      maxPlayers: number;
      botFill: number;
      showLexiconOnScreen?: boolean;
      defaultWordHelper?: boolean;
      centerDiscardPool?: boolean;
      centerDiscardAlpha?: boolean;
      colorCodeDiscardsByPlayer?: boolean;
    }
  | { type: 'join_room'; roomId: string; playerName: string; playerId?: string }
  | { type: 'reconnect_room'; roomId: string; playerId: string }
  | {
      type: 'update_room_settings';
      themeId?: LexiconThemeId;
      maxPlayers?: number;
      showLexiconOnScreen?: boolean;
      centerDiscardPool?: boolean;
      centerDiscardAlpha?: boolean;
      colorCodeDiscardsByPlayer?: boolean;
      toggleWordHelperForPlayerId?: string;
    }
  | { type: 'add_bot' }
  | { type: 'remove_bot'; botId: string }
  | { type: 'start_game' }
  | { type: 'draw_tile' }
  | { type: 'discard_tile'; tileId: string }
  | { type: 'skip_discard' }
  | { type: 'declare_win'; orderedWordGroups?: string[][] }
  | { type: 'claim_win' }
  | { type: 'claim_meld'; word: string; usedConcealedIds: string[] }
  | { type: 'pass_claim' }
  | { type: 'reorder_hand'; tileIds: string[]; breaks?: number[] }
  | { type: 'next_round' };

export type ServerWsMessage =
  | { type: 'room_joined'; roomId: string; playerId: string; state: GameRoomState }
  | { type: 'state_update'; state: GameRoomState }
  | { type: 'error'; message: string };
