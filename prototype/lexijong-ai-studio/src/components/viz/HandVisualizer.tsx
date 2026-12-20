import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, GripVertical } from 'lucide-react';
import { activateDeck, copiesOf, scoreTileGroups } from '../../../shared/mauveProbability.ts';
import { PROP_NAME, TILE_META, TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';
import type { DeckGameDef } from '../../../shared/deckGame.ts';
import { loadPlayableDecks, resolveMainDeck } from '../../deckPlay.ts';
import { useDevValues } from '../../devpanel/devSettings.ts';
import { SketchTile } from '../sketcher/SketchTile.tsx';
import { bestSplit } from '../sketcher/ScoreBench.tsx';
import { CopyExampleButton, CopyAllExamplesButton } from '../sketcher/CopyHandButton.tsx';
import { parseHandsText } from '../sketcher/handShare.ts';
import { defaultViz, handTypesOfDeck, loadViz, qualify, saveViz, vizUid, type VizHand, type VizState } from './vizModel.ts';
import { VizScene, valueName, type SceneModel } from './vizScene.ts';

/** A full winning hand: four sets of three and a pair. */
const FULL_HAND = 14;
/** Spacing of the hand-type line and of the hands in the scene. */
const TYPE_STEP = 4.4;
const TYPE_LINE_Y = 3.6;
const TYPE_LINE_X0 = -2;
const HAND_STEP = 2.5;
const HAND_ROW_Y = -3.8;
const HAND_PER_ROW = 14;

const btn = 'px-2.5 py-1 rounded-lg text-xs border border-white/15 hover:bg-white/10';
const btnGo = 'px-2.5 py-1 rounded-lg text-xs border border-emerald-400/50 text-emerald-300 hover:bg-white/10 disabled:opacity-40';

function Section({ title, open, onToggle, children, right }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-[#0C2A1D] border border-white/10">
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button type="button" onClick={onToggle} className="p-0.5 rounded hover:bg-white/10" aria-expanded={open} aria-label={`Collapse or expand ${title}`}>
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        <h2 className="font-semibold text-xs flex-1">{title}</h2>
        {right}
      </div>
      {open && <div className="px-2 pb-2 space-y-2">{children}</div>}
    </section>
  );
}

/** Hands of the deck are drawn with its own tile art. */
function TileRow({ groups, left }: { groups: string[][]; left?: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {groups.map((g, i) => (
        <div key={i} className="flex gap-0.5 p-0.5 rounded-md border border-white/10">
          {g.map((k, j) => (TILE_META[k] ? <SketchTile key={j} tile={TILE_META[k]} size="dict" /> : <span key={j} className="text-[9px] text-red-300">?{k}</span>))}
        </div>
      ))}
      {left && left.length > 0 && (
        <div className="flex gap-0.5 p-0.5 rounded-md border border-dashed border-amber-300/50">
          {left.map((k, j) => (TILE_META[k] ? <SketchTile key={j} tile={TILE_META[k]} size="dict" /> : null))}
        </div>
      )}
    </div>
  );
}

export function HandVisualizer({ onBack }: { onBack: () => void }) {
  const devVals = useDevValues();
  // The main deck, re-read now and then (the copy saved on GitHub can arrive a moment after the page opens).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 2500);
    return () => clearInterval(t);
  }, []);
  const deckRef = useRef<{ sig: string; deck: DeckGameDef | null }>({ sig: '', deck: null });
  const deck = useMemo(() => {
    const d = resolveMainDeck(loadPlayableDecks(), devVals);
    const sig = d ? `${d.id}|${JSON.stringify(d.cfg)}|${JSON.stringify((d.scoring.customHandRules ?? []).map((r) => [r.conId, r.name, r.points, r.slots.length]))}` : '';
    if (sig === deckRef.current.sig) return deckRef.current.deck;
    deckRef.current = { sig, deck: d };
    return d;
  }, [devVals, tick]);
  // Activate before anything reads the tile list or scores a hand.
  const ready = useMemo(() => {
    if (!deck) return null;
    activateDeck(deck.cfg, deck.scoring);
    return { tiles: [...TYPES], types: handTypesOfDeck(), props: [...deck.cfg.props] as string[] };
  }, [deck]);

  const [viz, setViz] = useState<VizState>(() => loadViz());
  const vizRef = useRef(viz);
  vizRef.current = viz;
  // Every change is saved in the browser at once and goes to GitHub through the saves sync a few seconds later.
  useEffect(() => {
    const t = setTimeout(() => saveViz(viz), 300);
    return () => clearTimeout(t);
  }, [viz]);
  const patch = useCallback((p: Partial<VizState>) => setViz((v) => ({ ...v, ...p })), []);

  // Hues are handed out once per hand type and kept.
  useEffect(() => {
    if (!ready) return;
    const missing = ready.types.filter((t) => viz.hues[t.id] === undefined);
    if (!missing.length) return;
    setViz((v) => {
      const hues = { ...v.hues };
      let n = Object.keys(hues).length;
      for (const t of missing) if (hues[t.id] === undefined) hues[t.id] = (n++ * 137.508 + 12) % 360;
      return { ...v, hues };
    });
  }, [ready, viz.hues]);

  const axisOrder = useMemo(() => {
    const props = ready?.props ?? [];
    return [...viz.axisOrder.filter((p) => props.includes(p)), ...props.filter((p) => !viz.axisOrder.includes(p))];
  }, [viz.axisOrder, ready]);

  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState({ hands: true, add: true, grid: true });

  // ---- which hand types each hand reaches ----
  const quals = useMemo(() => {
    const m = new Map<string, ReturnType<typeof qualify>>();
    if (!ready) return m;
    for (const h of viz.hands) m.set(h.id, qualify(h, viz.specials));
    return m;
  }, [ready, viz.hands, viz.specials]);
  const typeIds = useMemo(() => new Set((ready?.types ?? []).map((t) => t.id)), [ready]);

  // ---- the scene ----
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<VizScene | null>(null);
  const framedRef = useRef(false);
  useEffect(() => {
    if (!hostRef.current) return;
    const s = new VizScene(hostRef.current, {
      onMarkerMoved: (id, x, y) => setViz((v) => ({ ...v, markers: { ...v.markers, [id]: { x, y } } })),
      onHandPicked: (id) => setSelected((cur) => (cur === id ? null : id)),
    });
    sceneRef.current = s;
    return () => {
      s.dispose();
      sceneRef.current = null;
    };
  }, []);

  const model = useMemo<SceneModel | null>(() => {
    if (!ready) return null;
    const types = ready.types;
    const count = new Map<string, number>();
    const hadLost = new Set<string>();
    const links: SceneModel['links'] = [];
    for (const h of viz.hands) {
      const q = quals.get(h.id);
      if (!q) continue;
      for (const id of q.linked) if (typeIds.has(id)) {
        links.push({ handId: h.id, typeId: id, style: 'normal' });
        count.set(id, (count.get(id) ?? 0) + 1);
      }
      for (const id of q.lost) if (typeIds.has(id)) {
        links.push({ handId: h.id, typeId: id, style: 'grey' });
        hadLost.add(id);
      }
      if (viz.showReplaced) for (const id of q.replaced) if (typeIds.has(id)) links.push({ handId: h.id, typeId: id, style: 'faint' });
    }
    const lineCenter = TYPE_LINE_X0 + ((types.length - 1) * TYPE_STEP) / 2;
    return {
      tiles: ready.tiles,
      axisOrder,
      ext: viz.ext,
      colSp: viz.colSp,
      rowSp: viz.rowSp,
      types: types.map((t, i) => ({
        id: t.id,
        name: t.name,
        points: t.points,
        hue: viz.hues[t.id] ?? (i * 137.508 + 12) % 360,
        x: viz.markers[t.id]?.x ?? TYPE_LINE_X0 + i * TYPE_STEP,
        y: viz.markers[t.id]?.y ?? TYPE_LINE_Y,
        count: count.get(t.id) ?? 0,
        greyed: !count.get(t.id) && hadLost.has(t.id),
      })),
      hands: viz.hands.map((h, i) => {
        const row = Math.floor(i / HAND_PER_ROW);
        const inRow = Math.min(HAND_PER_ROW, viz.hands.length - row * HAND_PER_ROW);
        return {
          id: h.id,
          label: h.title.length > 12 ? `${h.title.slice(0, 11)}…` : h.title,
          x: lineCenter + ((i % HAND_PER_ROW) - (inRow - 1) / 2) * HAND_STEP,
          y: HAND_ROW_Y - row * 1.6,
          selected: h.id === selected,
          tiles: [...h.groups.flat(), ...h.left],
        };
      }),
      links,
    };
  }, [ready, viz, quals, typeIds, axisOrder, selected]);

  const deckSig = model ? `${model.tiles.map((t) => t.key).join(',')}|${model.axisOrder.join(',')}|${model.ext}|${model.colSp}|${model.rowSp}` : '';
  const lastDeckSig = useRef('');
  useEffect(() => {
    const s = sceneRef.current;
    if (!s || !model) return;
    const deckChanged = deckSig !== lastDeckSig.current;
    lastDeckSig.current = deckSig;
    s.update(model, { deck: deckChanged, rest: true });
    if (!framedRef.current && model.types.length) {
      framedRef.current = true;
      s.frame(-17, TYPE_LINE_X0 + (model.types.length - 1) * TYPE_STEP + 3, -6, 8.5);
    }
  }, [model, deckSig]);

  // ---- adding hands ----
  const [importText, setImportText] = useState('');
  const [msg, setMsg] = useState('');
  const doImport = () => {
    const { hands, unknownTiles } = parseHandsText(importText, (k) => TYPE_INDEX[k] !== undefined);
    if (!hands.length) {
      setMsg('No copied hand found in that text. Press "Copy example" on a hand type example or a Scoring test hand, then paste here.');
      return;
    }
    setViz((v) => ({
      ...v,
      hands: [...v.hands, ...hands.map((h, i) => ({ id: vizUid(), title: h.title || `Hand ${v.hands.length + i + 1}`, groups: h.groups, left: h.left ?? [] }))],
    }));
    setImportText('');
    setMsg(`Added ${hands.length} hand${hands.length === 1 ? '' : 's'}${unknownTiles ? `. ${unknownTiles} tiles are not in this deck, so they score nothing` : ''}.`);
  };

  // New hand / edit: pick tiles; they are cut into sets and a pair by the deck's own points.
  const [builder, setBuilder] = useState<{ editId: string | null; title: string; tiles: string[] } | null>(null);
  const split = useMemo(() => (builder && ready ? bestSplit(builder.tiles, true) : null), [builder, ready]);
  const builderScore = useMemo(() => (split ? scoreTileGroups(split.groups, true) : null), [split]);
  const used = useMemo(() => {
    const u: Record<string, number> = {};
    for (const k of builder?.tiles ?? []) u[k] = (u[k] ?? 0) + 1;
    return u;
  }, [builder]);
  const canSave = !!builder && !!split && split.left.length === 0 && builder.tiles.length === FULL_HAND;
  const saveHand = () => {
    if (!builder || !split || !canSave) return;
    const h: VizHand = { id: builder.editId ?? vizUid(), title: builder.title.trim() || `Hand ${viz.hands.length + 1}`, groups: split.groups, left: [] };
    setViz((v) => ({ ...v, hands: builder.editId ? v.hands.map((x) => (x.id === h.id ? h : x)) : [...v.hands, h] }));
    setBuilder(null);
  };
  const deleteHand = (id: string) => {
    setViz((v) => ({ ...v, hands: v.hands.filter((h) => h.id !== id) }));
    setSelected((s) => (s === id ? null : s));
    setBuilder((b) => (b?.editId === id ? null : b));
  };

  // ---- axis order (drag to reorder) ----
  const [dragProp, setDragProp] = useState<string | null>(null);
  const moveProp = (from: string, to: string) => {
    if (from === to) return;
    const next = axisOrder.filter((p) => p !== from);
    next.splice(next.indexOf(to), 0, from);
    patch({ axisOrder: next });
  };
  const axisRole = ['X · columns', 'Y · rows', 'Z · extrusion'];

  const typeName = (id: string) => ready?.types.find((t) => t.id === id)?.name ?? id;

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-[#0A1F16] text-[#DCEBE2]">
      <header className="flex flex-wrap items-center gap-3 px-3 py-2 border-b border-white/10 bg-[#0C2A1D]">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg border border-white/15 hover:bg-white/10">
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        <h1 className="font-semibold text-sm">Hand visualizer</h1>
        <span className="text-[11px] text-[#8DB8A2]">{deck ? `Deck: ${deck.name}` : 'No main deck found yet'}</span>
        <label className="inline-flex items-center gap-1 text-xs ml-2" title="Off: a hand type a hand reaches only through its special tiles is disconnected and greyed out">
          <input type="checkbox" checked={viz.specials} onChange={(e) => patch({ specials: e.target.checked })} /> Specials
        </label>
        <label className="inline-flex items-center gap-1 text-xs" title="Also draw, faintly, hand types a hand meets that a stricter type replaced">
          <input type="checkbox" checked={viz.showReplaced} onChange={(e) => patch({ showReplaced: e.target.checked })} /> Show replaced types
        </label>
        <span className="ml-auto text-[11px] text-[#8DB8A2]">Drag to rotate · right-drag to pan · scroll to zoom · drag a marker to move it · saved to GitHub with your saves</span>
      </header>
      <div className="flex-1 min-h-0 flex">
        <aside className="w-[360px] shrink-0 overflow-y-auto p-2 space-y-2 border-r border-white/10">
          <Section title={`Hands (${viz.hands.length})`} open={open.hands} onToggle={() => setOpen((o) => ({ ...o, hands: !o.hands }))} right={<CopyAllExamplesButton label="Copy all hands" hands={viz.hands.map((h) => ({ groups: h.groups, left: h.left, title: h.title }))} />}>
            {viz.hands.length === 0 && <div className="text-[11px] text-[#8DB8A2]">No hands yet. Import a copied hand or build a new one below.</div>}
            {viz.hands.map((h, i) => {
              const q = quals.get(h.id);
              const sc = ready ? scoreTileGroups(h.groups, true).total : 0;
              return (
                <div
                  key={h.id}
                  onClick={() => setSelected((s) => (s === h.id ? null : h.id))}
                  className={`rounded-lg bg-[#12392A] border px-2 py-1.5 space-y-1 cursor-pointer ${selected === h.id ? 'border-[#F4B942]' : 'border-white/10'}`}
                >
                  <div className="flex items-center gap-2 text-[11px]">
                    <strong className="text-[#DCEBE2] truncate">{i + 1}. {h.title}</strong>
                    <span className="text-emerald-300 tabular-nums">{sc} pts</span>
                    <span className="ml-auto flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <CopyExampleButton groups={h.groups} left={h.left} title={h.title} />
                      <button type="button" className="text-emerald-300 hover:underline" onClick={() => setBuilder({ editId: h.id, title: h.title, tiles: [...h.groups.flat(), ...h.left] })}>Edit</button>
                      <button type="button" className="text-red-300 hover:underline" onClick={() => deleteHand(h.id)}>Delete</button>
                    </span>
                  </div>
                  <TileRow groups={h.groups} left={h.left} />
                  <div className="text-[10px] text-[#8DB8A2]">
                    {q && q.linked.length ? q.linked.map((id) => typeName(id)).join(' · ') : 'no hand type'}
                    {q && q.lost.length > 0 && <span className="text-[#98a49d]"> · lost without specials: {q.lost.map(typeName).join(', ')}</span>}
                  </div>
                </div>
              );
            })}
            {viz.hands.length > 0 && selected && <div className="text-[10px] text-[#F4B942]">The selected hand lights up its tiles in the 3D grid, with a line to each tile.</div>}
          </Section>

          <Section title="Add hands" open={open.add} onToggle={() => setOpen((o) => ({ ...o, add: !o.add }))}>
            <textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={2} placeholder='Paste what a "Copy example" button copied (one or several hands)' className="w-full bg-[#12392A] border border-white/15 rounded px-2 py-1 text-[11px] font-mono" />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btnGo} disabled={!importText.trim()} onClick={doImport}>Import</button>
              <button type="button" className={btnGo} disabled={!ready} onClick={() => setBuilder({ editId: null, title: '', tiles: [] })}>New hand</button>
              {msg && <span className="text-[11px] text-[#BCD6C6]">{msg}</span>}
            </div>
            {builder && ready && (
              <div className="rounded-lg bg-[#12392A] border border-[#C48A3F]/50 p-2 space-y-1.5">
                <div className="flex items-center gap-2">
                  <input value={builder.title} onChange={(e) => setBuilder({ ...builder, title: e.target.value })} placeholder={builder.editId ? 'Hand name' : `Hand ${viz.hands.length + 1}`} className="flex-1 bg-[#0C2A1D] border border-white/15 rounded px-2 py-0.5 text-[11px]" />
                  <span className="text-[11px] tabular-nums text-[#8DB8A2]">{builder.tiles.length}/{FULL_HAND} tiles</span>
                </div>
                {split && <TileRow groups={split.groups} left={split.left} />}
                {builder.tiles.length > 0 && (
                  <div className="flex flex-wrap gap-0.5">
                    {builder.tiles.map((k, i) => (
                      <button key={i} type="button" title="Click to take this tile out" onClick={() => setBuilder((b) => (b ? { ...b, tiles: b.tiles.filter((_x, j) => j !== i) } : b))}>
                        {TILE_META[k] ? <SketchTile tile={TILE_META[k]} size="dict" /> : null}
                      </button>
                    ))}
                  </div>
                )}
                <div className="text-[10px] text-[#8DB8A2]">Pick tiles below. A full hand is four sets of three and a pair ({FULL_HAND} tiles); they are cut into the best sets by the deck's points.</div>
                <div className="flex flex-wrap gap-0.5 max-h-36 overflow-auto rounded-lg bg-[#0C2A1D] border border-white/10 p-1.5">
                  {TYPES.map((m, i) => {
                    const left = copiesOf(i, deck!.deck) - (used[m.key] ?? 0);
                    return (
                      <button key={m.key} type="button" disabled={left <= 0 || builder.tiles.length >= FULL_HAND} title={`${m.label} (${left} left)`} className="disabled:opacity-25" onClick={() => setBuilder((b) => (b && b.tiles.length < FULL_HAND ? { ...b, tiles: [...b.tiles, m.key] } : b))}>
                        <SketchTile tile={TILE_META[m.key]} size="dict" />
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  {builderScore && <span className="text-emerald-300 tabular-nums">{builderScore.total} pts</span>}
                  {builder.tiles.length === FULL_HAND && split && split.left.length > 0 && <span className="text-amber-300">{split.left.length} tiles fit no set</span>}
                  <button type="button" className={`${btnGo} ml-auto`} disabled={!canSave} onClick={saveHand}>Save hand</button>
                  <button type="button" className={btn} onClick={() => setBuilder(null)}>Cancel</button>
                </div>
              </div>
            )}
          </Section>

          <Section title="3D grid" open={open.grid} onToggle={() => setOpen((o) => ({ ...o, grid: !o.grid }))} right={<button type="button" className="text-[10px] text-[#8DB8A2] hover:text-white" onClick={() => { const d = defaultViz(); patch({ ext: d.ext, colSp: d.colSp, rowSp: d.rowSp, axisOrder: d.axisOrder }); }}>Reset</button>}>
            <div className="space-y-1.5 text-[11px]">
              {([['ext', 'Extrusion scale', 0.3, 2.5, 0.05], ['colSp', 'Column spacing', 1.2, 3.5, 0.05], ['rowSp', 'Row spacing', 1.5, 4, 0.05]] as const).map(([key, label, min, max, step]) => (
                <label key={key} className="flex items-center gap-2">
                  <span className="w-28">{label}</span>
                  <input type="range" min={min} max={max} step={step} value={viz[key]} onChange={(e) => patch({ [key]: Number(e.target.value) } as Partial<VizState>)} className="flex-1" />
                  <span className="w-9 text-right tabular-nums">{viz[key].toFixed(2)}</span>
                </label>
              ))}
            </div>
            <div className="text-[11px] text-[#8DB8A2]">Axis order: drag a property to change which one is X, Y or Z (extrusion).</div>
            <div className="space-y-1">
              {axisOrder.map((p, i) => (
                <div
                  key={p}
                  draggable
                  onDragStart={() => setDragProp(p)}
                  onDragEnd={() => setDragProp(null)}
                  onDragOver={(e) => { if (dragProp) e.preventDefault(); }}
                  onDrop={() => { if (dragProp) moveProp(dragProp, p); setDragProp(null); }}
                  className={`flex items-center gap-2 rounded-lg border px-2 py-1 text-[11px] cursor-grab bg-[#12392A] ${dragProp === p ? 'opacity-50 border-[#C48A3F]' : 'border-white/10'}`}
                >
                  <GripVertical className="w-3.5 h-3.5 text-[#8DB8A2]" />
                  <span className="tabular-nums text-[#8DB8A2]">{i + 1}.</span>
                  <strong>{PROP_NAME[p] ?? p}</strong>
                  <span className="ml-auto text-[#F4B942]">{i < 3 ? axisRole[i] : 'not shown'}</span>
                  <button type="button" disabled={i === 0} onClick={() => moveProp(p, axisOrder[i - 1])} className="px-1 hover:text-white disabled:opacity-30" title="Move up">▲</button>
                  <button type="button" disabled={i === axisOrder.length - 1} onClick={() => moveProp(axisOrder[i + 1], p)} className="px-1 hover:text-white disabled:opacity-30" title="Move down">▼</button>
                </div>
              ))}
            </div>
            {axisOrder[2] && (
              <div className="text-[10px] text-[#8DB8A2]">
                Z: first value = base slab, second = hollow tube up, third = hollow tube down. For Fill that is {valueName('fill', 'filled')} = base, {valueName('fill', 'hatched')} = up, {valueName('fill', 'outlined')} = down.
              </div>
            )}
          </Section>
        </aside>
        <div ref={hostRef} className="flex-1 min-w-0 relative" onContextMenu={(e) => e.preventDefault()}>
          {!deck && <div className="absolute inset-0 flex items-center justify-center text-sm text-[#8DB8A2] pointer-events-none">Waiting for the main deck (the saved "Pair copy" deck)…</div>}
        </div>
      </div>
    </div>
  );
}
