export function demoPayments(now = new Date()) {
  const names = ['Ananya Sharma', 'Rajesh Mehta', 'Priya Nair', 'Vikram Patel', 'Neha Kapoor', 'Arjun Verma', 'Meera Iyer', 'Sanjay Rao', 'Kavya Singh', 'Rohit Das', 'Pooja Joshi', 'Amit Shah'];
  const amounts = [24500, 18200, 32000, 15600, 28400, 22500, 41000, 17300, 26800, 19500, 35000, 21200];
  const plans = ['Jeevan Anand', 'Jeevan Labh', 'New Endowment Plan', 'Jeevan Umang'];
  const rows = [];
  for (let month = 0; month < 6; month++) {
    const count = month === 0 ? 12 : 8 + month;
    for (let i = 0; i < count; i++) {
      const index = (i + month * 3) % names.length;
      const date = month === 0
        ? new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - Math.floor(i / 2)), 10, 30)
        : new Date(now.getFullYear(), now.getMonth() - month, Math.max(1, 27 - i * 2), 10, 30);
      rows.push({
        id: `demo-${month}-${i}`, name: names[index], amount: Math.round(amounts[index] * [1, 0.94, 0.83, 0.91, 0.74, 0.69][month] / 100) * 100,
        policy: `LIC-${74018200 + index * 137 + month * 17}`, plan: plans[index % plans.length],
        date: date.toISOString(), status: i === 3 && month === 0 ? 'Pending' : 'Received',
        source: 'Sample data', reference: `PAY-${830100 + month * 100 + i}`
      });
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

function decodeBody(data) {
  return data ? Buffer.from(data, 'base64url').toString('utf8') : '';
}

function bodyText(part) {
  if (!part) return '';
  if (part.filename) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) return decodeBody(part.body.data);
  const children = (part.parts || []).map(bodyText).filter(Boolean);
  if (children.length) return children.join('\n');
  if (part.mimeType === 'text/html' && part.body?.data) {
    return decodeBody(part.body.data).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '')
      .replace(/<\/(?:p|div|tr|li)>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ').replace(/&#8377;|&#x20b9;|&rupee;/gi, '₹').replace(/&amp;/gi, '&');
  }
  return '';
}

export function parsePayment(message) {
  const headers = Object.fromEntries((message.payload?.headers || []).map(h => [h.name.toLowerCase(), h.value]));
  const subject = headers.subject || '';
  const body = bodyText(message.payload).slice(0, 100000);
  const text = subject + '\n' + body;
  const field = (pattern) => text.match(pattern)?.[1]?.trim().slice(0, 100) || '';
  const amountText = field(/(?:₹|\bINR\s*|\bRs\.?\s*|(?:premium|amount|paid)\s*[:=-]\s*(?:₹|INR|Rs\.?)?\s*)([\d,]+(?:\.\d{1,2})?)/i);
  if (!amountText || !/\b(payment|premium|paid|receipt)\b/i.test(text)) return null;
  const amount = Number(amountText.replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const name = field(/(?:policyholder|customer|life assured|insured)(?:\s+name)?\s*[:=-]\s*([^\n\r;]+)/i);
  const policy = field(/policy\s*(?:number|no\.?|#|id)\s*[:=-]?\s*([A-Z0-9/-]{5,40})/i);
  const plan = field(/(?:plan|product)\s*(?:name)?\s*[:=-]\s*([^\n\r;]+)/i);
  const reference = field(/(?:transaction|receipt|payment)\s*(?:id|no\.?|number|ref(?:erence)?)\s*[:=#-]\s*([A-Z0-9/-]{4,50})/i);
  const uin = field(/\b(512[A-Z]\d{3}V\d{2})\b/i).toUpperCase();
  const planNo = field(/\bplan\s*(?:number|no\.?)\s*[:=#-]\s*(\d{1,5})\b/i);
  const timestamp = Number(message.internalDate);
  return {
    id: message.id, name: name || 'Unidentified customer', amount, policy: policy || 'Not found',
    plan: plan || 'Not found', reference: reference || 'Not found', uin, planNo,
    date: Number.isFinite(timestamp) && timestamp > 0 && timestamp < 8640000000000000 ? new Date(timestamp).toISOString() : new Date().toISOString(),
    status: 'Needs review', source: 'Gmail notification'
  };
}
