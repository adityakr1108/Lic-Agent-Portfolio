import { activityFields, isClientActivity, tableRows } from './report-tables.js';

const labels = [
  ['clientName', '(?:name of (?:the )?(?:assured|life assured|policy ?holder)|ph name|client name|customer name|policyholder name)'],
  ['policyNumber', '(?:policy (?:number|no\\.?|id)|pol no\\.?)'],
  ['clientId', '(?:client|customer) (?:id|code)'],
  ['planName', '(?:plan|policy|product) name'],
  ['planTerm', '(?:plan ?/ ?term|pln/tm|plan term)'],
  ['premiumAmount', '(?:instalment premium|installment premium|modal premium|premium amount|premium)'],
  ['frequency', '(?:premium frequency|payment frequency|premium mode|mode of payment|frequency)'],
  ['commencementDate', '(?:date of commencement|commencement date|d\\.?o\\.?c\\.?)'],
  ['maturityDate', '(?:date of maturity|maturity date)'],
  ['dueDate', '(?:premium due date|next due date|due date|duedt)'],
  ['dueMonth', '(?:fup|due month)'],
  ['sumAssured', 'sum assured'],
  ['status', 'policy status'],
  ['email', '(?:contact )?email(?: address)?'],
  ['phone', '(?:contact )?(?:mobile|phone)(?: number)?']
].map(([key, label]) => [key, new RegExp('^\\s*(?:' + label + ')(?:\\s*[:=]\\s*|\\s+)(.+?)\\s*$', 'i')]);

export function scanCandidates(raw) {
  const lines = String(raw || '').slice(0, 60000).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const tables = tableRows(lines.map(text => [{ x: 0, end: Math.max(100, text.length * 5), text }]), true);
  const allowed = new Set(labels.map(([key]) => key));
  const clean = input => {
    const f = activityFields(input);
    return Object.fromEntries(Object.entries(f).filter(([key, value]) => allowed.has(key) && typeof value === 'string' && value.length <= 100));
  };
  const candidates = tables.filter(r => isClientActivity(r) && /\p{L}/u.test(r.clientName || '')).map(clean);
  if (!candidates.length) {
    const fields = {};
    for (const line of lines) {
      for (const [key, pattern] of labels) {
        const match = line.match(pattern);
        if (match && !fields[key]) { fields[key] = match[1].trim(); break; }
      }
    }
    if (/^\d{9,10}$/.test(fields.policyNumber || '') && /\p{L}/u.test(fields.clientName || '')) candidates.push(clean(fields));
  }
  const seen = new Set();
  return candidates.filter(f => {
    if (!/^\d{9,10}$/.test(f.policyNumber || '') || !f.clientName || seen.has(f.policyNumber)) return false;
    seen.add(f.policyNumber); return true;
  }).slice(0, 50);
}
