import type { MauveClockConfig } from '../../shared/mauveClock.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientWsMessage, GameRoomState, LexiconThemeId, ServerWsMessage } from '../../shared/types.ts';
import type {
  MauveClientWsMessage,
  MauvePresetId,
  MauveRoomState,
  MauveServerWsMessage,
} from '../../shared/mauveTypes.ts';

const STORAGE_KEY = 'mauve_jaune_online_session_v1';

type AnyClientMsg = ClientWsMessage | MauveClientWsMessage;
type AnyServerMsg = ServerWsMessage | MauveServerWsMessage;

export function useOnlineGame() {
  const [state, setState] = useState<GameRoomState | null>(null);
  const [mauveState, setMauveState] = useState<MauveRoomState | null>(null);
  const [playerId, setPlayerId] = useState<string>('');
  const [connected, setConnected] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingQueueRef = useRef<AnyClientMsg[]>([]);

  const sendMessage = useCallback((msg: AnyClientMsg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else {
      pendingQueueRef.current.push(msg);
    }
  }, []);

  const connect = useCallback(
    (onOpenMsg?: AnyClientMsg) => {
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        if (onOpenMsg) sendMessage(onOpenMsg);
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      if (onOpenMsg) {
        pendingQueueRef.current.push(onOpenMsg);
      }

      ws.onopen = () => {
        setConnected(true);
        setError(null);
        while (pendingQueueRef.current.length > 0) {
          const next = pendingQueueRef.current.shift()!;
          ws.send(JSON.stringify(next));
        }
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as AnyServerMsg;
          if (data.type === 'room_joined') {
            setPlayerId(data.playerId);
            setMauveState(null);
            setState(data.state);
            setError(null);
            localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify({ roomId: data.roomId, playerId: data.playerId })
            );
          } else if (data.type === 'state_update') {
            setState(data.state);
          } else if (data.type === 'mauve_room_joined') {
            setPlayerId(data.playerId);
            setState(null);
            setMauveState(data.state);
            setError(null);
            localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify({ roomId: data.roomId, playerId: data.playerId })
            );
          } else if (data.type === 'mauve_state_update') {
            setMauveState(data.state);
          } else if (data.type === 'error' || data.type === 'mauve_error') {
            setError(data.message);
          }
        } catch {
          // Ignore malformed server payload
        }
      };

      ws.onclose = () => {
        setConnected(false);
      };

      ws.onerror = () => {
        setError('Connection to game table interrupted.');
      };
    },
    [sendMessage]
  );

  useEffect(() => {
    return () => {
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, []);

  const createRoom = useCallback(
    (
      playerName: string,
      themeId: LexiconThemeId,
      maxPlayers: number,
      botFill: number,
      showLexiconOnScreen = true,
      defaultWordHelper = true,
      centerDiscardPool = true,
      centerDiscardAlpha = true,
      colorCodeDiscardsByPlayer = true
    ) => {
      setError(null);
      connect({
        type: 'create_room',
        playerName,
        themeId,
        maxPlayers,
        botFill,
        showLexiconOnScreen,
        defaultWordHelper,
        centerDiscardPool,
        centerDiscardAlpha,
        colorCodeDiscardsByPlayer,
      });
    },
    [connect]
  );

  const createMauveRoom = useCallback(
    (
      playerName: string,
      presetId: MauvePresetId,
      minWinPoints: number,
      maxPlayers: number,
      botFill: number,
      showRulesOnScreen = true,
      defaultHelper = true,
      centerDiscardPool = true,
      centerDiscardSorted = false,
      colorCodeDiscardsByPlayer = true,
      allDifferentNextPlayerOnly = true,
      allDifferentCountsPoints = false,
      specialCopiesPerTile = 4,
      clock?: Partial<MauveClockConfig>
    ) => {
      setError(null);
      connect({
        type: 'mauve_create_room',
        playerName,
        presetId,
        minWinPoints,
        specialCopiesPerTile,
        maxPlayers,
        botFill,
        showRulesOnScreen,
        defaultHelper,
        centerDiscardPool,
        centerDiscardSorted,
        colorCodeDiscardsByPlayer,
        allDifferentNextPlayerOnly,
        allDifferentCountsPoints,
        clock,
      });
    },
    [connect]
  );

  const joinRoom = useCallback(
    (roomId: string, playerName: string, preferMauve = false) => {
      setError(null);
      const code = roomId.trim().toUpperCase();
      let savedPlayerId: string | undefined;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { roomId: string; playerId: string };
          if (parsed.roomId === code) savedPlayerId = parsed.playerId;
        }
      } catch {
        // Ignore storage errors
      }
      connect(
        preferMauve
          ? { type: 'mauve_join_room', roomId: code, playerName, playerId: savedPlayerId }
          : { type: 'join_room', roomId: code, playerName, playerId: savedPlayerId }
      );
    },
    [connect]
  );

  const leaveRoom = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    setState(null);
    setMauveState(null);
    setPlayerId('');
    setConnected(false);
    setError(null);
    localStorage.removeItem(STORAGE_KEY);
  }, []);

  return {
    state,
    mauveState,
    playerId,
    connected,
    error,
    clearError: () => setError(null),
    createRoom,
    createMauveRoom,
    joinRoom,
    leaveRoom,
    sendMessage,
  };
}
