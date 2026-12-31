import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentEmailDraft } from '../../public/client-email.js';
import { sendPaymentEmail } from '../src/payment-email.js';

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
});

test('payment email is submitted to Resend using the requested sender', async () => {
  const details = { recipient: 'client@example.com', subject: 'Payment reminder', body: 'Premium due 15 January',
    requestId: '12345678-1234-1234-1234-123456789abc' };
  const request = () => new Request('https://app.example/api/portfolio/payment-email', { method: 'POST', body: JSON.stringify(details) });
  let calls = 0;
  const result = await sendPaymentEmail(request(), { RESEND_API_KEY: 'test-key' }, async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(JSON.parse(options.body).from, 'no-reply@mail.adityakr1108.tech');
    assert.deepEqual(JSON.parse(options.body).to, ['client@example.com']);
    assert.equal(options.headers['Idempotency-Key'], 'payment-reminder/' + details.requestId);
    return Response.json({ id: 'message-id' });
  });
  assert.equal(calls, 1);
  assert.deepEqual(await result.json(), { sent: true, id: 'message-id' });
  assert.equal((await sendPaymentEmail(request(), {})).status, 503);
});

test('missing optional fields are omitted', () => {
  const draft = paymentEmailDraft({ clientName: 'Sample' }, { policyNumber: '123456789' }, '2027-01-15', '500');
  assert.doesNotMatch(draft.body, /Plan \/ term:|Payment frequency:/);
});
