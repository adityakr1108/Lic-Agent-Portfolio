import test from 'node:test';
import assert from 'node:assert/strict';
import { parseList, extractFacts, extractEligibility } from './catalog.js';

test('catalog list keeps version identifiers and official links', () => {
  const html = '<table><tr><th>Sr. No.</th><th>Product Name</th><th>Plan No.</th><th>UIN No.</th></tr><tr><td>1</td><td><a href="/web/guest/example">LIC Plan</a></td><td>714</td><td>512N277V03</td></tr></table>';
  const rows = parseList(html, 'Endowment', 'https://licindia.in/web/guest/endowment-plans');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].uin, '512N277V03');
  assert.equal(rows[0].productUrl, 'https://licindia.in/web/guest/example');
  assert.equal(rows[0].status, 'Listed');
  assert.equal(parseList(html, 'Withdrawn', 'https://licindia.in')[0].status, 'Withdrawn');
});
test('rejects facts from a different version', () => {
  assert.deepEqual(extractFacts('512N277V02 Free Look Period 30 Days', '512N277V03'), []);
});
test('extracts bounded facts from a matching version', () => {
  const facts = extractFacts('512N277V03 Type of Insurance Policy Non-Linked Part B Free Look Period 30 Days Sum Assured on Death is defined as Higher of Basic Sum Assured or 7 times of Annualized Premium', '512N277V03');
  assert.equal(facts.find(f => f.label === 'Free-look period').value, '30 days');
  assert.match(facts.find(f => f.label === 'Death cover basis').value, /7 ×/);
});
test('rejects non-LIC product links', () => {
  const html = '<table><tr><th>Product Name</th><th>UIN</th></tr><tr><td>1</td><td><a href="https://example.com">Plan</a></td><td>1</td><td>512N277V03</td></tr></table>';
  assert.equal(parseList(html, 'Endowment', 'https://licindia.in')[0].productUrl, null);
});
test('extracts only version-matched eligibility limits', () => {
  const text = '512N277V03 Eligibility Conditions: a) Minimum Age at entry : 8 years (completed) b) Maximum Age at entry : 50 years (nearer birthday) c) Minimum Policy Term : 12 years g) Minimum Basic Sum Assured : ₹ 200,000';
  const facts = extractEligibility(text, '512N277V03');
  assert.equal(facts.find(f => f.label === 'Minimum entry age').value, '8 years (completed)');
  assert.equal(facts.find(f => f.label === 'Minimum basic sum assured').value, '₹200,000');
  assert.deepEqual(extractEligibility(text, '512N277V02'), []);
});
test('retains group archive documents and versions without a UIN', () => {
  const html = '<table><tr><td>1</td><td>Group Plan</td><td>512N274V03</td><td><a href="/documents/d/guest/policy-doc">PDF</a></td><td><a href="/documents/d/guest/brochure">PDF</a></td></tr><tr><td>2</td><td><a href="/documents/d/guest/gratuity">Gratuity Plus</a></td></tr></table>';
  const rows = parseList(html, 'Group Archive', 'https://licindia.in/pension-group-schemes-withdrawn-products');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].documents.length, 2);
  assert.equal(rows[0].status, 'Withdrawn');
  assert.equal(rows[1].uin, null);
  assert.match(rows[1].id, /^GROUP-/);
});
