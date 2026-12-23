// Vercel function: keeps the app's saves in a GitHub repo (the token stays here, never in the browser).
// Environment variables (Vercel project settings):
//   GITHUB_TOKEN (required), GITHUB_REPO (default LeisHo/ChroMaJong), GITHUB_SAVES_BRANCH (default "saves"),
//   GITHUB_SAVES_PATH (default saves/saves.json), SAVES_PASSCODE (optional; clients send it as x-saves-passcode).
// Same logic as prototype/lexijong-ai-studio/shared/githubSaves.ts (used by the local dev server); keep the two in step.
const zlib = require('zlib');
// Vercel refuses requests and responses over about 4.5 MB. Saves are compressed (gzip) in both directions, so there is room to grow.
// A request with header x-saves-encoding: gzip carries the bundle as gzip bytes; a GET with x-saves-accept: gzip is answered with gzip bytes.
// Older copies of the app (plain JSON both ways) still work while the saves are small enough.
const readAll = (req) => new Promise((resolve, reject) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => resolve(Buffer.concat(c))); req.on('error', reject); });
module.exports = async function handler(req, res) {
  const env = process.env;
  const origin = req.headers.origin || '';
  // Only the live site may use the saves. No CORS header is sent for any other origin (localhost, previews), and writes from another origin are refused below.
  if (req.method === 'OPTIONS') return res.status(204).end();
  const send = (status, body) => res.status(status).json(body);
  if ((req.method === 'PUT' || req.method === 'POST') && origin && origin !== 'https://chromajong.vercel.app') return send(403, { configured: true, error: 'writes are only accepted from the live site' });
  const pick = (names, re) => {
    for (const n of names) if (env[n]) return env[n];
    const k = re && Object.keys(env).find((x) => re.test(x) && env[x]);
    return k ? env[k] : undefined;
  };
  const token = pick(['GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_PAT', 'GITHUB_ACCESS_TOKEN', 'GITHUB_SAVE_TOKEN', 'GITHUB_SAVES_TOKEN'], /^GITHUB.*TOKEN$/i);
  const passcode = pick(['SAVES_PASSCODE', 'SAVE_PASSCODE', 'SAVES_SECRET', 'SAVE_SECRET', 'DEV_PANEL_SAVE_SECRET', 'DEV_SAVE_SECRET', 'DEV_PANEL_SECRET'], /SAVE.*(SECRET|PASS)|(SECRET|PASS).*SAVE/i);
  const repo = env.GITHUB_REPO || 'LeisHo/ChroMaJong';
  const branch = env.GITHUB_SAVES_BRANCH || 'saves';
  const path = env.GITHUB_SAVES_PATH || 'saves/saves.json';
  if (!token) return send(200, { configured: false });
  if (passcode && req.headers['x-saves-passcode'] !== passcode) return send(401, { configured: true, error: 'passcode' });
  const api = `https://api.github.com/repos/${repo}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'chromajong-saves', 'X-GitHub-Api-Version': '2022-11-28' };
  const gh = (url, init) => fetch(url, { signal: AbortSignal.timeout(9000), ...init, headers: { ...headers, ...((init && init.headers) || {}) } });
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
    if (req.method === 'GET') {
      const f = await read();
      const reply = { configured: true, bundle: f ? JSON.parse(f.text) : null };
      if (req.headers['x-saves-accept'] === 'gzip') {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('x-saves-encoding', 'gzip');
        return res.status(200).send(zlib.gzipSync(Buffer.from(JSON.stringify(reply), 'utf8')));
      }
      return send(200, reply);
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      let bundle;
      if (req.headers['x-saves-encoding'] === 'gzip') {
        const raw = Buffer.isBuffer(req.body) && req.body.length ? req.body : await readAll(req);
        try { bundle = JSON.parse(zlib.gunzipSync(raw).toString('utf8')); } catch { return send(400, { error: 'could not read the compressed save' }); }
      } else bundle = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (!bundle || bundle.app !== 'chromajong-saves') return send(400, { error: 'not a saves bundle' });
      const b = await gh(`${api}/git/ref/heads/${encodeURIComponent(branch)}`);
      if (b.status === 404) {
        const info = await (await gh(api)).json();
        const base = await (await gh(`${api}/git/ref/heads/${info.default_branch}`)).json();
        const c = await gh(`${api}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: base.object.sha }) });
        if (!c.ok) throw new Error(`could not create branch (${c.status})`);
      }
      // Never replace a newer copy: the browser says which copy of GitHub it built this one on (baseSynced). A browser that is behind
      // (an old tab, an old version of the app that sends no baseSynced) is refused with 409 and must read GitHub's copy first.
      const existing = await read(true);
      if (existing) {
        let remoteAt = null;
        try { remoteAt = JSON.parse(existing.text).exportedAt || null; } catch { /* unreadable copy: nothing to compare */ }
        if (remoteAt && bundle.baseSynced !== remoteAt) return send(409, { configured: true, error: 'stale', remoteAt });
      }
      // A save that would drop a deck nobody deleted is refused (12-23: test browsers with a starter deck replaced the real decks). The browser lists the deck ids it holds
      // (deckIds) and the ones really deleted (deckGone); a copy that sends no list is refused once GitHub's copy has one.
      if (existing) {
        let old = null;
        try { old = JSON.parse(existing.text); } catch { /* unreadable copy: nothing to compare */ }
        if (old && Array.isArray(old.deckIds) && old.deckIds.length) {
          if (!Array.isArray(bundle.deckIds)) return send(409, { configured: true, error: 'stale', detail: 'this copy of the app is too old: refresh the page' });
          const gone = new Set(Array.isArray(bundle.deckGone) ? bundle.deckGone : []);
          const missing = old.deckIds.filter((id) => !bundle.deckIds.includes(id) && !gone.has(id));
          if (missing.length) return send(422, { configured: true, error: 'would drop decks that were not deleted', missing });
        }
      }
      delete bundle.baseSynced;
      const put = await gh(`${api}/contents/${path}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: `Save sketcher data (${new Date().toISOString()})`,
          content: Buffer.from(JSON.stringify(bundle), 'utf8').toString('base64'),
          branch,
          ...(existing ? { sha: existing.sha } : {}),
        }),
      });
      if (put.status === 409 || put.status === 422) return send(409, { configured: true, error: 'stale' }); // GitHub's copy changed while this one was on its way
      if (!put.ok) throw new Error(`GitHub ${put.status}`);
      return send(200, { configured: true, ok: true, savedAt: bundle.exportedAt });
    }
    return send(405, { error: 'method' });
  } catch (e) {
    return send(502, { configured: true, error: e instanceof Error ? e.message : 'failed' });
  }
};
