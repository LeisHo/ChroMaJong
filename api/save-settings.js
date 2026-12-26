// Vercel function: the dev panel's Save writes its settings to a JSON file in the GitHub repo (template step 6).
// Environment variables (Vercel project settings): GITHUB_TOKEN (repo contents write), DEV_PANEL_SAVE_SECRET.
// Optional: GITHUB_REPO (default LeisHo/ChroMaJong), GITHUB_SAVES_BRANCH (default "saves"),
//           GITHUB_DEV_SETTINGS_PATH (default saves/dev-panel-settings.json).
// GET is public (the app reads the locked game defaults and UI look from it); POST needs the secret header.
// Two devices that both press Save: a POST that carries `_base` (the `_sha` the page got from GET, i.e. the version its settings are built on) is merged with the
// version in GitHub now, part by part (3-way against the base version): parts changed by only one side are all kept, where both changed the same part the save that
// is being made now (the later one) wins. The merged settings are returned as `merged` so the page can show them. A POST without `_base` replaces the file as before.
const stable = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isIdList = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x.id === 'string');
// b = base, l = incoming (this save), r = what GitHub holds now. A clash goes to l.
function merge3(b, l, r) {
  if (stable(l) === stable(r)) return l;
  if (stable(l) === stable(b)) return r;
  if (stable(r) === stable(b)) return l;
  if (isObj(l) && isObj(r)) {
    const out = {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const v = merge3(isObj(b) ? b[k] : undefined, l[k], r[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (isIdList(l) && isIdList(r) && (isIdList(b) || b === undefined)) {
    const bm = new Map((b || []).map((x) => [x.id, x]));
    const lm = new Map(l.map((x) => [x.id, x]));
    const rm = new Map(r.map((x) => [x.id, x]));
    const out = [];
    for (const id of new Set([...l.map((x) => x.id), ...r.map((x) => x.id)])) {
      const bi = bm.get(id), li = lm.get(id), ri = rm.get(id);
      if (li && ri) out.push(merge3(bi, li, ri));
      else if (li) { if (bi === undefined || stable(li) !== stable(bi)) out.push(li); }
      else if (ri) { if (bi === undefined) out.push(ri); else if (stable(ri) !== stable(bi)) { /* deleted by this save, changed elsewhere: this save wins */ } }
    }
    return out;
  }
  return l;
}
async function handler(req, res) {
  const env = process.env;
  const origin = req.headers.origin || '';
  // The local dev app (localhost) may save through the deployed site, which holds the token.
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Dev-Panel-Secret');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  const send = (status, body) => res.status(status).json(body);
  // Writes only from the live site (12-23: test browsers on localhost must never change the shared saves). Reading from localhost stays open.
  if (req.method !== 'GET' && origin && origin !== 'https://chromajong.vercel.app') return send(403, { error: 'writes are only accepted from the live site' });
  const token = env.GITHUB_TOKEN;
  const secret = env.DEV_PANEL_SAVE_SECRET;
  const repo = env.GITHUB_REPO || 'LeisHo/ChroMaJong';
  const branch = env.GITHUB_SAVES_BRANCH || 'saves';
  const path = env.GITHUB_DEV_SETTINGS_PATH || 'saves/dev-panel-settings.json';
  if (!token || !secret) return send(503, { error: 'remote save not configured' });
  const api = `https://api.github.com/repos/${repo}`;
  const apiUrl = `${api}/contents/${path}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'chromajong-dev-panel', 'X-GitHub-Api-Version': '2022-11-28' };
  const gh = (url, init) => fetch(url, { signal: AbortSignal.timeout(9000), ...init, headers: { ...headers, ...((init && init.headers) || {}) } });
  try {
    if (req.method === 'GET') {
      const r = await gh(`${apiUrl}?ref=${encodeURIComponent(branch)}`);
      if (r.status === 404) return send(200, {});
      if (!r.ok) return send(502, { error: `GitHub ${r.status}` });
      const data = await r.json();
      let json = {};
      if (data.content) json = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
      else if (data.download_url) json = await (await gh(data.download_url)).json();
      res.setHeader('Cache-Control', 'no-store');
      if (isObj(json) && data.sha) json._sha = data.sha; // the version the page builds its settings on; sent back as `_base` with the next save
      return send(200, json);
    }
    if (req.method === 'POST') {
      if (req.headers['x-dev-panel-secret'] !== secret) return send(401, { error: 'bad secret' });
      const b = await gh(`${api}/git/ref/heads/${encodeURIComponent(branch)}`);
      if (b.status === 404) {
        const info = await (await gh(api)).json();
        const base = await (await gh(`${api}/git/ref/heads/${info.default_branch}`)).json();
        const c = await gh(`${api}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: base.object.sha }) });
        if (!c.ok) return send(502, { error: `could not create branch (${c.status})` });
      }
      const getR = await gh(`${apiUrl}?ref=${encodeURIComponent(branch)}`);
      const cur = getR.status === 200 ? await getR.json() : null;
      const sha = cur ? cur.sha : undefined;
      let incoming = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      let merged = null;
      if (isObj(incoming)) {
        const baseSha = incoming._base;
        delete incoming._base;
        delete incoming._sha;
        if (cur && baseSha && baseSha !== sha) {
          // Someone saved since this page loaded its settings: merge part by part against the version this page started from.
          try {
            const bl = await gh(`${api}/git/blobs/${encodeURIComponent(baseSha)}`);
            const curJson = cur.content ? JSON.parse(Buffer.from(cur.content, 'base64').toString('utf8')) : await (await gh(cur.download_url)).json();
            if (bl.ok) {
              const base = JSON.parse(Buffer.from((await bl.json()).content, 'base64').toString('utf8'));
              merged = merge3(base, incoming, curJson);
              incoming = merged;
            }
          } catch {
            /* the base is not readable: this save replaces the file as before */
          }
        }
      }
      const body = JSON.stringify(incoming);
      const put = await gh(apiUrl, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'Update dev-panel-settings.json via Save Settings',
          content: Buffer.from(body, 'utf8').toString('base64'),
          branch,
          ...(sha ? { sha } : {}),
        }),
      });
      if (!put.ok) return send(502, { error: `github write failed (${put.status})` });
      let newSha;
      try { newSha = (await put.json()).content.sha; } catch { /* not needed */ }
      return send(200, { ok: true, ...(merged ? { merged } : {}), ...(newSha ? { sha: newSha } : {}) });
    }
    return send(405, { error: 'method' });
  } catch (e) {
    return send(502, { error: e instanceof Error ? e.message : 'failed' });
  }
}
module.exports = handler;
module.exports.merge3 = merge3;
