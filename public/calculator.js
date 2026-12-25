const plans = {
  '714': {
    name: 'New Endowment', terms: [15, 25, 35],
    rates: { 20: [14543, 8369, 5949], 30: [14592, 8497, 6213], 40: [14847, 8987, 6958] },
    source: 'https://licindia.in/documents/20121/1319704/LIC%27s%2BNEW%2BENDOWMENT%2BPLAN%2B714.pdf/77f3167c-ae64-a1ea-d348-1c66f4455aed?t=1760357386313#page=11'
  },
  '715': {
    name: 'New Jeevan Anand', terms: [15, 25, 35],
    rates: { 20: [16229, 9339, 6517], 30: [16885, 9810, 6968], 40: [18012, 10711, 7918], 50: [19914, 12397, null] },
    source: 'https://licindia.in/documents/d/guest/lics-new-jeevan-anand-sales-brochure-eng_11072025-2?download=true#page=9'
  },
  '736': {
    name: 'Jeevan Labh', terms: [16, 21, 25], payTerms: [10, 15, 16],
    rates: { 20: [17718, 11623, 9908], 30: [17767, 11701, 10025], 40: [18012, 12054, 10476], 50: [18855, 13083, 11682] },
    source: 'https://licindia.in/documents/20121/1240315/LIC_Jeevan%2Blabh_Sales%2BBrochure_4%2Binch%2Bx%2B9%2Binch_Eng%2B%283%29.pdf/946f96e2-a568-a059-ca72-2c79256a64a9?t=1729142806925&version=1.0#page=6'
  }
};
const frequencies = { yearly: ['Yearly', 1], half: ['Half-yearly', 2], quarter: ['Quarterly', 4], month: ['Monthly', 12] };
const initial = () => ({ source: 'quote', plan: '', age: '30', term: '25', pay: '25', sum: '200000',
  customPlan: '', frequency: 'yearly', basis: 'premium', base: '', rider: '', tax: '', scale: false });
let values = initial();
let catalogPlans = [];
let notice = '';
const catalogKey = r => 'catalog:' + r.id;
const catalogPlan = key => catalogPlans.find(r => catalogKey(r) === key);
function quoteOptions() {
  const options = catalogPlans.map(r => [catalogKey(r),
    [r.planNo, r.name, r.uin, r.status === 'Withdrawn' ? 'Withdrawn' : ''].filter(Boolean).join(' · ')]);
  for (const [n, p] of Object.entries(plans)) {
    if (values.plan === n || !catalogPlans.some(r => String(r.planNo) === n)) options.push([n, n + ' · ' + p.name + ' (sample plan)']);
  }
  return [['', 'Select a policy plan'], ...options, ['other', 'Other plan']];
}
export function selectCalculatorScheme(scheme) {
  if (!scheme?.id) return false;
  notice = '';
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
function input(name, label, type = 'number', extra = '', hint = '') {
  return `<label class="calc-field"><span>${label}</span><input name="${name}" type="${type}" value="${escape(values[name])}" ${extra}>${hint ? `<small>${hint}</small>` : ''}</label>`;
}
function select(name, label, options) {
  return `<label class="calc-field"><span>${label}</span><select name="${name}">${options.map(([v, text]) =>
    `<option value="${escape(v)}" ${values[name] === v ? 'selected' : ''}>${escape(text)}</option>`).join('')}</select></label>`;
}
export function calculatorPage(records) {
  if (Array.isArray(records)) catalogPlans = records.filter(r => r.id && r.name)
    .slice().sort((a, b) => Number(a.status === 'Withdrawn') - Number(b.status === 'Withdrawn')
      || String(a.name).localeCompare(String(b.name)));
  if (values.source === 'quote' && values.plan.startsWith('catalog:') && !catalogPlan(values.plan)) {
    values.plan = 'other'; values.customPlan = '';
  }
  if (values.source === 'quote' && !values.plan && catalogPlans.length) {
    const first = catalogPlans.find(r => r.status === 'Listed') || catalogPlans[0];
    values.plan = catalogKey(first);
  }
  const sample = values.source === 'sample';
  const plan = plans[values.plan];
  return `<div class="page-heading"><div><h1>Premium calculator</h1><p class="subtitle">Explore LIC illustrative premiums or calculate from a verified quote.</p></div></div>
    <p class="calc-note">Fund NAV is the price per unit of a unit-linked fund. It does not determine the insurance premium. <button type="button" class="text-button" data-page="fundnav">View Fund NAV</button></p>
    ${notice ? `<p class="catalog-warning">${escape(notice)}</p>` : ''}
    ${!sample ? `<p class="calc-note">${catalogPlans.length ? catalogPlans.length.toLocaleString('en-IN') + ' catalog versions available. Enter a verified quote for the selected plan.' : 'The LIC catalog is not available yet. The scheduled catalog import will populate this list.'}</p>` : ''}
    <div class="calc-layout"><section class="panel calc-panel"><div class="calc-section-title"><span class="calc-step">01</span><div><h2>Policy details</h2><p>Choose the source and enter the policy terms.</p></div></div>
    <form id="premium-calculator" autocomplete="off">
      <div class="calc-grid">
        ${select('source', 'Calculation source', [['sample','LIC brochure sample'], ['quote','Enter verified quote']])}
        ${!sample ? '<label class="calc-field"><span>Find a plan</span><input id="calc-plan-search" type="search" placeholder="Search name, number or UIN"></label>' : ''}
        ${select('plan', 'Plan', sample ? Object.entries(plans).map(([n,p]) => [n, `${n} · ${p.name}`]) : quoteOptions())}
        ${!sample && values.plan === 'other' ? input('customPlan','Plan name','text','maxlength="100"') : ''}
        ${input('age','Entry age','number','min="0" max="120" step="1"')}
        ${input('sum','Basic sum assured (₹)','number','min="1" step="1"')}
        ${input('term','Policy term (years)','number','min="1" max="100" step="1"')}
        ${sample ? `<div class="calc-field"><span>Sample premium paying term</span><strong id="calc-pay-display">—</strong><small>Determined by the brochure sample.</small></div>`
          : input('pay','Premium paying term (years)','number','min="1" max="100" step="1"')}
      </div>
      ${sample ? `<p class="calc-note">Samples cover standard lives with ₹2 lakh sum assured and yearly premiums only. Available ages are ${Object.keys(plan.rates).join(', ')} and terms are ${plan.terms.join(', ')} years, where listed in the brochure. <a href="${plan.source}" target="_blank" rel="noopener noreferrer">View LIC brochure</a></p>
      <label class="calc-check"><input type="checkbox" name="scale" ${values.scale ? 'checked' : ''}> Allow proportional estimate for sums above ₹2 lakh</label>`
      : `<div class="calc-divider"></div><div class="calc-section-title"><span class="calc-step">02</span><div><h2>Quoted premium</h2><p>Enter amounts for the selected payment frequency.</p></div></div>
      <div class="calc-grid">
        ${select('frequency','Payment frequency',Object.entries(frequencies).map(([k,v]) => [k,v[0]]))}
        ${select('basis','Quote format',[['premium','Base premium per instalment'],['rate','Effective rate per ₹1,000']])}
        ${input('base',values.basis === 'rate' ? 'Rate per ₹1,000 (₹)' : 'Base premium per instalment (₹)','number','min="0.01" step="0.01"')}
        ${input('rider','Rider premium per instalment (₹)','number','min="0" step="0.01"','Optional, from your quote.')}
        ${input('tax','Tax per instalment (₹)','number','min="0" step="0.01"','Leave blank if unknown.')}
      </div><p class="calc-note">Use the rate or premium applicable to this exact age, term, sum assured and payment mode, after any rebates. Include tax only when confirmed. A quote is needed for plans without published sample rates.</p>`}
      <button type="button" class="secondary" id="calc-reset">Reset calculator</button>
    </form></section>
    <section class="panel calc-panel calc-result" aria-live="polite"><div class="calc-section-title"><span class="calc-step">03</span><div><h2>Premium breakdown</h2><p>Illustrative payment summary</p></div></div><div id="calc-output"></div></section></div>
    <p class="calc-disclaimer">Figures are for planning. LIC determines the final premium, eligibility, rider charges and applicable taxes. Brochure samples may refer to an earlier product version.</p>`;
}
function resultMarkup() {
  const age = Number(values.age), term = Number(values.term), sum = Number(values.sum);
  if (values.age === '' || !Number.isInteger(age) || age < 0 || age > 120 || !whole(term) || term > 100 || !positive(sum))
    return '<p class="calc-note">Enter a valid age, policy term and sum assured.</p>';
  let base, pay, rider = 0, tax = null, frequency = 'yearly', scaled = false;
  if (values.source === 'sample') {
    base = samplePremium(values.plan, age, term, sum);
    const p = plans[values.plan];
    if (!p) return '<p class="calc-note">Choose a supported brochure plan.</p>';
    if (!base && values.scale && sum > 200000) {
      const sample = samplePremium(values.plan, age, term, 200000);
      if (sample) { base = round(sample * sum / 200000); scaled = true; }
    }
    pay = p.payTerms ? p.payTerms[p.terms.indexOf(term)] : term;
    if (!base) return '<p class="calc-note">No published sample matches these details. Choose a sample combination or switch to Enter verified quote.</p>';
  } else {
    if (!values.plan) return '<p class="calc-note">Select a plan to continue.</p>';
    pay = Number(values.pay); frequency = values.frequency;
    if (!whole(pay) || pay > term) return '<p class="calc-note">Enter a premium paying term no longer than the policy term.</p>';
    if (values.plan === 'other' && !values.customPlan.trim()) return '<p class="calc-note">Enter the plan name from your quote.</p>';
    if (!positive(Number(values.base))) return '<p class="calc-note">Enter the base premium or effective rate from your quote.</p>';
    base = values.basis === 'rate' ? round(sum / 1000 * Number(values.base)) : Number(values.base);
    rider = Number(values.rider || 0); tax = values.tax === '' ? null : Number(values.tax);
  }
  const result = calculatePremium({ base, rider, tax, frequency, pay });
  if (!result) return '<p class="calc-note">Check the premium, rider and tax amounts.</p>';
  const label = frequencies[frequency][0];
  const lines = [['Base premium', rupees(base)], ['Rider premium', rupees(rider)],
    ['Tax', result.taxIncluded ? rupees(tax) : 'Not included'], ['Payment frequency', label],
    ['Premium paying term', pay + ' years'], ['Number of payments', result.payments.toLocaleString('en-IN')]];
  return `<div class="calc-total"><span>${label} instalment</span><strong>${rupees(result.instalment)}</strong><small>${result.taxIncluded ? 'Includes entered tax' : 'Excludes tax'}</small></div>
    <dl class="calc-lines">${lines.map(([k,v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <div class="calc-summary"><span>Total scheduled premiums</span><strong>${rupees(result.total)}</strong></div>
    ${frequency !== 'yearly' ? `<p class="calc-note">Monthly budget equivalent · ${rupees(result.monthlyBudget)}. This is a budgeting average.</p>` : ''}
    <p class="calc-note">${scaled ? 'Proportional estimate from the ₹2 lakh sample. Actual premiums may differ due to rebates, limits and underwriting. Taxes and riders are excluded.' : values.source === 'sample' ? 'LIC brochure sample for standard lives. Taxes and riders are excluded.' : 'Assumes the entered instalment stays constant throughout the paying term.'}</p>`;
}
export function bindCalculator(root) {
  const form = root.querySelector('#premium-calculator');
  if (!form) return;
  const update = () => {
    const p = plans[values.plan];
    const display = root.querySelector('#calc-pay-display');
    if (display) {
      const term = Number(values.term);
      const pay = p?.payTerms ? p.payTerms[p.terms.indexOf(term)] : term;
      display.textContent = whole(pay) ? pay + ' years' : '—';
    }
    root.querySelector('#calc-output').innerHTML = resultMarkup();
  };
  const redraw = () => {
    root.innerHTML = calculatorPage();
    bindCalculator(root);
  };
  form.querySelector('#calc-plan-search')?.addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    const select = form.elements.namedItem('plan');
    for (const option of select.options) {
      option.hidden = Boolean(q && option.value !== 'other' && !option.textContent.toLowerCase().includes(q));
    }
  });
  form.addEventListener('input', e => {
    const name = e.target.name;
    if (name && values[name] !== e.target.value && values.source === 'quote'
        && ['plan','age','term','pay','sum','frequency','basis','customPlan'].includes(name)) {
      values.base = ''; values.rider = ''; values.tax = '';
      for (const key of ['base','rider','tax']) {
        const field = form.elements.namedItem(key);
        if (field) field.value = '';
      }
    }
    if (name) values[name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    update();
  });
  form.addEventListener('change', e => {
    const name = e.target.name;
    if (!name) return;
    values[name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (['source','plan','basis'].includes(name)) {
      if (name === 'source' && values.source === 'sample' && !plans[values.plan]) {
        const number = String(catalogPlan(values.plan)?.planNo || '');
        values.plan = plans[number] ? number : '714';
      }
      notice = '';
      if (name === 'source' && values.source === 'quote') {
        const number = values.plan, matches = catalogPlans.filter(r => String(r.planNo) === number && r.status === 'Listed');
        const p = plans[number], i = p?.terms.indexOf(Number(values.term));
        if (matches.length === 1) values.plan = catalogKey(matches[0]);
        values.pay = String(p?.payTerms?.[i] || Number(values.term) || 25);
      }
      if ((name === 'plan' || name === 'source') && values.source === 'sample') {
        values.term = values.plan === '736' ? '21' : '25';
        values.sum = '200000';
      }
      redraw();
    } else update();
  });
  form.addEventListener('submit', e => e.preventDefault());
  root.querySelector('#calc-reset').addEventListener('click', () => { values = initial(); notice = ''; redraw(); });
  update();
}
