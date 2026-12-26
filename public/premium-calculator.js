import { premiumPlanRules, validatePremiumInputs } from './premium-plan-rules.js';

const plans = [
  { code: '714', name: 'New Endowment Plan', slug: 'lic-new-endowment-714', minSum: 200000, termMin: 12, termMax: 35, riders: ['adbd', 'term', 'pwb'] },
  { code: '715', name: 'New Jeevan Anand', slug: 'lic-jeevan-anand-715', minSum: 200000, termMin: 15, termMax: 35, riders: ['adbd', 'term'] },
  { code: '720', name: 'New Money Back (20 Years)', slug: 'lic-new-moneyback-20-years-720', minSum: 200000, termOptions: [20], riders: ['adbd', 'term'] },
  { code: '721', name: 'New Money Back (25 Years)', slug: 'lic-new-moneyback-25-years-721', minSum: 200000, termOptions: [25], riders: ['adbd', 'term'] },
  { code: '733', name: 'Jeevan Lakshya', slug: 'lic-jeevan-lakshya-733', minSum: 200000, termMin: 13, termMax: 25, riders: ['adbd', 'term'] },
  { code: '736', name: 'Jeevan Labh', slug: 'lic-jeevan-labh-736', minSum: 200000, termOptions: [16, 21, 25], riders: ['adbd', 'term', 'pwb'] },
  { code: '745', name: 'Jeevan Umang', slug: 'lic-jeevan-umang-745', minSum: 200000, riders: ['adbd', 'term', 'pwb'] },
  { code: '883', name: 'Jeevan Utsav (Single Premium)', slug: 'lic-jeevan-utsav-single-premium-plan-883', minSum: 500000, riders: ['adbd', 'term'] }
];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
let selectedCode = '';
let inputValues = { age: '', sumAssured: '', term: '', calculatorPeriod: '', proposerAge: '', riderAdbd: false, riderTerm: false, riderPwb: false };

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
  const planDetails = [
    ['Sum assured', money(estimate.sumAssured)], ['Age', esc(estimate.age) + ' years'],
    ['Policy term', estimate.term ? esc(estimate.term) + ' years' : '—'],
    ['Premium-paying term', estimate.payTerm ? esc(estimate.payTerm) + ' years' : '—'],
    ['Guaranteed-addition period', estimate.calculatorPeriod ? esc(estimate.calculatorPeriod) + ' years' : '—'],
    ['Proposer age', estimate.proposerAge != null ? esc(estimate.proposerAge) + ' years' : 'Not supplied'],
    ['AD & DB Rider', estimate.ridersIncluded?.addb ? 'Yes' : 'No'],
    ['Term Rider', estimate.ridersIncluded?.term || estimate.isTermRider ? 'Yes' : 'No'],
    ['PWB Rider', estimate.ridersIncluded?.pwb ? 'Yes' : 'No'],
    ['Death sum assured', estimate.deathSumAssured != null ? money(estimate.deathSumAssured) : null]
  ].filter(([, value]) => value != null);
  const maturityDetails = [
    ['Total paid premium', estimate.totalPaidPremium], ['Basic sum assured', estimate.sumAssured],
    ['Bonus (approx)', estimate.bonusAmount], ['FAB (approx)', estimate.fabAmount],
    ['Guaranteed additions', estimate.guaranteedAddition], ['Yearly income', estimate.yearlyIncome],
    ['Total maturity (illustrated)', estimate.maturityAmount]
  ].filter(([, amount]) => amount != null);
  const tableRows = rows => rows.map(([label, value]) => '<tr><th scope="row">' + label + '</th><td>' + value + '</td></tr>').join('');
  let source = '';
  try {
    const url = new URL(estimate.source);
    if (url.protocol === 'https:' && url.hostname === 'www.licpremiumcalculator.in')
      source = '<a href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer">Open calculator source</a>';
  } catch { /* Never render an untrusted source URL. */ }
  return '<section class="panel premium-calc-result"><div class="premium-calc-result-head"><span class="category-tag">Third-party estimate · Plan ' + esc(estimate.planCode) + '</span><h2>Premium and benefit summary</h2>'
    + '<p>Provider: ' + esc(estimate.provider || 'Independent calculator') + ' · Calculated: ' + esc(estimate.calculatedAt || 'time not supplied') + '</p></div>'
    + '<h3>Plan details</h3><div class="premium-calc-table-wrap"><table class="premium-calc-table"><tbody>' + tableRows(planDetails) + '</tbody></table></div>'
    + '<h3>Premium details <span class="premium-calc-gst-tag">GST ' + (estimate.gstIncluded ? 'included' : 'not stated') + '</span></h3>'
    + '<div class="premium-calc-table-wrap"><table class="premium-calc-table premium-calc-premium-table"><thead><tr><th>Payment mode</th><th>Premium reported</th><th>GST</th><th>Total payable</th></tr></thead><tbody>'
    + modes.map(([label, amount]) => '<tr><th scope="row">' + label + '</th><td>' + money(amount) + '</td><td>' + (estimate.gstIncluded ? 'Included' : 'Not stated') + '</td><td><strong>' + money(amount) + '</strong></td></tr>').join('') + '</tbody></table></div>'
    + (maturityDetails.length ? '<h3>Maturity details</h3><div class="premium-calc-table-wrap"><table class="premium-calc-table"><tbody>' + tableRows(maturityDetails.map(([label, amount]) => [label, money(amount)])) + '</tbody></table></div>' : '')
    + (estimate.notices?.length ? '<div class="premium-calc-notices"><strong>Calculator notices</strong><ul>' + estimate.notices.map(note => '<li>' + esc(note) + '</li>').join('') + '</ul></div>' : '')
    + '<p class="calc-note">The calculator does not provide a separate GST amount, so the reported premium is shown as the payable total. Maturity bonus and FAB are approximate and not guaranteed. This is an independent illustrative estimate, not an LIC quote. Verify amounts, rider availability and eligibility with LIC. ' + source + '</p></section>';
}

function renderCalculator(root, result = '', error = '', busy = false) {
  const plan = plans.find(item => item.code === selectedCode);
  const rules = plan && premiumPlanRules[plan.code];
  const ageText = rules ? (rules.maxAgeByPeriod ? 'Entry age ' + rules.minAge + '–' + Object.entries(rules.maxAgeByPeriod).map(([period, max]) => max + ' years (PPT ' + period + ')').join(', ')
    : 'Entry age ' + rules.minAge + (rules.maxAge != null ? '–' + rules.maxAge : '+') + ' years') : '';
  const sumStepText = rules?.sumBands?.length ? rules.sumBands.map(band => '₹' + band.min.toLocaleString('en-IN') + (Number.isFinite(band.max) ? '–₹' + band.max.toLocaleString('en-IN') : '+') + ': ₹' + band.step.toLocaleString('en-IN') + ' steps').join('; ') : '';
  const planLimitText = plan ? ageText + ' · Minimum sum assured ₹' + rules.minSum.toLocaleString('en-IN')
    + (rules.terms ? ' · Terms ' + (rules.terms.allowed ? rules.terms.allowed.join(', ') : rules.terms.min + '–' + rules.terms.max) + ' years' : '')
    + (rules.periods ? ' · ' + (plan.code === '745' ? 'Premium-paying terms ' : 'Guaranteed-addition periods ') + rules.periods.join(', ') + ' years' : '') : '';
  const body = plan ? '<section class="panel premium-calc-form-panel"><button class="secondary premium-calc-back" type="button" data-calc-back>← All plan calculators</button>'
    + '<div class="premium-calc-selected"><span class="category-tag">Plan ' + plan.code + '</span><h2>' + plan.name + '</h2><p>Enter the customer’s details to request an estimate.</p></div>'
    + '<form id="premium-calc-form"><div class="premium-calc-fields">'
    + '<label>Entry age (years)<input name="age" type="number" min="' + rules.minAge + '" max="' + (rules.maxAge || 100) + '" step="1" value="' + esc(inputValues.age) + '" required></label>'
    + '<label>Basic sum assured (₹)<input name="sumAssured" type="number" min="' + plan.minSum + '" step="1" value="' + esc(inputValues.sumAssured) + '" required></label>'
    + (plan.code === '745' || plan.code === '883'
      ? '<label>' + (plan.code === '745' ? 'Premium-paying term (years)' : 'Guaranteed-addition period (years)') + '<select name="calculatorPeriod" required><option value="">Select period</option>'
        + (plan.code === '745' ? [15,20,25,30] : [7,8,9,10,11,12,13,14,15,16,17]).map(value => '<option value="' + value + '"' + (String(value) === inputValues.calculatorPeriod ? ' selected' : '') + '>' + value + ' years</option>').join('') + '</select></label>'
      : '<label>Policy term (years)' + (plan.termOptions
        ? '<select name="term" required><option value="">Select term</option>' + plan.termOptions.map(value => '<option value="' + value + '"' + (String(value) === inputValues.term ? ' selected' : '') + '>' + value + ' years</option>').join('') + '</select>'
        : '<input name="term" type="number" min="' + (plan.termMin || 1) + '" max="' + (plan.termMax || 100) + '" step="1" value="' + esc(inputValues.term) + '" required>')
        + (plan.termMin ? '<small>Plan ' + plan.code + ' accepts terms from ' + plan.termMin + ' to ' + plan.termMax + ' years.</small>' : '') + '</label>')
    + (plan.riders.includes('pwb') ? '<label class="premium-calc-proposer-age">Proposer age (required for PWB)<input name="proposerAge" type="number" min="18" max="100" step="1" value="' + esc(inputValues.proposerAge) + '"></label>' : '')
    + '</div><p class="premium-calc-limits">' + esc(planLimitText) + (rules.maxMaturityAge ? ' · Maturity age up to ' + rules.maxMaturityAge : '') + (plan.code === '745' ? ' · Sum assured increments: ' + esc(sumStepText) : (plan.code === '733' || plan.code === '736' || plan.code === '883' ? ' · Sum assured increments: ' + esc(sumStepText) : '')) + ' · Values are independent-calculator guidance; LIC confirms final eligibility.</p><fieldset class="premium-calc-riders"><legend>Optional riders</legend>'
    + [['adbd','riderAdbd','AD & DB Rider'],['term','riderTerm','Term Rider'],['pwb','riderPwb','PWB Rider']].map(([key, field, label]) => '<label class="premium-calc-rider-option' + (plan.riders.includes(key) ? '' : ' is-unavailable') + '"><input type="checkbox" name="' + field + '" ' + (inputValues[field] ? 'checked' : '') + (plan.riders.includes(key) ? '' : ' disabled') + '> ' + label + (plan.riders.includes(key) ? '' : ' <small>Not offered for this plan</small>') + '</label>').join('') + '</fieldset>'
    + '<button class="primary" type="submit" ' + (busy ? 'disabled' : '') + '>' + (busy ? 'Calculating…' : 'Calculate premium') + '</button>'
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
    if (open) { selectedCode = open.dataset.calcOpen; inputValues = { age: '', sumAssured: '', term: '', calculatorPeriod: '', proposerAge: '', riderAdbd: false, riderTerm: false, riderPwb: false }; result = ''; error = ''; paint(); return; }
    if (event.target.closest('[data-calc-back]')) { selectedCode = ''; inputValues = { age: '', sumAssured: '', term: '', calculatorPeriod: '', proposerAge: '', riderAdbd: false, riderTerm: false, riderPwb: false }; result = ''; error = ''; paint(); }
  });
  mount.addEventListener('submit', async event => {
    if (event.target.id !== 'premium-calc-form') return;
    event.preventDefault();
    const form = event.target;
    if (!form.reportValidity()) return;
    inputValues = Object.fromEntries(new FormData(form));
    inputValues.riderAdbd = Boolean(inputValues.riderAdbd);
    inputValues.riderTerm = Boolean(inputValues.riderTerm);
    inputValues.riderPwb = Boolean(inputValues.riderPwb);
    const body = { age: inputValues.age, sumAssured: inputValues.sumAssured, term: inputValues.term, calculatorPeriod: inputValues.calculatorPeriod,
      proposerAge: inputValues.proposerAge, planCode: selectedCode, riders: { adbd: inputValues.riderAdbd, term: inputValues.riderTerm, pwb: inputValues.riderPwb } };
    for (const key of ['age', 'sumAssured', 'term', 'calculatorPeriod', 'proposerAge'])
      body[key] = body[key] === undefined || body[key] === '' ? null : Number(body[key]);
    const validationError = validatePremiumInputs({ ...body, riders: body.riders });
    if (validationError) { error = validationError; paint(); return; }
    busy = true; result = ''; error = ''; paint();
    try {
      const response = await api('/api/premium-calculator/estimate', body);
      result = estimateHtml(response.estimate);
    } catch (err) { error = err.message || 'The estimate could not be calculated.'; }
    finally { busy = false; paint(); }
  });
}
