import { paymentTemplate } from './payment-template.js';

export async function sendPaymentEmail(env, client, policy, agent, requestId, send = fetch) {
  if (!env.RESEND_API_KEY) return Response.json({ error: 'Email delivery is not configured.' }, { status: 503 });
  if (!agent?.name || !agent?.agentCode || !agent?.mobile) {
    return Response.json({ error: 'Complete your agent profile before sending.' }, { status: 400 });
  }
  const recipient = String(client?.email || '').trim();
  if (recipient.length > 254 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(recipient)) {
    return Response.json({ error: 'Add a valid email address to this client first.' }, { status: 400 });
  }
  if (!/^[a-f0-9-]{36}$/i.test(String(requestId || ''))) return Response.json({ error: 'Invalid request.' }, { status: 400 });
  const template = paymentTemplate(client, policy, agent);
  if (!template.hasDue) return Response.json({ error: 'Record a premium due date or month first.' }, { status: 400 });
  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json',
        'Idempotency-Key': 'payment-reminder/' + requestId },
      body: JSON.stringify({ from: 'PolicyMitra <no-reply@mail.adityakr1108.tech>', to: [recipient],
        subject: template.subject, text: template.text, html: template.html }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) return Response.json({ error: 'Resend could not accept the email. Please try again.' }, { status: 502 });
    const result = await response.json();
    if (!result.id) return Response.json({ error: 'Could not confirm email acceptance. Retry the notification.' }, { status: 502 });
    return Response.json({ sent: true, id: result.id });
  } catch {
    return Response.json({ error: 'Could not confirm email acceptance. Retry the notification.' }, { status: 502 });
  }
}
