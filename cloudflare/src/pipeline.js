import { extractText, getDocumentProxy } from 'unpdf';
import { SOURCES, officialUrl, parseSource, documentLinks, latestDocument, latestBrochure, historicalBrochure, brochureEdition, mergeListings, digest, stableJson } from './source.js';
import { extractFacts, extractEligibility } from './facts.js';
import { pageLines, extractPremiumData } from './pdf-premiums.js';
import { extractBrochureProfile, extractPlanningRules } from './pdf-profile.js';

const DAY = 86400000;
const CHUNK = 40;
const chunks = (rows, size = CHUNK) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
const placeholders = rows => rows.map(() => '?').join(',');
const errorText = e => String(e?.message || e).slice(0, 300);
const stmt = (db, sql, ...values) => db.prepare(sql).bind(...values);
const all = async (db, sql, ...values) => (await stmt(db, sql, ...values).all()).results || [];
const hash = value => digest(stableJson(value));

// Fetch only public LIC content, including any redirects. Bound both time and size.
export async function fetchOfficial(url, maxBytes = 4000000) {
  let target = officialUrl(url);
  if (!target) throw new Error('Invalid LIC URL');
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(20000),
      headers: { 'User-Agent': 'LICPolicyReference/1.0' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      target = officialUrl(response.headers.get('location'), target);
      if (!target) throw new Error('Invalid LIC redirect');
      continue;
    }
    if (!response.ok) throw new Error('LIC HTTP ' + response.status);
    if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('LIC response exceeds size limit');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Empty LIC response');
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new Error('LIC response exceeds size limit'); }
      parts.push(value);
    }
    if (!size) throw new Error('Empty LIC response');
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
    return bytes;
  }
  throw new Error('Too many LIC redirects');
}
const html = async url => new TextDecoder().decode(await fetchOfficial(url));
async function readPdf(url, includeText, includeTables = false) {
  const bytes = await fetchOfficial(url, 12000000);
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('LIC response is not a PDF');
  const rawHash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const sha256 = [...rawHash].map(b => b.toString(16).padStart(2, '0')).join('');
  if (!includeText) return { sha256 };
  const pdf = await getDocumentProxy(bytes);
  try {
    const { text } = await extractText(pdf, { pages: Array.from({ length: 12 }, (_, i) => i + 1), mergePages: true });
    const pages = [];
    if (includeTables) {
      for (let n = 1; n <= Math.min(pdf.numPages, 80); n++) {
        const page = await pdf.getPage(n);
        const content = await page.getTextContent();
        pages.push({ page: n, lines: pageLines(content.items) });
      }
    }
    return { text, sha256, pages };
  } finally { await pdf.destroy?.(); }
}
async function saveListing(db, listing, seenAt, previous) {
  const listingHash = await hash(listing);
  if (previous?.listing_hash === listingHash) {
    await stmt(db, 'UPDATE plans SET last_seen_at = MAX(last_seen_at, ?) WHERE id = ?', seenAt, listing.id).run();
    return;
  }
  const details = previous ? JSON.parse(previous.details_json) : {};
  const snapshot = JSON.stringify({ listing, details });
  await db.batch([
    stmt(db, 'INSERT INTO plan_revisions (plan_id,kind,content_hash,snapshot_json,observed_at) VALUES (?,\'listing\',?,?,?)', listing.id, listingHash, snapshot, Date.now()),
    stmt(db, `INSERT INTO plans (id,name,plan_no,uin,category,status,listing_json,listing_hash,first_seen_at,last_seen_at,next_detail_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET
      name=excluded.name, plan_no=excluded.plan_no, uin=excluded.uin, category=excluded.category, status=excluded.status,
      listing_json=excluded.listing_json, listing_hash=excluded.listing_hash,
      last_seen_at=MAX(plans.last_seen_at,excluded.last_seen_at), next_detail_at=0`,
      listing.id, listing.name, listing.planNo, listing.uin, listing.category, listing.status,
      JSON.stringify(listing), listingHash, seenAt, seenAt)
  ]);
}
async function reconcile(db, source) {
  const affected = await all(db, 'SELECT DISTINCT plan_id FROM memberships WHERE source_key=? AND (generation=? OR generation=?)',
    source.source_key, source.generation, source.previous_generation || '');
  for (const ids of chunks(affected.map(r => r.plan_id))) {
    const members = await all(db, `SELECT m.listing_json,s.last_success_at FROM memberships m JOIN sources s
      ON s.source_key=m.source_key AND s.generation=m.generation WHERE m.plan_id IN (${placeholders(ids)})`, ...ids);
    const existing = await all(db, `SELECT * FROM plans WHERE id IN (${placeholders(ids)})`, ...ids);
    const byId = new Map(existing.map(r => [r.id, r]));
    const groups = new Map();
    for (const m of members) {
      const row = JSON.parse(m.listing_json);
      if (!groups.has(row.id)) groups.set(row.id, []);
      groups.get(row.id).push({ row, seen: m.last_success_at });
    }
    for (const [id, entries] of groups) {
      const listing = mergeListings(entries.map(e => e.row));
      await saveListing(db, listing, Math.max(...entries.map(e => e.seen || 0)), byId.get(id));
    }
  }
  await db.batch([
    stmt(db, 'UPDATE sources SET needs_reconcile=0, previous_generation=NULL WHERE source_key=?', source.source_key),
    stmt(db, 'DELETE FROM memberships WHERE source_key=? AND generation<>?', source.source_key, source.generation)
  ]);
}
async function refreshSource(db, source, now) {
  const rows = await parseSource(await html(source.url), source);
  if (!rows.length) throw new Error('LIC listing was empty');
  const generation = crypto.randomUUID();
  const unique = [...new Map(rows.map(r => [r.id, r])).values()];
  for (const group of chunks(unique)) {
    await db.batch(group.map(row => stmt(db, `INSERT INTO memberships (source_key,generation,plan_id,listing_json)
      VALUES (?,?,?,?) ON CONFLICT(source_key,generation,plan_id) DO UPDATE SET listing_json=excluded.listing_json`,
      source.key, generation, row.id, JSON.stringify(row))));
  }
  await stmt(db, `UPDATE sources SET previous_generation=generation,generation=?,needs_reconcile=1,
    last_success_at=?,next_check_at=?,failures=0,last_error=NULL WHERE source_key=?`,
    generation, now, now + DAY, source.key).run();
  await reconcile(db, { source_key: source.key, generation,
    previous_generation: (await all(db, 'SELECT previous_generation FROM sources WHERE source_key=?', source.key))[0]?.previous_generation });
}
async function expireMissing(db, now) {
  const pending = await all(db, 'SELECT COUNT(*) AS n FROM sources WHERE generation IS NULL OR needs_reconcile=1');
  if (pending[0]?.n) return;
  const missing = await all(db, `SELECT p.* FROM plans p WHERE p.status<>'Unlisted' AND p.last_seen_at<?
    AND NOT EXISTS (SELECT 1 FROM memberships m JOIN sources s ON s.source_key=m.source_key
      AND s.generation=m.generation WHERE m.plan_id=p.id) LIMIT 20`, now - 2 * DAY);
  for (const old of missing) {
    const listing = { ...JSON.parse(old.listing_json), status: 'Unlisted' };
    await saveListing(db, listing, old.last_seen_at, old);
  }
}
async function refreshDetails(db, plan, now) {
  const listing = JSON.parse(plan.listing_json);
  let documents = listing.inlineDocuments || [];
  if (!listing.productUrl && !documents.length) {
    await stmt(db, 'UPDATE plans SET details_checked_at=?,next_detail_at=?,detail_failures=0,detail_error=NULL WHERE id=?',
      now, now + 7 * DAY, plan.id).run();
    return;
  }
  if (listing.productUrl) {
    const links = documentLinks(await html(listing.productUrl), listing.productUrl);
    documents = [...links, ...documents.filter(d => !links.some(l => l.url === d.url))];
  }
  const details = { documents, facts: [], eligibilityFacts: [], brochureExtractionVersion: 3 };
  const doc = latestDocument(documents);
  const date = new Date(now).toISOString().slice(0, 10);
  const current = listing.status === 'Listed' ? latestBrochure(documents, date) : undefined;
  const brochure = current || historicalBrochure(documents, date);
  details.brochureEditions = documents.filter(d => /sales brochure/i.test(d.label)).map(brochureEdition);
  details.selectedBrochure = brochure || null;
  details.brochureApplicability = brochure ? (current ? 'current' : 'historical') : 'unavailable';
  const policy = latestDocument(documents.filter(d => /policy document/i.test(d.label)));
  const hashes = new Map();
  const read = async (url, text = true, tables = false) => {
    const result = await readPdf(url, text, tables);
    hashes.set(url, result.sha256);
    return result;
  };
  if (doc && listing.uin) {
    details.facts = extractFacts((await read(doc.url)).text, listing.uin);
    if (details.facts.length) details.factSource = doc.url;
  }
  if (brochure && listing.uin) {
    const brochureData = await read(brochure.url, true, true);
    details.eligibilityFacts = extractEligibility(brochureData.text, listing.uin);
    if (details.eligibilityFacts.length) details.eligibilitySource = brochure.url;
    const premiums = extractPremiumData(brochureData.pages, listing.uin, brochure.url);
    details.premiumExamples = premiums.examples;
    details.benefitIllustrations = premiums.illustrations;
    details.brochureProfile = extractBrochureProfile(brochureData.pages, listing.uin, brochure.url);
    details.planningRules = extractPlanningRules(brochureData.pages, listing.uin, brochure.url);
  }
  if (policy && !hashes.has(policy.url)) await read(policy.url, false);
  details.documentHashes = [...hashes].sort(([a], [b]) => a.localeCompare(b)).map(([url, sha256]) => ({ url, sha256 }));
  const detailHash = await hash(details);
  const next = now + (listing.status === 'Listed' ? DAY : 7 * DAY);
  if (detailHash === plan.details_hash) {
    await stmt(db, 'UPDATE plans SET details_checked_at=?,next_detail_at=?,detail_failures=0,detail_error=NULL WHERE id=?', now, next, plan.id).run();
    return;
  }
  await db.batch([
    stmt(db, 'INSERT INTO plan_revisions (plan_id,kind,content_hash,snapshot_json,observed_at) VALUES (?,\'details\',?,?,?)',
      plan.id, detailHash, JSON.stringify({ listing, details }), now),
    stmt(db, 'UPDATE plans SET details_json=?,details_hash=?,details_checked_at=?,next_detail_at=?,detail_failures=0,detail_error=NULL WHERE id=?',
      JSON.stringify(details), detailHash, now, next, plan.id)
  ]);
}
export async function runTick(db, now = Date.now()) {
  const owner = crypto.randomUUID();
  const claim = await stmt(db, 'UPDATE pipeline_lock SET owner=?,lease_until=? WHERE id=1 AND lease_until<=? RETURNING id',
    owner, now + 20 * 60000, now).first();
  if (!claim) return { skipped: 'locked' };
  const result = {};
  try {
    await db.batch(SOURCES.map(s => stmt(db, 'INSERT OR IGNORE INTO sources (source_key) VALUES (?)', s.key)));
    const pending = (await all(db, 'SELECT * FROM sources WHERE needs_reconcile=1 LIMIT 1'))[0];
    if (pending) {
      await reconcile(db, pending);
      result.reconciled = pending.source_key;
    } else {
      const due = (await all(db, 'SELECT * FROM sources WHERE next_check_at<=? ORDER BY next_check_at,source_key LIMIT 1', now))[0];
      const source = SOURCES.find(s => s.key === due?.source_key);
      if (source) {
        try { await refreshSource(db, source, now); result.source = source.key; }
        catch (e) {
          const delay = Math.min(DAY, 15 * 60000 * 2 ** Math.min(due.failures, 6));
          await stmt(db, 'UPDATE sources SET failures=failures+1,next_check_at=?,last_error=? WHERE source_key=?', now + delay, errorText(e), source.key).run();
          result.sourceError = source.key + ': ' + errorText(e);
        }
      }
    }
    await expireMissing(db, now);
    const plan = (await all(db, `SELECT * FROM plans WHERE next_detail_at<=? OR
      (details_checked_at IS NOT NULL AND detail_failures=0
       AND COALESCE(json_extract(details_json,'$.brochureExtractionVersion'),0)<3
       AND (json_extract(listing_json,'$.productUrl') IS NOT NULL OR json_array_length(listing_json,'$.inlineDocuments')>0))
      ORDER BY next_detail_at,
      CASE status WHEN 'Listed' THEN 0 ELSE 1 END LIMIT 1`, now))[0];
    if (plan) {
      try { await refreshDetails(db, plan, now); result.detail = plan.id; }
      catch (e) {
        const delay = Math.min(DAY, 15 * 60000 * 2 ** Math.min(plan.detail_failures, 6));
        await stmt(db, 'UPDATE plans SET detail_failures=detail_failures+1,next_detail_at=?,detail_error=? WHERE id=?',
          now + delay, errorText(e), plan.id).run();
        result.detailError = plan.id + ': ' + errorText(e);
      }
    }
    return result;
  } finally {
    await stmt(db, 'UPDATE pipeline_lock SET owner=NULL,lease_until=0 WHERE id=1 AND owner=?', owner).run();
  }
}
