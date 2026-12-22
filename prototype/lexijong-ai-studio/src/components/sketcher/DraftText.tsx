import { useCallback, useEffect, useRef, useState, type CSSProperties, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';

type Common = { value: string; onCommit: (v: string) => void; delay?: number; styleFor?: (draft: string) => CSSProperties | undefined };
type Props =
  | (Common & { multiline: true } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>)
  | (Common & { multiline?: false } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>);

/**
 * A text box that keeps what is typed in its own state, so a keystroke re-renders only this box. The text is handed to the rest of the
 * app after a short pause, when the box loses focus, when it goes away, and when the page is closed, so nothing typed is lost.
 */
export function DraftText(props: Props) {
  const { value, onCommit, delay = 500, styleFor, multiline, ...rest } = props as Common & { multiline?: boolean } & Record<string, unknown>;
  const [draft, setDraft] = useState(value);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (pending.current !== null) { const v = pending.current; pending.current = null; commitRef.current(v); }
  }, []);
  // Outside changes (another tab, a restore) show up unless something typed here is still waiting.
  useEffect(() => { if (pending.current === null) setDraft(value); }, [value]);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => { window.removeEventListener('pagehide', flush); window.removeEventListener('beforeunload', flush); flush(); };
  }, [flush]);
  const change = (v: string) => {
    setDraft(v);
    pending.current = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, delay);
  };
  const common = {
    ...rest,
    value: draft,
    style: styleFor ? styleFor(draft) : (rest.style as CSSProperties | undefined),
    onBlur: (e: unknown) => { flush(); (rest.onBlur as ((e: unknown) => void) | undefined)?.(e); },
  };
  return multiline ? (
    <textarea {...(common as TextareaHTMLAttributes<HTMLTextAreaElement>)} onChange={(e) => change(e.target.value)} />
  ) : (
    <input {...(common as InputHTMLAttributes<HTMLInputElement>)} onChange={(e) => change(e.target.value)} />
  );
}
