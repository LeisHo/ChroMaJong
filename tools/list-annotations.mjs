// Lists the annotations of a ChroMaJong saves bundle that are not archived yet, by page, with what each one points at and the page state.
// Usage: node --experimental-strip-types tools/list-annotations.mjs <bundle.json> [out.md]
// The bundle is the GitHub "saves" branch file saves/saves.json (packed saves are decoded here). Archived ids come from public/devpanel/annotations-archive.json.
import fs from 'node:fs';
import { bundleLib, decodeWith } from '../prototype/lexijong-ai-studio/src/components/sketcher/tileLibrary.ts';
const [src, dst] = process.argv.slice(2);
const b = JSON.parse(fs.readFileSync(src, 'utf8'));
const lib = bundleLib(b.keys);
const raw = b.keys['chromajong.annotations'];
const store = raw ? JSON.parse(decodeWith(raw, lib)) : { pages: {} };
const archive = new Set(JSON.parse(fs.readFileSync(new URL('../prototype/lexijong-ai-studio/public/devpanel/annotations-archive.json', import.meta.url), 'utf8')).archived);
const lines = [];
let n = 0;
for (const [page, list] of Object.entries(store.pages)) {
  const fresh = list.filter((a) => !archive.has(a.id));
  if (!fresh.length) continue;
  lines.push(`## ${page.toUpperCase()}`);
  for (const a of fresh) {
    n++;
    const tip = a.type === 'arrow' ? [a.x + a.w, a.y + a.h] : a.type === 'box' ? [a.x + a.w / 2, a.y + a.h / 2] : [a.x, a.y];
    lines.push(`${n}. ${a.id} (${a.type}, points at page ${Math.round(tip[0])},${Math.round(tip[1])}) "${a.text}"`);
    const c = a.ctx;
    if (!c) {
      lines.push('   (no context captured: made before the tool recorded it)');
      continue;
    }
    const t = c.target;
    if (t) {
      lines.push(`   Points at: ${t.label || t.tag} [${t.tag}${t.type ? ' ' + t.type : ''}${t.role ? ' role=' + t.role : ''}${t.value !== undefined ? ' value=' + t.value : ''}]`);
      if (t.path?.length) lines.push(`   In: ${t.path.join(' > ')}`);
      lines.push(`   Find: ${t.selector}`);
      if (t.under?.length) lines.push(`   Under it: ${t.under.join(' | ')}`);
    }
    const s = c.state;
    lines.push(`   State: page ${s.page}${s.hash}, window ${s.window.w}x${s.window.h}, scroll ${s.scroll.x},${s.scroll.y}${s.howtoScroll !== undefined ? ', How to play scroll ' + s.howtoScroll : ''}`);
    if (s.visibleHeadings?.length) lines.push(`   Visible sections: ${s.visibleHeadings.join(' | ')}`);
    if (s.dialogs?.length) lines.push(`   Open dialogs: ${s.dialogs.join(' | ')}`);
    if (s.active?.length) lines.push(`   Active toggles/tabs: ${s.active.join(' | ')}`);
    if (s.selections && Object.keys(s.selections).length) lines.push(`   Selections: ${Object.entries(s.selections).map(([k, v]) => `${k}=${v}`).join(', ')}`);
    if (c.panels?.length) lines.push(`   Panels: ${c.panels.map((q) => `${q.name} (${Object.entries(q).filter(([k]) => k !== 'name').map(([k, v]) => `${k}=${v}`).join(', ')})`).join(' | ')}`);
    if (c.game) lines.push(`   Game: ${JSON.stringify(c.game)}`);
  }
  lines.push('');
}
const out = `# Annotations not archived yet (${n})\n\n${lines.join('\n')}\n`;
if (dst) fs.writeFileSync(dst, out);
else console.log(out);
