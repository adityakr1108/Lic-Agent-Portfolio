import test from 'node:test';
import assert from 'node:assert/strict';
import { pageLines, extractPremiumData } from '../src/pdf-premiums.js';

test('PDF text coordinates retain row and column order', () => {
  assert.deepEqual(pageLines([
    { str: 'B', transform: [1, 0, 0, 1, 20, 100] },
    { str: 'C', transform: [1, 0, 0, 1, 10, 90] },
    { str: 'A', transform: [1, 0, 0, 1, 10, 100] }
  ]), ['A | B', 'C']);
});

test('extracts only version-matched examples and illustration rows', () => {
  const pages = [
    { page: 1, lines: ['512N297V03'] },
    { page: 10, lines: ['Sample Illustrative Premium:', 'Sum Assured of Rs. 2 lakh for Standard lives',
      'AGE/TERM | 13 (in | 25 (in', '(PPT = 10) | (PPT = 22)', '20 | 20217 | 9006'] },
    { page: 20, lines: ['Benefit Illustration:', 'Distribution Channel | Offline', 'Age: | 35',
      'Policy Term: | 25', 'Premium Payment Term: | 22', 'Mode of premium payment | Yearly',
      '9535.00', 'Amount of Instalment'] },
    { page: 21, lines: ['Policy Details', 'Policy | Basic Sum', 'Option | Assured Rs. | 2,00,000'] },
    { page: 22, lines: ['1 | 2 | 3 | 4 | 5', '1 | 9535 | 0 | 480000 | 220000'] }
  ];
  const result = extractPremiumData(pages, '512N297V03', 'https://licindia.in/example.pdf');
  assert.equal(result.examples.length, 2);
  assert.equal(result.examples[1].pay, 22);
  assert.equal(result.illustrations[0].sumAssured, 200000);
  assert.equal(result.illustrations[0].basePremium, 9535);
  assert.deepEqual(result.illustrations[0].tables[0].rows[0], [1, 9535, 0, 480000, 220000]);
  assert.deepEqual(extractPremiumData(pages, '512N297V04', 'source'), { examples: [], illustrations: [] });
});
