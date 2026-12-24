import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { parseNav, runNavTick, navRoute, NAV_INTERVAL } from '../src/nav.js';

const html = `<html><body><label>NAV FOR THE DATE : 24/12/2026</label><table>
  <tr><td colspan="2">Plan Name(Number)</td><td colspan="4">Launch Date</td></tr>
  <tr><td>Fund</td><td>SFIN No.</td><td>Face Value</td><td>NAV as on date</td><td>Repurchase Value</td><td>Sale Value</td></tr>
  <tr><td colspan="2"><b>FUTURE PLUS (172)</b></td><td colspan="4">Launch Date:04/03/2005</td></tr>
  <tr><td>Balanced</td><td>ULIF003040305LICFUT+BAL512</td><td>10.00</td><td>60.2617</td><td>60.2617</td><td>60.2617</td></tr>
  <tr><td colspan="2">OTHER PLAN (999)</td><td colspan="4">Launch Date:01/01/2020</td></tr>
  <tr><td>Discontinued Policy Fund</td><td>ULIF001040305LICFUT+BAL512</td><td>10.00</td><td>.0000</td><td>.0000</td><td>.0000</td></tr>
  </table></body></html>`;
class D1Mock {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec(readFileSync(new URL('../migrations/0014_fund_nav.sql', import.meta.url), 'utf8'));
  }
  prepare(sql) {
    const db = this.db;
    const make = args => ({ bind: (...v) => make(v), first: async () => db.prepare(sql).get(...args) || null,
      all: async () => ({ results: db.prepare(sql).all(...args) }), run: async () => db.prepare(sql).run(...args) });
    return make([]);
  }
  async batch(statements) {
    this.db.exec('BEGIN');
    try { for (const s of statements) await s.run(); this.db.exec('COMMIT'); }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
}
test('parses LIC plan headings, dates, SFINs and decimal values', () => {
  const p = parseNav(html);
  assert.equal(p.date, '2026-12-24');
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[0].nav, '60.2617');
  assert.equal(p.rows[0].launchDate, '2005-03-04');
  assert.equal(p.rows[1].nav, '.0000');
  assert.throws(() => parseNav(html.replace('24/12/2026', '31/02/2026')));
  assert.throws(() => parseNav(html.replace('60.2617', 'unavailable')));
});
test('scheduler retains dates and revisions, deduplicates, and preserves data on failure', async () => {
  const db = new D1Mock(), base = parseNav(html), now = 1800000000000;
  const rows = Array.from({ length: 60 }, (_, i) => ({ ...base.rows[0], sfin: 'ULIF' + String(i).padStart(12, '0') }));
  const feed = { date: base.date, rows };
  try {
    assert.equal(await runNavTick(db, now, async () => feed), true);
    assert.equal(await runNavTick(db, now + 1, async () => { throw Error(); }), false);
    const next = now + NAV_INTERVAL;
    assert.equal(await runNavTick(db, next - 1, async () => { throw Error('too early'); }), false);
    const changed = { ...feed, rows: rows.map(r => ({ ...r, nav: '61.0000' })) };
    assert.equal(await runNavTick(db, next, async () => changed), true);
    assert.equal(await runNavTick(db, next + NAV_INTERVAL, async () => feed), true);
    const res = await navRoute(db, new URL('https://example.test/api/nav?q=172'));
    const body = await res.json();
    assert.equal(body.rows.length, 50);
    assert.equal(body.more, true);
    const history = await navRoute(db, new URL('https://example.test/api/nav/history?plan=172&sfin=' + rows[0].sfin));
    assert.equal((await history.json()).rows[0].nav, '60.2617');
    assert.equal(await runNavTick(db, next + 2 * NAV_INTERVAL, async () => { throw Error('offline'); }), false);
    assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM nav_snapshots').get().n, 2);
    assert.equal(db.db.prepare('SELECT last_error FROM nav_scheduler').get().last_error, 'offline');
    assert.equal((await navRoute(db, new URL('https://example.test/api/nav/history?plan=x'))).status, 400);
  } finally { db.db.close(); }
});
