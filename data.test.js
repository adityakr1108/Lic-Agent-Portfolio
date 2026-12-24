import test from 'node:test';
import assert from 'node:assert/strict';
import { demoPayments, parsePayment } from './data.js';

const message = (body, mimeType = 'text/plain') => ({
  id: 'abc123', internalDate: '1798100000000',
  payload: {
    mimeType: 'multipart/alternative',
    headers: [{ name: 'Subject', value: 'LIC premium payment receipt' }],
    parts: [{ mimeType, body: { data: Buffer.from(body).toString('base64url') } }]
  }
});
test('sample records have unique identifiers and span six months', () => {
  const rows = demoPayments(new Date('2026-12-24T12:00:00Z'));
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  assert.equal(new Set(rows.map(r => r.date.slice(0, 7))).size, 6);
  assert.ok(rows.every(r => r.amount > 0));
});
test('extracts a plain-text payment for review', () => {
  const row = parsePayment(message('Customer name: Ananya Sharma\nPolicy number: 74018200\nPremium: ₹24,500\nPlan: Jeevan Anand\nReceipt no: ABC123'));
  assert.equal(row.name, 'Ananya Sharma');
  assert.equal(row.policy, '74018200');
  assert.equal(row.amount, 24500);
  assert.equal(row.plan, 'Jeevan Anand');
  assert.equal(row.reference, 'ABC123');
  assert.equal(row.status, 'Needs review');
});
test('handles HTML notifications without executing markup', () => {
  const row = parsePayment(message('<p>Customer: Rajesh Mehta</p><p>Amount: INR 18,200</p><script>bad()</script>', 'text/html'));
  assert.equal(row.name, 'Rajesh Mehta');
  assert.equal(row.amount, 18200);
  assert.equal(row.policy, 'Not found');
});
test('ignores messages without a recognizable amount', () => {
  assert.equal(parsePayment(message('Your premium is due soon.')), null);
});
