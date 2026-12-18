import { DEFAULT_MAUVE_CLOCK } from '../../shared/mauveClock.ts';
import { devGame, useDevValues } from '../devpanel/devSettings.ts';
import { HELPER_KEYS, setHelperFlag, useHelperFlags } from '../devpanel/helperSettings.ts';
import type { MauveClockConfig } from '../../shared/mauveClock.ts';
import { loadPlayableDecks, MAIN_DECK_KEY } from '../deckPlay.ts';
import type { DeckGameDef } from '../../shared/deckGame.ts';
import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Copy, Check, Plus, Trash2, Users, Bot, Play } from 'lucide-react';
import { LEXICON_ORDER, LEXICON_THEMES } from '../../shared/lexicons.ts';
import {
  MAUVE_SCORING,
  SET_RULES,
  SET_SAMPLE_KEYS,
  TILE_META_BY_KEY,
} from '../../shared/mauveEngine.ts';
import type {
  MauveClientWsMessage,
  MauvePresetId,
  MauveRoomState,
} from '../../shared/mauveTypes.ts';
import type { ClientWsMessage, GameRoomState, LexiconThemeId, LexiconTier } from '../../shared/types.ts';
import { MauveTileView } from './MauveTileView.tsx';
import { TileView } from './TileView.tsx';

export type GameEdition = 'mauve' | 'lexijong';

export interface SetupRuleFlags {
  showLexiconOnScreen: boolean;
  wordHelperEnabledByIndex: boolean[];
  centerDiscardPool: boolean;
  centerDiscardAlpha: boolean;
  colorCodeDiscardsByPlayer: boolean;
}

export interface MauveSetupRuleFlags {
  presetId: MauvePresetId;
  minWinPoints: number;
  maxPoints?: number;
  specialCopiesPerTile: number;
  allDifferentNextPlayerOnly: boolean;
  allDifferentCountsPoints: boolean;
  showRulesOnScreen: boolean;
  helperEnabledByIndex: boolean[];
  centerDiscardPool: boolean;
  centerDiscardSorted: boolean;
  colorCodeDiscardsByPlayer: boolean;
  clock: MauveClockConfig;
  /** A deck made in the Set Sketcher (its tiles and rules replace the built-in ones), or null. */
  deck?: DeckGameDef | null;
}

interface LobbyScreenProps {
  initialRoomCode?: string;
  gameEdition: GameEdition;
  onChangeGameEdition: (ed: GameEdition) => void;
  onlineState: GameRoomState | null;
  mauveOnlineState: MauveRoomState | null;
  onlinePlayerId: string;
  onlineError: string | null;
  onStartSolo: (
    themeId: LexiconThemeId,
    playerCount: number,
    playerName: string,
    rules: SetupRuleFlags
  ) => void;
  onStartPassAndPlay: (
    themeId: LexiconThemeId,
    playerNames: string[],
    rules: SetupRuleFlags
  ) => void;
  onStartMauveSolo: (
    playerCount: number,
    playerName: string,
    rules: MauveSetupRuleFlags
  ) => void;
  onStartMauvePassAndPlay: (
    playerNames: string[],
    rules: MauveSetupRuleFlags
  ) => void;
  onCreateOnline: (
    playerName: string,
    themeId: LexiconThemeId,
    maxPlayers: number,
    botFill: number,
    showLexiconOnScreen: boolean,
    defaultWordHelper: boolean,
    centerDiscardPool: boolean,
    centerDiscardAlpha: boolean,
    colorCodeDiscardsByPlayer: boolean
  ) => void;
  onCreateMauveOnline: (
    playerName: string,
    presetId: MauvePresetId,
    minWinPoints: number,
    maxPlayers: number,
    botFill: number,
    showRulesOnScreen: boolean,
    defaultHelper: boolean,
    centerDiscardPool: boolean,
    centerDiscardSorted: boolean,
    colorCodeDiscardsByPlayer: boolean,
    allDifferentNextPlayerOnly: boolean,
    allDifferentCountsPoints: boolean,
    specialCopiesPerTile?: number,
    clock?: Partial<MauveClockConfig>
  ) => void;
  onJoinOnline: (roomId: string, playerName: string, preferMauve: boolean) => void;
  onLeaveOnline: () => void;
  onOnlineAction: (msg: ClientWsMessage | MauveClientWsMessage) => void;
  onOpenRules: (edition: GameEdition) => void;
  onOpenLexicon: (themeId: LexiconThemeId) => void;
}

const SAMPLE_RED = [
  { id: 's1', letter: 'R', points: 1 },
  { id: 's2', letter: 'E', points: 1 },
  { id: 's3', letter: 'D', points: 2 },
];

const SAMPLE_ORANGE = [
  { id: 's4', letter: 'O', points: 1 },
  { id: 's5', letter: 'R', points: 1 },
  { id: 's6', letter: 'A', points: 1 },
  { id: 's7', letter: 'N', points: 1 },
  { id: 's8', letter: 'G', points: 2 },
  { id: 's9', letter: 'E', points: 1 },
];

const TIER_FILTERS: Array<{ id: LexiconTier | 'All'; label: string }> = [
  { id: 'All', label: 'All (10)' },
  { id: 'Small', label: '3–6 Words' },
  { id: 'Medium', label: '7–10 Words' },
  { id: 'Hard', label: '11–15 Words' },
  { id: 'Hardest', label: '16–20 Words' },
];

function NumInput({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string>(String(value));
  useEffect(() => {
    if (Number(draft) !== value) setDraft(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className={`text-xs ${disabled ? 'text-[#5F8F77]' : 'text-[#B0D0BE]'}`}>{label}</span>
      <span className="inline-flex items-center gap-1.5 shrink-0">
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = parseFloat(e.target.value);
            if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
          }}
          onBlur={() => setDraft(String(value))}
          className="w-16 min-h-[34px] px-2 py-1 rounded-lg bg-[#0C2A1D] border border-white/15 text-xs font-bold text-[#F5F0E1] text-right tabular-nums disabled:opacity-45"
        />
        <span className="text-[11px] text-[#7FAA94] w-3">{suffix}</span>
      </span>
    </div>
  );
}

/** Countdown clock + pause settings (all in seconds in the UI). */
function ClockSettings({
  clock,
  disabled = false,
  onChange,
}: {
  clock: MauveClockConfig;
  disabled?: boolean;
  onChange: (patch: Partial<MauveClockConfig>) => void;
}) {
  return (
    <>
      <SettingToggle
        label="Countdown clock (auto-draw / auto-discard on timeout)"
        checked={clock.enabled}
        disabled={disabled}
        onToggle={() => onChange({ enabled: !clock.enabled })}
      />
      {clock.enabled && (
        <>
          <NumInput
            label="Turn time limit: discard after drawing (timeout discards the new tile)"
            value={clock.turnSeconds}
            min={1}
            max={600}
            suffix="s"
            disabled={disabled}
            onChange={(n) => onChange({ turnSeconds: n })}
          />
          <NumInput
            label="Draw time limit: decide to draw (timeout draws for you)"
            value={clock.drawSeconds}
            min={1}
            max={600}
            suffix="s"
            disabled={disabled}
            onChange={(n) => onChange({ drawSeconds: n })}
          />
        </>
      )}
      <NumInput
        label="Claim time: how long others have to claim a discard"
        value={clock.claimSeconds}
        min={1}
        max={120}
        suffix="s"
        disabled={disabled}
        onChange={(n) => onChange({ claimSeconds: n })}
      />
      <NumInput
        label="Pause after a discard before the next draw"
        value={Math.round(clock.pauseMs) / 1000}
        min={0}
        max={30}
        step={0.5}
        suffix="s"
        disabled={disabled}
        onChange={(n) => onChange({ pauseMs: Math.round(n * 1000) })}
      />
    </>
  );
}

function SettingToggle({
  label,
  checked,
  disabled = false,
  onToggle,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className={`text-xs ${disabled ? 'text-[#5F8F77]' : 'text-[#B0D0BE]'}`}>{label}</span>
      <button
        type="button"
        disabled={disabled}
        onClick={onToggle}
        className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 transition-colors ${
          checked
            ? 'bg-emerald-950/80 border-emerald-400/45 text-emerald-200'
            : 'bg-[#0C2A1D] border-white/10 text-[#7FAA94]'
        } disabled:opacity-45`}
      >
        {checked ? 'On' : 'Off'}
      </button>
    </div>
  );
}

export function LobbyScreen({
  initialRoomCode = '',
  gameEdition,
  onChangeGameEdition,
  onlineState,
  mauveOnlineState,
  onlinePlayerId,
  onlineError,
  onStartSolo,
  onStartPassAndPlay,
  onStartMauveSolo,
  onStartMauvePassAndPlay,
  onCreateOnline,
  onCreateMauveOnline,
  onJoinOnline,
  onLeaveOnline,
  onOnlineAction,
  onOpenRules,
  onOpenLexicon,
}: LobbyScreenProps) {
  const [modeTab, setModeTab] = useState<'solo' | 'online' | 'pass'>(
    initialRoomCode ? 'online' : 'solo'
  );
  const [onlineActionTab, setOnlineActionTab] = useState<'create' | 'join'>(
    initialRoomCode ? 'join' : 'create'
  );

  // ChroMaJong config
  const [mauvePreset, setMauvePreset] = useState<MauvePresetId>('standard_12');
  const [minWinPoints, setMinWinPoints] = useState<number>(MAUVE_SCORING.minWinPointsDefault);
  const [maxPoints, setMaxPoints] = useState<number>(MAUVE_SCORING.maxPointsDefault);
  const [playableDecks] = useState<DeckGameDef[]>(() => loadPlayableDecks());
  const [mainDeckId, setMainDeckId] = useState<string>(() => { try { return localStorage.getItem(MAIN_DECK_KEY) ?? ''; } catch { return ''; } });
  const [specialCopies, setSpecialCopies] = useState<number>(MAUVE_SCORING.specialCopiesDefault);
  const [allDifferentNextPlayerOnly, setAllDifferentNextPlayerOnly] = useState<boolean>(true);
  const [allDifferentCountsPoints, setAllDifferentCountsPoints] = useState<boolean>(false);
  const [mauveShowGuide, setMauveShowGuide] = useState<boolean>(true);
  const [mauveCenterSorted, setMauveCenterSorted] = useState<boolean>(false);
  const [mauveClock, setMauveClock] = useState<MauveClockConfig>(DEFAULT_MAUVE_CLOCK);

  // LexiJong config (preserved)
  const [themeId, setThemeId] = useState<LexiconThemeId>('colors');
  const [tierFilter, setTierFilter] = useState<LexiconTier | 'All'>('All');
  const [showLexiconOnScreen, setShowLexiconOnScreen] = useState<boolean>(true);
  const [centerDiscardAlpha, setCenterDiscardAlpha] = useState<boolean>(true);

  // Shared table toggles
  const [helperBySeat, setHelperBySeat] = useState<boolean[]>([true, true, true, true, true, true]);
  const [centerDiscardPool, setCenterDiscardPool] = useState<boolean>(true);
  const [colorCodeDiscardsByPlayer, setColorCodeDiscardsByPlayer] = useState<boolean>(true);

  const [playerCount, setPlayerCount] = useState<number>(4);
  const [playerName, setPlayerName] = useState<string>('You');
  const [passNames, setPassNames] = useState<string[]>([
    'Player 1',
    'Player 2',
    'Player 3',
    'Player 4',
    'Player 5',
    'Player 6',
  ]);
  const [joinCode, setJoinCode] = useState<string>(initialRoomCode);
  const [botFill, setBotFill] = useState<number>(0);
  const [copiedCode, setCopiedCode] = useState(false);

  // Dev panel "Game Setup": its defaults become the lobby's starting values; a locked setting cannot be changed by players.
  const devVals = useDevValues();
  const helperFlags = useHelperFlags();
  const dev = useMemo(() => devGame(devVals), [devVals]);
  const devDefKey = JSON.stringify(dev.def);
  useEffect(() => {
    const d = dev.def;
    if (d.PlayerCount !== undefined) setPlayerCount(d.PlayerCount);
    if (d.BotFill !== undefined) setBotFill(d.BotFill);
    if (d.Preset !== undefined) setMauvePreset(d.Preset);
    if (d.MinWinPoints !== undefined) setMinWinPoints(d.MinWinPoints);
    if (d.SpecialCopies !== undefined) setSpecialCopies(d.SpecialCopies);
    if (d.AllDifferentNextOnly !== undefined) setAllDifferentNextPlayerOnly(d.AllDifferentNextOnly);
    if (d.AllDifferentPoints !== undefined) setAllDifferentCountsPoints(d.AllDifferentPoints);
    if (d.ShowGuide !== undefined) setMauveShowGuide(d.ShowGuide);
    if (d.CenterDiscardPool !== undefined) setCenterDiscardPool(d.CenterDiscardPool);
    if (d.CenterSorted !== undefined) setMauveCenterSorted(d.CenterSorted);
    if (d.ColorCodeDiscards !== undefined) setColorCodeDiscardsByPlayer(d.ColorCodeDiscards);
    setMauveClock((c) => ({
      ...c,
      ...(d.ClockEnabled !== undefined ? { enabled: d.ClockEnabled } : {}),
      ...(d.TurnSeconds !== undefined ? { turnSeconds: d.TurnSeconds } : {}),
      ...(d.DrawSeconds !== undefined ? { drawSeconds: d.DrawSeconds } : {}),
      ...(d.PauseMs !== undefined ? { pauseMs: d.PauseMs } : {}),
      ...(d.ClaimSeconds !== undefined ? { claimSeconds: d.ClaimSeconds } : {}),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devDefKey]);
  // Locked settings snap back to the dev default whenever a player changes them.
  useEffect(() => {
    const d = dev.def;
    const L = dev.lock;
    if (L.PlayerCount && d.PlayerCount !== undefined && playerCount !== d.PlayerCount) setPlayerCount(d.PlayerCount);
    if (L.BotFill && d.BotFill !== undefined && botFill !== d.BotFill) setBotFill(d.BotFill);
    if (L.Preset && d.Preset !== undefined && mauvePreset !== d.Preset) setMauvePreset(d.Preset);
    if (L.MinWinPoints && d.MinWinPoints !== undefined && minWinPoints !== d.MinWinPoints) setMinWinPoints(d.MinWinPoints);
    if (L.SpecialCopies && d.SpecialCopies !== undefined && specialCopies !== d.SpecialCopies) setSpecialCopies(d.SpecialCopies);
    if (L.AllDifferentNextOnly && d.AllDifferentNextOnly !== undefined && allDifferentNextPlayerOnly !== d.AllDifferentNextOnly) setAllDifferentNextPlayerOnly(d.AllDifferentNextOnly);
    if (L.AllDifferentPoints && d.AllDifferentPoints !== undefined && allDifferentCountsPoints !== d.AllDifferentPoints) setAllDifferentCountsPoints(d.AllDifferentPoints);
    if (L.ShowGuide && d.ShowGuide !== undefined && mauveShowGuide !== d.ShowGuide) setMauveShowGuide(d.ShowGuide);
    if (L.CenterDiscardPool && d.CenterDiscardPool !== undefined && centerDiscardPool !== d.CenterDiscardPool) setCenterDiscardPool(d.CenterDiscardPool);
    if (L.CenterSorted && d.CenterSorted !== undefined && mauveCenterSorted !== d.CenterSorted) setMauveCenterSorted(d.CenterSorted);
    if (L.ColorCodeDiscards && d.ColorCodeDiscards !== undefined && colorCodeDiscardsByPlayer !== d.ColorCodeDiscards) setColorCodeDiscardsByPlayer(d.ColorCodeDiscards);
    const fix: Partial<MauveClockConfig> = {};
    if (L.ClockEnabled && d.ClockEnabled !== undefined && mauveClock.enabled !== d.ClockEnabled) fix.enabled = d.ClockEnabled;
    if (L.TurnSeconds && d.TurnSeconds !== undefined && mauveClock.turnSeconds !== d.TurnSeconds) fix.turnSeconds = d.TurnSeconds;
    if (L.DrawSeconds && d.DrawSeconds !== undefined && mauveClock.drawSeconds !== d.DrawSeconds) fix.drawSeconds = d.DrawSeconds;
    if (L.PauseMs && d.PauseMs !== undefined && mauveClock.pauseMs !== d.PauseMs) fix.pauseMs = d.PauseMs;
    if (L.ClaimSeconds && d.ClaimSeconds !== undefined && mauveClock.claimSeconds !== d.ClaimSeconds) fix.claimSeconds = d.ClaimSeconds;
    if (Object.keys(fix).length) setMauveClock((c) => ({ ...c, ...fix }));
  }, [dev, playerCount, botFill, mauvePreset, minWinPoints, specialCopies, allDifferentNextPlayerOnly, allDifferentCountsPoints, mauveShowGuide, centerDiscardPool, mauveCenterSorted, colorCodeDiscardsByPlayer, mauveClock]);

  const isMauve = gameEdition === 'mauve';
  const theme = LEXICON_THEMES[themeId];
  const visibleThemes = useMemo(
    () =>
      LEXICON_ORDER.map((id) => LEXICON_THEMES[id]).filter(
        (meta) => tierFilter === 'All' || meta.tier === tierFilter
      ),
    [tierFilter]
  );

  const currentLexiFlags: SetupRuleFlags = {
    showLexiconOnScreen,
    wordHelperEnabledByIndex: helperBySeat,
    centerDiscardPool,
    centerDiscardAlpha,
    colorCodeDiscardsByPlayer,
  };

  const currentMauveFlags: MauveSetupRuleFlags = {
    presetId: mauvePreset,
    minWinPoints,
    maxPoints,
    specialCopiesPerTile: specialCopies,
    allDifferentNextPlayerOnly,
    allDifferentCountsPoints,
    showRulesOnScreen: mauveShowGuide,
    helperEnabledByIndex: helperBySeat,
    centerDiscardPool,
    centerDiscardSorted: mauveCenterSorted,
    colorCodeDiscardsByPlayer,
    clock: mauveClock,
    deck: playableDecks.find((d) => d.id === mainDeckId) ?? null,
  };

  const toggleSeatHelper = (idx: number) => {
    setHelperBySeat((prev) => {
      const next = [...prev];
      next[idx] = !next[idx];
      return next;
    });
  };

  // 1. Online Pre-Game Room View (ChroMaJong)
  if (mauveOnlineState && mauveOnlineState.phase === 'LOBBY') {
    const isHost = mauveOnlineState.hostPlayerId === onlinePlayerId;
    const inviteUrl = `${window.location.origin}/?room=${mauveOnlineState.roomId}`;

    const copyInvite = () => {
      navigator.clipboard?.writeText(inviteUrl).catch(() => {});
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    };

    return (
      <div className="min-h-screen mauve-table-felt flex flex-col">
        <header className="border-b border-white/10 px-3 sm:px-8 h-14 flex items-center justify-between gap-2 sm:gap-8">
          <span className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#F5F0E1] whitespace-nowrap shrink-0">
            ChroMaJong
          </span>
          <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm text-[#BCD6C6]">
            <button
              type="button"
              onClick={() => onOpenRules('mauve')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Rules
            </button>
          </nav>
          <button
            type="button"
            onClick={onLeaveOnline}
            className="px-4 py-2 text-xs font-bold rounded-lg bg-white/10 hover:bg-white/15 text-[#F5F0E1] whitespace-nowrap shrink-0 transition-colors"
          >
            Leave Table
          </button>
        </header>

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-8 flex flex-col justify-center">
          <div className="rounded-2xl bg-[#0C2A1D]/92 border border-white/12 p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
              <div>
                <p className="text-xs text-[#BCD6C6]">
                  Online Color Table · {mauveOnlineState.players.length}/{mauveOnlineState.maxPlayers} Seated
                </p>
                <h1 className="text-3xl font-bold text-[#F5F0E1] mt-1 tracking-tight">
                  Room{' '}
                  <span className="font-mono text-[#C48A3F] tracking-wider">
                    {mauveOnlineState.roomId}
                  </span>
                </h1>
              </div>

              <button
                type="button"
                onClick={copyInvite}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#12392A] hover:bg-[#1B5238] border border-white/15 text-sm font-bold text-[#F5F0E1] inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4 text-[#C48A3F]" />
                )}
                <span>{copiedCode ? 'Invite Link Copied' : 'Copy Invite Link'}</span>
              </button>
            </div>

            {onlineError && (
              <div className="rounded-xl bg-rose-950/70 border border-rose-400/30 px-4 py-3 text-sm text-rose-200">
                {onlineError}
              </div>
            )}

            <div className="grid md:grid-cols-12 gap-6">
              <div className="md:col-span-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F5F0E1]">Seated Players</h2>
                  {isHost && mauveOnlineState.players.length < mauveOnlineState.maxPlayers && (
                    <button
                      type="button"
                      onClick={() => onOnlineAction({ type: 'mauve_add_bot' })}
                      className="px-3 py-1.5 rounded-lg bg-[#12392A] hover:bg-[#1B5238] text-xs font-bold text-[#C48A3F] inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Bot
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {mauveOnlineState.players.map((p, idx) => {
                    const helperOn = mauveOnlineState.helperByPlayer[p.id] ?? true;
                    const canToggle = isHost || p.id === onlinePlayerId;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#12392A] border border-white/10"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs text-[#8DB8A2] tabular-nums">
                            0{idx + 1}
                          </span>
                          {p.isBot ? (
                            <Bot className="w-4 h-4 text-[#C48A3F] shrink-0" />
                          ) : (
                            <Users className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                          <span className="text-sm font-medium text-[#F5F0E1] truncate">
                            {p.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!p.isBot && (
                            <button
                              type="button"
                              disabled={!canToggle}
                              onClick={() =>
                                onOnlineAction({
                                  type: 'mauve_update_room_settings',
                                  toggleHelperForPlayerId: p.id,
                                })
                              }
                              className={`px-2 py-1 rounded text-[11px] font-bold border ${
                                helperOn
                                  ? 'bg-emerald-950/75 border-emerald-400/40 text-emerald-200'
                                  : 'bg-[#0C2A1D] border-white/10 text-[#7FAA94]'
                              } disabled:opacity-60`}
                            >
                              Hints: {helperOn ? 'On' : 'Off'}
                            </button>
                          )}
                          {isHost && p.isBot && (
                            <button
                              type="button"
                              onClick={() =>
                                onOnlineAction({ type: 'mauve_remove_bot', botId: p.id })
                              }
                              aria-label={`Remove ${p.name}`}
                              className="p-1.5 rounded-lg text-[#8DB8A2] hover:text-rose-300 hover:bg-white/5"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="md:col-span-7 space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'standard_12', title: '4 sets · 12 tiles', sub: 'Full tactical table' },
                      { id: 'quick_9', title: '3 sets · 9 tiles', sub: 'Faster rounds' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        onOnlineAction({
                          type: 'mauve_update_room_settings',
                          presetId: opt.id,
                        })
                      }
                      className={`p-3 rounded-xl text-left border transition-colors ${
                        mauveOnlineState.ruleConfig.presetId === opt.id
                          ? 'bg-[#C82828] text-[#F5F0E1] border-[#C48A3F]'
                          : 'bg-[#12392A] text-[#DCEBE2] border-white/10 disabled:opacity-60'
                      }`}
                    >
                      <div className="text-xs font-bold">{opt.title}</div>
                      <div
                        className={`text-[11px] ${
                          mauveOnlineState.ruleConfig.presetId === opt.id
                            ? 'text-[#3A2811]'
                            : 'text-[#8DB8A2]'
                        }`}
                      >
                        {opt.sub}
                      </div>
                    </button>
                  ))}
                </div>

                <div>
                  <label
                    htmlFor="online-min-win-points"
                    className="block text-xs text-[#BCD6C6] mb-1.5"
                  >
                    Minimum Points to Win
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="online-min-win-points"
                      type="number"
                      min={0}
                      max={36}
                      disabled={!isHost}
                      value={mauveOnlineState.ruleConfig.minWinPoints}
                      onChange={(e) => {
                        const raw = parseInt(e.target.value, 10);
                        if (Number.isNaN(raw)) return;
                        onOnlineAction({
                          type: 'mauve_update_room_settings',
                          minWinPoints: Math.max(0, Math.min(36, raw)),
                        });
                      }}
                      className="w-28 rounded-xl bg-[#12392A] border border-white/15 px-3 py-2 text-sm font-mono font-bold text-[#C48A3F] focus:outline-none focus:border-[#C48A3F] disabled:opacity-60"
                    />
                    <span className="text-xs text-[#8DB8A2]">pts required (default {MAUVE_SCORING.minWinPointsDefault})</span>
                  </div>
                </div>

                <div>
                  <label htmlFor="online-max-points" className="block text-xs text-[#BCD6C6] mb-1.5">
                    Max Points
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="online-max-points"
                      type="number"
                      min={1}
                      max={200}
                      disabled={!isHost}
                      value={mauveOnlineState.ruleConfig.maxPoints ?? MAUVE_SCORING.maxPointsDefault}
                      onChange={(e) => {
                        const raw = parseInt(e.target.value, 10);
                        if (Number.isNaN(raw)) return;
                        onOnlineAction({ type: 'mauve_update_room_settings', maxPoints: Math.max(1, Math.min(200, raw)) });
                      }}
                      className="w-28 rounded-xl bg-[#12392A] border border-white/15 px-3 py-2 text-sm font-mono font-bold text-[#C48A3F] focus:outline-none focus:border-[#C48A3F] disabled:opacity-60"
                    />
                    <span className="text-xs text-[#8DB8A2]">win cap; a hand dealt complete wins at this (default {MAUVE_SCORING.maxPointsDefault})</span>
                  </div>
                </div>

                <div className="rounded-xl bg-[#0C2A1D] border border-white/10 p-3 space-y-1">
                  <SettingToggle
                    label="Only next player clockwise can claim All Different sets"
                    checked={mauveOnlineState.ruleConfig.allDifferentNextPlayerOnly}
                    disabled={!isHost}
                    onToggle={() =>
                      onOnlineAction({
                        type: 'mauve_update_room_settings',
                        allDifferentNextPlayerOnly:
                          !mauveOnlineState.ruleConfig.allDifferentNextPlayerOnly,
                      })
                    }
                  />
                  <SettingToggle
                    label="Allow All Different as a valid set"
                    checked={mauveOnlineState.ruleConfig.allDifferentCountsPoints}
                    disabled={!isHost}
                    onToggle={() =>
                      onOnlineAction({
                        type: 'mauve_update_room_settings',
                        allDifferentCountsPoints:
                          !mauveOnlineState.ruleConfig.allDifferentCountsPoints,
                      })
                    }
                  />
                  <SettingToggle
                    label="Keep scoring guide & tile pool on screen"
                    checked={mauveOnlineState.showRulesOnScreen}
                    disabled={!isHost}
                    onToggle={() =>
                      onOnlineAction({
                        type: 'mauve_update_room_settings',
                        showRulesOnScreen: !mauveOnlineState.showRulesOnScreen,
                      })
                    }
                  />
                  <SettingToggle
                    label="Show all discards together in center"
                    checked={mauveOnlineState.centerDiscardPool}
                    disabled={!isHost}
                    onToggle={() =>
                      onOnlineAction({
                        type: 'mauve_update_room_settings',
                        centerDiscardPool: !mauveOnlineState.centerDiscardPool,
                      })
                    }
                  />
                  {mauveOnlineState.centerDiscardPool && (
                    <SettingToggle
                      label="Group center discards by tile type"
                      checked={mauveOnlineState.centerDiscardSorted}
                      disabled={!isHost}
                      onToggle={() =>
                        onOnlineAction({
                          type: 'mauve_update_room_settings',
                          centerDiscardSorted: !mauveOnlineState.centerDiscardSorted,
                        })
                      }
                    />
                  )}
                  <SettingToggle
                    label="Color-code discarded tiles by player"
                    checked={mauveOnlineState.colorCodeDiscardsByPlayer}
                    disabled={!isHost}
                    onToggle={() =>
                      onOnlineAction({
                        type: 'mauve_update_room_settings',
                        colorCodeDiscardsByPlayer: !mauveOnlineState.colorCodeDiscardsByPlayer,
                      })
                    }
                  />
                  <ClockSettings
                    clock={{ ...DEFAULT_MAUVE_CLOCK, ...(mauveOnlineState.clock ?? {}) }}
                    disabled={!isHost}
                    onChange={(patch) => onOnlineAction({ type: 'mauve_update_room_settings', clock: patch })}
                  />
                </div>

                {isHost ? (
                  <button
                    type="button"
                    disabled={mauveOnlineState.players.length < 2}
                    onClick={() => onOnlineAction({ type: 'mauve_start_game' })}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#C82828] hover:bg-[#DB3A3A] disabled:opacity-50 text-[#F5F0E1] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Deal Round 1 ({mauveOnlineState.players.length} Players)</span>
                  </button>
                ) : (
                  <div className="rounded-xl bg-[#12392A] border border-white/10 px-4 py-3 text-xs text-[#BCD6C6] text-center">
                    Waiting for host to deal the opening tiles...
                  </div>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // 2. Online Pre-Game Room View (Preserved LexiJong Edition)
  if (onlineState && onlineState.phase === 'LOBBY') {
    const isHost = onlineState.hostPlayerId === onlinePlayerId;
    const activeTheme = LEXICON_THEMES[onlineState.themeId];
    const inviteUrl = `${window.location.origin}/?room=${onlineState.roomId}`;

    const copyInvite = () => {
      navigator.clipboard?.writeText(inviteUrl).catch(() => {});
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    };

    return (
      <div className="min-h-screen table-felt flex flex-col">
        <header className="border-b border-white/10 px-3 sm:px-8 h-14 flex items-center justify-between gap-2 sm:gap-8">
          <span className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#F5F0E1] whitespace-nowrap shrink-0">
            LexiJong
          </span>
          <nav className="flex items-center gap-6 text-sm text-[#B7CEC4]">
            <button
              type="button"
              onClick={() => onOpenLexicon(onlineState.themeId)}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Word List
            </button>
            <button
              type="button"
              onClick={() => onOpenRules('lexijong')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Rules
            </button>
          </nav>
          <button
            type="button"
            onClick={onLeaveOnline}
            className="px-4 py-2 text-xs font-bold rounded-lg bg-white/10 hover:bg-white/15 text-[#F5F0E1] whitespace-nowrap shrink-0 transition-colors"
          >
            Leave Table
          </button>
        </header>

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-8 flex flex-col justify-center">
          <div className="rounded-2xl bg-[#0A221B]/90 border border-white/12 p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
              <div>
                <p className="text-xs text-[#9AB8AC]">
                  Online Table · {onlineState.players.length}/{onlineState.maxPlayers} Seated
                </p>
                <h1 className="text-3xl font-bold text-[#F5F0E1] mt-1 tracking-tight">
                  Room{' '}
                  <span className="font-mono text-[#E6A735] tracking-wider">
                    {onlineState.roomId}
                  </span>
                </h1>
              </div>

              <button
                type="button"
                onClick={copyInvite}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#14392D] hover:bg-[#194738] border border-white/15 text-sm font-bold text-[#F5F0E1] inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4 text-[#E6A735]" />
                )}
                <span>{copiedCode ? 'Invite Link Copied' : 'Copy Invite Link'}</span>
              </button>
            </div>

            {onlineError && (
              <div className="rounded-xl bg-rose-950/70 border border-rose-400/30 px-4 py-3 text-sm text-rose-200">
                {onlineError}
              </div>
            )}

            <div className="grid md:grid-cols-12 gap-6">
              <div className="md:col-span-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F5F0E1]">Seated Players &amp; Word Helper</h2>
                  {isHost && onlineState.players.length < onlineState.maxPlayers && (
                    <button
                      type="button"
                      onClick={() => onOnlineAction({ type: 'add_bot' })}
                      className="px-3 py-1.5 rounded-lg bg-[#14392D] hover:bg-[#1B4A3B] text-xs font-bold text-[#E6A735] inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Bot
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {onlineState.players.map((p, idx) => {
                    const helperOn = onlineState.wordHelperByPlayer[p.id] ?? true;
                    const canToggle = isHost || p.id === onlinePlayerId;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#102E24] border border-white/10"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs text-[#89A89B] tabular-nums">
                            0{idx + 1}
                          </span>
                          {p.isBot ? (
                            <Bot className="w-4 h-4 text-[#E6A735] shrink-0" />
                          ) : (
                            <Users className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                          <span className="text-sm font-medium text-[#F5F0E1] truncate">
                            {p.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!p.isBot && (
                            <button
                              type="button"
                              disabled={!canToggle}
                              onClick={() =>
                                onOnlineAction({
                                  type: 'update_room_settings',
                                  toggleWordHelperForPlayerId: p.id,
                                })
                              }
                              className={`px-2 py-1 rounded text-[11px] font-bold border ${
                                helperOn
                                  ? 'bg-emerald-950/75 border-emerald-400/40 text-emerald-200'
                                  : 'bg-[#0B221B] border-white/10 text-[#7F9E91]'
                              } disabled:opacity-60`}
                            >
                              Sort: {helperOn ? 'On' : 'Off'}
                            </button>
                          )}
                          {isHost && p.isBot && (
                            <button
                              type="button"
                              onClick={() => onOnlineAction({ type: 'remove_bot', botId: p.id })}
                              aria-label={`Remove ${p.name}`}
                              className="p-1.5 rounded-lg text-[#89A89B] hover:text-rose-300 hover:bg-white/5"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="md:col-span-7 space-y-4">
                <div>
                  <label className="block text-xs text-[#9AB8AC] mb-1.5">
                    Target Lexicon ({activeTheme.words.length} words · {activeTheme.tier})
                  </label>
                  <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                    {LEXICON_ORDER.map((tid) => {
                      const meta = LEXICON_THEMES[tid];
                      return (
                        <button
                          key={tid}
                          type="button"
                          disabled={!isHost}
                          onClick={() =>
                            onOnlineAction({ type: 'update_room_settings', themeId: tid })
                          }
                          className={`px-3 py-2 rounded-xl text-left border transition-colors ${
                            onlineState.themeId === tid
                              ? 'bg-[#E6A735] text-[#17211E] border-[#E6A735]'
                              : 'bg-[#102E24] text-[#D1E0D9] border-white/10 hover:border-white/25 disabled:opacity-60'
                          }`}
                        >
                          <div className="text-xs font-semibold truncate">{meta.name}</div>
                          <div
                            className={`text-[11px] font-mono tabular-nums ${
                              onlineState.themeId === tid ? 'text-[#14402F]' : 'text-[#8AA99C]'
                            }`}
                          >
                            {meta.tier} · {meta.words.length} words
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl bg-[#0D271F] border border-white/10 p-3 space-y-1">
                  <SettingToggle
                    label="Keep lexicon words visible on screen"
                    checked={onlineState.showLexiconOnScreen}
                    disabled={!isHost}
                    onToggle={() =>
                      onOnlineAction({
                        type: 'update_room_settings',
                        showLexiconOnScreen: !onlineState.showLexiconOnScreen,
                      })
                    }
                  />
                  <SettingToggle
                    label="Show all discards together in center"
                    checked={onlineState.centerDiscardPool}
                    disabled={!isHost}
                    onToggle={() =>
                      onOnlineAction({
                        type: 'update_room_settings',
                        centerDiscardPool: !onlineState.centerDiscardPool,
                      })
                    }
                  />
                  {onlineState.centerDiscardPool && (
                    <SettingToggle
                      label="Sort center discards alphabetically (vs chronological)"
                      checked={onlineState.centerDiscardAlpha}
                      disabled={!isHost}
                      onToggle={() =>
                        onOnlineAction({
                          type: 'update_room_settings',
                          centerDiscardAlpha: !onlineState.centerDiscardAlpha,
                        })
                      }
                    />
                  )}
                  <SettingToggle
                    label="Color-code discarded letters by player"
                    checked={onlineState.colorCodeDiscardsByPlayer}
                    disabled={!isHost}
                    onToggle={() =>
                      onOnlineAction({
                        type: 'update_room_settings',
                        colorCodeDiscardsByPlayer: !onlineState.colorCodeDiscardsByPlayer,
                      })
                    }
                  />
                </div>

                {isHost ? (
                  <button
                    type="button"
                    disabled={onlineState.players.length < 2}
                    onClick={() => onOnlineAction({ type: 'start_game' })}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#E6A735] hover:bg-[#efb64e] disabled:opacity-50 text-[#17211E] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Deal Round 1 ({onlineState.players.length} Players)</span>
                  </button>
                ) : (
                  <div className="rounded-xl bg-[#102E24] border border-white/10 px-4 py-3 text-xs text-[#B7CEC4] text-center">
                    Waiting for host to deal the opening tiles...
                  </div>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // 3. Main Landing / Setup View
  return (
    <div className={`min-h-screen flex flex-col ${isMauve ? 'mauve-table-felt' : 'table-felt'}`}>
      {/* Top Bar Contract: [Brand] — [Nav Links] — [Primary CTA] */}
      <header className="border-b border-white/10 px-3 sm:px-8 h-14 flex items-center justify-between gap-2 sm:gap-8">
        <span className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#F5F0E1] whitespace-nowrap shrink-0">
          {isMauve ? 'ChroMaJong' : 'LexiJong'}
        </span>
        <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm text-[#BCD6C6]">
          {!isMauve && (
            <button
              type="button"
              onClick={() => onOpenLexicon(themeId)}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Lexicons
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenRules(gameEdition)}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            How to Play
          </button>
        </nav>
        <button
          type="button"
          onClick={() =>
            isMauve
              ? onStartMauveSolo(playerCount, playerName, currentMauveFlags)
              : onStartSolo(themeId, playerCount, playerName, currentLexiFlags)
          }
          className="px-3 sm:px-4 py-2 text-xs font-bold rounded-lg bg-[#C82828] hover:bg-[#DB3A3A] text-[#F5F0E1] whitespace-nowrap shrink-0 transition-colors"
        >
          Quick Play
        </button>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col justify-center gap-5">
        {/* Game Edition Switcher: ChroMaJong (Default) vs Preserved LexiJong Word Game */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-black/35 border border-white/10">
            <button
              type="button"
              onClick={() => onChangeGameEdition('mauve')}
              className={`min-h-[38px] px-2.5 sm:px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                isMauve
                  ? 'bg-[#C82828] text-[#F5F0E1]'
                  : 'text-[#BCD6C6] hover:text-white'
              }`}
            >
              ChroMaJong<span className="max-sm:hidden"> (Color × set)</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeGameEdition('lexijong')}
              className={`min-h-[38px] px-2.5 sm:px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                !isMauve
                  ? 'bg-[#E6A735] text-[#17211E]'
                  : 'text-[#BCD6C6] hover:text-white'
              }`}
            >
              LexiJong<span className="max-sm:hidden"> (Classic Word Edition)</span>
            </button>
          </div>

          <span className="text-xs text-[#B0D0BE]">
            {isMauve
              ? '30 Tile Types · Color x Number x Shape + Clover, Moon & Sun'
              : 'Preserved edition · 10 Tiered Word Lexicons'}
          </span>
        </div>

        <div className="w-full grid lg:grid-cols-12 gap-7 items-stretch">
          {/* Left: Domain Showcase & Tile Mechanics */}
          {isMauve ? (
            <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl bg-[#0C2A1D]/85 border border-white/10 p-6 sm:p-7">
              <div className="space-y-4">
                <p className="text-xs text-[#C48A3F] font-medium">
                  4 Players · 120 Tiles (27 types x4 + Red Clover, Blue Moon, Yellow Sun x4)
                </p>
                <h1 className="text-3xl sm:text-4xl font-bold text-[#F5F0E1] leading-[1.12] text-balance">
                  Draw, discard, and build a hand of sets.
                </h1>
                <p className="text-sm text-[#B0D0BE] leading-relaxed">
                  Twenty-seven tile types combine <strong className="text-[#F5F0E1]">Color</strong>{' '}
                  (Red, Blue, Yellow), <strong className="text-[#F5F0E1]">Number</strong> (1–3) and{' '}
                  <strong className="text-[#F5F0E1]">Shape</strong> (Circle, Triangle, Square), plus
                  3 Special Honor tiles: <strong className="text-[#F5F0E1]">Red Clover</strong>,{' '}
                  <strong className="text-[#F5F0E1]">Blue Moon</strong>, and{' '}
                  <strong className="text-[#F5F0E1]">Yellow Sun</strong>.
                </p>
              </div>

              <div className="mt-6 pt-5 border-t border-white/10 space-y-3.5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#DCEBE2] font-medium">
                      Special &amp; Standard Pure Triples (Pong)
                    </span>
                    <span className="font-mono font-bold text-[#C48A3F]">
                      any player may Pong
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {SET_SAMPLE_KEYS.pure_triple.map((k, i) => (
                      <MauveTileView
                        key={i}
                        tile={TILE_META_BY_KEY[k]}
                        size="sm"
                        locked
                        claimedMark={i === 2}
                      />
                    ))}
                    <span className="text-xs text-[#5F8F77] px-0.5">/</span>
                    <MauveTileView tile={TILE_META_BY_KEY.red_1_clover} size="sm" />
                    <MauveTileView tile={TILE_META_BY_KEY.blue_1_moon} size="sm" />
                    <MauveTileView tile={TILE_META_BY_KEY.yellow_1_sun} size="sm" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#D0E4D8]">{SET_RULES.set_0same.label}</span>
                      <span className="font-mono font-bold text-emerald-300">
                        {allDifferentCountsPoints ? 'On' : 'Off'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {SET_SAMPLE_KEYS.set_0same.map((k, i) => (
                        <MauveTileView
                          key={i}
                          tile={TILE_META_BY_KEY[k]}
                          size="xs"
                          showCode={false}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#D0E4D8]">{SET_RULES.set_2same.label}</span>
                      <span className="font-mono font-bold text-[#8DB8A2]">next player</span>
                    </div>
                    <div className="flex items-center gap-1">
                      {SET_SAMPLE_KEYS.set_2same.map((k, i) => (
                        <MauveTileView
                          key={i}
                          tile={TILE_META_BY_KEY[k]}
                          size="xs"
                          showCode={false}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-[#8DB8A2]">
                  Points come from hand patterns: concealed +1, self-draw +{MAUVE_SCORING.selfDraw}, locked win +{MAUVE_SCORING.lockedWin}, special triple +4, all 3
                  special triples +16, single color +7 and more. Jackpot: the Truly Bad Hand pays{' '}
                  {MAUVE_SCORING.jackpot.points}. Self-draw: everyone else splits the payment; claimed
                  discard: the discarder pays it all.
                </p>
              </div>
            </div>
          ) : (
            <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl bg-[#09211A]/80 border border-white/10 p-6 sm:p-7">
              <div className="space-y-4">
                <p className="text-xs text-[#E6A735] font-medium">
                  2–6 Players · 10 Tiered Lexicons · Mahjong × Scrabble
                </p>
                <h1 className="text-3xl sm:text-4xl font-bold text-[#F5F0E1] leading-[1.12] text-balance">
                  Draw, deduce, and claim words across the table.
                </h1>
                <p className="text-sm text-[#B8CEC4] leading-relaxed">
                  Every lexicon uses a tight set of 4 to 20 words and limits the tile bag strictly
                  to letters in those words. Watch the shared discard pool, read opponents&apos; rack
                  spacing, and claim discards by exposing a completed word face-up.
                </p>
              </div>

              <div className="mt-7 pt-5 border-t border-white/10 space-y-4">
                <div className="flex items-center justify-between text-xs text-[#9AB8AC]">
                  <span>Example: Core Colors (9 words)</span>
                  <span className="font-mono tabular-nums text-emerald-300">3 + 6 = 9</span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1 p-1.5 rounded-xl bg-[#0F3227] border border-emerald-400/25">
                    {SAMPLE_RED.map((t, idx) => (
                      <TileView
                        key={t.id}
                        tile={t}
                        size="sm"
                        locked
                        claimedMark={idx === 2}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-mono text-[#89A89B]">+</span>
                  <div className="flex items-center gap-1 p-1.5 rounded-xl bg-[#0F3227] border border-white/10">
                    {SAMPLE_ORANGE.map((t) => (
                      <TileView key={t.id} tile={t} size="sm" />
                    ))}
                  </div>
                </div>

                <p className="text-xs text-[#9AB8AC]">
                  Drag a tile slightly left or right to add or close word spaces in your rack—or
                  cycle through optimal word combinations with the Sort Words helper.
                </p>
              </div>
            </div>
          )}

          {/* Right: Table Configuration */}
          <div
            className={`lg:col-span-7 rounded-2xl border border-white/12 p-5 sm:p-7 shadow-2xl flex flex-col justify-between space-y-5 ${
              isMauve ? 'bg-[#0C2A1D]/95' : 'bg-[#0A221B]/95'
            }`}
          >
            <div className="space-y-4">
              {/* Play Mode Switch */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/35 border border-white/10">
                <button
                  type="button"
                  onClick={() => setModeTab('solo')}
                  className={`min-h-[40px] px-2 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    modeTab === 'solo'
                      ? 'bg-[#C82828] text-[#F5F0E1]'
                      : 'text-[#BCD6C6] hover:text-white'
                  }`}
                >
                  Solo vs AI
                </button>
                <button
                  type="button"
                  onClick={() => setModeTab('online')}
                  className={`min-h-[40px] px-2 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    modeTab === 'online'
                      ? 'bg-[#C82828] text-[#F5F0E1]'
                      : 'text-[#BCD6C6] hover:text-white'
                  }`}
                >
                  Online Room
                </button>
                <button
                  type="button"
                  onClick={() => setModeTab('pass')}
                  className={`min-h-[40px] px-2 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    modeTab === 'pass'
                      ? 'bg-[#C82828] text-[#F5F0E1]'
                      : 'text-[#BCD6C6] hover:text-white'
                  }`}
                >
                  Pass &amp; Play
                </button>
              </div>

              {modeTab === 'online' && (
                <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
                  <button
                    type="button"
                    onClick={() => setOnlineActionTab('create')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      onlineActionTab === 'create'
                        ? 'bg-white/15 text-white'
                        : 'text-[#8DB8A2] hover:text-white'
                    }`}
                  >
                    Create Table
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlineActionTab('join')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      onlineActionTab === 'join'
                        ? 'bg-white/15 text-white'
                        : 'text-[#8DB8A2] hover:text-white'
                    }`}
                  >
                    Join by Code
                  </button>
                </div>
              )}

              {onlineError && modeTab === 'online' && (
                <div className="rounded-xl bg-rose-950/70 border border-rose-400/30 px-3.5 py-2.5 text-xs text-rose-200">
                  {onlineError}
                </div>
              )}

              {/* Player Name / Seats */}
              {modeTab !== 'pass' && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#BCD6C6] mb-1.5">Your Name</label>
                    <input
                      type="text"
                      value={playerName}
                      maxLength={16}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Enter name"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/25 border border-white/12 text-sm text-[#F5F0E1] focus:outline-none focus:ring-2 focus:ring-[#C48A3F]"
                    />
                  </div>
                  {modeTab === 'online' && onlineActionTab === 'join' && (
                    <div>
                      <label className="block text-xs text-[#BCD6C6] mb-1.5">Room Code</label>
                      <input
                        type="text"
                        value={joinCode}
                        maxLength={6}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="e.g. JADE7"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-black/25 border border-white/12 text-sm font-mono uppercase tracking-widest text-[#F5F0E1] focus:outline-none focus:ring-2 focus:ring-[#C48A3F]"
                      />
                    </div>
                  )}
                  {(modeTab === 'solo' || (modeTab === 'online' && onlineActionTab === 'create')) && (
                    <div>
                      <label className="block text-xs text-[#BCD6C6] mb-1.5">Table Size</label>
                      <div className="flex gap-1">
                        {[2, 3, 4, 5, 6].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => {
                              setPlayerCount(n);
                              if (botFill >= n) setBotFill(n - 1);
                            }}
                            className={`flex-1 min-h-[42px] rounded-lg text-xs font-mono font-semibold transition-colors ${
                              playerCount === n
                                ? 'bg-[#C82828] text-[#F5F0E1]'
                                : 'bg-black/25 text-[#B0D0BE] hover:bg-white/10'
                            }`}
                          >
                            {n}P
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {modeTab === 'online' && onlineActionTab === 'create' && (
                <div>
                  <label className="block text-xs text-[#BCD6C6] mb-1.5">
                    Fill Empty Seats with AI Bots ({botFill})
                  </label>
                  <div className="flex gap-1.5">
                    {Array.from({ length: playerCount }).map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setBotFill(idx)}
                        className={`flex-1 py-2 rounded-lg text-xs font-mono font-bold transition-colors ${
                          botFill === idx
                            ? 'bg-emerald-500 text-[#0B231C]'
                            : 'bg-black/25 text-[#BCD6C6] hover:bg-white/10'
                        }`}
                      >
                        {idx}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {modeTab === 'pass' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-[#BCD6C6] mb-1.5">
                      Players at Device &amp; Sort Helper
                    </label>
                    <div className="flex gap-1.5">
                      {[2, 3, 4, 5, 6].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setPlayerCount(n)}
                          className={`flex-1 min-h-[40px] rounded-lg text-xs font-mono font-bold transition-colors ${
                            playerCount === n
                              ? 'bg-[#C82828] text-[#F5F0E1]'
                              : 'bg-black/25 text-[#B0D0BE] hover:bg-white/10'
                          }`}
                        >
                          {n}P
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {Array.from({ length: playerCount }).map((_, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          maxLength={14}
                          value={passNames[idx]}
                          onChange={(e) => {
                            const next = [...passNames];
                            next[idx] = e.target.value;
                            setPassNames(next);
                          }}
                          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-black/25 border border-white/10 text-xs text-[#F5F0E1] focus:outline-none focus:ring-1 focus:ring-[#C48A3F]"
                        />
                        <button
                          type="button"
                          onClick={() => toggleSeatHelper(idx)}
                          className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border whitespace-nowrap shrink-0 transition-colors ${
                            helperBySeat[idx]
                              ? 'bg-emerald-950/80 border-emerald-400/45 text-emerald-200'
                              : 'bg-black/25 border-white/10 text-[#7FAA94]'
                          }`}
                        >
                          {isMauve ? 'Hints' : 'Sort'}: {helperBySeat[idx] ? 'On' : 'Off'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Game-Specific Rules Section */}
              {!(modeTab === 'online' && onlineActionTab === 'join') &&
                (isMauve ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          {
                            id: 'standard_12',
                            title: '4 sets · 12 tiles',
                            sub: 'Standard Mahjong depth',
                          },
                          {
                            id: 'quick_9',
                            title: '3 sets · 9 tiles',
                            sub: 'Quick 3-meld table',
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMauvePreset(opt.id)}
                          className={`p-3 rounded-xl text-left border transition-colors ${
                            mauvePreset === opt.id
                              ? 'bg-[#14402F] border-[#C48A3F] text-[#F5F0E1]'
                              : 'bg-[#0C2A1D] border-white/10 text-[#BCD6C6] hover:border-white/25'
                          }`}
                        >
                          <div className="text-sm font-semibold">{opt.title}</div>
                          <div className="text-[11px] text-[#8DB8A2] mt-0.5">{opt.sub}</div>
                        </button>
                      ))}
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs text-[#BCD6C6] mb-1.5">
                        <label htmlFor="setup-min-win-points">Minimum Points to Win</label>
                        <span className="font-mono text-[#C48A3F] font-semibold">
                          Need {minWinPoints}+ pts
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <input
                          id="setup-min-win-points"
                          type="number"
                          min={0}
                          max={36}
                          step={1}
                          value={minWinPoints}
                          onChange={(e) => {
                            const raw = parseInt(e.target.value, 10);
                            if (Number.isNaN(raw)) {
                              setMinWinPoints(0);
                              return;
                            }
                            setMinWinPoints(Math.max(0, Math.min(36, raw)));
                          }}
                          className="w-28 rounded-xl bg-[#0C2A1D] border border-white/15 px-3.5 py-2 text-sm font-mono font-bold text-[#C48A3F] focus:outline-none focus:border-[#C48A3F]"
                        />
                        <span className="text-xs text-[#8DB8A2]">
                          Blocks winning hands below this point total (default {MAUVE_SCORING.minWinPointsDefault})
                        </span>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs text-[#BCD6C6] mb-1.5">
                        <label htmlFor="setup-max-points">Max Points</label>
                        <span className="font-mono text-[#C48A3F] font-semibold">Cap {maxPoints} pts</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <input
                          id="setup-max-points"
                          type="number"
                          min={1}
                          max={200}
                          step={1}
                          value={maxPoints}
                          onChange={(e) => {
                            const raw = parseInt(e.target.value, 10);
                            if (Number.isNaN(raw)) return;
                            setMaxPoints(Math.max(1, Math.min(200, raw)));
                          }}
                          className="w-28 rounded-xl bg-[#0C2A1D] border border-white/15 px-3.5 py-2 text-sm font-mono font-bold text-[#C48A3F] focus:outline-none focus:border-[#C48A3F]"
                        />
                        <span className="text-xs text-[#8DB8A2]">
                          Any win is capped here. A hand dealt complete wins at once for exactly this (default {MAUVE_SCORING.maxPointsDefault})
                        </span>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs text-[#BCD6C6] mb-1.5">
                        <label htmlFor="setup-deck">Deck</label>
                        <span className="font-mono text-[#C48A3F] font-semibold">{playableDecks.find((d) => d.id === mainDeckId)?.name ?? 'Built-in'}</span>
                      </div>
                      <select
                        id="setup-deck"
                        value={playableDecks.some((d) => d.id === mainDeckId) ? mainDeckId : ''}
                        onChange={(e) => { setMainDeckId(e.target.value); try { localStorage.setItem(MAIN_DECK_KEY, e.target.value); } catch { /* ignore */ } }}
                        className="w-full rounded-xl bg-[#0C2A1D] border border-white/15 px-3 py-2 text-sm text-[#F5F0E1] focus:outline-none focus:border-[#C48A3F]"
                      >
                        <option value="">Built-in deck</option>
                        {playableDecks.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.dealSize}-tile hands)</option>)}
                      </select>
                      <span className="text-xs text-[#8DB8A2]">
                        A deck from the Set Sketcher: its tiles, set rules, hand types and scoring replace the built-in ones (solo and pass-and-play). Claim rules the sketcher can't build stay the game's.
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs text-[#BCD6C6] mb-1.5">
                        <span>Copies of each special (Clover, Moon, Sun)</span>
                        <span className="font-mono text-[#C48A3F] font-semibold">
                          {27 * MAUVE_SCORING.copiesPerTile + 3 * specialCopies} tiles
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {MAUVE_SCORING.specialCopiesOptions.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setSpecialCopies(n)}
                            className={`min-w-[40px] px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors ${
                              specialCopies === n
                                ? 'bg-[#C82828] text-[#F5F0E1] border-[#C48A3F]'
                                : 'bg-[#0C2A1D] text-[#D0E4D8] border-white/15 hover:border-white/30'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#0C2A1D] border border-white/10 px-3.5 py-2.5 space-y-1">
                      {modeTab !== 'pass' && (
                        <SettingToggle
                          label={`Set highlights & pair hints for ${playerName.trim() || 'You'}`}
                          checked={helperBySeat[0]}
                          onToggle={() => toggleSeatHelper(0)}
                        />
                      )}
                      <SettingToggle
                        label="Only the person after the discarder can claim to create an All Different set"
                        checked={allDifferentNextPlayerOnly}
                        onToggle={() => setAllDifferentNextPlayerOnly((v) => !v)}
                      />
                      <SettingToggle
                        label="Allow All Different as a valid set"
                        checked={allDifferentCountsPoints}
                        onToggle={() => setAllDifferentCountsPoints((v) => !v)}
                      />
                      <SettingToggle
                        label="Keep scoring guide & tile pool counts on screen"
                        checked={mauveShowGuide}
                        onToggle={() => setMauveShowGuide((v) => !v)}
                      />
                      <SettingToggle
                        label="Show all discarded tiles together in center"
                        checked={centerDiscardPool}
                        onToggle={() => setCenterDiscardPool((v) => !v)}
                      />
                      {centerDiscardPool && (
                        <SettingToggle
                          label="Group center discards by tile type (off = chronological)"
                          checked={mauveCenterSorted}
                          onToggle={() => setMauveCenterSorted((v) => !v)}
                        />
                      )}
                      <SettingToggle
                        label="Color-code discarded tiles by player"
                        checked={colorCodeDiscardsByPlayer}
                        onToggle={() => setColorCodeDiscardsByPlayer((v) => !v)}
                      />
                      {HELPER_KEYS.map((h) => (
                        <SettingToggle
                          key={h.key}
                          label={h.label}
                          checked={helperFlags[h.key]}
                          onToggle={() => setHelperFlag(h.key, !helperFlags[h.key])}
                        />
                      ))}
                      <ClockSettings
                        clock={mauveClock}
                        onChange={(patch) => setMauveClock((c) => ({ ...c, ...patch }))}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="text-xs text-[#9AB8AC]">
                        Choose Target Lexicon ({theme.words.length} words)
                      </label>
                      <button
                        type="button"
                        onClick={() => onOpenLexicon(themeId)}
                        className="text-xs text-[#E6A735] hover:underline inline-flex items-center gap-1"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Preview {theme.name}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                      {TIER_FILTERS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setTierFilter(f.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
                            tierFilter === f.id
                              ? 'bg-white/15 text-[#F5F0E1]'
                              : 'bg-[#0E2B22] text-[#8AA99C] hover:text-white'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                      {visibleThemes.map((meta) => {
                        const active = themeId === meta.id;
                        return (
                          <button
                            key={meta.id}
                            type="button"
                            onClick={() => setThemeId(meta.id)}
                            className={`p-2.5 rounded-xl text-left border transition-colors ${
                              active
                                ? 'bg-[#154133] border-[#E6A735] text-[#F5F0E1]'
                                : 'bg-[#0E2B22] border-white/10 text-[#B7CEC4] hover:border-white/25'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-[#F5F0E1] truncate">
                                {meta.name}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-[#E6A735] shrink-0">
                                {meta.words.length}w
                              </span>
                            </div>
                            <div className="text-[11px] text-[#8AA99C] mt-0.5 truncate">
                              {meta.tier} · {meta.targetTiles} tiles · {meta.tagline}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-xl bg-[#0D271F] border border-white/10 px-3.5 py-2.5 space-y-1">
                      {modeTab !== 'pass' && (
                        <SettingToggle
                          label={
                            modeTab === 'online'
                              ? 'Word Sort Helper for players (toggleable per seat inside room)'
                              : `Word Sort Helper for ${playerName.trim() || 'You'}`
                          }
                          checked={helperBySeat[0]}
                          onToggle={() => toggleSeatHelper(0)}
                        />
                      )}
                      <SettingToggle
                        label="Keep all lexicon words visible on screen"
                        checked={showLexiconOnScreen}
                        onToggle={() => setShowLexiconOnScreen((v) => !v)}
                      />
                      <SettingToggle
                        label="Show all discarded tiles together in center"
                        checked={centerDiscardPool}
                        onToggle={() => setCenterDiscardPool((v) => !v)}
                      />
                      {centerDiscardPool && (
                        <SettingToggle
                          label="Arrange center discards alphabetically (off = chronological)"
                          checked={centerDiscardAlpha}
                          onToggle={() => setCenterDiscardAlpha((v) => !v)}
                        />
                      )}
                      <SettingToggle
                        label="Color-code discarded tiles by player"
                        checked={colorCodeDiscardsByPlayer}
                        onToggle={() => setColorCodeDiscardsByPlayer((v) => !v)}
                      />
                    </div>
                  </div>
                ))}
            </div>

            {/* Primary CTA */}
            <div>
              {modeTab === 'solo' && (
                <button
                  type="button"
                  onClick={() =>
                    isMauve
                      ? onStartMauveSolo(playerCount, playerName, currentMauveFlags)
                      : onStartSolo(themeId, playerCount, playerName, currentLexiFlags)
                  }
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#C82828] hover:bg-[#DB3A3A] text-[#F5F0E1] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Deal {playerCount}-Player Table</span>
                </button>
              )}

              {modeTab === 'pass' && (
                <button
                  type="button"
                  onClick={() =>
                    isMauve
                      ? onStartMauvePassAndPlay(
                          passNames.slice(0, playerCount),
                          currentMauveFlags
                        )
                      : onStartPassAndPlay(
                          themeId,
                          passNames.slice(0, playerCount),
                          currentLexiFlags
                        )
                  }
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#C82828] hover:bg-[#DB3A3A] text-[#F5F0E1] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Start Pass &amp; Play ({playerCount} Players)</span>
                </button>
              )}

              {modeTab === 'online' && onlineActionTab === 'create' && (
                <button
                  type="button"
                  onClick={() =>
                    isMauve
                      ? onCreateMauveOnline(
                          playerName,
                          mauvePreset,
                          minWinPoints,
                          playerCount,
                          botFill,
                          mauveShowGuide,
                          helperBySeat[0],
                          centerDiscardPool,
                          mauveCenterSorted,
                          colorCodeDiscardsByPlayer,
                          allDifferentNextPlayerOnly,
                          allDifferentCountsPoints,
                          specialCopies,
                          mauveClock
                        )
                      : onCreateOnline(
                          playerName,
                          themeId,
                          playerCount,
                          botFill,
                          showLexiconOnScreen,
                          helperBySeat[0],
                          centerDiscardPool,
                          centerDiscardAlpha,
                          colorCodeDiscardsByPlayer
                        )
                  }
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#C82828] hover:bg-[#DB3A3A] text-[#F5F0E1] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
                >
                  <Users className="w-4 h-4" />
                  <span>Open Online Table</span>
                </button>
              )}

              {modeTab === 'online' && onlineActionTab === 'join' && (
                <button
                  type="button"
                  disabled={!joinCode.trim()}
                  onClick={() => onJoinOnline(joinCode, playerName, isMauve)}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#C82828] hover:bg-[#DB3A3A] disabled:opacity-50 text-[#F5F0E1] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
                >
                  <Users className="w-4 h-4" />
                  <span>Join Room {joinCode || ''}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
