import 'dotenv/config';
import express from 'express';
import { handleSaves } from './shared/githubSaves.ts';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  chooseBotDiscard,
  createDeckForTheme,
  decideBotClaim,
  findValidMeldsForDiscard,
  findWinningPartition,
  normalizeBreaks,
  remapBreaksAfterRemoval,
} from './shared/gameEngine.ts';
import { LEXICON_THEMES, getLongestLexiconWordLength } from './shared/lexicons.ts';
import type {
  ClientWsMessage,
  ExposedMeld,
  GameLogEntry,
  GameRoomState,
  LexiconThemeId,
  PlayerState,
  ServerWsMessage,
  Tile,
  WinBreakdown,
} from './shared/types.ts';
import type { MauveClientWsMessage } from './shared/mauveTypes.ts';
import {
  broadcastMauveRoom,
  clearMauveRoomTimers,
  handleMauveCreateRoom,
  handleMauveJoinRoom,
  handleMauveRoomMessage,
  mauveRooms,
} from './server/mauveRoomHandler.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOT_NAMES = ['Mei', 'Julian', 'Sora', 'Elena', 'Marcus', 'Koji'];

interface InternalRoom {
  state: GameRoomState;
  wall: Tile[];
  sockets: Map<string, WebSocket>; // playerId -> WebSocket
  pendingClaims: Map<
    string,
    { type: 'win' } | { type: 'meld'; word: string; usedConcealedIds: string[] } | { type: 'pass' }
  >;
  eligibleClaimers: Set<string>;
  timers: Set<ReturnType<typeof setTimeout>>;
}

const rooms = new Map<string, InternalRoom>();

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) || mauveRooms.has(code) ? generateRoomCode() : code;
}

function addLog(room: InternalRoom, text: string, tone: GameLogEntry['tone'] = 'neutral'): void {
  room.state.logs = [
    {
      id: makeId('log'),
      text,
      tone,
      timestamp: Date.now(),
    },
    ...room.state.logs,
  ].slice(0, 24);
}

function sanitizeStateForPlayer(state: GameRoomState, viewerPlayerId: string): GameRoomState {
  return {
    ...state,
    players: state.players.map((p) => ({
      ...p,
      concealedHand:
        p.id === viewerPlayerId || state.phase === 'ROUND_OVER' ? p.concealedHand : [],
    })),
  };
}

function sendToSocket(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: InternalRoom): void {
  for (const [playerId, ws] of room.sockets.entries()) {
    sendToSocket(ws, {
      type: 'state_update',
      state: sanitizeStateForPlayer(room.state, playerId),
    });
  }
}

function scheduleTimeout(room: InternalRoom, fn: () => void, ms: number): ReturnType<typeof setTimeout> {
  const handle = setTimeout(() => {
    room.timers.delete(handle);
    fn();
  }, ms);
  room.timers.add(handle);
  return handle;
}

function clearRoomTimers(room: InternalRoom): void {
  for (const t of room.timers) {
    clearTimeout(t);
  }
  room.timers.clear();
}

function computeWinPoints(
  winner: PlayerState,
  tilesByWord: Tile[][],
  winType: 'self_draw' | 'claim_win',
  dealtBy?: PlayerState
): WinBreakdown {
  const allTiles = tilesByWord.flat();
  const basePoints = 20;
  const tilePoints = allTiles.reduce((s, t) => s + t.points, 0);
  const concealedBonus = winner.exposedMelds.length === 0 ? 15 : 0;
  const selfDrawBonus = winType === 'self_draw' ? 10 : 0;
  const totalAwarded = basePoints + tilePoints + concealedBonus + selfDrawBonus;

  return {
    winnerId: winner.id,
    winnerName: winner.name,
    words: tilesByWord.map((grp) => grp.map((t) => t.letter).join('')),
    tilesByWord,
    winType,
    dealtByPlayerId: dealtBy?.id,
    dealtByPlayerName: dealtBy?.name,
    basePoints,
    tilePoints,
    concealedBonus,
    selfDrawBonus,
    totalAwarded,
  };
}

function dealRound(room: InternalRoom, nextRoundNumber: number): void {
  clearRoomTimers(room);
  room.pendingClaims.clear();
  room.eligibleClaimers.clear();

  const playerCount = room.state.players.length;
  const { deck, initialCounts } = createDeckForTheme(room.state.themeId, playerCount);

  room.state.roundNumber = nextRoundNumber;
  room.state.turnNumber = 1;
  room.state.activePlayerIndex = (nextRoundNumber - 1) % playerCount;
  room.state.initialLetterCounts = initialCounts;
  room.state.discardHistory = [];
  room.state.pendingDiscard = null;
  room.state.winBreakdown = null;
  room.state.phase = 'TURN_DRAW';

  const handSize = LEXICON_THEMES[room.state.themeId].targetTiles - 1;
  for (const player of room.state.players) {
    const hand = deck.splice(0, handSize);
    player.concealedHand = hand;
    player.concealedCount = hand.length;
    player.concealedBreaks = [];
    player.exposedMelds = [];
    player.discards = [];
  }

  room.wall = deck;
  room.state.wallCount = deck.length;

  const starter = room.state.players[room.state.activePlayerIndex];
  addLog(
    room,
    `Round ${nextRoundNumber} dealt (${LEXICON_THEMES[room.state.themeId].name}). ${starter.name} starts.`,
    'neutral'
  );
  broadcastRoom(room);
  maybeRunBotTurn(room);
}

function finishWithWallDraw(room: InternalRoom): void {
  clearRoomTimers(room);
  room.state.phase = 'ROUND_OVER';
  room.state.pendingDiscard = null;
  room.state.winBreakdown = {
    winnerId: '',
    winnerName: 'Wall Exhausted',
    words: [],
    tilesByWord: [],
    winType: 'wall_draw',
    basePoints: 0,
    tilePoints: 0,
    concealedBonus: 0,
    selfDrawBonus: 0,
    totalAwarded: 0,
  };
  addLog(room, 'The tile wall is empty — round ends in an exhaustive draw.', 'neutral');
  broadcastRoom(room);
}

function performDraw(room: InternalRoom, player: PlayerState): void {
  if (room.wall.length === 0) {
    finishWithWallDraw(room);
    return;
  }

  const drawn = room.wall.pop()!;
  room.state.wallCount = room.wall.length;
  player.concealedHand.push(drawn);
  player.concealedCount = player.concealedHand.length;
  room.state.phase = 'TURN_DISCARD';

  addLog(room, `${player.name} drew a tile.`, 'draw');
  broadcastRoom(room);

  if (player.isBot) {
    scheduleTimeout(room, () => {
      if (room.state.phase !== 'TURN_DISCARD') return;
      const winCheck = findWinningPartition(
        player.concealedHand,
        player.exposedMelds,
        room.state.themeId
      );
      if (winCheck) {
        triggerWin(room, player, winCheck.tilesByWord, 'self_draw');
        return;
      }
      if (player.concealedHand.length < getLongestLexiconWordLength(room.state.themeId) - 1) {
        performSkipDiscard(room, player);
        return;
      }
      const chosen = chooseBotDiscard(player, room.state);
      performDiscard(room, player, chosen.id);
    }, 750);
  }
}

function triggerWin(
  room: InternalRoom,
  winner: PlayerState,
  tilesByWord: Tile[][],
  winType: 'self_draw' | 'claim_win',
  dealtBy?: PlayerState
): void {
  clearRoomTimers(room);
  const breakdown = computeWinPoints(winner, tilesByWord, winType, dealtBy);
  winner.score += breakdown.totalAwarded;
  room.state.winBreakdown = breakdown;
  room.state.pendingDiscard = null;
  room.state.phase = 'ROUND_OVER';

  addLog(
    room,
    `${winner.name} wins with ${breakdown.words.join(' · ')} (+${breakdown.totalAwarded} pts)!`,
    'win'
  );
  broadcastRoom(room);
}

function performSkipDiscard(room: InternalRoom, player: PlayerState): void {
  if (room.state.phase !== 'TURN_DISCARD') return;
  const active = room.state.players[room.state.activePlayerIndex];
  if (!active || active.id !== player.id) return;
  const maxWordLen = getLongestLexiconWordLength(room.state.themeId);
  if (player.concealedHand.length >= maxWordLen) return;

  room.state.turnNumber += 1;
  room.state.activePlayerIndex = (room.state.activePlayerIndex + 1) % room.state.players.length;
  room.state.phase = 'TURN_DRAW';
  addLog(room, `${player.name} kept their tile (no discard).`, 'neutral');
  broadcastRoom(room);
  maybeRunBotTurn(room);
}

function performDiscard(room: InternalRoom, player: PlayerState, tileId: string): void {
  const idx = player.concealedHand.findIndex((t) => t.id === tileId);
  if (idx === -1) return;

  const oldLen = player.concealedHand.length;
  const [discarded] = player.concealedHand.splice(idx, 1);
  player.concealedCount = player.concealedHand.length;
  player.concealedBreaks = remapBreaksAfterRemoval(player.concealedBreaks, oldLen, new Set([idx]));

  room.pendingClaims.clear();
  room.eligibleClaimers.clear();

  // Check which other players have a Win Claim or Meld Claim
  const passedIds: string[] = [];
  let hasHumanClaimer = false;

  for (const other of room.state.players) {
    if (other.id === player.id) {
      passedIds.push(other.id);
      continue;
    }

    const canWin = Boolean(
      findWinningPartition([...other.concealedHand, discarded], other.exposedMelds, room.state.themeId)
    );
    const melds = findValidMeldsForDiscard(
      other.concealedHand,
      other.exposedMelds,
      discarded,
      room.state.themeId
    );

    if (canWin || melds.length > 0) {
      room.eligibleClaimers.add(other.id);
      if (!other.isBot) {
        hasHumanClaimer = true;
      }
    } else {
      passedIds.push(other.id);
    }
  }

  // Nobody can claim: put straight into discarder's river after a quick beat
  if (room.eligibleClaimers.size === 0) {
    player.discards.push(discarded);
    room.state.discardHistory.push({
      tile: discarded,
      playerId: player.id,
      playerName: player.name,
      seatIndex: player.seatIndex,
      seq: room.state.discardHistory.length + 1,
    });
    room.state.pendingDiscard = null;
    room.state.turnNumber += 1;
    room.state.activePlayerIndex = (room.state.activePlayerIndex + 1) % room.state.players.length;
    room.state.phase = 'TURN_DRAW';
    addLog(room, `${player.name} discarded ${discarded.letter}.`, 'neutral');
    broadcastRoom(room);
    maybeRunBotTurn(room);
    return;
  }

  const claimDuration = hasHumanClaimer ? 10000 : 750;
  room.state.phase = 'CLAIM_WINDOW';
  room.state.pendingDiscard = {
    tile: discarded,
    fromPlayerId: player.id,
    fromPlayerName: player.name,
    turnNumber: room.state.turnNumber,
    passedPlayerIds: passedIds,
    claimExpiresAt: Date.now() + claimDuration,
  };

  addLog(room, `${player.name} discarded ${discarded.letter}.`, 'neutral');
  broadcastRoom(room);

  // Schedule AI bot claim decisions
  for (const other of room.state.players) {
    if (other.isBot && room.eligibleClaimers.has(other.id)) {
      const decision = decideBotClaim(other, discarded, room.state);
      scheduleTimeout(room, () => {
        if (room.state.phase !== 'CLAIM_WINDOW') return;
        if (decision.action === 'win') {
          room.pendingClaims.set(other.id, { type: 'win' });
        } else if (decision.action === 'meld') {
          room.pendingClaims.set(other.id, {
            type: 'meld',
            word: decision.option.word,
            usedConcealedIds: decision.option.usedConcealedIds,
          });
        } else {
          room.pendingClaims.set(other.id, { type: 'pass' });
          if (
            room.state.pendingDiscard &&
            !room.state.pendingDiscard.passedPlayerIds.includes(other.id)
          ) {
            room.state.pendingDiscard.passedPlayerIds.push(other.id);
          }
        }
        checkClaimResolution(room);
      }, hasHumanClaimer ? 650 : 450);
    }
  }

  // Expiry timer for claim window
  scheduleTimeout(room, () => {
    if (room.state.phase === 'CLAIM_WINDOW') {
      resolveClaims(room);
    }
  }, claimDuration + 100);
}

function checkClaimResolution(room: InternalRoom): void {
  if (room.state.phase !== 'CLAIM_WINDOW') return;
  for (const id of room.eligibleClaimers) {
    if (!room.pendingClaims.has(id)) return;
  }
  resolveClaims(room);
}

function resolveClaims(room: InternalRoom): void {
  if (room.state.phase !== 'CLAIM_WINDOW' || !room.state.pendingDiscard) return;
  clearRoomTimers(room);

  const pending = room.state.pendingDiscard;
  const discarderIdx = room.state.players.findIndex((p) => p.id === pending.fromPlayerId);
  const discarder = room.state.players[discarderIdx];
  const playerCount = room.state.players.length;

  // Order other players clockwise from discarder for Mahjong tie-breaking
  const clockwiseOrder: PlayerState[] = [];
  for (let offset = 1; offset < playerCount; offset++) {
    clockwiseOrder.push(room.state.players[(discarderIdx + offset) % playerCount]);
  }

  // Priority 1: Win claims
  for (const candidate of clockwiseOrder) {
    const claim = room.pendingClaims.get(candidate.id);
    if (claim?.type === 'win') {
      const winCheck = findWinningPartition(
        [...candidate.concealedHand, pending.tile],
        candidate.exposedMelds,
        room.state.themeId
      );
      if (winCheck) {
        triggerWin(room, candidate, winCheck.tilesByWord, 'claim_win', discarder);
        return;
      }
    }
  }

  // Priority 2: Meld claims
  for (const candidate of clockwiseOrder) {
    const claim = room.pendingClaims.get(candidate.id);
    if (claim?.type === 'meld') {
      const validMelds = findValidMeldsForDiscard(
        candidate.concealedHand,
        candidate.exposedMelds,
        pending.tile,
        room.state.themeId
      );
      const matched = validMelds.find(
        (m) =>
          m.word === claim.word &&
          m.usedConcealedIds.length === claim.usedConcealedIds.length
      );
      if (matched) {
        const usedIds = new Set(matched.usedConcealedIds);
        const oldLen = candidate.concealedHand.length;
        const removedIndices = new Set<number>();
        candidate.concealedHand.forEach((t, i) => {
          if (usedIds.has(t.id)) removedIndices.add(i);
        });
        candidate.concealedHand = candidate.concealedHand.filter((t) => !usedIds.has(t.id));
        candidate.concealedCount = candidate.concealedHand.length;
        candidate.concealedBreaks = remapBreaksAfterRemoval(
          candidate.concealedBreaks,
          oldLen,
          removedIndices
        );

        const exposed: ExposedMeld = {
          id: makeId('meld'),
          word: matched.word,
          tiles: matched.tiles,
          claimedLetter: pending.tile.letter,
          fromPlayerId: discarder.id,
        };
        candidate.exposedMelds.push(exposed);

        room.state.pendingDiscard = null;
        room.state.activePlayerIndex = candidate.seatIndex;
        room.state.phase = 'TURN_DISCARD';
        room.state.turnNumber += 1;

        addLog(
          room,
          `${candidate.name} claimed ${pending.tile.letter} from ${discarder.name} and exposed "${matched.word}".`,
          'claim'
        );
        broadcastRoom(room);

        if (candidate.isBot) {
          scheduleTimeout(room, () => {
            if (room.state.phase !== 'TURN_DISCARD') return;
            const chosen = chooseBotDiscard(candidate, room.state);
            performDiscard(room, candidate, chosen.id);
          }, 800);
        }
        return;
      }
    }
  }

  // No claims accepted: move pending discard into discarder's river and advance turn
  discarder.discards.push(pending.tile);
  room.state.discardHistory.push({
    tile: pending.tile,
    playerId: discarder.id,
    playerName: discarder.name,
    seatIndex: discarder.seatIndex,
    seq: room.state.discardHistory.length + 1,
  });
  room.state.pendingDiscard = null;
  room.state.turnNumber += 1;
  room.state.activePlayerIndex = (discarderIdx + 1) % playerCount;
  room.state.phase = 'TURN_DRAW';

  broadcastRoom(room);
  maybeRunBotTurn(room);
}

function maybeRunBotTurn(room: InternalRoom): void {
  if (room.state.phase !== 'TURN_DRAW') return;
  const active = room.state.players[room.state.activePlayerIndex];
  if (!active || !active.isBot) return;

  scheduleTimeout(room, () => {
    if (room.state.phase !== 'TURN_DRAW') return;
    performDraw(room, active);
  }, 600);
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Saves in a GitHub repo (see shared/githubSaves.ts). Needs GITHUB_TOKEN in .env; without it the app just reports "not configured".
  // The dev panel's remote save lives on the deployed site (api/save-settings.js); here it just says "not configured".
  app.all('/api/save-settings', (_req, res) => res.status(503).json({ error: 'remote save not configured' }));
  app.use('/api/saves', express.json({ limit: '25mb' }));
  app.use('/api/saves', express.raw({ type: 'application/octet-stream', limit: '25mb' }));
  app.all('/api/saves', async (req, res) => {
    const pass = req.headers['x-saves-passcode'];
    const r = await handleSaves(req.method, Array.isArray(pass) ? pass[0] : pass, req.body, process.env, { gzipBody: req.headers['x-saves-encoding'] === 'gzip', wantGzip: req.headers['x-saves-accept'] === 'gzip' });
    if (r.gzip) {
      const { gzipSync } = await import('node:zlib');
      res.status(r.status).set({ 'Content-Type': 'application/octet-stream', 'x-saves-encoding': 'gzip' }).send(gzipSync(Buffer.from(JSON.stringify(r.body), 'utf8')));
      return;
    }
    res.status(r.status).json(r.body);
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let boundRoomId: string | null = null;
    let boundPlayerId: string | null = null;
    let boundGameKind: 'lexijong' | 'mauve' = 'lexijong';

    ws.on('message', (raw) => {
      let parsed: ClientWsMessage | MauveClientWsMessage;
      try {
        parsed = JSON.parse(raw.toString()) as ClientWsMessage | MauveClientWsMessage;
      } catch {
        sendToSocket(ws, { type: 'error', message: 'Invalid message format.' });
        return;
      }

      if (parsed.type === 'mauve_create_room') {
        const res = handleMauveCreateRoom(ws, parsed, generateRoomCode);
        boundRoomId = res.roomId;
        boundPlayerId = res.playerId;
        boundGameKind = 'mauve';
        return;
      }

      if (parsed.type === 'mauve_join_room') {
        const code = (parsed.roomId || '').trim().toUpperCase();
        if (mauveRooms.has(code)) {
          const res = handleMauveJoinRoom(ws, code, parsed.playerName, parsed.playerId);
          if (res) {
            boundRoomId = res.roomId;
            boundPlayerId = res.playerId;
            boundGameKind = 'mauve';
          }
          return;
        }
        if (!rooms.has(code)) {
          sendToSocket(ws, { type: 'error', message: `Table "${code}" was not found.` });
          return;
        }
        // Fallback: if guest entered a LexiJong room code while on Mauve tab, route to LexiJong join
        parsed = {
          type: 'join_room',
          roomId: code,
          playerName: parsed.playerName,
          playerId: parsed.playerId,
        };
      }

      if (parsed.type.startsWith('mauve_')) {
        if (!boundRoomId || !boundPlayerId || boundGameKind !== 'mauve') {
          sendToSocket(ws, { type: 'error', message: 'Not seated at a ChroMaJong table.' });
          return;
        }
        handleMauveRoomMessage(ws, boundRoomId, boundPlayerId, parsed as MauveClientWsMessage);
        return;
      }

      const msg = parsed as ClientWsMessage;

      if (msg.type === 'create_room') {
        const roomId = generateRoomCode();
        const playerId = makeId('p');
        const maxPlayers = Math.min(6, Math.max(2, msg.maxPlayers || 4));
        const botFill = Math.min(maxPlayers - 1, Math.max(0, msg.botFill || 0));
        const themeId: LexiconThemeId = LEXICON_THEMES[msg.themeId] ? msg.themeId : 'colors';

        const players: PlayerState[] = [
          {
            id: playerId,
            name: (msg.playerName || 'Host').trim().slice(0, 16) || 'Host',
            isBot: false,
            seatIndex: 0,
            connected: true,
            concealedCount: 0,
            concealedHand: [],
            concealedBreaks: [],
            exposedMelds: [],
            discards: [],
            score: 0,
            ready: true,
          },
        ];

        for (let i = 0; i < botFill; i++) {
          players.push({
            id: makeId('bot'),
            name: `${BOT_NAMES[i % BOT_NAMES.length]} (Bot)`,
            isBot: true,
            seatIndex: i + 1,
            connected: true,
            concealedCount: 0,
            concealedHand: [],
            concealedBreaks: [],
            exposedMelds: [],
            discards: [],
            score: 0,
            ready: true,
          });
        }

        const wordHelperByPlayer: Record<string, boolean> = {};
        const defaultHelper = msg.defaultWordHelper ?? true;
        for (const p of players) {
          wordHelperByPlayer[p.id] = defaultHelper;
        }

        const room: InternalRoom = {
          state: {
            roomId,
            playMode: 'online',
            themeId,
            showLexiconOnScreen: msg.showLexiconOnScreen ?? true,
            wordHelperByPlayer,
            centerDiscardPool: msg.centerDiscardPool ?? true,
            centerDiscardAlpha: msg.centerDiscardAlpha ?? true,
            colorCodeDiscardsByPlayer: msg.colorCodeDiscardsByPlayer ?? true,
            maxPlayers,
            hostPlayerId: playerId,
            phase: 'LOBBY',
            roundNumber: 0,
            turnNumber: 0,
            activePlayerIndex: 0,
            players,
            wallCount: 0,
            initialLetterCounts: {},
            discardHistory: [],
            pendingDiscard: null,
            winBreakdown: null,
            logs: [],
          },
          wall: [],
          sockets: new Map([[playerId, ws]]),
          pendingClaims: new Map(),
          eligibleClaimers: new Set(),
          timers: new Set(),
        };

        rooms.set(roomId, room);
        boundRoomId = roomId;
        boundPlayerId = playerId;

        sendToSocket(ws, {
          type: 'room_joined',
          roomId,
          playerId,
          state: sanitizeStateForPlayer(room.state, playerId),
        });
        return;
      }

      if (msg.type === 'join_room' || msg.type === 'reconnect_room') {
        const roomId = (msg.roomId || '').trim().toUpperCase();
        if (msg.type === 'join_room' && mauveRooms.has(roomId)) {
          const res = handleMauveJoinRoom(ws, roomId, msg.playerName, msg.playerId);
          if (res) {
            boundRoomId = res.roomId;
            boundPlayerId = res.playerId;
            boundGameKind = 'mauve';
          }
          return;
        }
        const room = rooms.get(roomId);
        if (!room) {
          sendToSocket(ws, { type: 'error', message: `Table "${roomId}" was not found.` });
          return;
        }

        // Reconnect existing player
        if (msg.playerId) {
          const existing = room.state.players.find((p) => p.id === msg.playerId);
          if (existing) {
            existing.connected = true;
            room.sockets.set(existing.id, ws);
            boundRoomId = roomId;
            boundPlayerId = existing.id;
            sendToSocket(ws, {
              type: 'room_joined',
              roomId,
              playerId: existing.id,
              state: sanitizeStateForPlayer(room.state, existing.id),
            });
            broadcastRoom(room);
            return;
          }
        }

        if (msg.type === 'reconnect_room') {
          sendToSocket(ws, { type: 'error', message: 'Session expired. Rejoin table as new seat.' });
          return;
        }

        if (room.state.phase !== 'LOBBY') {
          sendToSocket(ws, { type: 'error', message: 'Game already in progress at this table.' });
          return;
        }

        if (room.state.players.length >= room.state.maxPlayers) {
          // Replace a bot if room has bots
          const botIdx = room.state.players.findIndex((p) => p.isBot);
          if (botIdx === -1) {
            sendToSocket(ws, { type: 'error', message: 'This table is full.' });
            return;
          }
          room.state.players.splice(botIdx, 1);
        }

        const playerId = makeId('p');
        const cleanName = (msg.playerName || 'Player').trim().slice(0, 16) || `Player ${room.state.players.length + 1}`;
        room.state.players.push({
          id: playerId,
          name: cleanName,
          isBot: false,
          seatIndex: room.state.players.length,
          connected: true,
          concealedCount: 0,
          concealedHand: [],
          concealedBreaks: [],
          exposedMelds: [],
          discards: [],
          score: 0,
          ready: true,
        });
        room.state.players.forEach((p, idx) => {
          p.seatIndex = idx;
        });
        room.state.wordHelperByPlayer[playerId] = true;

        room.sockets.set(playerId, ws);
        boundRoomId = roomId;
        boundPlayerId = playerId;

        sendToSocket(ws, {
          type: 'room_joined',
          roomId,
          playerId,
          state: sanitizeStateForPlayer(room.state, playerId),
        });
        broadcastRoom(room);
        return;
      }

      if (!boundRoomId || !boundPlayerId) {
        sendToSocket(ws, { type: 'error', message: 'Not seated at any table.' });
        return;
      }

      const room = rooms.get(boundRoomId);
      if (!room) return;
      const player = room.state.players.find((p) => p.id === boundPlayerId);
      if (!player) return;

      switch (msg.type) {
        case 'update_room_settings': {
          if (room.state.phase !== 'LOBBY') return;
          if (msg.toggleWordHelperForPlayerId) {
            const targetId = msg.toggleWordHelperForPlayerId;
            if (player.id === room.state.hostPlayerId || player.id === targetId) {
              room.state.wordHelperByPlayer[targetId] = !(room.state.wordHelperByPlayer[targetId] ?? true);
              broadcastRoom(room);
            }
            return;
          }
          if (player.id !== room.state.hostPlayerId) return;
          if (msg.themeId && LEXICON_THEMES[msg.themeId]) {
            room.state.themeId = msg.themeId;
          }
          if (typeof msg.showLexiconOnScreen === 'boolean') {
            room.state.showLexiconOnScreen = msg.showLexiconOnScreen;
          }
          if (typeof msg.centerDiscardPool === 'boolean') {
            room.state.centerDiscardPool = msg.centerDiscardPool;
          }
          if (typeof msg.centerDiscardAlpha === 'boolean') {
            room.state.centerDiscardAlpha = msg.centerDiscardAlpha;
          }
          if (typeof msg.colorCodeDiscardsByPlayer === 'boolean') {
            room.state.colorCodeDiscardsByPlayer = msg.colorCodeDiscardsByPlayer;
          }
          if (msg.maxPlayers) {
            const clamped = Math.min(6, Math.max(2, msg.maxPlayers));
            room.state.maxPlayers = clamped;
            if (room.state.players.length > clamped) {
              // Trim trailing bots first
              while (room.state.players.length > clamped) {
                const lastBotIdx = [...room.state.players].reverse().findIndex((p) => p.isBot);
                if (lastBotIdx === -1) break;
                room.state.players.splice(room.state.players.length - 1 - lastBotIdx, 1);
              }
              room.state.players.forEach((p, i) => (p.seatIndex = i));
            }
          }
          broadcastRoom(room);
          break;
        }

        case 'add_bot': {
          if (player.id !== room.state.hostPlayerId || room.state.phase !== 'LOBBY') return;
          if (room.state.players.length >= room.state.maxPlayers) return;
          const usedNames = new Set(room.state.players.map((p) => p.name));
          const botName =
            BOT_NAMES.map((n) => `${n} (Bot)`).find((n) => !usedNames.has(n)) ||
            `Bot ${room.state.players.length}`;
          room.state.players.push({
            id: makeId('bot'),
            name: botName,
            isBot: true,
            seatIndex: room.state.players.length,
            connected: true,
            concealedCount: 0,
            concealedHand: [],
            concealedBreaks: [],
            exposedMelds: [],
            discards: [],
            score: 0,
            ready: true,
          });
          broadcastRoom(room);
          break;
        }

        case 'remove_bot': {
          if (player.id !== room.state.hostPlayerId || room.state.phase !== 'LOBBY') return;
          room.state.players = room.state.players.filter((p) => !(p.id === msg.botId && p.isBot));
          room.state.players.forEach((p, i) => (p.seatIndex = i));
          broadcastRoom(room);
          break;
        }

        case 'start_game': {
          if (player.id !== room.state.hostPlayerId || room.state.phase !== 'LOBBY') return;
          if (room.state.players.length < 2) {
            sendToSocket(ws, { type: 'error', message: 'Need at least 2 players (or bots) to start.' });
            return;
          }
          dealRound(room, 1);
          break;
        }

        case 'next_round': {
          if (room.state.phase !== 'ROUND_OVER') return;
          if (player.id !== room.state.hostPlayerId) return;
          dealRound(room, room.state.roundNumber + 1);
          break;
        }

        case 'draw_tile': {
          if (room.state.phase !== 'TURN_DRAW') return;
          const active = room.state.players[room.state.activePlayerIndex];
          if (active.id !== player.id) return;
          performDraw(room, player);
          break;
        }

        case 'discard_tile': {
          if (room.state.phase !== 'TURN_DISCARD') return;
          const active = room.state.players[room.state.activePlayerIndex];
          if (active.id !== player.id) return;
          performDiscard(room, player, msg.tileId);
          break;
        }

        case 'skip_discard': {
          if (room.state.phase !== 'TURN_DISCARD') return;
          const active = room.state.players[room.state.activePlayerIndex];
          if (active.id !== player.id) return;
          const maxWordLen = getLongestLexiconWordLength(room.state.themeId);
          if (player.concealedHand.length >= maxWordLen) {
            sendToSocket(ws, {
              type: 'error',
              message: `You can only skip discarding when holding fewer than ${maxWordLen} concealed tiles.`,
            });
            return;
          }
          performSkipDiscard(room, player);
          break;
        }

        case 'declare_win': {
          if (room.state.phase !== 'TURN_DISCARD') return;
          const active = room.state.players[room.state.activePlayerIndex];
          if (active.id !== player.id) return;
          const winCheck = findWinningPartition(
            player.concealedHand,
            player.exposedMelds,
            room.state.themeId
          );
          if (!winCheck) {
            sendToSocket(ws, { type: 'error', message: 'Your tiles do not form a valid winning set yet.' });
            return;
          }
          triggerWin(room, player, winCheck.tilesByWord, 'self_draw');
          break;
        }

        case 'claim_win': {
          if (room.state.phase !== 'CLAIM_WINDOW' || !room.eligibleClaimers.has(player.id)) return;
          room.pendingClaims.set(player.id, { type: 'win' });
          checkClaimResolution(room);
          break;
        }

        case 'claim_meld': {
          if (room.state.phase !== 'CLAIM_WINDOW' || !room.eligibleClaimers.has(player.id)) return;
          room.pendingClaims.set(player.id, {
            type: 'meld',
            word: msg.word,
            usedConcealedIds: msg.usedConcealedIds,
          });
          checkClaimResolution(room);
          break;
        }

        case 'pass_claim': {
          if (room.state.phase !== 'CLAIM_WINDOW' || !room.eligibleClaimers.has(player.id)) return;
          room.pendingClaims.set(player.id, { type: 'pass' });
          if (
            room.state.pendingDiscard &&
            !room.state.pendingDiscard.passedPlayerIds.includes(player.id)
          ) {
            room.state.pendingDiscard.passedPlayerIds.push(player.id);
          }
          broadcastRoom(room);
          checkClaimResolution(room);
          break;
        }

        case 'reorder_hand': {
          if (!Array.isArray(msg.tileIds)) return;
          const byId = new Map(player.concealedHand.map((t) => [t.id, t]));
          const reordered: Tile[] = [];
          for (const id of msg.tileIds) {
            const tile = byId.get(id);
            if (tile) {
              reordered.push(tile);
              byId.delete(id);
            }
          }
          for (const rem of byId.values()) {
            reordered.push(rem);
          }
          player.concealedHand = reordered;
          if (Array.isArray(msg.breaks)) {
            player.concealedBreaks = normalizeBreaks(msg.breaks, reordered.length);
          } else {
            player.concealedBreaks = normalizeBreaks(player.concealedBreaks, reordered.length);
          }
          broadcastRoom(room);
          break;
        }
      }
    });

    ws.on('close', () => {
      if (!boundRoomId || !boundPlayerId) return;
      if (boundGameKind === 'mauve') {
        const mroom = mauveRooms.get(boundRoomId);
        if (!mroom) return;
        if (mroom.sockets.get(boundPlayerId) === ws) {
          mroom.sockets.delete(boundPlayerId);
          const p = mroom.state.players.find((pl) => pl.id === boundPlayerId);
          if (p) {
            p.connected = false;
            broadcastMauveRoom(mroom);
          }
        }
        if (mroom.sockets.size === 0) {
          setTimeout(() => {
            const check = mauveRooms.get(boundRoomId!);
            if (check && check.sockets.size === 0) {
              clearMauveRoomTimers(check);
              mauveRooms.delete(boundRoomId!);
            }
          }, 30 * 60 * 1000);
        }
        return;
      }

      const room = rooms.get(boundRoomId);
      if (!room) return;
      if (room.sockets.get(boundPlayerId) === ws) {
        room.sockets.delete(boundPlayerId);
        const p = room.state.players.find((pl) => pl.id === boundPlayerId);
        if (p) {
          p.connected = false;
          broadcastRoom(room);
        }
      }
      // Clean up empty rooms after 30 minutes
      if (room.sockets.size === 0) {
        setTimeout(() => {
          const check = rooms.get(boundRoomId!);
          if (check && check.sockets.size === 0) {
            clearRoomTimers(check);
            rooms.delete(boundRoomId!);
          }
        }, 30 * 60 * 1000);
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`LexiJong server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
