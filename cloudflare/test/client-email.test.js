import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentTemplate } from '../src/payment-template.js';
import { sendPaymentEmail } from '../src/payment-email.js';

const client = { clientName: 'Sample Person', email: 'client@example.com' };
const policy = { policyNumber: '123456789', planTerm: '165/17', frequency: 'Quarterly',
  dueDate: '2027-01-15', premiumAmount: '6125', commissionAmount: '306.25' };
const agent = { name: 'Shobha Kumari', agentCode: '09735521', mobile: '9876543210', email: 'agent@example.com' };
const requestId = '12345678-1234-1234-1234-123456789abc';

test('fixed template identifies the agent and includes policy details without commission', () => {
  const template = paymentTemplate(client, policy, agent);
  for (const value of ['Shobha Kumari', '09735521', '9876543210', 'agent@example.com', '123456789', '15 January 2027', '₹6,125']) {
    assert.ok(template.text.includes(value));
    assert.ok(template.html.includes(value));
  }
  assert.match(template.subject, /Sample Person.*123456789.*Shobha Kumari.*09735521/);
  assert.doesNotMatch(template.text + template.html, /commission|306\.25/i);
  assert.match(paymentTemplate({ clientName: '<Sample>' }, { ...policy, dueDate: '', dueMonth: '2027-01' }, agent).html, /&lt;Sample&gt;/);
  assert.match(paymentTemplate(client, { ...policy, dueDate: '', dueMonth: '2027-01' }, agent).text, /January 2027/);
});

test('notification uses saved recipient and template with the requested sender', async () => {
  let calls = 0;
  const response = await sendPaymentEmail({ RESEND_API_KEY: 'test-key' }, client, policy, agent, requestId, async (url, options) => {
    calls++;
    const payload = JSON.parse(options.body);
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(payload.from, 'PolicyMitra <no-reply@mail.adityakr1108.tech>');
    assert.deepEqual(payload.to, ['client@example.com']);
    assert.ok(payload.html);
    assert.equal(options.headers['Idempotency-Key'], 'payment-reminder/' + requestId);
    return Response.json({ id: 'message-id' });
  });
  assert.equal(calls, 1);
  assert.deepEqual(await response.json(), { sent: true, id: 'message-id' });
});

test('missing client email, agent profile, or due date prevents sending', async () => {
  const noSend = async () => { throw new Error('Unexpected send'); };
  const env = { RESEND_API_KEY: 'test-key' };
  assert.equal((await sendPaymentEmail(env, { ...client, email: '' }, policy, agent, requestId, noSend)).status, 400);
  assert.equal((await sendPaymentEmail(env, client, policy, null, requestId, noSend)).status, 400);
  assert.equal((await sendPaymentEmail(env, client, { ...policy, dueDate: '' }, agent, requestId, noSend)).status, 400);
});
