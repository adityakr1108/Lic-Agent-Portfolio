import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePremium, calculatePremium, calculatorPage, selectCalculatorScheme } from '../../public/calculator.js';

test('brochure samples match only the published combinations', () => {
  assert.equal(samplePremium('714', 30, 25, 200000), 8497);
  assert.equal(samplePremium('715', 50, 25, 200000), 12397);
  assert.equal(samplePremium('736', 30, 21, 200000), 11701);
  assert.equal(samplePremium('715', 50, 35, 200000), null);
  assert.equal(samplePremium('714', 31, 25, 200000), null);
  assert.equal(samplePremium('714', 30, 25, 500000), null);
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
test('policy selection opens the quote calculator with the exact catalog version', () => {
  const scheme = { id: '512N999V02', planNo: '999', name: 'Example plan', uin: '512N999V02', status: 'Listed' };
  const old = { id: '512N999V01', planNo: '999', name: 'Example plan', uin: '512N999V01', status: 'Withdrawn' };
  assert.equal(selectCalculatorScheme(scheme), true);
  const html = calculatorPage([scheme, old]);
  assert.match(html, /value="catalog:512N999V02" selected/);
  assert.match(html, /value="catalog:512N999V01"/);
  assert.match(html, /value="quote" selected/);
  assert.equal(selectCalculatorScheme(null), false);
});

test('calculator offers the catalog beyond brochure samples', () => {
  const schemes = Array.from({ length: 12 }, (_, i) => ({
    id: 'plan-' + i, planNo: String(800 + i), name: 'Catalog plan ' + i, status: 'Listed'
  }));
  selectCalculatorScheme(schemes[0]);
  const html = calculatorPage(schemes);
  for (const scheme of schemes) assert.ok(html.includes('value="catalog:' + scheme.id + '"'));
  assert.match(html, /Find a plan/);
});
