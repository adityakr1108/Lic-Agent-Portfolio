const DAY = 86400000;
// Each small message normally costs a write, read and delete. Leave headroom
// for retries and other queues sharing the account's free allowance.
export const DAILY_MESSAGE_BUDGET = 2500;
const dayOf = now => Math.floor(now / DAY);
const nextDay = now => (dayOf(now) + 1) * DAY;
const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();

export async function queueDispatchReady(env, now = Date.now()) {
  const state = await one(env.DB, 'SELECT utc_day,reserved,paused_until FROM queue_dispatch_budget WHERE id=1');
  return !state || (state.paused_until <= now && (state.utc_day !== dayOf(now) || state.reserved < DAILY_MESSAGE_BUDGET));
}

export function isQueueDailyLimit(error) {
  return [error, error?.cause].some(e => e && (String(e.code) === '10253' || /\b10253\b|daily write operations limit|free tier limit exceeded/i.test(String(e.message || e))));
}

// Reserve before sending. A failed or ambiguous send keeps its reservation,
// since some messages might already have been accepted.
export async function sendQueueMessages(env, messages, now = Date.now()) {
  if (!messages.length) return true;
  if (messages.length > 100) throw new RangeError('Queue batch exceeds 100 messages.');
  const day = dayOf(now);
  const reserved = await one(env.DB, `INSERT INTO queue_dispatch_budget(id,utc_day,reserved,paused_until) VALUES (1,?,?,0)
    ON CONFLICT(id) DO UPDATE SET utc_day=excluded.utc_day,
      reserved=CASE WHEN queue_dispatch_budget.utc_day=excluded.utc_day THEN queue_dispatch_budget.reserved+excluded.reserved ELSE excluded.reserved END,
      paused_until=0
    WHERE queue_dispatch_budget.paused_until<=? AND
      (queue_dispatch_budget.utc_day<>excluded.utc_day OR queue_dispatch_budget.reserved+excluded.reserved<=?)
    RETURNING id`, day, messages.length, now, DAILY_MESSAGE_BUDGET);
  if (!reserved) {
    await one(env.DB, `UPDATE queue_dispatch_budget SET paused_until=? WHERE id=1 AND utc_day=?
      AND reserved+?>? AND paused_until<=? RETURNING id`, nextDay(now), day, messages.length, DAILY_MESSAGE_BUDGET, now);
    return false;
  }
  try {
    await env.GMAIL_QUEUE.sendBatch(messages);
    return true;
  } catch (error) {
    if (!isQueueDailyLimit(error)) throw error;
    await one(env.DB, 'UPDATE queue_dispatch_budget SET paused_until=MAX(paused_until,?) WHERE id=1 RETURNING id', nextDay(now));
    console.warn('Queue daily allowance reached; dispatch paused until the next UTC day.');
    return false;
  }
}
