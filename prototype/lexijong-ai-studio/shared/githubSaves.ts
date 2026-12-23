/**
 * Saves kept in a GitHub repo, through the server (the token stays on the server, never in the browser).
 * Environment variables:
 *   GITHUB_TOKEN          token with contents write access to the repo (required)
 *   GITHUB_REPO           owner/name (default LeisHo/ChroMaJong)
 *   GITHUB_SAVES_BRANCH   branch that holds the saves (default "saves"; created from the default branch when missing)
 *   GITHUB_SAVES_PATH     file in the repo (default saves/saves.json)
 *   SAVES_PASSCODE        optional: when set, requests must send it (header x-saves-passcode)
 * The same logic lives in api/saves.js for Vercel; keep the two in step.
 */
import { gunzipSync } from 'node:zlib';

export interface SavesReply {
  status: number;
  body: unknown;
  /** Set when the body should go out as gzip bytes (the client asked for x-saves-accept: gzip). */
  gzip?: boolean;
}
interface Env {
  [k: string]: string | undefined;
}

export async function handleSaves(method: string, passcode: string | undefined, body: unknown, env: Env, opts?: { gzipBody?: boolean; wantGzip?: boolean }): Promise<SavesReply> {
  const pick = (names: string[], re: RegExp): string | undefined => {
    for (const n of names) if (env[n]) return env[n];
    const k = Object.keys(env).find((x) => re.test(x) && env[x]);
    return k ? env[k] : undefined;
  };
  const token = pick(['GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_PAT', 'GITHUB_ACCESS_TOKEN', 'GITHUB_SAVE_TOKEN', 'GITHUB_SAVES_TOKEN'], /^GITHUB.*TOKEN$/i);
  const savePass = pick(['SAVES_PASSCODE', 'SAVE_PASSCODE', 'SAVES_SECRET', 'SAVE_SECRET', 'DEV_PANEL_SAVE_SECRET', 'DEV_SAVE_SECRET', 'DEV_PANEL_SECRET'], /SAVE.*(SECRET|PASS)|(SECRET|PASS).*SAVE/i);
  const repo = env.GITHUB_REPO || 'LeisHo/ChroMaJong';
  const branch = env.GITHUB_SAVES_BRANCH || 'saves';
  const path = env.GITHUB_SAVES_PATH || 'saves/saves.json';
  if (!token) return { status: 200, body: { configured: false } };
  if (savePass && passcode !== savePass) return { status: 401, body: { configured: true, error: 'passcode' } };
  const api = `https://api.github.com/repos/${repo}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'chromajong-saves', 'X-GitHub-Api-Version': '2022-11-28' };
  const gh = (url: string, init?: RequestInit) => fetch(url, { signal: AbortSignal.timeout(20000), ...init, headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) } });

  // The contents API only returns inline content up to 1 MB; the raw media type serves up to 100 MB. The sha comes from the plain call.
  const read = async (withText = true) => {
    const r = await gh(`${api}/contents/${path}?ref=${encodeURIComponent(branch)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const j = await r.json();
    if (!withText) return { sha: j.sha, text: '' };
    let text = j.content ? Buffer.from(j.content, 'base64').toString('utf8') : '';
    if (!text) {
      const raw = await gh(`${api}/contents/${path}?ref=${encodeURIComponent(branch)}`, { headers: { Accept: 'application/vnd.github.raw+json' } });
      if (!raw.ok) throw new Error(`GitHub ${raw.status}`);
      text = await raw.text();
    }
    return { sha: j.sha, text };
  };

  try {
    if (method === 'GET') {
      const f = await read();
      return { status: 200, body: { configured: true, bundle: f ? JSON.parse(f.text) : null }, ...(opts?.wantGzip ? { gzip: true } : {}) };
    }
    if (method === 'PUT' || method === 'POST') {
      let bundle: unknown;
      if (opts?.gzipBody) {
        try { bundle = JSON.parse(gunzipSync(body as Buffer).toString('utf8')); } catch { return { status: 400, body: { error: 'could not read the compressed save' } }; }
      } else bundle = typeof body === 'string' ? JSON.parse(body) : body;
      if (!bundle || (bundle as { app?: string }).app !== 'chromajong-saves') return { status: 400, body: { error: 'not a saves bundle' } };
      // make sure the branch exists
      const b = await gh(`${api}/git/ref/heads/${encodeURIComponent(branch)}`);
      if (b.status === 404) {
        const repoInfo = (await (await gh(api)).json()) as { default_branch: string };
        const base = (await (await gh(`${api}/git/ref/heads/${repoInfo.default_branch}`)).json()) as { object: { sha: string } };
        const c = await gh(`${api}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: base.object.sha }) });
        if (!c.ok) throw new Error(`could not create branch (${c.status})`);
      }
      // Never replace a newer copy (see api/saves.js): the browser must name the copy it built this one on.
      const existing = await read(true);
      if (existing) {
        let remoteAt: string | null = null;
        try { remoteAt = (JSON.parse(existing.text) as { exportedAt?: string }).exportedAt || null; } catch { /* unreadable copy */ }
        if (remoteAt && (bundle as { baseSynced?: string }).baseSynced !== remoteAt) return { status: 409, body: { configured: true, error: 'stale', remoteAt } };
      }
      // Same rule as api/saves.js: a save that would drop a deck nobody deleted is refused.
      if (existing) {
        let old: { deckIds?: string[] } | null = null;
        try { old = JSON.parse(existing.text); } catch { /* unreadable copy */ }
        if (old && Array.isArray(old.deckIds) && old.deckIds.length) {
          const nb = bundle as { deckIds?: string[]; deckGone?: string[] };
          if (!Array.isArray(nb.deckIds)) return { status: 409, body: { configured: true, error: 'stale' } };
          const gone = new Set(Array.isArray(nb.deckGone) ? nb.deckGone : []);
          const missing = old.deckIds.filter((id) => !nb.deckIds!.includes(id) && !gone.has(id));
          if (missing.length) return { status: 422, body: { configured: true, error: 'would drop decks that were not deleted', missing } };
        }
      }
      delete (bundle as { baseSynced?: string }).baseSynced;
      const put = await gh(`${api}/contents/${path}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: `Save sketcher data (${new Date().toISOString()})`,
          content: Buffer.from(JSON.stringify(bundle), 'utf8').toString('base64'),
          branch,
          ...(existing ? { sha: existing.sha } : {}),
        }),
      });
      if (put.status === 409 || put.status === 422) return { status: 409, body: { configured: true, error: 'stale' } };
      if (!put.ok) throw new Error(`GitHub ${put.status}`);
      return { status: 200, body: { configured: true, ok: true, savedAt: (bundle as { exportedAt?: string }).exportedAt } };
    }
    return { status: 405, body: { error: 'method' } };
  } catch (e) {
    return { status: 502, body: { configured: true, error: e instanceof Error ? e.message : 'failed' } };
  }
}
