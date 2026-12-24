import { seal, open, indexKey, indexHash } from './vault.js';

const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const one = (db, sql, ...args) => stmt(db, sql, ...args).first();
const all = async (db, sql, ...args) => (await stmt(db, sql, ...args).all()).results || [];
const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const text = (value, max = 160) => String(value ?? '').trim().slice(0, max);
const labels = [
  ['clientId', '(?:client|customer)\\s*(?:id|code)'],
  ['clientName', '(?:client|customer|policyholder|life assured)\\s*name'],
  ['policyNumber', 'policy\\s*(?:number|no\\.?|id)'],
  ['planName', '(?:policy|plan|product)\\s*name'],
  ['premiumAmount', '(?:premium\\s*amount|annualized premium|premium)'],
  ['frequency', '(?:premium\\s*(?:payment\\s*)?(?:frequency|mode)|payment\\s*frequency)'],
  ['commencementDate', '(?:policy\\s*)?commencement\\s*date'],
  ['maturityDate', 'maturity\\s*date'],
  ['dueDate', '(?:premium\\s*)?due\\s*date'],
  ['sumAssured', 'sum\\s*assured'],
  ['status', 'policy\\s*status'],
  ['email', '(?:contact\\s*)?email(?:\\s*address)?'],
  ['phone', '(?:contact\\s*)?(?:phone|mobile)(?:\\s*number)?']
];
const labelPattern = new RegExp('\\b(' + labels.map(([key, pattern]) => '(?<' + key + '>' + pattern + ')').join('|') + ')\\s*[:=]\\s*', 'gi');

// Only explicit labels produce drafts. Unlabelled tables remain available for manual review.
export function labelledDrafts(raw, includeContact = false) {
  const source = String(raw || '').slice(0, 200000);
  const matches = [...source.matchAll(labelPattern)];
  const result = [];
  let fields = {};
  const finish = () => {
    if (/^[A-Z0-9/-]{6,30}$/i.test(fields.policyNumber || '') && /\d/.test(fields.policyNumber)) result.push(fields);
  };
  for (let i = 0; i < matches.length && result.length < 100; i++) {
    const match = matches[i], key = Object.keys(match.groups).find(k => match.groups[k] !== undefined);
    if (key === 'policyNumber' && fields.policyNumber) { finish(); fields = {}; }
    const end = matches[i + 1]?.index ?? source.length;
    const value = text(source.slice(match.index + match[0].length, end).split(/[\r\n;\t]/)[0], 160);
    if (value && (includeContact || !['email', 'phone'].includes(key))) fields[key] = value;
  }
  finish();
  return result.slice(0, 100);
}
function dateValue(value) {
  const s = text(value, 40);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const d = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
    if (d) m = [d[0], d[3], d[2], d[1]];
  }
  if (!m) return '';
  const iso = m[1] + '-' + m[2] + '-' + m[3];
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : '';
}
function amount(value) {
  const s = text(value, 40).replace(/^(?:₹|Rs\.?|INR)\s*/i, '').replaceAll(',', '');
  return /^\d{1,12}(?:\.\d{1,2})?$/.test(s) ? s : '';
}
function cleanFields(input, contact) {
  const f = {};
  for (const k of ['clientId', 'clientName', 'policyNumber', 'planName', 'frequency', 'status']) f[k] = text(input?.[k], 100);
  f.policyNumber = f.policyNumber.toUpperCase();
  for (const k of ['commencementDate', 'maturityDate', 'dueDate']) f[k] = dateValue(input?.[k]);
  for (const k of ['premiumAmount', 'sumAssured']) f[k] = amount(input?.[k]);
  if (contact) for (const k of ['email', 'phone']) f[k] = text(input?.[k], 100);
  return f;
}
function tokens(value) {
  return [...new Set(text(value, 200).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].slice(0, 20);
}
async function searchStatements(db, key, agent, clientId, fields, policies) {
  const names = tokens(fields.clientName).flatMap(w => [
    w, ...Array.from({ length: Math.max(0, Math.min(w.length, 30) - 1) }, (_, i) => w.slice(0, i + 2))
  ]);
  const words = [...new Set([...names, ...[fields.clientId, ...policies].flatMap(tokens)])];
  const hashes = await Promise.all(words.map(w => indexHash(key, agent, 'word:' + w)));
  return [
    stmt(db, 'DELETE FROM portfolio_search WHERE agent_id=? AND client_id=?', agent, clientId),
    stmt(db, 'INSERT OR IGNORE INTO portfolio_search(agent_id,client_id,token_hash) SELECT ?,?,value FROM json_each(?)',
      agent, clientId, JSON.stringify(hashes))
  ];
}
export async function draftStatements(env, agent, messageId, report, contact) {
  const key = await indexKey(env), rows = [], seen = new Set();
  for (const document of [...(report.documents || []), { text: report.body || '' }]) {
    for (const fields of labelledDrafts(document.text, contact)) {
      const policy = fields.policyNumber.toUpperCase();
      if (seen.has(policy)) continue;
      seen.add(policy);
      const id = await indexHash(key, agent, 'draft:' + messageId + ':' + policy);
      rows.push({ id, cipher: await seal(env, JSON.stringify(fields), 'draft:' + agent + ':' + id) });
      if (seen.size >= 100) break;
    }
    if (seen.size >= 100) break;
  }
  return rows.length ? [stmt(env.DB, `INSERT OR IGNORE INTO portfolio_drafts(agent_id,id,message_id,data_cipher,created_at)
    SELECT ?,json_extract(value,'$.id'),?,json_extract(value,'$.cipher'),? FROM json_each(?)`,
    agent, messageId, Date.now(), JSON.stringify(rows))] : [];
}
async function clientDetail(env, agent, id) {
  const row = await one(env.DB, 'SELECT * FROM clients WHERE agent_id=? AND id=?', agent, id);
  if (!row) return null;
  const profile = JSON.parse(await open(env, row.profile_cipher, 'client:' + agent + ':' + id));
  const rows = await all(env.DB, 'SELECT * FROM client_policies WHERE agent_id=? AND client_id=? ORDER BY updated_at DESC', agent, id);
  const policies = await Promise.all(rows.map(async p => ({ id: p.id, ...JSON.parse(await open(env, p.data_cipher, 'policy:' + agent + ':' + p.id)) })));
  return { id, ...profile, policies };
}
async function confirmDraft(env, agent, draft, input, contact) {
  for (const k of ['commencementDate', 'maturityDate', 'dueDate']) {
    if (text(input?.[k]) && !dateValue(input[k])) return reply({ error: 'Use a valid date for ' + k + '.' }, 400);
  }
  for (const k of ['premiumAmount', 'sumAssured']) {
    if (text(input?.[k]) && !amount(input[k])) return reply({ error: 'Use a valid amount for ' + k + '.' }, 400);
  }
  const f = cleanFields(input, contact);
  if (!f.clientName || !/^[A-Z0-9/-]{6,30}$/i.test(f.policyNumber) || !/\d/.test(f.policyNumber)) {
    return reply({ error: 'Client name and a valid policy number are required.' }, 400);
  }
  const key = await indexKey(env);
  const policyHash = await indexHash(key, agent, 'policy:' + f.policyNumber);
  const existingPolicy = await one(env.DB, 'SELECT * FROM client_policies WHERE agent_id=? AND policy_hash=?', agent, policyHash);
  const identity = await indexHash(key, agent, f.clientId ? 'client:' + f.clientId.toLowerCase() : 'policy-client:' + f.policyNumber);
  const identified = await one(env.DB, 'SELECT * FROM clients WHERE agent_id=? AND identity_hash=?', agent, identity);
  const linkId = text(input?.existingClientId, 36);
  const linked = linkId ? await one(env.DB, 'SELECT * FROM clients WHERE agent_id=? AND id=?', agent, linkId) : null;
  if (linkId && !linked) return reply({ error: 'The selected client was not found.' }, 404);
  if (linked && ((existingPolicy && existingPolicy.client_id !== linked.id) || (identified && identified.id !== linked.id))) {
    return reply({ error: 'The selected client conflicts with the policy or client ID.' }, 409);
  }
  if (existingPolicy && identified && existingPolicy.client_id !== identified.id) return reply({ error: 'This policy belongs to a different client. Review the identifiers.' }, 409);
  const clientId = existingPolicy?.client_id || identified?.id || linked?.id || crypto.randomUUID();
  const oldClient = await one(env.DB, 'SELECT * FROM clients WHERE agent_id=? AND id=?', agent, clientId);
  const oldProfile = oldClient ? JSON.parse(await open(env, oldClient.profile_cipher, 'client:' + agent + ':' + clientId)) : {};
  if (oldProfile.clientId && f.clientId && oldProfile.clientId.toLowerCase() !== f.clientId.toLowerCase()) {
    return reply({ error: 'The client ID conflicts with the existing policy owner.' }, 409);
  }
  const profile = { ...oldProfile, clientName: f.clientName };
  for (const k of ['clientId', 'email', 'phone']) if (f[k]) profile[k] = f[k];
  const policyId = existingPolicy?.id || crypto.randomUUID();
  const oldPolicy = existingPolicy ? JSON.parse(await open(env, existingPolicy.data_cipher, 'policy:' + agent + ':' + policyId)) : {};
  const policy = { ...oldPolicy };
  for (const k of ['policyNumber', 'planName', 'premiumAmount', 'frequency', 'commencementDate', 'maturityDate', 'dueDate', 'sumAssured', 'status']) if (f[k]) policy[k] = f[k];
  policy.sourceMessageId = draft.message_id;
  policy.confirmedAt = new Date().toISOString();
  const now = Date.now();
  const allPolicies = await all(env.DB, 'SELECT id,data_cipher FROM client_policies WHERE agent_id=? AND client_id=?', agent, clientId);
  const numbers = await Promise.all(allPolicies.filter(p => p.id !== policyId).map(async p =>
    JSON.parse(await open(env, p.data_cipher, 'policy:' + agent + ':' + p.id)).policyNumber));
  numbers.push(f.policyNumber);
  const ops = [
    stmt(env.DB, `INSERT INTO clients(agent_id,id,identity_hash,profile_cipher,updated_at) VALUES (?,?,?,?,?)
      ON CONFLICT(agent_id,id) DO UPDATE SET identity_hash=excluded.identity_hash,profile_cipher=excluded.profile_cipher,updated_at=excluded.updated_at`,
      agent, clientId, f.clientId ? identity : oldClient?.identity_hash || identity, await seal(env, JSON.stringify(profile), 'client:' + agent + ':' + clientId), now),
    stmt(env.DB, `INSERT INTO client_policies(agent_id,id,client_id,policy_hash,data_cipher,due_date,updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(agent_id,id) DO UPDATE SET data_cipher=excluded.data_cipher,due_date=excluded.due_date,updated_at=excluded.updated_at`,
      agent, policyId, clientId, policyHash, await seal(env, JSON.stringify(policy), 'policy:' + agent + ':' + policyId), policy.dueDate || null, now),
    ...await searchStatements(env.DB, key, agent, clientId, profile, numbers),
    stmt(env.DB, "UPDATE portfolio_drafts SET state='accepted' WHERE agent_id=? AND id=? AND state='pending'", agent, draft.id)
  ];
  await env.DB.batch(ops);
  return reply({ clientId, policyId });
}
async function body(request) {
  if (Number(request.headers.get('content-length') || 0) > 10000) throw new Error();
  const raw = await request.text();
  if (raw.length > 10000) throw new Error();
  return JSON.parse(raw);
}
export async function portfolioRoute(request, env, agent) {
  const url = new URL(request.url), path = url.pathname;
  if (!agent || !await one(env.DB, 'SELECT id FROM agents WHERE id=?', agent)) return reply({ error: 'Sign in first.' }, 401);
  if (request.method === 'POST' && (request.headers.get('Origin') !== url.origin || request.headers.get('X-Requested-With') !== 'LICPortfolio')) return reply({ error: 'Invalid request origin.' }, 403);
  if (path === '/api/portfolio/summary' && request.method === 'GET') {
    const today = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const counts = await one(env.DB, `SELECT
      (SELECT COUNT(*) FROM clients WHERE agent_id=?) AS clients,
      (SELECT COUNT(*) FROM client_policies WHERE agent_id=?) AS policies,
      (SELECT COUNT(*) FROM client_policies WHERE agent_id=? AND due_date>=? AND due_date<=?) AS upcoming,
      (SELECT COUNT(*) FROM portfolio_drafts WHERE agent_id=? AND state='pending') AS drafts`, agent, agent, agent, today, end, agent);
    const rows = await all(env.DB, 'SELECT id,client_id,data_cipher,due_date FROM client_policies WHERE agent_id=? AND due_date>=? AND due_date<=? ORDER BY due_date LIMIT 50', agent, today, end);
    const upcoming = await Promise.all(rows.map(async p => ({ id: p.id, clientId: p.client_id, ...JSON.parse(await open(env, p.data_cipher, 'policy:' + agent + ':' + p.id)) })));
    return reply({ ...counts, dueWithin30Days: upcoming });
  }
  if (path === '/api/portfolio/clients' && request.method === 'GET') {
    const words = tokens(url.searchParams.get('q') || '');
    const offset = Math.max(0, Math.min(100000, Math.floor(Number(url.searchParams.get('offset')) || 0)));
    let rows;
    if (words.length) {
      const key = await indexKey(env);
      const hashes = await Promise.all(words.map(w => indexHash(key, agent, 'word:' + w)));
      rows = await all(env.DB, `SELECT client_id AS id FROM portfolio_search WHERE agent_id=?
        AND token_hash IN (${hashes.map(() => '?').join(',')}) GROUP BY client_id HAVING COUNT(DISTINCT token_hash)=?
        ORDER BY client_id LIMIT 51 OFFSET ?`, agent, ...hashes, hashes.length, offset);
    } else rows = await all(env.DB, 'SELECT id FROM clients WHERE agent_id=? ORDER BY updated_at DESC LIMIT 51 OFFSET ?', agent, offset);
    const clients = await Promise.all(rows.slice(0, 50).map(r => clientDetail(env, agent, r.id)));
    return reply({ clients, more: rows.length > 50 });
  }
  const clientMatch = path.match(/^\/api\/portfolio\/clients\/([a-f0-9-]{36})$/);
  if (clientMatch && request.method === 'GET') {
    const client = await clientDetail(env, agent, clientMatch[1]);
    return client ? reply(client) : reply({ error: 'Client not found.' }, 404);
  }
  if (path === '/api/portfolio/drafts' && request.method === 'GET') {
    const rows = await all(env.DB, "SELECT * FROM portfolio_drafts WHERE agent_id=? AND state='pending' ORDER BY created_at DESC LIMIT 100", agent);
    return reply({ drafts: await Promise.all(rows.map(async d => ({ id: d.id, messageId: d.message_id,
      fields: JSON.parse(await open(env, d.data_cipher, 'draft:' + agent + ':' + d.id)) }))) });
  }
  const manual = path.match(/^\/api\/portfolio\/drafts\/from-report\/([A-Za-z0-9_-]{1,100})$/);
  if (manual && request.method === 'POST') {
    const report = await one(env.DB, 'SELECT message_id FROM gmail_reports WHERE email=? AND message_id=?', agent, manual[1]);
    if (!report) return reply({ error: 'Report not found.' }, 404);
    const id = await indexHash(await indexKey(env), agent, 'manual:' + manual[1] + ':' + crypto.randomUUID());
    await stmt(env.DB, 'INSERT INTO portfolio_drafts(agent_id,id,message_id,data_cipher,created_at) VALUES (?,?,?,?,?)',
      agent, id, manual[1], await seal(env, '{}', 'draft:' + agent + ':' + id), Date.now()).run();
    return reply({ id });
  }
  const draftMatch = path.match(/^\/api\/portfolio\/drafts\/([A-Za-z0-9_-]{40,50})$/);
  if (draftMatch && request.method === 'POST') {
    const draft = await one(env.DB, "SELECT * FROM portfolio_drafts WHERE agent_id=? AND id=? AND state='pending'", agent, draftMatch[1]);
    if (!draft) return reply({ error: 'Draft not found or already reviewed.' }, 404);
    let input;
    try { input = await body(request); } catch { return reply({ error: 'Invalid request.' }, 400); }
    if (input.action === 'dismiss') {
      await stmt(env.DB, "UPDATE portfolio_drafts SET state='dismissed' WHERE agent_id=? AND id=?", agent, draft.id).run();
      return reply({ dismissed: true });
    }
    const settings = await one(env.DB, 'SELECT contact_enabled FROM agents WHERE id=?', agent);
    return confirmDraft(env, agent, draft, input.fields, Boolean(settings.contact_enabled));
  }
  if (path === '/api/portfolio/settings' && request.method === 'GET') {
    const row = await one(env.DB, 'SELECT ocr_enabled,contact_enabled FROM agents WHERE id=?', agent);
    return reply({ ocrEnabled: Boolean(row.ocr_enabled), contactEnabled: Boolean(row.contact_enabled), ocrAvailable: Boolean(env.OCR_SERVICE_URL && env.OCR_SERVICE_TOKEN) });
  }
  if (path === '/api/portfolio/settings' && request.method === 'POST') {
    let input;
    try { input = await body(request); } catch { return reply({ error: 'Invalid request.' }, 400); }
    if (input.ocrEnabled && !(env.OCR_SERVICE_URL && env.OCR_SERVICE_TOKEN)) return reply({ error: 'OCR service is not configured.' }, 400);
    await stmt(env.DB, 'UPDATE agents SET ocr_enabled=?,contact_enabled=? WHERE id=?', input.ocrEnabled ? 1 : 0, input.contactEnabled ? 1 : 0, agent).run();
    return reply({ saved: true });
  }
  if (path === '/api/portfolio/sync-history' && request.method === 'GET') {
    return reply({ runs: await all(env.DB, 'SELECT started_at,finished_at,outcome,imported,error_code FROM sync_runs WHERE agent_id=? ORDER BY started_at DESC LIMIT 30', agent),
      errors: await all(env.DB, 'SELECT code,attempts,updated_at FROM processing_errors WHERE agent_id=? ORDER BY updated_at DESC LIMIT 30', agent) });
  }
  return reply({ error: 'Not found.' }, 404);
}
