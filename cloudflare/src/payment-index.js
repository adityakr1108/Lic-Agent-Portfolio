import { indexKey, indexHash, open } from './vault.js';
import { activityFields, isClientActivity } from './report-tables.js';
import { queueDispatchReady, sendQueueMessages } from './queue-dispatch.js';

const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const one = (db, sql, ...args) => stmt(db, sql, ...args).first();
const all = async (db, sql, ...args) => (await stmt(db, sql, ...args).all()).results || [];
const str = value => String(value ?? '').trim();
const lower = value => str(value).toLowerCase();
const upper = value => str(value).toUpperCase();
const amount = value => {
  const raw = str(value);
  if (!raw) return '';
  const n = Number(raw.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? String(n) : raw.toLowerCase();
};
const dateKey = value => {
  const raw = str(value);
  const m = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : lower(raw);
};
export function paymentDate(value) {
  const s = str(value);
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
  m = s.match(/^(\d{4})-(\d{1,2})$/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, 1);
  m = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return Date.UTC(+m[2], +m[1] - 1, 1);
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

// Only ordering dates and opaque grouping keys are stored alongside the encrypted entry.
export async function indexPayment(env, agent, id, messageId, type, input) {
  if (!['Commission bill', 'Premium due list'].includes(type)) return;
  if (!isClientActivity(input, type)) {
    await stmt(env.DB, `INSERT INTO payment_activity_index(agent_id,entry_id,group_key) VALUES (?,?,'!excluded')
      ON CONFLICT(agent_id,entry_id) DO UPDATE SET group_key='!excluded'`, agent, id).run();
    return;
  }
  const f = activityFields(input, type), key = await indexKey(env);
  const hash = value => indexHash(key, agent, 'payment-index:' + value);
  const policy = upper(f.policyNumber);
  let group, match = null, period = null, adjustment = null, branch = null;
  if (type === 'Premium due list') {
    const due = lower(f.dueDate || f.dueMonth || f.reportDueDate);
    if (policy && due) group = ['due', policy, lower(f.planTerm), lower(f.frequency), due,
      amount(f.premiumAmount), str(f.dueCount), amount(f.totalPremium)];
  } else {
    const p = dateKey(f.reportDueDate), a = dateKey(f.adjustmentDate);
    const paid = amount(f.paidAmount), commission = amount(f.commissionAmount), b = upper(f.branchCode);
    if (policy && (p || a) && paid && commission) {
      match = await hash(JSON.stringify(['commission-match', policy, paid, commission]));
      [period, adjustment, branch] = await Promise.all([p, a, b].map(v => v ? hash('part:' + v) : null));
      const candidates = await all(env.DB, `SELECT group_key,period_key,adjustment_key,branch_key
        FROM payment_activity_index WHERE agent_id=? AND match_key=? AND group_key IS NOT NULL LIMIT 100`, agent, match);
      const compatible = candidates.find(c => (!branch || !c.branch_key || branch === c.branch_key)
        && (!period || !c.period_key || period === c.period_key)
        && (!adjustment || !c.adjustment_key || adjustment === c.adjustment_key)
        && ((period && period === c.period_key) || (adjustment && adjustment === c.adjustment_key)));
      if (compatible) group = compatible.group_key;
      else group = ['commission', policy, p, a, b, paid, commission];
    }
  }
  const groupKey = typeof group === 'string' ? group : await hash(JSON.stringify(group || ['entry', messageId, type, id]));
  await stmt(env.DB, `INSERT INTO payment_activity_index(agent_id,entry_id,group_key,match_key,period_key,adjustment_key,branch_key,due_ms)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(agent_id,entry_id) DO UPDATE SET
    group_key=excluded.group_key,match_key=excluded.match_key,period_key=excluded.period_key,
    adjustment_key=excluded.adjustment_key,branch_key=excluded.branch_key,due_ms=excluded.due_ms`,
    agent, id, groupKey, match, period, adjustment, branch, paymentDate(f.reportDueDate || f.dueDate || f.dueMonth)).run();
}

const activeJoin = `FROM portfolio_entries e JOIN gmail_reports r ON r.email=e.agent_id AND r.message_id=e.message_id
  LEFT JOIN portfolio_imports p ON p.agent_id=e.agent_id AND p.message_id=e.message_id`;
const activeWhere = `e.generation=COALESCE(p.active_generation,0) AND r.report_type IN ('Commission bill','Premium due list')`;

export async function paymentIndexPending(db, agent) {
  const state = await one(db, 'SELECT done FROM payment_backfill_state WHERE id=1');
  if (!state?.done) return true;
  return Boolean(await one(db, `SELECT 1 AS pending FROM payment_activity_index x
    JOIN portfolio_entries e ON e.agent_id=x.agent_id AND e.id=x.entry_id
    JOIN gmail_reports r ON r.email=e.agent_id AND r.message_id=e.message_id
    LEFT JOIN portfolio_imports p ON p.agent_id=e.agent_id AND p.message_id=e.message_id
    WHERE x.agent_id=? AND x.group_key IS NULL AND ${activeWhere} LIMIT 1`, agent));
}

export async function indexedPaymentPage(env, agent, sort, offset, reportType = '', size = 5) {
  const order = sort === 'due-asc' ? 'due_ms IS NULL,due_ms ASC,received_at DESC,entry_id DESC'
    : sort === 'due-desc' ? 'due_ms IS NULL,due_ms DESC,received_at DESC,entry_id DESC'
    : sort === 'oldest' ? 'received_at ASC,entry_id ASC' : 'received_at DESC,entry_id DESC';
  size = [20, 50].includes(size) ? size : 5;
  const groups = await all(env.DB, `WITH ranked AS (
    SELECT x.group_key,x.due_ms,e.received_at,e.id AS entry_id,
      ROW_NUMBER() OVER (PARTITION BY x.group_key ORDER BY e.received_at DESC,e.id DESC) AS rn,
      COUNT(*) OVER (PARTITION BY x.group_key) AS copies
    ${activeJoin} JOIN payment_activity_index x ON x.agent_id=e.agent_id AND x.entry_id=e.id
    WHERE e.agent_id=? AND ${activeWhere} AND (?='' OR r.report_type=?)
      AND x.group_key IS NOT NULL AND x.group_key<>'!excluded')
    SELECT * FROM ranked WHERE rn=1 ORDER BY ${order} LIMIT ? OFFSET ?`, agent, reportType, reportType, size + 1, offset);
  const count = await one(env.DB, `SELECT COUNT(DISTINCT x.group_key) AS n ${activeJoin}
    JOIN payment_activity_index x ON x.agent_id=e.agent_id AND x.entry_id=e.id
    WHERE e.agent_id=? AND ${activeWhere} AND (?='' OR r.report_type=?)
      AND x.group_key IS NOT NULL AND x.group_key<>'!excluded'`, agent, reportType, reportType);
  const more = groups.length > size;
  const page = groups.slice(0, size);
  if (!page.length) return { entries: [], total: count?.n || 0, more, nextOffset: null, indexing: await paymentIndexPending(env.DB, agent) };
  const members = await all(env.DB, `WITH ranked_members AS (
    SELECT e.*,r.report_type,x.group_key,ROW_NUMBER() OVER (PARTITION BY x.group_key ORDER BY e.received_at DESC,e.id DESC) AS rn
    ${activeJoin} JOIN payment_activity_index x ON x.agent_id=e.agent_id AND x.entry_id=e.id
    WHERE e.agent_id=? AND ${activeWhere} AND x.group_key IN (SELECT value FROM json_each(?)))
    SELECT * FROM ranked_members WHERE rn<=2 ORDER BY received_at DESC,id DESC`, agent, JSON.stringify(page.map(g => g.group_key)));
  const byGroup = new Map();
  for (const member of members) {
    if (!byGroup.has(member.group_key)) byGroup.set(member.group_key, []);
    byGroup.get(member.group_key).push(member);
  }
  const entries = [];
  for (const group of page) {
    const groupMembers = byGroup.get(group.group_key) || [];
    const row = groupMembers[0];
    if (!row) continue;
    const data = JSON.parse(await open(env, row.data_cipher, 'entry:' + agent + ':' + row.id));
    const fields = activityFields(data.fields || {}, row.report_type);
    for (const member of groupMembers.slice(1)) {
      const other = JSON.parse(await open(env, member.data_cipher, 'entry:' + agent + ':' + member.id));
      const extra = activityFields(other.fields || {}, member.report_type);
      for (const [key, value] of Object.entries(extra)) if (fields[key] == null || fields[key] === '') fields[key] = value;
      const variants = [...new Set([...(fields.commissionVariants || []),
        fields.estimatedCommission ?? fields.commissionAmount, extra.estimatedCommission ?? extra.commissionAmount]
        .filter(v => v != null && v !== '').map(amount))];
      if (variants.length > 1) fields.commissionVariants = variants;
    }
    entries.push({ ...data, id: row.id, messageId: row.message_id, receivedAt: row.received_at,
      type: row.report_type, fields,
      ...(group.copies > 1 ? { duplicateReportCount: group.copies } : {}) });
  }
  return { entries, total: count?.n || 0, more, nextOffset: more ? offset + size : null, indexing: await paymentIndexPending(env.DB, agent) };
}

// Existing entries are indexed incrementally through the queue after deployment.
export async function dispatchPaymentIndexes(env) {
  if (!env.GMAIL_QUEUE || !await queueDispatchReady(env)) return;
  const state = await one(env.DB, 'SELECT revision,done FROM payment_backfill_state WHERE id=1');
  if (state && !state.done) {
    const result = await stmt(env.DB, `INSERT OR IGNORE INTO payment_activity_index(agent_id,entry_id)
      SELECT e.agent_id,e.id ${activeJoin}
      LEFT JOIN payment_activity_index x ON x.agent_id=e.agent_id AND x.entry_id=e.id
      WHERE ${activeWhere} AND x.entry_id IS NULL LIMIT 100`).run();
    if ((result.meta?.changes ?? 100) < 100) {
      // An import may have activated while the scan ran. Keep the backfill dirty in that case.
      await stmt(env.DB, 'UPDATE payment_backfill_state SET done=1 WHERE id=1 AND revision=?', state.revision).run();
    }
  }
  const now = Date.now();
  const jobs = await all(env.DB, `SELECT x.dispatch_id FROM payment_activity_index x
    JOIN portfolio_entries e ON e.agent_id=x.agent_id AND e.id=x.entry_id
    JOIN gmail_reports r ON r.email=e.agent_id AND r.message_id=e.message_id
    LEFT JOIN portfolio_imports p ON p.agent_id=e.agent_id AND p.message_id=e.message_id
    WHERE x.group_key IS NULL AND x.dispatched_at<? AND ${activeWhere} LIMIT 20`, now - 600000);
  if (!jobs.length) return;
  const ids = JSON.stringify(jobs.map(j => j.dispatch_id));
  await stmt(env.DB, `UPDATE payment_activity_index SET dispatched_at=?
    WHERE dispatch_id IN (SELECT value FROM json_each(?))`, now, ids).run();
  try {
    if (!await sendQueueMessages(env, jobs.map(j => ({ body: { kind: 'payment-index', id: j.dispatch_id } })), now))
      await stmt(env.DB, `UPDATE payment_activity_index SET dispatched_at=0
        WHERE dispatch_id IN (SELECT value FROM json_each(?))`, ids).run();
  }
  catch (error) {
    await stmt(env.DB, `UPDATE payment_activity_index SET dispatched_at=0
      WHERE dispatch_id IN (SELECT value FROM json_each(?))`, ids).run();
    throw error;
  }
}

export async function consumePaymentIndex(env, dispatchId) {
  if (!/^[a-f0-9]{32}$/.test(dispatchId || '')) return;
  const row = await one(env.DB, `SELECT e.*,r.report_type ${activeJoin}
    JOIN payment_activity_index x ON x.agent_id=e.agent_id AND x.entry_id=e.id
    WHERE x.dispatch_id=? AND x.group_key IS NULL AND ${activeWhere}`, dispatchId);
  if (!row) return;
  const data = JSON.parse(await open(env, row.data_cipher, 'entry:' + row.agent_id + ':' + row.id));
  await indexPayment(env, row.agent_id, row.id, row.message_id, row.report_type, data.fields || {});
}
