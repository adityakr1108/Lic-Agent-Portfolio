import { readFile, writeFile, rename, open, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import { PDFParse } from 'pdf-parse';
import { extractFacts, extractEligibility } from './cloudflare/src/facts.js';
export { extractFacts, extractEligibility } from './cloudflare/src/facts.js';

export const catalogFile = fileURLToPath(new URL('./catalog.json', import.meta.url));
const origin = 'https://licindia.in';
export const categories = [
  ['Endowment', 'endowment-plans'], ['Whole Life', 'whole-life-plans'],
  ['Money Back', 'money-back-plans'], ['Term Assurance', 'term-assurance-plans'],
  ['Riders', 'riders'], ['Pension', 'pension-plan'], ['Unit Linked', 'unit-linked-plans'],
  ['Health Insurance', 'health-insurance-plans'], ['Micro Insurance', 'micro-insurance-plans'],
  ['GIFT City', 'gift-city-plans'], ['Withdrawn', 'withdrawn-plans'],
  ['Pension & Group', '/pension-group-schemes-new-product'], ['Group Archive', '/pension-group-schemes-withdrawn-products']
];
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
function officialUrl(value, base = origin) {
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.hostname !== 'licindia.in' || url.username || url.password) return null;
    url.hash = '';
    return url.href;
  } catch { return null; }
}
async function request(url) {
  const safe = officialUrl(url);
  if (!safe) throw new Error('Only licindia.in URLs are allowed.');
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let target = safe;
      for (let hop = 0; hop < 4; hop++) {
        const r = await fetch(target, { signal: AbortSignal.timeout(25000), redirect: 'manual', headers: { 'User-Agent': 'LICPortfolioCatalog/1.0 (public plan reference sync)' } });
        if ([301, 302, 303, 307, 308].includes(r.status)) {
          target = officialUrl(r.headers.get('location'), target);
          if (!target) throw new Error('Invalid LIC redirect.');
          continue;
        }
        if (!r.ok) {
          if (r.status < 500 && r.status !== 429) throw Object.assign(new Error('LIC returned HTTP ' + r.status), { permanent: true });
          throw new Error('LIC returned HTTP ' + r.status);
        }
        if (r.headers.get('content-length') === '0') throw new Error('Empty LIC response.');
        return r;
      }
      throw new Error('Too many LIC redirects.');
    } catch (error) {
      last = error;
      if (error.permanent) break;
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
    }
  }
  throw last;
}
export function parseList(html, category, listUrl) {
  const $ = load(html);
  $('script,style,noscript').remove();
  const rows = [];
  if (category === 'Group Archive') {
    $('table').each((_, table) => {
      $(table).find('tr').each((_, tr) => {
        const cells = $(tr).find('td');
        if (cells.length < 2) return;
        const rawName = clean($(cells[1]).text()).replace(/\s*\(Content is in English\).*$/i, '').replace(/\s*\(\d+\s*KB\).*$/i, '').replace(/\u200b/g, '').trim();
        const uin = (clean($(tr).text()) + ' ' + ($(cells[1]).find('a').attr('href') || '')).match(/512[A-Z]\d{3}V\d{2}/i)?.[0]?.toUpperCase() || null;
        const docs = [];
        $(tr).find('a[href]').each((j, a) => {
          const url = officialUrl($(a).attr('href'), listUrl);
          if (url && /\/documents\//i.test(url)) docs.push({ label: cells.length >= 5 ? (j === 0 ? 'Policy Document' : 'Sales brochure') : 'Official document', url });
        });
        if (!rawName || !docs.length) return;
        const name = rawName.replace(/\s*\(UIN\s*:\s*512[A-Z]\d{3}V\d{2}\)/i, '').trim();
        const id = uin || 'GROUP-' + createHash('sha256').update(docs[0].url).digest('hex').slice(0, 16);
        rows.push({ id, name, planNo: null, uin, category: 'Pension & Group', status: 'Withdrawn',
          archive: 'Pension & Group withdrawn products', listUrl, productUrl: null, documents: docs, facts: [], detailState: 'Official documents linked' });
      });
    });
    return rows;
  }
  $('table').each((_, table) => {
    const header = clean($(table).find('tr').first().text());
    if (!/product name/i.test(header) || !/uin/i.test(header)) return;
    const archive = category === 'Withdrawn' ? clean($(table).closest('.accordion-item').find('.accordion-header').first().text()) : '';
    $(table).find('tr').each((_, tr) => {
      const cells = $(tr).find('td');
      if (cells.length < 4) return;
      const name = clean($(cells[1]).text());
      const planNo = clean($(cells[2]).text());
      const uin = clean($(cells[3]).text()).toUpperCase();
      if (!name || !/^[A-Z0-9]{8,30}$/.test(uin)) return;
      const href = $(cells[1]).find('a').attr('href');
      const productUrl = href ? officialUrl(href, listUrl) : null;
      rows.push({
        id: uin, name, planNo: !planNo || planNo === '-' ? null : planNo, uin, category,
        status: category === 'Withdrawn' ? 'Withdrawn' : 'Listed',
        archive, listUrl, productUrl: productUrl && !/\/documents\//i.test(productUrl) ? productUrl : null,
        documents: [], facts: [], detailState: 'Source links only'
      });
    });
  });
  return rows;
}
export function documentLinks(html, base) {
  const $ = load(html);
  const result = [];
  $('main a[href*="/documents/"]').each((_, a) => {
    const label = clean($(a).text());
    const url = officialUrl($(a).attr('href'), base);
    if (!url || !label || !/\.pdf(?:\/|\?|$)/i.test(url)) return;
    if (!result.some(d => d.url === url)) result.push({ label: label.slice(0, 160), url });
  });
  return result;
}
function dateRank(label) {
  const m = label.match(/(\d{2})[/-](\d{2})[/-](\d{4})/);
  return m ? Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]) : 0;
}
export function latestDocument(docs) {
  const rank = d => /\bCIS\b|customer information sheet/i.test(d.label) ? 3 : /policy document/i.test(d.label) ? 2 : /sales brochure/i.test(d.label) ? 1 : 0;
  return docs.filter(d => rank(d) > 0).sort((a, b) => rank(b) - rank(a) || dateRank(b.label) - dateRank(a.label) || Number(/onwards/i.test(b.label)) - Number(/onwards/i.test(a.label)))[0];
}

// Store short structured facts. Official documents remain the source of truth.
export async function readFacts(doc, uin) {
  if (!uin) return [];
  const r = await request(doc.url);
  if (Number(r.headers.get('content-length')) > 12000000) throw new Error('Document is too large.');
  const buffer = new Uint8Array(await r.arrayBuffer());
  if (buffer.byteLength > 12000000) throw new Error('Document is too large.');
  const pdf = new PDFParse({ data: buffer });
  try { return extractFacts((await pdf.getText({ first: 12 })).text, uin); }
  finally { await pdf.destroy(); }
}
export function latestBrochure(docs) {
  return docs.filter(d => /sales brochure/i.test(d.label)).sort((a, b) => dateRank(b.label) - dateRank(a.label) || Number(/onwards/i.test(b.label)) - Number(/onwards/i.test(a.label)))[0];
}
export async function readEligibility(doc, uin) {
  if (!uin) return [];
  const r = await request(doc.url);
  if (Number(r.headers.get('content-length')) > 12000000) throw new Error('Document is too large.');
  const data = new Uint8Array(await r.arrayBuffer());
  if (data.length > 12000000) throw new Error('Document is too large.');
  const pdf = new PDFParse({ data });
  try { return extractEligibility((await pdf.getText({ first: 12 })).text, uin); }
  finally { await pdf.destroy(); }
}
export async function loadCatalog() {
  try { return JSON.parse(await readFile(catalogFile, 'utf8')); }
  catch { return { syncedAt: null, records: [], warnings: [] }; }
}
export async function syncCatalog(onProgress = () => {}) {
  const lockPath = catalogFile.replace(/catalog\.json$/, 'catalog.lock');
  let lock;
  try {
    lock = await open(lockPath, 'wx');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const pid = Number(await readFile(lockPath, 'utf8'));
    let alive = true;
    if (Number.isInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') alive = false; }
    }
    if (alive) throw new Error('Another catalog refresh is running.');
    await unlink(lockPath);
    lock = await open(lockPath, 'wx');
  }
  try {
    await lock.writeFile(String(process.pid));
    return await runCatalogSync(onProgress);
  } finally {
    await lock.close();
    await unlink(lockPath).catch(() => {});
  }
}
async function runCatalogSync(onProgress) {
  const old = await loadCatalog();
  const oldById = new Map(old.records.map(r => [r.id, r]));
  const records = new Map();
  const warnings = [];
  for (const [category, slug] of categories) {
    const listUrl = slug.startsWith('/') ? origin + slug : origin + '/web/guest/' + slug;
    const r = await request(listUrl);
    const rows = parseList(await r.text(), category, listUrl);
    if (!rows.length) throw new Error('No records found for ' + category + '. Previous catalog retained.');
    for (const row of rows) {
      const existing = records.get(row.id);
      if (!existing) records.set(row.id, row);
      else if (row.status === 'Withdrawn' && existing.status === 'Listed') {
        existing.status = 'Withdrawn'; existing.archive = row.archive || 'Withdrawn archive';
        existing.archiveUrl = row.listUrl;
        existing.documents.push(...row.documents);
      } else if (existing.status === 'Withdrawn' && row.status === 'Listed') {
        row.status = 'Withdrawn'; row.archive = existing.archive || 'Withdrawn archive';
        row.archiveUrl = existing.listUrl; row.documents.push(...existing.documents);
        records.set(row.id, row);
      }
    }
  }
  const items = [...records.values()];
  let index = 0, done = 0;
  onProgress({ done, total: items.length });
  async function worker() {
    while (index < items.length) {
      const row = items[index++];
      const prior = oldById.get(row.id);
      try {
        if (row.productUrl) {
          const page = await request(row.productUrl);
          const links = documentLinks(await page.text(), row.productUrl);
          row.documents = [...links, ...row.documents.filter(d => !links.some(l => l.url === d.url))];
          if (row.documents.length) row.detailState = 'Official documents linked';
        }
      } catch {
        warnings.push(row.id + ': listing details could not be refreshed');
        if (prior?.productUrl === row.productUrl) {
          row.documents = prior.documents || []; row.facts = prior.facts || [];
          row.factSource = prior.factSource; row.detailState = 'Previously cached details';
        }
      }
      const doc = latestDocument(row.documents);
      if (doc) {
        try {
          const facts = await readFacts(doc, row.uin);
          if (facts.length) { row.facts = facts; row.detailState = 'Structured facts available'; row.factSource = doc.url; }
        } catch {
          warnings.push(row.id + ': policy facts could not be refreshed');
          if (prior?.factSource === doc.url) {
            row.facts = prior.facts || []; row.factSource = prior.factSource;
          }
        }
      }
      const brochure = latestBrochure(row.documents);
      if (brochure && row.status === 'Listed') {
        try {
          row.eligibilityFacts = await readEligibility(brochure, row.uin);
          if (row.eligibilityFacts.length) row.eligibilitySource = brochure.url;
        } catch {
          warnings.push(row.id + ': eligibility could not be refreshed');
          if (prior?.eligibilitySource === brochure.url) {
            row.eligibilityFacts = prior.eligibilityFacts; row.eligibilitySource = prior.eligibilitySource;
          }
        }
      }
      done++; onProgress({ done, total: items.length });
      await new Promise(resolve => setTimeout(resolve, 120));
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  items.sort((a, b) => (a.status === 'Withdrawn') - (b.status === 'Withdrawn') || a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const result = { syncedAt: new Date().toISOString(), records: items, warnings };
  await writeFile(catalogFile + '.tmp', JSON.stringify(result, null, 2));
  await rename(catalogFile + '.tmp', catalogFile);
  return result;
}
