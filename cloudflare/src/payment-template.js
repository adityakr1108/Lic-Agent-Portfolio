const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);

function dateLabel(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  const iso = match ? match[3] + '-' + match[2] + '-' + match[1] : raw;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const date = new Date(iso + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso
    ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
}
function monthLabel(value) {
  const raw = String(value || '').trim();
  const m = raw.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  const n = raw.match(/^(0?[1-9]|1[0-2])\/(\d{4})$/);
  const iso = m ? m[1] + '-' + m[2] : n ? n[2] + '-' + n[1].padStart(2, '0') : '';
  return iso ? new Date(iso + '-01T12:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
}
function money(value) {
  const n = String(value ?? '').replaceAll(',', '').trim();
  return n && Number.isFinite(Number(n)) ? '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '';
}
export function paymentTemplate(client, policy, agent) {
  const due = dateLabel(policy.dueDate) || monthLabel(policy.dueMonth);
  const details = [
    ['Policy number', policy.policyNumber], ['Plan', policy.planName], ['Plan / term', policy.planTerm],
    ['Payment frequency', policy.frequency], ['Premium amount', money(policy.premiumAmount)]
  ].filter(([, value]) => value != null && String(value).trim());
  const subject = ('Upcoming LIC premium | ' + client.clientName + ' | Policy ' + policy.policyNumber + ' | ' + agent.name + ' (' + agent.agentCode + ')')
    .replace(/[\r\n]+/g, ' ').slice(0, 160);
  const text = 'Dear ' + client.clientName + ',\n\nYour LIC premium is due ' + (dateLabel(policy.dueDate) ? 'on ' : 'in ') + due + '.\n\n'
    + details.map(([label, value]) => label + ': ' + value).join('\n')
    + '\n\nPlease arrange payment by the due date. For questions, contact your agent.\n\nRegards,\n'
    + agent.name + '\nAgent code: ' + agent.agentCode + '\nMobile: ' + agent.mobile
    + (agent.email ? '\nEmail: ' + agent.email : '');
  const rows = details.map(([label, value]) => '<tr><td style="padding:10px 0;color:#526477;border-bottom:1px solid #e4ebef">'
    + escapeHtml(label) + '</td><td style="padding:10px 0;text-align:right;color:#18354a;font-weight:600;border-bottom:1px solid #e4ebef">'
    + escapeHtml(value) + '</td></tr>').join('');
  const html = '<!doctype html><html><body style="margin:0;background:#eef3f6;font-family:Arial,sans-serif;color:#18354a">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #d7e3e9;border-radius:14px">'
    + '<tr><td style="background:#12334a;color:#fff;padding:24px;border-radius:14px 14px 0 0"><div style="font-size:13px;letter-spacing:1px;color:#bcece1">POLICYMITRA</div>'
    + '<h1 style="margin:10px 0 0;font-size:25px">Upcoming premium payment</h1></td></tr>'
    + '<tr><td style="padding:24px"><p>Dear ' + escapeHtml(client.clientName) + ',</p>'
    + '<p>Your LIC premium is coming due. Please arrange payment by the due date.</p>'
    + '<div style="background:#e4f4ef;border-radius:9px;padding:14px;color:#006657"><div style="font-size:12px">Payment due</div>'
    + '<strong style="font-size:20px">' + escapeHtml(due) + '</strong></div>'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;font-size:14px">' + rows + '</table>'
    + '<p style="margin-top:22px">For questions, please contact your agent.</p>'
    + '<div style="border-top:1px solid #d7e3e9;padding-top:16px"><div style="font-size:12px;color:#526477">Your insurance agent</div>'
    + '<strong>' + escapeHtml(agent.name) + '</strong><br>Agent code: ' + escapeHtml(agent.agentCode)
    + '<br>Mobile: ' + escapeHtml(agent.mobile)
    + (agent.email ? '<br>Email: ' + escapeHtml(agent.email) : '') + '</div></td></tr></table></td></tr></table></body></html>';
  return { subject, text, html, hasDue: Boolean(due) };
}
