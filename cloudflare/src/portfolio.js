import { seal, open, indexKey, indexHash } from './vault.js';
import { activityFields, isClientActivity, clientActivityFields } from './report-tables.js';
import { scanCandidates } from './scan-parser.js';
import { indexedPaymentPage, paymentIndexPending } from './payment-index.js';
import { sendPaymentEmail } from './payment-email.js';
import { appSession, agentProfile } from './auth.js';
import { queueDispatchReady, sendQueueMessages } from './queue-dispatch.js';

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

// Explicit labels can also be imported automatically.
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
function monthValue(value) {
  const s = text(value, 20);
  if (/^\d{4}-(?:0[1-9]|1[0-2])$/.test(s)) return s;
  const m = s.match(/^(0?[1-9]|1[0-2])\/(\d{4})$/);
  return m ? m[2] + '-' + m[1].padStart(2, '0') : '';
}
function cleanFields(input, contact) {
  const f = {};
  for (const k of ['clientId', 'clientName', 'policyNumber', 'planName', 'frequency', 'status']) f[k] = text(input?.[k], 100);
  f.policyNumber = f.policyNumber.toUpperCase();
  for (const k of ['commencementDate', 'maturityDate', 'dueDate']) f[k] = dateValue(input?.[k]);
  for (const k of ['premiumAmount', 'sumAssured']) f[k] = amount(input?.[k]);
  f.dueMonth = monthValue(input?.dueMonth);
  f.previousDueMonth = monthValue(input?.previousDueMonth);
  for (const k of ['planTerm', 'frequency', 'flag']) if (text(input?.[k])) f[k] = text(input[k], 100);
  if (contact) for (const k of ['email', 'phone']) f[k] = text(input?.[k], 100);
  return f;
}
function tokens(value) {
  return [...new Set(text(value, 200).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].slice(0, 20);
}
export function policyPrefixWords(value) {
  return tokens(value).flatMap(w => Array.from({ length: Math.max(0, Math.min(w.length, 30) - 1) }, (_, i) => w.slice(0, i + 2)));
}
// Gradually extend the search index for policies created before prefix search.
export async function indexPolicyPrefixes(env, limit = 10) {
  const rows = await all(env.DB, 'SELECT agent_id,id,client_id,data_cipher FROM client_policies WHERE prefix_indexed=0 LIMIT ?', limit);
  if (!rows.length) return;
  const key = await indexKey(env);
  for (const row of rows) {
    const policy = JSON.parse(await open(env, row.data_cipher, 'policy:' + row.agent_id + ':' + row.id));
    const hashes = await Promise.all(policyPrefixWords(policy.policyNumber).map(w => indexHash(key, row.agent_id, 'word:' + w)));
    await env.DB.batch([
      stmt(env.DB, 'INSERT OR IGNORE INTO portfolio_search(agent_id,client_id,token_hash) SELECT ?,?,value FROM json_each(?)', row.agent_id, row.client_id, JSON.stringify(hashes)),
      stmt(env.DB, 'UPDATE client_policies SET prefix_indexed=1 WHERE agent_id=? AND id=?', row.agent_id, row.id)
    ]);
  }
}
async function searchStatements(db, key, agent, clientId, fields, policies) {
  const names = tokens(fields.clientName).flatMap(w => [
    w, ...Array.from({ length: Math.max(0, Math.min(w.length, 30) - 1) }, (_, i) => w.slice(0, i + 2))
  ]);
  const words = [...new Set([...names, ...[fields.clientId, ...policies].flatMap(tokens), ...policies.flatMap(policyPrefixWords)])];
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
export async function invalidatePortfolioCache(env, agent) {
  const redisUrl = String(env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
  if (!redisUrl || !env.UPSTASH_REDIS_REST_TOKEN) return;
  try {
    const owner = await indexHash(await indexKey(env), agent, 'redis-cache-owner');
    await fetch(redisUrl, {
      method: 'POST', signal: AbortSignal.timeout(1500),
      headers: { Authorization: 'Bearer ' + env.UPSTASH_REDIS_REST_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(['INCR', 'policymitra:portfolio:revision:v1:' + owner])
    });
  } catch { /* Cache invalidation must never interrupt a successful D1 write. */ }
}
async function clientDetail(env, agent, id) {
  const row = await one(env.DB, 'SELECT * FROM clients WHERE agent_id=? AND id=?', agent, id);
  if (!row) return null;
  const profile = JSON.parse(await open(env, row.profile_cipher, 'client:' + agent + ':' + id));
  const rows = await all(env.DB, 'SELECT * FROM client_policies WHERE agent_id=? AND client_id=? ORDER BY updated_at DESC', agent, id);
  const policies = await Promise.all(rows.map(async p => ({ id: p.id, ...JSON.parse(await open(env, p.data_cipher, 'policy:' + agent + ':' + p.id)) })));
  return { id, ...profile, policies };
}

async function entryPolicyHash(key, agent, data) {
  const policy = String(activityFields(data.fields || {}).policyNumber || '').trim().toUpperCase();
  return isClientActivity(data.fields || {}) ? indexHash(key, agent, 'policy:' + policy) : null;
}

// Older encrypted entries need their policy index built without exposing policy numbers.
export async function dispatchPortfolioLinks(env) {
  if (!env.GMAIL_QUEUE || !await queueDispatchReady(env) || !await one(env.DB, 'SELECT 1 AS n FROM portfolio_entries WHERE link_checked=0 LIMIT 1')) return;
  const now = Date.now();
  const claim = await one(env.DB, 'UPDATE portfolio_link_state SET heartbeat=? WHERE id=1 AND heartbeat<? RETURNING id', now, now - 300000);
  if (!claim) return;
  try {
    if (!await sendQueueMessages(env, [{ body: { kind: 'portfolio-links' } }]))
      await stmt(env.DB, 'UPDATE portfolio_link_state SET heartbeat=0 WHERE id=1 AND heartbeat=?', now).run();
  }
  catch (error) {
    await stmt(env.DB, 'UPDATE portfolio_link_state SET heartbeat=0 WHERE id=1 AND heartbeat=?', now).run();
    throw error;
  }
}

export async function consumePortfolioLinks(env) {
  const rows = await all(env.DB, 'SELECT agent_id,id,data_cipher FROM portfolio_entries WHERE link_checked=0 LIMIT 40');
  const key = await indexKey(env);
  const updates = await Promise.all(rows.map(async row => {
    let hash = null;
    try {
      const data = JSON.parse(await open(env, row.data_cipher, 'entry:' + row.agent_id + ':' + row.id));
      hash = await entryPolicyHash(key, row.agent_id, data);
    } catch { console.error('A portfolio entry could not be indexed.'); }
    return stmt(env.DB, 'UPDATE portfolio_entries SET policy_hash=?,link_checked=1 WHERE agent_id=? AND id=? AND link_checked=0',
      hash, row.agent_id, row.id);
  }));
  if (updates.length) await env.DB.batch(updates);
  if (updates.length) await Promise.all([...new Set(rows.map(row => row.agent_id))].map(agent => invalidatePortfolioCache(env, agent)));
  if (await one(env.DB, 'SELECT 1 AS n FROM portfolio_entries WHERE link_checked=0 LIMIT 1')) {
    await stmt(env.DB, 'UPDATE portfolio_link_state SET heartbeat=? WHERE id=1', Date.now()).run();
    if (!await sendQueueMessages(env, [{ body: { kind: 'portfolio-links' } }]))
      await stmt(env.DB, 'UPDATE portfolio_link_state SET heartbeat=0 WHERE id=1').run();
  } else await stmt(env.DB, 'UPDATE portfolio_link_state SET heartbeat=0 WHERE id=1').run();
}

async function clientActivity(env, agent, id, offset) {
  const client = await one(env.DB, 'SELECT profile_cipher FROM clients WHERE agent_id=? AND id=?', agent, id);
  if (!client) return { entries: [], more: false, indexing: false };
  const profile = JSON.parse(await open(env, client.profile_cipher, 'client:' + agent + ':' + id));
  const rows = await all(env.DB, `SELECT e.id,e.message_id,e.received_at,e.data_cipher,r.report_type
    FROM client_policies c JOIN portfolio_entries e ON e.agent_id=c.agent_id AND e.policy_hash=c.policy_hash
    LEFT JOIN portfolio_imports p ON p.agent_id=e.agent_id AND p.message_id=e.message_id
    LEFT JOIN gmail_reports r ON r.email=e.agent_id AND r.message_id=e.message_id
    WHERE c.agent_id=? AND c.client_id=? AND e.generation=COALESCE(p.active_generation,0)
    ORDER BY e.received_at DESC,e.id LIMIT 26 OFFSET ?`, agent, id, offset);
  const entries = await Promise.all(rows.slice(0, 25).map(async row => {
    const data = JSON.parse(await open(env, row.data_cipher, 'entry:' + agent + ':' + row.id));
    const fields = activityFields(data.fields || {}, row.report_type);
    if (fields.clientName && !compatibleNames(fields.clientName, profile.clientName)) return null;
    if (data.outcome === 'conflict' && !fields.clientName) return null;
    const relevant = clientActivityFields(fields, row.report_type);
    if (!Object.keys(relevant).length) return null;
    return { id: row.id, messageId: row.message_id, receivedAt: row.received_at, type: row.report_type,
      policyNumber: fields.policyNumber, fields: relevant };
  }));
  const indexing = Boolean(await one(env.DB, 'SELECT 1 AS n FROM portfolio_entries WHERE agent_id=? AND link_checked=0 LIMIT 1', agent));
  return { entries: entries.filter(Boolean), more: rows.length > 25, indexing };
}

export function compatibleNames(a, b) {
  const words = s => String(s || '').toUpperCase().match(/[\p{L}]+/gu) || [];
  const x = words(a), y = words(b);
  return x.length > 0 && x.length === y.length && x.every((w, i) =>
    w === y[i] || (w.length === 1 || y[i].length === 1) && w[0] === y[i][0]);
}
async function confirmDraft(env, agent, draft, input, contact, automatic = false) {
  for (const k of ['commencementDate', 'maturityDate', 'dueDate']) {
    if (text(input?.[k]) && !dateValue(input[k])) return reply({ error: 'Use a valid date for ' + k + '.' }, 400);
  }
  for (const k of ['premiumAmount', 'sumAssured']) {
    if (text(input?.[k]) && !amount(input[k])) return reply({ error: 'Use a valid amount for ' + k + '.' }, 400);
  }
  for (const k of ['dueMonth', 'previousDueMonth']) {
    if (text(input?.[k]) && !monthValue(input[k])) return reply({ error: 'Use a valid ' + k + '.' }, 400);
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
  if (automatic && oldProfile.clientName && f.clientName &&
      oldProfile.clientName.toLowerCase().replace(/\s+/g, ' ') !== f.clientName.toLowerCase().replace(/\s+/g, ' ')) {
    return reply({ error: 'Policy owner name conflicts with the existing record.' }, 409);
  }
  if (oldProfile.clientId && f.clientId && oldProfile.clientId.toLowerCase() !== f.clientId.toLowerCase()) {
    return reply({ error: 'The client ID conflicts with the existing policy owner.' }, 409);
  }
  const profile = { ...oldProfile, clientName: f.clientName };
  for (const k of ['clientId', 'email', 'phone']) if (f[k]) profile[k] = f[k];
  const policyId = existingPolicy?.id || crypto.randomUUID();
  const oldPolicy = existingPolicy ? JSON.parse(await open(env, existingPolicy.data_cipher, 'policy:' + agent + ':' + policyId)) : {};
  const policy = { ...oldPolicy };
  const older = automatic && oldPolicy.sourceReceivedAt && draft.received_at < oldPolicy.sourceReceivedAt;
  const previousMonth = monthValue(oldPolicy.previousDueMonth);
  const currentMonth = monthValue(oldPolicy.dueMonth);
  if (f.dueMonth && currentMonth && f.dueMonth !== currentMonth) {
    if (!older) policy.previousDueMonth = currentMonth;
    else if (f.dueMonth < currentMonth && (!previousMonth || f.dueMonth > previousMonth)) policy.previousDueMonth = f.dueMonth;
  }
  if (!automatic && f.previousDueMonth) policy.previousDueMonth = f.previousDueMonth;
  for (const k of ['policyNumber', 'planName', 'planTerm', 'premiumAmount', 'frequency', 'commencementDate', 'maturityDate', 'dueDate', 'dueMonth', 'flag', 'sumAssured', 'status']) {
    if (f[k] && (!older || !policy[k])) policy[k] = f[k];
  }
  if (!older) { policy.sourceMessageId = draft.message_id; if (automatic) policy.sourceReceivedAt = draft.received_at; }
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
    stmt(env.DB, `INSERT INTO client_policies(agent_id,id,client_id,policy_hash,data_cipher,due_date,due_month,updated_at) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(agent_id,id) DO UPDATE SET data_cipher=excluded.data_cipher,due_date=excluded.due_date,due_month=excluded.due_month,updated_at=excluded.updated_at`,
      agent, policyId, clientId, policyHash, await seal(env, JSON.stringify(policy), 'policy:' + agent + ':' + policyId), policy.dueDate || null, policy.dueMonth || null, now),
    ...await searchStatements(env.DB, key, agent, clientId, profile, numbers),
    stmt(env.DB, 'UPDATE client_policies SET prefix_indexed=1 WHERE agent_id=? AND id=?', agent, policyId),
  ];
  if (!automatic) ops.push(stmt(env.DB, "UPDATE portfolio_drafts SET state='accepted' WHERE agent_id=? AND id=? AND state='pending'", agent, draft.id));
  await env.DB.batch(ops);
  await invalidatePortfolioCache(env, agent);
  return reply({ clientId, policyId });
}

export function queuePortfolioImport(db, agent, messageId) {
  return stmt(db, `INSERT INTO portfolio_imports(agent_id,message_id,dispatch_id) VALUES (?,?,lower(hex(randomblob(16))))
    ON CONFLICT(agent_id,message_id) DO UPDATE SET cursor=0,state='pending',lease_until=0,dispatched_at=0,generation=portfolio_imports.generation+1`, agent, messageId);
}

// Process bounded batches so scheduled runs can resume after a Worker restart.
export async function advancePortfolioImports(env, agent = null, limit = 5, messageId = null) {
  const now = Date.now();
  const job = await one(env.DB, `UPDATE portfolio_imports SET lease_until=? WHERE (agent_id,message_id) IN (
    SELECT agent_id,message_id FROM portfolio_imports WHERE state='pending' AND lease_until<=?
      AND (? IS NULL OR agent_id=?) AND (? IS NULL OR message_id=?) ORDER BY message_id LIMIT 1)
    RETURNING *`, now + 120000, now, agent, agent, messageId, messageId);
  if (!job) return;
  let complete = false;
  try {
    const reportRow = await one(env.DB, 'SELECT report_cipher,received_at,report_type FROM gmail_reports WHERE email=? AND message_id=?', job.agent_id, job.message_id);
    if (!reportRow) {
      await stmt(env.DB, "UPDATE portfolio_imports SET state='missing' WHERE agent_id=? AND message_id=?", job.agent_id, job.message_id).run();
      complete = true; return;
    }
    const report = JSON.parse(await open(env, reportRow.report_cipher, 'report:' + job.agent_id + ':' + job.message_id));
    const layouts = (report.documents || []).map(d => ({ rows: d.rows?.length || 0, layouts: d.layouts || [] }));
    await stmt(env.DB, 'UPDATE portfolio_imports SET layout_summary=? WHERE agent_id=? AND message_id=?',
      JSON.stringify(layouts), job.agent_id, job.message_id).run();
    const settings = await one(env.DB, 'SELECT contact_enabled FROM agents WHERE id=?', job.agent_id);
    const rows = [], seen = new Set();
    for (const doc of [...(report.documents || []), { text: report.body || '' }]) {
      const tablePolicies = new Set((doc.rows || []).map(r => r.policyNumber));
      const labelled = labelledDrafts(doc.text, Boolean(settings?.contact_enabled)).filter(r => !tablePolicies.has(r.policyNumber));
      for (const row of [...(doc.rows || []), ...labelled]) {
        const key = JSON.stringify(row);
        if (!seen.has(key)) { seen.add(key); rows.push(row); }
      }
    }
    const end = Math.min(rows.length, job.cursor + limit);
    let activityChanged = false;
    for (let i = job.cursor; i < end; i++) {
      const fields = { ...rows[i] };
      if (!isClientActivity(fields, reportRow.report_type)) {
        await stmt(env.DB, 'UPDATE portfolio_imports SET cursor=? WHERE agent_id=? AND message_id=? AND generation=?',
          i + 1, job.agent_id, job.message_id, job.generation).run();
        continue;
      }
      if (!settings?.contact_enabled) { delete fields.email; delete fields.phone; }
      const id = await indexHash(await indexKey(env), job.agent_id, 'entry:' + job.message_id + ':' + job.generation + ':' + i);
      let outcome = 'source-only';
      if (!fields.clientName && fields.policyNumber) {
        const hash = await indexHash(await indexKey(env), job.agent_id, 'policy:' + fields.policyNumber.toUpperCase());
        const owner = await one(env.DB, `SELECT c.id,c.profile_cipher FROM clients c JOIN client_policies p
          ON c.agent_id=p.agent_id AND c.id=p.client_id WHERE p.agent_id=? AND p.policy_hash=?`, job.agent_id, hash);
        if (owner) fields.clientName = JSON.parse(await open(env, owner.profile_cipher, 'client:' + job.agent_id + ':' + owner.id)).clientName;
      }
      if (fields.clientName && /^\d{9,10}$/.test(fields.policyNumber || '')) {
        const response = await confirmDraft(env, job.agent_id, { message_id: job.message_id, received_at: reportRow.received_at }, fields, Boolean(settings?.contact_enabled), true);
        outcome = response.ok ? 'imported' : 'conflict';
      }
      const data = { fields, outcome };
      const hash = await entryPolicyHash(await indexKey(env), job.agent_id, data);
      await stmt(env.DB, `INSERT INTO portfolio_entries(agent_id,id,message_id,received_at,data_cipher,generation,policy_hash,link_checked) VALUES (?,?,?,?,?,?,?,1)
        ON CONFLICT(agent_id,id) DO UPDATE SET data_cipher=excluded.data_cipher,policy_hash=excluded.policy_hash,link_checked=1`, job.agent_id, id, job.message_id, reportRow.received_at,
        await seal(env, JSON.stringify(data), 'entry:' + job.agent_id + ':' + id), job.generation, hash).run();
      activityChanged = true;
      await stmt(env.DB, 'UPDATE portfolio_imports SET cursor=? WHERE agent_id=? AND message_id=? AND generation=?', i + 1, job.agent_id, job.message_id, job.generation).run();
    }
    if (activityChanged) await invalidatePortfolioCache(env, job.agent_id);
    if (end >= rows.length) {
      await stmt(env.DB, `UPDATE portfolio_imports SET state=?,
        active_generation=CASE WHEN ? THEN generation ELSE active_generation END WHERE agent_id=? AND message_id=? AND generation=?`,
        rows.length ? 'done' : 'unrecognized', rows.length ? 1 : 0, job.agent_id, job.message_id, job.generation).run();
      // The new generation becomes visible only now. Invalidate once more so
      // reads cached during the incremental import cannot outlive activation.
      if (rows.length) await invalidatePortfolioCache(env, job.agent_id);
    }
    complete = true;
  } finally {
    await stmt(env.DB, 'UPDATE portfolio_imports SET lease_until=? WHERE agent_id=? AND message_id=? AND generation=?', complete ? 0 : Date.now() + 300000, job.agent_id, job.message_id, job.generation).run();
  }
}

export async function dispatchPortfolioImports(env) {
  if (!env.GMAIL_QUEUE || !await queueDispatchReady(env)) return;
  const now = Date.now();
  const jobs = await all(env.DB, `SELECT dispatch_id FROM portfolio_imports WHERE state='pending'
    AND dispatch_id IS NOT NULL AND lease_until<=? AND dispatched_at<? LIMIT 100`, now, now - 600000);
  if (!jobs.length) return;
  const ids = jobs.map(j => j.dispatch_id);
  await stmt(env.DB, 'UPDATE portfolio_imports SET dispatched_at=? WHERE dispatch_id IN (SELECT value FROM json_each(?))', now, JSON.stringify(ids)).run();
  try {
    if (!await sendQueueMessages(env, ids.map(id => ({ body: { kind: 'portfolio', id } })), now))
      await stmt(env.DB, 'UPDATE portfolio_imports SET dispatched_at=0 WHERE dispatch_id IN (SELECT value FROM json_each(?))', JSON.stringify(ids)).run();
  }
  catch (error) {
    await stmt(env.DB, 'UPDATE portfolio_imports SET dispatched_at=0 WHERE dispatch_id IN (SELECT value FROM json_each(?))', JSON.stringify(ids)).run();
    throw error;
  }
}

export async function consumePortfolioImport(env, id) {
  if (!/^[a-f0-9]{32}$/.test(id || '')) return;
  const job = await one(env.DB, "SELECT agent_id,message_id FROM portfolio_imports WHERE dispatch_id=? AND state='pending'", id);
  if (!job) return;
  await advancePortfolioImports(env, job.agent_id, 5, job.message_id);
  const pending = await one(env.DB, "SELECT state,lease_until FROM portfolio_imports WHERE dispatch_id=?", id);
  if (pending?.state === 'pending' && pending.lease_until === 0) {
    if (!await sendQueueMessages(env, [{ body: { kind: 'portfolio', id } }]))
      await stmt(env.DB, 'UPDATE portfolio_imports SET dispatched_at=0 WHERE dispatch_id=?', id).run();
  }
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
  if (path === '/api/portfolio/payment-email' && request.method === 'POST') {
    let input;
    try { input = await body(request); } catch { return reply({ error: 'Invalid request.' }, 400); }
    const client = await clientDetail(env, agent, text(input.clientId, 36));
    const policy = client?.policies.find(p => p.id === input.policyId);
    if (!client || !policy) return reply({ error: 'Client policy not found.' }, 404);
    const profile = await agentProfile(env, await appSession(request, env));
    return sendPaymentEmail(env, client, policy, profile, input.requestId);
  }
  if (path === '/api/portfolio/clients/scan' && request.method === 'POST') {
    if (Number(request.headers.get('content-length') || 0) > 70000) return reply({ error: 'Scan text is too large.' }, 413);
    const raw = await request.text();
    if (raw.length > 70000) return reply({ error: 'Scan text is too large.' }, 413);
    let data;
    try { data = JSON.parse(raw); } catch { return reply({ error: 'Invalid scan text.' }, 400); }
    return reply({ candidates: scanCandidates(data.text) });
  }
  if (path === '/api/portfolio/clients' && request.method === 'POST') {
    let data;
    try { data = await body(request); } catch { return reply({ error: 'Invalid client details.' }, 400); }
    const fields = data.fields || {};
    if (!/^\d{9,10}$/.test(text(fields.policyNumber)) || !/\p{L}/u.test(text(fields.clientName))) {
      return reply({ error: 'Enter a client name and a 9 or 10 digit policy number.' }, 400);
    }
    if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(fields.email))) return reply({ error: 'Enter a valid email address.' }, 400);
    if (fields.phone && !/^\+?[\d ()-]{7,20}$/.test(text(fields.phone))) return reply({ error: 'Enter a valid phone number.' }, 400);
    return confirmDraft(env, agent, { message_id: null, received_at: Date.now() }, fields, true, true);
  }
  if (path === '/api/portfolio/activity' && request.method === 'GET') {
    const offset = Math.max(0, Math.min(10000000, Math.floor(Number(url.searchParams.get('offset')) || 0)));
    const pageSize = url.searchParams.get('limit') === '50' ? 50 : url.searchParams.get('limit') === '20' ? 20 : 5;
    const reportType = ['Premium due list', 'Commission bill'].includes(url.searchParams.get('type'))
      ? url.searchParams.get('type') : '';
    const requestedSort = url.searchParams.get('sort');
    const sort = new Set(['newest', 'oldest', 'name-asc', 'name-desc', 'premium-asc', 'premium-desc', 'due-asc', 'due-desc', 'plan-asc', 'plan-desc']).has(requestedSort)
      ? requestedSort : 'due-desc';
    const query = text(url.searchParams.get('q'), 120).toLowerCase();
    if (!query && ['due-asc', 'due-desc', 'newest', 'oldest'].includes(sort)) {
      const pending = await paymentIndexPending(env.DB, agent);
      // Small legacy workspaces can still be served immediately before the index is populated.
      const small = pending && await one(env.DB, `SELECT COUNT(*) AS n FROM (
        SELECT 1 FROM portfolio_entries e JOIN gmail_reports r ON r.email=e.agent_id AND r.message_id=e.message_id
        LEFT JOIN portfolio_imports p ON p.agent_id=e.agent_id AND p.message_id=e.message_id
        WHERE e.agent_id=? AND e.generation=COALESCE(p.active_generation,0)
          AND r.report_type IN ('Commission bill','Premium due list') LIMIT 5)`, agent);
        if (!pending || small?.n >= 5) return reply(await indexedPaymentPage(env, agent, sort, offset, reportType, pageSize));
    }
    const rows = await all(env.DB, `SELECT e.*,r.report_type FROM portfolio_entries e
      LEFT JOIN gmail_reports r ON r.email=e.agent_id AND r.message_id=e.message_id
      LEFT JOIN portfolio_imports p ON p.agent_id=e.agent_id AND p.message_id=e.message_id
        WHERE e.agent_id=? AND e.generation=COALESCE(p.active_generation,0) AND r.report_type IN ('Commission bill','Premium due list')
          AND (?='' OR r.report_type=?)
        ORDER BY e.received_at DESC,e.id DESC`, agent, reportType, reportType);
    const decoded = await Promise.all(rows.map(async e => {
      const data = JSON.parse(await open(env, e.data_cipher, 'entry:' + agent + ':' + e.id));
      if (!isClientActivity(data.fields || {}, e.report_type)) return null;
      const fields = activityFields(data.fields || {}, e.report_type);
      if (query && ![fields.clientName, fields.policyNumber, fields.planTerm, fields.planName, fields.frequency, fields.flag,
        fields.dueDate, fields.dueMonth, fields.reportDueDate, e.report_type].some(v =>
          String(v ?? '').toLowerCase().includes(query))) return null;
      return { entry: { ...data, id: e.id, messageId: e.message_id, receivedAt: e.received_at, type: e.report_type, fields } };
    }));
    const stableValue = value => Array.isArray(value) ? value.map(stableValue)
      : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stableValue(value[key])])) : value;
    const normalizedAmount = value => {
      const raw = String(value ?? '').trim();
      if (!raw) return '';
      const number = Number(raw.replace(/[^\d.-]/g, ''));
      return Number.isFinite(number) ? String(number) : raw.toLowerCase();
    };
    const normalizedDate = value => {
      const raw = String(value ?? '').trim();
      const match = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
      return match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : raw.toLowerCase();
    };
    const logicalActivityKey = entry => {
      const f = entry.fields || {};
      const policy = String(f.policyNumber || '').trim().toUpperCase();
      if (entry.type === 'Premium due list') {
        const period = String(f.dueDate || f.dueMonth || f.reportDueDate || '').trim().toLowerCase();
        if (policy && period) return JSON.stringify(['premium-due', policy, String(f.planTerm || '').trim().toLowerCase(),
          String(f.frequency || '').trim().toLowerCase(), period, normalizedAmount(f.premiumAmount),
          String(f.dueCount || '').trim(), normalizedAmount(f.totalPremium)]);
      }
      if (entry.type === 'Commission bill') {
        const period = normalizedDate(f.reportDueDate);
        const adjustment = normalizedDate(f.adjustmentDate);
        const paid = normalizedAmount(f.paidAmount);
        const commission = normalizedAmount(f.commissionAmount);
        // A policy can legitimately appear in many bills. Match the transaction
        // date(s) and amounts, but allow one copy to omit a date/branch column.
        // The pairwise check below rejects rows whose populated fields conflict.
        if (policy && (period || adjustment) && paid && commission)
          return JSON.stringify(['commission-detail', policy, period, adjustment,
            String(f.branchCode || '').trim().toUpperCase(), paid, commission]);
      }
      // Incomplete rows and other report types may legitimately repeat a policy.
      return entry.messageId + ':' + entry.type + ':' + JSON.stringify(stableValue(f));
    };
    const groupedEntries = new Map();
    const commissionIndex = new Map();
    const commissionTokens = entry => {
      if (entry.type !== 'Commission bill') return [];
      const f = entry.fields || {};
      const policy = String(f.policyNumber || '').trim().toUpperCase();
      const paid = normalizedAmount(f.paidAmount), commission = normalizedAmount(f.commissionAmount);
      if (!policy || !paid || !commission) return [];
      return [
        ['bill', normalizedDate(f.reportDueDate)],
        ['adjustment', normalizedDate(f.adjustmentDate)],
      ].filter(([, date]) => date).map(([kind, date]) => JSON.stringify([kind, policy, date, paid, commission]));
    };
    const commissionDuplicate = (left, right) => {
      if (left.type !== 'Commission bill' || right.type !== 'Commission bill') return false;
      const a = left.fields || {}, b = right.fields || {};
      const policy = value => String(value || '').trim().toUpperCase();
      const branch = value => String(value || '').trim().toUpperCase();
      const date = value => normalizedDate(value);
      const amount = value => normalizedAmount(value);
      if (!policy(a.policyNumber) || policy(a.policyNumber) !== policy(b.policyNumber)) return false;
      if (!amount(a.paidAmount) || !amount(a.commissionAmount) || amount(a.paidAmount) !== amount(b.paidAmount) || amount(a.commissionAmount) !== amount(b.commissionAmount)) return false;
      if (a.branchCode && b.branchCode && branch(a.branchCode) !== branch(b.branchCode)) return false;
      const aPeriod = date(a.reportDueDate), bPeriod = date(b.reportDueDate);
      const aAdjustment = date(a.adjustmentDate), bAdjustment = date(b.adjustmentDate);
      if (aPeriod && bPeriod && aPeriod !== bPeriod) return false;
      if (aAdjustment && bAdjustment && aAdjustment !== bAdjustment) return false;
      return Boolean((aPeriod && bPeriod && aPeriod === bPeriod) || (aAdjustment && bAdjustment && aAdjustment === bAdjustment));
    };
    for (const item of decoded.filter(Boolean)) {
      const entry = item.entry;
      let key = logicalActivityKey(entry);
      if (entry.type === 'Commission bill') {
        const matchingKeys = [...new Set(commissionTokens(entry).flatMap(token => commissionIndex.get(token) || []))];
        const matchedKey = matchingKeys.find(candidate => commissionDuplicate(groupedEntries.get(candidate), entry));
        if (matchedKey) key = matchedKey;
      }
      const existing = groupedEntries.get(key);
      if (!existing) {
        groupedEntries.set(key, entry);
        for (const token of commissionTokens(entry)) {
          const keys = commissionIndex.get(token) || [];
          keys.push(key);
          commissionIndex.set(token, keys);
        }
        continue;
      }
      // Keep non-empty details from either copy so a sparse duplicate report
      // does not erase the more complete transaction record.
      existing.fields = Object.fromEntries([...new Set([...Object.keys(existing.fields || {}), ...Object.keys(entry.fields || {})])]
        .map(field => [field, existing.fields?.[field] == null || existing.fields[field] === '' ? entry.fields?.[field] : existing.fields[field]]));
      if (existing.type === 'Commission bill') for (const token of commissionTokens(entry)) {
        const keys = commissionIndex.get(token) || [];
        if (!keys.includes(key)) keys.push(key);
        commissionIndex.set(token, keys);
      }
      const commissionOf = value => value?.estimatedCommission ?? value?.commissionAmount;
      const commissionValues = [...new Set([...(existing.fields.commissionVariants || []), commissionOf(existing.fields), commissionOf(entry.fields)]
        .filter(value => value != null && value !== '').map(normalizedAmount))];
      if (commissionValues.length > 1) existing.fields = { ...existing.fields, commissionVariants: commissionValues };
      existing.duplicateReportCount = (existing.duplicateReportCount || 1) + 1;
    }
    const entries = [...groupedEntries.values()];
    const textValue = value => String(value ?? '').trim();
    const amountValue = value => {
      const raw = textValue(value);
      if (!raw) return null;
      const parsed = Number(raw.replace(/[^\d.-]/g, ''));
      return Number.isFinite(parsed) ? parsed : null;
    };
    const compareText = (leftValue, rightValue, direction) => {
      const left = textValue(leftValue), right = textValue(rightValue);
      if (!left || !right) return left ? -1 : right ? 1 : 0;
      return direction * left.localeCompare(right, 'en', { sensitivity: 'base', numeric: true });
    };
    const dateValue = value => {
      const s = textValue(value);
      let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (match) return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      match = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
      if (match) return Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
      match = s.match(/^(\d{4})-(\d{1,2})$/) || s.match(/^(\d{1,2})\/(\d{4})$/);
      if (match) return match[0].includes('/') ? Date.UTC(Number(match[2]), Number(match[1]) - 1, 1) : Date.UTC(Number(match[1]), Number(match[2]) - 1, 1);
      const parsed = Date.parse(s);
      return Number.isFinite(parsed) ? parsed : null;
    };
    const missingLast = (a, b, direction) => a == null ? (b == null ? 0 : 1) : b == null ? -1 : direction * (a - b);
    const comparePremium = (left, right, direction) => {
      const a = amountValue(left), b = amountValue(right);
      if (a == null || b == null) return missingLast(a, b, direction);
      if ((a < 0) !== (b < 0)) return a < 0 ? 1 : -1;
      return direction * (Math.abs(a) - Math.abs(b));
    };
    if (sort === 'name-asc' || sort === 'name-desc') {
      const direction = sort === 'name-asc' ? 1 : -1;
      entries.sort((a, b) => compareText(a.fields.clientName || a.fields.description, b.fields.clientName || b.fields.description, direction) || b.receivedAt - a.receivedAt);
    } else if (sort === 'premium-asc' || sort === 'premium-desc') {
      const direction = sort === 'premium-asc' ? 1 : -1;
      entries.sort((a, b) => comparePremium(a.fields.paidAmount ?? a.fields.premiumAmount, b.fields.paidAmount ?? b.fields.premiumAmount, direction) || b.receivedAt - a.receivedAt);
    } else if (sort === 'due-asc' || sort === 'due-desc') {
      const direction = sort === 'due-asc' ? 1 : -1;
      const due = new Map(entries.map(entry => [entry.id,
        dateValue(entry.fields.reportDueDate || entry.fields.dueDate || entry.fields.dueMonth)]));
      entries.sort((a, b) => missingLast(due.get(a.id), due.get(b.id), direction) || b.receivedAt - a.receivedAt || b.id.localeCompare(a.id));
    } else if (sort === 'plan-asc' || sort === 'plan-desc') {
      const direction = sort === 'plan-asc' ? 1 : -1;
      entries.sort((a, b) => compareText(a.fields.planName || a.fields.planTerm, b.fields.planName || b.fields.planTerm, direction) || b.receivedAt - a.receivedAt);
    } else if (sort === 'oldest') entries.sort((a, b) => a.receivedAt - b.receivedAt || a.id.localeCompare(b.id));
    else entries.sort((a, b) => b.receivedAt - a.receivedAt || b.id.localeCompare(a.id));
    const pageEntries = entries.slice(offset, offset + pageSize);
    const nextOffset = offset + pageSize < entries.length ? offset + pageSize : null;
    return reply({ entries: pageEntries, total: entries.length, more: nextOffset !== null, nextOffset });
  }
  if (path === '/api/portfolio/summary' && request.method === 'GET') {
    const today = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const counts = await one(env.DB, `SELECT
      (SELECT COUNT(*) FROM clients WHERE agent_id=?) AS clients,
      (SELECT COUNT(*) FROM client_policies WHERE agent_id=?) AS policies,
      (SELECT COUNT(*) FROM client_policies WHERE agent_id=? AND ((due_date>=? AND due_date<=?) OR (due_date IS NULL AND due_month=?))) AS upcoming,
      (SELECT COUNT(*) FROM portfolio_drafts WHERE agent_id=? AND state='pending') AS drafts`, agent, agent, agent, today, end, month, agent);
    if (url.searchParams.get('countsOnly') === '1') return reply(counts);
    const offset = Math.max(0, Math.min(1000000, Math.floor(Number(url.searchParams.get('upcomingOffset')) || 0)));
    const rows = await all(env.DB, `SELECT p.id,p.client_id,p.data_cipher,c.profile_cipher
      FROM client_policies p JOIN clients c ON c.agent_id=p.agent_id AND c.id=p.client_id
      WHERE p.agent_id=? AND ((p.due_date>=? AND p.due_date<=?) OR (p.due_date IS NULL AND p.due_month=?))
      ORDER BY COALESCE(p.due_date,p.due_month),p.id LIMIT 6 OFFSET ?`, agent, today, end, month, offset);
    const upcoming = [];
    for (const p of rows.slice(0, 5)) {
      const policy = JSON.parse(await open(env, p.data_cipher, 'policy:' + agent + ':' + p.id));
      const client = JSON.parse(await open(env, p.profile_cipher, 'client:' + agent + ':' + p.client_id));
      upcoming.push({ ...policy, id: p.id, clientId: p.client_id, clientName: client.clientName || '',
        phone: client.phone || '', email: client.email || '' });
    }
    return reply({ ...counts, dueWithin30Days: upcoming, upcomingOffset: offset,
      upcomingNextOffset: rows.length > 5 ? offset + 5 : null });
  }
  if (path === '/api/portfolio/clients' && request.method === 'GET') {
    const words = tokens(url.searchParams.get('q') || '');
    const offset = Math.max(0, Math.min(100000, Math.floor(Number(url.searchParams.get('offset')) || 0)));
    const order = url.searchParams.get('sort') === 'oldest' ? 'ASC' : 'DESC';
    let rows, hashesForCount = [];
    if (words.length) {
      const key = await indexKey(env);
      const hashes = await Promise.all(words.map(w => indexHash(key, agent, 'word:' + w)));
      hashesForCount = hashes;
      rows = await all(env.DB, `SELECT ps.client_id AS id FROM portfolio_search ps
        JOIN clients c ON c.id=ps.client_id AND c.agent_id=ps.agent_id
        WHERE ps.agent_id=? AND ps.token_hash IN (${hashes.map(() => '?').join(',')})
        GROUP BY ps.client_id HAVING COUNT(DISTINCT ps.token_hash)=?
        ORDER BY MAX(c.updated_at) ${order},ps.client_id ${order} LIMIT 21 OFFSET ?`, agent, ...hashes, hashes.length, offset);
    } else rows = await all(env.DB, `SELECT id FROM clients WHERE agent_id=? ORDER BY updated_at ${order},id ${order} LIMIT 21 OFFSET ?`, agent, offset);
    const clients = await Promise.all(rows.slice(0, url.searchParams.get('suggest') === '1' ? 8 : 20).map(r => clientDetail(env, agent, r.id)));
    const totalRow = words.length
      ? await one(env.DB, `SELECT COUNT(*) AS n FROM (SELECT client_id FROM portfolio_search WHERE agent_id=?
          AND token_hash IN (${hashesForCount.map(() => '?').join(',')}) GROUP BY client_id HAVING COUNT(DISTINCT token_hash)=?)`,
          agent, ...hashesForCount, hashesForCount.length)
      : await one(env.DB, 'SELECT COUNT(*) AS n FROM clients WHERE agent_id=?', agent);
    return reply({ clients, more: rows.length > 20, total: totalRow?.n || 0 });
  }
  const activityMatch = path.match(/^\/api\/portfolio\/clients\/([a-f0-9-]{36})\/activity$/);
  if (activityMatch && request.method === 'GET') {
    const offset = Math.max(0, Math.min(100000, Math.floor(Number(url.searchParams.get('offset')) || 0)));
    return reply(await clientActivity(env, agent, activityMatch[1], offset));
  }
  const clientMatch = path.match(/^\/api\/portfolio\/clients\/([a-f0-9-]{36})$/);
  if (clientMatch && request.method === 'POST') {
    let input;
    try { input = await body(request); } catch { return reply({ error: 'Invalid contact details.' }, 400); }
    const email = text(input.email, 254), phone = text(input.phone, 30);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: 'Enter a valid email address.' }, 400);
    if (phone && !/^\+?[\d ()-]{7,20}$/.test(phone)) return reply({ error: 'Enter a valid phone number.' }, 400);
    const row = await one(env.DB, 'SELECT profile_cipher FROM clients WHERE agent_id=? AND id=?', agent, clientMatch[1]);
    if (!row) return reply({ error: 'Client not found.' }, 404);
    const profile = JSON.parse(await open(env, row.profile_cipher, 'client:' + agent + ':' + clientMatch[1]));
    profile.email = email;
    profile.phone = phone;
    await stmt(env.DB, 'UPDATE clients SET profile_cipher=?,updated_at=? WHERE agent_id=? AND id=?',
      await seal(env, JSON.stringify(profile), 'client:' + agent + ':' + clientMatch[1]), Date.now(), agent, clientMatch[1]).run();
    await invalidatePortfolioCache(env, agent);
    return reply({ saved: true });
  }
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
