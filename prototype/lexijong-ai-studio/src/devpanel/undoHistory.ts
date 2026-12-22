import { useSyncExternalStore } from 'react';
import { onStoreChange } from './changeBus.ts';
import { getPanelLayout, setPanelLayout, type PanelLayout } from './panelLayout.ts';
import { getBlockLayout, setBlockLayout, type BlockLayout } from './blockLayout.ts';
import { getRulesList, setRulesList, type RuleItem } from './rulesList.ts';
import { getAppText, setLocalAppText } from './appText.ts';

/**
 * One undo / redo history for the startup page's dev edits, in order: panel moves and sizes, boxes moved / resized / added / deleted,
 * Game rules lines, in-app text edits and text family assignments. Ctrl+Z undoes, Ctrl+Shift+Z (or Ctrl+Y) redoes.
 * A change is one step however many store updates it makes (a drag commits once; typing is grouped). Undo never saves: the Save button does that.
 * The history starts at the first click in dev mode (so loading the saved settings is not undoable) and is lost on reload.
 */
interface Snap {
  panel: PanelLayout | null;
  blocks: BlockLayout | null;
  rules: RuleItem[] | null;
  text: Record<string, string>;
  classes: unknown;
}
type ChromaDevApi = { getTextClasses?: () => unknown; setTextClasses?: (v: unknown) => void };
const api = (): ChromaDevApi => ((window as unknown as { chromaDev?: ChromaDevApi }).chromaDev ?? {}) as ChromaDevApi;
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const capture = (): Snap => ({ panel: clone(getPanelLayout()), blocks: clone(getBlockLayout()), rules: clone(getRulesList()), text: clone(getAppText()), classes: clone(api().getTextClasses?.() ?? null) });
const same = (a: Snap, b: Snap) => JSON.stringify(a) === JSON.stringify(b);

let stack: Snap[] = [];
let idx = -1;
let armed = false;
let restoring = false;
let timer = 0;
const subs = new Set<() => void>();
let version = 0;
const bump = () => {
  version++;
  subs.forEach((f) => f());
};

function record(): void {
  timer = 0;
  if (restoring) return;
  const s = capture();
  if (!armed) {
    stack = [s];
    idx = 0;
    return;
  }
  if (idx >= 0 && same(stack[idx], s)) return;
  stack = [...stack.slice(0, idx + 1), s].slice(-100);
  idx = stack.length - 1;
  bump();
}
/** Settles a pending change into the history first, so undo right after an edit includes it. */
const flush = () => {
  if (timer) {
    window.clearTimeout(timer);
    record();
  }
};

function restore(s: Snap): void {
  restoring = true;
  try {
    setPanelLayout(clone(s.panel));
    setBlockLayout(clone(s.blocks));
    setRulesList(clone(s.rules));
    setLocalAppText(clone(s.text));
    if (s.classes) api().setTextClasses?.(clone(s.classes));
  } finally {
    window.setTimeout(() => (restoring = false), 0);
  }
}
export function undo(): boolean {
  flush();
  if (idx <= 0) return false;
  idx--;
  restore(stack[idx]);
  bump();
  return true;
}
export function redo(): boolean {
  flush();
  if (idx >= stack.length - 1) return false;
  idx++;
  restore(stack[idx]);
  bump();
  return true;
}
export const canUndo = (): boolean => armed && (idx > 0 || !!timer);
export const canRedo = (): boolean => armed && idx < stack.length - 1;
export function useHistory(): { undo: boolean; redo: boolean } {
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => version,
  );
  return { undo: canUndo(), redo: canRedo() };
}

const typing = (): boolean => {
  const a = document.activeElement as HTMLElement | null;
  if (!a) return false;
  const tag = a.tagName;
  return tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['checkbox', 'radio', 'button', 'range'].includes((a as HTMLInputElement).type)) || a.isContentEditable;
};

export function initUndoHistory(): void {
  if (typeof window === 'undefined') return;
  onStoreChange(() => {
    if (restoring) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(record, 500);
  });
  const arm = () => {
    if (armed || !document.documentElement.classList.contains('dev-mode')) return;
    flush();
    armed = true;
    stack = [capture()];
    idx = 0;
    bump();
  };
  window.addEventListener('pointerdown', arm, true);
  window.addEventListener(
    'keydown',
    (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      if (!armed || typing() || !document.documentElement.classList.contains('dev-mode')) return;
      const isRedo = k === 'y' || e.shiftKey;
      const did = isRedo ? redo() : undo();
      if (did) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
}
