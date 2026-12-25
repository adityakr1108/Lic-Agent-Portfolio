import { runTick } from './pipeline.js';
import { authRoute } from './auth.js';
import { scheduledWork } from './scheduler.js';
import { gmailRoute, gmailState, dispatchGmailJobs, consumeGmailJob, session } from './gmail.js';
import { portfolioRoute } from './portfolio.js';
import { dispatchPortfolioImports, consumePortfolioImport, dispatchPortfolioLinks, consumePortfolioLinks } from './portfolio.js';
import { runNavTick, navRoute } from './nav.js';
import { advisorRoute } from './advisor.js';

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results || [];
function publicPlan(row) {
  const listing = JSON.parse(row.listing_json);
  const details = JSON.parse(row.details_json);
  return { ...listing, ...details, documents: details.documents || listing.inlineDocuments || [], facts: details.facts || [],
    detailState: details.facts?.length ? 'Structured facts available' : details.documents?.length ? 'Official documents linked' : 'Source links only' };
}
async function authorized(request, env) {
  const expected = env.PIPELINE_ADMIN_TOKEN;
  const supplied = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!expected || !supplied) return false;
  const encode = s => new TextEncoder().encode(s);
  const [a, b] = await Promise.all([expected, supplied].map(s => crypto.subtle.digest('SHA-256', encode(s))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
export default {
  async scheduled(controller, env) {
    try { await runNavTick(env.DB, controller.scheduledTime); }
    catch { console.error('NAV schedule will be retried.'); }
    await scheduledWork(env, controller.scheduledTime);
    await dispatchGmailJobs(env);
    await dispatchPortfolioImports(env);
    await dispatchPortfolioLinks(env);
  },
  async queue(batch, env) {
    for (const message of batch.messages) {
      try {
        if (message.body?.kind === 'portfolio') await consumePortfolioImport(env, message.body.id);
        else if (message.body?.kind === 'portfolio-links') await consumePortfolioLinks(env);
        else if (message.body?.kind === 'gmail') await consumeGmailJob(env, message.body.id);
        message.ack();
      }
      catch { message.retry({ delaySeconds: 60 }); }
    }
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/nav') && request.method === 'GET') {
        const response = await navRoute(env.DB, url);
        if (response) return response;
      }
      if (url.pathname.startsWith('/api/auth/') || url.pathname.startsWith('/auth/signin')) {
        const response = await authRoute(request, env);
        if (response) return response;
      }
      if (url.pathname === '/api/advisor/recommend') return await advisorRoute(request, env);
      if (url.pathname.startsWith('/api/portfolio/')) {
        return await portfolioRoute(request, env, await session(request, env));
      }
      if (url.pathname.startsWith('/auth/') || url.pathname.startsWith('/api/gmail/')) {
        const response = await gmailRoute(request, env, ctx);
        if (response) return response;
      }
      if (url.pathname === '/api/state' && request.method === 'GET') {
        const state = await gmailState(request, env);
        return json(state);
      }
      if (url.pathname === '/api/schemes' && request.method === 'GET') {
        const rows = await all(env.DB, 'SELECT * FROM plans ORDER BY CASE status WHEN \'Listed\' THEN 0 WHEN \'Withdrawn\' THEN 1 ELSE 2 END,category,name');
        const sources = await all(env.DB, 'SELECT source_key,last_success_at,last_error FROM sources');
        const errors = sources.filter(s => s.last_error).map(s => s.source_key + ': ' + s.last_error);
        const detailErrors = await all(env.DB, 'SELECT id,detail_error FROM plans WHERE detail_error IS NOT NULL LIMIT 100');
        errors.push(...detailErrors.map(r => r.id + ': ' + r.detail_error));
        const last = Math.max(0, ...sources.map(s => s.last_success_at || 0));
        const records = rows.map(publicPlan);
        const candidates = records.filter(r => r.productUrl || r.inlineDocuments?.length);
        const brochureProgress = { total: candidates.length, checked: candidates.filter(r => r.brochureExtractionVersion >= 4).length,
          extracted: records.filter(r => r.selectedBrochure && (r.brochureProfile?.fields?.length || r.brochureProfile?.sections?.length
            || r.premiumExamples?.length || r.benefitIllustrations?.length)).length };
        return json({ records, brochureProgress, syncedAt: last ? new Date(last).toISOString() : null,
          warnings: errors, sync: { running: false, error: null }, scheduled: true });
      }
      const history = url.pathname.match(/^\/api\/schemes\/history\/([A-Z0-9-]{8,40})$/i);
      if (history && request.method === 'GET') {
        const rows = await all(env.DB, 'SELECT kind,observed_at,snapshot_json FROM plan_revisions WHERE plan_id=? ORDER BY id DESC LIMIT 50', history[1]);
        return json({ revisions: rows.map(r => ({ kind: r.kind, observedAt: new Date(r.observed_at).toISOString(), snapshot: JSON.parse(r.snapshot_json) })) });
      }
      if (url.pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
      return env.ASSETS.fetch(request);
    } catch (error) {
      console.error('Request failed');
      return json({ error: 'Request could not be completed.' }, 500);
    }
  }
};
