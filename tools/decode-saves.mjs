// Turns a ChroMaJong saves bundle (GitHub "saves" branch file or a downloaded chromajong-saves-*.json) back into plain text values.
// Usage: node --experimental-strip-types tools/decode-saves.mjs <bundle.json> <out.json>
// Old bundles hold plain text already and pass through unchanged. See prototype/lexijong-ai-studio/src/components/sketcher/tileLibrary.ts.
import fs from 'node:fs';
import { bundleLib, decodeWith } from '../prototype/lexijong-ai-studio/src/components/sketcher/tileLibrary.ts';
const [src, dst] = process.argv.slice(2);
const b = JSON.parse(fs.readFileSync(src, 'utf8'));
const lib = bundleLib(b.keys);
for (const k of Object.keys(b.keys)) b.keys[k] = decodeWith(b.keys[k], lib);
fs.writeFileSync(dst, JSON.stringify(b));
console.log('decoded', Object.keys(b.keys).length, 'saves');
