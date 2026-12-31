import { runTick } from './pipeline.js';
import { authRoute } from './auth.js';
import { scheduledWork, hasScheduledWork } from './scheduler.js';
import { gmailRoute, gmailState, dispatchGmailJobs, consumeGmailJob, session } from './gmail.js';
import { portfolioRoute } from './portfolio.js';
import { dispatchPortfolioImports, consumePortfolioImport, dispatchPortfolioLinks, consumePortfolioLinks } from './portfolio.js';
import { dispatchPaymentIndexes, consumePaymentIndex } from './payment-index.js';
import { advisorRoute, premiumCalculatorRoute } from './advisor.js';
import { seal, open, indexKey, indexHash } from './vault.js';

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
async function portfolioGet(request, env, agent, ctx) {
  const url = new URL(request.url);
  const privateRead = request.method === 'GET' && /^\/api\/portfolio\/(?:activity|summary|clients)(?:\/|$)/.test(url.pathname);
  const redisUrl = String(env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN;
  const agentTag = privateRead ? await indexHash(await indexKey(env), agent, 'redis-cache-owner') : '';
  const revisionKey = 'policymitra:portfolio:revision:v1:' + agentTag;
  let revision = '0';
  let revisionKnown = !privateRead || !redisUrl || !redisToken;
  if (privateRead && redisUrl && redisToken) {
    try {
      const response = await fetch(redisUrl + '/get/' + encodeURIComponent(revisionKey), {
        headers: { Authorization: 'Bearer ' + redisToken }, signal: AbortSignal.timeout(1500)
      });
      if (response.ok) {
        revision = String((await response.json()).result || '0');
        revisionKnown = true;
      }
    } catch { /* Revision lookup is optional; D1 remains available. */ }
  }
  const cacheKey = 'policymitra:portfolio:v10:' + agentTag + ':' + revision + ':' + url.pathname + url.search;
  // Cache API entries are local to a Cloudflare location. Redis remains the shared fallback.
  let edgeKey;
  const edge = typeof caches !== 'undefined' ? caches.default : null;
  if (privateRead && redisUrl && redisToken && revisionKnown && edge) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cacheKey));
      const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
      edgeKey = new Request(url.origin + '/__portfolio_cache/' + hash);
      const hit = await edge.match(edgeKey);
      if (hit) return json(JSON.parse(await open(env, await hit.text(), cacheKey)));
    } catch { /* Continue to the shared cache. */ }
  }
  const saveEdge = cipher => {
    if (!edgeKey) return;
    const write = edge.put(edgeKey, new Response(cipher, { headers: { 'Cache-Control': 'public, max-age=300' } })).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(write);
  };
  if (privateRead && redisUrl && redisToken && revisionKnown) {
    try {
      const cached = await fetch(redisUrl + '/get/' + encodeURIComponent(cacheKey), {
        headers: { Authorization: 'Bearer ' + redisToken }, signal: AbortSignal.timeout(2000)
      });
      const cipher = cached.ok ? (await cached.json()).result : null;
      if (typeof cipher === 'string') {
        const value = JSON.parse(await open(env, cipher, cacheKey));
        saveEdge(cipher);
        return json(value);
      }
    } catch { /* Use D1 when Redis is unavailable or a cached value cannot be opened. */ }
  }
  const response = await portfolioRoute(request, env, agent);
  if (privateRead && redisUrl && redisToken && revisionKnown && response.ok) {
    try {
      const value = await response.clone().json();
      if (value.indexing) return response;
      const cipher = await seal(env, JSON.stringify(value), cacheKey);
      saveEdge(cipher);
      await fetch(redisUrl, {
        method: 'POST', signal: AbortSignal.timeout(2000),
        headers: { Authorization: 'Bearer ' + redisToken, 'Content-Type': 'application/json' },
        body: JSON.stringify(['SET', cacheKey, cipher, 'EX', 300])
      });
    } catch { /* Cache writes never block a successful D1 response. */ }
  }
  return response;
}
export default {
  async scheduled(controller, env) {
    if (!await hasScheduledWork(env.DB, controller.scheduledTime)) return;
    await scheduledWork(env, controller.scheduledTime);
    await dispatchGmailJobs(env);
    await dispatchPortfolioImports(env);
    await dispatchPortfolioLinks(env);
    await dispatchPaymentIndexes(env);
  },
  async queue(batch, env) {
    for (const message of batch.messages) {
      try {
        if (message.body?.kind === 'portfolio') await consumePortfolioImport(env, message.body.id);
        else if (message.body?.kind === 'payment-index') await consumePaymentIndex(env, message.body.id);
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
      if (url.pathname.startsWith('/api/auth/') || url.pathname.startsWith('/auth/signin')) {
        const response = await authRoute(request, env);
        if (response) return response;
      }
      if (url.pathname === '/api/advisor/recommend') return await advisorRoute(request, env);
      if (url.pathname === '/api/premium-calculator/estimate') return await premiumCalculatorRoute(request, env);
      if (url.pathname.startsWith('/api/portfolio/')) {
        return await portfolioGet(request, env, await session(request, env), ctx);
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
