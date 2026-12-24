import { readFile, writeFile } from 'node:fs/promises';
import { digest, stableJson } from './src/source.js';

const catalog = JSON.parse(await readFile(new URL('../catalog.json', import.meta.url), 'utf8'));
const observed = Date.parse(catalog.syncedAt);
if (!Number.isFinite(observed)) throw new Error('Local catalog has no valid sync date.');
const quote = value => value == null ? 'NULL' : "'" + String(value).replaceAll("'", "''") + "'";
const sql = ['-- Idempotent bootstrap. Existing plans and history are preserved.'];
for (const r of catalog.records) {
  const inlineDocuments = (r.documents || []).filter(d => /\/documents\/d\/guest\//i.test(d.url));
  const listing = { id: r.id, name: r.name, planNo: r.planNo || null, uin: r.uin || null,
    category: r.category, status: r.status, archive: r.archive || '', listUrl: r.listUrl,
    productUrl: r.productUrl || null, inlineDocuments };
  if (r.status === 'Withdrawn') listing.archiveUrl = r.archiveUrl || r.listUrl;
  const details = { documents: r.documents || [], facts: r.facts || [], eligibilityFacts: r.eligibilityFacts || [] };
  if (r.factSource) details.factSource = r.factSource;
  if (r.eligibilitySource) details.eligibilitySource = r.eligibilitySource;
  const lh = await digest(stableJson(listing)), dh = await digest(stableJson(details));
  sql.push(`INSERT OR IGNORE INTO plans (id,name,plan_no,uin,category,status,listing_json,listing_hash,details_json,details_hash,first_seen_at,last_seen_at,next_detail_at)
    VALUES (${[r.id, r.name, r.planNo, r.uin, r.category, r.status, JSON.stringify(listing), lh, JSON.stringify(details), dh].map(quote).join(',')},${observed},${observed},0);`);
  sql.push(`INSERT INTO plan_revisions (plan_id,kind,content_hash,snapshot_json,observed_at)
    SELECT ${quote(r.id)},'listing',${quote(lh)},${quote(JSON.stringify({ listing, details }))},${observed}
    WHERE NOT EXISTS (SELECT 1 FROM plan_revisions WHERE plan_id=${quote(r.id)});`);
}
await writeFile(new URL('./seed.sql', import.meta.url), sql.join('\n') + '\n');
console.log(`Generated seed.sql for ${catalog.records.length} policy versions.`);
