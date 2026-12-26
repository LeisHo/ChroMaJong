import { useState } from 'react';
import { DraftText } from './DraftText.tsx';
import { GameRulesList } from '../GameRulesList.tsx';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { PROP_NAME, TYPES, type DeckConfig } from '../../../shared/deckConfig.ts';
import { defaultScoring, kindLabel, type CustomSetRule, type DeckScoring } from '../../../shared/deckScoring.ts';
import { defaultSlot, PROPS } from '../../../shared/mauveProbability.ts';
import { makeUid } from './sketcherStore.ts';
import { SlotEditor } from './ConstructorPanel.tsx';
import { SketchTile } from './SketchTile.tsx';

const inp = 'bg-[#12392A] border border-white/15 rounded-md px-2 py-1 w-16 text-xs text-right tabular-nums';

function Num({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (n: number) => void; step?: number }) {
  return (
    <label className="inline-flex items-center justify-between gap-2 text-xs rounded-lg bg-[#12392A]/60 px-2 py-1">
      <span className="text-[#B0D0BE]">{label}</span>
      <input
        type="number"
        step={1}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Math.round(Number(e.target.value)) || 0)}
        className={inp}
      />
    </label>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">{title}</div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5">{children}</div>
    </div>
  );
}

export function RulesPanel({
  scoring,
  config,
  collapsed,
  onToggleCollapsed,
  onScoring,
  onConfig,
}: {
  scoring: DeckScoring;
  config: DeckConfig;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onScoring: (s: DeckScoring | ((prev: DeckScoring) => DeckScoring)) => void;
  onConfig: (c: DeckConfig) => void;
}) {
  const [openRule, setOpenRule] = useState<string | null>(null);
  const P = PROPS.length;
  const kinds = ['pure_triple', ...Array.from({ length: P }, (_x, i) => `set_${P - 1 - i}same`)];
  const patch = (p: Partial<DeckScoring>) => onScoring({ ...scoring, ...p });
  const tierKeys = Array.from({ length: Math.max(3, config.specials.filter((s) => s.triple).length) }, (_x, i) => i + 1);
  const updateRule = (id: string, r: Partial<CustomSetRule>) =>
    patch({ customSetRules: scoring.customSetRules.map((x) => (x.id === id ? { ...x, ...r } : x)) });

  return (
    <section className="rounded-2xl bg-[#0C2A1D] border border-white/10 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onToggleCollapsed} className="p-1 rounded hover:bg-white/10" aria-expanded={!collapsed} aria-label="Collapse or expand this section">
          <ChevronDown className={`w-4 h-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
        </button>
        <h2 className="font-semibold text-sm mr-2">5 · Rules and scoring</h2>
        {!collapsed && (
          <button type="button" onClick={() => onScoring({ ...defaultScoring(), customSetRules: scoring.customSetRules, customHandRules: scoring.customHandRules, claimRules: scoring.claimRules })} className="ml-auto px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:border-white/30">
            Reset to game values
          </button>
        )}
      </div>
      {!collapsed && (
        <div className="mt-3 space-y-4">
          <Group title="Winning">
            <Num label="Win" value={scoring.baseWinPoints} onChange={(n) => patch({ baseWinPoints: n })} />
            <Num label="Minimum to win" value={scoring.minWinPoints} onChange={(n) => patch({ minWinPoints: n })} />
            <Num label="Max points allowable (0 = no limit)" value={scoring.maxPoints ?? 0} onChange={(n) => patch({ maxPoints: Math.max(0, n) })} />
            <Num label="Fully concealed" value={scoring.concealed} onChange={(n) => patch({ concealed: n })} />
            <Num label="No specials in any set" value={scoring.noSpecials ?? 0} onChange={(n) => patch({ noSpecials: n })} />
            <Num label="Self-draw" value={scoring.selfDraw} onChange={(n) => patch({ selfDraw: n })} />
            <Num label="Locked hand" value={scoring.lockedWin} onChange={(n) => patch({ lockedWin: n })} />
            <Num label="Locked early" value={scoring.earlyLock ?? 1} onChange={(n) => patch({ earlyLock: n })} />
            <Num label="Early lock draws" value={scoring.earlyLockDraws ?? 3} onChange={(n) => patch({ earlyLockDraws: Math.max(0, n) })} />
          </Group>

          <Group title="Points per set">
            {kinds.map((k) => (
              <Num key={k} label={kindLabel(k)} value={scoring.setBasePoints[k] ?? 0} onChange={(n) => patch({ setBasePoints: { ...scoring.setBasePoints, [k]: n } })} />
            ))}
            <Num label="Triple extra" value={scoring.specialTripleBaseExtra} onChange={(n) => patch({ specialTripleBaseExtra: n })} />
          </Group>

          <Group title="Hand patterns">
            {kinds.filter((k) => k !== 'pure_triple').map((k) => (
              <Num key={k} label={`All ${kindLabel(k)} sets`} value={scoring.allKind[k] ?? 0} onChange={(n) => patch({ allKind: { ...scoring.allKind, [k]: n } })} />
            ))}
            <Num label="Exactly 2 values of a property" value={scoring.twoValues} onChange={(n) => patch({ twoValues: n })} />
            {PROPS.map((p) => (
              <Num key={p} label={`Single ${PROP_NAME[p]}`} value={scoring.singleValue[p] ?? 0} onChange={(n) => patch({ singleValue: { ...scoring.singleValue, [p]: n } })} />
            ))}
            <Num label="3+ Triples" value={scoring.pureTripleTiers.threeOrMore} onChange={(n) => patch({ pureTripleTiers: { ...scoring.pureTripleTiers, threeOrMore: n } })} />
            <Num label="All Triples" value={scoring.pureTripleTiers.all} onChange={(n) => patch({ pureTripleTiers: { ...scoring.pureTripleTiers, all: n } })} />
            {tierKeys.map((t) => (
              <Num key={t} label={`${t} special ${t === 1 ? 'triple' : 'triples'}`} value={scoring.specialTripleTiers[t] ?? 0} onChange={(n) => patch({ specialTripleTiers: { ...scoring.specialTripleTiers, [t]: n } })} />
            ))}
            <label className="inline-flex items-center gap-2 text-xs rounded-lg bg-[#12392A]/60 px-2 py-1 cursor-pointer">
              <input type="checkbox" checked={scoring.pureAndSpecialTiersStack} onChange={(e) => patch({ pureAndSpecialTiersStack: e.target.checked })} />
              Pure and special tiers stack
            </label>
          </Group>

          <Group title="With all-different sets on">
            {kinds.filter((k) => scoring.allDiffOverrides[k] !== undefined).map((k) => (
              <Num key={k} label={`All ${kindLabel(k)} sets`} value={scoring.allDiffOverrides[k]} onChange={(n) => patch({ allDiffOverrides: { ...scoring.allDiffOverrides, [k]: n } })} />
            ))}
            <Num label="Exactly 2 values" value={scoring.allDiffOverrides.twoValues ?? scoring.twoValues} onChange={(n) => patch({ allDiffOverrides: { ...scoring.allDiffOverrides, twoValues: n } })} />
            <Num label="All all-different sets" value={scoring.allKind.set_0same ?? 0} onChange={(n) => patch({ allKind: { ...scoring.allKind, set_0same: n } })} />
          </Group>

          <Group title="Jackpot">
            <label className="inline-flex items-center gap-2 text-xs rounded-lg bg-[#12392A]/60 px-2 py-1 cursor-pointer">
              <input type="checkbox" checked={scoring.jackpot.enabled} onChange={(e) => patch({ jackpot: { ...scoring.jackpot, enabled: e.target.checked } })} />
              {scoring.jackpot.label}
            </label>
            <Num label="Points" value={scoring.jackpot.points} onChange={(n) => patch({ jackpot: { ...scoring.jackpot, points: n } })} />
            <label className="inline-flex items-center gap-2 text-xs rounded-lg bg-[#12392A]/60 px-2 py-1 cursor-pointer">
              <input type="checkbox" checked={scoring.jackpot.winningTileMustBeSelfDrawn} onChange={(e) => patch({ jackpot: { ...scoring.jackpot, winningTileMustBeSelfDrawn: e.target.checked } })} />
              Winning tile self-drawn
            </label>
          </Group>

          <div className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Game rules (built in, read only)</div>
            <GameRulesList />
          </div>



          <div className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">No mixing (every set of 3 or 4)</div>
            <div className="flex flex-wrap gap-3">
              {([['color', 'Colors'], ['shape', 'Shapes'], ['fill', 'Fills (Solid / Fill / Hatch)']] as const).filter(([p]) => config.props.includes(p)).map(([p, label]) => (
                <label key={p} className="inline-flex items-center gap-1.5 text-xs cursor-pointer" title={`Every set of 3 or 4 tiles has one single ${p === 'fill' ? 'fill' : p}. Set types and hand types that need a set mixing it become impossible and are marked, not deleted. Off = the normal rules.`}>
                  <input
                    type="checkbox"
                    checked={(config.noMix ?? []).includes(p)}
                    onChange={(e) => {
                      const cur = (config.noMix ?? []).filter((x) => x !== p);
                      const next = e.target.checked ? [...cur, p] : cur;
                      onConfig({ ...config, noMix: next.length ? next : undefined });
                    }}
                  />
                  No mixing of {label.toLowerCase()}
                </label>
              ))}
            </div>
            {(config.noMix ?? []).length > 0 && (
              <div className="flex flex-wrap gap-3 pl-1">
                {([['p0', 'Except All Different sets (P0)'], ['specials', 'Except the Specials set']] as const).map(([k, label]) => (
                  <label key={k} className="inline-flex items-center gap-1.5 text-xs cursor-pointer" title="These sets may still mix even though no mixing is on. Every other set keeps the rule.">
                    <input
                      type="checkbox"
                      checked={(config.noMixAllow ?? []).includes(k)}
                      onChange={(e) => {
                        const cur = (config.noMixAllow ?? []).filter((x) => x !== k);
                        const next = e.target.checked ? [...cur, k] : cur;
                        onConfig({ ...config, noMixAllow: next.length ? next : undefined });
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">One property (winning hand)</div>
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer" title="A winning hand must have one single color, or one single shape, or one single fill across all its regular tiles (the pair too). Specials are ignored. Hand types that can never fit are not switched off, only unreachable. Off = the normal rules.">
              <input type="checkbox" checked={!!config.oneProperty} onChange={(e) => onConfig({ ...config, oneProperty: e.target.checked ? true : undefined })} />
              Winning hand commits to one color, one shape or one fill
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Special tiles</div>
            <div className="flex flex-wrap gap-2">
              {config.specials.map((s, i) => {
                const t = TYPES.find((x) => x.special === s.symbol && x.color === s.color && x.specialFill === s.fill && Boolean(x.fillWild) === Boolean(s.fillWild));
                return (
                  <label key={`${s.symbol}${s.color}${s.fill ?? ""}`} className="inline-flex items-center gap-2 text-xs rounded-lg bg-[#12392A]/60 px-2 py-1 cursor-pointer">
                    <SketchTile tile={t} size="dict" />
                    <input
                      type="checkbox"
                      checked={s.triple}
                      onChange={(e) => onConfig({ ...config, specials: config.specials.map((x, k) => (k === i ? { ...x, triple: e.target.checked } : x)) })}
                    />
                    Triple
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Extra set rules</div>
              <button
                type="button"
                onClick={() => {
                  const r: CustomSetRule = { id: makeUid('rule'), name: 'New rule', points: 1, slot: defaultSlot(3) };
                  patch({ customSetRules: [...scoring.customSetRules, r] });
                  setOpenRule(r.id);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs bg-[#C82828] text-[#F5F0E1] font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> Add rule
              </button>
            </div>
            {scoring.customSetRules.map((r) => (
              <div key={r.id} className="rounded-xl bg-[#0F3324] border border-white/10 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setOpenRule(openRule === r.id ? null : r.id)} className="p-1 rounded hover:bg-white/10" aria-label="Show or hide the rule" aria-expanded={openRule === r.id}>
                    <ChevronDown className={`w-4 h-4 transition-transform ${openRule === r.id ? '' : '-rotate-90'}`} />
                  </button>
                  <DraftText value={r.name} readOnly={Boolean(r.rowId)} onCommit={(v) => onScoring((cur) => ({ ...cur, customSetRules: cur.customSetRules.map((x) => (x.id === r.id ? { ...x, name: v } : x)) }))} className="bg-[#12392A] border border-white/15 rounded-md px-2 py-1 text-xs w-48" aria-label="Rule name" />
                  {r.rowId && <span className="text-[10px] text-[#8DB8A2]">{r.rowId.startsWith('con:') ? 'from a set type' : 'from a set row'}{r.makesSet ? ' · also a new kind of set' : ''}</span>}
                  {!r.rowId && (
                    <label className="inline-flex items-center gap-1 text-[11px] text-[#BCD6C6]" title="Hands may use this pattern as a set">
                      <input type="checkbox" checked={Boolean(r.makesSet)} onChange={(e) => updateRule(r.id, { makesSet: e.target.checked })} /> counts as a set
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1 text-xs">
                    +
                    <input type="number" value={r.points} readOnly={Boolean(r.rowId)} onChange={(e) => updateRule(r.id, { points: Math.round(Number(e.target.value)) || 0 })} className={inp} aria-label="Points" />
                    pts per matching group
                  </label>
                  <button type="button" disabled={Boolean(r.rowId)} onClick={() => patch({ customSetRules: scoring.customSetRules.filter((x) => x.id !== r.id) })} title={r.rowId ? 'Remove the points on the set row or set type to delete this rule' : 'Delete rule'} className="ml-auto p-1 rounded hover:bg-red-500/20 text-red-300 disabled:opacity-30">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {openRule === r.id && <SlotEditor rule={r.slot} onChange={(slot) => updateRule(r.id, { slot })} allDiff />}
              </div>
            ))}
            {(scoring.customHandRules ?? []).length > 0 && (
              <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2] pt-1">Hand rules (from hand rows and hand types) · only the highest-scoring matching hand type pays</div>
            )}
            {(scoring.customHandRules ?? []).map((r) => (
              <div key={r.id} className="rounded-xl bg-[#0F3324] border border-white/10 p-2.5 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">{r.name}</span>
                <span className="text-[#8DB8A2]">{r.conId ? 'from a hand type' : 'from a hand row'} · {r.slots.length} {r.slots.length === 1 ? 'group' : 'groups'}</span>
                <span className="ml-auto tabular-nums">+{r.points} pts per matching hand</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
