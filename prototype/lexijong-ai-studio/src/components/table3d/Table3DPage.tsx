import type { LocalMauveSetupConfig } from '../../hooks/useLocalMauveGame.ts';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, RotateCcw } from 'lucide-react';
import { buildTypes, DEFAULT_CONFIG } from '../../../shared/deckConfig.ts';
import { DEFAULT_DECK } from '../../../shared/mauveProbability.ts';
import { loadPlayableDecks, resolveMainDeck } from '../../deckPlay.ts';
import { getDevValues } from '../../devpanel/devSettings.ts';
import { soundFX } from '../../utils/sound.ts';
import type { DieFace } from '../../../shared/identity.ts';
import { activeDeckGame } from '../../../shared/deckGame.ts';
import { useTileLook } from '../sketcher/tileLook.ts';
import { breakFaces, ChipSource, chipTints, faceKey, IdentitySource, identityFaces, paintChip, paintDealerDie, paintDie, paintValueChip, useChipKinds } from './chipArt.tsx';
import { ArtSource, buildAtlas } from './tileArt.tsx';
import { buildHkAtlas } from './hkArt.ts';
import { HK_GAME } from '../../../shared/hkMahjong.ts';
import { PlayLayer, trialDraw } from './PlayLayer.tsx';
import { readModel, SEATS, TableScene, tintKey, type Info, type Step } from './tableScene.ts';
import { tileKinds, type TileKind } from './tileKinds.ts';
import { setChecker } from './tableHands.ts';
import './devTab.css';
import { DEFAULTS, GROUPS, loadSettings, saveSettings, type Group, type NumDef, type Settings } from './tableSettings.ts';

/**
 * Dev mode page "3D table" (#table3d): a test bench for how the game could look on a real table. The animation buttons play no rules, they only show
 * how things look; gameplay mode plays a real local game of its own (PlayLayer.tsx). Loaded (with the models) only when the page is opened.
 */
const btn = 'px-2.5 py-1 rounded-lg text-xs border border-white/15 bg-[#0C2A1D]/85 hover:bg-white/10 disabled:opacity-40 disabled:cursor-default';
const btnStop = 'px-2.5 py-1 rounded-lg text-xs border border-red-400/50 text-red-300 bg-[#0C2A1D]/85 hover:bg-white/10';
const btnGo = 'px-2.5 py-1 rounded-lg text-xs border border-emerald-400/50 text-emerald-300 bg-[#0C2A1D]/85 hover:bg-white/10 disabled:opacity-40 disabled:cursor-default';

/** A slider with a number box. The box takes any number, also past the ends of the slider, which then stretches to it. */
function Row({ d, value, onChange }: { d: NumDef; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const put = (v: number) => onChange(d.floor !== undefined ? Math.max(d.floor, v) : v);
  const changed = value !== d.def;
  return (
    <div className="text-[11px]" title={d.hint}>
      <div className="flex items-center gap-1.5">
        <span className="flex-1 text-[#DCEBE2]">{d.label}</span>
        {changed && <button type="button" className="p-0.5 rounded text-[#8DB8A2] hover:bg-white/10" aria-label={`Reset ${d.label}`} title={`Back to ${d.def}`} onClick={() => put(d.def)}><RotateCcw className="w-3 h-3" /></button>}
        <input
          type="text" inputMode="decimal" aria-label={d.label} value={text ?? String(value)}
          onChange={(e) => { setText(e.target.value); const v = Number(e.target.value.replace(',', '.')); if (e.target.value.trim() && Number.isFinite(v)) put(v); }}
          onBlur={() => setText(null)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          className="w-14 text-right tabular-nums rounded bg-[#12392A] border border-white/10 px-1 py-0.5"
        />
        <span className="w-9 text-[10px] text-[#8DB8A2]">{d.unit ?? ''}</span>
      </div>
      <input type="range" aria-label={`${d.label} slider`} min={Math.min(d.min, value)} max={Math.max(d.max, value)} step={d.step} value={value} onChange={(e) => { setText(null); put(Number(e.target.value)); }} className="w-full h-4 accent-[#F4B942]" />
    </div>
  );
}

/** A panel's tab on the right edge of the table picture. It stays in its place whether its panel is open or not. */
function EdgeTab({ label, open, top, onClick }: { label: string; open: boolean; top: number | string; onClick: () => void }) {
  return (
    <button
      type="button" onClick={onClick} aria-expanded={open} title={open ? `Close ${label}` : `Open ${label}`} style={{ top }}
      className="absolute right-0 z-[44] inline-flex flex-col items-center gap-1 rounded-l-xl border border-r-0 border-[#C48A3F]/50 bg-[#0A2418] px-1.5 py-2 text-[11px] text-[#E8B86A] hover:bg-[#12392A]"
    >
      <span aria-hidden="true">{open ? '›' : '‹'}</span>
      <span style={{ writingMode: 'vertical-rl' }}>{label}</span>
    </button>
  );
}

/** Which groups of the settings are open; remembered in this browser. */
const OPEN_KEY = 'chromajong.table3d.open';
const MODELS = 'models';
function loadOpen(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? 'null');
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
  } catch {
    // unreadable: the usual ones
  }
  return ['rows', 'cel', 'chips', 'ic1', 'ic2', 'ic3', 'shuffle', 'round', MODELS];
}

function Panel({ g, s, patch, open, setOpen }: { g: Group; s: Settings; patch: (p: Partial<Settings>) => void; open: boolean; setOpen: (v: boolean) => void }) {
  const keys = [...(g.picks ?? []).map((p) => p.key), ...g.nums.map((d) => d.key), ...(g.bools ?? []).map((b) => b.key), ...(g.colors ?? []).map((c) => c.key)];
  return (
    <section className="rounded-xl bg-[#0C2A1D] border border-white/10">
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-1 flex-1 text-left">
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
          <h2 className="font-semibold text-xs">{g.title}</h2>
        </button>
        {keys.some((k) => s[k] !== DEFAULTS[k]) && <button type="button" className="text-[10px] text-[#8DB8A2] hover:underline" onClick={() => patch(Object.fromEntries(keys.map((k) => [k, DEFAULTS[k]])))}>Reset</button>}
      </div>
      {open && (
        <div className="px-2 pb-2 space-y-1.5">
          {(g.picks ?? []).map((p) => (
            <label key={p.key} className="flex items-center gap-1.5 text-[11px]">
              <span>{p.label}</span>
              <select value={s[p.key]} onChange={(e) => patch({ [p.key]: Number(e.target.value) })} className="flex-1 min-w-0 rounded bg-[#12392A] border border-white/10 px-1 py-0.5">
                {p.options.map((o, i) => <option key={o} value={i + 1}>{o}</option>)}
              </select>
            </label>
          ))}
          {(g.bools ?? []).map((b) => (
            <label key={b.key} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
              <input type="checkbox" checked={s[b.key]} onChange={(e) => patch({ [b.key]: e.target.checked })} className="accent-[#F4B942]" /> {b.label}
            </label>
          ))}
          {g.nums.map((d) => <Row key={d.key} d={d} value={s[d.key]} onChange={(v) => patch({ [d.key]: d.whole ? Math.round(v) : v })} />)}
          {(g.colors ?? []).map((c) => (
            <div key={c.key} className="flex items-center gap-1.5 text-[11px]">
              <span className="flex-1">{c.label}</span>
              {s[c.key] ? <button type="button" className="text-[10px] text-[#8DB8A2] hover:underline" onClick={() => patch({ [c.key]: '' })}>{c.key === 'colRoom' || c.key === 'colLine' ? 'Reset' : 'As in the model'}</button> : <span className="text-[10px] text-[#8DB8A2]">{c.key === 'colRoom' || c.key === 'colLine' ? '' : 'as in the model'}</span>}
              <input type="color" aria-label={c.label} value={s[c.key] || (c.key === 'colFelt' ? '#0d5200' : c.key === 'colEdge' ? '#763b02' : c.key === 'colBack' ? '#0a5100' : c.key === 'colFront' ? '#fdfdfd' : c.key === 'colLine' ? '#0b0f0d' : '#13211b')} onChange={(e) => patch({ [c.key]: e.target.value })} className="w-9 h-6 bg-transparent" />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * `main`: a game started on the startup page is played here, with this setup. The page then is nothing but that game: always gameplay mode, its own
 * tests and game switches are away, and the look set on this page applies. `onNo3d` when the table can't be shown on this device.
 */
export default function Table3DPage({ onBack, main, onNo3d }: { onBack: () => void; main?: LocalMauveSetupConfig; onNo3d?: () => void }) {
  const [saved, setS] = useState<Settings>(() => ({ ...loadSettings(), deckId: '' })) /* the deck picked here lasts until reload; every opening starts on the main deck */;
  const s = useMemo<Settings>(() => (main ? { ...saved, play: true, hk: false, sc: false } : saved), [saved, main]);
  const keep = useRef(saved);
  keep.current = saved;
  const no3d = useRef(onNo3d);
  no3d.current = onNo3d;
  const [dev] = useState(() => document.documentElement.classList.contains('dev-mode'));
  // Turning the camera changes its settings with every movement of the mouse. The page takes them over once the camera rests: drawing the page
  // (and in a game the whole game screen) again each time made the camera stutter.
  const cam = useRef<Partial<Settings>>({});
  const camTimer = useRef(0);
  const patch = useCallback((change: Partial<Settings>) => {
    const c = cam.current;
    cam.current = {};
    setS((v) => ({ ...v, ...c, ...change }));
  }, []);
  const turned = useCallback((c: Partial<Settings>) => {
    cam.current = { ...cam.current, ...c };
    window.clearTimeout(camTimer.current);
    camTimer.current = window.setTimeout(() => patch({}), 200);
  }, [patch]);
  const rate = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(0); // counts the models put in place
  const [names, setNames] = useState({ tile: 'Tile Types.glb', table: 'Table - 1.glb' });
  const [sizes, setSizes] = useState<TileKind[]>([]);
  // Both panels are open on the test page and closed in gameplay mode; a phone starts with both closed.
  const [panel, setPanel] = useState(() => window.innerWidth >= 900 && !s.play);
  const [anims, setAnims] = useState(() => window.innerWidth >= 900 && !s.play);
  const [testing, setTesting] = useState(false);
  const [dealing, setDealing] = useState(false);
  // The dev tools of the page (dev mode only) wait behind their own tab; closed whenever the table is opened.
  const [tools, setTools] = useState(false);
  useLayoutEffect(() => {
    const at = document.documentElement.dataset;
    at.t3dev = tools ? 'open' : 'closed';
    return () => { delete at.t3dev; };
  }, [tools]);
  const [wide, setWide] = useState(() => window.innerWidth >= 900);
  const setPlay = useCallback((on: boolean) => { patch({ play: on }); setTesting(false); setPanel(!on && wide); setAnims(!on && wide); }, [patch, wide]);
  const setHk = useCallback((on: boolean) => { patch(on ? { hk: true, play: true } : { hk: false }); setTesting(false); if (on) { setPanel(false); setAnims(false); } }, [patch]);
  const setSc = useCallback((on: boolean) => { patch(on ? { sc: true, play: true } : { sc: false }); setTesting(false); if (on) { setPanel(false); setAnims(false); } }, [patch]);
  const exitPlay = useCallback(() => (main ? onBack() : setPlay(false)), [main, onBack, setPlay]);
  useEffect(() => {
    const f = () => setWide(window.innerWidth >= 900);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  const [open, setOpen] = useState(loadOpen);
  useEffect(() => { try { localStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch { /* storage full: only not remembered */ } }, [open]);
  const toggle = (id: string, on: boolean) => setOpen((l) => (on ? [...l.filter((x) => x !== id), id] : l.filter((x) => x !== id)));
  // Panels beside the table: whatever hangs on the right edge of the window during a game keeps clear of them.
  const dock = (panel ? 270 : 0) + (anims ? 150 : 0);
  useEffect(() => {
    document.body.style.setProperty('--t3dock', `${dock}px`);
    return () => { document.body.style.removeProperty('--t3dock'); };
  }, [dock]);
  const [copied, setCopied] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const artHost = useRef<HTMLDivElement>(null);
  const scene = useRef<TableScene | null>(null);
  const live = useRef(s);
  live.current = s;
  const quiet = useRef(testing), busy = useRef(dealing);
  quiet.current = testing; busy.current = dealing;

  // The deck: its tiles and how many of each. Read without activating it, so a game in progress keeps its own deck.
  const [decks] = useState(() => loadPlayableDecks());
  const [waiting] = useState(() => activeDeckGame()); // a game on the main page: gameplay mode plays with its deck too, there can only be one
  const chosen = useMemo(() => decks.find((d) => d.id === s.deckId) ?? resolveMainDeck(decks, getDevValues()), [decks, s.deckId]);
  const base = main ? main.deck ?? null : s.hk ? HK_GAME : (s.play ? waiting : null) ?? chosen;
  // TEST switch: sets must be one color. A copy of the deck, so the saved deck is never touched.
  const deck = useMemo(() => (base && s.sc && s.play && !s.hk ? { ...base, singleColorSets: true } : base), [base, s.sc, s.play, s.hk]);
  const { tiles, bag, check } = useMemo(() => {
    const spec = deck?.deck ?? DEFAULT_DECK;
    const all = buildTypes(deck?.cfg ?? DEFAULT_CONFIG).map((t) => ({ t, n: spec.perTile?.[t.key] ?? (t.special ? spec.specialCopies : spec.copiesPerTile) })).filter((x) => x.n > 0);
    const list = all.map((x) => x.t);
    return { tiles: list, check: setChecker(list, deck?.cfg.props ?? DEFAULT_CONFIG.props), bag: all.flatMap((x, i) => Array<number>(x.n).fill(i)) };
  }, [deck]);

  useEffect(() => {
    let sc: TableScene;
    try {
      sc = new TableScene(host.current!, live.current, {
        onInfo: setInfo,
        onCamera: turned,
        onRate: (r) => { if (rate.current) rate.current.textContent = `${r.fps} pictures per second · slowest ${r.slowest} ms · page ${r.own} ms · ${r.pixels} · ${r.card}`; },
        onSound: (kind, strength) => {
          if (!live.current.sound) return;
          // In a game its own sounds play for these; the table adds only what the game has no sound for.
          if (live.current.play && !quiet.current && (kind === 'land' || kind === 'claim' || kind === 'win' || (kind === 'draw' && !busy.current))) return;
          if (kind === 'land') soundFX.playDiscard();
          else if (kind === 'draw') soundFX.playDraw();
          else if (kind === 'shuffle') soundFX.playRoundStart(strength);
          else if (kind === 'hush') soundFX.playRoundStart(0.05); // a new shuffle sound fades the old one out; this one is too short to be heard
          else if (kind === 'dice') soundFX.playDiceRoll();
          else if (kind === 'claim') soundFX.playClaim(true, false);
          else if (kind === 'win') soundFX.playWinChord();
          else soundFX.playTileClack(kind === 'place' ? 1 : kind === 'count' ? 1.4 : 1.25);
        },
      });
    } catch {
      setError('This browser could not start 3D graphics.');
      no3d.current?.();
      return;
    }
    scene.current = sc;
    let dead = false;
    const base = import.meta.env.BASE_URL;
    Promise.all([readModel(`${base}models/table-4.glb`), readModel(`${base}models/tile-types.glb`), readModel(`${base}models/chip-2.glb`), readModel(`${base}models/table-5-rim.glb`)])
      .then(([table, tile, chip, rim]) => { if (!dead) { sc.setTable(table, rim[0]); sc.addChip(chip[0]); setSizes(tileKinds(tile, 'Tile')); } })
      .catch((e: unknown) => { if (!dead) { setError(`The models could not be loaded: ${e instanceof Error ? e.message : 'unknown error'}`); no3d.current?.(); } });
    return () => { dead = true; scene.current = null; sc.dispose(); };
  }, [turned]);

  // The size of the tiles: one of the sizes in the tile file.
  const kind = sizes.find((k) => k.name === s.tileType) ?? sizes.find((k) => k.name === DEFAULTS.tileType) ?? sizes[0];
  useEffect(() => {
    if (!kind || !scene.current) return;
    scene.current.setTile(kind.parts);
    setReady((n) => n + 1);
  }, [kind]);
  useEffect(() => { scene.current?.setSettings({ ...s, ...cam.current }); }, [s]);
  useEffect(() => {
    const t = window.setTimeout(() => saveSettings(saved), 500);
    return () => window.clearTimeout(t);
  }, [saved]);
  useEffect(() => () => { window.clearTimeout(camTimer.current); saveSettings({ ...keep.current, ...cam.current }); }, []);

  // The tile pictures: painted once, and again when the deck, the tile look or the tile model changes.
  const look = useTileLook();
  useEffect(() => {
    if (!ready || !artHost.current || !scene.current) return;
    let dead = false;
    (deck?.variant === 'hk' ? buildHkAtlas(tiles, scene.current.faceAspect) : buildAtlas(artHost.current, tiles, scene.current.faceAspect))
      .then((a) => { if (!dead) scene.current?.setAtlas(a); })
      .catch(() => { if (!dead) setError('The tile pictures could not be drawn.'); });
    return () => { dead = true; };
  }, [ready, tiles, look, deck?.variant]);
  // The pictures on the identity chips, painted again when anything about them changes.
  const chipHost = useRef<HTMLDivElement>(null);
  // How the identities are set. The specials that were drawn, in the game and with the animation buttons, decide which chip goes where.
  const drawing = Math.round(s.idBy) === 2 && deck?.variant !== 'hk';
  const [drawnGame, setDrawnGame] = useState<string[] | null>(null), [drawnTrial, setDrawnTrial] = useState<string[] | null>(null);
  const order = !drawing ? null : s.play && !testing ? drawnGame : drawnTrial;
  const kinds = useChipKinds(tiles, order);
  const chipSig = JSON.stringify(Object.entries(s).filter(([k]) => /^ic(Style|Model|\d)|^colFront$/.test(k)));
  useEffect(() => {
    const sc = scene.current, size = sc?.chipFace ?? 0;
    if (!ready || !sc || !size || !chipHost.current || !artHost.current) return;
    let dead = false;
    Promise.all(kinds.map((k, i) => paintChip(k, i, live.current, size, chipHost.current!, artHost.current!)))
      .then((a) => { if (!dead) sc.setChipArt(a); })
      .catch(() => { if (!dead) setError('The pictures on the chips could not be drawn.'); });
    return () => { dead = true; };
  }, [ready, tiles, look, kinds, chipSig]);
  // The sides of the dealer die.
  useEffect(() => {
    if (!ready || !chipHost.current) return;
    let dead = false;
    paintDealerDie(Math.round(s.dealerArt), s.dieBorder, kinds, chipHost.current)
      .then((cv) => { if (!dead) scene.current?.setDealerArt(cv); })
      .catch(() => { if (!dead) setError('The pictures on the dealer die could not be drawn.'); });
    return () => { dead = true; };
  }, [ready, look, kinds, s.dealerArt, s.dieBorder]);
  // The 10 or 12 sided identity dice and the chips with their values.
  const idHost = useRef<HTMLDivElement>(null);
  const sides = Math.round(s.idSides) === 2 ? 12 : 10;
  const allFaces = useMemo(() => identityFaces(tiles, sides), [tiles, sides]);
  const threeFaces = useMemo(() => breakFaces(tiles), [tiles]);
  const idFaces = Math.round(s.idBy) === 4 ? allFaces : null, three = Math.round(s.idBy) === 1 && Boolean(threeFaces), shown = three ? threeFaces : idFaces;
  const idBy = three ? 'three' : idFaces ? 'each' : drawing ? 'draw' : 'die';
  useEffect(() => {
    const sc = scene.current, size = sc?.chipFace ?? 0;
    if (!ready || !sc) return;
    if (!shown) { sc.setIdentityDice(null); return; }
    if (!size || !idHost.current) return;
    let dead = false;
    const host = idHost.current, keys = shown.map(faceKey), once = shown.filter((_f, i) => keys.indexOf(keys[i]) === i);
    // Shapes and fills once in every color a player can have.
    const each = once.flatMap((f): Array<[string, DieFace, string]> => (f.kind === 'value' && f.prop !== 'color' ? chipTints(shown).map((tint) => [tintKey(faceKey(f), tint), f, tint]) : [[faceKey(f), f, '']]));
    Promise.all([three ? null : paintDie(shown, live.current, host), ...each.map(([, f, tint]) => paintValueChip(f, live.current, size, host, tint))])
      .then(([pictures, ...chips]) => { if (!dead) sc.setIdentityDice({ sides, keys, pictures, chips: new Map(each.map(([key], i) => [key, chips[i]])) }); })
      .catch(() => { if (!dead) setError('The pictures on the identity dice could not be drawn.'); });
    return () => { dead = true; };
  }, [ready, shown, three, sides, look, chipSig, s.idArt]);
  const modelsIn = ready > 0;
  // Leaving gameplay mode gives the page its own table back.
  useEffect(() => { if (modelsIn) scene.current?.setDeck(bag, check); }, [modelsIn, bag, check, s.play]);

  const tryModel = async (what: 'tile' | 'table', f: File | undefined) => {
    if (!f) return;
    try {
      const parts = await readModel(await f.arrayBuffer());
      setNames((n) => ({ ...n, [what]: f.name }));
      if (what === 'tile') setSizes(tileKinds(parts, f.name));
      else { scene.current?.setTable(parts); setReady((n) => n + 1); }
      setError('');
    } catch (e) {
      setError(`${f.name} could not be opened: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
  };
  const copySettings = () => {
    const diff = Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== (DEFAULTS as Record<string, unknown>)[k]));
    void navigator.clipboard.writeText(JSON.stringify(diff, null, 1)).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }).catch(() => setError('The browser did not allow copying.'));
  };

  const [seat, setSeat] = useState(1);
  const running = Boolean(info?.running);
  const off = !modelsIn;
  const run = (what: Step) => { if (s.play) setTesting(true); scene.current?.run(what, seat, drawing ? trialDraw(tiles, setDrawnTrial) : null); };
  const step = (what: Step, label: string, title: string, cls = btn) => (
    <button key={what} type="button" className={cls} title={title} disabled={off} onClick={() => { run(what); }}>{label}</button>
  );
  return (
    <div className="fixed inset-0 flex text-[#F2F7F4] bg-[#13211b] overflow-hidden">
      <ArtSource tiles={tiles} hostRef={artHost} />
      <ChipSource kinds={kinds} hostRef={chipHost} />
      <IdentitySource faces={shown ?? allFaces ?? []} hostRef={idHost} />
      <div className="relative flex-1 min-w-0">
        <div ref={host} className="absolute inset-0" />
        {!s.play && (
          <div className="absolute left-2 top-2 flex items-center gap-1.5">
            <button type="button" className={btn} onClick={onBack} aria-label="Back to the main page"><ArrowLeft className="w-4 h-4" /></button>
            <strong className="text-sm mr-1">3D table</strong>
          </div>
        )}
        {s.play && modelsIn && scene.current && (
          <PlayLayer
            key={`${deck?.id ?? ''}${deck?.singleColorSets ? '#sc' : ''}`} scene={scene.current} tiles={tiles} deck={deck ?? null} running={running} round={info?.round ?? ''} testing={testing} idFaces={idFaces} idBy={idBy} order={drawing ? drawnGame : null} onOrder={setDrawnGame} setup={main}
            onExit={exitPlay} onDealing={setDealing}
          />
        )}
        {s.fps && <div ref={rate} className="absolute left-2 top-[84px] z-[47] rounded bg-black/70 px-2 py-0.5 text-[11px] text-white tabular-nums pointer-events-none whitespace-nowrap max-w-[calc(100%-16px)] overflow-hidden text-ellipsis">Turn the table to measure</div>}
        {s.play && dealing && <button type="button" className={`${btn} absolute left-1/2 -translate-x-1/2 bottom-12`} onClick={() => scene.current?.skipDeal()}>Skip to the dealt hands</button>}
        {testing && (
          <div role="status" className="absolute left-1/2 -translate-x-1/2 top-12 flex items-center gap-2 rounded-lg bg-[#0C2A1D]/90 border border-white/15 px-3 py-1.5 text-xs whitespace-nowrap">
            Your game is paused.
            <button type="button" className={btnGo} onClick={() => { setTesting(false); scene.current?.resumeGame(); }}>Back to the game</button>
          </div>
        )}
        {(!main || dev) && <EdgeTab label="Settings" open={panel} top={44} onClick={() => { setPanel(!panel); if (!wide) setAnims(false); }} />}
        {(!main || dev) && <EdgeTab label="Animations" open={anims} top={136} onClick={() => { setAnims(!anims); if (!wide) setPanel(false); }} />}
        {dev && <EdgeTab label="Dev tools" open={tools} top="calc(38% + 114px)" onClick={() => setTools(!tools)} />}
        {(error || !modelsIn || (!s.play && info?.caption)) && (
          <div role="status" className="absolute left-2 top-12 rounded-lg bg-[#0C2A1D]/90 border border-white/15 px-3 py-1.5 text-sm pointer-events-none whitespace-nowrap">
            {error || (!modelsIn ? 'Loading the table…' : info?.caption)}
          </div>
        )}
        {info && !s.play && <div className="absolute left-2 bottom-2 text-[11px] text-[#BCD6C6] tabular-nums pointer-events-none">Wall {info.wall} · Discards {info.discards}</div>}
      </div>
      {tools && (
        <aside aria-label="Dev tools" className="absolute right-0 top-0 h-full w-[270px] max-w-[80vw] p-2 bg-[#0f2a1c] border-l border-white/10 z-[60]">
          <div className="flex justify-end">
            <button type="button" className={btn} onClick={() => setTools(false)}>Close</button>
          </div>
        </aside>
      )}
      {panel && (
        <aside aria-label="3D table settings" className={`w-[270px] max-w-[80vw] shrink-0 h-full overflow-y-auto p-2 pb-14 space-y-2 bg-[#0f2a1c] border-l border-white/10 z-[46] ${wide ? 'relative' : 'absolute right-0 top-0'}`}>
          {!main && <>
          <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer" title="Play a real game on the 3D table: the main game's rules, bots and controls. This page's own controls are hidden">
            <input type="checkbox" checked={s.play} onChange={(e) => setPlay(e.target.checked)} className="accent-[#F4B942]" /> Gameplay mode
          </label>
          <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer" title="Play real Hong Kong Mahjong on the table: the 34 standard tiles, Chow / Pung / Kong, and faan for the hand. Starts a new game; switch it off to be back in your own game">
            <input type="checkbox" checked={s.hk} onChange={(e) => setHk(e.target.checked)} className="accent-[#F4B942]" /> Real Hong Kong Mahjong
          </label>
          <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer" title="TEST: every set of 3 or 4 tiles must be one color. Sets that mix colors, and the set types and hand types that need them (Specials set...), do not count. Starts a new game with your deck; your saved deck is not changed">
            <input type="checkbox" checked={s.sc} onChange={(e) => setSc(e.target.checked)} className="accent-[#F4B942]" /> Test: single-color sets
          </label>
          </>}
          <div className="flex gap-1.5">
            <button type="button" className={btn} onClick={copySettings}>{copied ? 'Copied' : 'Copy settings'}</button>
            <button type="button" className={btn} onClick={() => patch({ ...DEFAULTS, deckId: s.deckId, tileType: s.tileType, play: saved.play, hk: saved.hk, sc: saved.sc })}>Reset all</button>
            <button type="button" className={`${btn} ml-auto`} onClick={() => setPanel(false)}>Close</button>
          </div>
          <div className="flex gap-1.5">
            <button type="button" className={`${btn} flex-1`} onClick={() => setOpen([])}>Collapse all</button>
            <button type="button" className={`${btn} flex-1`} onClick={() => setOpen([...GROUPS.map((g) => g.id), MODELS])}>Expand all</button>
          </div>
          <label className="flex items-center gap-1.5 text-[11px]">
            <span className="flex-1">Tile size</span>
            <select value={kind?.name ?? ''} disabled={!sizes.length} onChange={(e) => patch({ tileType: e.target.value })} className="rounded bg-[#12392A] border border-white/10 px-1 py-0.5">
              {sizes.map((k) => <option key={k.name} value={k.name}>{k.name}</option>)}
            </select>
          </label>
          {kind && <div className="text-[10px] text-[#8DB8A2]">Measures {kind.w} × {kind.h} × {kind.t} mm{kind.off ? ', which is not what its layer name says' : ''}.</div>}
          {info?.tight && <div className="text-[10px] text-[#F4B942]">{info.tight}</div>}
          <label className="flex items-center gap-1.5 text-[11px]">
            <span className="flex-1">Winner of a whole round</span>
            <select value={s.winner} onChange={(e) => patch({ winner: Number(e.target.value) })} className="rounded bg-[#12392A] border border-white/10 px-1 py-0.5">
              <option value={-1}>Random</option>
              {SEATS.map((n, i) => <option key={n} value={i}>{n}</option>)}
            </select>
          </label>
          {GROUPS.filter((g) => !g.when || s[g.when[0]] === g.when[1]).map((g) => <Panel key={g.id} g={g} s={s} patch={patch} open={open.includes(g.id)} setOpen={(v) => toggle(g.id, v)} />)}
          <section className="rounded-xl bg-[#0C2A1D] border border-white/10 text-[11px]">
            <button type="button" onClick={() => toggle(MODELS, !open.includes(MODELS))} aria-expanded={open.includes(MODELS)} className="flex items-center gap-1 w-full text-left px-2 py-1.5">
              <ChevronDown className={`w-4 h-4 transition-transform ${open.includes(MODELS) ? '' : '-rotate-90'}`} />
              <h2 className="font-semibold text-xs">Deck and models</h2>
            </button>
            {open.includes(MODELS) && <div className="px-2 pb-2 space-y-1.5">
            {!main && <select aria-label="Deck" value={deck?.id ?? ''} onChange={(e) => patch({ deckId: e.target.value })} className="w-full rounded bg-[#12392A] border border-white/10 px-1 py-1">
              {!deck && <option value="">Default tiles</option>}
              {(deck && !decks.some((d) => d.id === deck.id) ? [deck, ...decks] : decks).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>}
            {(['tile', 'table'] as const).map((k) => (
              <label key={k} className="flex items-center gap-1.5 cursor-pointer">
                <span className="flex-1 min-w-0 truncate" title={names[k]}>{k === 'tile' ? 'Tile' : 'Table'}: {names[k]}</span>
                <span className="text-emerald-300 hover:underline">Try another .glb</span>
                <input type="file" accept=".glb" className="sr-only" onChange={(e) => { void tryModel(k, e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            ))}
            <div className="text-[#8DB8A2]">A file you try here is only shown until you leave the page.</div>
            </div>}
          </section>
        </aside>
      )}
      {anims && (
        <aside aria-label="Animation tests" className={`w-[150px] shrink-0 h-full overflow-y-auto p-2 pb-14 flex flex-col gap-1.5 bg-[#0f2a1c] border-l border-white/10 z-[46] ${wide ? 'relative' : 'absolute right-0 top-0'}`}>
          <div className="flex items-center">
            <h2 className="font-semibold text-xs flex-1">Animations</h2>
            <button type="button" className={btn} onClick={() => setAnims(false)}>Close</button>
          </div>
          {step('round', 'Play a whole round', 'Shuffle, walls, deal, turns, claims, a win', btnGo)}
          <button type="button" className={btnStop} onClick={() => { if (s.play) setTesting(true); scene.current?.stop(); }} title="Stops whatever is playing, at once. The next step goes on from there">Stop</button>
          {step('shuffle', 'Shuffle', 'Wash all tiles on the table, from wherever they are now')}
          {step('build', 'Build walls', 'Four walls, two tiles high')}
          {step('dice', 'Roll dice', 'The dice decide where the wall breaks')}
          {step('deal', 'Deal', 'From the break, four tiles at a time, starting with you')}
          <select aria-label="Player for the next steps" title="Who does the next steps" value={seat} onChange={(e) => setSeat(Number(e.target.value))} className="px-1.5 py-1 rounded-lg text-xs border border-[#F4B942]/50 bg-[#0C2A1D]">
              {SEATS.map((n, i) => <option key={n} value={i}>{n}</option>)}
            </select>
          {step('draw', 'Draw', 'Takes the next tile of the wall')}
          {step('discard', 'Discard', 'Throws a tile to the middle')}
          {step('think', 'AI players think', 'All three rearrange their hands, then raise one tile, a second and a third, without discarding')}
          {step('claim', 'Claim', 'Someone discards a tile this player can use, and it is claimed')}
          {step('expose', 'Expose a set', 'Puts down a set from the hand')}
          {step('winDraw', 'Win: self-draw', 'Wins with the next tile of the wall')}
          {step('winDiscard', 'Win: discard', 'Wins on another player’s discard')}
          {step('chips', 'Move chips', 'The identity chips go to the next holes clockwise, as after a round')}
          <button type="button" className={btn} disabled={off} title={{ three: 'Everyone rolls the color, shape and fill dice', draw: 'Everyone draws a special tile, and the Clover deals', die: 'The six-sided die picks who deals', each: 'Everyone rolls a die for the value on their chip' }[idBy]}onClick={() => { run('idDice'); }}>Set identities</button>
          {step('newGame', 'New game', 'The chips leave the table and you are the dealer again')}
          {step('many', '10 fast', 'Ten quick discards, to see many tiles bump')}
        </aside>
      )}
    </div>
  );
}
