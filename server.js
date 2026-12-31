import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parsePayment } from './data.js';
import { loadCatalog, syncCatalog } from './catalog.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const redirect = process.env.GOOGLE_REDIRECT_URI || `http://localhost:${port}/auth/google/callback`;
const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const query = process.env.GMAIL_QUERY || 'from:automailer.sdc@licindia.com';
const sessions = new Map();
const ttl = 8 * 60 * 60 * 1000;
let schemeSync = { running: false, done: 0, total: 0, error: null };
function startSchemeSync() {
  if (schemeSync.running) return;
  schemeSync = { running: true, done: 0, total: 0, error: null };
  syncCatalog(progress => { schemeSync = { ...schemeSync, ...progress }; })
    .catch(error => { schemeSync.error = error.message; })
    .finally(() => { schemeSync.running = false; });
}
async function refreshStaleCatalog() {
  const catalog = await loadCatalog();
  if (!catalog.syncedAt || Date.now() - new Date(catalog.syncedAt).getTime() > 24 * 60 * 60 * 1000) startSchemeSync();
}
// Refresh on startup and check hourly while the local app is running.
refreshStaleCatalog().catch(() => {});
setInterval(() => refreshStaleCatalog().catch(() => {}), 60 * 60 * 1000).unref();
const random = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('base64url');
const cleanup = setInterval(() => {
  for (const [id, session] of sessions) if (Date.now() - session.created > ttl) sessions.delete(id);
}, 60000);
cleanup.unref();

function sessionFor(req, res) {
  const id = (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith('lic_session='))?.slice(12);
  let session = sessions.get(id);
  if (!session || Date.now() - session.created > ttl) {
    if (id) sessions.delete(id);
    const newId = random();
    session = { created: Date.now(), rows: [], account: null };
    sessions.set(newId, session);
    res.setHeader('Set-Cookie', `lic_session=${newId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`);
  }
  return session;
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function redirectTo(res, url) {
  res.writeHead(302, { Location: url, 'Cache-Control': 'no-store' });
  res.end();
}
async function bodyJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) throw new Error('Request too large');
  }
  return JSON.parse(body || '{}');
}
async function tokenRequest(params) {
  const result = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, ...params }),
    signal: AbortSignal.timeout(20000)
  });
  if (!result.ok) throw new Error('Google sign-in expired or could not be completed. Connect again.');
  return result.json();
}
async function gmail(session, endpoint) {
  if (!session.token) throw new Error('Connect Gmail first.');
  if (session.expires < Date.now() + 30000) {
    if (!session.refresh) throw new Error('Gmail session expired. Connect again.');
    const token = await tokenRequest({ grant_type: 'refresh_token', refresh_token: session.refresh });
    session.token = token.access_token;
    session.expires = Date.now() + token.expires_in * 1000;
  }
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + endpoint, {
    headers: { Authorization: 'Bearer ' + session.token }, signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error('Gmail could not be read. Check access and reconnect if needed.');
  return response.json();
}
async function sync(session) {
  if (session.syncing) throw new Error('A sync is already running.');
  session.syncing = true;
  try {
    const ids = [];
    let page = '';
    do {
      const params = new URLSearchParams({ q: query, maxResults: '100' });
      if (page) params.set('pageToken', page);
      const result = await gmail(session, 'messages?' + params);
      ids.push(...(result.messages || []).map(m => m.id));
      page = result.nextPageToken || '';
    } while (page && ids.length < 200);
    const rows = [];
    for (let i = 0; i < ids.length; i += 5) {
      const batch = await Promise.all(ids.slice(i, i + 5).map(id => gmail(session, 'messages/' + encodeURIComponent(id) + '?format=full')));
      rows.push(...batch.map(parsePayment).filter(Boolean));
    }
    const reviewed = new Set(session.rows.filter(r => r.status === 'Reviewed').map(r => r.id));
    session.rows = rows.map(r => reviewed.has(r.id) ? { ...r, status: 'Reviewed' } : r).sort((a, b) => b.date.localeCompare(a.date));
    session.lastSync = new Date().toISOString();
    session.limited = Boolean(page);
  } finally { session.syncing = false; }
}
function state(session) {
  return {
    configured, connected: Boolean(session.token), account: session.account,
    mode: session.token ? 'gmail' : 'empty', rows: session.token ? session.rows : [],
    lastSync: session.lastSync || null, limited: session.limited || false
  };
}
const files = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
    ['/workspace', ['public/workspace.html', 'text/html; charset=utf-8']],
    ['/landing.css', ['public/landing.css', 'text/css; charset=utf-8']],
  ['/app.js', ['public/app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['public/styles.css', 'text/css; charset=utf-8']],
  ['/theme.css', ['public/theme.css', 'text/css; charset=utf-8']],
  ['/brand-mark.svg', ['public/brand-mark.svg', 'image/svg+xml']],
  ['/brand-mark-120.png', ['public/brand-mark-120.png', 'image/png']],
    ['/robots.txt', ['public/robots.txt', 'text/plain; charset=utf-8']],
    ['/sitemap.xml', ['public/sitemap.xml', 'application/xml; charset=utf-8']],
    ['/privacy', ['public/privacy.html', 'text/html; charset=utf-8']],
    ['/terms', ['public/terms.html', 'text/html; charset=utf-8']],
  ['/privacy.html', ['public/privacy.html', 'text/html; charset=utf-8']],
  ['/terms.html', ['public/terms.html', 'text/html; charset=utf-8']]
]);
http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const host = req.headers.host || '';
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return json(res, 403, { error: 'Local access only.' });
    const url = new URL(req.url, 'http://' + host);
    const session = sessionFor(req, res);
    if (req.method === 'GET' && files.has(url.pathname)) {
      const [file, type] = files.get(url.pathname);
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return res.end(await readFile(path.join(root, file)));
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, state(session));
    if (req.method === 'GET' && url.pathname === '/api/schemes') {
      return json(res, 200, { ...await loadCatalog(), sync: schemeSync });
    }
    if (req.method === 'GET' && url.pathname === '/auth/google') {
      if (!configured) return redirectTo(res, '/?auth=setup');
      session.oauthState = random();
      session.verifier = random();
      const params = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'code',
        scope: 'https://www.googleapis.com/auth/gmail.readonly', access_type: 'offline', prompt: 'consent',
        state: session.oauthState, code_challenge: hash(session.verifier), code_challenge_method: 'S256'
      });
      return redirectTo(res, 'https://accounts.google.com/o/oauth2/v2/auth?' + params);
    }
    if (req.method === 'GET' && url.pathname === '/auth/google/callback') {
      if (!session.oauthState || url.searchParams.get('state') !== session.oauthState || !url.searchParams.get('code')) {
        session.oauthState = null; session.verifier = null;
        return redirectTo(res, '/?auth=failed');
      }
      const verifier = session.verifier;
      session.oauthState = null; session.verifier = null;
      try {
        const token = await tokenRequest({ grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: redirect, code_verifier: verifier });
        session.token = token.access_token; session.refresh = token.refresh_token;
        session.expires = Date.now() + token.expires_in * 1000;
        const profile = await gmail(session, 'profile');
        session.account = profile.emailAddress; session.rows = [];
        return redirectTo(res, '/?auth=connected');
      } catch {
        delete session.token; delete session.refresh; delete session.account;
        return redirectTo(res, '/?auth=failed');
      }
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      if (req.headers['x-requested-with'] !== 'LICPortfolio' || (req.headers.origin && req.headers.origin !== 'http://' + host)) {
        return json(res, 403, { error: 'Invalid request origin.' });
      }
      if (url.pathname === '/api/sync') {
        await sync(session);
        return json(res, 200, state(session));
      }
      if (url.pathname === '/api/schemes/sync') {
        startSchemeSync();
        return json(res, 202, { sync: schemeSync });
      }
      if (url.pathname === '/api/disconnect') {
        if (session.token) {
          try {
            await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: session.refresh || session.token }), signal: AbortSignal.timeout(10000) });
          } catch { /* Local access is still removed. */ }
        }
        delete session.token; delete session.refresh; delete session.account; delete session.lastSync;
        session.rows = []; session.limited = false;
        return json(res, 200, state(session));
      }
      if (url.pathname === '/api/review') {
        const { id } = await bodyJson(req);
        const row = session.rows.find(r => r.id === id);
        if (!row || !session.token) return json(res, 404, { error: 'Payment not found.' });
        row.status = 'Reviewed';
        return json(res, 200, state(session));
      }
    }
    return json(res, 404, { error: 'Not found.' });
  } catch (error) {
    if (!res.headersSent) json(res, 400, { error: error.message || 'Request failed.' });
    else res.end();
  }
}).listen(port, '127.0.0.1', () => console.log(`PolicyMitra is running at http://localhost:${port}`));
