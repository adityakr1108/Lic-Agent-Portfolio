import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gmailRoute, gmailState, runGmailTick, senderMatches, reportType, reportHints, dispatchGmailJobs, consumeGmailJob, reportImportStatus } from '../src/gmail.js';
import { labelledDrafts, draftStatements, portfolioRoute, queuePortfolioImport, advancePortfolioImports, consumePortfolioLinks, compatibleNames, indexPolicyPrefixes } from '../src/portfolio.js';
import { pdfLines, tableRows } from '../src/report-tables.js';
import { authRoute, appSession } from '../src/auth.js';
import { scheduledWork, hasScheduledWork } from '../src/scheduler.js';
import { SOURCES } from '../src/source.js';
import { seal } from '../src/vault.js';
import { consumePaymentIndex, dispatchPaymentIndexes, paymentDate, indexPayment } from '../src/payment-index.js';
import { queueDispatchReady, sendQueueMessages, DAILY_MESSAGE_BUDGET } from '../src/queue-dispatch.js';

class D1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON');
    this.db.exec(readFileSync(new URL('../migrations/0002_gmail.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0003_portfolio.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0004_schedule.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0005_accounts.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0006_manual_sync.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0007_automatic_portfolio.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0008_layout_diagnostics.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0009_retry_multiline_headers.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0010_parallel_imports.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0011_lic_report_layouts.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0012_queue_missing_portfolios.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0013_link_client_report_activity.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0016_payment_activity_index.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0018_policy_search_prefixes.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0019_queue_dispatch_budget.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0020_payment_backfill_state.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0021_idle_scheduler.sql', import.meta.url), 'utf8'));
  }
  prepare(sql) {
    const db = this.db;
    const make = args => ({
      bind: (...values) => make(values),
      first: async () => db.prepare(sql).get(...args) || null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => ({ meta: db.prepare(sql).run(...args) })
    });
    return make([]);
  }
  async batch(ops) { const results = []; for (const op of ops) results.push(await op.run()); return results; }
}

test('queue quota pauses dispatch until the next UTC day and keeps Gmail jobs pending', async () => {
  const db = new D1(), now = Date.UTC(2026, 11, 31, 16), tomorrow = Date.UTC(2027, 0, 1);
  let calls = 0;
  const env = { DB: db, GMAIL_QUEUE: { async sendBatch() {
    calls++;
    if (calls === 1) throw new Error('You have exceeded the daily write operations limit in Queues free tier (10253)');
  } } };
  const email = 'agent@example.com';
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(email, email);
    db.db.prepare('INSERT INTO registrations VALUES (?,?,0)').run(email, 'test');
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(email, 'test');
    db.db.prepare('INSERT INTO gmail_links VALUES (?,?)').run(email, email);
    db.db.prepare('INSERT INTO gmail_jobs(email,message_id) VALUES (?,?)').run(email, 'msg1');
    await dispatchGmailJobs(env, null, now);
    assert.equal(calls, 1);
    assert.equal(db.db.prepare('SELECT dispatched_at FROM gmail_jobs').get().dispatched_at, 0);
    assert.equal(await queueDispatchReady(env, tomorrow - 1), false);
    await dispatchGmailJobs(env, null, tomorrow - 1);
    assert.equal(calls, 1);
    await dispatchGmailJobs(env, null, tomorrow);
    assert.equal(calls, 2);
    assert.equal(db.db.prepare('SELECT dispatched_at FROM gmail_jobs').get().dispatched_at, tomorrow);
  } finally { db.db.close(); }
});

test('queue budget is shared and resets on the next UTC day', async () => {
  const db = new D1(), now = Date.UTC(2026, 11, 31, 12);
  let calls = 0;
  const env = { DB: db, GMAIL_QUEUE: { async sendBatch() { calls++; } } };
  const messages = Array.from({ length: 100 }, () => ({ body: { kind: 'test' } }));
  try {
    for (let i = 0; i < DAILY_MESSAGE_BUDGET / messages.length; i++)
      assert.equal(await sendQueueMessages(env, messages, now), true);
    assert.equal(await sendQueueMessages(env, messages, now), false);
    assert.equal(calls, 25);
    assert.equal(await queueDispatchReady(env, now), false);
    assert.equal(await sendQueueMessages(env, messages, Date.UTC(2027, 0, 1)), true);
  } finally { db.db.close(); }
});

test('unrecognized report list returns only the connected account’s affected reports', async () => {
  const db = new D1(), email = 'agent@example.com', sid = 'report-list-session', now = Date.now();
  const env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', GOOGLE_REDIRECT_URI: 'https://app.example/auth/google/callback' };
  try {
    db.db.prepare('INSERT INTO registrations VALUES (?,?,?)').run(email, 'test', now);
    db.db.prepare('INSERT INTO app_sessions VALUES (?,?,?)').run(createHash('sha256').update(sid).digest('base64url'), email, now + 60000);
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,?)').run(email, email, now);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(email, 'test');
    db.db.prepare('INSERT INTO gmail_links VALUES (?,?)').run(email, email);
    for (const [id, state] of [['bad', 'unrecognized'], ['good', 'done']]) {
      db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)')
        .run(email, id, 'Premium due list', now, 'test', await seal(env, JSON.stringify({ subject: id }), 'summary:' + email + ':' + id));
      db.db.prepare('INSERT INTO portfolio_imports(agent_id,message_id,state) VALUES (?,?,?)').run(email, id, state);
    }
    const request = status => new Request('https://app.example/api/gmail/reports?status=' + status,
      { headers: { Cookie: '__Host-app_session=' + sid } });
    const result = await (await gmailRoute(request('unrecognized'), env)).json();
    assert.deepEqual(result.reports.map(r => r.message_id), ['bad']);
    assert.equal(result.reports[0].subject, 'bad');
    assert.equal((await gmailRoute(request('invalid'), env)).status, 400);
  } finally { db.db.close(); }
});

test('idle scheduler skips work and wakes for pending imports or the next sync cycle', async () => {
  const db = new D1(), now = Date.UTC(2026, 11, 30, 12, 1);
  try {
    db.db.prepare('UPDATE scheduler_state SET gmail_cycle=?,catalog_check_at=? WHERE id=1')
      .run(Math.floor(now / (3 * 86400000)), now + 3600000);
    db.db.exec('UPDATE payment_backfill_state SET done=1 WHERE id=1');
    assert.equal(await hasScheduledWork(db, now), false);
    const agent = 'agent@example.com';
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO portfolio_imports(agent_id,message_id) VALUES (?,?)').run(agent, 'message');
    assert.equal(await hasScheduledWork(db, now), true);
    db.db.exec('DELETE FROM portfolio_imports');
    assert.equal(await hasScheduledWork(db, now + 3 * 86400000), true);
  } finally { db.db.close(); }
});

test('completed payment backfill skips the portfolio scan until new entries arrive', async () => {
  const db = new D1(), queries = [], prepare = db.prepare.bind(db);
  db.prepare = sql => { queries.push(sql); return prepare(sql); };
  const env = { DB: db, GMAIL_QUEUE: { async sendBatch() {} } };
  try {
    await dispatchPaymentIndexes(env);
    assert.equal(db.db.prepare('SELECT done FROM payment_backfill_state').get().done, 1);
    queries.length = 0;
    await dispatchPaymentIndexes(env);
    assert.equal(queries.some(sql => sql.includes('INSERT OR IGNORE INTO payment_activity_index')), false);
    const agent = 'agent@example.com';
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO portfolio_entries(agent_id,id,message_id,received_at,data_cipher) VALUES (?,?,?,0,?)')
      .run(agent, 'entry', 'message', 'test');
    assert.equal(db.db.prepare('SELECT done FROM payment_backfill_state').get().done, 0);
  } finally { db.db.close(); }
});

test('payment pages index existing records in the background and paginate dates and duplicates', async () => {
  const db = new D1(), messages = [];
  const env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    GMAIL_QUEUE: { async sendBatch(batch) { messages.push(...batch.map(m => m.body)); } } };
  const agent = 'one@example.com';
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(agent, 'test');
    const report = db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)');
    const entry = db.db.prepare('INSERT INTO portfolio_entries(agent_id,id,message_id,received_at,data_cipher) VALUES (?,?,?,?,?)');
    for (let i = 1; i <= 13; i++) {
      const id = 'entry-' + i, policy = i === 13 ? 12 : i;
      const fields = { clientName: 'Sample ' + policy, policyNumber: String(123456780 + policy),
        dueMonth: String(policy).padStart(2, '0') + '/2027', premiumAmount: '500', totalPremium: '500' };
      report.run(agent, id, 'Premium due list', i, 'unused', 'test');
      entry.run(agent, id, id, i, await seal(env, JSON.stringify({ fields }), 'entry:' + agent + ':' + id));
    }
    const request = offset => new Request('https://app.example/api/portfolio/activity?sort=due-desc&offset=' + offset);
    const pending = await (await portfolioRoute(request(0), env, agent)).json();
    assert.equal(pending.indexing, true);
    await dispatchPaymentIndexes(env);
    assert.equal(messages.length, 13);
    for (const message of messages) await consumePaymentIndex(env, message.id);
    const first = await (await portfolioRoute(request(0), env, agent)).json();
    assert.equal(first.indexing, false);
    assert.equal(first.entries.length, 5);
    assert.equal(first.nextOffset, 5);
    assert.equal(first.entries[0].fields.dueMonth, '12/2027');
    assert.equal(first.entries[0].duplicateReportCount, 2);
    const second = await (await portfolioRoute(request(first.nextOffset), env, agent)).json();
    assert.equal(second.entries[0].fields.dueMonth, '07/2027');
    const larger = await (await portfolioRoute(new Request('https://app.example/api/portfolio/activity?sort=due-desc&limit=20'), env, agent)).json();
    assert.equal(larger.entries.length, 12);
    assert.equal(larger.more, false);
    assert.equal(larger.nextOffset, null);
    assert.equal(paymentDate('05/2025'), Date.UTC(2025, 4, 1));
  } finally { db.db.close(); }
});

test('agent profile loads legacy signup details and saves updated contact information', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', GOOGLE_SIGNIN_REDIRECT_URI: 'https://app.example/callback' };
  const email = 'agent@example.com', sid = 'profile-session';
  try {
    db.db.prepare('INSERT INTO registrations VALUES (?,?,0)').run(email,
      await seal(env, JSON.stringify({ name: 'Agent Name', clientId: 'A123', mobile: '9876543210' }), 'registration:' + email));
    db.db.prepare('INSERT INTO app_sessions VALUES (?,?,?)').run(createHash('sha256').update(sid).digest('base64url'), email, Date.now() + 60000);
    const headers = { Cookie: '__Host-app_session=' + sid, Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio' };
    const url = 'https://app.example/api/auth/profile';
    const loaded = await (await authRoute(new Request(url, { headers }), env)).json();
    assert.equal(loaded.profile.agentCode, 'A123');
    const saved = await authRoute(new Request(url, { method: 'POST', headers,
      body: JSON.stringify({ name: 'Updated Agent', agentCode: 'B456', mobile: '9876543210' }) }), env);
    assert.equal(saved.status, 200);
    assert.equal((await (await authRoute(new Request(url, { headers }), env)).json()).profile.name, 'Updated Agent');
  } finally { db.db.close(); }
});

test('payment activity includes premium due list fields alongside commission bills', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com';
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(agent, 'test');
    const insertReport = db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)');
    const insertEntry = db.db.prepare('INSERT INTO portfolio_entries(agent_id,id,message_id,received_at,data_cipher) VALUES (?,?,?,?,?)');
    const due = { recordType: 'premium-due', serialNumber: '1', clientName: 'Sample Person',
      policyNumber: '123456789', commencementDate: '28/02/2019', planTerm: '836/16', frequency: 'Qly',
      dueMonth: '05/2025', flag: 'ST', premiumAmount: '4455.00', dueCount: '3',
      taxAmount: '301.00', totalPremium: '13666', estimatedCommission: '668.25' };
    for (const [id, type, fields] of [
      ['due', 'Premium due list', due],
      ['bill', 'Commission bill', { clientName: 'Another Person', policyNumber: '987654321', commissionAmount: '25' }]
    ]) {
      insertReport.run(agent, id, type, 20, 'unused', 'test');
      insertEntry.run(agent, id, id, 20, await seal(env, JSON.stringify({ fields }), 'entry:' + agent + ':' + id));
    }
    const response = await portfolioRoute(new Request('https://app.example/api/portfolio/activity'), env, agent);
    const entries = (await response.json()).entries;
    assert.equal(entries.length, 2);
    assert.deepEqual(entries.find(e => e.type === 'Premium due list').fields, due);
    assert.ok(entries.some(e => e.type === 'Commission bill'));
    const filtered = await (await portfolioRoute(new Request('https://app.example/api/portfolio/activity?type=Premium%20due%20list&limit=50'), env, agent)).json();
    assert.equal(filtered.total, 1);
    assert.equal(filtered.entries[0].fields.dueMonth, '05/2025');
    assert.equal(filtered.entries[0].fields.estimatedCommission, '668.25');
  } finally { db.db.close(); }
});

test('payment activity paginates all matching premium reports', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com';
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(agent, 'test');
    db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)')
      .run(agent, 'due', 'Premium due list', 20, 'test', 'test');
    const insert = db.db.prepare('INSERT INTO portfolio_entries(agent_id,id,message_id,received_at,data_cipher) VALUES (?,?,?,?,?)');
    for (let i = 0; i < 55; i++) {
      const id = 'entry-' + i, fields = { policyNumber: String(100000000 + i), clientName: 'Person ' + i,
        dueMonth: '01/2027', premiumAmount: '500', flag: 'ST' };
      insert.run(agent, id, 'due', 20, await seal(env, JSON.stringify({ fields }), 'entry:' + agent + ':' + id));
      await indexPayment(env, agent, id, 'due', 'Premium due list', fields);
    }
    const get = async query => (await portfolioRoute(new Request('https://app.example/api/portfolio/activity?' + query), env, agent)).json();
    const first = await get('type=Premium%20due%20list&limit=50');
    assert.equal(first.total, 55);
    assert.equal(first.entries.length, 50);
    assert.equal(first.nextOffset, 50);
    const last = await get('type=Premium%20due%20list&limit=50&offset=50');
    assert.equal(last.entries.length, 5);
    assert.equal(last.more, false);
  } finally { db.db.close(); }
});

test('refresh migrations queue both premium due and commission reports', () => {
  const db = new D1();
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run('one@example.com', 'one@example.com');
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run('one@example.com', 'test');
    const insert = db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)');
    insert.run('one@example.com', 'due', 'Premium due list', 1, 'test', 'test');
    insert.run('one@example.com', 'bill', 'Commission bill', 1, 'test', 'test');
    db.db.exec(readFileSync(new URL('../migrations/0014_refresh_premium_due_fields.sql', import.meta.url), 'utf8'));
    db.db.exec(readFileSync(new URL('../migrations/0015_refresh_commission_reports.sql', import.meta.url), 'utf8'));
    const jobs = db.db.prepare('SELECT message_id,reprocess FROM gmail_jobs').all();
    assert.deepEqual(jobs.map(j => j.message_id).sort(), ['bill', 'due']);
    assert.ok(jobs.every(j => j.reprocess === 1));
    assert.ok(db.db.prepare('SELECT manual_requested_at FROM gmail_accounts').get().manual_requested_at);
  } finally { db.db.close(); }
});

test('upcoming premiums include client contact details and paginate without inventing due dates', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com', month = new Date().toISOString().slice(0, 7);
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    const client = db.db.prepare('INSERT INTO clients(agent_id,id,identity_hash,profile_cipher,updated_at) VALUES (?,?,?,?,0)');
    const policy = db.db.prepare('INSERT INTO client_policies(agent_id,id,client_id,policy_hash,data_cipher,due_month,updated_at) VALUES (?,?,?,?,?,?,0)');
    const ids = [];
    for (let i = 0; i < 7; i++) {
      const clientId = crypto.randomUUID(), policyId = crypto.randomUUID();
      ids.push(clientId);
      const profile = { clientName: 'Sample ' + i, phone: '9876543210', email: 'sample@example.com' };
      const fields = { policyNumber: String(123456780 + i), dueMonth: month, premiumAmount: '500', frequency: 'Qly' };
      client.run(agent, clientId, 'identity-' + i, await seal(env, JSON.stringify(profile), 'client:' + agent + ':' + clientId));
      policy.run(agent, policyId, clientId, 'policy-' + i, await seal(env, JSON.stringify(fields), 'policy:' + agent + ':' + policyId), month);
    }
    const summary = async offset => (await portfolioRoute(new Request('https://app.example/api/portfolio/summary?upcomingOffset=' + offset), env, agent)).json();
    const first = await summary(0), second = await summary(first.upcomingNextOffset);
    assert.equal(first.upcoming, 7);
    assert.equal(first.dueWithin30Days.length, 5);
    assert.equal(second.dueWithin30Days.length, 2);
    assert.equal(second.upcomingNextOffset, null);
    assert.equal(first.dueWithin30Days[0].phone, '9876543210');
    assert.equal(first.dueWithin30Days[0].email, 'sample@example.com');
    assert.ok(first.dueWithin30Days[0].clientName);
    assert.equal(first.dueWithin30Days[0].dueMonth, month);
    assert.equal(first.dueWithin30Days[0].dueDate, undefined);
    const update = fields => new Request('https://app.example/api/portfolio/clients/' + ids[0], {
      method: 'POST', headers: { Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio' }, body: JSON.stringify(fields) });
    assert.equal((await portfolioRoute(update({ phone: '123', email: '' }), env, agent)).status, 400);
    assert.equal((await portfolioRoute(update({ phone: '9876500000', email: 'new@example.com' }), env, agent)).status, 200);
    const details = await (await portfolioRoute(new Request('https://app.example/api/portfolio/clients/' + ids[0]), env, agent)).json();
    assert.equal(details.phone, '9876500000');
    assert.equal(details.email, 'new@example.com');
    assert.equal(details.clientName, 'Sample 0');
  } finally { db.db.close(); }
});

test('prior reported due months are recovered from older premium lists', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com';
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(agent, 'test');
    const insert = db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)');
    for (const [id, month, received] of [['new', '12/2026', 200], ['old', '09/2026', 100]]) {
      const fields = { clientName: 'Sample Person', policyNumber: '123456789', dueMonth: month,
        frequency: 'Qly', planTerm: '165/17', premiumAmount: '500' };
      const report = { documents: [{ rows: [fields] }] };
      insert.run(agent, id, 'Premium due list', received, await seal(env, JSON.stringify(report), 'report:' + agent + ':' + id), 'test');
      await queuePortfolioImport(db, agent, id).run();
      await advancePortfolioImports(env, agent, 5, id);
    }
    const id = db.db.prepare('SELECT id FROM clients').get().id;
    const getClient = async () => (await portfolioRoute(new Request('https://app.example/api/portfolio/clients/' + id), env, agent)).json();
    let policy = (await getClient()).policies[0];
    assert.equal(policy.dueMonth, '2026-12');
    assert.equal(policy.previousDueMonth, '2026-09');
    db.db.exec(readFileSync(new URL('../migrations/0017_refresh_previous_due_months.sql', import.meta.url), 'utf8'));
    assert.equal(db.db.prepare("SELECT COUNT(*) n FROM portfolio_imports WHERE state='pending'").get().n, 2);
    await advancePortfolioImports(env, agent, 5, 'old');
    await advancePortfolioImports(env, agent, 5, 'new');
    policy = (await getClient()).policies[0];
    assert.equal(policy.dueMonth, '2026-12');
    assert.equal(policy.previousDueMonth, '2026-09');
  } finally { db.db.close(); }
});

test('report status follows automatic import progress', () => {
  assert.equal(reportImportStatus({ reviewed: 0, import_state: 'done' }), 'Processed');
  assert.equal(reportImportStatus({ import_state: 'pending' }), 'Processing');
  assert.equal(reportImportStatus({ queued: 1, import_state: 'done' }), 'Queued');
  assert.equal(reportImportStatus({ import_error: 1, queued: 1 }), 'Retrying import');
  assert.equal(reportImportStatus({ import_state: 'unrecognized' }), 'No policy rows detected');
  assert.equal(reportImportStatus({}), 'Waiting for import');
});

test('manual client entry validates, saves and isolates records', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com', other = 'two@example.com';
  const request = fields => new Request('https://app.example/api/portfolio/clients', { method: 'POST',
    headers: { Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }) });
  try {
    for (const id of [agent, other]) db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(id, id);
    const invalid = await portfolioRoute(request({ clientName: 'Sample Person' }), env, agent);
    assert.equal(invalid.status, 400);
    const saved = await portfolioRoute(request({ clientName: 'Sample Person', policyNumber: '123456789',
      premiumAmount: '6000', dueDate: '2026-11-28', email: 'sample@example.com' }), env, agent);
    assert.equal(saved.status, 200);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM client_policies WHERE agent_id=?').get(agent).n, 1);
    const listing = await portfolioRoute(new Request('https://app.example/api/portfolio/clients'), env, other);
    assert.equal((await listing.json()).clients.length, 0);
    const invalidOrigin = await portfolioRoute(new Request('https://app.example/api/portfolio/clients', { method: 'POST',
      body: JSON.stringify({ fields: {} }) }), env, agent);
    assert.equal(invalidOrigin.status, 403);
  } finally { db.db.close(); }
});

test('queue dispatches opaque jobs in batches and imports each only once', async () => {
  const db = new D1(), original = globalThis.fetch, messages = [];
  const env = { DB: db, GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_REDIRECT_URI: 'https://app.example/auth/google/callback', GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    GMAIL_QUEUE: { async sendBatch(batch) { messages.push(...batch.map(m => m.body)); } } };
  const email = 'one@example.com', now = Date.now();
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,?)').run(email, email, now);
    db.db.prepare('INSERT INTO registrations VALUES (?,?,?)').run(email, 'test', now);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher,access_cipher,access_expires) VALUES (?,?,?,?)')
      .run(email, 'unused', await seal(env, 'access', 'access:' + email), now + 3600000);
    db.db.prepare('INSERT INTO gmail_links VALUES (?,?)').run(email, email);
    db.db.prepare('INSERT INTO gmail_jobs(email,message_id) VALUES (?,?)').run(email, 'msg1');
    globalThis.fetch = async () => Response.json({ internalDate: String(now), payload: { headers: [
      { name: 'From', value: 'automailer.sdc@licindia.com' }, { name: 'Subject', value: 'New LIC report' }
    ], parts: [] } });
    await dispatchGmailJobs(env);
    assert.equal(messages.length, 1);
    assert.deepEqual(Object.keys(messages[0]).sort(), ['id', 'kind']);
    await consumeGmailJob(env, messages[0].id);
    await consumeGmailJob(env, messages[0].id);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM gmail_reports').get().n, 1);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM gmail_jobs').get().n, 0);
  } finally { globalThis.fetch = original; db.db.close(); }
});

test('PDF table headings map policy rows and automatic imports populate portfolios idempotently', async () => {
  const item = (str, x, y, width) => ({ str, transform: [1,0,0,1,x,y], width });
  const lines = pdfLines({ items: [item('Policy No', 10, 100, 40), item('Client Name', 100, 100, 55),
    item('Premium Due Date', 220, 100, 80), item('Premium Amount', 340, 100, 70),
    item('123456789', 10, 80, 45), item('Sample Person', 100, 80, 65),
    item('27/12/2026', 225, 80, 55), item('12000', 350, 80, 30)] });
  const rows = tableRows(lines);
  assert.equal(rows[0].clientName, 'Sample Person');
  assert.equal(rows[0].dueDate, '27/12/2026');
  const combined = tableRows([[{ x: 0, end: 100, text: 'Policy No' }], [{ x: 0, end: 100, text: 'Name of Life Assured' }],
    [{ x: 0, end: 300, text: '1. SAMPLE PERSON 123456789 000 16 27/12/2026 14/08/2008' }]]);
  assert.equal(combined[0].clientName, 'SAMPLE PERSON');
  assert.equal(combined[0].policyNumber, '123456789');
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com', msg = 'msg1';
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(agent, 'test');
    const cipher = await seal(env, JSON.stringify({ documents: [{ rows, text: '' }] }), 'report:' + agent + ':' + msg);
    db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)')
      .run(agent, msg, 'Premium due list', Date.now(), cipher, 'test');
    await queuePortfolioImport(db, agent, msg).run();
    await advancePortfolioImports(env);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM clients').get().n, 1);
    assert.equal(db.db.prepare('SELECT due_date FROM client_policies').get().due_date, '2026-12-27');
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM portfolio_drafts').get().n, 0);
    await queuePortfolioImport(db, agent, msg).run();
    await advancePortfolioImports(env);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM client_policies').get().n, 1);
    assert.equal(db.db.prepare(`SELECT COUNT(*) n FROM portfolio_entries e JOIN portfolio_imports p
      ON p.agent_id=e.agent_id AND p.message_id=e.message_id AND p.active_generation=e.generation`).get().n, 1);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM portfolio_entries').get().n, 2);
  } finally { db.db.close(); }
});

test('LIC commission and premium due layouts retain their distinct fields', () => {
  const lines = (...values) => values.map(text => [{ x: 0, end: 500, text }]);
  const bill = tableRows(lines('Sl.No Description Premium Commission', '1 First Premium and Commission 12,000.00 300.00',
    'Description Payment Recovery', '1 Income Tax 0 179.00',
    'S.No PH Name PolicyNo Pln/Tm DueDt Risk Date CBO Adj.Date Premium Commn.',
    '1 SAMPLE PERSON 123456789 165-17 15/11/2025 15/02/2011 521 21/11/2025 1316.00 65.80'));
  assert.equal(bill.find(r => r.recordType === 'commission-detail').commissionAmount, '65.80');
  assert.equal(bill.find(r => r.recordType === 'commission-detail').reportDueDate, '15/11/2025');
  assert.equal(bill.filter(r => r.recordType === 'commission-summary').length, 2);
  const due = tableRows(lines('S.No PolicyNo Name of Assured D.O.C Pln/Tm Mod FUP Flg InstPrem Due GST TotPrem EstCom',
    '1 123456789 SAMPLE PERSON 28/02/2019 836/16 Qly 05/2025 ST 4455.00 3 301.00 13666 668.25'));
  assert.equal(due[0].dueMonth, '05/2025');
  assert.equal(due[0].dueCount, '3');
  assert.equal(due[0].estimatedCommission, '668.25');
});

test('portfolio excludes new and legacy accounting summary rows', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com', msg = 'bill1';
  const summary = { recordType: 'commission-summary', description: 'Short Remittance Account', paymentAmount: '0.50' };
  const detail = { recordType: 'commission-detail', clientName: 'Sample Person', policyNumber: '123456789', commissionAmount: '65.80' };
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(agent, 'test');
    const cipher = await seal(env, JSON.stringify({ documents: [{ rows: [summary, detail] }] }), 'report:' + agent + ':' + msg);
    db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)')
      .run(agent, msg, 'Commission bill', Date.now(), cipher, 'test');
    const insert = db.db.prepare('INSERT INTO portfolio_entries(agent_id,id,message_id,received_at,data_cipher,generation) VALUES (?,?,?,?,?,0)');
    for (const [id, fields] of [['legacy-summary', summary], ['legacy-detail', detail]]) {
      insert.run(agent, id, msg, Date.now(), await seal(env, JSON.stringify({ fields }), 'entry:' + agent + ':' + id));
    }
    const response = await portfolioRoute(new Request('https://app.example/api/portfolio/activity'), env, agent);
    const result = await response.json();
    assert.deepEqual(result.entries.map(e => e.id), ['legacy-detail']);
    await queuePortfolioImport(db, agent, msg).run();
    await advancePortfolioImports(env);
    const current = await portfolioRoute(new Request('https://app.example/api/portfolio/activity'), env, agent);
    assert.equal((await current.json()).entries.length, 1);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM portfolio_entries WHERE generation=1').get().n, 1);
    assert.equal(db.db.prepare('SELECT COUNT(*) n FROM clients').get().n, 1);
  } finally { db.db.close(); }
});

test('payments deduplicate identical commission rows across emails but keep separate periods', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com';
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(agent, 'test');
    const insertReport = db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)');
    const fields = { recordType: 'commission-detail', clientName: 'Sample Person', policyNumber: '123456789',
      planTerm: '715-25', reportDueDate: '28/11/2025', adjustmentDate: '10/11/2025', branchCode: '521',
      paidAmount: '1635.00', commissionAmount: '81.75' };
    const insertEntry = db.db.prepare('INSERT INTO portfolio_entries(agent_id,id,message_id,received_at,data_cipher) VALUES (?,?,?,?,?)');
    for (const [id, msg, receivedAt, rowFields] of [
      ['duplicate-a', 'bill-a', 10, fields],
      // One copy is missing its adjustment date; matching bill date and amounts
      // should still identify it as the same transaction.
      ['duplicate-b', 'bill-b', 20, { ...fields, adjustmentDate: '', paidAmount: '₹1,635.00', commissionAmount: '₹81.75' }],
      ['next-period', 'bill-c', 30, { ...fields, reportDueDate: '28/08/2025', adjustmentDate: '10/08/2025' }],
      // A distinct branch is not a duplicate even if all other fields match.
      ['other-branch', 'bill-d', 40, { ...fields, branchCode: '999' }],
    ]) {
      insertReport.run(agent, msg, 'Commission bill', receivedAt, 'unused', 'test');
      const data = { outcome: 'imported', fields: rowFields };
      insertEntry.run(agent, id, msg, receivedAt, await seal(env, JSON.stringify(data), 'entry:' + agent + ':' + id));
    }
    const response = await portfolioRoute(new Request('https://app.example/api/portfolio/activity?sort=plan-asc'), env, agent);
    const result = await response.json();
    assert.equal(result.entries.length, 3);
    const repeated = result.entries.find(entry => entry.fields.reportDueDate === '28/11/2025' && entry.fields.branchCode === '521');
    assert.equal(repeated.duplicateReportCount, 2);
    assert.equal(repeated.messageId, 'bill-b');
    assert.equal(result.entries.find(entry => entry.fields.reportDueDate === '28/08/2025').duplicateReportCount, undefined);
    assert.equal(result.entries.find(entry => entry.fields.branchCode === '999').duplicateReportCount, undefined);
    const defaultOrder = await portfolioRoute(new Request('https://app.example/api/portfolio/activity'), env, agent);
    assert.deepEqual((await defaultOrder.json()).entries.map(entry => entry.id), ['other-branch', 'duplicate-b', 'next-period']);
    const recentOrder = await portfolioRoute(new Request('https://app.example/api/portfolio/activity?sort=newest'), env, agent);
    assert.deepEqual((await recentOrder.json()).entries.map(entry => entry.id), ['other-branch', 'next-period', 'duplicate-b']);
  } finally { db.db.close(); }
});

test('client history links old and new policy rows without exposing agent accounting or other names', async () => {
  const db = new D1(), env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com', msg = 'new1';
  try {
    db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
    db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher) VALUES (?,?)').run(agent, 'test');
    const insertReport = db.db.prepare('INSERT INTO gmail_reports(email,message_id,report_type,received_at,report_cipher,summary_cipher) VALUES (?,?,?,?,?,?)');
    const fields = { recordType: 'premium-due', clientName: 'MAMTA KUMARI AGRAWAL', policyNumber: '517918588',
      premiumAmount: '6005', dueMonth: '11/2026', estimatedCommission: '300' };
    insertReport.run(agent, msg, 'Premium due list', 20,
      await seal(env, JSON.stringify({ documents: [{ rows: [fields] }] }), 'report:' + agent + ':' + msg), 'test');
    await queuePortfolioImport(db, agent, msg).run();
    await advancePortfolioImports(env);
    const client = db.db.prepare('SELECT id FROM clients').get();
    insertReport.run(agent, 'old1', 'Commission bill', 10, 'unused', 'test');
    const insert = db.db.prepare('INSERT INTO portfolio_entries(agent_id,id,message_id,received_at,data_cipher) VALUES (?,?,?,?,?)');
    for (const [id, name] of [['old-good','M K AGRAWAL'], ['old-other','OTHER PERSON']]) {
      const data = { outcome: 'conflict', fields: { clientName: name, policyNumber: '517918588', paidAmount: '6005',
        commissionAmount: '300', branchCode: '521' } };
      insert.run(agent, id, 'old1', 10, await seal(env, JSON.stringify(data), 'entry:' + agent + ':' + id));
    }
    await consumePortfolioLinks(env);
    const response = await portfolioRoute(new Request('https://app.example/api/portfolio/clients/' + client.id + '/activity'), env, agent);
    const history = await response.json();
    assert.equal(history.indexing, false);
    assert.equal(history.entries.length, 2);
    assert.equal(history.entries[0].fields.premiumAmount, '6005');
    assert.equal(history.entries[0].fields.estimatedCommission, undefined);
    assert.equal(history.entries[1].fields.paidAmount, '6005');
    assert.equal(history.entries[1].fields.commissionAmount, undefined);
    assert.equal(history.entries[1].fields.branchCode, undefined);
    assert.equal(compatibleNames('M K AGRAWAL', 'MAMTA KUMARI AGRAWAL'), true);
    assert.equal(compatibleNames('OTHER PERSON', 'MAMTA KUMARI AGRAWAL'), false);
  } finally { db.db.close(); }
});

test('manual Gmail sync runs between scheduled cycles and requires an authenticated same-origin request', async () => {
  const db = new D1(), original = globalThis.fetch;
  const env = { DB: db, GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_REDIRECT_URI: 'https://app.example/auth/google/callback', GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const email = 'one@example.com', sid = 'test-session', now = Date.now();
  db.db.prepare('INSERT INTO registrations VALUES (?,?,?)').run(email, 'test', now);
  db.db.prepare('INSERT INTO app_sessions VALUES (?,?,?)').run(createHash('sha256').update(sid).digest('base64url'), email, now + 86400000);
  db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,?)').run(email, email, now);
  db.db.prepare('INSERT INTO gmail_accounts(email,refresh_cipher,access_cipher,access_expires,next_sync_at) VALUES (?,?,?,?,?)')
    .run(email, 'unused', await seal(env, 'access', 'access:' + email), now + 3600000, now + 86400000);
  db.db.prepare('INSERT INTO gmail_links VALUES (?,?)').run(email, email);
  db.db.prepare('UPDATE scheduler_state SET gmail_cycle=?,gmail_active=0').run(Math.floor(now / (3 * 86400000)));
  let calls = 0;
  globalThis.fetch = async input => {
    calls++;
    const url = new URL(input);
    if (url.pathname.endsWith('/profile')) return Response.json({ historyId: '100' });
    if (url.pathname.endsWith('/messages')) return Response.json({ messages: [] });
    throw new Error('Unexpected request');
  };
  const request = headers => new Request('https://app.example/api/gmail/sync', { method: 'POST', headers });
  const headers = { Cookie: '__Host-app_session=' + sid, Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio' };
  try {
    assert.equal((await gmailRoute(request({}), env)).status, 401);
    assert.equal((await gmailRoute(request({ ...headers, Origin: 'https://evil.example' }), env)).status, 403);
    let work;
    assert.equal((await gmailRoute(request(headers), env, { waitUntil(p) { work = p; } })).status, 200);
    await work;
    const account = db.db.prepare('SELECT manual_requested_at,last_sync_at FROM gmail_accounts WHERE email=?').get(email);
    assert.equal(account.manual_requested_at, null);
    assert.ok(account.last_sync_at);
    assert.ok(calls >= 2);
    assert.equal(db.db.prepare('SELECT gmail_active FROM scheduler_state').get().gmail_active, 0);
  } finally { globalThis.fetch = original; db.db.close(); }
});
test('scheduler starts policy cycles on the last UTC day and gates Gmail cycles', async () => {
  const db = new D1(), original = globalThis.fetch;
  db.db.exec(readFileSync(new URL('../migrations/0001_catalog.sql', import.meta.url), 'utf8'));
  globalThis.fetch = async () => new Response('Unavailable', { status: 503 });
  try {
    const env = { DB: db };
    await scheduledWork(env, Date.parse('2027-01-30T12:00:00Z'));
    assert.equal(db.db.prepare('SELECT policy_active FROM scheduler_state').get().policy_active, 0);
    const cycle = db.db.prepare('SELECT gmail_cycle FROM scheduler_state').get().gmail_cycle;
    await scheduledWork(env, Date.parse('2027-01-31T12:00:00Z'));
    const state = db.db.prepare('SELECT * FROM scheduler_state').get();
    assert.equal(state.policy_month, '2027-01');
    assert.equal(state.policy_active, 1);
    assert.equal(state.gmail_cycle, cycle);
  } finally { globalThis.fetch = original; db.db.close(); }
});
test('brochure upgrades continue between monthly policy cycles', async () => {
  const db = new D1(), original = globalThis.fetch;
  db.db.exec(readFileSync(new URL('../migrations/0001_catalog.sql', import.meta.url), 'utf8'));
  const now = Date.parse('2027-01-30T12:00:00Z');
  for (const source of SOURCES) db.db.prepare('INSERT INTO sources(source_key,last_success_at,next_check_at) VALUES(?,?,?)')
    .run(source.key, now, now + 86400000);
  const listing = { id: '512N277V03', uin: '512N277V03', status: 'Listed', productUrl: 'https://licindia.in/web/guest/test' };
  db.db.prepare(`INSERT INTO plans(id,name,category,status,listing_json,listing_hash,first_seen_at,last_seen_at,details_checked_at,next_detail_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(listing.id, 'Test', 'Endowment', 'Listed', JSON.stringify(listing), 'old', now, now, now - 1000, now + 86400000);
  globalThis.fetch = async () => new Response('<main>No brochure available</main>');
  try {
    await scheduledWork({ DB: db }, now);
    const row = db.db.prepare('SELECT details_json FROM plans').get();
    assert.equal(JSON.parse(row.details_json).brochureExtractionVersion, 4);
    assert.equal(db.db.prepare('SELECT policy_active FROM scheduler_state').get().policy_active, 0);
  } finally { globalThis.fetch = original; db.db.close(); }
});
test('email OTP registration and Google-only sign-in', async () => {
  const db = new D1(), original = globalThis.fetch;
  const env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret', RESEND_API_KEY: 'test',
    GOOGLE_SIGNIN_REDIRECT_URI: 'https://app.example/auth/signin/callback' };
  let code;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com')) {
      const mail = JSON.parse(options.body);
      assert.equal(mail.from, 'no-reply@adityakr1108.tech');
      code = mail.text.match(/\d{6}/)[0]; return Response.json({ id: 'test' });
    }
    if (String(url).includes('oauth2.googleapis.com')) return Response.json({ access_token: 'test' });
    return Response.json({ email: 'agent@example.com', email_verified: true });
  };
  const req = (path, body, cookie) => new Request('https://app.example' + path, body ? {
    method: 'POST', headers: { Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio' }, body: JSON.stringify(body)
  } : { headers: cookie ? { Cookie: cookie } : {} });
  try {
    assert.equal((await authRoute(req('/api/auth/signup', { email: 'agent@example.com', name: 'Agent', clientId: 'LIC123', mobile: '9876543210' }), env)).status, 200);
    assert.equal((await authRoute(req('/api/auth/verify', { email: 'agent@example.com', code }), env)).status, 200);
    const start = await authRoute(req('/auth/signin'), env);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const flow = start.headers.get('set-cookie').split(';')[0];
    const callback = await authRoute(req('/auth/signin/callback?state=' + state + '&code=test', null, flow), env);
    const session = callback.headers.getSetCookie().find(c => c.startsWith('__Host-app_session=')).split(';')[0];
    assert.equal(await appSession(req('/', null, session), env), 'agent@example.com');
  } finally { globalThis.fetch = original; db.db.close(); }
});
function samplePdf(text) {
  const content = 'BT /F1 12 Tf 50 750 Td (' + text + ') Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(content) + ' >>\nstream\n' + content + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n', offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf)); pdf += (i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n';
  }
  const start = Buffer.byteLength(pdf);
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(pdf + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF').toString('base64url');
}
test('matches the exact LIC sender and classifies known and unknown subjects', () => {
  assert.equal(senderMatches('LIC <automailer.sdc@licindia.com>'), true);
  assert.equal(senderMatches('automailer.sdc@licindia.com.evil.example'), false);
  assert.equal(senderMatches('automailer.sdc@licindia.com <other@example.com>'), false);
  assert.equal(reportType('Agency Commission Bill for Agent'), 'Commission bill');
  assert.equal(reportType('Premium Due List For The Agent'), 'Premium due list');
  assert.equal(reportType('New report format'), 'Other LIC report');
  assert.deepEqual(reportHints('123456789 Rs. 12,500').policies, ['123456789']);
});
test('reviewed drafts create isolated client portfolios with multiple policies', async () => {
  const db = new D1();
  const env = { DB: db, GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const agent = 'one@example.com', other = 'two@example.com';
  db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(agent, agent);
  db.db.prepare('INSERT INTO agents(id,email,created_at) VALUES (?,?,0)').run(other, other);
  const call = (path, who, data) => portfolioRoute(new Request('https://app.example' + path, data ? {
    method: 'POST', headers: { Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio' },
    body: JSON.stringify(data)
  } : {}), env, who);
  try {
    const source = 'Client ID: C001\nClient Name: Sample Person\nPolicy Number: 123456789\nPremium Amount: 12000\nPremium Due Date: 2027-01-10';
    assert.equal(labelledDrafts(source)[0].clientName, 'Sample Person');
    assert.equal(labelledDrafts('123456789 arbitrary table').length, 0);
    await db.batch(await draftStatements(env, agent, 'msg1', { documents: [{ text: source }] }, false));
    await db.batch(await draftStatements(env, agent, 'msg2', { documents: [{ text: source.replace('123456789', '123456780') }] }, false));
    const drafts = (await (await call('/api/portfolio/drafts', agent)).json()).drafts;
    assert.equal(drafts.length, 2);
    assert.equal((await call('/api/portfolio/drafts/' + drafts[0].id, other, { fields: drafts[0].fields })).status, 404);
    for (const draft of drafts) assert.equal((await call('/api/portfolio/drafts/' + draft.id, agent, { fields: draft.fields })).status, 200);
    const result = await (await call('/api/portfolio/clients?q=Sample', agent)).json();
    assert.equal(result.clients.length, 1);
    assert.equal(result.clients[0].policies.length, 2);
    assert.equal((await (await call('/api/portfolio/clients?q=Sam', agent)).json()).clients.length, 1);
    assert.equal((await (await call('/api/portfolio/clients?q=123456789', agent)).json()).clients.length, 1);
    assert.equal((await (await call('/api/portfolio/clients?suggest=1&q=1234567', agent)).json()).clients.length, 1);
    db.db.prepare('DELETE FROM portfolio_search WHERE agent_id=?').run(agent);
    db.db.prepare('UPDATE client_policies SET prefix_indexed=0 WHERE agent_id=?').run(agent);
    await indexPolicyPrefixes(env);
    assert.equal((await (await call('/api/portfolio/clients?suggest=1&q=1234567', agent)).json()).clients.length, 1);
    assert.equal((await (await call('/api/portfolio/clients?suggest=1&q=1234567', other)).json()).clients.length, 0);
    assert.equal((await (await call('/api/portfolio/clients', other)).json()).clients.length, 0);
    assert.ok(!db.db.prepare('SELECT profile_cipher FROM clients').get().profile_cipher.includes('Sample Person'));
    await db.batch(await draftStatements(env, agent, 'msg3', { documents: [{ text: 'Policy Number: 123456781' }] }, false));
    const extra = (await (await call('/api/portfolio/drafts', agent)).json()).drafts[0];
    assert.equal((await call('/api/portfolio/drafts/' + extra.id, agent, {
      fields: { ...extra.fields, clientName: 'Sample Person', existingClientId: result.clients[0].id }
    })).status, 200);
    assert.equal((await (await call('/api/portfolio/clients', agent)).json()).clients[0].policies.length, 3);
  } finally { db.db.close(); }
});
test('OAuth, encrypted import, PDF extraction and per-account isolation', async () => {
  const db = new D1(), original = globalThis.fetch;
  const env = { DB: db, GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_REDIRECT_URI: 'https://app.example/auth/google/callback',
    GOOGLE_ALLOWED_EMAILS: 'one@example.com,two@example.com', GMAIL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  env.OCR_SERVICE_URL = 'https://ocr.example/ocr'; env.OCR_SERVICE_TOKEN = 'test-token';
  const pdf = samplePdf('123456789 Customer Rs. 12500');
  let historyCalls = 0, refreshCalls = 0, scanned = false, ocrCalls = 0;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    if (url.hostname === 'ocr.example') {
      ocrCalls++;
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      return Response.json({ text: 'Client Name: Sample Person\\nPolicy Number: 123456789' });
    }
    if (url.hostname === 'oauth2.googleapis.com') {
      const body = new URLSearchParams(options.body);
      if (body.get('grant_type') === 'refresh_token') refreshCalls++;
      const id = body.get('code') || body.get('refresh_token');
      return Response.json({ access_token: id, refresh_token: id, expires_in: 3600 });
    }
    if (url.pathname.endsWith('/profile')) {
      const id = options.headers.Authorization.split(' ')[1];
      return Response.json({ emailAddress: id + '@example.com', historyId: '100' });
    }
    if (url.pathname.endsWith('/history')) {
      historyCalls++;
      return Response.json({ historyId: '101', history: [{ labelsAdded: [
        { message: { id: 'msg1' } }, { message: { id: 'unrelated' } }
      ] }] });
    }
    if (url.pathname.endsWith('/messages')) {
      assert.ok(url.searchParams.get('q').includes('from:automailer.sdc@licindia.com'));
      return Response.json({ messages: [{ id: 'msg1' }, { id: 'spoof' }] });
    }
    if (url.pathname.endsWith('/attachments/att')) return Response.json({ data: scanned ? samplePdf(' ') : pdf });
    const spoof = url.pathname.endsWith('/spoof');
    return Response.json({ internalDate: '1760000000000', payload: { headers: [
      { name: 'From', value: spoof ? 'other@example.com' : 'LIC <automailer.sdc@licindia.com>' },
      { name: 'Subject', value: 'Premium Due List' }
    ], parts: [{ mimeType: 'application/pdf', filename: 'due.pdf', body: { attachmentId: 'att', size: 1000 } }] } });
  };
  const request = (path, cookie, method = 'GET') => new Request('https://app.example' + path, {
    method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method === 'POST' ? { Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio' } : {}) }
  });
  async function login(id) {
    const email = id + '@example.com', sid = 'session-' + id;
    db.db.prepare('INSERT INTO registrations VALUES (?,?,0)').run(email,
      await seal(env, JSON.stringify({ name: id, clientId: id, mobile: '9876543210' }), 'registration:' + email));
    db.db.prepare('INSERT INTO app_sessions VALUES (?,?,?)').run(createHash('sha256').update(sid).digest('base64url'), email, Date.now() + 86400000);
    const appCookie = '__Host-app_session=' + sid;
    const start = await gmailRoute(request('/auth/google', appCookie), env);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const flow = start.headers.get('set-cookie').split(';')[0];
    const callback = await gmailRoute(request('/auth/google/callback?state=' + state + '&code=' + id, flow + '; ' + appCookie), env);
    assert.equal(callback.headers.get('location'), '/workspace?auth=connected');
    return appCookie;
  }
  try {
    const one = await login('one'), two = await login('two');
    assert.equal((await gmailState(request('/', one), env)).account, 'one@example.com');
    await runGmailTick(env);
    const ownSearch = await (await gmailRoute(request('/api/gmail/reports?policy=123456789', one), env)).json();
    const otherSearch = await (await gmailRoute(request('/api/gmail/reports?policy=123456789', two), env)).json();
    assert.equal(ownSearch.reports.length, 1);
    assert.equal(otherSearch.reports.length, 0);
    await db.prepare('UPDATE gmail_accounts SET next_sync_at=0').run();
    await db.prepare('UPDATE gmail_accounts SET access_expires=0 WHERE email=?').bind('one@example.com').run();
    await runGmailTick(env);
    await db.prepare('UPDATE gmail_accounts SET next_sync_at=0').run();
    await runGmailTick(env);
    assert.ok(historyCalls > 0);
    assert.ok(refreshCalls > 0);
    const account = db.db.prepare('SELECT history_id,last_error FROM gmail_accounts WHERE email=?').get('one@example.com');
    assert.equal(account.history_id, '101');
    assert.equal(account.last_error, null);
    const stored = db.db.prepare('SELECT * FROM gmail_reports WHERE email=?').all('one@example.com');
    assert.equal(stored.length, 1);
    assert.ok(!stored[0].report_cipher.includes('123456789'));
    const detail = await (await gmailRoute(request('/api/gmail/reports/msg1', one), env)).json();
    assert.deepEqual(detail.hints.policies, ['123456789']);
    assert.ok(detail.documents[0].text.includes('Customer'));
    const settingsRequest = new Request('https://app.example/api/portfolio/settings', {
      method: 'POST', headers: { Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio' },
      body: JSON.stringify({ ocrEnabled: true })
    });
    assert.equal((await portfolioRoute(settingsRequest, env, 'one@example.com')).status, 200);
    scanned = true;
    await db.prepare('INSERT INTO gmail_jobs(email,message_id,reprocess) VALUES (?,?,1)').bind('one@example.com', 'msg1').run();
    await db.prepare('UPDATE gmail_accounts SET next_sync_at=0 WHERE email=?').bind('one@example.com').run();
    await runGmailTick(env, Date.now(), 'one@example.com');
    assert.equal(ocrCalls, 1);
    const ocrReport = await (await gmailRoute(request('/api/gmail/reports/msg1', one), env)).json();
    assert.ok(ocrReport.documents[0].warning.includes('OCR'));
    assert.equal((await gmailRoute(request('/api/gmail/reports/msg1', null), env)).status, 401);
    const other = await (await gmailRoute(request('/api/gmail/reports', two), env)).json();
    assert.ok(other.reports.length <= 1);
    await gmailRoute(request('/api/gmail/disconnect', one, 'POST'), env);
    assert.equal((await gmailRoute(request('/api/gmail/reports/msg1', one), env)).status, 401);
    assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM gmail_reports WHERE email=?').get('one@example.com').n, 0);
  } finally { globalThis.fetch = original; db.db.close(); }
});
