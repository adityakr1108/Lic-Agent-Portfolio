// Map only recognized headings. Unrecognized columns are retained with the source row.
const headings = [
  ['policyNumber', /^(?:policy|pol)\s*(?:no|number|num|#|id)$/],
  ['clientName', /^(?:(?:client|customer|policy ?holder|life assured|assured) ?name|name of (?:the )?(?:life assured|policy ?holder|client|customer)|life assured|name)$/],
  ['clientId', /^(?:client|customer) ?(?:id|code|no)$/],
  ['planName', /^(?:plan|product|policy) ?name$/],
  ['planNumber', /^(?:plan|table) ?(?:no|number)$/],
  ['premiumAmount', /^(?:(?:modal|regular|due|inst|instalment|installment) ?)?premium(?: ?(?:amount|amt|due|amount due))?$/],
  ['frequency', /^(?:mode|frequency|premium mode|payment mode|mode of payment|payment frequency|premium frequency)$/],
  ['dueDate', /^(?:due date|premium due date|next premium due date|next due date|fup|fup date|first unpaid premium date)$/],
  ['commencementDate', /^(?:commencement date|date of commencement|doc)$/],
  ['maturityDate', /^(?:maturity date|date of maturity|dom)$/],
  ['sumAssured', /^(?:sum assured|sum assurance|sa)$/],
  ['status', /^(?:policy status|status)$/],
  ['commissionAmount', /^(?:commission|commission amount|commission amt|comm amount|comm amt|net comm|net commission|total commission)$/],
  ['paidAmount', /^(?:paid amount|amount paid|premium paid|payment amount)$/],
  ['paymentDate', /^(?:payment date|paid date|date of payment|date paid)$/],
  ['email', /^(?:email|email address|contact email)$/],
  ['phone', /^(?:mobile|mobile number|phone|phone number|contact number)$/]
];
const normalize = s => String(s || '').toLowerCase().replace(/[.:()]/g, '').replace(/\s+/g, ' ').trim();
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
    const mapped = cells.map(c => ({ ...c, key: headings.find(([, re]) => re.test(normalize(c.text)))?.[0] }));
    const keys = mapped.map(c => c.key).filter(Boolean);
    if (keys.includes('policyNumber') && keys.length >= 2) { columns = mapped; continue; }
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
    const policy = assigned[policyColumn].join('').trim();
    if (!/^\d{9,10}$/.test(policy)) continue;
    const fields = {}, extra = {};
    columns.forEach((c, i) => {
      const value = assigned[i].join(' ').trim().slice(0, 160);
      if (!value || (!includeContact && ['email','phone'].includes(c.key))) return;
      if (c.key) fields[c.key] = value;
      else if (c.text.length < 60 && (includeContact || !/email|e-mail|phone|mobile|contact/i.test(c.text))) extra[c.text] = value;
    });
    fields.policyNumber = policy;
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
  return rows;
}
