import test from 'node:test';
import assert from 'node:assert/strict';
import { extractProviderRiderInputs, premiumPlanRules, providerRiderFieldMatches, validatePremiumInputs } from '../../public/premium-plan-rules.js';
import { premiumPlanDetails } from '../../public/premium-calculator.js';

const validInput = (planCode, overrides = {}) => ({
  planCode, age: 30, sumAssured: 500000, term: null, calculatorPeriod: null, proposerAge: null,
  riders: { adbd: false, term: false, pwb: false }, ...overrides
});

test('all eight premium calculator plans have explicit boundaries and rider support', () => {
  assert.deepEqual(Object.keys(premiumPlanRules).sort(), ['714', '715', '720', '721', '733', '736', '745', '883']);
  for (const rule of Object.values(premiumPlanRules)) {
    assert.ok(Number.isInteger(rule.minAge));
    assert.ok(Number.isInteger(rule.minSum) && rule.minSum > 0);
    assert.ok(Array.isArray(rule.riders));
    assert.ok(rule.sumBands.length > 0);
  }
});

test('validates age, term and maturity boundaries for fixed and ranged terms', () => {
  assert.equal(validatePremiumInputs(validInput('714', { age: 8, term: 12 })), null);
  assert.match(validatePremiumInputs(validInput('714', { age: 7, term: 12 })), /entry ages from 8/);
  assert.match(validatePremiumInputs(validInput('714', { age: 55, term: 21 })), /age at maturity to be 75/);
  assert.equal(validatePremiumInputs(validInput('715', { age: 50, term: 25 })), null);
  assert.match(validatePremiumInputs(validInput('715', { age: 51, term: 25 })), /entry ages/);
  assert.equal(validatePremiumInputs(validInput('720', { age: 13, term: 20 })), null);
  assert.match(validatePremiumInputs(validInput('720', { age: 12, term: 20 })), /entry ages/);
  assert.equal(validatePremiumInputs(validInput('721', { age: 45, term: 25 })), null);
  assert.match(validatePremiumInputs(validInput('721', { age: 46, term: 25 })), /entry ages/);
  assert.equal(validatePremiumInputs(validInput('733', { age: 40, term: 25 })), null);
  assert.match(validatePremiumInputs(validInput('733', { age: 40, term: 26 })), /13 to 25 years/);
  assert.match(validatePremiumInputs(validInput('733', { age: 50, term: 25 })), /age at maturity to be 65/);
  assert.equal(validatePremiumInputs(validInput('736', { age: 59, term: 16 })), null);
  assert.match(validatePremiumInputs(validInput('736', { age: 60, term: 16 })), /59 years or younger/);
  assert.equal(validatePremiumInputs(validInput('745', { age: 55, calculatorPeriod: 15 })), null);
  assert.match(validatePremiumInputs(validInput('745', { age: 56, calculatorPeriod: 15 })), /entry ages/);
  assert.equal(validatePremiumInputs(validInput('745', { age: 40, calculatorPeriod: 30 })), null);
  assert.match(validatePremiumInputs(validInput('745', { age: 41, calculatorPeriod: 30 })), /entry ages/);
  assert.equal(validatePremiumInputs(validInput('883', { age: 65, calculatorPeriod: 7, sumAssured: 500000 })), null);
  assert.match(validatePremiumInputs(validInput('883', { age: 66, calculatorPeriod: 7, sumAssured: 500000 })), /entry ages/);
});

test('validates period, proposer and sum assured increments', () => {
  assert.equal(validatePremiumInputs(validInput('745', { age: 30, calculatorPeriod: 20, sumAssured: 500000 })), null);
  assert.match(validatePremiumInputs(validInput('745', { age: 30, calculatorPeriod: 20, sumAssured: 510000 })), /increments/);
  assert.match(validatePremiumInputs(validInput('745', { age: 2, calculatorPeriod: 15 })), /age at the end/);
  assert.match(validatePremiumInputs(validInput('883', { age: 30, calculatorPeriod: 18, sumAssured: 500000 })), /periods of/);
  assert.match(validatePremiumInputs(validInput('883', { age: 30, calculatorPeriod: 10, sumAssured: 510000 })), /increments/);
  assert.match(validatePremiumInputs(validInput('714', { age: 30, term: 20, sumAssured: 199999 })), /at least ₹2,00,000/);
  assert.match(validatePremiumInputs(validInput('714', { age: 30, term: 20, riders: { adbd: false, term: false, pwb: true } })), /proposer age/);
  assert.match(validatePremiumInputs(validInput('715', { age: 30, term: 20, riders: { adbd: false, term: false, pwb: true } })), /not offered/);
});

test('recognizes canonical provider rider field names including Plan 714 adbd', () => {
  assert.equal(providerRiderFieldMatches('adbd', 'adbd'), true);
  assert.equal(providerRiderFieldMatches('adbd', 'accident_benefit', 'Accidental death and disability'), true);
  assert.equal(providerRiderFieldMatches('term', 'term_rider'), true);
  assert.equal(providerRiderFieldMatches('term', 'termrider', 'Term Rider', 'termrider'), true);
  assert.equal(providerRiderFieldMatches('term', 'rider_term_option'), true);
  assert.equal(providerRiderFieldMatches('term', '', 'Term Rider'), true);
  assert.equal(providerRiderFieldMatches('term', 'option2', 'Term Rider'), true);
  assert.equal(providerRiderFieldMatches('pwb', 'premium_waiver'), true);
  assert.equal(providerRiderFieldMatches('adbd', 'age', 'Entry age'), false);
});

test('matches the actual provider checkbox names for every plan and supported rider', () => {
  const providerRiders = {
    '714': ['adbd', 'termrider', 'pwb'], '715': ['adbd', 'termrider'],
    '720': ['adbd', 'termrider'], '721': ['adbd', 'termrider'],
    '733': ['adbd', 'termrider'], '736': ['adbd', 'termrider', 'pwb'],
    '745': ['adbd', 'termrider', 'pwb'], '883': ['adbd', 'termrider']
  };
  const riderKey = { adbd: 'adbd', termrider: 'term', pwb: 'pwb' };
  for (const [plan, names] of Object.entries(providerRiders)) {
    assert.deepEqual(names.map(name => providerRiderFieldMatches(riderKey[name], name, name, name)), names.map(() => true), 'Plan ' + plan);
  }
});

test('extracts provider checkbox name, id, value and label despite attribute order', () => {
  const html = '<input class="form-check-input" type="checkbox" name="adbd" value="1" id="adbd">'
    + '<label class="form-check-label" for="adbd">AD &amp; DB Rider</label>'
    + '<label><input value="1" id="termrider" name="termrider" type="checkbox">Term Rider</label>'
    + '<input type=checkbox name=pwb id=pwb value=1><label for=pwb>PWB Rider</label>';
  const fields = extractProviderRiderInputs(html);
  assert.deepEqual(fields.map(({ name, id, value, label }) => ({ name, id, value, label: label.trim() })), [
    { name: 'adbd', id: 'adbd', value: '1', label: 'AD & DB Rider' },
    { name: 'termrider', id: 'termrider', value: '1', label: 'Term Rider' },
    { name: 'pwb', id: 'pwb', value: '1', label: 'PWB Rider' }
  ]);
});

test('premium result plan details mirror provider fields and omit absent or duplicate details', () => {
  const rows = premiumPlanDetails({ sumAssured: 500000, age: 25, term: 25, payTerm: 25, calculatorPeriod: null,
    proposerAge: 18, deathSumAssured: 500000,
    ridersIncluded: { addb: true, term: true, pwb: false } });
  assert.deepEqual(rows, [
    ['Sum Assured', '₹5,00,000'], ['Age', '25 Years'], ['Policy Term', '25 Years'],
    ['AD & DB Rider', 'Yes'], ['Term Rider', 'Yes'], ['PWB Rider', 'No']
  ]);
});
