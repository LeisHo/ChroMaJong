// Checks the dev panel's identity controls (public/devpanel/chroma-identity-panel.js) against shared/identity.ts:
// every control's default equals the app's default, and every control id is really read by the app.
// Usage (from prototype/lexijong-ai-studio): npx tsx ../../tools/check-identity-spec.mts
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root = new URL('../prototype/lexijong-ai-studio/', import.meta.url).pathname;
const win: Record<string, unknown> = {};
vm.runInNewContext(fs.readFileSync(root + 'public/devpanel/chroma-identity-panel.js', 'utf8'), { window: win, document: {} });
const { readIdentitySettings } = await import(root + 'shared/identity.ts');
type Row = { id: string; type: string; value: unknown; options?: Array<{ value: string }>; min?: number; max?: number };
const rows = (win.chromaIdentitySpec as Array<{ rows: Row[] }>).flatMap((s) => s.rows).filter((r) => r.type !== 'note');
const base = readIdentitySettings({});
const defaults: Record<string, unknown> = Object.fromEntries(rows.map((r) => [r.id, r.value]));
assert.deepEqual(readIdentitySettings(defaults as never), base, 'panel defaults differ from ID_DEFAULTS');
const ids = new Set<string>();
for (const r of rows) {
  assert(!ids.has(r.id), 'duplicate control ' + r.id);
  ids.add(r.id);
  const alt = r.type === 'checkbox' ? !r.value : r.type === 'select' ? r.options!.find((o) => o.value !== r.value)!.value : Number(r.value) + 7;
  const changed = readIdentitySettings({ ...defaults, [r.id]: alt } as never);
  assert.notDeepEqual(changed, base, 'the app ignores ' + r.id);
}
console.log('identity spec ok:', rows.length, 'controls');
