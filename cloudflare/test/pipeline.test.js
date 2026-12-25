import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { SOURCES, parseSource, mergeListings, officialUrl, stableJson } from '../src/source.js';
import { runTick } from '../src/pipeline.js';

function listing(name = 'LIC Plan') {
  return `<table><tr><th>Sr. No.</th><th>Product Name</th><th>Plan No.</th><th>UIN No.</th></tr>
    <tr><td>1</td><td>${name}</td><td>714</td><td>512N277V03</td></tr></table>`;
}
class D1Mock {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec(readFileSync(new URL('../migrations/0001_catalog.sql', import.meta.url), 'utf8'));
  }
  prepare(sql) {
    const db = this.db;
    const make = args => ({
      bind: (...values) => make(values),
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      first: async () => db.prepare(sql).get(...args) || null,
      run: async () => db.prepare(sql).run(...args)
    });
    return make([]);
  }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.db.exec('COMMIT');
      return results;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
}
test('source parsing retains versions and rejects foreign URLs', async () => {
  const rows = await parseSource(listing(), SOURCES[0]);
  assert.equal(rows[0].uin, '512N277V03');
  assert.equal(officialUrl('https://evil.example/doc'), null);
  assert.equal(stableJson({ b: 2, a: 1 }), stableJson({ a: 1, b: 2 }));
  const merged = mergeListings([rows[0], { ...rows[0], category: 'Withdrawn', status: 'Withdrawn', archive: 'Archive' }]);
  assert.equal(merged.status, 'Withdrawn');
  assert.equal(merged.category, 'Endowment');
});
test('pipeline records changes, skips unchanged data and preserves data on fetch failure', async () => {
  const db = new D1Mock(), originalFetch = globalThis.fetch;
  let name = 'LIC Plan', fail = false;
  globalThis.fetch = async () => new Response(fail ? 'Unavailable' : listing(name), { status: fail ? 503 : 200 });
  try {
    const now = Date.now();
    await runTick(db, now);
    assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM plans').get().n, 1);
    assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM plan_revisions').get().n, 1);
    db.db.prepare("UPDATE sources SET next_check_at=0 WHERE source_key='endowment'").run();
    await runTick(db, now + 1000);
    assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM plan_revisions').get().n, 1);
    name = 'Updated Plan';
    db.db.prepare("UPDATE sources SET next_check_at=0 WHERE source_key='endowment'").run();
    await runTick(db, now + 2000);
    assert.equal(db.db.prepare('SELECT name FROM plans').get().name, name);
    assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM plan_revisions').get().n, 2);
    fail = true;
    db.db.prepare("UPDATE sources SET next_check_at=0 WHERE source_key='endowment'").run();
    await runTick(db, now + 3000);
    assert.equal(db.db.prepare('SELECT name FROM plans').get().name, name);
    assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM plan_revisions').get().n, 2);
    assert.ok(db.db.prepare("SELECT last_error FROM sources WHERE source_key='endowment'").get().last_error);
  } finally { globalThis.fetch = originalFetch; db.db.close(); }
});
function samplePdf(text) {
  const content = 'BT /F1 12 Tf 50 750 Td (' + text.replace(/[()\\]/g, '\\$&') + ') Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(content) + ' >>\nstream\n' + content + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n', offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf)); pdf += (i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n';
  }
  const start = Buffer.byteLength(pdf);
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF';
  return new TextEncoder().encode(pdf);
}
test('a changed PDF at the same URL creates a details revision', async () => {
  const db = new D1Mock(), originalFetch = globalThis.fetch;
  let period = 30;
  globalThis.fetch = async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('.pdf')) return new Response(samplePdf('512N277V03 Free Look Period ' + period + ' Days'));
    if (url.pathname === '/web/guest/plan') return new Response('<main><a href="/documents/cis.pdf">CIS</a></main>');
    return new Response(listing().replace('LIC Plan', '<a href="/web/guest/plan">LIC Plan</a>'));
  };
  try {
    const now = Date.now();
    await runTick(db, now);
    const initial = db.db.prepare('SELECT details_json FROM plans').get();
    assert.equal(JSON.parse(initial.details_json).documentHashes.length, 1);
    db.db.prepare('UPDATE sources SET next_check_at=?').run(now + 86400000);
    db.db.prepare('UPDATE plans SET next_detail_at=0').run();
    period = 25;
    await runTick(db, now + 1000);
    const updated = db.db.prepare('SELECT details_json FROM plans').get();
    assert.notEqual(JSON.parse(initial.details_json).documentHashes[0].sha256, JSON.parse(updated.details_json).documentHashes[0].sha256);
    assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM plan_revisions WHERE kind='details'").get().n, 2);
  } finally { globalThis.fetch = originalFetch; db.db.close(); }
});

test('previously checked withdrawn plans are reprocessed for brochure extraction', async () => {
  const db = new D1Mock(), originalFetch = globalThis.fetch;
  globalThis.fetch = async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('.pdf')) return new Response(samplePdf('512N277V03'));
    if (url.pathname === '/web/guest/plan') return new Response('<main><a href="/documents/sales.pdf">Sales Brochure (From 01/01/2020 To 31/12/2021)</a></main>');
    return new Response(listing().replace('LIC Plan', '<a href="/web/guest/plan">LIC Plan</a>'));
  };
  try {
    const now = Date.now();
    await runTick(db, now);
    const row = db.db.prepare('SELECT listing_json FROM plans').get();
    const listingData = { ...JSON.parse(row.listing_json), status: 'Withdrawn' };
    db.db.prepare("UPDATE plans SET listing_json=?,status=?,details_json=?,details_checked_at=?,next_detail_at=?,detail_failures=0,details_hash='old'")
      .run(JSON.stringify(listingData), 'Withdrawn', '{}', now, now + 86400000);
    db.db.prepare('UPDATE sources SET next_check_at=?').run(now + 86400000);
    const result = await runTick(db, now + 1000);
    const details = JSON.parse(db.db.prepare('SELECT details_json FROM plans').get().details_json);
    assert.equal(result.detailError, undefined);
    assert.equal(result.detail, '512N277V03');
    assert.equal(details.brochureExtractionVersion, 3);
    assert.equal(details.brochureApplicability, 'historical');
  } finally { globalThis.fetch = originalFetch; db.db.close(); }
});
