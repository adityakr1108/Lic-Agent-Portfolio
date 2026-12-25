import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePremium, calculatePremium, calculatorPage, selectCalculatorScheme, findPlans, ageFromDob, resolveExactPlan,
  validatePlanningInputs, planningPremium } from '../../public/calculator.js';
import { tablePremium } from '../../public/premium-tables.js';

test('brochure samples match only the published combinations', () => {
  assert.equal(samplePremium('714', 30, 25, 200000), 8497);
  assert.equal(samplePremium('715', 50, 25, 200000), 12397);
  assert.equal(samplePremium('736', 30, 21, 200000), 11701);
  assert.equal(samplePremium('733', 30, 25, 200000), 9222);
  assert.equal(samplePremium('733', 50, 25, 200000), null);
  assert.equal(samplePremium('715', 50, 35, 200000), null);
  assert.equal(samplePremium('714', 31, 25, 200000), null);
  assert.equal(samplePremium('714', 30, 25, 500000), null);
});

test('rate tables require an exact version, term, mode and applicable sum band', () => {
  const row = { uin: 'TEST-V1', age: 30, term: 25, pay: 16, frequency: 'yearly',
    sumMin: 200000, sumMax: 450000, sumStep: 10000, ratePerThousand: 40, fee: 10,
    source: 'https://example.com/test-schedule' };
  const inputs = { uin: 'TEST-V1', age: 30, term: 25, pay: 16, frequency: 'yearly', sum: 300000 };
  assert.equal(tablePremium([row], inputs).base, 12010);
  assert.equal(tablePremium([row], { ...inputs, uin: 'TEST-V2' }), null);
  assert.equal(tablePremium([row], { ...inputs, frequency: 'month' }), null);
  assert.equal(tablePremium([row], { ...inputs, sum: 300001 }), null);
  assert.equal(tablePremium([row, row], inputs), null);
});
test('calculates constant instalments and separates unknown tax', () => {
  assert.deepEqual(calculatePremium({ base: 1000, rider: 50, tax: 20, frequency: 'month', pay: 10 }),
    { beforeTax: 1050, instalment: 1070, payments: 120, total: 128400, monthlyBudget: 1070, taxIncluded: true });
  assert.equal(calculatePremium({ base: 8497, frequency: 'yearly', pay: 25 }).taxIncluded, false);
});
test('rejects invalid inputs', () => {
  for (const input of [{ base: -1 }, { base: NaN }, { rider: -1 }, { tax: -1 }, { pay: 1.5 }, { frequency: 'unknown' }]) {
    assert.equal(calculatePremium({ base: 100, frequency: 'yearly', pay: 10, ...input }), null);
  }
});
test('policy selection opens the simplified calculator with the exact catalog version', () => {
  const scheme = { id: '512N999V02', planNo: '999', name: 'Example plan', uin: '512N999V02', status: 'Listed' };
  assert.equal(selectCalculatorScheme(scheme), true);
  const html = calculatorPage([scheme]);
  assert.match(html, /Example plan/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /Date of birth/);
  assert.doesNotMatch(html, /Enter a verified quote|name="frequency"/);
  assert.match(html, /<button type="submit"[^>]*id="calc-submit">Calculate premium<\/button>/);
  assert.match(html, /id="calc-status"[^>]*role="status"/);
  assert.equal(selectCalculatorScheme(null), false);
});
test('date of birth calculates completed age and rejects invalid dates', () => {
  const today = new Date(2026, 11, 25, 12);
  assert.equal(ageFromDob('2003-12-26', today), 22);
  assert.equal(ageFromDob('2003-12-25', today), 23);
  assert.equal(ageFromDob('2003-02-30', today), null);
  assert.equal(ageFromDob('2030-01-01', today), null);
});

test('plan search matches prefixes, numbers, versions and minor typos', () => {
  const records = [
    { id: 'a', planNo: '715', name: 'New Jeevan Anand', uin: 'ABC', status: 'Listed' },
    { id: 'b', planNo: '999', name: 'Jeevan Tarang', uin: 'DEF', status: 'Listed' }
  ];
  assert.equal(findPlans('jeevan an', records)[0].key, 'catalog:a');
  assert.equal(findPlans('715', records)[0].key, 'catalog:a');
  assert.equal(findPlans('jeevan tac', records)[0].key, 'catalog:b');
  assert.equal(findPlans('DEF', records)[0].key, 'catalog:b');
  assert.deepEqual(findPlans('unmatched', records), []);
});

test('exact plan selection prefers a unique listed version and preserves ambiguity', () => {
  const records = [
    { id: 'old', planNo: '715', name: 'Jeevan Anand', uin: 'OLD', status: 'Withdrawn' },
    { id: 'new', planNo: '715', name: 'New Jeevan Anand', uin: 'NEW', status: 'Listed' },
    { id: 'other', planNo: '717', name: 'Other plan', status: 'Listed' }
  ];
  assert.equal(resolveExactPlan('715', records), 'catalog:new');
  assert.equal(resolveExactPlan('OLD', records), 'catalog:old');
  assert.deepEqual(findPlans('715', records).map(r => r.key), ['catalog:new', 'catalog:old']);
  assert.equal(resolveExactPlan('715', [...records, { id: 'another', planNo: '715', name: 'Another', status: 'Listed' }]), null);
  assert.equal(resolveExactPlan('71', records), null);
});

test('checks published eligibility and calculates only matching option samples', () => {
  const rules = { limits: { minAge: { value: 0, basis: '30 days completed' }, maxAge: { value: 13, unit: 'years' },
    minMaturityAge: { value: 18, unit: 'years' }, maxMaturityAge: { value: 25, unit: 'years' },
    minTerm: { limited: 10 }, maxTerm: { limited: 25 }, minSum: 200000,
    sumBands: [{ min: 200000, max: 2400000, step: 25000 }, { above: 2400000, step: 50000 }], payTerms: [5, 6, 7] },
    modes: [{ key: 'yearly', factor: 1 }, { key: 'month', factor: 0.0861 }] };
  const input = { age: 5, term: 20, pay: 5, sum: 500000, paymentType: 'limited', option: 'I', channel: 'offline' };
  assert.deepEqual(validatePlanningInputs(rules, input), []);
  assert.ok(validatePlanningInputs(rules, { ...input, age: 14, sum: 210000, pay: 4 }).length >= 3);
  const examples = [{ ...input, sumAssured: 500000, frequency: 'yearly', premium: 99625, source: 'source', page: 10 }];
  assert.equal(planningPremium(examples, rules, input, 'yearly').base, 99625);
  assert.equal(planningPremium(examples, rules, input, 'month').base, 8578);
  assert.equal(planningPremium(examples, rules, { ...input, option: 'II' }, 'yearly'), null);
  assert.equal(planningPremium(examples, rules, { ...input, sum: 525000 }, 'yearly'), null);
});

test('applies the highest applicable sum band and full-term paying rule', () => {
  const rules = { limits: { payTermEqualsPolicyTerm: true, minSum: 200000,
    sumBands: [{ min: 200000, max: 450000, step: 5000 }, { above: 450000, step: 50000 },
      { above: 900000, step: 100000 }] } };
  const input = { age: 30, term: 25, pay: 25, sum: 950000, paymentType: 'limited' };
  assert.equal(validatePlanningInputs(rules, input).length, 1);
  assert.equal(validatePlanningInputs(rules, { ...input, sum: 1000000 }).length, 0);
  assert.ok(validatePlanningInputs(rules, { ...input, sum: 1000000, pay: 20 }).length);
});
