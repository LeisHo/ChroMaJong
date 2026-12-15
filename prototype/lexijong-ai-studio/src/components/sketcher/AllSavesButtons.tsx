import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { applySaves, downloadSaves, parseBundle } from './savesBundle.ts';

/** Export or import every save of this browser at once (decks, studies, tile looks and styles) as one file. */
export function AllSavesButtons() {
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const btn = 'inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:border-white/30';
  return (
    <span className="inline-flex items-center gap-1.5">
      <button type="button" className={btn} title="Download every save of this browser (decks, studies, tile looks and styles) as one file" onClick={() => setMsg(`Exported ${downloadSaves()} saves`)}>
        <Download className="w-3.5 h-3.5" /> Export all saves
      </button>
      <button type="button" className={btn} title="Load a saves file made by Export all saves. Saves with the same name are replaced." onClick={() => file.current?.click()}>
        <Upload className="w-3.5 h-3.5" /> Import all saves
      </button>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const n = applySaves(parseBundle(await f.text()));
            setMsg(`Imported ${n} saves, reloading...`);
            setTimeout(() => window.location.reload(), 600);
          } catch (err) {
            setMsg(err instanceof Error ? err.message : 'Could not read that file');
          }
        }}
      />
      {msg && <span className="text-[11px] text-[#C48A3F]">{msg}</span>}
    </span>
  );
}
