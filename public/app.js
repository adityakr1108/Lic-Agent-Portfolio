import { recognizeImage } from './scanner.js';
import { calculatorPage, bindCalculator, selectCalculatorScheme } from './premium-calculator.js';
import { clientLookupOptions, clientLookupValues } from './client-lookup.js';

const paths = {
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h1m3 0h1m3 0h.1M8 15h1m3 0h1m3 0h.1M8 18h1m3 0h1m3 0h.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  camera: '<path d="M4 7h4l2-3h4l2 3h4v13H4z"/><circle cx="12" cy="13" r="3.5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18m-5 5h5m-5 0v2"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
  shield: '<path d="m12 3 8 3v6c0 4-3 7-8 9-5-2-8-5-8-9V6l8-3Z"/><path d="m9 12 2 2 4-5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  trend: '<path d="m3 17 6-6 4 4 8-9m-6 0h6v6"/>',
  rupee: '<path d="M6 4h12M6 8h12M8 4c7 0 7 9 0 9H6l10 8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 9a8 8 0 0 1 14-2l1 5M4 12l1 5a8 8 0 0 0 14-2"/>',
  link: '<path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m0 12a4 4 0 0 0 6 0l5-5a4 4 0 0 0-6-6l-1 1" transform="translate(1 0) scale(.9 1)"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  book: '<path d="M12 6c-3-2-6-2-9-1v13c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v13"/>',
  spark: '<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z"/><path d="m19 14 1 2.5 2 1-2 1L19 21l-1-2.5-2-1 2-1 1-2.5Z"/>'
};
const icon = name => `<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ''}</svg></span>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = n => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const dateLabel = d => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const workspaceDateTime = value => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const monthLabel = d => d.toLocaleDateString('en-IN', { month: 'short' });
const initials = name => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('');
const palette = ['#eae5ff:#6551bf', '#dff3ef:#267b69', '#ffeadc:#a75b2a', '#e2edff:#426ca9', '#fbe1ed:#a84b76'];
function person(name) {
  let hash = 0;
  for (const c of name) hash = (hash + c.charCodeAt(0)) % palette.length;
  return `<div class="person"><span class="initials color-${hash}">${esc(initials(name))}</span><strong>${esc(name)}</strong></div>`;
}
let state = { rows: [], mode: 'demo' };
let offlineData = false;
const offlinePrefix = 'policymitra-offline-v1:';
let page = 'overview';
let period = 'month';
let search = '';
let statusFilter = 'All';
let busy = false;
let selectedId = null;
let lastFocus = null;
let toastTimer;
let catalog = { records: [], sync: { running: false }, syncedAt: null };
let schemeSearch = '';
let schemeCategory = 'All categories';
let schemeStatus = 'Listed';
let schemePage = 1;
let schemeLocale = localStorage.getItem('policymitra-policy-locale') === 'hi' ? 'hi' : 'en';
let compareIds = [], compareQuery = '', compareScenario = '';
let advisorInput = { age: '', goal: 'savings', sumAssured: '', term: '', annualBudget: '', benefits: [] }, advisorAnswer = null, advisorBusy = false, advisorError = '';
const advisorGoals = { 'child-education': 'Child education', savings: 'Savings', protection: 'Life protection', retirement: 'Retirement', income: 'Regular income', wealth: 'Long-term wealth', other: 'Other' };
const advisorPriorities = { 'guaranteed-benefit': 'Guaranteed benefits', 'periodic-payout': 'Periodic payouts', 'lifelong-cover': 'Lifelong cover', 'child-benefit': 'Child-focused benefits', 'retirement-income': 'Retirement income', 'low-premium-cover': 'Lower-cost life cover', 'unit-linked-growth': 'Investment-linked growth' };
let cloudGmail = null;
let unrecognizedReports = null;
let cloudLoadId = 0;
let globalSearchTimer;
let globalSearchId = 0;
let globalResults = { query: '', clients: [], loading: false, error: '' };
let portfolio = { summary: null, clients: [], drafts: [], settings: null, history: null, more: false, offset: 0 };
let portfolioLoadId = 0;
let clientQuery = '', activityQuery = '', clientSort = 'recent', activitySort = 'due-desc', portfolioSearchTimer;
let activityType = '', activityPageSize = 20;
let portfolioLoadingPage = null;
const pendingReads = new Map();
let upcomingOffset = 0;
let privacyDraft = null, privacySaving = false;
let linkSearchTimer;
let linkSearchId = 0;
let clientSuggestions = [];
let authMode = new URLSearchParams(location.search).has('signup') ? 'signup' : 'signin';
let signupEmail = '';
let scanRun = 0;
let scanPending = [];
let scanText = '';
const main = document.querySelector('#main-content');
const overlay = document.querySelector('#overlay');
const searchInput = document.querySelector('#global-search');

document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
function toast(message) {
  const el = document.querySelector('#toast');
  el.textContent = message; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}
function api(url, body) {
  if (body !== undefined) return requestApi(url, body);
  const key = (state.account || state.registered || '') + ':' + url;
  if (pendingReads.has(key)) return pendingReads.get(key);
  const request = requestApi(url);
  pendingReads.set(key, request);
  const clear = () => { if (pendingReads.get(key) === request) pendingReads.delete(key); };
  request.then(clear, clear);
  return request;
}
async function requestApi(url, body) {
  const cacheable = body === undefined && (url === '/api/state' || /^\/api\/portfolio\/(?:summary|activity|clients(?:\/[a-f0-9-]{36}(?:\/activity)?)?)(?:\?|$)/i.test(url));
  const accountKey = (state.account || safeStorageGet(offlinePrefix + 'account') || 'workspace').toLowerCase();
  const cacheKey = url === '/api/state' ? offlinePrefix + 'state' : offlinePrefix + accountKey + ':' + url;
  try {
    const response = await fetch(url, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'LICPortfolio' }, body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    if (cacheable) {
      try {
        if (url === '/api/state' && data.account) localStorage.setItem(offlinePrefix + 'account', data.account.toLowerCase());
        localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), data }));
      } catch { /* The online workspace still works if browser storage is full or disabled. */ }
    }
    offlineData = false;
    return data;
  } catch (error) {
    if (cacheable) {
      const saved = safeStorageGet(cacheKey);
      if (saved) {
        try {
          const cached = JSON.parse(saved);
          if (Date.now() - cached.savedAt < 7 * 86400000) { offlineData = true; return cached.data; }
        } catch { /* Ignore an invalid local copy and report the network error. */ }
      }
    }
    throw error;
  }
}
function safeStorageGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function clearOfflineCopies() {
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key?.startsWith(offlinePrefix)) localStorage.removeItem(key); } } catch { /* Storage may be disabled. */ }
}
const sidebar = document.querySelector('#sidebar');
const menuToggle = document.querySelector('#menu-toggle');
const navScrim = document.querySelector('#nav-scrim');
const mobileNavigation = matchMedia('(max-width: 760px)');
function setNavigationOpen(open) {
  sidebar.classList.toggle('open', open);
  navScrim.hidden = !open;
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  if (open) {
    const activeLink = sidebar.querySelector('[aria-current="page"]') || sidebar.querySelector('.nav-item');
    activeLink?.focus();
  }
}
function navigate(next, keepSearch = false) {
  const pageChanged = page !== next;
  if (!pageChanged && !keepSearch) { setNavigationOpen(false); return; }
  clearTimeout(portfolioSearchTimer);
  if (pageChanged) { clientQuery = ''; activityQuery = ''; portfolio.activityOffset = 0; portfolio.activityHistory = []; }
  page = next;
  if (!keepSearch) { search = ''; searchInput.value = ''; statusFilter = 'All'; clearTimeout(globalSearchTimer); globalSearchId++; }
  const menuWasOpen = sidebar.classList.contains('open');
  setNavigationOpen(false);
  render();
  if (menuWasOpen) main.focus({ preventScroll: true });
  if (pageChanged) window.scrollTo(0, 0);
  if (['schemes', 'compare', 'advisor', 'calculator', 'search'].includes(next) && !catalog.records.length) refreshCatalog();
  if (state.cloud && state.connected && ['profile'].includes(next)) loadSyncStatus();
  if (state.cloud && state.connected && ['overview', 'payments', 'customers', 'profile'].includes(next)) loadPortfolio();
}
function actionLabel() { return state.connected ? (busy ? 'Syncing…' : 'Sync Gmail') : 'Connect Gmail'; }
function heading(title, subtitle, actions = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p class="subtitle">${subtitle}</p></div>${actions}</div>`;
}
function entryActions() {
  return '<div class="heading-actions"><button class="primary" data-action="new-client">' + icon('plus') + 'Add client</button>'
    + '<button class="secondary" data-action="scan-client">' + icon('camera') + 'Scan document</button></div>';
}
const entryFields = [
  ['clientName','Client name','text',true], ['policyNumber','Policy number','text',true],
  ['clientId','Client ID','text'], ['phone','Mobile number','tel'], ['email','Email address','email'],
  ['planName','Plan name','text'], ['planTerm','Plan / term','text'], ['premiumAmount','Premium amount (INR)','number'],
  ['frequency','Payment frequency','text'], ['dueDate','Next due date','date'], ['dueMonth','Due month (MM/YYYY)','text'],
  ['previousDueMonth','Previous premium due month (MM/YYYY)','text'],
  ['commencementDate','Commencement date','date'], ['maturityDate','Maturity date','date'],
  ['sumAssured','Sum assured (INR)','number'], ['status','Policy status','text']
];
function inputDate(value) {
  const s = String(value || '');
  const m = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  return m ? m[3] + '-' + m[2] + '-' + m[1] : s;
}
function openEntry(fields = {}, scanFirst = false) {
  if (overlay.hidden) lastFocus = document.activeElement;
  document.querySelector('.drawer-head > span').textContent = 'CLIENT ENTRY';
  document.querySelector('#drawer-content').innerHTML = '<h2 id="drawer-title">Add client portfolio</h2>'
    + '<p class="detail-copy">Enter policyholder details or scan a clear image of an LIC document.</p>'
    + '<div class="scan-options"><label class="secondary">' + icon('camera') + 'Take photo<input class="file-input" type="file" accept="image/*" capture="environment" data-scan></label>'
    + '<label class="secondary">' + icon('upload') + 'Upload image<input class="file-input" type="file" accept="image/jpeg,image/png,image/webp" data-scan></label></div>'
    + '<p id="scan-status" class="detail-copy" role="status">Images are read on your device. Only extracted text is sent for processing.</p>'
    + '<form id="client-entry-form"><div class="lookup-field"><label>Find an existing client or policy (optional)<br><input id="link-client-search" data-client-lookup autocomplete="off" placeholder="Type a name or policy number"></label>'
    + '<div class="client-suggestions" data-client-suggestions aria-live="polite"></div></div><p class="detail-copy" data-lookup-status role="status"></p><input type="hidden" name="existingClientId"><div class="entry-grid">'
    + entryFields.map(([key,label,type,required]) => {
      let value = fields[key] ?? '';
      if (type === 'date') value = inputDate(value);
      if (type === 'number') value = String(value).replace(/,/g, '');
      const lookup = ['clientName', 'policyNumber'].includes(key);
      const field = '<label>' + esc(label) + (required ? ' *' : '') + '<input name="' + key + '" type="' + type + '" value="' + esc(value)
        + '" maxlength="100" ' + (lookup ? 'data-client-lookup autocomplete="off" ' : '') + (required ? 'required' : '') + (type === 'number' ? ' min="0" step="0.01"' : '') + '></label>';
      return lookup ? '<div class="lookup-field">' + field + '<div class="client-suggestions" data-client-suggestions aria-live="polite"></div></div>' : field;
    }).join('') + '</div>'
    + (scanText ? '<details class="history-item"><summary>Extracted text</summary><pre class="report-text">' + esc(scanText) + '</pre></details>' : '')
    + '<div class="toolbar"><button class="primary" type="submit">Save client portfolio</button>'
    + (scanPending.length > 1 ? '<button class="secondary" type="button" data-action="scan-skip">Skip this record</button>' : '') + '</div></form>';
  overlay.hidden = false;
  document.querySelector('#close-drawer').focus();
  if (scanFirst) document.querySelector('#scan-status').textContent = 'Choose Take photo or Upload image to start.';
}
async function scanImage(file) {
  const run = ++scanRun;
  const status = document.querySelector('#scan-status');
  if (!status || !file) return;
  const update = message => { if (run === scanRun && status.isConnected) status.textContent = message; };
  try {
    update('Preparing image…');
    const result = await recognizeImage(file, update);
    if (run !== scanRun) return;
    scanText = result.text;
    update('Extracting policy fields…');
    const parsed = await api('/api/portfolio/clients/scan', { text: result.text });
    if (run !== scanRun) return;
    scanPending = parsed.candidates.slice();
    let saved = 0;
    if (result.confidence >= 75) {
      while (scanPending.length && run === scanRun) {
        try { await api('/api/portfolio/clients', { fields: scanPending[0] }); scanPending.shift(); saved++; }
        catch { break; }
      }
    }
    if (run !== scanRun) return;
    if (saved) { await loadPortfolio(); toast(saved + ' client record(s) saved.'); }
    if (scanPending.length) {
      openEntry(scanPending[0]);
      document.querySelector('#scan-status').textContent = 'Check the extracted fields before saving this record.';
    } else if (saved) {
      closePayment(); navigate('customers');
    } else {
      openEntry();
      document.querySelector('#scan-status').textContent = 'No complete labelled policy was detected. Enter the missing details below.';
    }
  } catch (error) { update(error.message || 'The image could not be read. Try a clearer photo.'); }
}
function mainAction() {
  if (state.cloud) return state.connected
    ? `<button class="primary" data-action="cloud-sync" ${busy || cloudGmail?.syncing ? 'disabled' : ''}>${icon('refresh')}${cloudGmail?.syncing ? 'Syncing Gmail…' : 'Sync Gmail'}</button>`
    : `<button class="primary" data-page="profile">${icon('mail')}Connect Gmail</button>`;
  return `<button class="primary" data-action="gmail-action" ${busy ? 'disabled' : ''}>${icon(state.connected ? 'refresh' : 'link')}${actionLabel()}</button>`;
}
function accountPage() {
  const heading = authMode === 'signin' ? 'Welcome back' : authMode === 'signup' ? 'Create your workspace' : 'Verify your email';
  const body = authMode === 'signin'
    ? '<p class="auth-copy">Sign in with the Google account registered for your PolicyMitra workspace.</p><a class="primary auth-google" href="/auth/signin"><svg class="google-icon" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.5-.1-2.9-.4-4.3H24v8.1h11a9.4 9.4 0 0 1-4.1 6.2v5.2h6.6c3.9-3.6 6.1-8.8 6.1-15.2z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.2c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.5H5.8v5.3A20.4 20.4 0 0 0 24 44z"/><path fill="#FBBC05" d="M12.6 27.3a12 12 0 0 1 0-7.6v-5.3H5.8a20 20 0 0 0 0 18.2z"/><path fill="#EA4335" d="M24 11.2c3 0 5.7 1 7.8 3l5.9-5.9A19.5 19.5 0 0 0 24 3 20.4 20.4 0 0 0 5.8 14.4l6.8 5.3c1.6-4.9 6.1-8.5 11.4-8.5z"/></svg>Continue with Google</a>'
    : authMode === 'signup'
      ? '<p class="auth-copy">Set up your secure workspace to manage clients and policies.</p><form id="signup-form" class="auth-form">'
        + '<label>Agent / client ID<input name="clientId" required maxlength="80" autocomplete="username" placeholder="Enter your registered ID"></label>'
        + '<label>Full name<input name="name" required maxlength="100" autocomplete="name" placeholder="Your name"></label>'
        + '<label>Mobile number<input name="mobile" type="tel" required autocomplete="tel" placeholder="+91"></label>'
        + '<label>Registered email address<input name="email" type="email" required autocomplete="email" placeholder="name@example.com"></label>'
        + '<button class="primary" type="submit">Continue with email</button></form>'
      : '<p class="auth-copy">Enter the six-digit code sent to <strong>' + esc(signupEmail) + '</strong>.</p>'
        + '<form id="verify-form" class="auth-form"><label>Email verification code<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="one-time-code" placeholder="000000"></label>'
        + '<button class="primary" type="submit">Verify email</button></form>';
  return '<section class="auth-shell" aria-labelledby="auth-page-title"><div class="auth-main">'
    + '<header class="auth-top"><a class="auth-back" href="/"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg>Back</a></header>'
    + '<section class="auth-card"><div class="auth-brand"><img class="account-mark" src="/brand-mark.svg" alt=""><span>'
    + 'PolicyMitra<small>Independent agent workspace</small></span></div>'
    + '<div class="auth-eyebrow">WORKSPACE ACCESS</div><h1 id="auth-page-title">' + heading + '</h1>' + body
    + (authMode !== 'verify' ? '<div class="auth-switch"><span>' + (authMode === 'signin' ? 'New to PolicyMitra?' : 'Already have an account?')
      + '</span><button type="button" data-action="' + (authMode === 'signin' ? 'show-signup' : 'show-signin') + '">'
      + (authMode === 'signin' ? 'Create account' : 'Sign in') + '</button></div>' : '')
    + '</section><footer class="auth-footer"><a href="/privacy">Privacy notice</a><span>·</span><a href="/terms">Terms of use</a></footer></div>'
    + '<aside class="auth-aside" aria-label="About PolicyMitra"><div class="auth-visual">'
    + '<div class="auth-aside-copy"><p>POLICYMITRA WORKSPACE</p><h2>Your client portfolio, clearly organized.</h2>'
    + '<span>Keep policy details, upcoming premiums and client communication together.</span></div>'
    + '<div class="auth-preview" aria-hidden="true"><div class="auth-preview-head"><img src="/brand-mark.svg" alt=""><div>Portfolio overview<small>Sample workspace</small></div><i></i></div>'
    + '<div class="auth-preview-label">UPCOMING PREMIUMS</div><div class="auth-preview-row"><b>AC</b><span>Sample client A<small>Monthly premium</small></span><strong>₹4,250</strong></div>'
    + '<div class="auth-preview-row"><b>BC</b><span>Sample client B<small>Quarterly premium</small></span><strong>₹7,800</strong></div></div></div>'
    + '<div class="auth-aside-foot">PolicyMitra <span>Independent agent workspace</span></div></aside></section>';
}
function relevantRows() {
  const now = new Date();
  const start = period === 'last' ? new Date(now.getFullYear(), now.getMonth() - 1, 1)
    : period === 'six' ? new Date(now.getFullYear(), now.getMonth() - 5, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const end = period === 'last' ? new Date(now.getFullYear(), now.getMonth(), 1) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return state.rows.filter(r => new Date(r.date) >= start && new Date(r.date) < end);
}
function sum(rows) {
  return rows.filter(r => state.mode === 'gmail' || r.status === 'Received').reduce((a, r) => a + r.amount, 0);
}
function chart() {
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 5 + i, 1));
  const vals = months.map(d => sum(state.rows.filter(r => {
    const x = new Date(r.date);
    return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth();
  })));
  const max = Math.max(...vals, 1);
  const pts = vals.map((v, i) => [8 + i * 384 / 5, 122 - (v / max) * 100]);
  let line = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x, y] = pts[i], mid = (x0 + x) / 2;
    line += ` C ${mid} ${y0}, ${mid} ${y}, ${x} ${y}`;
  }
  return `<div class="chart" aria-label="Premium trend over the last six months">
    <div class="chart-title">6-month premium trend</div>
    <svg viewBox="0 0 400 136" preserveAspectRatio="none" role="img" aria-label="Monthly premium trend">
      <defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#a798ff" stop-opacity=".55"/><stop offset="1" stop-color="#a798ff" stop-opacity=".02"/></linearGradient></defs>
      <path d="M8 22H392 M8 55H392 M8 88H392 M8 122H392" fill="none" stroke="#ffffff" stroke-opacity=".14" stroke-dasharray="4 5"/>
      <path d="${line} L392 122 L8 122 Z" fill="url(#chart-fill)"/>
      <path d="${line}" fill="none" stroke="#c5baff" stroke-width="3" stroke-linecap="round"/>
      <circle cx="392" cy="${pts[5][1]}" r="5" fill="#d8fff0" stroke="#7766db" stroke-width="2"/>
    </svg>
    <div class="chart-labels">${months.map(d => `<span>${monthLabel(d)}</span>`).join('')}</div>
  </div>`;
}
function stat(label, value, caption, symbol, tone) {
  return `<div class="stat"><div class="stat-top"><span>${label}</span><span class="stat-icon ${tone}">${icon(symbol)}</span></div><div class="stat-value">${value}</div><div class="stat-caption">${caption}</div></div>`;
}
function statusPill(status) {
  const good = status === 'Received' || status === 'Reviewed' || status === 'Processed';
  return `<span class="status ${good ? 'good' : 'wait'}">${esc(status)}</span>`;
}
function paymentTable(rows, title, subtitle, viewAll = false) {
  return `<section class="panel"><div class="panel-head"><div><h2>${title}</h2><p>${subtitle}</p></div>
    ${viewAll ? `<button class="text-button" data-page="payments">View all ${icon('arrow')}</button>` : ''}</div>
    ${rows.length ? `<div class="table-scroll"><table><thead><tr><th>Customer</th><th>Policy number</th><th>Amount</th><th>${state.mode === 'gmail' ? 'Email date' : 'Date'}</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows.map(r => `<tr tabindex="0" role="button" aria-label="View payment for ${esc(r.name)}" data-payment="${esc(r.id)}">
      <td>${person(r.name)}</td><td class="policy">${esc(r.policy)}</td><td class="amount">${money(r.amount)}</td><td>${dateLabel(r.date)}</td><td>${statusPill(r.status)}</td><td class="row-arrow">${icon('chevron')}</td>
    </tr>`).join('')}</tbody></table></div>` : '<div class="empty">No matching payments found.</div>'}</section>`;
}
function overview() {
  if (state.cloud) {
    const s = portfolio.summary;
    return heading('Portfolio overview', 'Your clients, policies and upcoming premiums.', state.connected ? entryActions() : '')
      + (!state.connected ? '<section class="workspace-notice"><div class="integration-badge">' + icon('mail') + '</div><div><strong>Connect Gmail to import LIC data</strong><p>Manage your connection from your profile.</p></div><button class="secondary" data-page="profile">Open profile</button></section>' : '')
      + '<div class="stats">'
      + stat('Clients', s?.clients ?? '—', 'Client portfolios', 'users', 'purple')
      + stat('Policies', s?.policies ?? '—', 'Policy records', 'wallet', 'teal')
      + stat('Upcoming due dates', s?.upcoming ?? '—', 'Next 30 days', 'clock', 'amber')
      + '</div>' + upcomingTable(s?.dueWithin30Days || [])
      + '<div class="toolbar"><button class="secondary" data-page="customers">View clients ' + icon('arrow') + '</button><button class="secondary" data-page="payments">View payments ' + icon('arrow') + '</button></div>';
  }
  const rows = relevantRows();
  const total = sum(rows);
  const now = new Date();
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevTotal = sum(state.rows.filter(r => {
    const d = new Date(r.date);
    return d.getMonth() === previous.getMonth() && d.getFullYear() === previous.getFullYear();
  }));
  const diff = prevTotal ? ((total - prevTotal) / prevTotal * 100) : null;
  const trend = period === 'month' && diff !== null && state.mode === 'demo'
    ? `<span class="trend ${diff < 0 ? 'negative' : ''}">${icon('trend')}${diff > 0 ? '+' : ''}${diff.toFixed(1)}%</span><span>vs last month</span>`
    : `<span>${state.mode === 'demo' ? 'Sample payment totals' : 'Amounts extracted from Gmail'}</span>`;
  const pending = rows.filter(r => r.status === 'Pending' || r.status === 'Needs review').length;
  const controls = `<div class="heading-actions"><select id="period" class="period" aria-label="Portfolio period">
    <option value="month" ${period === 'month' ? 'selected' : ''}>This month</option>
    <option value="last" ${period === 'last' ? 'selected' : ''}>Last month</option>
    <option value="six" ${period === 'six' ? 'selected' : ''}>Last 6 months</option></select>${mainAction()}</div>`;
  return heading('Portfolio overview', `Track customer premiums and review recent payments. ${state.mode === 'demo' ? '<span class="sample-tag">Sample data</span>' : ''}`, controls)
    + `<section class="hero"><div class="hero-copy">
       <div class="hero-label">${icon('rupee')}${state.mode === 'demo' ? 'Premium collected' : 'Detected premiums'}</div>
       <div class="hero-value">${money(total)}</div><div class="hero-foot">${trend}</div>
      </div>${chart()}</section>
      <div class="stats">
      ${stat('Payments', rows.length, 'In selected period', 'wallet', 'purple')}
      ${stat('Customers', new Set(rows.map(r => r.name).filter(n => n !== 'Unidentified customer')).size, 'With payment activity', 'users', 'teal')}
      ${stat(state.mode === 'demo' ? 'Pending' : 'Needs review', pending, 'Payments to review', 'clock', 'amber')}
      </div>`
    + paymentTable(rows.slice(0, 6), 'Recent payments', 'Latest customer payment activity', true);
}
function filteredRows() {
  const term = search.trim().toLowerCase();
  return state.rows.filter(r => (!term || [r.name, r.policy, r.plan, r.reference].some(v => v.toLowerCase().includes(term)))
    && (statusFilter === 'All' || r.status === statusFilter));
}
function portfolioSearch(id, value, placeholder, label = '') {
  return '<div class="portfolio-search">' + (label ? '<label class="portfolio-search-caption" for="' + id + '">' + esc(label) + '</label>' : '')
    + '<div class="portfolio-search-field">' + icon('search')
    + '<input id="' + id + '" type="search"' + (label ? '' : ' aria-label="' + esc(placeholder) + '"')
    + ' placeholder="' + esc(placeholder) + '" value="' + esc(value) + '" autocomplete="off"></div></div>';
}
function payments() {
  if (state.cloud && state.connected) {
    return heading('Payments', 'Browse premium due lists and commission bills across your clients and policies.')
      + commissionActivity(portfolio.activity || []);
  }
  const statuses = [...new Set(state.rows.map(r => r.status))];
  return heading('Payments', 'Browse and review payment notifications.')
    + `<div class="toolbar"><label>Filter by status <select id="status-filter"><option>All</option>
      ${statuses.map(s => `<option ${s === statusFilter ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
      ${search ? `<button class="secondary" data-action="clear-search">Clear search</button>` : ''}</div>`
    + paymentTable(filteredRows(), 'Payment activity', search ? `Results for “${esc(search)}”` : 'All available payment records');
}
function commissionActivity(rows) {
  const activitySortOptions = [
    ['due-desc', 'Due date · Latest first'], ['due-asc', 'Due date · Soonest first'],
    ['newest', 'Recently added'], ['oldest', 'Oldest added'],
    ['name-asc', 'Client name · A to Z'], ['name-desc', 'Client name · Z to A'],
    ['premium-asc', 'Premium · Low to high (adjustments last)'], ['premium-desc', 'Premium · High to low (adjustments last)'],
    ['plan-asc', 'Plan · A to Z'], ['plan-desc', 'Plan · Z to A']
  ];
  const value = v => v == null || v === '' ? '—' : esc(v);
  const amount = v => {
    if (v == null || v === '') return '—';
    const n = Number(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? esc(n < 0 ? '−₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : money(n)) : esc(v);
  };
  const loading = portfolioLoadingPage === 'payments';
  const pageNumber = (portfolio.activityHistory || []).length + 1;
  const resultLabel = loading ? 'Loading payment records…' : rows.length + (rows.length === 1 ? ' record' : ' records')
    + ' on this page' + (portfolio.activityTotal != null ? ' · ' + portfolio.activityTotal.toLocaleString('en-IN') + ' matching records' : '');
  return '<section class="panel commission-panel" aria-labelledby="commission-title">'
    + '<header class="commission-header"><span class="commission-mark">' + icon('wallet') + '</span>'
    + '<div><h2 id="commission-title" tabindex="-1">Payment activity</h2><p>Review imported premium due lists and commission bills by client and policy.</p></div></header>'
    + '<div class="commission-filters">'
    + portfolioSearch('activity-search', activityQuery, 'Search client, policy or plan', 'Find a record')
    + '<label class="commission-sort">Report type<select id="activity-type">'
    + [['', 'All reports'], ['Premium due list', 'Premium due lists'], ['Commission bill', 'Commission bills']].map(([v, label]) =>
      '<option value="' + esc(v) + '" ' + (activityType === v ? 'selected' : '') + '>' + label + '</option>').join('') + '</select></label>'
    + '<label class="commission-sort">Sort by<select id="activity-sort">' + activitySortOptions.map(([value, label]) =>
      '<option value="' + value + '" ' + (activitySort === value ? 'selected' : '') + '>' + label + '</option>').join('') + '</select></label>'
    + '<label class="commission-sort">Records per page<select id="activity-size">'
    + [20, 50].map(n => '<option value="' + n + '" ' + (activityPageSize === n ? 'selected' : '') + '>' + n + '</option>').join('') + '</select></label></div>'
    + '<div class="commission-results" aria-busy="' + loading + '">'
      + (portfolio.activityIndexing ? '<p class="profile-sync-note" role="status">Existing payments are being indexed. <button class="secondary" data-action="refresh-payments">Refresh payments</button></p>' : '')
    + (rows.length ? '<div class="activity-card-grid">'
      + rows.map(r => {
        const f = r.fields || {};
        const premiumValue = f.paidAmount ?? f.premiumAmount;
        const commissionValue = f.estimatedCommission != null && f.estimatedCommission !== '' ? f.estimatedCommission : f.commissionAmount;
        const adjustment = [premiumValue, commissionValue].some(v => v != null && v !== '' && Number(String(v).replace(/,/g, '')) < 0);
        const commissionVariants = Array.isArray(f.commissionVariants) ? f.commissionVariants : [];
        const commissionLabel = commissionVariants.length > 1 ? 'Reported commission differs'
          : Number(String(commissionValue ?? '').replace(/,/g, '')) < 0 ? 'Commission adjustment' : 'Commission';
        const commissionText = commissionVariants.length > 1 ? 'Review: ' + commissionVariants.map(amount).join(' / ')
          : (f.estimatedCommission != null && f.estimatedCommission !== '' ? 'Est. ' : '') + amount(commissionValue);
        const client = String(f.clientName || f.description || '').trim();
        const flags = (adjustment ? '<span class="activity-adjustment">Adjustment / reversal</span>' : '')
          + (r.duplicateReportCount > 1 ? '<span class="activity-duplicates">Matched across ' + esc(r.duplicateReportCount) + ' imports</span>' : '');
        return '<article class="activity-card">'
          + '<header class="activity-card-head"><div class="activity-client"><span class="commission-avatar" aria-hidden="true">'
          + (client ? esc(initials(client)) : icon('users')) + '</span><div><span class="activity-client-label">Client</span><h3>' + value(client) + '</h3></div></div>'
          + (r.type ? '<span class="activity-type">' + value(r.type) + '</span>' : '') + '</header>'
          + (flags ? '<div class="activity-card-badges">' + flags + '</div>' : '')
          + (r.type === 'Premium due list'
            ? '<dl class="activity-card-facts">'
              + [['S.No', f.serialNumber], ['Policy number', f.policyNumber], ['Name of assured', f.clientName],
                ['D.o.C · Commencement date', f.commencementDate], ['Pln/Tm · Plan / term', f.planTerm],
                ['Mod · Mode', f.frequency], ['FUP · First unpaid premium', f.dueMonth || f.dueDate],
                ['Flg · Flag', f.flag], ['Due · Installments due', f.dueCount]]
                .map(([label, v]) => '<div class="activity-fact"><dt>' + esc(label) + '</dt><dd>' + value(v) + '</dd></div>').join('')
              + '<div class="activity-fact"><dt>GST</dt><dd>' + amount(f.taxAmount) + '</dd></div>'
              + '<div class="activity-fact"><dt>TotPrem · Total premium</dt><dd>' + amount(f.totalPremium) + '</dd></div></dl>'
            : '<dl class="activity-card-facts"><div class="activity-fact"><dt>Policy number</dt><dd>' + value(f.policyNumber) + '</dd></div>'
          + '<div class="activity-fact"><dt>Plan / term</dt><dd>' + value(f.planTerm) + '</dd></div>'
          + '<div class="activity-fact"><dt>' + (r.type === 'Commission bill' ? 'Bill period' : 'Due date / month') + '</dt><dd>' + value(f.reportDueDate || f.dueDate || f.dueMonth) + '</dd></div>'
          + (r.type === 'Commission bill' && f.adjustmentDate ? '<div class="activity-fact"><dt>Adjustment date</dt><dd>' + value(f.adjustmentDate) + '</dd></div>' : '')
          + [['Mode', f.frequency], ['FUP · First unpaid premium', f.dueMonth], ['Flag', f.flag],
            ['Commencement date', f.commencementDate], ['Risk date', f.riskDate], ['CBO', f.branchCode]]
            .filter(([, v]) => v != null && v !== '').map(([label, v]) =>
              '<div class="activity-fact"><dt>' + esc(label) + '</dt><dd>' + value(v) + '</dd></div>').join('')
              + '</dl>')
          + '<div class="activity-card-amounts"><div><span>' + (r.type === 'Premium due list' ? 'InstPrem · Instalment premium' : Number(String(premiumValue ?? '').replace(/,/g, '')) < 0 ? 'Premium adjustment' : 'Premium') + '</span><strong>' + amount(premiumValue) + '</strong></div>'
          + '<div><span>' + commissionLabel + '</span><strong>' + commissionText + '</strong></div></div>'
          + '<div class="activity-card-foot"><button type="button" class="secondary" data-entry="' + esc(r.id) + '" aria-label="View details' + (client ? ' for ' + esc(client) : '') + '">View details ' + icon('arrow') + '</button></div>'
          + '</article>';
      }).join('')
      + '</div>' : '<div class="empty">' + (loading ? 'Loading payment records…' : portfolio.activityIndexing ? 'Preparing payment records…' : activityQuery.trim() ? 'No payment records match your search.' : 'No payment records to show yet.') + '</div>')
    + '</div><footer class="commission-footer"><span role="status">' + resultLabel + '</span>'
    + '<nav class="commission-pagination" aria-label="Commission activity pages"><span>Page ' + pageNumber + '</span>'
    + '<button type="button" class="secondary" data-action="activity-prev" ' + (loading || pageNumber === 1 ? 'disabled' : '') + '>Previous</button>'
    + '<button type="button" class="secondary" data-action="activity-next" ' + (loading || !portfolio.activityMore ? 'disabled' : '') + '>Next</button></nav></footer></section>';
}
function openActivity(id) {
  const entry = (portfolio.activity || []).find(r => r.id === id);
  if (!entry) return;
  lastFocus = document.activeElement;
  const labels = { ...Object.fromEntries(portfolioFields), commissionAmount: 'Commission amount', paidAmount: 'Paid amount',
    paymentDate: 'Payment date', planNumber: 'Plan number', email: 'Email', phone: 'Phone', description: 'Description', riskDate: 'Risk date', branchCode: 'CBO', adjustmentDate: 'Adjustment date', reportDueDate: 'Report due date', dueCount: 'Installments due', flag: 'Flag', taxAmount: 'GST', totalPremium: 'Total premium', estimatedCommission: 'Estimated commission', paymentAmount: 'Payment', recoveryAmount: 'Recovery', serialNumber: 'Serial number', recordType: 'Record type' };
  Object.assign(labels, { paidAmount: 'Premium on bill', reportDueDate: 'Due date on bill', planTerm: 'Plan / term',
    dueMonth: 'Premium due month', premiumAmount: 'Premium amount', commencementDate: 'Commencement date' });
  const priority = ['clientName','policyNumber','planTerm','frequency','reportDueDate','dueDate','dueMonth',
    'paidAmount','premiumAmount','commissionAmount','estimatedCommission','totalPremium','taxAmount',
    'dueCount','commencementDate','riskDate','adjustmentDate','branchCode','description','paymentAmount','recoveryAmount'];
  const fields = [...new Set([...priority, ...Object.keys(entry.fields)])]
    .filter(k => k !== 'extra' && k !== 'recordType' && entry.fields[k] != null && entry.fields[k] !== '')
    .map(k => [labels[k] || k, entry.fields[k]]).concat(Object.entries(entry.fields.extra || {}));
  document.querySelector('.drawer-head > span').textContent = 'IMPORTED ACTIVITY';
  document.querySelector('#drawer-content').innerHTML = '<h2 id="drawer-title">' + esc(entry.type || 'LIC report') + '</h2>'
    + '<dl class="detail-list">' + fields.map(([k,v]) => '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl>';
  overlay.hidden = false; document.querySelector('#close-drawer').focus();
}
function customers() {
  if (state.cloud && state.connected) {
    return heading('Clients', 'Search and manage client portfolios and policies.', entryActions())
      + '<section class="panel"><div class="panel-head"><div><h2>Client portfolios</h2><p>' + (portfolio.total == null ? 'Imported client records' : esc(portfolio.total.toLocaleString()) + ' matching clients') + '</p></div></div>'
      + portfolioSearch('client-search', clientQuery, 'Search client name, ID or policy number')
      + '<label class="portfolio-sort">Sort by <select id="client-sort"><option value="recent" ' + (clientSort === 'recent' ? 'selected' : '') + '>Recently updated</option><option value="oldest" ' + (clientSort === 'oldest' ? 'selected' : '') + '>Oldest updated</option></select></label>'
      + (portfolioLoadingPage === 'customers' ? '<div class="empty">Loading clients…</div>' : portfolio.clients.length ? '<div class="client-card-grid">'
        + portfolio.clients.map(c => {
          const policies = c.policies || [];
          return '<article class="client-card"><div class="client-card-head"><div class="client-avatar">' + esc(initials(c.clientName)) + '</div>'
            + '<div class="client-identity"><span>CLIENT PORTFOLIO</span><h3>' + esc(c.clientName) + '</h3><p>' + (c.clientId ? 'Client ID · ' + esc(c.clientId) : 'Client ID not recorded') + '</p></div>'
            + '<span class="client-policy-count">' + policies.length + (policies.length === 1 ? ' policy' : ' policies') + '</span></div>'
            + '<div class="client-card-body">'
            + (policies.length ? policies.map(p => '<section class="client-policy-detail"><div class="client-card-label">POLICY NUMBER</div>'
              + '<span class="client-policy-chip">' + esc(p.policyNumber || 'Number unavailable') + '</span>'
              + '<dl class="client-policy-facts">'
              + [['Payment frequency', p.frequency], ['Plan / term', p.planTerm], ['Previous premium due month', p.previousDueMonth],
                ['Last reported due month (FUP)', p.dueMonth], ['Next due date', p.dueDate],
                ['Premium amount (INR)', p.premiumAmount != null && p.premiumAmount !== '' ? money(p.premiumAmount) : '']]
                .map(([label, value]) => '<div><dt>' + esc(label) + '</dt><dd>' + esc(value || 'Not recorded') + '</dd></div>').join('')
              + '</dl></section>').join('') : '<p class="client-card-empty">No policies recorded</p>') + '</div>'
            + '<div class="client-card-foot"><button class="text-button" data-client="' + esc(c.id) + '" aria-label="Open portfolio for ' + esc(c.clientName) + '">Open portfolio ' + icon('arrow') + '</button></div></article>';
        }).join('')
      + '</div>' : '<div class="empty">' + (clientQuery ? 'No clients match your search.' : 'No client portfolios yet. Check Gmail sync in your profile.') + '</div>') + '</section>'
      + '<div class="toolbar"><span class="detail-copy">Page ' + (Math.floor((portfolio.offset || 0) / 20) + 1) + '</span><button class="secondary" data-action="clients-prev" ' + (portfolio.offset ? '' : 'disabled') + '>Previous</button>'
      + '<button class="secondary" data-action="clients-next" ' + (portfolio.more ? '' : 'disabled') + '>Next</button></div>';
  }
  const term = search.trim().toLowerCase();
  const groups = new Map();
  for (const r of state.rows) {
    if (term && ![r.name, r.policy].some(v => v.toLowerCase().includes(term))) continue;
    if (!groups.has(r.name)) groups.set(r.name, []);
    groups.get(r.name).push(r);
  }
  const items = [...groups.entries()];
  return heading('Customers', 'Customers identified in your payment records.')
    + `<section class="panel"><div class="panel-head"><div><h2>Customer directory</h2><p>${items.length} customers</p></div></div>
    ${items.length ? `<div class="table-scroll"><table><thead><tr><th>Customer</th><th>Latest policy</th><th>Payments</th><th>Last activity</th><th></th></tr></thead>
    <tbody>${items.map(([name, rows]) => `<tr tabindex="0" role="button" data-payment="${esc(rows[0].id)}" aria-label="View latest payment for ${esc(name)}">
      <td>${person(name)}</td><td>${esc(rows[0].policy)}</td><td>${rows.length}</td><td>${dateLabel(rows[0].date)}</td><td class="row-arrow">${icon('chevron')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No customers found.</div>'}</section>`;
}
function gmailPage() {
  if (state.cloud) {
    const profileName = state.registered || 'Signed-in employee';
    return heading('Profile & settings', 'Manage your account, Gmail imports and privacy preferences.')
      + `<div class="profile-layout"><section class="panel profile-hero" aria-label="Account">
        <div class="profile-identity"><div class="avatar" aria-hidden="true">${esc(initials(profileName))}</div>
          <div><p>Workspace account</p><h2>${esc(profileName)}</h2></div></div>
        <div class="profile-hero-actions"><button class="secondary" data-action="guide-open">${icon('book')}Quick start guide</button>
          <button class="secondary" data-action="logout">Sign out</button></div></section>
        <section class="panel profile-settings-card"><div class="panel-head"><div><h2>Agent profile</h2>
          <p>These details appear on client payment notifications.</p></div></div>
          <form id="agent-profile-form" class="payment-email-form profile-agent-form">
            <label>Agent name<input name="name" required maxlength="100" value="${esc(state.agentProfile?.name || '')}"></label>
            <label>Mobile number<input name="mobile" type="tel" required maxlength="20" value="${esc(state.agentProfile?.mobile || '')}"></label>
            <label>Agent code<input name="agentCode" required maxlength="80" value="${esc(state.agentProfile?.agentCode || '')}"></label>
            <label>Account email<input type="email" readonly value="${esc(state.agentProfile?.email || state.registered || '')}"></label>
            <button type="submit" class="primary">Save agent profile</button>
          </form></section>
        <div class="profile-settings-grid">${gmailSettingsCard()}${state.connected ? privacySettings() : ''}</div>
        ${state.connected ? syncHistory() + `<details id="profile-disconnect" class="panel profile-disconnect">
          <summary>Disconnect Gmail</summary><div><p>This removes the Gmail connection and permanently deletes imported data for this account.</p>
          <button class="secondary profile-delete" data-action="cloud-disconnect" ${privacySaving ? 'disabled' : ''}>Disconnect and delete imported data</button></div></details>` : ''}
      </div>`;
  }
  return heading('Gmail connection', 'Manage access to payment notification emails.')
    + `<section class="panel integration-panel"><div class="integration-badge">${icon('mail')}</div>
    <h2>${state.connected ? 'Gmail connected' : 'Connect your Gmail account'}</h2>
    <p>${state.connected ? `Connected as <strong>${esc(state.account)}</strong>. Sync imports matching payment notifications into this local session.`
      : 'Authorize read-only access to find LIC payment notifications. You choose which Google account to connect.'}</p>
    ${state.connected ? `<p>Last sync: ${state.lastSync ? dateLabel(state.lastSync) : 'Not synced yet'}${state.limited ? ' · Limited to the latest 200 matching emails' : ''}</p>
      <div class="toolbar"><button class="primary" data-action="gmail-action" ${busy ? 'disabled' : ''}>${icon('refresh')}${busy ? 'Syncing…' : 'Sync Gmail'}</button>
      <button class="secondary" data-action="disconnect" ${busy ? 'disabled' : ''}>Disconnect</button></div>`
      : state.configured ? `<button class="primary" data-action="authorize">${icon('link')}Authorize with Google</button>`
      : `<p>Google OAuth is not configured yet. Set up a Google Cloud OAuth web client and add its credentials to the local <code>.env</code> file.</p>
      <ol><li>Enable the Gmail API in Google Cloud.</li><li>Create a Web application OAuth client with redirect URI <code>http://localhost:3000/auth/google/callback</code>.</li>
      <li>Copy <code>.env.example</code> to <code>.env</code>, enter your client ID and secret, then restart the app.</li></ol>`}
    <p>Access is read-only. Imported details stay in server memory for this session. Review extracted information against the original email before relying on it.</p>
    </section>`;
}
function gmailSettingsCard() {
  const syncing = busy || cloudGmail?.syncing || cloudGmail?.running;
  return `<section class="panel profile-settings-card" aria-labelledby="gmail-settings-title">
    <header class="settings-card-head"><span class="settings-mark">${icon('mail')}</span>
      <div><h2 id="gmail-settings-title">Gmail imports</h2><p>Read-only access to eligible LIC report emails.</p></div>
      <span class="status ${state.connected ? 'good' : 'wait'}">${state.connected ? 'Connected' : 'Not connected'}</span>
    </header>
    ${state.connected ? `<dl class="profile-sync-facts">
      <div><dt>Connected inbox</dt><dd>${esc(state.account || cloudGmail?.account || '—')}</dd></div>
      <div><dt>Last sync</dt><dd>${cloudGmail?.lastSync ? esc(workspaceDateTime(cloudGmail.lastSync)) : cloudGmail ? 'Waiting for first sync' : 'Checking…'}</dd></div>
      <div><dt>Queued emails</dt><dd>${esc(cloudGmail?.pending ?? '—')}</dd></div>
      <div><dt>Reports saved</dt><dd>${esc(cloudGmail?.imported ?? '—')}</dd></div></dl>
      ${cloudGmail?.scanning ? '<p class="profile-sync-note">Scanning older emails.</p>' : ''}
      ${cloudGmail?.portfolioPending ? `<p class="profile-sync-note">${esc(cloudGmail.portfolioPending)} emails are being processed into the portfolio.</p>` : ''}
      ${cloudGmail?.unrecognized ? `<div class="catalog-warning"><p>${esc(cloudGmail.unrecognized)} saved reports had no detectable policy rows. Their emails remain in Gmail.</p>
        <button class="secondary" data-action="unrecognized-toggle">${unrecognizedReports ? 'Hide report list' : 'View affected reports'}</button></div>` : ''}
      ${unrecognizedReports ? unrecognizedReportList() : ''}
      ${cloudGmail?.error ? `<p class="catalog-warning">${esc(cloudGmail.error)}</p>` : ''}
      <div class="settings-card-actions"><button class="primary" data-action="cloud-sync" ${syncing ? 'disabled' : ''}>${icon('refresh')}${syncing ? 'Syncing Gmail…' : 'Sync Gmail'}</button>
        <button class="secondary" data-action="refresh-profile">Refresh status</button><span>Automatic sync every 3 days</span></div>`
    : `<p>Connect an approved inbox to import reports from <strong>automailer.sdc@licindia.com</strong>.</p>
      ${state.configured ? '<button class="primary" data-action="authorize">Connect Gmail</button>' : '<p>Ask your workspace administrator to finish the Gmail setup.</p>'}`}
    <a class="settings-privacy-link" href="/privacy" target="_blank" rel="noopener">Read the privacy notice</a></section>`;
}
function unrecognizedReportList() {
  const list = unrecognizedReports;
  if (list.loading) return '<p class="profile-sync-note">Loading affected reports…</p>';
  if (list.error) return '<p class="catalog-warning">Could not load affected reports. Close and reopen the list to retry.</p>';
  return '<div class="history-item"><p>These reports were saved, but the importer found no policy rows in the extracted content. Check the original attachment for its format.</p>'
    + (list.reports.length ? '<ul class="profile-sync-history">' + list.reports.map(r => '<li><div><strong>' + esc(r.subject || 'Untitled report')
      + '</strong><small>' + esc(workspaceDateTime(r.received_at)) + ' · ' + esc(r.report_type || 'LIC report') + '</small></div>'
      + '<a href="https://mail.google.com/mail/?authuser=' + encodeURIComponent(state.account) + '#all/' + encodeURIComponent(r.message_id)
      + '" target="_blank" rel="noopener noreferrer">Open Gmail</a></li>').join('') + '</ul>' : '<p>No reports found on this page.</p>')
    + '<div class="toolbar">' + (list.offset ? '<button class="secondary" data-action="unrecognized-prev">Previous</button>' : '')
    + (list.more ? '<button class="secondary" data-action="unrecognized-next">Next</button>' : '') + '</div></div>';
}
const portfolioFields = [
  ['clientName', 'Client name'], ['clientId', 'Client ID'], ['policyNumber', 'Policy number'],
  ['planName', 'Policy or plan name'], ['premiumAmount', 'Premium amount (INR)'], ['frequency', 'Payment frequency'],
  ['commencementDate', 'Commencement date'], ['maturityDate', 'Maturity date'], ['dueDate', 'Premium due date'],
  ['dueMonth', 'Premium due month'], ['previousDueMonth', 'Previous premium due month'], ['planTerm', 'Plan / term'],
  ['sumAssured', 'Sum assured (INR)'], ['status', 'Policy status']
];
function upcomingTable(rows) {
  const summary = portfolio.summary || {};
  const fact = (label, value) => '<div><dt>' + esc(label) + '</dt><dd>' + esc(value || 'Not recorded') + '</dd></div>';
  return '<section class="panel"><div class="panel-head"><div><h2>Upcoming premiums</h2><p>Due in the next 30 days or in the current due month</p></div></div>'
    + (rows.length ? '<div class="upcoming-grid">' + rows.map(p =>
      '<article class="upcoming-card"><header><div><span class="upcoming-caption">Client</span><h3>' + esc(p.clientName || 'Name not recorded') + '</h3></div>'
      + '<button class="text-button" data-client="' + esc(p.clientId) + '">View client ' + icon('arrow') + '</button></header>'
      + '<dl class="upcoming-facts">' + fact('Policy number', p.policyNumber) + fact('FUP · Due month', p.dueMonth)
      + fact('Due date', p.dueDate) + fact('Premium', p.premiumAmount != null && p.premiumAmount !== '' ? money(p.premiumAmount) : '')
      + fact('Payment mode', p.frequency) + fact('Status', p.status) + '</dl>'
      + '<footer class="upcoming-contact">' + (contactLinks(p) || '<span>Contact details not recorded</span>')
      + '<button class="text-button" data-client="' + esc(p.clientId) + '">' + (p.phone || p.email ? 'Edit contact' : 'Add contact') + '</button></footer></article>'
    ).join('') + '</div>' : '<div class="empty">No recorded due dates or due months in this period.</div>')
    + '<div class="upcoming-pagination">'
    + (summary.upcomingOffset > 0 ? '<button class="secondary" data-action="upcoming-prev">Previous</button>' : '')
    + (summary.upcomingNextOffset != null ? '<button class="secondary" data-action="upcoming-next">Next</button>' : '') + '</div></section>';
}
function contactLinks(client) {
  const phone = String(client.phone || '').trim(), email = String(client.email || '').trim();
  return (phone && /^\+?[\d ()-]{7,20}$/.test(phone)
    ? '<a href="tel:' + esc(phone.replace(/[^+\d]/g, '')) + '">Call ' + esc(phone) + '</a>' : '')
    + (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ? '<a href="mailto:' + esc(encodeURIComponent(email)) + '">Email ' + esc(email) + '</a>' : '');
}
function privacySettings() {
  const s = portfolio.settings;
  const draft = privacyDraft && privacyDraft.account === state.account ? privacyDraft : s;
  return `<section class="panel profile-settings-card" aria-labelledby="privacy-title">
    <header class="settings-card-head"><span class="settings-mark settings-mark-privacy">${icon('shield')}</span>
      <div><h2 id="privacy-title">Privacy preferences</h2><p>Choose what future imports may include.</p></div></header>
    ${s ? `<form id="privacy-settings"><fieldset ${privacySaving ? 'disabled' : ''}>
      <label class="privacy-option"><input id="privacy-contact" type="checkbox" name="contact" ${draft?.contactEnabled ? 'checked' : ''}>
        <span><strong>Contact details</strong><small>Include explicitly labelled contact information in future drafts.</small></span></label>
      <label class="privacy-option"><input id="privacy-ocr" type="checkbox" name="ocr" ${draft?.ocrEnabled && s.ocrAvailable ? 'checked' : ''} ${s.ocrAvailable ? '' : 'disabled'}>
        <span><strong>Private OCR for scanned PDFs</strong><small>${s.ocrAvailable ? 'Allow scanned PDFs to be sent to the configured private OCR service. Enable this only if you approve the service for customer data.' : 'Your administrator has not configured a private OCR service.'}</small></span></label>
      <button class="secondary" type="submit">${privacySaving ? 'Saving…' : 'Save privacy settings'}</button></fieldset></form>`
    : `<p>${portfolioLoadingPage === 'profile' ? 'Loading privacy settings…' : 'Privacy settings are currently unavailable.'}</p>`}</section>`;
}
function syncHistory() {
  const h = portfolio.history;
  const runs = h?.runs || [];
  return `<section class="panel profile-settings-card" aria-labelledby="sync-history-title">
    <header class="settings-card-head"><span class="settings-mark">${icon('clock')}</span>
      <div><h2 id="sync-history-title">Sync history</h2><p>Gmail checks and scans. Report processing continues separately.</p></div></header>
    ${h?.errors?.length ? `<p class="catalog-warning">${h.errors.length} emails have processing errors and will be retried.</p>` : ''}
    ${runs.length ? `<ul class="profile-sync-history">${runs.slice(0, 10).map(run => `<li><div>
      <strong>${esc(workspaceDateTime(run.started_at))}</strong>${run.error_code ? `<small>${esc(run.error_code)}</small>` : ''}</div>
      ${run.imported ? `<span>${esc(run.imported)} imported during scan</span>` : ''}
      <span class="status ${run.outcome === 'success' ? 'good' : 'wait'}">${esc(run.outcome === 'success' ? 'Check completed' : run.outcome || 'Unknown')}</span></li>`).join('')}</ul>`
    : `<p>${h ? 'No sync runs yet.' : portfolioLoadingPage === 'profile' ? 'Loading sync history…' : 'Sync history is currently unavailable.'}</p>`}</section>`;
}
async function loadPortfolio(offset = 0) {
  if (!state.cloud || !state.connected) return;
  const account = state.account, activePage = page, id = ++portfolioLoadId;
  portfolioLoadingPage = activePage;
  render();
  try {
    let update = {};
    if (activePage === 'overview') update.summary = await api('/api/portfolio/summary?upcomingOffset=' + upcomingOffset);
    if (activePage === 'payments') {
      const activityOffset = portfolio.activityOffset || 0;
      const result = await api('/api/portfolio/activity?offset=' + activityOffset + '&sort=' + activitySort
        + '&limit=' + activityPageSize + '&type=' + encodeURIComponent(activityType) + '&q=' + encodeURIComponent(activityQuery.trim()));
      Object.assign(update, { activity: result.entries, activityTotal: result.total, activityMore: result.more,
        activityNextOffset: result.nextOffset, activityOffset, activityIndexing: Boolean(result.indexing) });
    }
    if (activePage === 'customers') {
      const result = await api('/api/portfolio/clients?offset=' + offset + '&sort=' + clientSort + '&q=' + encodeURIComponent(clientQuery.trim()));
      update = { clients: result.clients, more: result.more, total: result.total, offset };
    }
    if (activePage === 'profile') {
      const [settings, history] = await Promise.all([api('/api/portfolio/settings'), api('/api/portfolio/sync-history')]);
      update = { settings, history };
    }
    if (!state.connected || account !== state.account || activePage !== page || id !== portfolioLoadId) return;
    portfolio = { ...portfolio, ...update };
  } catch (error) { toast(error.message); }
  finally {
    if (id === portfolioLoadId) {
      portfolioLoadingPage = null;
      if (state.connected && activePage === page) render();
    }
  }
}
async function findLinkClients(input) {
  const id = ++linkSearchId, results = input.closest('.lookup-field')?.querySelector('[data-client-suggestions]');
  const query = input.value.trim();
  if (!results || query.length < 2) return;
  results.textContent = 'Searching…';
  try {
    const result = await api('/api/portfolio/clients?suggest=1&q=' + encodeURIComponent(query));
    if (id !== linkSearchId || !results.isConnected) return;
    clientSuggestions = clientLookupOptions(result.clients, query);
    results.innerHTML = clientSuggestions.map(({ client, policy }, index) => '<button type="button" class="client-suggestion" data-link-client="'
      + index + '"><strong>' + esc(client.clientName) + '</strong><span>'
      + (policy?.policyNumber ? 'Policy ' + esc(policy.policyNumber) : 'No policy recorded')
      + (policy?.planTerm ? ' · ' + esc(policy.planTerm) : '') + '</span></button>').join('')
      || '<small>No matching clients or policies.</small>';
  } catch (error) {
    if (id === linkSearchId && results.isConnected) results.textContent = 'Could not search. Please try again.';
  }
}
async function sendClientPaymentEmail(button) {
  if (button.disabled) return;
  button.dataset.requestId ||= crypto.randomUUID();
  button.disabled = true;
  const label = button.textContent;
  button.textContent = 'Sending notification…';
  try {
    await api('/api/portfolio/payment-email', { clientId: button.dataset.composeClient,
      policyId: button.dataset.composePolicy, requestId: button.dataset.requestId });
    button.textContent = 'Notification sent';
    toast('Payment notification accepted by Resend.');
  } catch (error) {
    button.textContent = label;
    button.disabled = false;
    toast(error.message || 'Could not confirm sending. Retry the notification.');
  }
}
async function openClient(id, offset = 0) {
  try {
    if (!catalog.records.length) await refreshCatalog();
    const [c, history] = await Promise.all([api('/api/portfolio/clients/' + encodeURIComponent(id)),
      api('/api/portfolio/clients/' + encodeURIComponent(id) + '/activity?offset=' + offset)]);
    if (!offset) lastFocus = document.activeElement;
    const labels = { ...Object.fromEntries(portfolioFields), reportDueDate: 'Due date on bill', paidAmount: 'Premium on bill',
      adjustmentDate: 'Adjustment date', dueCount: 'Installments due', taxAmount: 'GST', totalPremium: 'Total premium',
      paymentDate: 'Payment date', paymentAmount: 'Payment amount' };
    const historyHtml = history.entries.map(a => '<section class="history-item"><h4>' + esc(a.type || 'LIC report')
      + ' · ' + esc(dateLabel(a.receivedAt)) + '</h4><p>Policy ' + esc(a.policyNumber) + '</p><dl class="detail-list">'
      + Object.entries(a.fields).map(([k,v]) => '<div><dt>' + esc(labels[k] || k) + '</dt><dd>' + esc(v) + '</dd></div>').join('')
      + '</dl></section>').join('');
    document.querySelector('.drawer-head > span').textContent = 'CLIENT PORTFOLIO';
    document.querySelector('#drawer-content').innerHTML = '<h2 id="drawer-title">' + esc(c.clientName) + '</h2>'
      + '<p>Client ID · ' + esc(c.clientId || 'Not recorded') + '</p>'
      + '<div class="upcoming-contact">' + (contactLinks(c) || '<span>Contact details not recorded</span>') + '</div>'
      + '<details class="contact-editor"' + (!c.email && !c.phone ? ' open' : '') + '><summary>Edit contact details</summary>'
      + '<form id="client-contact-form" data-client-id="' + esc(c.id) + '"><label>Phone<input name="phone" type="tel" value="' + esc(c.phone || '') + '"></label>'
      + '<label>Email<input name="email" type="email" value="' + esc(c.email || '') + '"></label><button type="submit" class="secondary">Save contact</button></form></details>'
      + c.policies.map(p => {
        const details = { ...p };
        for (const a of history.entries.filter(a => a.policyNumber === p.policyNumber)) {
          for (const k of ['planName','planTerm','frequency','commencementDate','maturityDate','sumAssured','status']) {
            if (!details[k] && a.fields[k]) details[k] = a.fields[k];
          }
        }
        const scheme = linkedScheme(details);
        return '<h3>Policy ' + esc(p.policyNumber) + '</h3><dl class="detail-list">'
          + portfolioFields.filter(([k]) => !['clientName', 'clientId', 'policyNumber'].includes(k) && details[k])
            .map(([k, label]) => '<div><dt>' + esc(label) + '</dt><dd>' + esc(details[k]) + '</dd></div>').join('') + '</dl>'
          + '<button class="secondary" data-compose-client="' + esc(c.id) + '" data-compose-policy="' + esc(p.id) + '" '
          + (!c.email || !(p.dueDate || p.dueMonth) ? 'disabled' : '') + '>'
          + icon('mail') + ' Send upcoming payment notification</button> '
          + (!c.email ? '<p class="detail-copy">Add the client’s email to send a notification.</p>' : '')
          + (!(p.dueDate || p.dueMonth) ? '<p class="detail-copy">Record a due date or month to send a notification.</p>' : '')
          + (scheme ? '<button class="secondary" data-calc-scheme="' + esc(scheme.id) + '">' + icon('calculator') + 'Calculate premium</button>' : '');
      }).join('')
      + '<h3>Policy activity history</h3>' + (history.indexing ? '<p class="detail-copy">Older activity is being indexed automatically.</p>' : '')
      + (historyHtml || '<p class="detail-copy">No additional client fields found on this page.</p>')
      + '<div class="toolbar">' + (offset ? '<button class="secondary" data-client-page="' + esc(id) + '" data-offset="' + Math.max(0, offset - 25) + '">Previous</button>' : '')
      + (history.more ? '<button class="secondary" data-client-page="' + esc(id) + '" data-offset="' + (offset + 25) + '">Next</button>' : '') + '</div>';
    overlay.hidden = false; document.querySelector('#close-drawer').focus();
  } catch (error) { toast(error.message); }
}
async function loadSyncStatus() {
  if (!state.cloud || !state.connected) return;
  const account = state.account, loadId = ++cloudLoadId;
  try {
    const status = await api('/api/gmail/status');
    if (!state.connected || state.account !== account || loadId !== cloudLoadId) return;
    cloudGmail = status;
    if (page === 'profile') render();
  } catch (error) { toast(error.message); }
}
const explanations = {
  'Endowment': 'Endowment plans generally combine life cover with a benefit on survival to the end of the policy term, subject to the plan conditions.',
  'Whole Life': 'Whole life plans generally provide cover over a long duration. The policy document defines the cover end date and any other benefits.',
  'Money Back': 'Money back plans generally provide scheduled survival benefits during the term, alongside life cover. The timing and amounts depend on the plan.',
  'Term Assurance': 'Term assurance primarily provides life cover for a specified period. Maturity and other benefits vary by plan and option.',
  'Riders': 'A rider adds specified cover to an eligible base policy. Availability, exclusions and limits depend on the rider and base policy.',
  'Pension': 'Pension plans are designed around retirement income or an annuity. Accumulation and income options depend on the product.',
  'Unit Linked': 'Unit-linked plans combine insurance with units in investment funds. Fund values can fluctuate and charges apply.',
  'Health Insurance': 'Health plans provide benefits for specified insured events. Definitions, exclusions and payment conditions are set out in the policy.',
  'Micro Insurance': 'Micro insurance products offer smaller-scale cover. Benefits and eligibility vary by product.',
  'GIFT City': 'GIFT City products have their own eligibility, currency and policy conditions. Consult the linked documents for the specific plan.',
  'Pension & Group': 'Group and pension products cover different arrangements for members or retirement. Benefits depend on the scheme and applicable policy terms.',
  'Withdrawn': 'This version appears in LIC’s withdrawn-plan archive. Existing policy benefits depend on the policy document and issue date.'
};
const schemeCategories = ['Endowment', 'Whole Life', 'Money Back', 'Term Assurance', 'Riders', 'Pension', 'Unit Linked', 'Health Insurance', 'Micro Insurance', 'GIFT City', 'Pension & Group', 'Withdrawn'];
const schemeSize = 24;
const calculatorPlanOrder = ['714', '715', '720', '721', '733', '736', '745', '883'];
const schemeHindi = {
  'Policy schemes': 'पॉलिसी योजनाएँ', 'Explore LIC plans, benefits and official policy documents.': 'LIC योजनाएँ, लाभ और आधिकारिक पॉलिसी दस्तावेज़ देखें।',
  'Compare plans': 'योजनाओं की तुलना करें', 'Scheduled updates': 'नियमित अपडेट', 'Refreshing…': 'अपडेट हो रहा है…', 'Refresh from LIC': 'LIC से अपडेट करें',
  'LIC policy reference library': 'LIC पॉलिसी संदर्भ पुस्तकालय', 'Search plan name, number or UIN': 'योजना का नाम, नंबर या UIN खोजें',
  'Policy category': 'पॉलिसी श्रेणी', 'All categories': 'सभी श्रेणियाँ', 'Plan status': 'योजना की स्थिति',
  'Listed': 'सूचीबद्ध', 'Withdrawn': 'बंद की गई', 'All': 'सभी', 'Premium calculator plans': 'प्रीमियम कैलकुलेटर की योजनाएँ',
  'Other LIC policies': 'अन्य LIC पॉलिसियाँ', 'policy versions': 'पॉलिसी संस्करण', 'policy version': 'पॉलिसी संस्करण',
  'Previous': 'पिछला', 'Next': 'अगला', 'Page': 'पृष्ठ', 'of': 'में से', 'No matching policy schemes found.': 'कोई मिलती-जुलती पॉलिसी योजना नहीं मिली।',
  'Open details': 'विवरण देखें', 'Calculate premium': 'प्रीमियम की गणना करें', 'Compare plan': 'योजना की तुलना करें',
  'POLICY SCHEME DETAILS': 'पॉलिसी योजना का विवरण', 'Plan number': 'योजना नंबर', 'Not listed': 'सूची में नहीं', 'UIN': 'UIN',
  'Listing status': 'सूची स्थिति', 'Archive': 'अभिलेख', 'How it works': 'यह योजना कैसे काम करती है', 'Key policy facts': 'पॉलिसी की मुख्य जानकारी',
  'Eligibility and limits': 'पात्रता और सीमाएँ', 'Limits may vary by plan option. Check the brochure for the full conditions.': 'योजना के विकल्प के अनुसार सीमाएँ बदल सकती हैं। पूरी शर्तों के लिए ब्रोशर देखें।',
  'Source for extracted facts': 'निकाली गई जानकारी का स्रोत', 'Source for eligibility': 'पात्रता का स्रोत', 'Open LIC listing': 'LIC की सूची खोलें',
  'Open withdrawal archive': 'बंद योजना का अभिलेख खोलें', 'Benefits and eligibility depend on the applicable policy version. Confirm terms in the official document.': 'लाभ और पात्रता संबंधित पॉलिसी संस्करण पर निर्भर करते हैं। शर्तों की पुष्टि आधिकारिक दस्तावेज़ से करें।',
  'Structured facts are unavailable for this version. Review the official documents below.': 'इस संस्करण की व्यवस्थित जानकारी उपलब्ध नहीं है। नीचे दिए आधिकारिक दस्तावेज़ देखें।',
  'Some details could not be refreshed. Check the official listing and documents.': 'कुछ जानकारी अपडेट नहीं हो सकी। आधिकारिक सूची और दस्तावेज़ देखें।',
  'No document links were extracted.': 'दस्तावेज़ लिंक उपलब्ध नहीं हैं।', 'View change history': 'बदलाव का इतिहास देखें',
  'What this plan offers': 'इस योजना के लाभ', 'Eligibility': 'पात्रता',
  'Premiums and riders': 'प्रीमियम और राइडर', 'Conditions to explain': 'समझाने योग्य शर्तें',
  'Official documents': 'आधिकारिक दस्तावेज़', 'Client discussion checklist': 'ग्राहक से बातचीत की सूची',
  'Confirm the client’s age, life-cover needs, desired term and budget.': 'ग्राहक की आयु, जीवन बीमा की ज़रूरत, पसंदीदा अवधि और बजट की पुष्टि करें।',
  'Discuss when benefits are paid and which amounts depend on bonuses or other conditions.': 'बताएँ कि लाभ कब मिलते हैं और कौन-सी राशियाँ बोनस या अन्य शर्तों पर निर्भर हैं।',
  'Confirm the premium, payment frequency, rider eligibility and exclusions with LIC before the client decides.': 'ग्राहक के निर्णय से पहले LIC से प्रीमियम, भुगतान की आवृत्ति, राइडर की पात्रता और अपवादों की पुष्टि करें।',
  'No plan-specific benefit details have been extracted. See the official documents for this version.': 'इस संस्करण के लाभों का विवरण उपलब्ध नहीं है। आधिकारिक दस्तावेज़ देखें।',
  'Eligibility details are unavailable for this version. Check the LIC brochure before advising the client.': 'इस संस्करण की पात्रता जानकारी उपलब्ध नहीं है। ग्राहक को सलाह देने से पहले LIC ब्रोशर देखें।',
  'No premium examples or rider details have been extracted for this version. See the official documents.': 'इस संस्करण के प्रीमियम उदाहरण या राइडर विवरण उपलब्ध नहीं हैं। आधिकारिक दस्तावेज़ देखें।',
  'Confirm coverage, exclusions and the effect of stopping payments in the policy document.': 'कवर, अपवाद और भुगतान रोकने के प्रभाव की पुष्टि पॉलिसी दस्तावेज़ में करें।',
  'Historical brochure': 'पुराना ब्रोशर', 'Check the brochure dates against the client’s policy issue date.': 'ब्रोशर की तारीखों का मिलान ग्राहक की पॉलिसी जारी होने की तारीख से करें।',
  'Brochure reference material': 'ब्रोशर की संदर्भ सामग्री',
  'Brochure page': 'ब्रोशर पृष्ठ', 'Published premium examples': 'प्रकाशित प्रीमियम उदाहरण',
  'Sample scenarios from the brochure. Confirm the client’s premium with LIC.': 'ये ब्रोशर के उदाहरण हैं। ग्राहक के प्रीमियम की पुष्टि LIC से करें।',
  'Age': 'आयु', 'Term': 'अवधि', 'Pay term': 'प्रीमियम भुगतान अवधि', 'Mode': 'भुगतान का तरीका', 'Premium': 'प्रीमियम', 'Source': 'स्रोत',
  'Sum assured': 'बीमित राशि', 'Available riders in the brochure': 'ब्रोशर में दिए गए राइडर',
  'Check the brochure for rider conditions and exclusions.': 'राइडर की शर्तें और अपवाद ब्रोशर में देखें।',
  'Product type': 'उत्पाद का प्रकार', 'Free-look period': 'फ्री-लुक अवधि', 'Grace period': 'ग्रेस अवधि', 'Death cover basis': 'मृत्यु कवर का आधार',
  'Maturity base': 'परिपक्वता लाभ का आधार', 'Death benefit floor': 'मृत्यु लाभ की न्यूनतम सीमा', 'Suicide exclusion window': 'आत्महत्या अपवाद अवधि',
  'Guaranteed surrender value': 'गारंटीकृत समर्पण मूल्य', 'Maturity conditions': 'परिपक्वता की शर्तें', 'Minimum entry age': 'न्यूनतम प्रवेश आयु',
  'Maximum entry age': 'अधिकतम प्रवेश आयु', 'Minimum maturity age': 'न्यूनतम परिपक्वता आयु', 'Maximum maturity age': 'अधिकतम परिपक्वता आयु',
  'Minimum policy term': 'न्यूनतम पॉलिसी अवधि', 'Maximum policy term': 'अधिकतम पॉलिसी अवधि', 'Minimum basic sum assured': 'न्यूनतम मूल बीमित राशि',
  'Maximum basic sum assured': 'अधिकतम मूल बीमित राशि', 'No limit stated': 'कोई सीमा नहीं बताई गई',
  'Non-Linked other than Pure risk and pension': 'प्योर रिस्क और पेंशन को छोड़कर नॉन-लिंक्ड',
  'Higher of basic sum assured or 7 × annualized premium': 'मूल बीमित राशि या वार्षिक प्रीमियम का 7 गुना — जो अधिक हो',
  'Basic sum assured': 'मूल बीमित राशि',
  'Check the official policy document for this version.': 'इस संस्करण के लिए आधिकारिक पॉलिसी दस्तावेज़ देखें।',
  'Product type': 'उत्पाद का प्रकार', 'Free-look period': 'फ्री-लुक अवधि', 'Grace period': 'ग्रेस अवधि', 'Death cover basis': 'मृत्यु कवर का आधार',
  'Maturity base': 'परिपक्वता लाभ का आधार', 'Death benefit floor': 'मृत्यु लाभ की न्यूनतम सीमा', 'Suicide exclusion window': 'आत्महत्या अपवाद अवधि',
  'Guaranteed surrender value': 'गारंटीकृत समर्पण मूल्य', 'Maturity conditions': 'परिपक्वता की शर्तें', 'Minimum entry age': 'न्यूनतम प्रवेश आयु',
  'Maximum entry age': 'अधिकतम प्रवेश आयु', 'Minimum maturity age': 'न्यूनतम परिपक्वता आयु', 'Maximum maturity age': 'अधिकतम परिपक्वता आयु',
  'Minimum policy term': 'न्यूनतम पॉलिसी अवधि', 'Maximum policy term': 'अधिकतम पॉलिसी अवधि', 'Minimum basic sum assured': 'न्यूनतम मूल बीमित राशि',
  'Maximum basic sum assured': 'अधिकतम मूल बीमित राशि', 'Paying term': 'प्रीमियम भुगतान अवधि', 'Premium payment term': 'प्रीमियम भुगतान अवधि',
  'No limit stated': 'कोई सीमा नहीं बताई गई', 'Non-Linked other than Pure risk and pension': 'प्योर रिस्क और पेंशन को छोड़कर नॉन-लिंक्ड',
  'Higher of basic sum assured or 7 × annualized premium': 'मूल बीमित राशि या वार्षिक प्रीमियम का 7 गुना — जो अधिक हो',
  'Basic sum assured': 'मूल बीमित राशि', 'Open details': 'विवरण देखें',
  'Endowment': 'बंदोबस्ती', 'Whole Life': 'संपूर्ण जीवन', 'Money Back': 'मनी बैक', 'Term Assurance': 'टर्म एश्योरेंस', 'Riders': 'राइडर',
  'Pension': 'पेंशन', 'Unit Linked': 'यूनिट लिंक्ड', 'Health Insurance': 'स्वास्थ्य बीमा', 'Micro Insurance': 'सूक्ष्म बीमा', 'GIFT City': 'GIFT सिटी', 'Pension & Group': 'पेंशन और समूह',
  'Endowment plans generally combine life cover with a benefit on survival to the end of the policy term, subject to the plan conditions.': 'बंदोबस्ती योजनाएँ आम तौर पर जीवन बीमा सुरक्षा और पॉलिसी अवधि पूरी होने पर मिलने वाले लाभ को जोड़ती हैं। लाभ योजना की शर्तों के अधीन हैं।',
  'Whole life plans generally provide cover over a long duration. The policy document defines the cover end date and any other benefits.': 'संपूर्ण जीवन योजनाएँ आम तौर पर लंबी अवधि की सुरक्षा देती हैं। सुरक्षा की अंतिम तारीख और अन्य लाभ पॉलिसी दस्तावेज़ में दिए जाते हैं।',
  'Money back plans generally provide scheduled survival benefits during the term, alongside life cover. The timing and amounts depend on the plan.': 'मनी बैक योजनाओं में जीवन सुरक्षा के साथ अवधि के दौरान तय समय पर लाभ मिल सकते हैं। समय और राशि योजना पर निर्भर करते हैं।',
  'Term assurance primarily provides life cover for a specified period. Maturity and other benefits vary by plan and option.': 'टर्म एश्योरेंस मुख्य रूप से तय अवधि के लिए जीवन सुरक्षा देता है। परिपक्वता और अन्य लाभ योजना तथा विकल्प के अनुसार बदलते हैं।',
  'Riders': 'राइडर',
  'A rider adds specified cover to an eligible base policy. Availability, exclusions and limits depend on the rider and base policy.': 'राइडर पात्र मूल पॉलिसी में तय अतिरिक्त सुरक्षा जोड़ता है। उपलब्धता, अपवाद और सीमाएँ राइडर तथा मूल पॉलिसी पर निर्भर करती हैं।',
  'Pension plans are designed around retirement income or an annuity. Accumulation and income options depend on the product.': 'पेंशन योजनाएँ सेवानिवृत्ति आय या वार्षिकी के लिए बनाई जाती हैं। जमा और आय के विकल्प उत्पाद पर निर्भर करते हैं।',
  'Unit-linked plans combine insurance with units in investment funds. Fund values can fluctuate and charges apply.': 'यूनिट लिंक्ड योजनाएँ बीमा को निवेश फंड की यूनिटों से जोड़ती हैं। फंड का मूल्य घट-बढ़ सकता है और शुल्क लागू होते हैं।',
  'Health plans provide benefits for specified insured events. Definitions, exclusions and payment conditions are set out in the policy.': 'स्वास्थ्य योजनाएँ तय बीमित घटनाओं के लिए लाभ देती हैं। परिभाषाएँ, अपवाद और भुगतान की शर्तें पॉलिसी में दी जाती हैं।',
  'Micro insurance products offer smaller-scale cover. Benefits and eligibility vary by product.': 'सूक्ष्म बीमा उत्पाद कम राशि की सुरक्षा देते हैं। लाभ और पात्रता उत्पाद के अनुसार बदलते हैं।',
  'GIFT City products have their own eligibility, currency and policy conditions. Consult the linked documents for the specific plan.': 'GIFT सिटी उत्पादों की पात्रता, मुद्रा और पॉलिसी शर्तें अलग हो सकती हैं। संबंधित योजना के दस्तावेज़ देखें।',
  'Group and pension products cover different arrangements for members or retirement. Benefits depend on the scheme and applicable policy terms.': 'समूह और पेंशन उत्पाद सदस्यों या सेवानिवृत्ति के लिए अलग-अलग व्यवस्थाएँ देते हैं। लाभ योजना और लागू पॉलिसी शर्तों पर निर्भर करते हैं।',
  'This version appears in LIC’s withdrawn-plan archive. Existing policy benefits depend on the policy document and issue date.': 'यह संस्करण LIC की बंद योजनाओं के अभिलेख में दिखाई देता है। मौजूदा पॉलिसी के लाभ दस्तावेज़ और जारी होने की तारीख पर निर्भर करते हैं।'
};
const schemeText = value => schemeLocale === 'hi' ? (schemeHindi[value] || value) : value;
function preferredCalculatorPlans(rows) {
  const byCode = new Map();
  for (const code of calculatorPlanOrder) {
    const matches = rows.filter(r => String(r.planNo || '').replace(/\D/g, '') === code);
    matches.sort((a, b) => Number(b.status === 'Listed') - Number(a.status === 'Listed')
      || String(b.selectedBrochure?.from || '').localeCompare(String(a.selectedBrochure?.from || ''))
      || String(a.name || '').localeCompare(String(b.name || '')));
    if (matches[0]) byCode.set(code, matches[0]);
  }
  return calculatorPlanOrder.map(code => byCode.get(code)).filter(Boolean);
}
function matchingSchemes() {
  const q = schemeSearch.trim().toLowerCase();
  return catalog.records.filter(r =>
    (schemeStatus === 'All' || r.status === schemeStatus) &&
    (schemeCategory === 'All categories' || r.category === schemeCategory) &&
    (!q || [r.name, r.uin, r.planNo, r.category].some(v => String(v || '').toLowerCase().includes(q))));
}
function schemeResults() {
  const rows = matchingSchemes();
  const primary = schemeStatus === 'Withdrawn' ? [] : preferredCalculatorPlans(rows);
  const primaryIds = new Set(primary.map(r => r.id));
  const otherRows = rows.filter(r => !primaryIds.has(r.id)
    && (schemeStatus === 'Withdrawn' || !calculatorPlanOrder.includes(String(r.planNo || '').replace(/\D/g, ''))));
  const pages = Math.max(1, Math.ceil(otherRows.length / schemeSize));
  schemePage = Math.min(schemePage, pages);
  const visible = otherRows.slice((schemePage - 1) * schemeSize, schemePage * schemeSize);
  const cards = list => `<div class="scheme-grid">${list.map(r => `<button class="scheme-card" data-scheme="${esc(r.id)}">
      <span class="scheme-meta"><span class="category-tag">${esc(schemeText(r.category))}</span>${r.status === 'Withdrawn' ? `<span class="status wait">${schemeText('Withdrawn')}</span>` : ''}</span>
      <strong>${esc(r.name)}</strong><span class="scheme-id">${r.planNo ? 'Plan ' + esc(r.planNo) + ' · ' : ''}${esc(r.uin)}</span>
      <span class="scheme-card-foot">${schemeText('Open details')} ${icon('arrow')}</span>
    </button>`).join('')}</div>`;
  const total = primary.length + otherRows.length;
  return `<div class="catalog-count">${total} ${schemeText(total === 1 ? 'policy version' : 'policy versions')}</div>
    ${primary.length ? `<section class="scheme-section"><div class="scheme-section-head"><div><h2>${schemeText('Premium calculator plans')}</h2><p class="detail-copy">${schemeLocale === 'hi' ? 'ये आठ योजनाएँ प्रीमियम कैलकुलेटर में उपलब्ध हैं।' : 'These eight plans are available in the Premium calculator.'}</p></div><span class="category-tag">${primary.length}/8</span></div>${cards(primary)}</section>` : ''}
    ${visible.length ? `<section class="scheme-section"><h2>${schemeText('Other LIC policies')}</h2>${cards(visible)}</section>` : ''}
    ${!primary.length && !visible.length ? `<div class="panel empty">${schemeText('No matching policy schemes found.')}</div>` : ''}
    ${pages > 1 ? `<div class="pagination"><button class="secondary" data-action="scheme-prev" ${schemePage === 1 ? 'disabled' : ''}>${schemeText('Previous')}</button>
      <span>${schemeText('Page')} ${schemePage} ${schemeText('of')} ${pages}</span><button class="secondary" data-action="scheme-next" ${schemePage === pages ? 'disabled' : ''}>${schemeText('Next')}</button></div>` : ''}`;
}
function compareMatches() {
  const q = compareQuery.trim().toLowerCase();
  return catalog.records.filter(r => !compareIds.includes(r.id)
    && (!q || [r.name, r.planNo, r.uin].some(v => String(v || '').toLowerCase().includes(q)))).slice(0, 12);
}
function compareMatchesHtml() {
  const matches = compareMatches();
  return matches.length ? matches.map(r => `<button class="secondary" data-compare-add="${esc(r.id)}" ${compareIds.length >= 3 ? 'disabled' : ''}>${icon('plus')}${esc(r.name)} ${esc(r.planNo || '')}${r.status !== 'Listed' ? ' · ' + esc(r.status) : ''}</button>`).join('') : '<p class="detail-copy">No matching plans.</p>';
}
function comparisonExamples(r) {
  return [...(r.premiumExamples || []), ...(r.benefitIllustrations || []).filter(i => i.basePremium && i.sumAssured && i.frequency)
    .map(i => ({ ...i, premium: i.basePremium, frequency: i.frequency.toLowerCase().replace(/[^a-z]/g, '') }))]
    .filter(e => e.age != null && e.term && e.pay && e.sumAssured && e.frequency && e.premium > 0);
}
const scenarioKey = e => [e.age, e.term, e.pay, e.sumAssured, e.frequency.toLowerCase().replace(/[^a-z]/g, '')].join('|');
function scenarioLabel(key) {
  const [age, term, pay, sum, mode] = key.split('|');
  return `Age ${age} · Term ${term} · Pay ${pay} · ${money(sum)} · ${mode}`;
}
function comparePage() {
  const plans = compareIds.map(id => catalog.records.find(r => r.id === id)).filter(Boolean);
  const scenarios = plans.length ? [...new Set(comparisonExamples(plans[0]).map(scenarioKey))]
    .filter(key => plans.every(r => comparisonExamples(r).some(e => scenarioKey(e) === key))) : [];
  if (!scenarios.includes(compareScenario)) compareScenario = scenarios[0] || '';
  const fields = r => [...(r.brochureProfile?.fields || []), ...(r.eligibilityFacts || []), ...(r.facts || [])];
  const labels = [...new Set(plans.flatMap(r => fields(r).map(f => f.label.toLowerCase())))];
  const rows = labels.map(label => {
    const cells = plans.map(r => fields(r).find(f => f.label.toLowerCase() === label));
    return `<tr><th scope="row">${esc(cells.find(Boolean).label)}</th>${cells.map(f => `<td>${f ? esc(f.value) : '—'}</td>`).join('')}</tr>`;
  }).join('');
  return heading('Compare LIC plans', 'Compare up to three plans using their sourced sales brochures.', '<button class="secondary" data-page="schemes">Policy schemes</button>')
    + `<section class="panel compare-panel"><h2>Select plans</h2><p class="detail-copy">${plans.length} of 3 selected</p>
      <div class="toolbar">${plans.map(r => `<button class="secondary" data-compare-remove="${esc(r.id)}">${esc(r.name)} ${icon('close')}</button>`).join('')}</div>
      <label for="compare-search">Find a plan</label><input id="compare-search" type="search" value="${esc(compareQuery)}" placeholder="Search name, number or UIN">
      <div class="toolbar" id="compare-matches">${compareMatchesHtml()}</div></section>`
    + (plans.length ? `<section class="panel compare-panel"><h2>Plan comparison</h2><div class="table-scroll"><table><thead><tr><th>Feature</th>${plans.map(r => `<th>${esc(r.name)}<br><small>${esc(r.uin)}</small></th>`).join('')}</tr></thead><tbody>
      <tr><th scope="row">Category</th>${plans.map(r => `<td>${esc(r.category)}</td>`).join('')}</tr>
      <tr><th scope="row">Status</th>${plans.map(r => `<td>${esc(r.status)}</td>`).join('')}</tr>
      <tr><th scope="row">Sales brochure</th>${plans.map(r => `<td>${r.selectedBrochure ? `<a href="${esc(r.selectedBrochure.url)}" target="_blank" rel="noopener noreferrer">${esc(r.selectedBrochure.from || 'Open PDF')}</a>` : '—'}</td>`).join('')}</tr>
      <tr><th scope="row">Published premium</th>${plans.map(r => {
        const matches = comparisonExamples(r).filter(e => scenarioKey(e) === compareScenario);
        const unique = [...new Set(matches.map(e => e.premium))];
        return `<td>${unique.length === 1 ? money(unique[0]) : '—'}</td>`;
      }).join('')}</tr>
      ${rows || '<tr><td colspan="4">Brochure facts have not been extracted yet.</td></tr>'}</tbody></table></div>
      ${scenarios.length ? `<label for="compare-scenario">Published premium scenario</label><select id="compare-scenario">${scenarios.map(k => `<option value="${esc(k)}" ${k === compareScenario ? 'selected' : ''}>${esc(scenarioLabel(k))}</option>`).join('')}</select>` : '<p class="detail-copy">No shared published premium scenario is available for these plans.</p>'}
      <p class="detail-copy">A dash means the field was not extracted. Check the linked brochure for conditions and exclusions.</p></section>` : '');
}
function advisorText(text) {
  const lines = String(text || '').split(/\r?\n/), html = [];
  let list = [];
  const inline = value => esc(value).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
  const flush = () => { if (list.length) { html.push('<ul>' + list.map(x => '<li>' + esc(x).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>') + '</li>').join('') + '</ul>'); list = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) { flush(); continue; }
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) { flush(); continue; }
    if (/^\|.*\|$/.test(line) && i + 1 < lines.length && /^\|?[\s|:-]+\|?$/.test(lines[i + 1].trim())) {
      flush();
      const cells = value => value.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
      const headers = cells(line);
      i++;
      const rows = [];
      while (i + 1 < lines.length && /^\|.*\|$/.test(lines[i + 1].trim())) rows.push(cells(lines[++i]));
      html.push('<div class="advisor-table-wrap"><table class="advisor-table"><thead><tr>' + headers.map(cell => '<th scope="col">' + inline(cell) + '</th>').join('') + '</tr></thead><tbody>' + rows.map(row => '<tr>' + headers.map((header, index) => '<td data-label="' + esc(header) + '">' + inline(row[index] || '—') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    if (/^[-*]\s+/.test(line)) { list.push(line.replace(/^[-*]\s+/, '')); continue; }
    flush();
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) html.push('<h3>' + inline(heading[1]) + '</h3>');
    else html.push('<p>' + inline(line) + '</p>');
  }
  flush();
  return html.join('');
}
function advisorReviewSections(markdown) {
  const headings = new Map([
    ['best fit', ['best', 'Best fit', 'spark']],
    ['why it fits', ['fit', 'Why it fits', 'check']],
    ['eligibility and trade-offs', ['limits', 'Eligibility and trade-offs', 'shield']],
    ['agent next step', ['next', 'Agent next step', 'arrow']]
  ]);
  const blocks = [];
  let current = { key: 'review', title: 'Plan review', icon: 'book', lines: [] };
  for (const line of String(markdown || '').split(/\r?\n/)) {
    const match = line.trim().match(/^#{1,6}\s+(.+?)\s*#*$/);
    const heading = match && headings.get(match[1].toLowerCase());
    if (heading) {
      if (current.lines.some(line => line.trim())) blocks.push(current);
      current = { key: heading[0], title: heading[1], icon: heading[2], lines: [] };
    } else current.lines.push(line);
  }
  if (current.lines.some(line => line.trim())) blocks.push(current);
  return '<div class="advisor-review">' + blocks.map(block => {
    const content = advisorText(block.lines.join('\n'));
    return content ? '<section class="advisor-review-section advisor-review-' + block.key + '"><h3>' + icon(block.icon) + esc(block.title) + '</h3><div class="advisor-answer">' + content + '</div></section>' : '';
  }).join('') + '</div>';
}
function advisorNeedsSummary(needs) {
  if (!needs) return '';
  const labels = [['Entry age', `${needs.age} years`], ['Goal', advisorGoals[needs.goal] || needs.goal],
    ['Sum assured', needs.sumAssured == null ? 'Not specified' : money(needs.sumAssured)], ['Policy term', needs.term == null ? 'Not specified' : `${needs.term} years`],
    ['Annual budget', needs.annualBudget == null ? 'Not specified' : money(needs.annualBudget)]];
  return '<details class="advisor-needs-summary"><summary>Client criteria used</summary><dl>' + labels.map(([label, value]) =>
    '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl>'
    + (needs.benefits?.length ? '<p>Priorities · ' + needs.benefits.map(key => esc(advisorPriorities[key] || key)).join(' · ') + '</p>' : '') + '</details>';
}
function licSourceLink(source, label, page) {
  try {
    const url = new URL(source);
    if (url.protocol !== 'https:' || !(url.hostname === 'licindia.in' || url.hostname.endsWith('.licindia.in'))) return '';
    if (page) url.hash = 'page=' + Number(page);
    return '<a href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + '</a>';
  } catch { return ''; }
}
function advisorPlanCards(plans) {
  if (!plans.length) return '';
  const card = plan => {
    const code = String(plan.planNo || '').replace(/\D/g, '');
    const sources = (plan.sources || []).slice(0, 3).map(source => licSourceLink(source.url, source.label)).filter(Boolean).join('');
    const documents = sources || licSourceLink(plan.brochure, 'Open LIC sales brochure');
    const scheme = catalog.records.find(record => record.id === plan.id);
    const planMeta = [plan.planNo && 'Plan ' + plan.planNo, plan.category, plan.uin].filter(Boolean).join(' · ');
    return '<article class="advisor-plan-result"><div class="advisor-plan-title"><strong>' + esc(plan.name) + '</strong><small>' + esc(planMeta) + '</small></div>'
      + (documents ? '<div class="advisor-source-links">' + documents + '</div>' : '<p class="detail-copy">No LIC document link is available for this record.</p>')
      + (scheme ? '<div class="advisor-plan-actions"><button type="button" class="secondary" data-scheme="' + esc(plan.id) + '">' + icon('book') + 'View policy details</button>'
        + (calculatorPlanOrder.includes(code) ? '<button type="button" class="secondary" data-calc-scheme="' + esc(plan.id) + '">' + icon('calculator') + 'Open calculator</button>' : '') + '</div>' : '') + '</article>';
  };
  return '<details class="advisor-more-plans"><summary>Catalog plans considered (' + plans.length + ')</summary>'
    + plans.map(card).join('') + '</details>';
}
function advisorSearchEvidence(answer) {
  const links = (answer.searchResults || []).map(result => licSourceLink(result.url, result.title || 'Open LIC source')).filter(Boolean);
  const reason = { 'unavailable': ' · Live search unavailable', 'no-results': ' · Live search found no matching pages' }[answer.searchStatus] || '';
  return links.length
    ? '<details class="advisor-more-plans"><summary>Live LIC sources (' + links.length + ')</summary><ul class="advisor-evidence-links">' + links.map(link => '<li>' + link + '</li>').join('') + '</ul></details>'
    : '<p class="advisor-source-status">Source used · Saved LIC catalog' + esc(reason) + '</p>';
}
function advisorRecommendationEvidence(plan) {
  if (!plan) return '';
  const brochure = licSourceLink(plan.brochure, 'Open the LIC sales brochure');
  const knownPlan = catalog.records.find(record => record.id === plan.id);
  const facts = (plan.facts || []).map(fact => {
    const source = licSourceLink(fact.source, fact.page ? 'LIC · Page ' + fact.page : 'LIC source', fact.page);
    return source ? '<div><dt>' + esc(fact.label) + '</dt><dd>' + esc(fact.value) + '</dd><dd>' + source + '</dd></div>' : '';
  }).filter(Boolean);
  if (!facts.length && !brochure && !knownPlan) return '';
  const edition = plan.brochureEdition;
  const dates = edition?.from && (edition.to ? edition.from + ' to ' + edition.to : edition.from + ' onwards');
  const guide = knownPlan ? '<button type="button" class="secondary" data-scheme="' + esc(knownPlan.id) + '">' + icon('book') + 'View policy details</button>' : '';
  return '<section class="advisor-review-section advisor-plan-evidence"><h3>' + icon('book') + 'LIC facts for ' + esc(plan.name) + '</h3>'
    + (edition?.applicability === 'historical' ? '<p class="catalog-warning">Historical brochure. Check which edition applies.</p>' : '')
    + (dates ? '<p class="advisor-source-status">Selected brochure · ' + esc(dates) + '</p>' : '')
    + (facts.length ? '<dl>' + facts.join('') + '</dl>' : '')
    + '<div class="advisor-plan-actions">' + guide + brochure + '</div></section>';
}
function clearAdvisorAnswer() {
  const needsUpdate = advisorAnswer || advisorError;
  advisorError = '';
  document.getElementById('advisor-error')?.remove();
  if (!needsUpdate) return;
  advisorAnswer = null;
  const output = document.querySelector('#advisor-output');
  if (output) output.innerHTML = advisorStatus('Criteria updated', 'Run a new review to match the updated criteria.');
}
function advisorStatus(title, description, symbol = 'spark') {
  return '<div class="advisor-result-empty" role="status"><span class="advisor-result-mark">' + icon(symbol) + '</span><strong>'
    + esc(title) + '</strong><p>' + esc(description) + '</p></div>';
}
function advisorResult() {
  if (advisorBusy) return advisorStatus('Reviewing LIC plans', 'Checking the client’s criteria against the available plan information.', 'clock');
  if (advisorError) return advisorStatus('Review unavailable', 'See the message below the form and try again.');
  if (!advisorAnswer) return advisorStatus('Ready to review', 'Enter the client’s age and goal to see the best fit, trade-offs and LIC sources.');
  return advisorReviewSections(advisorAnswer.answer)
    + '<div class="advisor-evidence">' + advisorRecommendationEvidence(advisorAnswer.recommendedPlan) + advisorPlanCards(advisorAnswer.plans || [])
    + advisorSearchEvidence(advisorAnswer) + advisorNeedsSummary(advisorAnswer.needs) + '</div>';
}
function advisorPage() {
  return heading('Plan advisor', 'Review LIC plans against the client’s goals and eligibility.', '<button class="secondary" data-page="schemes">Browse policy schemes</button>')
    + `<div class="advisor-layout">
      <form class="panel advisor-form-card" id="advisor-form" aria-labelledby="advisor-form-title">
        <header class="advisor-panel-head"><span class="advisor-result-mark">${icon('users')}</span><div><h2 id="advisor-form-title">Client criteria</h2>
          <p>Use general details. Leave out names and policy numbers.</p></div></header>
        <fieldset class="advisor-form-body" ${advisorBusy ? 'disabled' : ''}>
          <div class="advisor-fields">
            <label>Entry age (years)<input id="advisor-age" type="number" min="0" max="100" required value="${esc(advisorInput.age)}" placeholder="e.g. 32"></label>
            <label>Primary goal<select id="advisor-goal">${Object.entries(advisorGoals).map(([value,label]) => `<option value="${value}" ${advisorInput.goal === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
          </div>
          <details class="advisor-options" ${advisorInput.sumAssured || advisorInput.term || advisorInput.annualBudget ? 'open' : ''}>
            <summary>Coverage, term and budget <small>Optional</small></summary>
            <div class="advisor-fields">
              <label>Sum assured (₹)<input id="advisor-sum" type="number" min="0" max="1000000000" step="any" value="${esc(advisorInput.sumAssured)}" placeholder="e.g. 1000000"></label>
              <label>Policy term (years)<input id="advisor-term" type="number" min="1" max="100" value="${esc(advisorInput.term)}" placeholder="e.g. 20"></label>
              <label>Annual budget (₹)<input id="advisor-budget" type="number" min="0" max="1000000000" step="any" value="${esc(advisorInput.annualBudget)}" placeholder="e.g. 30000"></label>
            </div>
          </details>
          <details class="advisor-options" ${advisorInput.benefits.length ? 'open' : ''}>
            <summary>Benefit priorities <small>Optional</small></summary>
            <div class="advisor-benefits" role="group" aria-label="Benefit priorities">${Object.entries(advisorPriorities).map(([value,label]) => `<label><input type="checkbox" data-advisor-benefit="${value}" ${advisorInput.benefits.includes(value) ? 'checked' : ''}>${label}</label>`).join('')}</div>
          </details>
          <button class="primary advisor-submit" type="submit">${icon('spark')}${advisorBusy ? 'Reviewing plans…' : 'Review LIC plans'}</button>
        </fieldset>
        ${advisorError ? `<p id="advisor-error" class="advisor-error" tabindex="-1" role="alert">${esc(advisorError)}</p>` : ''}
      </form>
      <section class="panel advisor-results" aria-labelledby="advisor-review-title">
        <header class="advisor-panel-head"><span class="advisor-result-mark">${icon('spark')}</span><div><h2 id="advisor-review-title" tabindex="-1">AI plan review</h2>
          <p>Plan fit, trade-offs and what to verify with LIC.</p></div></header>
        <div id="advisor-output">${advisorResult()}</div>
        <p class="advisor-disclaimer">Confirm eligibility, benefits and exclusions in the LIC brochure. Use the Premium calculator separately for an estimate.</p>
      </section></div>`;
}
function schemesPage() {
  document.documentElement.lang = schemeLocale;
  const sync = catalog.sync || {};
  const progress = catalog.brochureProgress;
  const syncText = sync.running ? (sync.total ? `Refreshing details ${sync.done}/${sync.total}` : 'Reading LIC plan lists…')
    : catalog.syncedAt ? (state.cloud ? 'Latest source check ' : 'Last refreshed ') + dateLabel(catalog.syncedAt) : 'Catalog has not been refreshed yet';
  return heading(schemeText('Policy schemes'), schemeText('Explore LIC plans, benefits and official policy documents.'),
      `<button class="secondary scheme-language" type="button" data-action="scheme-language" aria-label="${schemeLocale === 'en' ? 'हिंदी में देखें' : 'View in English'}">${schemeLocale === 'en' ? 'हिंदी' : 'English'}</button><button class="secondary" data-page="compare">${schemeText('Compare plans')}</button>` + (state.cloud ? `<span class="category-tag">${schemeText('Scheduled updates')}</span>` : `<button class="primary" data-action="sync-schemes" ${sync.running ? 'disabled' : ''}>${icon('refresh')}${sync.running ? schemeText('Refreshing…') : schemeText('Refresh from LIC')}</button>`))
    + `<div class="catalog-banner"><div class="integration-badge">${icon('book')}</div>
      <div><strong>${schemeText('LIC policy reference library')}</strong><p>${esc(syncText)} · <a href="https://licindia.in/insurance-plan" target="_blank" rel="noopener noreferrer">${schemeLocale === 'hi' ? 'LIC का आधिकारिक स्रोत' : 'Official LIC source'}</a></p></div></div>
    ${progress ? `<p class="detail-copy">Brochure processing · ${Number(progress.checked)} of ${Number(progress.total)} source-linked plans checked · ${Number(progress.extracted)} with extracted brochure data. Scheduled checks continue automatically.</p>` : ''}
      ${sync.error ? `<p class="catalog-warning">Refresh failed. Existing records were retained. ${esc(sync.error)}</p>` : ''}
      ${catalog.warnings?.length ? `<p class="catalog-warning">${catalog.warnings.length} ${state.cloud ? 'source or document' : 'document'} refresh warnings. Check the official source when details are missing.</p>` : ''}
      <div class="toolbar scheme-toolbar"><input id="scheme-search" value="${esc(schemeSearch)}" placeholder="${schemeText('Search plan name, number or UIN')}" aria-label="${schemeText('Search plan name, number or UIN')}">
      <select id="scheme-category" aria-label="${schemeText('Policy category')}"><option value="All categories">${schemeText('All categories')}</option>${schemeCategories.map(c => `<option value="${esc(c)}" ${schemeCategory === c ? 'selected' : ''}>${esc(schemeText(c))}</option>`).join('')}</select>
      <select id="scheme-status" aria-label="${schemeText('Plan status')}">${['Listed', 'Withdrawn', 'All'].map(s => `<option value="${s}" ${schemeStatus === s ? 'selected' : ''}>${schemeText(s)}</option>`).join('')}</select></div>
      <div id="scheme-results">${schemeResults()}</div>`;
}
function policyFactGrid(facts) {
  return `<dl class="policy-facts">${facts.map(f => `<div><dt>${esc(schemeText(f.label))}</dt>
    <dd>${esc(schemeText(f.value))}${f.page ? licSourceLink(f.source, schemeText('Brochure page') + ' ' + Number(f.page), f.page) : ''}</dd></div>`).join('')}</dl>`;
}
function policyPremiumExamples(examples) {
  if (!examples.length) return '';
  const columns = ['Age', 'Term', 'Pay term', 'Sum assured', 'Mode', 'Premium', 'Source'];
  return `<details class="brochure-data"><summary>${schemeText('Published premium examples')} (${examples.length})</summary>
    <p class="detail-copy">${schemeText('Sample scenarios from the brochure. Confirm the client’s premium with LIC.')}</p>
    <div class="table-scroll" tabindex="0"><table><thead><tr>${columns.map(label => `<th scope="col">${schemeText(label)}</th>`).join('')}</tr></thead>
    <tbody>${examples.map(e => `<tr><td>${esc(e.age)}</td><td>${esc(e.term)}</td><td>${esc(e.pay ?? '—')}</td><td>${money(e.sumAssured)}</td><td>${esc(e.frequency)}</td><td>${money(e.premium)}</td><td>${licSourceLink(e.source, schemeText('Brochure page') + ' ' + Number(e.page), e.page)}</td></tr>`).join('')}</tbody></table></div></details>`;
}
function policyTopics(sections, pattern) {
  const topics = new Map();
  for (const section of sections) {
    const title = String(section.heading || '').replace(/^\s*(?:\d+|[A-Z]|[IVX]+)\.\s*/, '').trim();
    if (pattern.test(title) && section.excerpt && !topics.has(title.toLowerCase())) topics.set(title.toLowerCase(), { ...section, title });
    if (topics.size === 4) break;
  }
  return [...topics.values()].map(section => `<details class="brochure-data"><summary>${esc(schemeText(section.title))}</summary>
    <p lang="en">${esc(section.excerpt)}</p>${licSourceLink(section.source, schemeText('Brochure page') + ' ' + Number(section.page), section.page)}</details>`).join('');
}
function brochureData(r) {
  const illustrations = r.benefitIllustrations || [];
  const source = (url, page) => licSourceLink(url, schemeText('Brochure page') + ' ' + Number(page), page);
  const profile = r.brochureProfile || {};
  return `${r.selectedBrochure ? `<p class="detail-copy">${r.brochureApplicability === 'historical' ? 'Historical sales brochure' : 'Selected sales brochure'} · ${esc(r.selectedBrochure.from || 'Date not stated')}${r.selectedBrochure.to ? ' to ' + esc(r.selectedBrochure.to) : ' onwards'} · <a href="${esc(r.selectedBrochure.url)}" target="_blank" rel="noopener noreferrer">Open PDF</a></p>` : ''}
    ${(profile.fields || []).length ? `<details class="brochure-data"><summary>Brochure facts (${profile.fields.length})</summary><dl class="detail-list">${profile.fields.map(f => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)} ${source(f.source, f.page)}</dd></div>`).join('')}</dl></details>` : ''}
    ${(profile.sections || []).length ? `<details class="brochure-data"><summary>Brochure sections (${profile.sections.length})</summary>${profile.sections.map(s => `<h4>${esc(s.heading)}</h4><p class="detail-copy">${esc(s.excerpt)}</p>${source(s.source, s.page)}`).join('')}</details>` : ''}
    ${(profile.tables || []).length ? `<details class="brochure-data"><summary>Published factor tables (${profile.tables.length})</summary>${profile.tables.map(t => `<h4>${esc(t.heading)}</h4><div class="table-scroll"><table><thead><tr><th>Row</th>${t.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(row => `<tr>${row.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${source(t.source, t.page)}`).join('')}</details>` : ''}
    ${illustrations.map((i, index) => `<details class="brochure-data"><summary>Benefit illustration ${index + 1} · age ${esc(i.age)}</summary>
      <dl class="detail-list">${[['Age',i.age],['Policy term',i.term],['Paying term',i.pay],['Mode',i.frequency],['Channel',i.channel],['Sum assured',i.sumAssured ? money(i.sumAssured) : null],['Base premium',i.basePremium ? money(i.basePremium) : null]].map(([k,v]) => `<div><dt>${k}</dt><dd>${esc(v ?? '—')}</dd></div>`).join('')}</dl>
      ${source(i.source, i.page)}
      ${(i.tables || []).map(t => `<h4>Illustration table · page ${Number(t.page)}</h4><p class="detail-copy">Column numbers follow the brochure.</p><div class="table-scroll"><table><thead><tr>${t.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(row => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${source(i.source, t.page)}`).join('')}</details>`).join('')}`;
}
function openScheme(id) {
  const r = catalog.records.find(x => x.id === id);
  if (!r) return;
  selectedId = null; if (overlay.hidden) lastFocus = document.activeElement;
  const drawer = overlay.querySelector('.drawer');
  drawer.classList.add('policy-drawer');
  document.querySelector('.drawer-head > span').textContent = schemeText('POLICY SCHEME DETAILS');
  const text = label => esc(schemeText(label));
  const facts = r.facts || [];
  const profile = r.brochureProfile?.fields || [];
  const excerpts = r.brochureProfile?.sections || [];
  const eligibility = r.eligibilityFacts || [];
  const benefits = facts.filter(f => /^(death|maturity)\b/i.test(f.label))
    .concat(profile.filter(f => /^(sum assured on (death|maturity)|bonus type)$/i.test(f.label)));
  const premiumFacts = profile.filter(f => /^(mode of premium payment|premium pay(?:ing|ment) term|premium payment modes?)$/i.test(f.label));
  const conditions = facts.filter(f => !/^(death|maturity)\b/i.test(f.label));
  const examples = r.premiumExamples || [];
  const riders = r.planningRules?.riders || [];
  const historical = r.status === 'Withdrawn' || r.brochureApplicability === 'historical';
  const canCalculate = !historical && calculatorPlanOrder.includes(String(r.planNo || '').replace(/\D/g, ''));
  const explanation = r.status === 'Withdrawn' ? explanations.Withdrawn : explanations[r.category];
  const documents = (r.documents || []).map(d => licSourceLink(d.url, d.label)).filter(Boolean);
  const hasReferences = r.selectedBrochure || profile.length || r.brochureProfile?.sections?.length ||
    r.brochureProfile?.tables?.length || r.benefitIllustrations?.length;
  const factSource = licSourceLink(r.factSource, schemeText('Source for extracted facts'));
  const benefitTopics = policyTopics(excerpts, /^(death benefit|maturity benefit|survival benefit|participation in profits)\b/i);
  const conditionTopics = policyTopics(excerpts, /^(exclusions|suicide exclusion|surrender|loan|settlement option)\b/i);
  const sections = [
    ['benefits', 'What this plan offers', (benefits.length ? policyFactGrid(benefits) + factSource : '') +
      (benefits.length || benefitTopics ? benefitTopics
        : `<p>${text('No plan-specific benefit details have been extracted. See the official documents for this version.')}</p>`)],
    ['eligibility', 'Eligibility and limits', eligibility.length
      ? policyFactGrid(eligibility) + `<p>${text('Limits may vary by plan option. Check the brochure for the full conditions.')}</p>` +
        licSourceLink(r.eligibilitySource, schemeText('Source for eligibility'))
      : `<p>${text('Eligibility details are unavailable for this version. Check the LIC brochure before advising the client.')}</p>`],
    ['premiums', 'Premiums and riders', (premiumFacts.length ? policyFactGrid(premiumFacts) : '') +
      (riders.length ? `<h4>${text('Available riders in the brochure')}</h4><ul class="policy-riders">${riders.map(rider =>
        `<li>${esc(rider.label)}${rider.uin ? ` <small>${esc(rider.uin)}</small>` : ''}</li>`).join('')}</ul>
        <p>${text('Check the brochure for rider conditions and exclusions.')}</p>` : '') +
      policyPremiumExamples(examples) +
      (!premiumFacts.length && !riders.length && !examples.length
        ? `<p>${text('No premium examples or rider details have been extracted for this version. See the official documents.')}</p>` : '')],
    ['conditions', 'Conditions to explain', (conditions.length ? policyFactGrid(conditions) + factSource : '') + conditionTopics +
      `<p>${text('Confirm coverage, exclusions and the effect of stopping payments in the policy document.')}</p>
        <h4>${text('Client discussion checklist')}</h4><ul class="policy-checklist">
          <li>${text('Confirm the client’s age, life-cover needs, desired term and budget.')}</li>
          <li>${text('Discuss when benefits are paid and which amounts depend on bonuses or other conditions.')}</li>
          <li>${text('Confirm the premium, payment frequency, rider eligibility and exclusions with LIC before the client decides.')}</li>
        </ul>`],
    ['sources', 'Official documents', `<p>${text('Benefits and eligibility depend on the applicable policy version. Confirm terms in the official document.')}</p>
      ${documents.length ? `<ul class="policy-documents">${documents.map(link => `<li>${link}</li>`).join('')}</ul>` : `<p>${text('No document links were extracted.')}</p>`}
      <div class="policy-source-actions">${licSourceLink(r.productUrl || r.listUrl, schemeText('Open LIC listing'))}
      ${licSourceLink(r.archiveUrl, schemeText('Open withdrawal archive'))}</div>
      ${hasReferences ? `<details class="brochure-data"><summary>${text('Brochure reference material')}</summary>${brochureData(r)}</details>` : ''}
      ${state.cloud ? `<button type="button" class="secondary" data-action="scheme-history" data-id="${esc(r.id)}">${text('View change history')}</button><div id="scheme-history"></div>` : ''}`]
  ];
  document.querySelector('#drawer-content').innerHTML = `<article class="policy-guide" lang="${schemeLocale}">
    <header class="policy-identity"><div class="policy-classification"><span class="stat-icon purple">${icon('book')}</span>
      <span class="category-tag">${text(r.category)}</span>${r.status ? `<span class="status ${historical ? 'wait' : 'good'}">${text(r.status)}</span>` : ''}</div>
      <h2 id="drawer-title">${esc(r.name)}</h2>
      <dl class="policy-ids">${r.planNo ? `<div><dt>${text('Plan number')}</dt><dd>${esc(r.planNo)}</dd></div>` : ''}
      ${r.uin ? `<div><dt>UIN</dt><dd>${esc(r.uin)}</dd></div>` : ''}
      ${r.archive ? `<div><dt>${text('Archive')}</dt><dd>${esc(r.archive)}</dd></div>` : ''}</dl>
      <p>${text(explanation || 'Check the official policy document for this version.')}</p>
      <div class="policy-actions">
        ${canCalculate ? `<button type="button" class="primary" data-calc-scheme="${esc(r.id)}">${icon('calculator')}${text('Calculate premium')}</button>` : ''}
        <button type="button" class="secondary" data-compare-add="${esc(r.id)}">${text('Compare plan')}</button>
      </div></header>
    ${historical ? `<p class="catalog-warning"><strong>${text(r.status === 'Withdrawn' ? 'Withdrawn' : 'Historical brochure')}</strong> · ${text('Check the brochure dates against the client’s policy issue date.')}</p>` : ''}
    ${catalog.warnings?.some(w => w.startsWith(r.id + ':')) ? `<p class="catalog-warning">${text('Some details could not be refreshed. Check the official listing and documents.')}</p>` : ''}
    <nav class="policy-jumps" aria-label="${text('POLICY SCHEME DETAILS')}">${sections.map(([key,label]) =>
      `<button type="button" class="secondary" data-policy-jump="${key}">${text(key === 'eligibility' ? 'Eligibility' : label)}</button>`).join('')}</nav>
    ${sections.map(([key,label,body]) => `<section class="policy-section" aria-labelledby="policy-${key}"><h3 id="policy-${key}" tabindex="-1">${text(label)}</h3>${body}</section>`).join('')}
    </article>`;
  overlay.hidden = false;
  drawer.scrollTop = 0;
  document.querySelector('#close-drawer').focus({ preventScroll: true });
}
async function refreshCatalog() {
  try {
    catalog = await api('/api/schemes');
    if (['search', 'calculator', 'compare', 'advisor'].includes(page)) render();
    if (page === 'schemes') {
      const focused = document.activeElement;
      const restoreSearch = focused?.id === 'scheme-search';
      const cursor = restoreSearch ? focused.selectionStart : 0;
      render();
      if (restoreSearch) {
        const input = document.querySelector('#scheme-search');
        input.focus(); input.setSelectionRange(cursor, cursor);
      }
    }
  } catch { /* The next manual refresh can retry. */ }
}
function linkedScheme(payment) {
  const normalize = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/^lics?\s*/, '').replace(/[^a-z0-9]/g, '');
  if (payment.uin) return catalog.records.find(r => r.uin === payment.uin);
  const number = payment.planNo || payment.planNumber || String(payment.planTerm || '').match(/^(\d{3})(?:\s*[-/]|$)/)?.[1];
  if (number) {
    const matches = catalog.records.filter(r => String(r.planNo) === String(number) && r.status === 'Listed');
    if (matches.length === 1) return matches[0];
  }
  const name = normalize(payment.plan || payment.planName);
  if (!name || name === 'notfound') return null;
  const matches = catalog.records.filter(r => normalize(r.name) === name);
  return matches.length === 1 ? matches[0] : null;
}
function searchPage() {
  const q = globalResults.query.trim(), terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const plans = terms.length ? catalog.records.filter(r => {
    const haystack = [r.name, r.planNo, r.uin].join(' ').toLowerCase();
    return terms.every(t => haystack.includes(t));
  }).slice(0, 20) : [];
  const clients = globalResults.clients;
  return heading('Search workspace', q ? 'Results for “' + esc(q) + '”' : 'Find clients, policy numbers and LIC plans.')
    + (q.length < 2 ? '<section class="panel search-section"><p>Enter at least two characters to search.</p></section>' :
      '<section class="panel search-section"><h2>Client portfolios</h2>'
      + (globalResults.loading ? '<p>Searching client portfolios…</p>' : globalResults.error ? '<p>' + esc(globalResults.error) + '</p>'
        : clients.length ? '<div class="search-results">' + clients.map(c => '<button class="search-result" data-client="' + esc(c.id) + '"><span>'
          + '<strong>' + esc(c.clientName) + '</strong><small>' + esc(c.policies.map(p => p.policyNumber).join(' · ') || 'Client portfolio') + '</small></span>'
          + icon('chevron') + '</button>').join('') + '</div>' : '<p>No matching client portfolios.</p>') + '</section>'
      + '<section class="panel search-section"><h2>Policy schemes</h2>'
      + (plans.length ? '<div class="search-results">' + plans.map(p => '<button class="search-result" data-scheme="' + esc(p.id) + '"><span><strong>'
        + esc(p.name) + '</strong><small>' + esc([p.planNo, p.uin, p.status].filter(Boolean).join(' · ')) + '</small></span>' + icon('chevron') + '</button>').join('')
        + '</div>' : '<p>No matching policy schemes.</p>') + '</section>');
}
async function runGlobalSearch() {
  const q = searchInput.value.trim(), id = ++globalSearchId;
  globalResults = { query: q, clients: [], loading: q.length >= 2 && Boolean(state.cloud && state.connected), error: '' };
  if (page !== 'search') navigate('search', true); else render();
  if (q.length < 2 || !state.cloud || !state.connected) return;
  try {
    const result = await api('/api/portfolio/clients?q=' + encodeURIComponent(q));
    if (id !== globalSearchId) return;
    globalResults.clients = result.clients.slice(0, 20);
  } catch (error) {
    if (id !== globalSearchId) return;
    globalResults.error = error.message;
  } finally {
    if (id === globalSearchId) { globalResults.loading = false; if (page === 'search') render(); }
  }
}
function render() {
  const focused = document.activeElement;
  const disconnectOpen = document.getElementById('profile-disconnect')?.open;
  const searchFocus = ['client-search', 'activity-search'].includes(focused?.id)
    ? { id: focused.id, start: focused.selectionStart, end: focused.selectionEnd } : null;
  document.body.classList.toggle('auth-only', Boolean(state.cloud && !state.signedIn));
  if (state.cloud && !state.signedIn) { main.innerHTML = accountPage(); return; }
  if (state.cloud && !state.connected && ['payments', 'customers'].includes(page)) page = 'profile';
  main.dataset.workspacePage = page;
  const titles = { overview: 'Overview', payments: 'Payments', customers: 'Clients', profile: 'Profile & settings', schemes: 'Policy schemes', compare: 'Compare plans', advisor: 'Plan advisor', calculator: 'Premium calculator', search: 'Search' };
  document.querySelector('#crumb').textContent = titles[page];
  document.querySelectorAll('.nav-item').forEach(b => {
    b.classList.toggle('active', b.dataset.page === page);
    if (b.dataset.page === page) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const profile = document.querySelector('.profile-button');
  if (page === 'profile') profile.setAttribute('aria-current', 'page'); else profile.removeAttribute('aria-current');
  const badge = state.registered ? state.registered[0].toUpperCase() : 'LE';
  document.querySelector('.profile-button .avatar').textContent = badge;
  document.querySelector('.top-avatar').textContent = badge;
  main.innerHTML = ({ overview, payments, customers, profile: gmailPage, schemes: schemesPage, compare: comparePage, advisor: advisorPage, calculator: () => calculatorPage(catalog.records), search: searchPage })[page]();
  if (offlineData && state.cloud && state.signedIn) main.insertAdjacentHTML('afterbegin', '<div class="offline-notice" role="status"><strong>Offline copy</strong><span>Showing saved client and payment data from this device. Changes require a connection.</span></div>');
  maybeShowWelcomeGuide();
  if (searchFocus) {
    const input = document.getElementById(searchFocus.id);
    if (input) { input.focus(); if (searchFocus.start != null) input.setSelectionRange(searchFocus.start, searchFocus.end); }
  }
  if (focused?.id === 'activity-sort') document.getElementById('activity-sort')?.focus({ preventScroll: true });
  if (page === 'profile') {
    const disconnect = document.getElementById('profile-disconnect');
    if (disconnectOpen && disconnect) disconnect.open = true;
    if (['privacy-contact', 'privacy-ocr'].includes(focused?.id)) document.getElementById(focused.id)?.focus({ preventScroll: true });
  }
  if (page === 'calculator') bindCalculator(main, api);
  main.querySelectorAll('table').forEach(table => {
    const labels = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach(row => [...row.cells].forEach((cell, i) => { cell.dataset.label = labels[i] || ''; }));
  });
}
function maybeShowWelcomeGuide() {
  const guide = document.querySelector('#welcome-guide');
  if (!guide || !state.cloud || !state.signedIn || !state.registered) return;
  const key = 'lic-portfolio-guide-v1:' + state.registered.toLowerCase();
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, 'shown');
  } catch { /* The profile link remains available if browser storage is disabled. */ }
  guide.hidden = false;
  guide.querySelector('[data-action="guide-dismiss"]')?.focus();
}
function closeWelcomeGuide() {
  const guide = document.querySelector('#welcome-guide');
  if (guide) guide.hidden = true;
}
function openPayment(id) {
  const r = state.rows.find(x => x.id === id);
  if (!r) return;
  selectedId = id; lastFocus = document.activeElement;
  document.querySelector('.drawer-head > span').textContent = 'PAYMENT DETAILS';
  const scheme = linkedScheme(r);
  const fields = [['Amount', money(r.amount)], ['Policy number', r.policy], ['Plan', r.plan], [r.source === 'Gmail notification' ? 'Email received' : 'Date', dateLabel(r.date)], ['Reference', r.reference], ['Source', r.source], ['Status', r.status]];
  document.querySelector('#drawer-content').innerHTML = `<div class="drawer-person"><div>${person(r.name)}</div></div>
    <h2 id="drawer-title">Payment details</h2><dl class="detail-list">${fields.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    ${scheme ? `<button class="secondary scheme-link" data-scheme="${esc(scheme.id)}">${icon('book')}View policy scheme</button>` : ''}
    ${r.source === 'Gmail notification' ? `<a class="drawer-link" href="https://mail.google.com/mail/?authuser=${encodeURIComponent(state.account)}#all/${encodeURIComponent(r.id)}" target="_blank" rel="noopener noreferrer">Open original in Gmail</a>` : ''}
    ${r.status === 'Needs review' ? `<p class="subtitle">Check this record against the original email before marking it reviewed.</p><button class="primary" data-action="review">${icon('check')}Mark reviewed</button>` : ''}`;
  overlay.hidden = false; document.querySelector('#close-drawer').focus();
}
function closePayment() {
  scanRun++; scanPending = []; scanText = '';
  overlay.hidden = true; selectedId = null;
  overlay.querySelector('.drawer').classList.remove('policy-drawer');
  if (lastFocus?.isConnected) lastFocus.focus();
}
async function gmailAction() {
  if (!state.connected) { navigate('profile'); return; }
  if (busy) return;
  busy = true; render();
  try { state = await api('/api/sync', {}); toast('Gmail sync completed.'); }
  catch (e) { toast(e.message); }
  finally { busy = false; render(); }
}
async function cloudSync() {
  if (busy || cloudGmail?.syncing || cloudGmail?.running) return;
  busy = true; render();
  try {
    await api('/api/gmail/sync', {});
    toast('Gmail sync requested. Reports will appear as they are imported.');
    await loadSyncStatus();
  } catch (error) { toast(error.message); }
  finally { busy = false; render(); }
}
async function loadUnrecognizedReports(offset = 0) {
  const account = state.account;
  const loading = { loading: true, offset };
  unrecognizedReports = loading;
  render();
  try {
    const result = await api('/api/gmail/reports?status=unrecognized&offset=' + offset);
    if (state.account !== account || unrecognizedReports !== loading) return;
    unrecognizedReports = { ...result, offset };
  } catch {
    if (unrecognizedReports !== loading) return;
    unrecognizedReports = { error: true, offset };
  }
  if (page === 'profile') render();
}
document.addEventListener('click', async e => {
  const addCompare = e.target.closest('[data-compare-add]');
  if (addCompare) {
    const id = addCompare.dataset.compareAdd;
    if (compareIds.length < 3 && !compareIds.includes(id)) compareIds.push(id);
    compareQuery = ''; compareScenario = '';
    if (!overlay.hidden) closePayment();
    navigate('compare'); return;
  }
  const removeCompare = e.target.closest('[data-compare-remove]');
  if (removeCompare) {
    compareIds = compareIds.filter(id => id !== removeCompare.dataset.compareRemove);
    render(); return;
  }
  const calcScheme = e.target.closest('[data-calc-scheme]');
  if (calcScheme) {
    const scheme = catalog.records.find(r => r.id === calcScheme.dataset.calcScheme);
    if (selectCalculatorScheme(scheme)) { closePayment(); navigate('calculator'); }
    return;
  }
  const nav = e.target.closest('[data-page]');
  if (nav) { navigate(nav.dataset.page); return; }
  const entry = e.target.closest('[data-entry]');
  if (entry) { openActivity(entry.dataset.entry); return; }
  const scheme = e.target.closest('[data-scheme]');
  if (scheme) { openScheme(scheme.dataset.scheme); return; }
  const policyJump = e.target.closest('[data-policy-jump]');
  if (policyJump) {
    const section = document.getElementById('policy-' + policyJump.dataset.policyJump);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: 'start' });
    return;
  }
  const clientPage = e.target.closest('[data-client-page]');
  if (clientPage) { await openClient(clientPage.dataset.clientPage, Number(clientPage.dataset.offset)); return; }
  const compose = e.target.closest('[data-compose-client]');
  if (compose) { await sendClientPaymentEmail(compose); return; }
  const client = e.target.closest('[data-client]');
  if (client) { await openClient(client.dataset.client); return; }
  const link = e.target.closest('[data-link-client]');
  if (link) {
    const option = clientSuggestions[Number(link.dataset.linkClient)];
    const form = document.querySelector('#client-entry-form');
    if (!option || !form) return;
    const values = clientLookupValues(option.client, option.policy);
    for (const [key, value] of Object.entries(values)) {
      const field = form.elements.namedItem(key);
      if (!field) continue;
      let v = value;
      if (field.type === 'date') v = inputDate(v);
      if (key === 'dueMonth' && /^\d{4}-\d{2}$/.test(v)) v = v.slice(5) + '/' + v.slice(0, 4);
      field.value = v;
    }
    form.elements.namedItem('existingClientId').value = option.client.id;
    form.querySelector('#link-client-search').value = option.client.clientName + (option.policy?.policyNumber ? ' · ' + option.policy.policyNumber : '');
    form.querySelectorAll('[data-client-suggestions]').forEach(el => { el.textContent = ''; });
    form.querySelector('[data-lookup-status]').textContent = 'Saved details filled in. Review before saving.';
    linkSearchId++;
    clientSuggestions = [];
    return;
  }
  const row = e.target.closest('[data-payment]');
  if (row) { openPayment(row.dataset.payment); return; }
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action === 'guide-dismiss') { closeWelcomeGuide(); return; }
  if (action === 'guide-open') {
    const guide = document.querySelector('#welcome-guide');
    if (guide) { guide.hidden = false; guide.querySelector('[data-action="guide-dismiss"]')?.focus(); }
    return;
  }
  if (action === 'guide-profile') { closeWelcomeGuide(); navigate('profile'); return; }
  if (action === 'new-client' || action === 'scan-client') {
    scanRun++; scanPending = []; scanText = '';
    openEntry({}, action === 'scan-client');
    if (action === 'scan-client') {
      const selector = matchMedia('(pointer: coarse)').matches ? '[data-scan][capture]' : '[data-scan]:not([capture])';
      document.querySelector(selector)?.click();
    }
  }
  if (action === 'scan-skip') {
    scanPending.shift();
    if (scanPending.length) openEntry(scanPending[0]);
    else closePayment();
  }
  if (action === 'show-signin' || action === 'show-signup') {
    authMode = action === 'show-signin' ? 'signin' : 'signup'; render();
  }
  if (action === 'show-home') location.href = '/';
  if (action === 'logout') {
    try { await api('/api/auth/logout', {}); clearOfflineCopies(); location.href = '/'; } catch (err) { toast(err.message); }
  }
  if (action === 'gmail-action') await gmailAction();
  if (action === 'cloud-sync') await cloudSync();
  if (action === 'refresh-profile') await Promise.all([loadSyncStatus(), loadPortfolio()]);
  if (action === 'refresh-payments') await loadPortfolio();
  if (action === 'unrecognized-toggle') {
    if (unrecognizedReports) { unrecognizedReports = null; render(); }
    else await loadUnrecognizedReports();
  }
  if (action === 'unrecognized-next' && unrecognizedReports) await loadUnrecognizedReports(unrecognizedReports.offset + 50);
  if (action === 'unrecognized-prev' && unrecognizedReports) await loadUnrecognizedReports(Math.max(0, unrecognizedReports.offset - 50));
  if (action === 'authorize') location.href = '/auth/google';
  if (action === 'cloud-disconnect') {
    if (!confirm('Disconnect Gmail and permanently delete this account’s imported reports from D1?')) return;
    try {
      await api('/api/gmail/disconnect', {});
      cloudGmail = null;
      unrecognizedReports = null;
      privacyDraft = null;
      portfolio = { summary: null, clients: [], drafts: [], settings: null, history: null, more: false, offset: 0 };
      portfolioLoadId++; cloudLoadId++;
      state = await api('/api/state'); navigate('profile'); toast('Gmail disconnected and imported data deleted.');
    } catch (err) { toast(err.message); }
  }
  if (action === 'clients-prev' || action === 'clients-next') {
    await loadPortfolio(Math.max(0, portfolio.offset + (action === 'clients-next' ? 20 : -20)));
  }
  if (action === 'upcoming-prev' || action === 'upcoming-next') {
    upcomingOffset = action === 'upcoming-next' ? portfolio.summary?.upcomingNextOffset ?? upcomingOffset : Math.max(0, upcomingOffset - 5);
    await loadPortfolio();
  }
  if (action === 'activity-prev' || action === 'activity-next') {
    const history = portfolio.activityHistory || [];
    if (action === 'activity-next' && portfolio.activityNextOffset != null) {
      history.push(portfolio.activityOffset || 0);
      portfolio.activityOffset = portfolio.activityNextOffset;
    } else if (action === 'activity-prev') portfolio.activityOffset = history.pop() || 0;
    portfolio.activityHistory = history;
    await loadPortfolio();
    if (page === 'payments' && document.activeElement === document.body && portfolioLoadingPage !== 'payments') {
      const title = document.getElementById('commission-title');
      title?.focus({ preventScroll: true });
      title?.scrollIntoView({ block: 'start' });
    }
  }
  if (action === 'clear-search') { search = ''; searchInput.value = ''; render(); }
  if (action === 'sync-schemes') {
    try { await api('/api/schemes/sync', {}); await refreshCatalog(); toast('LIC catalog refresh started.'); }
    catch (err) { toast(err.message); }
  }
  if (action === 'scheme-language') {
    schemeLocale = schemeLocale === 'en' ? 'hi' : 'en';
    localStorage.setItem('policymitra-policy-locale', schemeLocale);
    document.documentElement.lang = schemeLocale;
    render();
    return;
  }
  if (action === 'scheme-history') {
    const button = e.target.closest('[data-action]');
    const target = document.querySelector('#scheme-history');
    try {
      const result = await api('/api/schemes/history/' + encodeURIComponent(button.dataset.id));
      target.innerHTML = result.revisions.length ? `<h3>Recent changes</h3>${result.revisions.map(r =>
        `<details class="history-item"><summary>${esc(dateLabel(r.observedAt))} · ${esc(r.kind)} update</summary><pre>${esc(JSON.stringify(r.snapshot, null, 2))}</pre></details>`).join('')}` : '<p class="detail-copy">No changes recorded yet.</p>';
    } catch (err) { toast(err.message); }
  }
  if (action === 'scheme-prev' || action === 'scheme-next') {
    schemePage += action === 'scheme-next' ? 1 : -1;
    document.querySelector('#scheme-results').innerHTML = schemeResults();
  }
  if (action === 'disconnect') {
    try { state = await api('/api/disconnect', {}); navigate('profile'); toast('Gmail disconnected.'); }
    catch (err) { toast(err.message); }
  }
  if (action === 'review' && selectedId) {
    try { state = await api('/api/review', { id: selectedId }); closePayment(); render(); toast('Payment marked reviewed.'); }
    catch (err) { toast(err.message); }
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'client-sort') {
    clientSort = e.target.value;
    loadPortfolio(0);
  }
  if (['activity-sort', 'activity-type', 'activity-size'].includes(e.target.id)) {
    if (e.target.id === 'activity-sort') activitySort = e.target.value;
    if (e.target.id === 'activity-type') activityType = e.target.value;
    if (e.target.id === 'activity-size') activityPageSize = Number(e.target.value);
    portfolio.activityOffset = 0;
    portfolio.activityHistory = [];
    loadPortfolio();
  }
  if (e.target.id === 'compare-scenario') { compareScenario = e.target.value; render(); }
  if (e.target.id === 'privacy-contact' || e.target.id === 'privacy-ocr') {
    const form = e.target.form;
    privacyDraft = { account: state.account, contactEnabled: form.elements.contact.checked, ocrEnabled: form.elements.ocr.checked };
  }
  if (e.target.matches('[data-scan]')) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) scanImage(file);
  }
  if (e.target.id === 'period') { period = e.target.value; render(); }
  if (e.target.id === 'status-filter') { statusFilter = e.target.value; render(); }
  if (e.target.id === 'scheme-category') { schemeCategory = e.target.value; schemePage = 1; document.querySelector('#scheme-results').innerHTML = schemeResults(); }
  if (e.target.id === 'scheme-status') { schemeStatus = e.target.value; schemePage = 1; document.querySelector('#scheme-results').innerHTML = schemeResults(); }
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'agent-profile-form') {
    e.preventDefault();
    const form = e.target, button = form.querySelector('[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    try {
      const result = await api('/api/auth/profile', Object.fromEntries(new FormData(form)));
      state.agentProfile = result.profile;
      render();
      toast('Agent profile saved.');
    } catch (error) {
      toast(error.message);
      button.disabled = false;
    }
    return;
  }
  if (e.target.id === 'client-contact-form') {
    e.preventDefault();
    const form = e.target, button = form.querySelector('[type="submit"]'), id = form.dataset.clientId;
    button.disabled = true;
    try {
      await api('/api/portfolio/clients/' + encodeURIComponent(id), Object.fromEntries(new FormData(form)));
      await openClient(id);
      if (page === 'overview') await loadPortfolio();
      toast('Contact details saved.');
    } catch (error) { toast(error.message); button.disabled = false; }
    return;
  }
  if (e.target.id === 'advisor-form') {
    e.preventDefault();
    if (advisorBusy) return;
    advisorBusy = true; advisorError = ''; advisorAnswer = null;
    render();
    try { advisorAnswer = await api('/api/advisor/recommend', advisorInput); }
    catch (error) { advisorError = error.message; }
    finally {
      advisorBusy = false;
      if (page === 'advisor') {
        render();
        document.getElementById(advisorError ? 'advisor-error' : 'advisor-review-title')?.focus();
      }
    }
    return;
  }
  if (e.target.id === 'client-entry-form') {
    e.preventDefault();
    const form = e.target, button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      await api('/api/portfolio/clients', { fields: Object.fromEntries(new FormData(form)) });
      if (scanPending.length) scanPending.shift();
      if (scanPending.length) { openEntry(scanPending[0]); toast('Client saved.'); }
      else { closePayment(); navigate('customers'); toast('Client portfolio saved.'); }
    } catch (error) { toast(error.message); button.disabled = false; }
  }
  if (e.target.id === 'signup-form' || e.target.id === 'verify-form') {
    e.preventDefault();
    const form = e.target, values = Object.fromEntries(new FormData(form));
    const button = form.querySelector('button'); button.disabled = true;
    try {
      if (form.id === 'signup-form') {
        await api('/api/auth/signup', values); signupEmail = values.email; authMode = 'verify'; render();
      } else {
        await api('/api/auth/verify', { email: signupEmail, code: values.code });
        signupEmail = ''; authMode = 'signin'; render(); toast('Email verified. Sign in with Google.');
      }
    } catch (err) { toast(err.message); button.disabled = false; }
  }
  if (e.target.id === 'privacy-settings') {
    e.preventDefault();
    if (privacySaving) return;
    const form = e.target;
    const account = state.account;
    const preferences = { contactEnabled: form.elements.contact.checked, ocrEnabled: form.elements.ocr.checked };
    privacySaving = true;
    render();
    try {
      await api('/api/portfolio/settings', preferences);
      if (state.connected && state.account === account) {
        portfolio.settings = { ...portfolio.settings, ...preferences };
        privacyDraft = null;
        toast('Privacy settings saved.');
      }
    } catch (err) { toast(err.message); }
    finally { privacySaving = false; if (page === 'profile') render(); }
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'advisor-age') advisorInput.age = e.target.value;
  if (e.target.id === 'advisor-sum') advisorInput.sumAssured = e.target.value;
  if (e.target.id === 'advisor-term') advisorInput.term = e.target.value;
  if (e.target.id === 'advisor-budget') advisorInput.annualBudget = e.target.value;
  if (['advisor-age', 'advisor-sum', 'advisor-term', 'advisor-budget'].includes(e.target.id)) clearAdvisorAnswer();
  if (e.target.id === 'compare-search') {
    compareQuery = e.target.value;
    document.querySelector('#compare-matches').innerHTML = compareMatchesHtml();
  }
  if (['client-search', 'activity-search'].includes(e.target.id)) {
    if (e.target.id === 'client-search') clientQuery = e.target.value;
    else { activityQuery = e.target.value; portfolio.activityOffset = 0; portfolio.activityHistory = []; }
    portfolioLoadId++;
    clearTimeout(portfolioSearchTimer);
    portfolioSearchTimer = setTimeout(() => loadPortfolio(0), 300);
  }
  if (e.target.matches('[data-client-lookup]')) {
    const form = e.target.closest('form');
    form.elements.namedItem('existingClientId').value = '';
    form.querySelector('[data-lookup-status]').textContent = '';
    form.querySelectorAll('[data-client-suggestions]').forEach(el => { el.textContent = ''; });
    clientSuggestions = [];
    linkSearchId++;
    clearTimeout(linkSearchTimer);
    linkSearchTimer = setTimeout(() => findLinkClients(e.target), 250);
  }
  if (e.target.id === 'scheme-search') {
    schemeSearch = e.target.value; schemePage = 1;
    document.querySelector('#scheme-results').innerHTML = schemeResults();
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'advisor-goal') { advisorInput.goal = e.target.value; clearAdvisorAnswer(); }
  if (e.target.matches('[data-advisor-benefit]')) {
    const benefit = e.target.dataset.advisorBenefit;
    advisorInput.benefits = e.target.checked ? [...new Set([...advisorInput.benefits, benefit])] : advisorInput.benefits.filter(value => value !== benefit);
    clearAdvisorAnswer();
  }
});
document.addEventListener('invalid', e => {
  const details = e.target.closest('#advisor-form .advisor-options');
  if (details) details.open = true;
}, true);
searchInput.addEventListener('input', () => {
  clearTimeout(globalSearchTimer);
  globalSearchId++;
  if (!searchInput.value.trim()) {
    if (page === 'search') { globalResults = { query: '', clients: [], loading: false, error: '' }; render(); }
    return;
  }
  if (searchInput.value.trim().length >= 2) globalSearchTimer = setTimeout(runGlobalSearch, 250);
});
document.querySelector('#global-search-form').addEventListener('submit', e => {
  e.preventDefault(); clearTimeout(globalSearchTimer); runGlobalSearch();
});
menuToggle.addEventListener('click', () => setNavigationOpen(!sidebar.classList.contains('open')));
navScrim.addEventListener('click', () => {
  setNavigationOpen(false);
  menuToggle.focus();
});
mobileNavigation.addEventListener('change', () => setNavigationOpen(false));
document.querySelector('#close-drawer').addEventListener('click', closePayment);
overlay.addEventListener('click', e => { if (e.target === overlay) closePayment(); });
document.querySelector('#welcome-guide').addEventListener('click', e => { if (e.target.id === 'welcome-guide') closeWelcomeGuide(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && sidebar.classList.contains('open')) {
    setNavigationOpen(false);
    menuToggle.focus();
  }
  if (e.key === 'Escape' && !overlay.hidden) closePayment();
  if (e.key === 'Escape' && !document.querySelector('#welcome-guide').hidden) closeWelcomeGuide();
  if (e.key === 'Tab' && !overlay.hidden) {
    const focusable = [...overlay.querySelectorAll('button:not(:disabled), a[href], summary, input:not([type="hidden"]), select, textarea, [tabindex="0"]')]
      .filter(element => element.getClientRects().length);
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && overlay.hidden) { e.preventDefault(); searchInput.focus(); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-payment]')) { e.preventDefault(); openPayment(e.target.dataset.payment); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-report]')) { e.preventDefault(); openReport(e.target.dataset.report); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-client]')) { e.preventDefault(); openClient(e.target.dataset.client); }
});
try {
  state = await api('/api/state');
  render();
  if (state.cloud && state.connected) loadPortfolio();
  const auth = new URLSearchParams(location.search).get('auth');
  if (auth) {
    history.replaceState({}, '', '/workspace');
    if (auth === 'connected') { navigate('profile'); toast('Gmail linked. Your first sync has been requested.'); }
    else {
      if (auth === 'unregistered') { authMode = 'signup'; render(); }
      toast(auth === 'unregistered' ? 'Sign up with your registered email first.' : auth === 'disconnect-first' ? 'Disconnect the current Gmail account first.' : 'Google authorization could not be completed. Check configuration or try again.');
    }
  }
} catch {
  document.body.classList.add('auth-only');
  main.innerHTML = '<div class="empty">Unable to load the workspace. <a href="/workspace">Try again</a> or <a href="/">return home</a>.</div>';
}
