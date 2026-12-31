// Client-facing messages use an explicit set of policy fields.
export function paymentEmailDraft(client, policy, date, premium) {
  const formatDate = value => {
    const raw = String(value || '').trim();
    const m = raw.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
    const iso = m ? m[3] + '-' + m[2] + '-' + m[1] : raw;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const day = new Date(iso + 'T12:00:00Z');
    return Number.isFinite(day.getTime())
      ? day.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  };
  const formatMoney = value => {
    const n = String(value ?? '').replaceAll(',', '').trim();
    return n && Number.isFinite(Number(n)) ? '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '';
  };
  const details = [
    ['Policy number', policy.policyNumber], ['Plan', policy.planName], ['Plan / term', policy.planTerm],
    ['Payment frequency', policy.frequency], ['Commencement date', formatDate(policy.commencementDate)],
    ['Maturity date', formatDate(policy.maturityDate)], ['Sum assured', formatMoney(policy.sumAssured)],
    ['Payment date', formatDate(date)], ['Premium amount', formatMoney(premium)]
  ].filter(([, value]) => value != null && String(value).trim())
    .map(([label, value]) => label + ': ' + String(value).trim());
  return {
    subject: 'Premium payment reminder' + (policy.policyNumber ? ' · Policy ' + policy.policyNumber : ''),
    body: 'Dear ' + (client.clientName || 'Policyholder') + ',\n\n'
      + 'This is a reminder about your upcoming premium payment.\n\n' + details.join('\n')
      + '\n\nPlease refer to your LIC policy or contact your agent if you have any questions.\n\nRegards,\nYour insurance agent'
  };
}

export function paymentEmailLink(recipient, subject, body) {
  return 'mailto:' + encodeURIComponent(recipient.trim()).replace('%40', '@')
    + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}
