import test from 'node:test';
import assert from 'node:assert/strict';
import { tableRows, clientActivityFields } from '../src/report-tables.js';
import { reportType } from '../src/gmail.js';

test('commission bills retain policy details separately from accounting summaries', () => {
  const lines = [
    'Sl.No Description Premium Commission',
    '1 First Year Premium and Commission 5,047.00 1,009.40',
    'S.No PH Name PolicyNo Pln/Tm DueDt Risk Date CBO Adj.Date Premium Commn.',
    '1 SAMPLE PERSON (LA) 123456789 165-17 28/11/2026 12/02/2011 521 23/11/2026 6125.00 306.25'
  ].map(text => [{ x: 0, end: 500, text }]);
  assert.equal(reportType('Agency Commission Bill'), 'Commission bill');
  assert.equal(reportType('Premium Due List'), 'Premium due list');
  const rows = tableRows(lines);
  const detail = rows.find(r => r.recordType === 'commission-detail');
  assert.equal(detail.serialNumber, '1');
  assert.equal(detail.clientName, 'SAMPLE PERSON (LA)');
  assert.equal(detail.policyNumber, '123456789');
  assert.equal(detail.reportDueDate, '28/11/2026');
  assert.equal(detail.riskDate, '12/02/2011');
  assert.equal(detail.branchCode, '521');
  assert.equal(detail.adjustmentDate, '23/11/2026');
  assert.equal(detail.paidAmount, '6125.00');
  assert.equal(detail.commissionAmount, '306.25');
  assert.ok(rows.some(r => r.recordType === 'commission-summary'));
});

test('LIC premium due rows retain every displayed column and names with parentheses', () => {
  const lines = [
    'S.No PolicyNo Name of Assured D.o.C Pln/Tm Mod FUP Flg InstPrem Due GST TotPrem EstCom',
    '1 123456789 SAMPLE PERSON (LA) 28/02/2019 836/16 Qly 05/2025 ST 4455.00 3 301.00 13666 668.25',
    '2 987654321 SAMPLE FAMILY (HUF) 12/03/2020 165/17 Yly 01/2027 500.00 1 0.00 500 25.00'
  ].map(text => [{ x: 0, end: 500, text }]);
  const rows = tableRows(lines);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    recordType: 'premium-due', serialNumber: '1', policyNumber: '123456789',
    clientName: 'SAMPLE PERSON (LA)', commencementDate: '28/02/2019',
    planTerm: '836/16', frequency: 'Qly', dueMonth: '05/2025', flag: 'ST',
    premiumAmount: '4455.00', dueCount: '3', taxAmount: '301.00',
    totalPremium: '13666', estimatedCommission: '668.25'
  });
  assert.equal(rows[1].clientName, 'SAMPLE FAMILY (HUF)');
  assert.equal(rows[1].flag, '');
  assert.equal(rows[1].taxAmount, '0.00');
  const history = clientActivityFields(rows[0], 'Premium due list');
  assert.equal(history.dueMonth, '05/2025');
  assert.equal(history.flag, 'ST');
});
