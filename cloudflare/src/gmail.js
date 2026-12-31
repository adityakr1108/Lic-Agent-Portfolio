import { getDocumentProxy } from 'unpdf';
import { load } from 'cheerio/slim';
import { seal, open } from './vault.js';
import { queuePortfolioImport, advancePortfolioImports } from './portfolio.js';
import { pdfLines, tableRows, layoutSummary } from './report-tables.js';
import { appSession, agentProfile } from './auth.js';
import { queueDispatchReady, sendQueueMessages } from './queue-dispatch.js';

export const LIC_SENDER = 'automailer.sdc@licindia.com';

export function reportImportStatus(row) {
  if (row.import_error) return 'Retrying import';
  if (row.queued) return 'Queued';
  if (row.import_state === 'pending') return 'Processing';
  if (row.import_state === 'done') return 'Processed';
  if (row.import_state === 'unrecognized') return 'No policy rows detected';
  if (row.import_state === 'missing') return 'Source unavailable';
  return 'Waiting for import';
}
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const DAY = 86400000;
const COOKIE = '__Host-lic_session';
const FLOW = '__Host-lic_flow';
const enc = new TextEncoder();
const statement = (db, sql, ...args) => db.prepare(sql).bind(...args);
const one = (db, sql, ...args) => statement(db, sql, ...args).first();
const many = async (db, sql, ...args) => (await statement(db, sql, ...args).all()).results || [];
const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const b64 = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const un64 = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const sha = async s => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));
const cookie = (name, value, age) => name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age;
function getCookie(request, name) {
  return (request.headers.get('Cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.slice(name.length + 1);
}
function redirect(url, cookies = []) {
  const headers = new Headers({ Location: url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}
function configured(env) {
  try {
    const redirectUrl = new URL(env.GOOGLE_REDIRECT_URI);
    const secure = redirectUrl.protocol === 'https:' ||
      (redirectUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(redirectUrl.hostname));
    return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI &&
      un64(env.GMAIL_ENCRYPTION_KEY || '').length === 32 &&
      secure && !redirectUrl.username && !redirectUrl.password && !redirectUrl.search && !redirectUrl.hash &&
      redirectUrl.pathname === '/auth/google/callback');
  } catch { return false; }
}
async function policyKey(env) {
  const material = await crypto.subtle.importKey('raw', un64(env.GMAIL_ENCRYPTION_KEY), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('lic-portfolio-v1'),
    info: enc.encode('policy-search') }, material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
}
async function policyHash(key, email, policy) {
  return b64(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(email + ':' + policy))));
}
async function token(env, params) {
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
    signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('Google authorization expired. Reconnect Gmail if this continues.');
  return res.json();
}
async function gmail(access, path) {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, {
    headers: { Authorization: 'Bearer ' + access }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) {
    const error = new Error('Gmail request failed (' + res.status + ').');
    error.status = res.status;
    const retry = res.headers.get('Retry-After');
    error.retryMs = retry ? (Number.isFinite(Number(retry)) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) : 0;
    throw error;
  }
  return res.json();
}
export async function session(request, env) {
  const registered = await appSession(request, env);
  if (!registered || !configured(env)) return null;
  return (await one(env.DB, 'SELECT gmail_email FROM gmail_links WHERE registered_email=?', registered))?.gmail_email || null;
}
export function senderMatches(value) {
  const s = String(value || '').trim();
  const address = s.match(/^[^<>]*<([^<>]+)>$/)?.[1] || s;
  return address.trim().toLowerCase() === LIC_SENDER;
}
export function reportType(subject) {
  const s = String(subject || '').toLowerCase();
  if (/agency commission bill|commission bill/.test(s)) return 'Commission bill';
  if (/premium due list|premium due/.test(s)) return 'Premium due list';
  if (/premium receipt|premium paid|payment receipt/.test(s)) return 'Premium receipt';
  if (/maturity/.test(s)) return 'Maturity';
  if (/claim/.test(s)) return 'Claim';
  if (/renewal/.test(s)) return 'Renewal';
  return 'Other LIC report';
}
// These are review hints from extracted text, never confirmed payments.
export function reportHints(text) {
  const policies = [...new Set((String(text).match(/\b\d{9,10}\b/g) || []))].slice(0, 300);
  const amounts = [...String(text).matchAll(/(?:\u20b9|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)/gi)].map(m => m[0]).slice(0, 300);
  const lines = String(text).split(/\r?\n/).filter(line => /\b\d{9,10}\b/.test(line)).map(line => line.slice(0, 500)).slice(0, 300);
  return { policies, amounts: [...new Set(amounts)], lines };
}
async function pdfText(pdf, includeContact) {
  const pages = [], allTableLines = [], layouts = [];
  for (let n = 1; n <= Math.min(pdf.numPages, 30); n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const tableLines = pdfLines(content);
    allTableLines.push(...tableLines);
    if (layouts.length < 3) layouts.push(layoutSummary(tableLines));
    const lines = [];
    for (const item of content.items) {
      if (!item.str?.trim() || !item.transform) continue;
      const [, , , , x, y] = item.transform;
      let line = lines.find(l => Math.abs(l.y - y) < 2);
      if (!line) { line = { y, items: [] }; lines.push(line); }
      line.items.push({ x, text: item.str });
    }
    pages.push(lines.sort((a, b) => b.y - a.y).map(l =>
      l.items.sort((a, b) => a.x - b.x).map(i => i.text).join(' ')).join('\n'));
    if (pages.join('\n').length > 100000) break;
  }
  return { text: pages.join('\n').slice(0, 100000), rows: tableRows(allTableLines, includeContact), layouts };
}
function header(payload, name) {
  const values = (payload?.headers || []).filter(h => h.name.toLowerCase() === name.toLowerCase());
  return values.length === 1 ? values[0].value : '';
}
function partsOf(part, result = []) {
  if (!part) return result;
  result.push(part);
  for (const child of part.parts || []) partsOf(child, result);
  return result;
}
async function partBytes(access, id, part) {
  let data = part.body?.data;
  if (!data && part.body?.attachmentId) {
    const res = await gmail(access, 'messages/' + encodeURIComponent(id) + '/attachments/' + encodeURIComponent(part.body.attachmentId));
    data = res.data;
  }
  return data ? un64(data) : new Uint8Array();
}
async function ocrPdf(env, bytes) {
  const url = new URL(env.OCR_SERVICE_URL);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('OCR endpoint must use HTTPS.');
  const response = await fetch(url, { method: 'POST', redirect: 'error',
    headers: { Authorization: 'Bearer ' + env.OCR_SERVICE_TOKEN, 'Content-Type': 'application/pdf' },
    body: bytes, signal: AbortSignal.timeout(120000) });
  if (!response.ok || Number(response.headers.get('content-length') || 0) > 250000) throw new Error('OCR failed.');
  const raw = await response.text();
  if (raw.length > 250000) throw new Error('OCR response too large.');
  return String(JSON.parse(raw).text || '').slice(0, 100000);
}
async function extractReport(access, id, env, agent, settings) {
  const msg = await gmail(access, 'messages/' + encodeURIComponent(id) + '?format=full');
  if (!senderMatches(header(msg.payload, 'From'))) return null;
  const subject = String(header(msg.payload, 'Subject') || '(No subject)').slice(0, 500);
  const parts = partsOf(msg.payload);
  const attachments = parts.filter(p => p.filename || p.mimeType === 'application/pdf').slice(0, 20);
  const pdfs = attachments.filter(p => p.mimeType === 'application/pdf' || /\.pdf$/i.test(p.filename || ''));
  // Keep all messages from the verified sender, including new report types.
  const documents = [];
  for (const part of pdfs.slice(0, 2)) {
    const doc = { name: String(part.filename || 'PDF report').slice(0, 200), text: '', warning: null };
    if (Number(part.body?.size || 0) > 5000000) {
      doc.warning = 'PDF exceeds the 5 MB extraction limit.';
    } else {
      const bytes = await partBytes(access, id, part);
      if (bytes.length > 5000000) doc.warning = 'PDF exceeds the 5 MB extraction limit.';
      else {
        doc.hash = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
        const cached = documents.find(d => d.hash === doc.hash && d.text) ||
          await one(env.DB, 'SELECT text_cipher FROM portfolio_attachments WHERE agent_id=? AND content_hash=?', agent, doc.hash);
        if (cached) {
          const saved = cached.text_cipher ? JSON.parse(await open(env, cached.text_cipher, 'attachment:' + agent + ':' + doc.hash)) : cached;
          if (saved.layoutVersion === 5 && Array.isArray(saved.rows) && Array.isArray(saved.layouts)) {
            doc.text = saved.text; doc.rows = saved.rows; doc.layouts = saved.layouts; doc.warning = saved.warning || null;
            documents.push(doc);
            continue;
          }
        }
        let pdf;
        try {
          pdf = await getDocumentProxy(bytes);
          Object.assign(doc, await pdfText(pdf, Boolean(settings.contact_enabled)));
          if (!doc.text.trim()) doc.warning = 'No selectable text. Review the original PDF.';
          else if (pdf.numPages > 30) doc.warning = 'Only the first 30 pages were extracted.';
        } catch { doc.warning = 'PDF could not be extracted. Review the original in Gmail.'; }
        finally { if (pdf) await pdf.destroy?.(); }
        if (!doc.text.trim() && settings.ocr_enabled && env.OCR_SERVICE_URL && env.OCR_SERVICE_TOKEN) {
          try {
            doc.text = await ocrPdf(env, bytes);
            doc.warning = doc.text.trim() ? 'OCR text requires review.' : 'OCR returned no text.';
          } catch { doc.warning = 'OCR failed. Review the original in Gmail.'; }
        }
      }
    }
    documents.push(doc);
  }
  let body = '';
  const plain = parts.find(p => p.mimeType === 'text/plain' && !p.filename);
  if (plain && Number(plain.body?.size || 0) <= 200000) body = new TextDecoder().decode(await partBytes(access, id, plain)).slice(0, 50000);
  if (!body) {
    const html = parts.find(p => p.mimeType === 'text/html' && !p.filename);
    if (html && Number(html.body?.size || 0) <= 200000) {
      const $ = load(new TextDecoder().decode(await partBytes(access, id, html)));
      $('script,style,noscript').remove();
      $('br').replaceWith('\n');
      $('p,div,tr,li').append('\n');
      body = $.root().text().slice(0, 50000);
    }
  }
  const text = documents.map(d => d.text).join('\n') + '\n' + body;
  return { subject, type: reportType(subject), receivedAt: Number(msg.internalDate) || Date.now(), body,
    documents, attachmentNames: attachments.map(p => String(p.filename || 'PDF report').slice(0, 200)),
    warnings: pdfs.length > 2 ? ['Only the first two PDFs were extracted.'] : [], hints: reportHints(text) };
}

export async function gmailRoute(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/auth/google' && request.method === 'GET') {
    if (!await appSession(request, env)) return redirect('/workspace?auth=signin');
    if (!configured(env) || url.origin !== new URL(env.GOOGLE_REDIRECT_URI).origin) return redirect('/workspace?auth=setup');
    const state = random(), verifier = random(), stateHash = await sha(state);
    await env.DB.batch([
      statement(env.DB, 'DELETE FROM gmail_oauth_flows WHERE expires_at<=?', Date.now()),
      statement(env.DB, 'INSERT INTO gmail_oauth_flows VALUES (?,?,?)', stateHash, await seal(env, verifier, 'flow:' + stateHash), Date.now() + 600000)
    ]);
    const params = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: env.GOOGLE_REDIRECT_URI,
      response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state,
      code_challenge: await sha(verifier), code_challenge_method: 'S256' });
    return redirect('https://accounts.google.com/o/oauth2/v2/auth?' + params, [cookie(FLOW, state, 600)]);
  }
  if (path === '/auth/google/callback' && request.method === 'GET') {
    const clear = cookie(FLOW, '', 0);
    try {
      const registered = await appSession(request, env);
      if (!registered) throw new Error();
      const state = url.searchParams.get('state'), code = url.searchParams.get('code');
      if (!configured(env) || url.origin !== new URL(env.GOOGLE_REDIRECT_URI).origin || !state || state !== getCookie(request, FLOW) || !code) throw new Error();
      const stateHash = await sha(state);
      const flow = await one(env.DB, 'DELETE FROM gmail_oauth_flows WHERE state_hash=? AND expires_at>? RETURNING verifier_cipher', stateHash, Date.now());
      if (!flow) throw new Error();
      const verifier = await open(env, flow.verifier_cipher, 'flow:' + stateHash);
      const credentials = await token(env, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: env.GOOGLE_REDIRECT_URI });
      const profile = await gmail(credentials.access_token, 'profile');
      const email = String(profile.emailAddress || '').toLowerCase();
      if (!email) throw new Error();
      const linked = await one(env.DB, 'SELECT registered_email FROM gmail_links WHERE gmail_email=? OR registered_email=?', email, registered);
      if (linked && linked.registered_email !== registered) return redirect('/workspace?auth=denied', [clear]);
      const current = await one(env.DB, 'SELECT gmail_email FROM gmail_links WHERE registered_email=?', registered);
      if (current && current.gmail_email !== email) return redirect('/workspace?auth=disconnect-first', [clear]);
      const previous = await one(env.DB, 'SELECT refresh_cipher FROM gmail_accounts WHERE email=?', email);
      const refresh = credentials.refresh_token ? await seal(env, credentials.refresh_token, 'refresh:' + email) : previous?.refresh_cipher;
      if (!refresh) throw new Error();
      const sid = random();
      await env.DB.batch([
        statement(env.DB, 'INSERT OR IGNORE INTO agents(id,email,created_at) VALUES (?,?,?)', email, email, Date.now()),
        statement(env.DB, `INSERT INTO gmail_accounts(email,refresh_cipher,next_sync_at) VALUES (?,?,0)
          ON CONFLICT(email) DO UPDATE SET refresh_cipher=excluded.refresh_cipher,next_sync_at=0,last_error=NULL,failures=0`, email, refresh),
        statement(env.DB, 'UPDATE gmail_accounts SET access_cipher=?,access_expires=? WHERE email=?',
          await seal(env, credentials.access_token, 'access:' + email), Date.now() + (Number(credentials.expires_in) || 3600) * 1000, email),
        statement(env.DB, 'INSERT OR IGNORE INTO gmail_links(registered_email,gmail_email) VALUES (?,?)', registered, email),
        statement(env.DB, 'INSERT INTO gmail_sessions VALUES (?,?,?)', await sha(sid), email, Date.now() + 7 * DAY),
        statement(env.DB, 'UPDATE gmail_accounts SET manual_requested_at=? WHERE email=?', Date.now(), email)
      ]);
      if (ctx) ctx.waitUntil(advanceManualSync(env, email));
      return redirect('/workspace?auth=connected', [clear, cookie(COOKIE, sid, 7 * 86400)]);
    } catch { return redirect('/workspace?auth=failed', [clear]); }
  }
  if (!path.startsWith('/api/gmail/')) return null;
  const email = await session(request, env);
  if (!email) return reply({ error: 'Connect an approved Gmail account first.' }, 401);
  if (request.method === 'POST' && (request.headers.get('Origin') !== url.origin || request.headers.get('X-Requested-With') !== 'LICPortfolio')) {
    return reply({ error: 'Invalid request origin.' }, 403);
  }
  if (path === '/api/gmail/status' && request.method === 'GET') {
    const account = await one(env.DB, 'SELECT last_sync_at,last_error,scan_started,manual_requested_at,lease_until FROM gmail_accounts WHERE email=?', email);
    const count = await one(env.DB, 'SELECT COUNT(*) AS n FROM gmail_jobs WHERE email=?', email);
    const imported = await one(env.DB, 'SELECT COUNT(*) AS n FROM gmail_reports WHERE email=?', email);
    const imports = await one(env.DB, `SELECT COUNT(CASE WHEN state='pending' THEN 1 END) AS pending,
      COUNT(CASE WHEN state='unrecognized' THEN 1 END) AS unrecognized FROM portfolio_imports WHERE agent_id=?`, email);
    return reply({ account: email, lastSync: account?.last_sync_at, error: account?.last_error, pending: count?.n || 0,
      scanning: Boolean(account?.scan_started), syncing: Boolean(account?.manual_requested_at),
      running: (account?.lease_until || 0) > Date.now(), imported: imported?.n || 0, portfolioPending: imports?.pending || 0,
      unrecognized: imports?.unrecognized || 0 });
  }
  if (path === '/api/gmail/sync' && request.method === 'POST') {
    const now = Date.now();
    // Preserve retry backoff and avoid starting duplicate work while a request is pending.
    await statement(env.DB, `UPDATE gmail_accounts SET manual_requested_at=?,
      next_sync_at=CASE WHEN failures=0 AND lease_until<=? THEN 0 ELSE next_sync_at END
      WHERE email=? AND manual_requested_at IS NULL`, now, now, email).run();
    if (ctx) ctx.waitUntil(advanceManualSync(env, email));
    return reply({ queued: true });
  }
  if (path === '/api/gmail/reports' && request.method === 'GET') {
    const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0));
    const policy = url.searchParams.get('policy');
    const status = url.searchParams.get('status');
    if (status && status !== 'unrecognized') return reply({ error: 'Invalid report status.' }, 400);
    if (policy && !/^\d{9,10}$/.test(policy)) return reply({ error: 'Enter a 9 or 10 digit policy number.' }, 400);
    const filter = (policy ? ' AND r.message_id IN (SELECT message_id FROM gmail_report_policies WHERE email=? AND policy_hash=?)' : '')
      + (status === 'unrecognized' ? " AND p.state='unrecognized'" : '');
    const args = policy ? [email, email, await policyHash(await policyKey(env), email, policy), Math.floor(offset)] : [email, Math.floor(offset)];
    const rows = await many(env.DB, `SELECT r.message_id,r.report_type,r.received_at,r.summary_cipher,p.state AS import_state,
      EXISTS(SELECT 1 FROM gmail_jobs j WHERE j.email=r.email AND j.message_id=r.message_id) AS queued,
      EXISTS(SELECT 1 FROM processing_errors e WHERE e.agent_id=r.email AND e.message_id=r.message_id) AS import_error
      FROM gmail_reports r LEFT JOIN portfolio_imports p ON p.agent_id=r.email AND p.message_id=r.message_id WHERE r.email=?` +
      filter + ' ORDER BY r.received_at DESC,r.message_id LIMIT 51 OFFSET ?', ...args);
    const reports = await Promise.all(rows.slice(0, 50).map(async r => ({
      message_id: r.message_id, report_type: r.report_type, received_at: r.received_at, importStatus: reportImportStatus(r),
      ...JSON.parse(await open(env, r.summary_cipher, 'summary:' + email + ':' + r.message_id))
    })));
    return reply({ reports, more: rows.length > 50 });
  }
  const match = path.match(/^\/api\/gmail\/reports\/([a-zA-Z0-9_-]{1,100})$/);
  if (match && request.method === 'GET') {
    const row = await one(env.DB, 'SELECT * FROM gmail_reports WHERE email=? AND message_id=?', email, match[1]);
    if (!row) return reply({ error: 'Report not found.' }, 404);
    return reply({ ...JSON.parse(await open(env, row.report_cipher, 'report:' + email + ':' + match[1])), id: match[1], reviewed: Boolean(row.reviewed) });
  }
  if (match && request.method === 'POST') {
    const result = await statement(env.DB, 'UPDATE gmail_reports SET reviewed=1 WHERE email=? AND message_id=?', email, match[1]).run();
    return reply({ reviewed: true }, result.meta?.changes === 0 ? 404 : 200);
  }
  if (path === '/api/gmail/disconnect' && request.method === 'POST') {
    const account = await one(env.DB, 'SELECT refresh_cipher FROM gmail_accounts WHERE email=?', email);
    // Remove local data and sessions even if Google revocation is unavailable.
    await env.DB.batch([
      statement(env.DB, 'DELETE FROM agents WHERE id=?', email),
      statement(env.DB, 'DELETE FROM gmail_accounts WHERE email=?', email)
    ]);
    if (account) {
      try {
        const refresh = await open(env, account.refresh_cipher, 'refresh:' + email);
        await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: refresh }), signal: AbortSignal.timeout(10000) });
      } catch { /* Local deletion is complete. */ }
    }
    const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    headers.append('Set-Cookie', cookie(COOKIE, '', 0));
    return new Response(JSON.stringify({ disconnected: true }), { headers });
  }
  return reply({ error: 'Not found.' }, 404);
}
export async function gmailState(request, env) {
  const email = await session(request, env);
  const registered = await appSession(request, env);
  const profile = await agentProfile(env, registered);
  if (!email) return { cloud: true, signedIn: Boolean(registered), registered, agentProfile: profile, configured: configured(env), connected: false, account: null, mode: 'cloud', rows: [] };
  const account = await one(env.DB, 'SELECT last_sync_at,last_error FROM gmail_accounts WHERE email=?', email);
  return { cloud: true, signedIn: true, registered, agentProfile: profile, configured: true, connected: true, account: email, mode: 'cloud', rows: [],
    lastSync: account?.last_sync_at ? new Date(account.last_sync_at).toISOString() : null, error: account?.last_error || null };
}

// A request survives Worker restarts and is advanced by the cron trigger until drained.
export async function advanceManualSync(env, email, now = Date.now()) {
  const account = await one(env.DB, `SELECT manual_requested_at FROM gmail_accounts
    WHERE email=? AND manual_requested_at IS NOT NULL AND next_sync_at<=? AND lease_until<=?`, email, now, now);
  if (!account) return;
  const result = await runGmailTick(env, now, email);
  if (!result.synced) return;
  await statement(env.DB, `UPDATE gmail_accounts SET manual_requested_at=NULL WHERE email=? AND manual_requested_at=?
    AND scan_started IS NULL AND NOT EXISTS (SELECT 1 FROM gmail_jobs WHERE email=?)`,
    email, account.manual_requested_at, email).run();
}

async function syncHistory(env, access, account, email) {
  const params = new URLSearchParams({ startHistoryId: account.history_id, maxResults: '50' });
  for (const type of ['messageAdded', 'labelAdded', 'labelRemoved']) params.append('historyTypes', type);
  if (account.history_page) params.set('pageToken', account.history_page);
  let page;
  try { page = await gmail(access, 'history?' + params); }
  catch (error) {
    if (error.status !== 404 && !(error.status === 400 && account.history_page)) throw error;
    // An expired history cursor requires a fresh sender-only scan.
    await statement(env.DB, 'UPDATE gmail_accounts SET history_id=NULL,history_page=NULL,watermark=NULL,scan_token=NULL,scan_started=NULL,scan_after=NULL WHERE email=?', email).run();
    return false;
  }
  const ids = new Set();
  for (const event of page.history || []) {
    for (const kind of ['messagesAdded', 'labelsAdded', 'labelsRemoved']) {
      for (const item of event[kind] || []) if (item.message?.id) ids.add(item.message.id);
    }
  }
  const values = [...ids], ops = [];
  for (let i = 0; i < values.length; i += 70) {
    const group = values.slice(i, i + 70);
    // History contains unrelated IDs. Queue only reports already owned by this agent.
    ops.push(statement(env.DB, `INSERT INTO gmail_jobs(email,message_id,next_at,reprocess)
      SELECT email,message_id,0,1 FROM gmail_reports WHERE email=? AND message_id IN (${group.map(() => '?').join(',')})
      ON CONFLICT(email,message_id) DO UPDATE SET reprocess=1,next_at=0`, email, ...group));
  }
  ops.push(statement(env.DB, 'UPDATE gmail_accounts SET history_id=?,history_page=? WHERE email=?',
    page.nextPageToken ? account.history_id : String(page.historyId || account.history_id), page.nextPageToken || null, email));
  await env.DB.batch(ops);
  return true;
}

export async function runGmailTick(env, now = Date.now(), target = null) {
  if (!configured(env)) return { skipped: 'not configured' };
  const links = (await statement(env.DB, 'SELECT gmail_email FROM gmail_links').all()).results || [];
  const approved = links.map(r => r.gmail_email).filter(email => !target || email === target);
  if (!approved.length) return { skipped: 'not approved' };
  const candidates = await many(env.DB, 'SELECT email FROM gmail_accounts WHERE next_sync_at<=? AND lease_until<=? AND email IN (' +
    approved.map(() => '?').join(',') + ') ORDER BY next_sync_at LIMIT 1', now, now, ...approved);
  const email = candidates[0]?.email;
  if (!email) return { skipped: 'no due accounts' };
  const owner = random();
  const account = await one(env.DB, `UPDATE gmail_accounts SET lease_until=?,lease_owner=?
    WHERE email=? AND lease_until<=? RETURNING *`, now + 600000, owner, email, now);
  if (!account) return { skipped: 'locked' };
  const runId = crypto.randomUUID();
  let outcome = 'success', errorCode = null, imported = 0;
  try {
    await statement(env.DB, 'INSERT INTO sync_runs(id,agent_id,started_at,outcome) VALUES (?,?,?,?)', runId, email, now, 'running').run();
    await statement(env.DB, 'DELETE FROM sync_runs WHERE agent_id=? AND started_at<?', email, now - 90 * DAY).run();
    let access;
    if (account.access_cipher && account.access_expires > now + 60000) {
      access = await open(env, account.access_cipher, 'access:' + email);
    } else {
      const refresh = await open(env, account.refresh_cipher, 'refresh:' + email);
      const credentials = await token(env, { grant_type: 'refresh_token', refresh_token: refresh });
      access = credentials.access_token;
      if (access) await statement(env.DB, 'UPDATE gmail_accounts SET access_cipher=?,access_expires=? WHERE email=? AND lease_owner=?',
        await seal(env, access, 'access:' + email), now + (Number(credentials.expires_in) || 3600) * 1000, email, owner).run();
    }
    if (!access) throw new Error('Google authorization expired. Reconnect Gmail.');
    if (account.history_id && account.watermark && !account.scan_started) {
      if (!await syncHistory(env, access, account, email)) {
        account.history_id = null; account.watermark = null; account.history_page = null;
      }
    }
    if (!account.history_id && !account.scan_started) {
      const profile = await gmail(access, 'profile');
      if (profile.historyId) {
        await statement(env.DB, 'UPDATE gmail_accounts SET history_id=?,history_page=NULL WHERE email=? AND lease_owner=?',
          String(profile.historyId), email, owner).run();
      }
    }
    const started = account.scan_started || now;
    const after = account.scan_started ? account.scan_after : account.watermark ? Math.max(0, Math.floor((account.watermark - 7 * DAY) / 1000)) : null;
    const params = new URLSearchParams({ q: 'from:' + LIC_SENDER +
      (after ? ' after:' + after : ''), maxResults: '50' });
    if (account.scan_token) params.set('pageToken', account.scan_token);
    let page;
    try { page = await gmail(access, 'messages?' + params); }
    catch (e) {
      if (account.scan_token && e.status === 400) {
        await statement(env.DB, 'UPDATE gmail_accounts SET scan_token=NULL,scan_started=NULL,scan_after=NULL WHERE email=?', email).run();
      }
      throw e;
    }
    const ops = (page.messages || []).map(m => statement(env.DB, `INSERT OR IGNORE INTO gmail_jobs(email,message_id)
      SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM gmail_reports WHERE email=? AND message_id=?)`, email, m.id, email, m.id));
    ops.push(statement(env.DB, `UPDATE gmail_accounts SET scan_token=?,scan_after=?,scan_started=?,
      watermark=CASE WHEN ? IS NULL THEN ? ELSE watermark END WHERE email=? AND lease_owner=?`,
      page.nextPageToken || null, page.nextPageToken ? after : null, page.nextPageToken ? started : null,
      page.nextPageToken || null, started, email, owner));
    await env.DB.batch(ops);
    const job = await one(env.DB, 'SELECT * FROM gmail_jobs WHERE email=? AND next_at<=? ORDER BY reprocess DESC,next_at,message_id LIMIT 1', email, now);
    if (env.GMAIL_QUEUE) await dispatchGmailJobs(env, email, now);
    else if (job) imported += await processGmailJob(env, email, job, access, now);
    await statement(env.DB, `UPDATE gmail_accounts SET last_sync_at=?,last_error=NULL,failures=0,next_sync_at=?
      WHERE email=? AND lease_owner=?`, now, now + (page.nextPageToken ? 60000 : 300000), email, owner).run();
    return { synced: true };
  } catch (e) {
    outcome = 'error'; errorCode = e.status === 429 || e.status === 403 ? 'GMAIL_RATE_OR_ACCESS' : 'SYNC_FAILED';
    if (e.status === 401) await statement(env.DB, 'UPDATE gmail_accounts SET access_expires=0 WHERE email=? AND lease_owner=?', email, owner).run();
    const safe = /Google authorization expired|Gmail request failed|A report could not be imported/.test(e.message) ? e.message : 'Gmail sync failed. Retry or reconnect.';
    await statement(env.DB, `UPDATE gmail_accounts SET last_error=?,failures=failures+1,next_sync_at=?
      WHERE email=? AND lease_owner=?`, safe, now + Math.min(DAY, Math.max(Number.isFinite(e.retryMs) ? e.retryMs : 0, 900000 * 2 ** Math.min(account.failures, 6))), email, owner).run();
    return { error: safe };
  } finally {
    try {
      await statement(env.DB, 'UPDATE sync_runs SET finished_at=?,outcome=?,imported=?,error_code=? WHERE id=?',
        Date.now(), outcome, imported, errorCode, runId).run();
    } finally {
      await statement(env.DB, 'UPDATE gmail_accounts SET lease_until=0,lease_owner=NULL WHERE email=? AND lease_owner=?', email, owner).run();
    }
  }
}

async function processGmailJob(env, email, job, access, now) {
  if (!job) return 0;
  try {
        const settings = await one(env.DB, 'SELECT ocr_enabled,contact_enabled FROM agents WHERE id=?', email);
        if (!settings) throw new Error('Agent unavailable.');
        const report = await extractReport(access, job.message_id, env, email, settings);
        const changes = [];
        if (report && job.reprocess) changes.push(statement(env.DB, `INSERT INTO gmail_report_revisions
          (email,message_id,revision_id,saved_at,report_cipher,summary_cipher)
          SELECT email,message_id,?,?,report_cipher,summary_cipher FROM gmail_reports WHERE email=? AND message_id=?`,
          crypto.randomUUID(), now, email, job.message_id));
        if (report) changes.push(statement(env.DB, `INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher)
          VALUES (?,?,?,?,?,?) ON CONFLICT(email,message_id) DO UPDATE SET
          report_type=excluded.report_type,report_cipher=excluded.report_cipher,summary_cipher=excluded.summary_cipher`, email, job.message_id, report.type, report.receivedAt,
          await seal(env, JSON.stringify(report), 'report:' + email + ':' + job.message_id),
          await seal(env, JSON.stringify({ subject: report.subject, policies: report.hints.policies }), 'summary:' + email + ':' + job.message_id)));
        if (report?.hints.policies.length) {
          const searchKey = await policyKey(env);
          const hashes = await Promise.all(report.hints.policies.map(p => policyHash(searchKey, email, p)));
          changes.push(statement(env.DB, `INSERT OR IGNORE INTO gmail_report_policies(email,message_id,policy_hash)
            SELECT ?,?,value FROM json_each(?)`, email, job.message_id, JSON.stringify(hashes)));
        }
        if (report) {
          for (const doc of report.documents.filter(d => d.hash && d.text)) {
            changes.push(statement(env.DB, `INSERT INTO portfolio_attachments(agent_id,content_hash,text_cipher) VALUES (?,?,?)
              ON CONFLICT(agent_id,content_hash) DO UPDATE SET text_cipher=excluded.text_cipher`,
              email, doc.hash, await seal(env, JSON.stringify({ text: doc.text, rows: doc.rows || [], layouts: doc.layouts || [], layoutVersion: 5, warning: doc.warning }), 'attachment:' + email + ':' + doc.hash)));
          }
          changes.push(queuePortfolioImport(env.DB, email, job.message_id));
        }
        changes.push(statement(env.DB, 'DELETE FROM gmail_jobs WHERE email=? AND message_id=?', email, job.message_id));
        changes.push(statement(env.DB, 'DELETE FROM processing_errors WHERE agent_id=? AND message_id=?', email, job.message_id));
        await env.DB.batch(changes);
        if (report && !env.GMAIL_QUEUE) {
          try { await advancePortfolioImports(env, email, 3); }
          catch { console.error('Portfolio import will be retried.'); }
        }
        return report ? 1 : 0;
  } catch (e) {
        if (e.status === 404) await statement(env.DB, 'DELETE FROM gmail_jobs WHERE email=? AND message_id=?', email, job.message_id).run();
        else {
          if (e.status === 401) await statement(env.DB, 'UPDATE gmail_accounts SET access_expires=0 WHERE email=?', email).run();
          await statement(env.DB, `INSERT INTO processing_errors(agent_id,message_id,code,attempts,updated_at) VALUES (?,?,?,?,?)
            ON CONFLICT(agent_id,message_id) DO UPDATE SET attempts=excluded.attempts,updated_at=excluded.updated_at`,
            email, job.message_id, 'IMPORT_FAILED', job.attempts + 1, now).run();
          await statement(env.DB, 'UPDATE gmail_jobs SET attempts=attempts+1,next_at=? WHERE email=? AND message_id=?',
            now + Math.min(DAY, 900000 * 2 ** Math.min(job.attempts, 6)), email, job.message_id).run();
          const failure = new Error('A report could not be imported. It will be retried.');
          failure.status = e.status;
          failure.retryMs = e.retryMs;
          throw failure;
        }
  }

  return 0;
}

// Queue messages contain opaque identifiers only. D1 remains the source of truth.
export async function dispatchGmailJobs(env, target = null, now = Date.now()) {
  if (!env.GMAIL_QUEUE || !await queueDispatchReady(env, now)) return;
  await statement(env.DB, `UPDATE gmail_jobs SET dispatch_id=lower(hex(randomblob(16)))
    WHERE dispatch_id IS NULL AND (? IS NULL OR email=?)`, target, target).run();
  const jobs = await many(env.DB, `SELECT dispatch_id FROM gmail_jobs WHERE next_at<=? AND lease_until<=?
    AND dispatched_at<? AND email IN (SELECT gmail_email FROM gmail_links) AND (? IS NULL OR email=?)
    ORDER BY reprocess DESC,next_at LIMIT 100`, now, now, now - 600000, target, target);
  if (!jobs.length) return;
  const ids = jobs.map(j => j.dispatch_id);
  await statement(env.DB, `UPDATE gmail_jobs SET dispatched_at=? WHERE dispatch_id IN (SELECT value FROM json_each(?))`,
    now, JSON.stringify(ids)).run();
  try {
    if (!await sendQueueMessages(env, ids.map(id => ({ body: { kind: 'gmail', id } })), now))
      await statement(env.DB, 'UPDATE gmail_jobs SET dispatched_at=0 WHERE dispatch_id IN (SELECT value FROM json_each(?))', JSON.stringify(ids)).run();
  }
  catch (e) {
    await statement(env.DB, 'UPDATE gmail_jobs SET dispatched_at=0 WHERE dispatch_id IN (SELECT value FROM json_each(?))', JSON.stringify(ids)).run();
    throw e;
  }
}

export async function consumeGmailJob(env, id) {
  if (!/^[a-f0-9]{32}$/.test(id || '')) return;
  const now = Date.now();
  const job = await one(env.DB, `UPDATE gmail_jobs SET lease_until=? WHERE dispatch_id=? AND lease_until<=?
    AND next_at<=? AND email IN (SELECT gmail_email FROM gmail_links) RETURNING *`, now + 300000, id, now, now);
  if (!job) return;
  try {
    const account = await one(env.DB, 'SELECT * FROM gmail_accounts WHERE email=?', job.email);
    if (!account) return;
    let access;
    if (account.access_cipher && account.access_expires > now + 60000) access = await open(env, account.access_cipher, 'access:' + job.email);
    else {
      const refresh = await open(env, account.refresh_cipher, 'refresh:' + job.email);
      const credentials = await token(env, { grant_type: 'refresh_token', refresh_token: refresh });
      access = credentials.access_token;
      if (!access) throw new Error('Google authorization expired.');
      await statement(env.DB, 'UPDATE gmail_accounts SET access_cipher=?,access_expires=? WHERE email=?',
        await seal(env, access, 'access:' + job.email), now + (Number(credentials.expires_in) || 3600) * 1000, job.email).run();
    }
    await processGmailJob(env, job.email, job, access, now);
  } catch {
    // Failed imports already record backoff. Token failures also need a retry delay.
    await statement(env.DB, `UPDATE gmail_jobs SET next_at=CASE WHEN next_at<=? THEN ? ELSE next_at END,
      dispatched_at=0,lease_until=0 WHERE dispatch_id=?`, now, now + 900000, id).run();
  } finally {
    await statement(env.DB, 'UPDATE gmail_jobs SET lease_until=0 WHERE dispatch_id=?', id).run();
  }
}
