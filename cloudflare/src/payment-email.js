const sender = 'no-reply@mail.adityakr1108.tech';

export async function sendPaymentEmail(request, env, send = fetch) {
  if (!env.RESEND_API_KEY) return Response.json({ error: 'Email delivery is not configured.' }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 12000) return Response.json({ error: 'Email is too large.' }, { status: 413 });
  let input;
  try { input = JSON.parse(raw); } catch { return Response.json({ error: 'Invalid email details.' }, { status: 400 }); }
  const recipient = String(input?.recipient || '').trim();
  const subject = String(input?.subject || '').trim();
  const body = String(input?.body || '').trim();
  const requestId = String(input?.requestId || '');
  if (recipient.length > 254 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(recipient)
      || !subject || subject.length > 160 || /[\r\n]/.test(subject)
      || !body || body.length > 3000 || !/^[a-f0-9-]{36}$/i.test(requestId)) {
    return Response.json({ error: 'Enter a valid recipient, subject and message.' }, { status: 400 });
  }
  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json',
        'Idempotency-Key': 'payment-reminder/' + requestId },
      body: JSON.stringify({ from: sender, to: [recipient], subject, text: body }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) return Response.json({ error: 'Resend could not accept the email. Please try again.' }, { status: 502 });
    const result = await response.json();
    if (!result.id) return Response.json({ error: 'Could not confirm email acceptance. Retry the same message.' }, { status: 502 });
    return Response.json({ sent: true, id: result.id });
  } catch {
    return Response.json({ error: 'Could not confirm email acceptance. Retry the same message.' }, { status: 502 });
  }
}
