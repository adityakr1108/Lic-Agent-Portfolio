import { premiumTables, tablePremium } from './premium-tables.js';
const plans = {
  '714': {
    name: 'New Endowment', uin: '512N277V03', terms: [15, 25, 35],
    rates: { 20: [14543, 8369, 5949], 30: [14592, 8497, 6213], 40: [14847, 8987, 6958] },
    source: 'https://licindia.in/documents/20121/1319704/LIC%27s%2BNEW%2BENDOWMENT%2BPLAN%2B714.pdf/77f3167c-ae64-a1ea-d348-1c66f4455aed?t=1760357386313#page=11'
  },
  '715': {
    name: 'New Jeevan Anand', uin: '512N279V03', terms: [15, 25, 35],
    rates: { 20: [16229, 9339, 6517], 30: [16885, 9810, 6968], 40: [18012, 10711, 7918], 50: [19914, 12397, null] },
    source: 'https://licindia.in/documents/d/guest/lics-new-jeevan-anand-sales-brochure-eng_11072025-2?download=true#page=9'
  },
  '733': {
    name: 'Jeevan Lakshya', uin: '512N297V03', terms: [13, 15, 20, 25], payTerms: [10, 12, 17, 22],
    rates: { 20: [20217, 16670, 11711, 9006], 30: [20286, 16758, 11858, 9222],
      40: [20678, 17209, 12495, 10074], 50: [22030, 18698, null, null] },
    source: 'https://licindia.in/documents/20121/1319704/LIC%2BJeevan%2BLakshya%2BSales%2BBrochure%2BEng_06112025.pdf/fcc745f6-e73e-c825-d3a6-9831221c5cc9?t=1762449288188#page=10'
  },
  '736': {
    name: 'Jeevan Labh', uin: '512N304V03', terms: [16, 21, 25], payTerms: [10, 15, 16],
    rates: { 20: [17718, 11623, 9908], 30: [17767, 11701, 10025], 40: [18012, 12054, 10476], 50: [18855, 13083, 11682] },
    source: 'https://licindia.in/documents/20121/1319704/LIC_Jeevan%2Blabh_Sales%2BBrochure_Eng.pdf/cafcd0b7-8f9d-6b65-f5e9-b2aad0788c98?t=1762495060800#page=9'
  }
};
const frequencies = { yearly: ['Yearly', 1], half: ['Half-yearly', 2], quarter: ['Quarterly', 4], month: ['Monthly', 12], single: ['Single premium', 1] };
const brochureMode = mode => ({ yearly: 'yearly', halfyearly: 'half', quarterly: 'quarter', monthly: 'month', single: 'single' })[String(mode).toLowerCase().replace(/[^a-z]/g, '')];
const initial = () => ({ source: 'quote', plan: '', age: '30', term: '25', pay: '25', sum: '200000',
  customPlan: '', frequency: 'yearly', basis: 'premium', base: '', rider: '', tax: '', scale: false });
let values = initial();
let catalogPlans = [];
const catalogKey = r => 'catalog:' + r.id;
const catalogPlan = key => catalogPlans.find(r => catalogKey(r) === key);
export function selectCalculatorScheme(scheme) {
  if (!scheme?.id) return false;
  values = { ...initial(), source: 'quote', plan: catalogKey(scheme), age: '', term: '', pay: '', sum: '' };
  return true;
}
const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rupees = n => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
const positive = n => Number.isFinite(n) && n > 0;
const whole = n => Number.isInteger(n) && n > 0;
export function samplePremium(plan, age, term, sum) {
  const p = plans[plan];
  if (!p || sum !== 200000) return null;
  const index = p.terms.indexOf(term);
  return index < 0 ? null : p.rates[age]?.[index] ?? null;
}
export function calculatePremium({ base, rider = 0, tax = null, frequency, pay }) {
  const count = frequencies[frequency]?.[1];
  if (!count || !whole(pay) || !positive(base) || !Number.isFinite(rider) || rider < 0
      || (tax !== null && (!Number.isFinite(tax) || tax < 0))) return null;
  const beforeTax = round(base + rider);
  const instalment = round(beforeTax + (tax ?? 0));
  return { beforeTax, instalment, payments: count * pay, total: round(instalment * count * pay),
    monthlyBudget: round(instalment * count / 12), taxIncluded: tax !== null };
}
function sampleNumber() {
  const record = catalogPlan(values.plan);
  if (!record) return plans[values.plan] ? values.plan : null;
  const n = String(record.planNo || '');
  const normalize = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return plans[n]?.uin === record.uin && normalize(record.name).includes(normalize(plans[n].name)) ? n : null;
}
function planLabel() {
  const record = catalogPlan(values.plan);
  if (record) return [record.planNo, record.name, record.uin].filter(Boolean).join(' · ');
  return plans[values.plan] ? values.plan + ' · ' + plans[values.plan].name : '';
}
const normalizeSearch = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function closeWord(a, b) {
  if (b.startsWith(a)) return true;
  if (a.length >= 3 && b.length > a.length) b = b.slice(0, a.length);
  if (a.length < 3 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
export function findPlans(query, records = catalogPlans) {
  const words = normalizeSearch(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const list = records.filter(r => r.id && r.name).map(r => ({
    key: catalogKey(r), label: [r.planNo, r.name, r.uin].filter(Boolean).join(' · '), status: r.status, category: r.category
  }));
  for (const [n, p] of Object.entries(plans)) {
    if (!records.some(r => String(r.planNo) === n)) list.push({ key: n, label: n + ' · ' + p.name + ' (brochure sample)' });
  }
  return list.map(item => {
    const parts = normalizeSearch(item.label).split(' ');
    const score = words.reduce((sum, w) => sum + (parts.some(p => p.startsWith(w)) ? 2 : parts.some(p => closeWord(w, p)) ? 1 : -100), 0);
    return { ...item, score };
  }).filter(item => item.score > 0 && words.every(w =>
    normalizeSearch(item.label).split(' ').some(p => closeWord(w, p))))
    .sort((a, b) => b.score - a.score || Number(a.status === 'Withdrawn') - Number(b.status === 'Withdrawn') || a.label.localeCompare(b.label))
    .slice(0, 12);
}
function field(name, label, type, extra = '') {
  return '<label class="calc-field"><span>' + label + '</span><input name="' + name + '" type="' + type
    + '" value="' + escape(values[name]) + '" ' + extra + '></label>';
}
function planRules() {
  const record = catalogPlan(values.plan);
  const n = sampleNumber();
  const rows = premiumTables.filter(r => r.uin === record?.uin);
  const illustrations = (record?.benefitIllustrations || []).filter(i => i.frequency && i.pay)
    .map(i => ({ ...i, frequency: brochureMode(i.frequency) }));
  const examples = [...(record?.premiumExamples || []), ...illustrations].filter(r => r.uin === record.uin);
  const terms = [...new Set([...rows.map(r => r.term), ...examples.map(r => r.term), ...(plans[n]?.terms || [])])].sort((a, b) => a - b);
  const payOptions = [...new Set([...rows, ...examples].filter(r => r.term === Number(values.term) && r.frequency === values.frequency && r.pay).map(r => r.pay))];
  if (!payOptions.length && n && plans[n].terms.includes(Number(values.term))) {
    const i = plans[n].terms.indexOf(Number(values.term));
    payOptions.push(plans[n].payTerms?.[i] || Number(values.term));
  }
  return { record, terms, payOptions };
}
export function calculatorPage(records) {
  if (Array.isArray(records)) catalogPlans = records.filter(r => r.id && r.name);
  if (values.plan.startsWith('catalog:') && !catalogPlan(values.plan)) values.plan = '';
  return '<div class="page-heading"><div><h1>Premium calculator</h1><p class="subtitle">Find a plan and enter the policy details.</p></div></div>'
    + '<div class="calc-layout"><section class="panel calc-panel"><form id="premium-calculator" autocomplete="off">'
    + '<div class="calc-field plan-picker"><label for="calc-plan-input">LIC plan</label>'
    + '<input id="calc-plan-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="calc-plan-options" placeholder="Search e.g. Jeevan Anand or 715" value="' + escape(planLabel()) + '">'
    + '<div id="calc-plan-options" role="listbox" hidden></div><small>Search the LIC catalog and select a matching plan.</small></div>'
    + '<div class="calc-grid calc-inputs">'
    + field('age','Entry age','number','min="0" max="120" step="1"')
    + field('sum','Sum assured (₹)','number','min="1" step="1"')
    + field('term','Policy term (years)','number','min="1" max="100" step="1" list="calc-terms"') + '<datalist id="calc-terms"></datalist>'
    + '<label class="calc-field"><span>Payment frequency</span><select name="frequency">'
    + Object.entries(frequencies).map(([k, v]) => '<option value="' + k + '" ' + (values.frequency === k ? 'selected' : '') + '>' + v[0] + '</option>').join('')
    + '</select></label>' + field('pay','Premium paying term (years)','number','min="1" max="100" step="1" list="calc-pay-terms"') + '<datalist id="calc-pay-terms"></datalist></div><div id="calc-plan-rules"></div>'
    + '<details class="settings-details" id="quote-details"><summary>Enter a verified quote (optional)</summary>'
    + '<p>Use this when no matching rate table or brochure sample is available.</p><div class="calc-grid">'
    + field('base','Base premium per instalment (₹)','number','min="0.01" step="0.01"')
    + field('rider','Rider premium per instalment (₹)','number','min="0" step="0.01"')
    + field('tax','Tax per instalment (₹)','number','min="0" step="0.01"')
    + '</div></details><div class="calc-actions"><button type="submit" class="primary" id="calc-submit">Calculate premium</button>'
    + '<button type="button" class="secondary" id="calc-reset">Reset calculator</button></div>'
    + '<p id="calc-status" class="calc-note" role="status"></p></form></section>'
    + '<section class="panel calc-panel calc-result" aria-live="polite"><h2>Premium breakdown</h2><div id="calc-output" tabindex="-1"></div></section></div>'
    + '<p class="calc-disclaimer">Illustrative figures are subject to LIC confirmation. Taxes and riders are included only when entered.</p>';
}
function simpleResult() {
  if (!values.plan) return '<p class="calc-note">Select a plan to begin.</p>';
  const age = Number(values.age), term = Number(values.term), sum = Number(values.sum);
  if (values.age === '' || !Number.isInteger(age) || age < 0 || age > 120 || !whole(term) || term > 100 || !positive(sum))
    return '<p class="calc-note">Enter a valid age, sum assured and policy term.</p>';
  const n = sampleNumber();
  const record = catalogPlan(values.plan);
  const quoted = tablePremium(premiumTables, { uin: record?.uin, age, term,
    pay: Number(values.pay), frequency: values.frequency, sum });
    const illustrations = (record?.benefitIllustrations || []).filter(i => i.basePremium && i.sumAssured && i.frequency)
      .map(i => ({ ...i, premium: i.basePremium, frequency: brochureMode(i.frequency) }));
    const examples = [...(record?.premiumExamples || []), ...illustrations].filter(r => r.uin === record.uin && r.age === age
    && r.term === term && r.pay === Number(values.pay) && r.frequency === values.frequency
    && r.sumAssured === sum && Number.isFinite(r.premium) && r.premium > 0);
    const extracted = new Set(examples.map(e => e.premium)).size === 1 ? examples[0] : null;
  let base = Number(values.base), pay = Number(values.pay), rider = Number(values.rider || 0);
  let tax = values.tax === '' ? null : Number(values.tax), sample = false, table = false;
  if (!positive(base) && quoted) {
    base = quoted.base; pay = quoted.pay; rider = 0; tax = null; table = true;
  }
  if (!positive(base) && extracted) {
    base = extracted.premium; pay = extracted.pay; rider = 0; tax = null;
  }
  if (!positive(base)) {
    base = values.frequency === 'yearly' ? samplePremium(n, age, term, sum) : null;
    if (!base) return '<p class="calc-note">No published sample matches these details. Open “Enter a verified quote” to calculate the payment summary.</p>';
    const p = plans[n];
    const samplePay = p.payTerms ? p.payTerms[p.terms.indexOf(term)] : term;
    if (pay !== samplePay) return '<p class="calc-note">The paying term does not match this brochure sample.</p>';
    pay = samplePay;
    rider = 0; tax = null; sample = true;
  }
  if (!whole(pay) || pay > term) return '<p class="calc-note">Enter a valid premium paying term no longer than the policy term.</p>';
  const result = calculatePremium({ base, rider, tax, frequency: values.frequency, pay });
  if (!result) return '<p class="calc-note">Check the quoted amounts.</p>';
  const label = frequencies[values.frequency][0];
  const lines = [['Base premium', rupees(base)], ['Rider premium', rupees(rider)],
    ['Tax', result.taxIncluded ? rupees(tax) : 'Not included'], ['Paying term', pay + ' years'],
    ['Number of payments', result.payments.toLocaleString('en-IN')]];
  return '<div class="calc-total"><span>' + label + ' instalment</span><strong>' + rupees(result.instalment)
    + '</strong><small>' + (result.taxIncluded ? 'Includes entered tax' : 'Excludes tax') + '</small></div>'
    + '<dl class="calc-lines">' + lines.map(([k,v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join('')
    + '</dl><div class="calc-summary"><span>Total scheduled premiums</span><strong>' + rupees(result.total) + '</strong></div>'
    + '<p class="calc-note">' + (table ? 'Based on the version-specific rate table. Tax and riders are excluded. <a href="' + escape(quoted.source) + '" target="_blank" rel="noopener noreferrer">View rate source</a>.' : extracted && !positive(Number(values.base)) ? 'Published LIC illustration for this exact combination. Tax and riders are excluded. <a href="' + escape(extracted.source) + '#page=' + extracted.page + '" target="_blank" rel="noopener noreferrer">View brochure page ' + extracted.page + '</a>.' : sample ? 'Illustrative brochure sample for standard lives. Confirm the exact product version and premium with LIC. <a href="' + plans[n].source + '" target="_blank" rel="noopener noreferrer">View brochure</a>.' : 'Based on the entered quote and constant instalments.') + '</p>';
}
export function bindCalculator(root) {
  const form = root.querySelector('#premium-calculator');
  if (!form) return;
  const input = form.querySelector('#calc-plan-input');
  const options = form.querySelector('#calc-plan-options');
  let matches = [], active = -1;
  const update = () => { root.querySelector('#calc-output').innerHTML = simpleResult(); };
  function updateRules(setPay = false) {
    const { record, terms, payOptions } = planRules();
    form.querySelector('#calc-terms').innerHTML = terms.map(t => '<option value="' + t + '"></option>').join('');
    form.querySelector('#calc-pay-terms').innerHTML = payOptions.map(t => '<option value="' + t + '"></option>').join('');
    if (setPay) {
      values.pay = payOptions.length === 1 ? String(payOptions[0]) : '';
      form.elements.namedItem('pay').value = values.pay;
    }
    const facts = record?.eligibilityFacts || [];
    form.querySelector('#calc-plan-rules').innerHTML = record ? '<div class="calc-rules"><strong>'
      + escape(record.category || 'LIC plan') + '</strong>'
        + (record.status !== 'Listed' ? '<p>This plan version is not currently listed.</p>' : '')
        + (record.brochureApplicability === 'historical' ? '<p>Historical brochure data. Confirm applicability with LIC.</p>' : '')
      + (facts.length ? '<dl class="calc-lines">' + facts.map(f => '<div><dt>' + escape(f.label) + '</dt><dd>' + escape(f.value) + '</dd></div>').join('') + '</dl>' : '<p>Eligibility limits have not been published in this catalog entry.</p>')
      + (record.eligibilitySource ? '<a href="' + escape(record.eligibilitySource) + '" target="_blank" rel="noopener noreferrer">View LIC eligibility source</a>' : '') + '</div>' : '';
  }
  function close() {
    options.hidden = true; input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant'); active = -1;
  }
  function show() {
    matches = findPlans(input.value);
    const groups = new Map();
    for (const match of matches) {
      const category = match.category || 'Brochure sample';
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(match);
    }
    matches = [...groups.values()].flat();
    active = -1;
    options.innerHTML = matches.length ? matches.map((m,i) =>
      (i === 0 || m.category !== matches[i-1].category ? '<div class="plan-group">' + escape(m.category || 'Brochure sample') + '</div>' : '')
      + '<button type="button" role="option" id="calc-option-' + i + '" data-plan-index="' + i + '">'
      + escape(m.label) + '<small>' + escape(m.category || 'Brochure sample') + (m.status === 'Withdrawn' ? ' · Withdrawn' : '') + '</small></button>').join('')
      : '<div class="plan-no-results">No matching plans found.</div>';
    options.hidden = !input.value.trim();
    input.setAttribute('aria-expanded', String(!options.hidden));
  }
  function choose(i) {
    if (!matches[i]) return;
    values.plan = matches[i].key; values.base = ''; values.rider = ''; values.tax = ''; values.pay = '';
    input.value = planLabel(); close();
    for (const k of ['base','rider','tax','pay']) form.elements.namedItem(k).value = '';
    updateRules(true); update();
  }
  input.addEventListener('input', () => {
    form.querySelector('#calc-status').textContent = '';
    values.plan = ''; values.base = ''; values.rider = ''; values.tax = ''; values.pay = '';
    for (const k of ['base','rider','tax','pay']) form.elements.namedItem(k).value = '';
    show(); updateRules(); update();
  });
  input.addEventListener('focus', () => { if (!values.plan && input.value) show(); });
  input.addEventListener('blur', () => setTimeout(close, 150));
  options.addEventListener('click', e => {
    const option = e.target.closest('[data-plan-index]');
    if (option) choose(Number(option.dataset.planIndex));
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (options.hidden) show();
      if (!matches.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      options.querySelectorAll('[role="option"]').forEach((el,i) => el.setAttribute('aria-selected', String(i === active)));
      input.setAttribute('aria-activedescendant', 'calc-option-' + active);
      options.querySelector('#calc-option-' + active)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && !options.hidden && matches.length) {
      e.preventDefault(); choose(active < 0 ? 0 : active);
    }
  });
  const onField = e => {
    const name = e.target.name;
    if (!name || !(name in values) || values[name] === e.target.value) return;
    form.querySelector('#calc-status').textContent = '';
    if (['age','sum','term','frequency','pay'].includes(name)) {
      for (const k of ['base','rider','tax']) { values[k] = ''; form.elements.namedItem(k).value = ''; }
    }
    values[name] = e.target.value;
    if (['term','frequency'].includes(name)) updateRules(true);
    update();
  };
  form.addEventListener('input', onField);
  form.addEventListener('change', onField);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const status = form.querySelector('#calc-status');
    if (!values.plan) {
      show();
      if (matches.length === 1) choose(0);
      else {
        status.textContent = 'Select a matching plan from the search results first.';
        input.focus(); return;
      }
    }
    update();
    const output = root.querySelector('#calc-output');
    const calculated = Boolean(output.querySelector('.calc-total'));
    status.textContent = calculated ? 'Premium breakdown calculated.' : 'No matching published rate is available. Check the breakdown for details.';
    if (!calculated && output.textContent.includes('verified quote')) form.querySelector('#quote-details').open = true;
    if (window.matchMedia('(max-width: 1100px)').matches) output.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  root.querySelector('#calc-reset').addEventListener('click', () => {
    values = initial(); values.plan = ''; root.innerHTML = calculatorPage(); bindCalculator(root);
  });
  updateRules(!values.pay && Boolean(values.plan)); update();
}
