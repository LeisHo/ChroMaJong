import { useSyncExternalStore } from 'react';
import { storeChanged } from './changeBus.ts';

/**
 * Display-only edits of the Game rules list (dev text edit mode): order, added and deleted lines. They never change rule logic.
 * Held in memory only; the dev panel Save uploads them (extra.rulesList) and every player loads them.
 */
export interface RuleItem {
  /** "b<n>" = the built-in rule n; anything else is an added line. */
  id: string;
  /** Added lines only. */
  text?: string;
}
let list: RuleItem[] | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const getRulesList = (): RuleItem[] | null => list;
export function setRulesList(l: RuleItem[] | null): void {
  list = l;
  emit();
  storeChanged();
}
export function setRemoteRulesList(l: unknown): void {
  if (Array.isArray(l) && l.every((x) => x && typeof (x as RuleItem).id === 'string')) setRulesList(l as RuleItem[]);
}
export function useRulesList(): RuleItem[] | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getRulesList,
    getRulesList
  );
}
if (typeof window !== 'undefined') (window as unknown as { chromaRulesList: unknown }).chromaRulesList = { get: getRulesList };
