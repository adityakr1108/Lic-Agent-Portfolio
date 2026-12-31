// Map only recognized headings. Unrecognized columns are retained with the source row.
const headings = [
  ['policyNumber', /^(?:policy|pol)\s*(?:no|number|num|#|id)$/],
  ['clientName', /^(?:(?:client|customer|policy ?holder|life assured|assured|ph) ?name|name of (?:the )?(?:life assured|policy ?holder|client|customer|assured)|life assured|name)$/],
  ['clientId', /^(?:client|customer) ?(?:id|code|no)$/],
  ['planName', /^(?:plan|product|policy) ?name$/],
  ['planNumber', /^(?:plan|table) ?(?:no|number)$/],
  ['planTerm', /^(?:pln\/tm|plan\/term|plan term)$/],
  ['premiumAmount', /^(?:(?:modal|regular|due|inst|instalment|installment) ?)?premium(?: ?(?:amount|amt|due|amount due))?$|^instprem$/],
  ['frequency', /^(?:mod|mode|frequency|premium mode|payment mode|mode of payment|payment frequency|premium frequency)$/],
  ['dueDate', /^(?:duedt|due date|premium due date|next premium due date|next due date|fup date|first unpaid premium date)$/],
  ['dueMonth', /^fup$/],
  ['dueCount', /^due$/],
  ['flag', /^flg$/],
  ['taxAmount', /^gst$/],
  ['totalPremium', /^totprem$/],
  ['estimatedCommission', /^estcom$/],
  ['riskDate', /^risk date$/],
  ['branchCode', /^cbo$/],
  ['adjustmentDate', /^adj ?date$/],
  ['commencementDate', /^(?:commencement date|date of commencement|doc)$/],
  ['maturityDate', /^(?:maturity date|date of maturity|dom)$/],
  ['sumAssured', /^(?:sum assured|sum assurance|sa)$/],
  ['status', /^(?:policy status|status)$/],
  ['commissionAmount', /^(?:commn|commission|commission amount|commission amt|comm amount|comm amt|net comm|net commission|total commission)$/],
  ['description', /^description$/],
  ['paymentAmount', /^payment$/],
  ['recoveryAmount', /^recovery$/],
  ['serialNumber', /^(?:sno|slno|srno)$/],
  ['paidAmount', /^(?:paid amount|amount paid|premium paid|payment amount)$/],
  ['paymentDate', /^(?:payment date|paid date|date of payment|date paid)$/],
  ['email', /^(?:email|email address|contact email)$/],
  ['phone', /^(?:mobile|mobile number|phone|phone number|contact number)$/]
];
const normalize = s => String(s || '').toLowerCase().replace(/[.:()]/g, '').replace(/\s+/g, ' ').trim();

// Older imports kept recognized column headings in `extra`.
export function activityFields(input, reportType) {
  const fields = { ...input };
  const extra = { ...fields.extra };
  for (const [label, value] of Object.entries(extra)) {
    const key = headings.find(([, re]) => re.test(normalize(label)))?.[0];
    if (!key || value == null || value === '') continue;
    fields[key] = value;
    delete extra[label];
  }
  if (Object.keys(extra).length) fields.extra = extra;
  else delete fields.extra;
  if (reportType === 'Commission bill' && fields.recordType !== 'commission-summary' && !fields.description) {
    if (fields.premiumAmount && !fields.paidAmount) fields.paidAmount = fields.premiumAmount;
    delete fields.premiumAmount;
    if (fields.dueDate && !fields.reportDueDate) fields.reportDueDate = fields.dueDate;
    delete fields.dueDate;
  }
  return fields;
}

// Bill summaries describe the agent's accounting rather than a policyholder.
export function isClientActivity(input, reportType) {
  const fields = activityFields(input, reportType);
  return fields.recordType !== 'commission-summary' && /^\d{9,10}$/.test(String(fields.policyNumber || '').trim());
}

// Only policyholder information belongs in a client portfolio.
export function clientActivityFields(input, reportType) {
  const f = activityFields(input, reportType);
  const common = ['planTerm','planName','frequency','commencementDate','maturityDate','sumAssured','status'];
  const specific = reportType === 'Premium due list'
    ? ['dueDate','dueMonth','flag','premiumAmount','dueCount','taxAmount','totalPremium']
    : reportType === 'Commission bill'
      ? ['reportDueDate','paidAmount','adjustmentDate']
      : ['Premium receipt','Renewal','Maturity','Claim'].includes(reportType)
        ? ['dueDate','dueMonth','premiumAmount','paymentDate','paymentAmount'] : [];
  return Object.fromEntries([...common, ...specific].filter(k => f[k] != null && f[k] !== '').map(k => [k, f[k]]));
}
// PDF text items sometimes contain several adjacent column headings.
const headerPattern = /\b(?:Name of (?:the )?Assured|Name of Life Assured|PH Name|Client Name|Customer Name|Policy\s*(?:No\.?|Number)|Premium Due Date|Premium Amount|Pln\/Tm|D\.?O\.?C\.?|DueDt|Risk Date|Adj\.?\s*Date|InstPrem|TotPrem|EstCom|Commn\.?|CBO|FUP|Flg|Mod|Due Date|Due|GST|S\.?No\.?|Description|Premium|Commission|Payment|Recovery)\b/gi;
function splitHeaders(cells) {
  const parts = [];
  for (const cell of cells) {
    const matches = [...cell.text.matchAll(headerPattern)];
    if (!matches.length) { parts.push(cell); continue; }
    for (const m of matches) {
      const width = cell.end - cell.x, x = cell.x + width * m.index / cell.text.length;
      parts.push({ x, end: x + width * m[0].length / cell.text.length, text: m[0] });
    }
  }
  return parts;
}
// LIC's two standard layouts also appear as a single text item per row.
// Match the full sequence of columns so missing flags cannot shift amounts.
function licDetailRows(lines) {
  const text = lines.map(c => c.map(p => p.text).join(' ').replace(/\s+/g, ' ').trim());
  const header = text.join(' ').toLowerCase().replace(/[^a-z0-9]/g, '');
  const premium = header.includes('policy no'.replace(/\s/g,'')) && header.includes('nameofassured') && header.includes('instprem') && header.includes('estcom');
  const commission = header.includes('phname') && header.includes('policyno') && header.includes('riskdate');
  if (!premium && !commission) return [];
  const result = [];
  for (const line of text) {
    const p = premium && line.match(/^(?:\d{1,5}[.)]?\s+)?(\d{9,10})\s+([\p{L}][\p{L} .’'()\-]+?)\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2,4}[-/]\d{1,3})\s+(Qly|Hly|Yly|Mly|Monthly|Yearly|Half-Yearly|Quarterly)\s+(\d{2}\/\d{4})\s+(?:([A-Z]{1,4})\s+)?([\d,]+(?:\.\d+)?)\s+(\d+)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)$/iu);
    if (p) {
      const serial = line.match(/^(\d{1,5})[.)]?\s+\d{9,10}\b/);
      result.push({ recordType: 'premium-due', ...(serial ? { serialNumber: serial[1] } : {}), policyNumber: p[1], clientName: p[2].trim(), commencementDate: p[3],
        planTerm: p[4], frequency: p[5], dueMonth: p[6], flag: p[7] || '', premiumAmount: p[8], dueCount: p[9],
        taxAmount: p[10], totalPremium: p[11], estimatedCommission: p[12] });
      continue;
    }
    const c = commission && line.match(/^(?:\d{1,5}[.)]?\s+)?([\p{L}][\p{L} .’'()\-]+?)\s+(\d{9,10})\s+(\d{2,4}[-/]\d{1,3})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+([A-Z0-9]{2,8})\s+(\d{2}\/\d{2}\/\d{4})\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)$/iu);
    const serial = line.match(/^(\d{1,5})[.)]?\s+/);
    if (c) result.push({ recordType: 'commission-detail', ...(serial ? { serialNumber: serial[1] } : {}), clientName: c[1].trim(), policyNumber: c[2], planTerm: c[3],
      reportDueDate: c[4], riskDate: c[5], branchCode: c[6], adjustmentDate: c[7], paidAmount: c[8], commissionAmount: c[9] });
  }
  return result.slice(0, 3000);
}
function licSummaryRows(lines) {
  let section = null;
  const result = [];
  for (const cells of lines) {
    const line = cells.map(c => c.text).join(' ').replace(/\s+/g, ' ').trim();
    const compact = line.toLowerCase().replace(/[^a-z]/g, '');
    if (compact.includes('description') && compact.includes('premium') && compact.includes('commission')) {
      section = ['premiumAmount', 'commissionAmount']; continue;
    }
    if (compact.includes('description') && compact.includes('payment') && compact.includes('recovery')) {
      section = ['paymentAmount', 'recoveryAmount']; continue;
    }
    if (compact.includes('policyno') || compact.includes('phname') || compact.includes('nameofassured')) { section = null; continue; }
    if (!section) continue;
    const match = line.match(/^(\d{1,3})[.)]?\s+(.+?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)$/);
    if (match) result.push({ recordType: 'commission-summary', serialNumber: match[1], description: match[2],
      [section[0]]: match[3], [section[1]]: match[4] });
  }
  return result;
}
export function layoutSummary(lines) {
  const knownWords = ['policy','number','no','name','life','assured','client','customer','premium','date','commission','mode','plan','amount','due'];
  const headers = [], policyShapes = [];
  for (const cells of lines) {
    const line = cells.map(c => c.text).join(' ');
    if (/\b\d{9,10}\b/.test(line) && policyShapes.length < 3) {
      policyShapes.push(cells.map(c => /^\d{9,10}$/.test(c.text) ? 'policy' : /^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(c.text) ? 'date' : /^\d+$/.test(c.text) ? 'number' : 'text'));
    }
    const words = line.toLowerCase().match(/[a-z]+/g) || [];
    if (words.includes('policy') && words.some(w => ['name','number','no'].includes(w)) && headers.length < 5) {
      headers.push({ cells: cells.length, words: words.filter(w => knownWords.includes(w)),
        mapped: cells.map(c => headings.find(([,re]) => re.test(normalize(c.text)))?.[0] || '-') });
    }
  }
  return { headers, policyShapes };
}
export function pdfLines(content) {
  const lines = [];
  for (const item of content.items || []) {
    if (!item.str?.trim() || !item.transform) continue;
    const [, , , , x, y] = item.transform;
    let line = lines.find(l => Math.abs(l.y - y) < 3);
    if (!line) { line = { y, parts: [] }; lines.push(line); }
    const width = Number(item.width) || item.str.length * 5;
    for (const match of item.str.matchAll(/\S(?:.*?\S)?(?=\s{2,}|\s*$)/g)) {
      const start = x + width * match.index / item.str.length;
      line.parts.push({ x: start, end: start + width * match[0].length / item.str.length, text: match[0] });
    }
  }
  return lines.sort((a,b) => b.y-a.y).map(line => {
    const cells = [];
    for (const p of line.parts.sort((a,b) => a.x-b.x)) {
      const last = cells.at(-1);
      if (last && p.x - last.end < 5) { last.text += ' ' + p.text; last.end = Math.max(last.end, p.end); }
      else cells.push({ ...p });
    }
    return cells;
  });
}
export function tableRows(lines, includeContact = false) {
  let columns = null;
  const rows = [];
  const hasPolicyHeader = lines.some(cells => /\bpolicy\b/i.test(cells.map(c => c.text).join(' ')));
  const hasNameHeader = lines.some(cells => /\b(?:name|life assured)\b/i.test(cells.map(c => c.text).join(' ')));
  for (const cells of lines) {
    const split = splitHeaders(cells);
    const map = list => list.map(c => ({ ...c, key: headings.find(([, re]) => re.test(normalize(c.text)))?.[0] }));
    const splitMapped = map(split);
    const splitKeys = splitMapped.map(c => c.key).filter(Boolean);
    const originalMapped = map(cells);
    const originalKeys = originalMapped.map(c => c.key).filter(Boolean);
    const mapped = originalKeys.includes('policyNumber') && originalKeys.length >= 3 ? originalMapped : splitKeys.length >= 3 ? splitMapped : originalMapped;
    const keys = mapped.map(c => c.key).filter(Boolean);
    if ((keys.includes('policyNumber') && keys.length >= 2) ||
        (keys.includes('description') && keys.some(k => ['premiumAmount','commissionAmount','paymentAmount','recoveryAmount'].includes(k)))) {
      columns = mapped; continue;
    }
    if (!columns || !cells.length) continue;
    const policyColumn = columns.findIndex(c => c.key === 'policyNumber');
    const assigned = columns.map(() => []);
    for (const cell of cells) {
      const center = (cell.x + cell.end) / 2;
      let best = 0, distance = Infinity;
      columns.forEach((c, i) => {
        const d = Math.abs(center - (c.x + c.end) / 2);
        if (d < distance) { distance = d; best = i; }
      });
      assigned[best].push(cell.text);
    }
    const policy = policyColumn >= 0 ? assigned[policyColumn].join('').trim() : '';
    if (policyColumn >= 0 && !/^\d{9,10}$/.test(policy)) continue;
    if (policyColumn < 0 && !columns.some((c,i) => c.key === 'description' && /[\p{L}]/u.test(assigned[i].join(' ')))) continue;
    const fields = {}, extra = {};
    columns.forEach((c, i) => {
      const value = assigned[i].join(' ').trim().slice(0, 160);
      if (!value || (!includeContact && ['email','phone'].includes(c.key))) return;
      if (c.key) fields[c.key] = value;
      else if (c.text.length < 60 && (includeContact || !/email|e-mail|phone|mobile|contact/i.test(c.text))) extra[c.text] = value;
    });
    if (policy) fields.policyNumber = policy;
    if (policyColumn < 0) {
      if (!['premiumAmount','commissionAmount','paymentAmount','recoveryAmount'].some(k => /^[-\d,.]+$/.test(fields[k] || ''))) continue;
      fields.recordType = 'commission-summary';
    } else if (columns.some(c => c.key === 'estimatedCommission')) {
      fields.recordType = 'premium-due';
    } else if (columns.some(c => c.key === 'commissionAmount')) {
      fields.recordType = 'commission-detail';
      if (fields.premiumAmount) { fields.paidAmount = fields.premiumAmount; delete fields.premiumAmount; }
      if (fields.dueDate) { fields.reportDueDate = fields.dueDate; delete fields.dueDate; }
    }
    if (fields.clientName && !/[\p{L}]/u.test(fields.clientName)) delete fields.clientName;
    if (Object.keys(extra).length) fields.extra = extra;
    rows.push(fields);
    if (rows.length >= 3000) break;
  }
  // Some LIC bills place the heading over multiple lines and combine the row
  // into a single PDF text item. The name precedes the policy number there.
  if (hasPolicyHeader && hasNameHeader) {
    const found = new Set(rows.map(r => r.policyNumber));
    for (const cells of lines) {
      const line = cells.map(c => c.text).join(' ').replace(/\s+/g, ' ').trim();
      const match = line.match(/^(?:\d{1,5}[.)]?\s+)?([\p{L}][\p{L} .'-]{1,79}?)\s+(\d{9,10})(?:\s+(.+))?$/u);
      if (!match || found.has(match[2])) continue;
      const fields = { clientName: match[1].trim(), policyNumber: match[2] };
      const tail = includeContact ? match[3] : match[3]?.replace(/\S+@\S+|\b\d{10}\b/g, '[redacted]');
      if (tail) fields.extra = { 'Additional source columns': tail.slice(0, 160) };
      rows.push(fields); found.add(match[2]);
      if (rows.length >= 3000) break;
    }
  }
  const specific = licDetailRows(lines);
  const summaries = licSummaryRows(lines);
  if (!specific.length && !summaries.length) return rows;
  const policies = new Set(specific.map(r => r.policyNumber));
  return [...rows.filter(r => r.policyNumber && !policies.has(r.policyNumber)), ...specific, ...summaries].slice(0, 3000);
}
