import { runTick } from './pipeline.js';
import { runGmailTick, advanceManualSync } from './gmail.js';
import { SOURCES } from './source.js';
import { advancePortfolioImports, indexPolicyPrefixes } from './portfolio.js';

const DAY = 86400000;
const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();
export async function scheduledWork(env, now = Date.now()) {
  const db = env.DB, date = new Date(now);
  try { await indexPolicyPrefixes(env); }
  catch { console.error('Policy suggestion indexing will be retried.'); }
  try { await advancePortfolioImports(env, null, 5); }
  catch { console.error('Portfolio import will be retried.'); }
  const month = date.toISOString().slice(0, 7);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  // Start once on the last UTC day. Continue small batches until the crawl finishes.
  const policyTick = Math.floor(now / 60000) % 5 === 0;
  if (policyTick && date.getUTCDate() === lastDay) {
    await run(db, `UPDATE scheduler_state SET policy_month=?,policy_started=?,policy_active=1
      WHERE id=1 AND (policy_month IS NULL OR policy_month<>?) AND policy_active=0`, month, now, month);
  }
  let state = await one(db, 'SELECT * FROM scheduler_state WHERE id=1');
  // Continue initial imports and extraction upgrades between monthly cycles.
  if (policyTick && !state.policy_active) {
    const initialized = await one(db, 'SELECT COUNT(*) AS n FROM sources WHERE last_success_at IS NOT NULL');
    const pendingUpgrade = await one(db, `SELECT COUNT(*) AS n FROM plans WHERE
      (next_detail_at<=? AND COALESCE(json_extract(details_json,'$.brochureExtractionVersion'),0)<2) OR
      (details_checked_at IS NOT NULL AND detail_failures=0
       AND COALESCE(json_extract(details_json,'$.brochureExtractionVersion'),0)<2
       AND (json_extract(listing_json,'$.productUrl') IS NOT NULL OR json_array_length(listing_json,'$.inlineDocuments')>0))`, now);
    if (initialized.n < SOURCES.length || pendingUpgrade.n) await runTick(db, now);
  }
  if (policyTick && state.policy_active) {
    if (!state.policy_initialized) {
      await db.batch([
        db.prepare('UPDATE sources SET next_check_at=0'),
        db.prepare('UPDATE plans SET next_detail_at=0'),
        db.prepare('UPDATE scheduler_state SET policy_initialized=1 WHERE id=1')
      ]);
    }
    await runTick(db, now);
    const sources = await one(db, 'SELECT COUNT(*) AS n FROM sources WHERE last_success_at>=?', state.policy_started);
    const plans = await one(db, 'SELECT COUNT(*) AS n FROM plans WHERE details_checked_at IS NULL OR details_checked_at<?', state.policy_started);
    if ((sources.n >= SOURCES.length && !plans.n) || now - state.policy_started > 7 * DAY) {
      await run(db, 'UPDATE scheduler_state SET policy_active=0,policy_initialized=0 WHERE id=1');
    }
  }
  // A new Gmail cycle starts every 72 hours, anchored to UTC epoch days.
  const cycle = Math.floor(now / (3 * DAY));
  const manual = await one(db, `SELECT email FROM gmail_accounts WHERE manual_requested_at IS NOT NULL
    AND next_sync_at<=? AND lease_until<=? AND email IN (SELECT gmail_email FROM gmail_links)
    ORDER BY manual_requested_at LIMIT 1`, now, now);
  if (manual) await advanceManualSync(env, manual.email, now);
  state = await one(db, 'SELECT * FROM scheduler_state WHERE id=1');
  if (state.gmail_cycle < cycle) {
    await db.batch([
      db.prepare('UPDATE gmail_accounts SET next_sync_at=0'),
      db.prepare('UPDATE scheduler_state SET gmail_cycle=?,gmail_started=?,gmail_active=1 WHERE id=1 AND gmail_cycle<?').bind(cycle, now, cycle)
    ]);
  }
  state = await one(db, 'SELECT * FROM scheduler_state WHERE id=1');
  if (state.gmail_active) {
    const account = await one(db, `SELECT email FROM gmail_accounts WHERE email IN (SELECT gmail_email FROM gmail_links) AND completed_cycle<? AND next_sync_at<=?
      AND lease_until<=? ORDER BY next_sync_at LIMIT 1`, state.gmail_cycle, now, now);
    if (account) {
      await runGmailTick(env, now, account.email);
      const pending = await one(db, 'SELECT COUNT(*) AS n FROM gmail_jobs WHERE email=?', account.email);
      await run(db, `UPDATE gmail_accounts SET completed_cycle=? WHERE email=? AND scan_started IS NULL
        AND last_sync_at>=? AND ?=0`, state.gmail_cycle, account.email, state.gmail_started, pending.n);
    }
    const remaining = await one(db, 'SELECT COUNT(*) AS n FROM gmail_accounts WHERE email IN (SELECT gmail_email FROM gmail_links) AND completed_cycle<?', state.gmail_cycle);
    if (!remaining.n) await run(db, 'UPDATE scheduler_state SET gmail_active=0 WHERE id=1');
  }
}
