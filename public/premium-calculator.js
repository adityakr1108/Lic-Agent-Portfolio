const plans = [
  { code: '714', name: 'New Endowment Plan', slug: 'lic-new-endowment-714', minSum: 125000 },
  { code: '715', name: 'New Jeevan Anand', slug: 'lic-jeevan-anand-715', minSum: 200000 },
  { code: '720', name: 'New Money Back (20 Years)', slug: 'lic-new-moneyback-20-years-720', minSum: 100000 },
  { code: '721', name: 'New Money Back (25 Years)', slug: 'lic-new-moneyback-25-years-721', minSum: 200000 },
  { code: '733', name: 'Jeevan Lakshya', slug: 'lic-jeevan-lakshya-733', minSum: 200000 },
  { code: '736', name: 'Jeevan Labh', slug: 'lic-jeevan-labh-736', minSum: 200000 },
  { code: '745', name: 'Jeevan Umang', slug: 'lic-jeevan-umang-745', minSum: 200000 },
  { code: '883', name: 'Jeevan Utsav (Single Premium)', slug: 'lic-jeevan-utsav-single-premium-plan-883', minSum: 500000 }
];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
let selectedCode = '';
let inputValues = { age: '', sumAssured: '', term: '', calculatorPeriod: '' };

export function selectCalculatorScheme(scheme) {
  const code = String(scheme?.planNo || '').replace(/\D/g, '');
  if (!plans.some(plan => plan.code === code)) return false;
  selectedCode = code;
  return true;
}

function estimateHtml(estimate) {
  const modes = [
    ['Yearly', estimate.yearlyPremium], ['Half-yearly', estimate.halfYearlyPremium],
    ['Quarterly', estimate.quarterlyPremium], ['Monthly', estimate.monthlyPremium],
    ['Single payment', estimate.singlePremium]
  ].filter(([, amount]) => amount != null);
  const details = [
    ['Total premiums paid', estimate.totalPaidPremium], ['Death sum assured', estimate.deathSumAssured],
    ['Illustrated maturity · not guaranteed', estimate.maturityAmount], ['Illustrated bonus · not guaranteed', estimate.bonusAmount],
    ['Illustrated FAB · not guaranteed', estimate.fabAmount], ['Calculator-reported guaranteed additions', estimate.guaranteedAddition],
    ['Calculator-reported yearly income', estimate.yearlyIncome]
  ].filter(([, amount]) => amount != null);
  let source = '';
  try {
    const url = new URL(estimate.source);
    if (url.protocol === 'https:' && url.hostname === 'www.licpremiumcalculator.in')
      source = '<a href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer">Open calculator source</a>';
  } catch { /* Never render an untrusted source URL. */ }
  return '<section class="panel premium-calc-result"><div class="premium-calc-result-head"><span class="category-tag">Third-party estimate</span><h2>Plan ' + esc(estimate.planCode) + '</h2>'
    + '<p>Age ' + esc(estimate.age) + ' · Sum assured ' + money(estimate.sumAssured)
    + (estimate.term ? ' · Policy term ' + esc(estimate.term) + ' years' : '')
    + (estimate.payTerm ? ' · Premium-paying term ' + esc(estimate.payTerm) + ' years' : '')
    + (estimate.calculatorPeriod ? ' · Guaranteed-addition period ' + esc(estimate.calculatorPeriod) + ' years' : '') + '</p></div>'
    + '<h3>Premium by payment mode</h3><div class="premium-calc-modes">' + modes.map(([label, amount]) => '<article><span>' + label + '</span><strong>' + money(amount) + '</strong></article>').join('') + '</div>'
    + (details.length ? '<h3>Benefits shown by the calculator</h3><dl class="calc-lines">' + details.map(([label, amount]) => '<div><dt>' + label + '</dt><dd>' + money(amount) + '</dd></div>').join('') + '</dl>' : '')
    + (estimate.notices?.length ? '<div class="premium-calc-notices"><strong>Calculator notices</strong><ul>' + estimate.notices.map(note => '<li>' + esc(note) + '</li>').join('') + '</ul></div>' : '')
    + '<p class="calc-note">' + (estimate.ridersIncluded && Object.values(estimate.ridersIncluded).some(Boolean) ? 'Some riders are included; check the notices and source. ' : 'Optional riders are excluded. ')
    + 'GST ' + (estimate.gstIncluded ? 'included' : 'not stated') + '. This is an independent illustrative estimate, not an LIC quote. Verify amounts and eligibility with LIC. ' + source + '</p></section>';
}

function renderCalculator(root, result = '', error = '', busy = false) {
  const plan = plans.find(item => item.code === selectedCode);
  const body = plan ? '<section class="panel premium-calc-form-panel"><button class="secondary premium-calc-back" type="button" data-calc-back>← All plan calculators</button>'
    + '<div class="premium-calc-selected"><span class="category-tag">Plan ' + plan.code + '</span><h2>' + plan.name + '</h2><p>Enter the customer’s details to request an estimate.</p></div>'
    + '<form id="premium-calc-form"><div class="premium-calc-fields">'
    + '<label>Entry age (years)<input name="age" type="number" min="0" max="100" step="1" value="' + esc(inputValues.age) + '" required></label>'
    + '<label>Basic sum assured (₹)<input name="sumAssured" type="number" min="' + plan.minSum + '" max="1000000000" step="1" value="' + esc(inputValues.sumAssured) + '" required></label>'
    + (plan.code === '745' || plan.code === '883'
      ? '<label>' + (plan.code === '745' ? 'Premium-paying term (years)' : 'Guaranteed-addition period (years)') + '<select name="calculatorPeriod" required><option value="">Select period</option>'
        + (plan.code === '745' ? [15,20,25,30] : [7,8,9,10,11,12,13,14,15,16,17]).map(value => '<option value="' + value + '"' + (String(value) === inputValues.calculatorPeriod ? ' selected' : '') + '>' + value + ' years</option>').join('') + '</select></label>'
      : '<label>Policy term (years)<input name="term" type="number" min="1" max="100" step="1" value="' + esc(inputValues.term) + '" required></label>')
    + '</div><button class="primary" type="submit" ' + (busy ? 'disabled' : '') + '>' + (busy ? 'Calculating…' : 'Calculate premium') + '</button>'
    + (error ? '<p class="advisor-error" role="alert">' + esc(error) + ' <a href="https://www.licpremiumcalculator.in/' + plan.slug + '" target="_blank" rel="noopener noreferrer">Open this calculator directly</a></p>' : '') + '</form></section>'
    + '<div class="premium-calc-result-slot" aria-live="polite">' + (result || '<section class="panel premium-calc-placeholder"><span class="advisor-result-mark">₹</span><h2>Your estimate will appear here</h2><p>Payment modes and calculator-reported benefits appear after a successful calculation.</p></section>') + '</div>'
    : '<section class="premium-calc-intro"><span class="category-tag">Eight available calculators</span><h2>Choose a LIC plan</h2><p>Select one of the plans supported by the independent calculator. Each option opens a form with inputs for that plan.</p></section>'
      + '<div class="premium-calc-plan-grid">' + plans.map(planItem => '<button type="button" class="premium-calc-plan-card" data-calc-open="' + planItem.code + '"><span class="premium-calc-icon">' + (planItem.code === '883' ? '₹' : '✦') + '</span><strong>' + planItem.name + '</strong><span>Plan ' + planItem.code + (planItem.code === '883' ? ' · Single payment' : '') + '</span><small>Enter details and calculate</small></button>').join('') + '</div>';
  root.innerHTML = '<div class="page-heading"><div><h1>Premium calculator</h1><p class="subtitle">Calculate an estimate for one of the eight supported LIC plans.</p></div></div>'
    + '<div class="premium-calc-page">' + body + '<p class="calc-disclaimer">Premiums and benefits come from an independent third-party calculator and are illustrative, not LIC quotes. Verify the final quote, eligibility, riders and policy terms with LIC.</p></div>';
}

export function calculatorPage() {
  return '<div id="premium-calculator-root"></div>';
}

export function bindCalculator(root, api) {
  const mount = root.querySelector('#premium-calculator-root');
  if (!mount) return;
  let result = '', error = '', busy = false;
  const paint = () => renderCalculator(mount, result, error, busy);
  paint();
  mount.addEventListener('click', event => {
    const open = event.target.closest('[data-calc-open]');
    if (open) { selectedCode = open.dataset.calcOpen; inputValues = { age: '', sumAssured: '', term: '', calculatorPeriod: '' }; result = ''; error = ''; paint(); return; }
    if (event.target.closest('[data-calc-back]')) { selectedCode = ''; inputValues = { age: '', sumAssured: '', term: '', calculatorPeriod: '' }; result = ''; error = ''; paint(); }
  });
  mount.addEventListener('submit', async event => {
    if (event.target.id !== 'premium-calc-form') return;
    event.preventDefault();
    const form = event.target;
    if (!form.reportValidity()) return;
    inputValues = Object.fromEntries(new FormData(form));
    const body = { ...inputValues, planCode: selectedCode };
    for (const key of ['age', 'sumAssured', 'term', 'calculatorPeriod'])
      body[key] = body[key] === undefined || body[key] === '' ? null : Number(body[key]);
    busy = true; result = ''; error = ''; paint();
    try {
      const response = await api('/api/premium-calculator/estimate', body);
      result = estimateHtml(response.estimate);
    } catch (err) { error = err.message || 'The estimate could not be calculated.'; }
    finally { busy = false; paint(); }
  });
}
