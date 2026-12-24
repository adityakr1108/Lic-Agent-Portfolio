import test from 'node:test';
import assert from 'node:assert/strict';
import { scanCandidates } from '../src/scan-parser.js';

test('scan extracts labelled policyholder fields and excludes agent information', () => {
  const rows = scanCandidates('Agent Name: Agent Person\nName of Assured: Sample Person\nPolicy No: 123456789\nPlan Name: Example\nPremium Amount: 6000\nDue Date: 28/11/2026');
  assert.deepEqual(rows, [{ clientName: 'Sample Person', policyNumber: '123456789', planName: 'Example',
    premiumAmount: '6000', dueDate: '28/11/2026' }]);
  assert.deepEqual(scanCandidates('Agent Name: Agent Person\nPolicy No: 123456789'), []);
});

test('scan extracts distinct LIC premium due rows', () => {
  const rows = scanCandidates('S.No PolicyNo Name of Assured D.O.C Pln/Tm Mod FUP Flg InstPrem Due GST TotPrem EstCom\n1 123456789 SAMPLE PERSON 28/02/2019 836/16 Qly 05/2025 ST 4455.00 3 301.00 13666 668.25');
  assert.equal(rows[0].policyNumber, '123456789');
  assert.equal(rows[0].clientName, 'SAMPLE PERSON');
  assert.equal(rows[0].premiumAmount, '4455.00');
  assert.equal(rows[0].estimatedCommission, undefined);
});
