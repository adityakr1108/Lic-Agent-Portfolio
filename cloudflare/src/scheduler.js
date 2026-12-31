import { runTick } from './pipeline.js';
import { runGmailTick, advanceManualSync } from './gmail.js';
import { SOURCES } from './source.js';
import { advancePortfolioImports, indexPolicyPrefixes } from './portfolio.js';

const DAY = 86400000;
const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();
// One indexed readiness check keeps idle cron ticks from running every dispatcher.
export async function hasScheduledWork(db, now = Date.now()) {
  const date = new Date(now), month = date.toISOString().slice(0, 7);
  const policyTick = Math.floor(now / 60000) % 5 === 0;
  const lastDay = date.getUTCDate() === new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const state = await one(db, `SELECT 1 AS ready FROM scheduler_state WHERE id=1 AND (
    gmail_active=1 OR gmail_cycle<? OR
    (? AND (policy_active=1 OR catalog_check_at<=? OR (? AND policy_month IS NOT ?))))`,
    Math.floor(now / (3 * DAY)), Number(policyTick), now, Number(lastDay), month);
  if (state) return true;
  const jobs = await one(db, `SELECT 1 AS ready WHERE
    EXISTS(SELECT 1 FROM gmail_accounts WHERE manual_requested_at IS NOT NULL AND next_sync_at<=? AND lease_until<=?) OR
    EXISTS(SELECT 1 FROM gmail_jobs WHERE dispatched_at<? AND next_at<=? AND lease_until<=?) OR
    EXISTS(SELECT 1 FROM portfolio_imports WHERE state='pending' AND lease_until<=?) OR
    EXISTS(SELECT 1 FROM portfolio_entries WHERE link_checked=0 LIMIT 1) OR
    EXISTS(SELECT 1 FROM client_policies WHERE prefix_indexed=0 LIMIT 1) OR
    EXISTS(SELECT 1 FROM payment_backfill_state WHERE id=1 AND done=0) OR
    EXISTS(SELECT 1 FROM payment_activity_index x
      JOIN portfolio_entries e ON e.agent_id=x.agent_id AND e.id=x.entry_id
      JOIN gmail_reports r ON r.email=e.agent_id AND r.message_id=e.message_id
      LEFT JOIN portfolio_imports p ON p.agent_id=e.agent_id AND p.message_id=e.message_id
      WHERE x.group_key IS NULL AND x.dispatched_at<? AND e.generation=COALESCE(p.active_generation,0)
        AND r.report_type IN ('Commission bill','Premium due list'))`,
    now, now, now - 600000, now, now, now, now - 600000);
  return Boolean(jobs);
}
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
  if (policyTick && !state.policy_active && state.catalog_check_at <= now) {
    const initialized = await one(db, 'SELECT COUNT(*) AS n FROM sources WHERE last_success_at IS NOT NULL');
    const pendingUpgrade = await one(db, `SELECT COUNT(*) AS n FROM plans WHERE
      (next_detail_at<=? AND COALESCE(json_extract(details_json,'$.brochureExtractionVersion'),0)<2) OR
      (details_checked_at IS NOT NULL AND detail_failures=0
       AND COALESCE(json_extract(details_json,'$.brochureExtractionVersion'),0)<2
       AND (json_extract(listing_json,'$.productUrl') IS NOT NULL OR json_array_length(listing_json,'$.inlineDocuments')>0))`, now);
    const pending = initialized.n < SOURCES.length || pendingUpgrade.n;
    if (pending) await runTick(db, now);
    await run(db, 'UPDATE scheduler_state SET catalog_check_at=? WHERE id=1', now + (pending ? 300000 : 6 * 3600000));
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
