/** A tiny bus: the startup-page stores say "something changed" here, and undoHistory.ts records it. No imports, so no import cycles. */
const subs = new Set<() => void>();
export const onStoreChange = (f: () => void): (() => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
export const storeChanged = (): void => subs.forEach((f) => f());
