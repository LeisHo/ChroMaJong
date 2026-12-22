/**
 * App text editing (dev panel). With the dev panel's text edit button on, a click on any text in the app edits it in place.
 * An edit is stored as "original text -> new text", is saved with the dev panel settings (Save), and replaces that text for
 * every player. The map is applied by walking the page's text, so it needs no ids in the components.
 */
import { getDevValues, onDevValues } from './devSettings.ts';
import { storeChanged } from './changeBus.ts';

type TextMap = Record<string, string>;

let local: TextMap = {};
let remote: TextMap = {};
// Edits live in memory only: they are lost on reload unless the dev panel Save button uploads them.
const originals = new WeakMap<Text, { orig: string; shown: string }>();
let scheduled = false;

const effective = (): TextMap => ({ ...remote, ...local });
export const getAppText = (): TextMap => ({ ...local });
/** Puts back a whole set of edits (undo / redo). */
export function setLocalAppText(m: TextMap): void {
  local = { ...m };
  schedule();
  storeChanged();
}
export function setRemoteAppText(m: unknown): void {
  if (m && typeof m === 'object') {
    remote = m as TextMap;
    schedule();
  }
}
function persist() {
  /* in memory only until the dev panel Save */
}
const inDevPanel = (n: Node) => {
  const el = n.nodeType === 1 ? (n as Element) : n.parentElement;
  return !!el?.closest('#dev-panel-host, #devPanel, [data-no-apptext]');
};

function apply(): void {
  scheduled = false;
  const map = effective();
  const keys = Object.keys(map);
  if (!keys.length || !document.body) return;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = w.nextNode())) {
    const t = n as Text;
    if (inDevPanel(t) || (t.parentElement as HTMLElement | null)?.isContentEditable) continue;
    let orig = t.nodeValue ?? '';
    const prev = originals.get(t);
    if (prev) {
      if (orig === prev.shown) orig = prev.orig; // still our replacement: work from the original
      else originals.delete(t); // React wrote new text
    }
    const key = orig.trim();
    const want = key && map[key] !== undefined ? orig.replace(key, map[key]) : orig;
    if (t.nodeValue !== want) t.nodeValue = want;
    if (want !== orig) originals.set(t, { orig, shown: want });
    else originals.delete(t);
  }
}
function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(apply);
}

const editing = (): boolean => document.documentElement.classList.contains('dev-mode') && getDevValues().chkUiTextEdit === true;

function onClick(e: MouseEvent) {
  if (!editing()) return;
  const target = e.target as Element | null;
  if (!target || inDevPanel(target) || target.closest('[contenteditable="true"]')) return;
  const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null };
  const range = doc.caretRangeFromPoint?.(e.clientX, e.clientY);
  let node: Node | null = range?.startContainer ?? null;
  if (!node || node.nodeType !== 3) {
    node = Array.from(target.childNodes).find((c) => c.nodeType === 3 && (c.nodeValue ?? '').trim()) ?? null;
  }
  if (!node || node.nodeType !== 3 || !(node.nodeValue ?? '').trim()) return;
  const textNode = node as Text;
  const host = textNode.parentElement;
  if (!host) return;
  e.preventDefault();
  e.stopPropagation();
  const shownBefore = textNode.nodeValue ?? '';
  const prevO = originals.get(textNode);
  const orig = prevO && shownBefore === prevO.shown ? prevO.orig : shownBefore;
  // Text next to other things (an icon beside "Deal", a number in the same button) is edited through a temporary wrapper,
  // so every button works, not only those holding nothing but text.
  const wrapped = host.childNodes.length !== 1;
  let el: HTMLElement = host;
  if (wrapped) {
    el = document.createElement('span');
    host.replaceChild(el, textNode);
    el.appendChild(textNode);
  }
  el.contentEditable = 'true';
  el.style.outline = '2px dashed #C48A3F';
  el.focus();
  const finish = () => {
    el.removeEventListener('blur', finish);
    el.removeEventListener('keydown', onKey);
    el.removeEventListener('keyup', onKeyUp);
    el.contentEditable = 'false';
    el.style.outline = '';
    const typed = (el.textContent ?? '').trim();
    const key = orig.trim();
    // Put the DOM back the way React left it (only this one text node), then record the edit.
    el.textContent = '';
    if (wrapped) host.replaceChild(textNode, el);
    else el.appendChild(textNode);
    if (typed && typed !== key) local[key] = typed;
    else if (remote[key] !== undefined) local[key] = key; // back to the original: overrides a saved edit
    else delete local[key];
    textNode.nodeValue = orig;
    originals.delete(textNode);
    persist();
    apply();
    storeChanged();
  };
  // A <button> treats Space as a click, so a space could not be typed into button text: type it ourselves.
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      el.blur();
    } else if (ev.key === ' ') {
      ev.preventDefault();
      ev.stopPropagation();
      if (!document.execCommand('insertText', false, ' ')) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount) {
          const r = sel.getRangeAt(0);
          r.deleteContents();
          const sp = document.createTextNode(' ');
          r.insertNode(sp);
          r.setStartAfter(sp);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
        }
      }
    }
  };
  const onKeyUp = (ev: KeyboardEvent) => {
    if (ev.key === ' ') ev.preventDefault();
  };
  el.addEventListener('blur', finish);
  el.addEventListener('keydown', onKey);
  el.addEventListener('keyup', onKeyUp);
}

export function initAppText(): void {
  if (typeof document === 'undefined') return;
  (window as unknown as { chromaAppText: unknown }).chromaAppText = { get: () => effective() };
  document.addEventListener('click', onClick, true);
  // A disabled button swallows clicks; while text edit is on, let them fall through to the page (the text is found by position).
  const st = document.createElement('style');
  st.textContent = 'html.chroma-textedit button:disabled, html.chroma-textedit [aria-disabled="true"] { pointer-events: none !important; }';
  document.head.appendChild(st);
  // Follows the text edit switch (and dev mode) when the dev values change: no timer.
  const mark = () => document.documentElement.classList.toggle('chroma-textedit', editing());
  onDevValues(mark);
  mark();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  schedule();
}
