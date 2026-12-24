import test from 'node:test';
import assert from 'node:assert/strict';
import { activityFields, isClientActivity } from '../src/report-tables.js';

test('accounting summaries never qualify as client activity', () => {
  for (const description of ['First Comm Participating', 'Short Remittance Account', 'Income Tax', 'Net Payable', 'Grand Total']) {
    assert.equal(isClientActivity({ description, paymentAmount: '770.00' }, 'Commission bill'), false);
    assert.equal(isClientActivity({ recordType: 'commission-summary', description, policyNumber: '123456789' }, 'Commission bill'), false);
  }
  assert.equal(isClientActivity({ clientName: 'Sample Person', policyNumber: '123456789' }, 'Commission bill'), true);
  assert.equal(isClientActivity({ clientName: 'Sample Person' }, 'Premium due list'), false);
});

test('legacy commission columns use explicit labels and retain unknown fields', () => {
  const source = { clientName: 'M K AGRAWAL', policyNumber: '517918588', premiumAmount: '6005.00',
    extra: { 'PH Name': 'MAMTA KUMARI AGRAWAL', 'Pln/Tm': '165-16', DueDt: '28/11/2026',
      'Commn.': '300.25', 'Other column': 'value' } };
  const fields = activityFields(source, 'Commission bill');
  assert.equal(fields.clientName, 'MAMTA KUMARI AGRAWAL');
  assert.equal(fields.paidAmount, '6005.00');
  assert.equal(fields.commissionAmount, '300.25');
  assert.equal(fields.reportDueDate, '28/11/2026');
  assert.equal(fields.planTerm, '165-16');
  assert.deepEqual(fields.extra, { 'Other column': 'value' });
  assert.equal(source.clientName, 'M K AGRAWAL');
});

test('premium lists and commission summaries keep their original amounts', () => {
  const premium = activityFields({ premiumAmount: '4455', dueMonth: '05/2025', estimatedCommission: '668.25' }, 'Premium due list');
  assert.equal(premium.premiumAmount, '4455');
  assert.equal(premium.estimatedCommission, '668.25');
  const summary = activityFields({ recordType: 'commission-summary', description: 'Total', premiumAmount: '12000', commissionAmount: '300' }, 'Commission bill');
  assert.equal(summary.premiumAmount, '12000');
  assert.equal(summary.commissionAmount, '300');
});
