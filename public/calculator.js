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
    source: 'https://licindia.in/documents/20121/1319704/LIC%27s+New+Jeevan+Anand+Sales+Brochure+Eng_141025.pdf/43b60cd9-f6f1-c889-734c-47c565a47ada?t=1760418918360#page=9'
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
const initial = () => ({ source: 'quote', plan: '', dob: '', age: '', term: '', pay: '', sum: '200000',
  customPlan: '', frequency: 'yearly', basis: 'premium', base: '', rider: '', tax: '', scale: false,
  paymentType: 'limited', option: '', channel: 'offline', waiver: '', selectedRiders: [], settlement: '', settlementTerm: '5' });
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
export function ageFromDob(dob, today = new Date(), nearest = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const d = new Date(dob + 'T00:00:00Z');
  if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== dob || d > today) return null;
  let age = today.getFullYear() - d.getUTCFullYear();
  if (today.getMonth() < d.getUTCMonth() || (today.getMonth() === d.getUTCMonth() && today.getDate() < d.getUTCDate())) age--;
  if (nearest) {
    const last = new Date(today.getFullYear(), d.getUTCMonth(), d.getUTCDate());
    if (last > today) last.setFullYear(last.getFullYear() - 1);
    const midpoint = new Date(last); midpoint.setMonth(midpoint.getMonth() + 6);
    if (today >= midpoint) age++;
  }
  return age >= 0 && age <= 120 ? age : null;
}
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
  const exact = list.filter(item => normalizeSearch(item.label).split(' ').includes(words.join(' ')));
  if (words.length === 1 && exact.length && (/^\d+$/.test(words[0]) || /\d/.test(words[0]) && /[a-z]/.test(words[0]))) {
    return exact.sort((a, b) => Number(b.status === 'Listed') - Number(a.status === 'Listed') || a.label.localeCompare(b.label));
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
export function resolveExactPlan(query, records = catalogPlans) {
  const q = normalizeSearch(query);
  if (!q) return null;
  const exact = records.filter(r => r.id && r.name && [r.planNo, r.uin, r.name].some(v => normalizeSearch(v) === q));
  const listed = exact.filter(r => r.status === 'Listed');
  const selected = listed.length === 1 ? listed[0] : exact.length === 1 ? exact[0] : null;
  return selected ? catalogKey(selected) : null;
}
function field(name, label, type, extra = '') {
  return '<label class="calc-field"><span>' + label + '</span><input name="' + name + '" type="' + type
    + '" value="' + escape(values[name]) + '" ' + extra + '></label>';
}
function planningControls(record) {
  const r = record?.planningRules;
  if (!r || !Object.keys(r.limits || {}).length) return '';
  const l = r.limits;
  const limits = [
    ['Minimum entry age', l.minAge && l.minAge.value + ' ' + l.minAge.unit + (l.minAge.basis ? ' (' + l.minAge.basis + ')' : '')],
    ['Maximum entry age', l.maxAge && l.maxAge.value + ' ' + l.maxAge.unit + (l.maxAge.basis ? ' (' + l.maxAge.basis + ')' : '')],
    ['Maturity age', l.minMaturityAge && l.maxMaturityAge && l.minMaturityAge.value + '–' + l.maxMaturityAge.value + ' years'],
    ['Minimum sum assured', l.minSum && rupees(l.minSum)],
    ['Sum assured increments', l.sumBands?.map(b => (b.min != null ? rupees(b.min) + '–' + rupees(b.max) : 'Above ' + rupees(b.above)) + ' · ' + rupees(b.step)).join(' / ')],
    ['Policy term', l.minTerm && l.maxTerm && ['limited','single','all'].filter(k => l.minTerm[k] && l.maxTerm[k])
      .map(k => k + ': ' + l.minTerm[k] + '–' + l.maxTerm[k] + ' years').join(', ')],
    ['Limited paying terms', l.payTerms?.join(', ')]
  ].filter(([,v]) => v != null && v !== false);
  const select = (name, label, options, selected) => '<label class="calc-field"><span>' + label + '</span><select name="' + name + '">'
    + options.map(([key, text]) => '<option value="' + escape(key) + '"' + (key === selected ? ' selected' : '') + '>' + escape(text) + '</option>').join('') + '</select></label>';
  let controls = '';
  if (r.options?.length) {
    controls += select('paymentType', 'Premium payment type', [['limited','Limited premium'], ['single','Single premium']], values.paymentType);
    if (r.notes?.length) controls += select('channel', 'Purchase channel', [['offline','Agent / intermediary'], ['pos','POSP-LI / CPSC-SPV']], values.channel);
    const options = r.options.filter(o => o.paymentType === values.paymentType && !(values.channel === 'pos' && o.excludedChannels?.length));
    controls += select('option', 'Death benefit option', [['','Select an option'], ...options.map(o => [o.key,o.label])], values.option);
  }
  const riders = (r.riders || []).filter(o => (!o.paymentType || o.paymentType === values.paymentType)
    && !(values.channel === 'pos' && o.excludedChannels?.length));
  return '<div class="calc-rules"><strong>Eligibility and benefits</strong>'
    + '<dl class="calc-lines">' + limits.map(([k,v]) => '<div><dt>' + escape(k) + '</dt><dd>' + escape(v) + '</dd></div>').join('') + '</dl>'
    + (l.payTermEqualsPolicyTerm ? '<p>Premiums are payable throughout the policy term.</p>' : '')
    + (r.guaranteedAdditionPerThousand != null ? '<p>✓ Guaranteed additions: ' + rupees(r.guaranteedAdditionPerThousand) + ' per ₹1,000 sum assured per policy year, while in force.</p>' : '')
    + '<div class="calc-grid">' + controls + '</div>'
    + riders.map(o => {
      const legacy = o.key === 'premium-waiver';
      const checked = legacy ? Boolean(values.waiver) : values.selectedRiders.includes(o.key);
      return '<label class="calc-check"><input type="checkbox" name="' + (legacy ? 'waiver' : 'riderChoice')
        + '" value="' + escape(o.key) + '"' + (checked ? ' checked' : '') + '> ' + escape(o.label)
        + ' (additional premium)</label>';
    }).join('')
    + (r.maturitySettlementTerms?.length ? '<label class="calc-check"><input type="checkbox" name="settlement"'
      + (values.settlement ? ' checked' : '') + '> Receive maturity benefit in instalments</label>'
      + (values.settlement ? select('settlementTerm', 'Settlement period', r.maturitySettlementTerms.map(n => [String(n), n + ' years']), values.settlementTerm) : '')
      + '<p class="calc-note">Settlement changes the payout schedule. LIC conditions and applicable interest rates apply.</p>' : '')
    + (r.notes || []).map(n => '<p class="calc-note">' + escape(n) + '</p>').join('')
    + ((record.brochureProfile?.sections || []).some(s => /death benefit|maturity benefit|rebates|loan|surrender/i.test(s.heading))
      ? '<details><summary>Other policy benefits and conditions</summary>' + (record.brochureProfile.sections || [])
        .filter(s => /death benefit|maturity benefit|rebates|loan|surrender/i.test(s.heading)).slice(0, 12)
        .map(s => '<p><strong>' + escape(s.heading) + '</strong> ' + escape(s.excerpt) + '</p>').join('') + '</details>' : '')
    + (r.source ? '<a href="' + escape(r.source) + '" target="_blank" rel="noopener noreferrer">View LIC sales brochure</a>' : '') + '</div>';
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
  const rules = record?.planningRules;
  if (rules?.limits?.payTerms?.length) {
    payOptions.splice(0, payOptions.length, ...(values.paymentType === 'single' ? [1] : rules.limits.payTerms));
  }
  const fullPay = rules?.limits?.payTermEqualsPolicyTerm || n === '715';
  if (fullPay) payOptions.splice(0, payOptions.length, ...(Number(values.term) > 0 ? [Number(values.term)] : []));
  if (!payOptions.length && n && plans[n].terms.includes(Number(values.term))) {
    const i = plans[n].terms.indexOf(Number(values.term));
    payOptions.push(plans[n].payTerms?.[i] || Number(values.term));
  }
  return { record, terms, payOptions, fullPay };
}

export function validatePlanningInputs(rules, { age, term, pay, sum, paymentType, dob, channel }, today = new Date()) {
  if (!rules?.limits) return [];
  const l = rules.limits, errors = [];
  const minimumAge = dob && /completed|last birthday/i.test(l.minAge?.basis || '') ? ageFromDob(dob, today, false) : age;
  if (l.minAge?.unit === 'years' && minimumAge != null && minimumAge < l.minAge.value) errors.push('Entry age is below the minimum.');
  if (l.minAge?.basis && /(\d+) days/i.test(l.minAge.basis) && dob) {
    const days = Math.floor((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.parse(dob + 'T00:00:00Z')) / 86400000);
    if (days < Number(l.minAge.basis.match(/(\d+) days/i)[1])) errors.push('Minimum age in days is not met.');
  }
  if (l.maxAge?.unit === 'years' && age > l.maxAge.value) errors.push('Entry age exceeds the maximum.');
  const min = l.minTerm?.[paymentType] ?? l.minTerm?.all;
  const max = l.maxTerm?.[paymentType] ?? l.maxTerm?.all;
  if (min && term < min || max && term > max) errors.push('Policy term is outside the published range.');
  if (l.minMaturityAge?.unit === 'years' && age + term < l.minMaturityAge.value ||
      l.maxMaturityAge?.unit === 'years' && age + term > l.maxMaturityAge.value) errors.push('Maturity age is outside the published range.');
  if (l.minSum && sum < l.minSum) errors.push('Sum assured is below the minimum.');
  if (l.sumBands?.length) {
    const band = l.sumBands.findLast(b => b.min != null && sum >= b.min && sum <= b.max || b.above != null && sum > b.above);
    if (band && sum % band.step !== 0) errors.push('Sum assured must follow the published increments.');
    if (!band && sum >= (l.minSum || 0)) errors.push('Sum assured is outside the published bands.');
  }
  if (paymentType === 'limited' && l.payTerms?.length && !l.payTerms.includes(pay)) errors.push('Choose an available premium paying term.');
  if (paymentType === 'limited' && pay > term) errors.push('Premium paying term exceeds policy term.');
  if (l.payTermEqualsPolicyTerm && pay !== term) errors.push('Premiums are payable throughout the policy term for this plan.');
  if (channel === 'pos' && rules.notes?.some(n => /maximum policy term 20/i.test(n)) && term > 20)
    errors.push('This channel limits policy term to 20 years.');
  return errors;
}

export function planningPremium(examples, rules, input, mode) {
  if (!rules || !input.option) return null;
  const single = input.paymentType === 'single';
  if (single !== (mode === 'single')) return null;
  const row = examples.find(e => e.option === input.option && e.age === input.age && e.term === input.term
    && e.pay === (single ? 1 : input.pay) && e.sumAssured === input.sum && e.channel === input.channel
    && e.frequency === (single ? 'single' : 'yearly'));
  if (!row) return null;
  const factor = single ? 1 : rules.modes?.find(m => m.key === mode)?.factor;
  if (!factor) return null;
  return { base: Math.round(row.premium * factor), source: row.source, page: row.page, derived: !single && mode !== 'yearly' };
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
    + field('dob','Date of birth','date','required') + '<p id="calc-age" class="calc-note"></p>'
    + field('sum','Sum assured (₹)','number','min="1" step="1"')
    + field('term','Policy term (years)','number','min="1" max="100" step="1" list="calc-terms"') + '<datalist id="calc-terms"></datalist>'
    + field('pay','Premium paying term (years)','number','min="1" max="100" step="1" list="calc-pay-terms"') + '<datalist id="calc-pay-terms"></datalist>'
    + '<p id="calc-pay-explanation" class="calc-note" hidden></p></div><div id="calc-plan-rules"></div>'
    + '<input type="hidden" name="base" value=""><input type="hidden" name="rider" value=""><input type="hidden" name="tax" value="">'
    + '<div class="calc-actions"><button type="submit" class="primary" id="calc-submit">Calculate premium</button>'
    + '<button type="button" class="secondary" id="calc-reset">Reset calculator</button></div>'
    + '<p id="calc-status" class="calc-note" role="status"></p></form></section>'
    + '<section class="panel calc-panel calc-result" aria-live="polite"><h2>Premium breakdown</h2><div id="calc-output" tabindex="-1"></div></section></div>'
    + '<p class="calc-disclaimer">Published illustrations are subject to LIC confirmation. Age shown uses completed years. LIC may use a different age basis.</p>';
}
function simpleResult() {
  if (!values.plan) return '<p class="calc-note">Select a plan to begin.</p>';
  const age = Number(values.age), term = Number(values.term), sum = Number(values.sum);
  if (values.age === '' || !Number.isInteger(age) || age < 0 || age > 120 || !whole(term) || term > 100 || !positive(sum))
    return '<p class="calc-note">Enter a valid age, sum assured and policy term.</p>';
  const n = sampleNumber();
  const record = catalogPlan(values.plan);
  if (record?.planningRules?.options?.length) {
    const planned = planningPremium(record.premiumExamples || [], record.planningRules, {
      option: values.option, paymentType: values.paymentType, channel: values.channel,
      age, term, sum, pay: Number(values.pay)
    }, values.frequency);
    if (!planned) return '<p class="calc-note">No published premium matches this option and exact set of details.</p>';
    const pay = values.paymentType === 'single' ? 1 : Number(values.pay);
    const result = calculatePremium({ base: planned.base, frequency: values.frequency, pay });
    if (!result) return '<p class="calc-note">Check the premium paying term.</p>';
    return '<div class="calc-total"><span>' + frequencies[values.frequency][0] + ' base premium</span><strong>'
      + rupees(planned.base) + '</strong><small>Excludes tax, rider and underwriting extras</small></div>'
      + '<div class="calc-summary"><span>Total scheduled base premiums</span><strong>' + rupees(result.total) + '</strong></div>'
      + '<p class="calc-note">' + (planned.derived ? 'Estimated using the published mode conversion factor. ' : 'Published sample premium. ')
      + (values.waiver ? 'Rider selected. Its premium requires a separate LIC quote. ' : '')
      + '<a href="' + escape(planned.source) + '#page=' + planned.page + '" target="_blank" rel="noopener noreferrer">View brochure</a></p>';
  }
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
    if (!base) return '<p class="calc-note">No published sample matches this age, term and sum assured.</p>';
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
function publishedExamples() {
  const record = catalogPlan(values.plan), n = sampleNumber();
  let examples = (record?.premiumExamples || []).filter(e => e.uin === record?.uin && e.frequency === 'yearly');
  if (!examples.length && n && plans[n]) {
    const p = plans[n];
    examples = Object.entries(p.rates).flatMap(([age, rates]) => rates.flatMap((premium, i) => premium
      ? [{ age: Number(age), term: p.terms[i], sumAssured: 200000, premium, source: p.source }] : []));
  }
  const rows = examples.filter(e => e.term === Number(values.term) && e.sumAssured === Number(values.sum)).slice(0, 12);
  if (!rows.length) return '';
  return '<details class="settings-details"><summary>Published yearly examples for this term and sum</summary>'
    + '<div class="calc-table-wrap"><table><thead><tr><th>Entry age</th><th>Yearly premium</th></tr></thead><tbody>'
    + rows.map(e => '<tr><th scope="row">' + escape(e.age) + ' years</th><td>' + rupees(e.premium) + '</td></tr>').join('')
    + '</tbody></table></div><p class="calc-note">These examples apply only to the listed ages. '
    + (rows[0].source ? '<a href="' + escape(rows[0].source) + '" target="_blank" rel="noopener noreferrer">View source</a>' : '') + '</p></details>';
}
function frequencyResults() {
  const saved = { frequency: values.frequency, pay: values.pay };
  const results = [];
  try {
    for (const [mode, [label]] of Object.entries(frequencies)) {
      if (values.paymentType === 'single' ? mode !== 'single' : mode === 'single') continue;
      values.frequency = mode;
      const options = planRules().payOptions;
      values.pay = values.paymentType === 'single' ? '1' : options.length === 1 ? String(options[0]) : saved.pay;
      const html = simpleResult();
      const amount = html.match(/<div class="calc-total">.*?<strong>(.*?)<\/strong>/)?.[1];
      const total = html.match(/<div class="calc-summary">.*?<strong>(.*?)<\/strong>/)?.[1];
      results.push({ label, amount, total, html });
    }
  } finally { Object.assign(values, saved); }
  const available = results.filter(r => r.amount);
  const detail = (label, value) => '<tr><th scope="row">' + label + '</th><td>' + value + '</td></tr>';
  const record = catalogPlan(values.plan);
  const label = record ? [record.planNo, record.name].filter(Boolean).join(' · ') : planLabel();
  const yearly = results.find(r => r.label === 'Yearly' || r.label === 'Single premium');
  const rules = record?.planningRules;
  const addition = rules?.maturityBaseIsSumAssured && rules.guaranteedAdditionPerThousand != null
    ? Number(values.sum) * rules.guaranteedAdditionPerThousand / 1000 * Number(values.term) : null;
  const selectedPay = saved.pay ? escape(saved.pay) + ' years' : 'Not specified';
  const selectedRiders = (record?.planningRules?.riders || []).filter(r => values.selectedRiders.includes(r.key));
  return '<div class="calc-report"' + (available.length ? ' data-premiums-available' : '') + '><section><h3>Plan details</h3><table><tbody>'
    + detail('Plan', escape(label)) + detail('Sum assured', rupees(Number(values.sum)))
    + detail('Entry age', escape(values.age) + ' years') + detail('Policy term', escape(values.term) + ' years')
    + detail('Premium paying term', values.paymentType === 'single' ? 'Single premium' : selectedPay)
    + (values.option ? detail('Death benefit option', escape(values.option)) : '')
    + (values.waiver ? detail('Premium Waiver Benefit Rider', 'Selected · premium requires LIC quote') : '')
    + selectedRiders.map(r => detail(escape(r.label), 'Selected · premium requires LIC quote')).join('')
    + (values.settlement ? detail('Maturity settlement', escape(values.settlementTerm) + ' years') : '') + '</tbody></table></section>'
    + '<section><h3>Premium details</h3><div class="calc-table-wrap"><table><thead><tr><th>Mode</th><th>Premium</th><th>GST</th><th>Total</th></tr></thead><tbody>'
    + results.map(r => '<tr><th scope="row">' + r.label + '</th><td>' + (r.amount || 'Unavailable')
      + '</td><td>' + (r.amount ? 'Unknown' : '—') + '</td><td>' + (r.amount ? r.amount + ' excl. GST' : '—') + '</td></tr>').join('')
    + '</tbody></table></div><p class="calc-note">GST and rider charges are not included unless supported by the published rate.</p>'
    + (selectedRiders.length || values.waiver ? '<p class="calc-note">Selected rider premiums require a separate LIC rate. The final combined premium is unavailable.</p>' : '')
    + '</section>'
    + '<section><h3>Maturity details</h3><table><tbody>'
    + detail('Total scheduled base premium', yearly?.total || 'Unavailable')
    + detail('Basic sum assured', rupees(Number(values.sum)))
    + detail('Guaranteed additions', addition !== null ? rupees(addition) : 'Not available')
    + detail('Total maturity', addition !== null ? rupees(Number(values.sum) + addition) : 'Not available') + '</tbody></table>'
    + '<p class="calc-note">Maturity benefits depend on the plan and applicable benefit illustration.</p></section>'
    + (!available.length ? '<p class="calc-note">No published rate matches this age, term and sum assured. A rate schedule for this combination is required.</p>' + publishedExamples()
      : '<details class="settings-details"><summary>Published calculation sources</summary>' + available.map(r => '<h3>' + r.label + '</h3>' + r.html).join('') + '</details>') + '</div>';
}
export function bindCalculator(root) {
  const form = root.querySelector('#premium-calculator');
  if (!form) return;
  const input = form.querySelector('#calc-plan-input');
  const options = form.querySelector('#calc-plan-options');
  let matches = [], active = -1;
  const update = () => {
    const record = catalogPlan(values.plan);
    const facts = record?.eligibilityFacts || [];
    const basis = record?.planningRules?.limits?.maxAge?.basis || record?.planningRules?.limits?.minAge?.basis || '';
    const nearest = /nearer|nearest/i.test(basis) || (!basis && facts.some(f => /entry age|age at entry/i.test(f.label) && /nearer|nearest/i.test(f.value)));
    const age = ageFromDob(values.dob, new Date(), nearest);
    values.age = age === null ? '' : String(age);
    form.querySelector('#calc-age').textContent = values.age === '' ? '' : 'Entry age: ' + values.age + ' years · ' + (nearest ? 'nearest birthday' : 'completed years');
    const errors = values.age !== '' && values.term && values.sum ? validatePlanningInputs(record?.planningRules, {
      age: Number(values.age), term: Number(values.term), pay: Number(values.pay), sum: Number(values.sum),
      paymentType: values.paymentType, dob: values.dob, channel: values.channel
    }) : [];
    root.querySelector('#calc-output').innerHTML = !values.plan ? '<p class="calc-note">Select a plan to begin.</p>'
      : !values.dob || values.age === '' ? '<p class="calc-note">Enter a valid date of birth.</p>'
      : !values.term ? '<p class="calc-note">Enter the policy term for this plan.</p>' : frequencyResults();
    if (values.plan && record?.planningRules?.options?.length && !values.option)
      root.querySelector('#calc-output').innerHTML = '<p class="calc-note">Choose a death benefit option.</p>';
    if (errors.length) root.querySelector('#calc-output').innerHTML = '<ul class="calc-note">' + errors.map(e => '<li>' + escape(e) + '</li>').join('') + '</ul>';
  };
  function updateRules(setPay = false) {
    const { record, terms, payOptions, fullPay } = planRules();
    if (!values.term && terms.length === 1) {
      values.term = String(terms[0]);
      form.elements.namedItem('term').value = values.term;
      return updateRules(setPay);
    }
    form.querySelector('#calc-terms').innerHTML = terms.map(t => '<option value="' + t + '"></option>').join('');
    form.querySelector('#calc-pay-terms').innerHTML = payOptions.map(t => '<option value="' + t + '"></option>').join('');
    if (setPay) {
      values.pay = payOptions.length === 1 ? String(payOptions[0]) : '';
      form.elements.namedItem('pay').value = values.pay;
    }
    form.elements.namedItem('pay').readOnly = Boolean(fullPay);
    const explanation = form.querySelector('#calc-pay-explanation');
    explanation.hidden = !fullPay;
    explanation.textContent = fullPay ? 'For this plan, base premiums are payable throughout the policy term.' : '';
    const facts = record?.eligibilityFacts || [];
    const options = (record?.brochureProfile?.sections || []).filter(s => /rider benefits|options available/i.test(s.heading));
    form.elements.namedItem('pay').closest('label').hidden = values.paymentType === 'single' && Boolean(record?.planningRules?.options?.length);
    form.querySelector('#calc-plan-rules').innerHTML = planningControls(record) || (record ? '<div class="calc-rules"><strong>'
      + escape(record.category || 'LIC plan') + '</strong>'
        + (record.status !== 'Listed' ? '<p>This plan version is not currently listed.</p>' : '')
        + (record.brochureApplicability === 'historical' ? '<p>Historical brochure data. Confirm applicability with LIC.</p>' : '')
      + (facts.length ? '<details><summary>Policy eligibility and limits</summary><dl class="calc-lines">' + facts.map(f => '<div><dt>' + escape(f.label) + '</dt><dd>' + escape(f.value) + '</dd></div>').join('') + '</dl></details>' : '<p>Eligibility limits are unavailable for this version.</p>')
      + (record.eligibilitySource ? '<a href="' + escape(record.eligibilitySource) + '" target="_blank" rel="noopener noreferrer">View LIC eligibility source</a>' : '')
      + (options.length ? '<details><summary>Policy options and riders</summary>' + options.map(o => '<p>' + escape(o.excerpt) + ' <a href="' + escape(o.source) + '#page=' + o.page + '" target="_blank" rel="noopener noreferrer">LIC brochure</a></p>').join('') + '<p>Rider premiums require an applicable LIC rate.</p></details>' : '') + '</div>' : '');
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
    values.paymentType = 'limited'; values.option = ''; values.channel = 'offline'; values.waiver = '';
    values.selectedRiders = []; values.settlement = ''; values.settlementTerm = String(catalogPlan(values.plan)?.planningRules?.maturitySettlementTerms?.[0] || 5);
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
    if (name === 'riderChoice') {
      const riders = catalogPlan(values.plan)?.planningRules?.riders || [];
      const rider = riders.find(r => r.key === e.target.value);
      if (!rider) return;
      values.selectedRiders = values.selectedRiders.filter(k => k !== rider.key &&
        !(e.target.checked && rider.exclusiveGroup && riders.some(r => r.key === k && r.exclusiveGroup === rider.exclusiveGroup)));
      if (e.target.checked) values.selectedRiders.push(rider.key);
      updateRules(); update(); return;
    }
    const value = e.target.type === 'checkbox' ? (e.target.checked ? 'yes' : '') : e.target.value;
    if (!name || !(name in values) || values[name] === value) return;
    form.querySelector('#calc-status').textContent = '';
    if (['age','sum','term','frequency','pay'].includes(name)) {
      for (const k of ['base','rider','tax']) { values[k] = ''; form.elements.namedItem(k).value = ''; }
    }
    values[name] = value;
    if (['paymentType','channel'].includes(name)) { values.option = ''; values.waiver = ''; values.selectedRiders = []; values.pay = ''; }
    if (name === 'dob') values.age = ageFromDob(values.dob) === null ? '' : String(ageFromDob(values.dob));
    if (name === 'settlement') updateRules();
    if (['term','frequency','paymentType','channel'].includes(name)) updateRules(true);
    update();
  };
  form.addEventListener('input', onField);
  form.addEventListener('change', onField);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const status = form.querySelector('#calc-status');
    if (!values.plan) {
      const exactKey = resolveExactPlan(input.value);
      show();
      if (exactKey) {
        const index = matches.findIndex(m => m.key === exactKey);
        if (index >= 0) choose(index);
        else { matches = [{ key: exactKey }]; choose(0); }
      }
      else if (matches.length === 1) choose(0);
      else {
        status.textContent = 'Select a matching plan from the search results first.';
        input.focus(); return;
      }
    }
    update();
    const output = root.querySelector('#calc-output');
    status.textContent = output.querySelector('[data-premiums-available]') ? 'Published premium breakdown ready.'
      : 'No matching premium is available. Check the policy details and published examples.';
    output.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  root.querySelector('#calc-reset').addEventListener('click', () => {
    values = initial(); values.plan = ''; root.innerHTML = calculatorPage(); bindCalculator(root);
  });
  updateRules(!values.pay && Boolean(values.plan)); update();
}
