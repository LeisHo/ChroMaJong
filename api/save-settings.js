// Vercel function: the dev panel's Save writes its settings to a JSON file in the GitHub repo (template step 6).
// Environment variables (Vercel project settings): GITHUB_TOKEN (repo contents write), DEV_PANEL_SAVE_SECRET.
// Optional: GITHUB_REPO (default LeisHo/ChroMaJong), GITHUB_SAVES_BRANCH (default "saves"),
//           GITHUB_DEV_SETTINGS_PATH (default saves/dev-panel-settings.json).
// GET is public (the app reads the locked game defaults and UI look from it); POST needs the secret header.
module.exports = async function handler(req, res) {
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
      const sha = getR.status === 200 ? (await getR.json()).sha : undefined;
      const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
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
      return send(200, { ok: true });
    }
    return send(405, { error: 'method' });
  } catch (e) {
    return send(502, { error: e instanceof Error ? e.message : 'failed' });
  }
};
