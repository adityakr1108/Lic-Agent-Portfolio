import { load } from 'cheerio/slim';
import { digest } from './source.js';

export const NAV_SOURCE = 'https://services.licindia.in/LICEPS/portlets/visitor/CurrentNAV/CurrentNAVDay/CurrentNAVDayController.jpf';
const HOUR = 3600000;
export const NAV_INTERVAL = 15 * 24 * HOUR;
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
function isoDate(s) {
  const m = clean(s).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const iso = m[3] + '-' + m[2] + '-' + m[1], d = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}
function decimal(s) {
  const v = clean(s);
  return /^(?:\d{1,10}(?:\.\d{1,8})?|\.\d{1,8})$/.test(v) ? v : null;
}
export function parseNav(html) {
  const $ = load(html);
  $('script,style,noscript').remove();
  const date = clean($('body').text()).match(/NAV FOR THE DATE\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
  const navDate = date && isoDate(date[1]);
  if (!navDate) throw new Error('LIC NAV date missing or invalid');
  const rows = new Map();
  $('table').each((_, table) => {
    let plan = null;
    $(table).find('tr').each((__, tr) => {
      const cells = $(tr).children('td,th').toArray().map(td => clean($(td).text()));
      if (cells.length === 2 && /Launch Date\s*:/i.test(cells[1])) {
        const m = cells[0].match(/^(.+?)\s*\((\d{2,5})\)$/);
        const launch = cells[1].match(/Launch Date\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
        plan = m ? { name: m[1].trim(), number: m[2], launch: launch ? isoDate(launch[1]) : null } : null;
        return;
      }
      if (!plan || cells.length !== 6 || !/^ULIF[A-Z0-9+/=._-]{8,80}$/i.test(cells[1])) return;
      const [fund, sfin, face, nav, repurchase, sale] = cells;
      if (!fund || ![face, nav, repurchase, sale].every(v => decimal(v) !== null))
        throw new Error('Invalid LIC NAV value');
      const row = { planNo: plan.number, planName: plan.name, launchDate: plan.launch, fundName: fund,
        sfin: sfin.toUpperCase(), faceValue: decimal(face), nav: decimal(nav), repurchase: decimal(repurchase), sale: decimal(sale) };
      const key = row.planNo + ':' + row.sfin;
      if (rows.has(key) && JSON.stringify(rows.get(key)) !== JSON.stringify(row)) throw new Error('Conflicting LIC NAV rows');
      rows.set(key, row);
    });
  });
  if (!rows.size) throw new Error('No LIC NAV rows found');
  return { date: navDate, rows: [...rows.values()].sort((a,b) => (a.planNo + ':' + a.sfin).localeCompare(b.planNo + ':' + b.sfin)) };
}
export async function fetchNav() {
  const response = await fetch(NAV_SOURCE, { redirect: 'error', signal: AbortSignal.timeout(25000),
    headers: { 'User-Agent': 'LICPortfolioNAV/1.0', Accept: 'text/html' } });
  if (!response.ok) throw new Error('LIC NAV HTTP ' + response.status);
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty LIC NAV response');
  const decoder = new TextDecoder();
  let size = 0, html = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2000000) { await reader.cancel(); throw new Error('LIC NAV response too large'); }
    html += decoder.decode(value, { stream: true });
  }
  const document = html + decoder.decode();
  try {
    return parseNav(document);
  } catch (error) {
    if (error.message !== 'LIC NAV date missing or invalid') throw error;
    const title = clean(load(document)('title').first().text()).slice(0, 80);
    const challenge = /captcha|access denied|request rejected|incident id|attention required|security check/i.test(document);
    throw new Error('LIC NAV date missing or invalid; ' +
      (challenge ? 'source returned an access challenge' : 'source returned unexpected HTML') +
      ' (bytes=' + size + ', title=' + (title || 'none') + ')');
  }
}
const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const one = (db, sql, ...args) => stmt(db, sql, ...args).first();
export async function runNavTick(db, now = Date.now(), fetchFeed = fetchNav) {
  const token = crypto.randomUUID();
  const lock = await one(db, `UPDATE nav_scheduler SET lease_token=?,lease_until=?
    WHERE id=1 AND next_check_at<=? AND lease_until<=? RETURNING id`, token, now + 120000, now, now);
  if (!lock) return false;
  try {
    const feed = await fetchFeed();
    const state = await one(db, `SELECT s.nav_date,s.row_count FROM nav_scheduler n
      LEFT JOIN nav_snapshots s ON s.id=n.current_snapshot_id WHERE n.id=1`);
    if (state?.nav_date && feed.date < state.nav_date) throw new Error('LIC NAV source date moved backwards');
    if (state?.row_count && feed.rows.length < state.row_count * 0.8) throw new Error('LIC NAV row count dropped unexpectedly');
    if (feed.rows.length < 50) throw new Error('LIC NAV feed is unexpectedly small');
    const hash = await digest(JSON.stringify(feed.rows)), id = await digest(feed.date + ':' + hash);
    const existing = await one(db, 'SELECT id FROM nav_snapshots WHERE id=?', id);
    await db.batch([
      stmt(db, `INSERT INTO nav_snapshots(id,nav_date,content_hash,fetched_at,row_count) VALUES (?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET fetched_at=excluded.fetched_at`,
        id, feed.date, hash, now, feed.rows.length),
      ...(!existing ? [stmt(db, `INSERT INTO nav_values(snapshot_id,plan_no,sfin,plan_name,launch_date,fund_name,face_value,nav,repurchase,sale)
        SELECT ?,json_extract(value,'$.planNo'),json_extract(value,'$.sfin'),json_extract(value,'$.planName'),
          json_extract(value,'$.launchDate'),json_extract(value,'$.fundName'),json_extract(value,'$.faceValue'),
          json_extract(value,'$.nav'),json_extract(value,'$.repurchase'),json_extract(value,'$.sale') FROM json_each(?)`,
        id, JSON.stringify(feed.rows))] : []),
      stmt(db, `UPDATE nav_scheduler SET current_snapshot_id=?,last_checked_at=?,next_check_at=?,last_error=NULL,
        lease_token=NULL,lease_until=0 WHERE id=1 AND lease_token=?`, id, now, now + NAV_INTERVAL, token)
    ]);
    return true;
  } catch (error) {
    await stmt(db, `UPDATE nav_scheduler SET last_checked_at=?,next_check_at=?,last_error=?,lease_token=NULL,lease_until=0
      WHERE id=1 AND lease_token=?`, now, now + HOUR / 2, String(error.message || error).slice(0, 250), token).run();
    return false;
  }
}

const all = async (db, sql, ...args) => (await stmt(db, sql, ...args).all()).results || [];
const fields = `v.plan_no AS planNo,v.plan_name AS planName,v.launch_date AS launchDate,
  v.sfin,v.fund_name AS fundName,v.face_value AS faceValue,v.nav,v.repurchase,v.sale`;
export async function navRoute(db, url) {
  if (url.pathname === '/api/nav/history') {
    const plan = url.searchParams.get('plan') || '', sfin = url.searchParams.get('sfin') || '';
    if (!/^\d{2,5}$/.test(plan) || !/^ULIF[A-Z0-9+/=._-]{8,80}$/i.test(sfin))
      return Response.json({ error: 'Invalid plan or SFIN.' }, { status: 400 });
    const rows = await all(db, `SELECT s.nav_date AS date,${fields} FROM nav_values v
      JOIN nav_snapshots s ON s.id=v.snapshot_id WHERE v.plan_no=? AND v.sfin=?
      AND s.id=(SELECT id FROM nav_snapshots WHERE nav_date=s.nav_date ORDER BY fetched_at DESC,id DESC LIMIT 1)
      ORDER BY s.nav_date DESC LIMIT 90`, plan, sfin.toUpperCase());
    return Response.json({ rows }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (url.pathname !== '/api/nav') return null;
  const state = await one(db, `SELECT n.last_checked_at,n.last_error,s.nav_date,s.id FROM nav_scheduler n
    LEFT JOIN nav_snapshots s ON s.id=n.current_snapshot_id WHERE n.id=1`);
  const date = url.searchParams.get('date') || state?.nav_date;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: 'Invalid date.' }, { status: 400 });
  const snapshot = date ? await one(db, 'SELECT id FROM nav_snapshots WHERE nav_date=? ORDER BY fetched_at DESC,id DESC LIMIT 1', date) : null;
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);
  const offset = Math.max(0, Math.min(100000, Math.floor(Number(url.searchParams.get('offset')) || 0)));
  const rows = snapshot ? await all(db, `SELECT ${fields} FROM nav_values v WHERE v.snapshot_id=?
    AND (?='' OR instr(lower(v.plan_name),lower(?)) OR instr(v.plan_no,?) OR instr(lower(v.sfin),lower(?)) OR instr(lower(v.fund_name),lower(?)))
    ORDER BY v.plan_name,v.plan_no,v.fund_name,v.sfin LIMIT 51 OFFSET ?`, snapshot.id, q, q, q, q, q, offset) : [];
  const dates = await all(db, 'SELECT DISTINCT nav_date AS date FROM nav_snapshots ORDER BY nav_date DESC LIMIT 90');
  return Response.json({ date: date || null, rows: rows.slice(0, 50), more: rows.length > 50,
    dates: dates.map(d => d.date), lastCheckedAt: state?.last_checked_at || null, error: state?.last_error || null },
    { headers: { 'Cache-Control': 'no-store' } });
}
