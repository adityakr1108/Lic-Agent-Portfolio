import { load } from 'cheerio/slim';

export const SOURCES = [
  ['endowment', 'Endowment', '/web/guest/endowment-plans'],
  ['whole-life', 'Whole Life', '/web/guest/whole-life-plans'],
  ['money-back', 'Money Back', '/web/guest/money-back-plans'],
  ['term', 'Term Assurance', '/web/guest/term-assurance-plans'],
  ['riders', 'Riders', '/web/guest/riders'],
  ['pension', 'Pension', '/web/guest/pension-plan'],
  ['linked', 'Unit Linked', '/web/guest/unit-linked-plans'],
  ['health', 'Health Insurance', '/web/guest/health-insurance-plans'],
  ['micro', 'Micro Insurance', '/web/guest/micro-insurance-plans'],
  ['gift', 'GIFT City', '/web/guest/gift-city-plans'],
  ['withdrawn', 'Withdrawn', '/web/guest/withdrawn-plans'],
  ['group-new', 'Pension & Group', '/pension-group-schemes-new-product'],
  ['group-withdrawn', 'Group Archive', '/pension-group-schemes-withdrawn-products']
].map(([key, category, path]) => ({ key, category, url: 'https://licindia.in' + path }));

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
export function officialUrl(value, base = 'https://licindia.in') {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.hostname !== 'licindia.in' || url.port || url.username || url.password) return null;
    url.hash = '';
    return url.href;
  } catch { return null; }
}
export function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().filter(k => value[k] !== undefined)
    .map(k => JSON.stringify(k) + ':' + stableJson(value[k])).join(',') + '}';
  return JSON.stringify(value ?? null);
}
export async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash].map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function parseSource(html, source) {
  const $ = load(html);
  $('script,style,noscript').remove();
  const rows = [];
  if (source.category === 'Group Archive') {
    const pending = [];
    $('table tr').each((_, tr) => {
      const cells = $(tr).find('td');
      if (cells.length < 2) return;
      const raw = clean($(cells[1]).text()).replace(/\s*\(Content is in English\).*$/i, '').replace(/\s*\(\d+\s*KB\).*$/i, '').replace(/\u200b/g, '').trim();
      const uin = (clean($(tr).text()) + ' ' + ($(cells[1]).find('a').attr('href') || '')).match(/512[A-Z]\d{3}V\d{2}/i)?.[0]?.toUpperCase() || null;
      const documents = [];
      $(tr).find('a[href]').each((j, a) => {
        const url = officialUrl($(a).attr('href'), source.url);
        if (url && /\/documents\//i.test(url)) documents.push({ label: cells.length >= 5 ? (j ? 'Sales brochure' : 'Policy Document') : 'Official document', url });
      });
      if (raw && documents.length) pending.push({ raw, uin, documents });
    });
    for (const { raw, uin, documents } of pending) {
      const id = uin || 'GROUP-' + (await digest(documents[0].url)).slice(0, 16);
      rows.push({ id, name: raw.replace(/\s*\(UIN\s*:\s*512[A-Z]\d{3}V\d{2}\)/i, '').trim(),
        planNo: null, uin, category: 'Pension & Group', status: 'Withdrawn', archive: 'Pension & Group withdrawn products',
        listUrl: source.url, productUrl: null, inlineDocuments: documents });
    }
    return rows;
  }
  $('table').each((_, table) => {
    const header = clean($(table).find('tr').first().text());
    if (!/product name/i.test(header) || !/uin/i.test(header)) return;
    const archive = source.category === 'Withdrawn' ? clean($(table).closest('.accordion-item').find('.accordion-header').first().text()) : '';
    $(table).find('tr').each((_, tr) => {
      const cells = $(tr).find('td');
      if (cells.length < 4) return;
      const name = clean($(cells[1]).text());
      const planNo = clean($(cells[2]).text());
      const uin = clean($(cells[3]).text()).toUpperCase();
      if (!name || !/^[A-Z0-9]{8,30}$/.test(uin)) return;
      const href = $(cells[1]).find('a').attr('href');
      const url = officialUrl(href, source.url);
      rows.push({ id: uin, name, planNo: !planNo || planNo === '-' ? null : planNo, uin,
        category: source.category, status: source.category === 'Withdrawn' ? 'Withdrawn' : 'Listed',
        archive, listUrl: source.url, productUrl: url && !/\/documents\//i.test(url) ? url : null, inlineDocuments: [] });
    });
  });
  return rows;
}
export function documentLinks(html, base) {
  const $ = load(html), result = [];
  $('main a[href*="/documents/"]').each((_, a) => {
    const label = clean($(a).text()).slice(0, 160);
    const url = officialUrl($(a).attr('href'), base);
    if (label && url && /\.pdf(?:\/|\?|$)/i.test(url) && !result.some(d => d.url === url)) result.push({ label, url });
  });
  return result;
}
function rankDate(label) {
  const m = label.match(/(\d{2})[/-](\d{2})[/-](\d{4})/);
  return m ? Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]) : 0;
}
export function latestDocument(docs) {
  const rank = d => /\bCIS\b|customer information sheet/i.test(d.label) ? 3 : /policy document/i.test(d.label) ? 2 : /sales brochure/i.test(d.label) ? 1 : 0;
  return docs.filter(d => rank(d) > 0).sort((a, b) => rank(b) - rank(a) || rankDate(b.label) - rankDate(a.label) || Number(/onwards/i.test(b.label)) - Number(/onwards/i.test(a.label)))[0];
}
export function brochureEdition(doc) {
  const dates = [...doc.label.matchAll(/\b(\d{2})[/-](\d{2})[/-](\d{4})\b/g)].map(m => {
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    const parsed = new Date(iso + 'T00:00:00Z');
    return !Number.isNaN(+parsed) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
  });
  return { ...doc, from: dates[0] || null, to: dates[1] || null };
}
export function latestBrochure(docs, date = new Date().toISOString().slice(0, 10)) {
  return docs.filter(d => /sales brochure/i.test(d.label)).map(brochureEdition)
    .filter(d => (!d.from || d.from <= date) && (!d.to || d.to >= date))
    .sort((a, b) => (b.from || '').localeCompare(a.from || '')
      || Number(/onwards/i.test(b.label)) - Number(/onwards/i.test(a.label)))[0];
}
export function historicalBrochure(docs, date = new Date().toISOString().slice(0, 10)) {
  return docs.filter(d => /sales brochure/i.test(d.label)).map(brochureEdition)
    .filter(d => !d.from || d.from <= date)
    .sort((a, b) => (b.from || '').localeCompare(a.from || '')
      || Number(/onwards/i.test(b.label)) - Number(/onwards/i.test(a.label)))[0];
}
export function mergeListings(rows) {
  const sorted = [...rows].sort((a, b) => Number(a.category === 'Withdrawn') - Number(b.category === 'Withdrawn') || Number(a.status === 'Withdrawn') - Number(b.status === 'Withdrawn') || a.category.localeCompare(b.category));
  const primary = { ...sorted[0] };
  const withdrawn = sorted.find(r => r.status === 'Withdrawn');
  if (withdrawn) {
    primary.status = 'Withdrawn';
    primary.archive = withdrawn.archive || 'Withdrawn archive';
    primary.archiveUrl = withdrawn.listUrl;
  }
  primary.inlineDocuments = [...new Map(sorted.flatMap(r => r.inlineDocuments || []).map(d => [d.url, d])).values()].sort((a, b) => a.url.localeCompare(b.url));
  return primary;
}
