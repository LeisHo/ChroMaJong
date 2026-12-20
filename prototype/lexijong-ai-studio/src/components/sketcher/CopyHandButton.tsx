import { useState } from 'react';
import { Copy } from 'lucide-react';
import { buildHandExport, buildHandsExport } from './handShare.ts';
import { activeScoring, classifyTriple, explainHandMismatch, scoreTileGroups, type ConstructorSpec } from '../../../shared/mauveProbability.ts';

/** A plain-text report of a hand and how it scored, to paste into a chat when the scoring looks wrong. */
export function buildHandReport(groups: string[][], allDiff: boolean, ctx?: { typeName?: string; typeId?: string; spec?: ConstructorSpec; dealSize?: number }): string {
  const gs = groups.filter((g) => g.length > 0);
  const S = activeScoring();
  const hp = scoreTileGroups(gs, allDiff);
  const label = (g: string[]): string => {
    if (g.length === 2) return 'pair';
    if (g.length === 3) return classifyTriple(g, allDiff)?.label ?? 'not a set';
    if (g.length === 4) return 'quad';
    return `${g.length} tiles`;
  };
  const lines: string[] = [];
  lines.push('ChroMaJong hand report');
  lines.push(`Tiles: ${gs.reduce((s, g) => s + g.length, 0)}${ctx?.dealSize ? ` (deal ${ctx.dealSize})` : ''}, all-different sets ${allDiff ? 'on' : 'off'}`);
  gs.forEach((g, i) => lines.push(`Group ${i + 1} [${label(g)}]: ${g.join(', ')}`));
  lines.push('');
  lines.push(`Scored total: ${hp.total}${S.maxPoints ? ` (max ${S.maxPoints})` : ''}; set points ${hp.setPoints}`);
  for (const b of hp.bonuses) lines.push(`  ${b.label}: ${b.points >= 0 ? '+' : ''}${b.points}`);
  const matched = hp.matchedTypes ?? [];
  lines.push(`Hand types the hand meets: ${matched.length ? matched.map((m) => `${m.name} (${m.points})`).join('; ') : 'none'}`);
  const paid = new Set(hp.paidTypes ?? []);
  lines.push(`Hand types paid: ${matched.filter((m) => m.id && paid.has(m.id)).map((m) => m.name).join('; ') || 'none'}`);
  if (ctx?.spec && ctx.typeId) {
    const why = explainHandMismatch(ctx.spec, gs, ctx.typeId);
    lines.push(`Viewed under type "${ctx.typeName ?? ''}": ${why ?? 'meets it and is paid under it'}`);
    lines.push(`Type definition: ${JSON.stringify({ hand: ctx.spec.hand, groups: ctx.spec.uniform ? `${ctx.spec.numSets} x same rule` : `${ctx.spec.slots.length} rules`, slotSizes: ctx.spec.slots.map((s) => s.size ?? 3), specials: ctx.spec.slots.map((s) => s.specials) })}`);
  }
  lines.push('');
  lines.push('All hand types in this deck:');
  for (const r of S.customHandRules ?? []) lines.push(`  ${r.name || 'Hand'} (${r.points} pts)${r.conId ? '' : ' [from an example row]'}`);
  return lines.join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function CopyHandButton({ groups, allDiff, ctx }: { groups: string[][]; allDiff: boolean; ctx?: Parameters<typeof buildHandReport>[2] }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        if (await copyText(buildHandReport(groups, allDiff, ctx))) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }
      }}
      title="Copy this hand with what it scored and why, to paste into the chat"
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] border border-white/20 text-[#D0E4D8] hover:bg-white/10"
    >
      <Copy className="w-3 h-3" /> {done ? 'Copied' : 'Copy hand'}
    </button>
  );
}

/** Copies the hand in the format the hand visualizer page imports (paste it there with "Import"). */
export function CopyExampleButton({ groups, title, left }: { groups: string[][]; title?: string; left?: string[] }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        if (await copyText(buildHandExport(groups, title, left))) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }
      }}
      title="Copy this hand so it can be pasted into the hand visualizer page"
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] border border-emerald-400/40 text-emerald-300 hover:bg-white/10"
    >
      <Copy className="w-3 h-3" /> {done ? 'Copied' : 'Copy example'}
    </button>
  );
}

/** Copies every hand in a list at once, for the hand visualizer's Import. */
export function CopyAllExamplesButton({ hands, label = 'Copy all examples' }: { hands: Array<{ groups: string[][]; title?: string; left?: string[] }>; label?: string }) {
  const [done, setDone] = useState(false);
  if (hands.length === 0) return null;
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        if (await copyText(buildHandsExport(hands))) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }
      }}
      title={`Copy all ${hands.length} hands so they can be pasted into the hand visualizer page`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] border border-emerald-400/40 text-emerald-300 hover:bg-white/10 normal-case tracking-normal"
    >
      <Copy className="w-3 h-3" /> {done ? 'Copied' : `${label} (${hands.length})`}
    </button>
  );
}
