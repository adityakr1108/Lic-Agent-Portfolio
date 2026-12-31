import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentEmailDraft, paymentEmailLink } from '../../public/client-email.js';

test('payment reminder includes client policy details and excludes commission', () => {
  const draft = paymentEmailDraft({ clientName: 'Sample Person' }, {
    policyNumber: '123456789', planName: 'Endowment', planTerm: '165/17',
    frequency: 'Quarterly', commissionAmount: '306.25', estimatedCommission: '500'
  }, '2027-01-15', '6125');
  assert.match(draft.body, /Sample Person/);
  assert.match(draft.body, /123456789/);
  assert.match(draft.body, /15 January 2027/);
  assert.match(draft.body, /₹6,125/);
  assert.match(draft.body, /Quarterly/);
  assert.doesNotMatch(draft.body, /commission|306\.25/i);
  const link = paymentEmailLink('client@example.com', draft.subject, draft.body);
  assert.ok(link.startsWith('mailto:client@example.com?'));
  assert.equal(new URL(link).searchParams.get('body'), draft.body);
});

test('missing optional fields are omitted', () => {
  const draft = paymentEmailDraft({ clientName: 'Sample' }, { policyNumber: '123456789' }, '2027-01-15', '500');
  assert.doesNotMatch(draft.body, /Plan \/ term:|Payment frequency:/);
});
