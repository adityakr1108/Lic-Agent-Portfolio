import test from 'node:test';
import assert from 'node:assert/strict';
import { brochureEdition, latestBrochure, historicalBrochure } from '../src/source.js';
import { extractBrochureProfile, extractPlanningRules } from '../src/pdf-profile.js';
import { extractPremiumData } from '../src/pdf-premiums.js';

test('selects the latest applicable dated sales brochure independently of link order', () => {
  const docs = [
    { label: 'Sales Brochure (From 01/10/2024 To 21/09/2025)', url: 'old' },
    { label: 'Policy Document', url: 'policy' },
    { label: 'Sales Brochure (From 22/09/2025 onwards)', url: 'new' },
    { label: 'Sales Brochure (From 01/01/2028 onwards)', url: 'future' }
  ];
  assert.equal(latestBrochure(docs, '2026-12-25').url, 'new');
  assert.equal(latestBrochure(docs, '2025-01-01').url, 'old');
  assert.equal(brochureEdition(docs[0]).to, '2025-09-21');
  assert.equal(latestBrochure(docs, '2024-01-01'), undefined);
  assert.equal(historicalBrochure(docs.slice(0, 2), '2026-12-25').url, 'old');
  assert.equal(historicalBrochure([docs[3]], '2026-12-25'), undefined);
});

test('extracts sourced fields and percentage tables without mixing illustration values into eligibility', () => {
  const pages = [
    { page: 2, lines: ['512N283V03', '1. ELIGIBILITY CONDITIONS', 'a) | Minimum entry age | : 30 days (completed)',
      'Surrender factors', '10 | 11 | 12', '1 | 18.60% | 18.16% | 17.85%', '2 | 19.18% | 18.60% | 18.16%'] },
    { page: 12, lines: ['13. BENEFIT ILLUSTRATION', 'Policy Term: | 25'] }
  ];
  const profile = extractBrochureProfile(pages, '512N283V03', 'source');
  assert.equal(profile.fields[0].value, '30 days (completed)');
  assert.equal(profile.fields.length, 1);
  assert.equal(profile.tables[0].rows.length, 2);
  assert.equal(profile.sections[0].page, 2);
  assert.equal(extractBrochureProfile(pages, 'OTHER', 'source').fields.length, 0);
});

test('reads single premium examples continuing on the following page', () => {
  const pages = [
    { page: 7, lines: ['512N283V03', '4. SAMPLE ILLUSTRATIVE PREMIUM',
      'The sample illustrative single premium for Basic Sum Assured of Rs 1 lakh for Standard lives',
      'Age (nbd)', '10 | 15 | 25', '10 | 77,910 | 66,650 | 50,005'] },
    { page: 8, lines: ['30 | 78,010 | 66,865 | 50,695'] }
  ];
  const { examples } = extractPremiumData(pages, '512N283V03', 'source');
  assert.equal(examples.length, 6);
  assert.deepEqual([examples[5].frequency, examples[5].pay, examples[5].premium], ['single', 1, 50695]);
});

test('extracts child-plan limits from interleaved PDF columns', () => {
  const pages = [{ page: 2, lines: [
    '512N365V02', 'ELIGIBILITY CONDITIONS AND OTHER RESTRICTIONS:',
    'Minimum Age at', 'i. | 0 years (30 days completed)', 'entry',
    'Maximum Age at', 'ii. | 13 years (last birthday)', 'entry',
    'Minimum Age at', 'iii. | 18 years (last birthday)', 'maturity',
    'Maximum Age at', 'iv. | 25 years (last birthday)', 'maturity',
    'Minimum Policy | Limited Premium Payment: 10years', 'v.', 'Term | Single Premium Payment: 5years',
    'Limited Premium Payment: 25 years', 'Maximum Policy | Single Premium Payment: 25 years',
    'vi. | Term | POSP-LI/CPSC-SPV: 20 years', 'Limited Premium Payment: 5, 6 & 7',
    'Premium', 'vii. | years', 'Payment Term', 'Single Premium Payment: Single Pay',
    'Minimum Sum', 'Rs. 2,00,000/-', 'viii. | Assured',
    'Basic Sum | The Basic Sum Assured shall be in', 'Assured | the multiples of amount specified',
    'Multiples | below:', 'From Rs. | 25,000/-', '2,00,000/- to', 'Rs. 24,00,000/-',
    'above Rs. | 50,000/-', '24,00,000/-', '3. BENEFITS:'
  ] }];
  const r = extractPlanningRules(pages, '512N365V02', 'source');
  assert.equal(r.limits.minAge.basis, '30 days completed');
  assert.equal(r.limits.minMaturityAge.value, 18);
  assert.deepEqual(r.limits.maxTerm, { limited: 25, single: 25 });
  assert.deepEqual(r.limits.payTerms, [5, 6, 7]);
  assert.equal(r.limits.minSum, 200000);
  assert.deepEqual(r.limits.sumBands, [{ min: 200000, max: 2400000, step: 25000 }, { above: 2400000, step: 50000 }]);
  assert.deepEqual(extractPlanningRules(pages, 'OTHER', 'source').limits, {});
});

test('option-specific premium examples preserve their exact inputs', () => {
  const pages = [{ page: 10, lines: [
    '512N365V02', 'SAMPLE ILLUSTRATIVE PREMIUM',
    'Basic Sum Assured of Rs. 5 Lakh for Standard lives aged 5 years and for policy term 20 years',
    'for policies to be sold through Offline sales', 'Annual Premium Option I Option II',
    '5 | 99,625 | 1,00,100', '7 | 73,625 | 73,900',
    'Single Premium Option III Option IV', 'Single Pay | 3,89,225 | 4,12,600',
    'PREMIUM CONVERSION FACTORS'
  ] }];
  const { examples } = extractPremiumData(pages, '512N365V02', 'source');
  assert.equal(examples.length, 6);
  assert.deepEqual([examples[3].option, examples[3].pay, examples[3].premium], ['II', 7, 73900]);
  assert.deepEqual([examples[5].option, examples[5].frequency, examples[5].pay], ['IV', 'single', 1]);
});

test('extracts regular-pay examples from currency glyphs and PDF columns', () => {
  const pages = [{ page: 9, lines: [
    '512N279V03', 'Premiums | can | be | paid | regularly at yearly intervals over the Policy Term.',
    '6. Sample Illustrative Premium:', 'The sample illustrative annual premiums in | \x60 | for Basic Sum',
    'Assured of | \x60 | 2 lakh for Standard lives are as under', 'POLICY TERM', 'AGE | 15 | 25 | 35',
    '20 | 16,229 | 9,339 | 6,517', '30 | 16,885 | 9,810 | 6,968'
  ] }];
  const { examples } = extractPremiumData(pages, '512N279V03', 'source');
  assert.equal(examples.length, 6);
  assert.deepEqual([examples[1].age, examples[1].term, examples[1].pay, examples[1].premium], [20, 25, 25, 9339]);
  const rules = extractPlanningRules(pages, '512N279V03', 'source');
  assert.equal(rules.limits.payTermEqualsPolicyTerm, true);
});
