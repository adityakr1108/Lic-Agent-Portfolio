const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const cells = line => String(line || '').split(' | ').map(clean).filter(Boolean);
const number = s => /^\d[\d,]*(?:\.\d+)?$/.test(s) ? Number(s.replaceAll(',', '')) : null;

// Preserve PDF coordinates so table columns survive text extraction.
export function pageLines(items) {
  const lines = new Map();
  for (const item of items) {
    if (!item.str?.trim() || !item.transform) continue;
    const y = Math.round(item.transform[5] / 2) * 2;
    if (!lines.has(y)) lines.set(y, []);
    lines.get(y).push({ x: item.transform[4], text: item.str.trim() });
  }
  return [...lines].sort((a, b) => b[0] - a[0]).map(([, items]) =>
    items.sort((a, b) => a.x - b.x).map(i => i.text).join(' | '));
}

export function extractPremiumData(pages, uin, source) {
  const result = { examples: [], illustrations: [] };
  if (!uin || !pages.map(p => p.lines.join(' ')).join(' ').toUpperCase().includes(uin.toUpperCase())) return result;
  // Amritbaal publishes separate columns for each death-benefit option.
  // Keep the illustration's age, sum, term and channel attached to every value.
  if (/^512N365V\d+$/i.test(uin)) {
    const lines = pages.flatMap(p => p.lines.map(line => ({ page: p.page, text: clean(line.replaceAll(' | ', ' ')) })));
    const start = lines.findIndex(l => /SAMPLE ILLUSTRATIVE PREMIUM/i.test(l.text));
    const stop = lines.findIndex((l, i) => i > start && /PREMIUM CONVERSION FACTORS|SAMPLE BENEFIT ILLUSTRATION/i.test(l.text));
    if (start >= 0 && stop > start) {
      const block = lines.slice(start, stop);
      const context = block.map(l => l.text).join(' ');
      const age = context.match(/Standard lives aged (\d+) years/i);
      const term = context.match(/policy term (\d+) years/i);
      const sum = context.match(/Basic Sum Assured of Rs\.?\s*([\d.]+)\s*Lakh/i);
      const channel = /Offline sales/i.test(context) ? 'offline' : null;
      const limited = /Annual Premium.*Option I\s+Option II/i.test(context);
      const single = /Single Premium.*Option III\s+Option IV/i.test(context);
      if (age && term && sum && channel && limited && single) {
        for (const row of block) {
          const m = row.text.match(/^(\d+|Single Pay)\s+([\d,]+)\s+([\d,]+)$/i);
          if (!m) continue;
          const isSingle = /^Single/i.test(m[1]);
          for (const [i, premium] of [m[2], m[3]].entries()) {
            result.examples.push({ uin, age: Number(age[1]), term: Number(term[1]),
              pay: isSingle ? 1 : Number(m[1]), sumAssured: Number(sum[1]) * 100000,
              frequency: isSingle ? 'single' : 'yearly', premium: number(premium),
              option: (isSingle ? ['III', 'IV'] : ['I', 'II'])[i],
              paymentType: isSingle ? 'single' : 'limited', channel, source, page: row.page });
          }
        }
      }
    }
  }
  let illustration = null, inIllustration = false;
  for (const [pageIndex, page] of pages.entries()) {
    const lines = page.lines, text = lines.join(' ');
    if (lines.some(l => /\bBenefit Illustration\s*:?\s*$/i.test(l))) {
      illustration = { uin, source, page: page.page, channel: null, age: null, term: null,
        pay: null, frequency: null, sumAssured: null, basePremium: null, tables: [] };
      result.illustrations.push(illustration);
      inIllustration = true;
    }
    const sample = lines.findIndex(l => /Sample Illustrative Premium/i.test(l));
    // Single-premium tables can continue onto the next PDF page.
    if (sample >= 0 && /sample illustrative single premium/i.test(text) && /(?:Rs\.?\s*1\s*lakh|₹\s*1\s*lakh)/i.test(text) && /standard lives/i.test(text)) {
      const ageHeader = lines.findIndex((l, i) => i > sample && /Age\s*\(nbd\)/i.test(l));
      const terms = ageHeader >= 0 ? cells(lines[ageHeader + 1]).map(number) : [];
      if (terms.length > 1 && terms.every(t => t && t <= 100)) {
        const candidates = [...lines.slice(ageHeader + 2), ...(pages[pageIndex + 1]?.lines || []).slice(0, 10)];
        for (const line of candidates) {
          const values = cells(line).map(number);
          if (values.length !== terms.length + 1 || !values[0] || values[0] > 100) continue;
          values.slice(1).forEach((premium, i) => {
            if (premium > 0) result.examples.push({ uin, age: values[0], term: terms[i], pay: 1,
              sumAssured: 100000, frequency: 'single', premium, source, page: page.page });
          });
        }
      }
    }
    const sampleText = text.replaceAll('|', ' ').replace(/\s+/g, ' ');
    const sampleSum = sampleText.match(/(?:Basic )?Sum Assured of\s*(?:Rs\.?|₹|\x60)?\s*(\d+(?:\.\d+)?)\s*lakhs?/i);
    const regularPay = /premiums?.{0,180}over the Policy Term/i.test(sampleText);
    if (sample >= 0 && sampleSum && /standard lives/i.test(sampleText)
        && (/annual/i.test(sampleText) || /AGE\s*\/\s*TERM/i.test(sampleText))) {
      const header = lines.findIndex(l => /AGE\s*\/\s*TERM|^AGE\s*\|\s*\d/i.test(l));
      if (header >= 0) {
        const terms = /\(in\b/i.test(lines[header])
          ? (lines[header].match(/\b\d{1,2}\s*\(in\b/gi) || []).map(v => parseInt(v))
          : cells(lines[header]).slice(1).map(number).filter(v => v !== null);
        const pptLine = lines.slice(header + 1, header + 5).find(l => /PPT\s*=/i.test(l));
        const pays = pptLine ? [...pptLine.matchAll(/PPT\s*=\s*(\d{1,2})/gi)].map(m => Number(m[1])) : [];
        if (terms.length && (!pays.length || pays.length === terms.length)) {
          for (const line of lines.slice(header + 1, header + 12)) {
            const parts = cells(line);
            if (parts.some(v => number(v) === null && !/^[—–-]$/.test(v))) continue;
            const values = parts.map(number);
            if (values.length < 2 || values[0] == null || values[0] < 1 || values[0] > 100
                || values.length > terms.length + 1) continue;
            const age = values[0];
            values.slice(1).forEach((premium, i) => {
              if (premium > 0) result.examples.push({ uin, age, term: terms[i], pay: pays[i] || (regularPay ? terms[i] : null),
                sumAssured: Number(sampleSum[1]) * 100000, frequency: 'yearly', premium, source, page: page.page });
            });
          }
        }
      }
    }
    if (!inIllustration || !illustration) continue;
    const ageLine = lines.find(l => /^Age:\s*\|\s*\d+/i.test(l));
    const term = text.match(/Policy Term:\s*\|?\s*(\d+)/i);
    const pay = text.match(/Premium Payment Term:\s*\|?\s*(\d+)/i);
    const mode = text.match(/(?:Mode of premium payment|Mode of payment of premium):?\s*\|?\s*(Yearly|Half.yearly|Quarterly|Monthly|Single)/i);
    const channel = text.match(/Distribution Channel\s*\|?\s*(Offline|Online)/i);
    if (ageLine && illustration.age === null) illustration.age = Number(ageLine.match(/\d+/)[0]);
    if (term) illustration.term = Number(term[1]);
    if (pay) illustration.pay = Number(pay[1]);
    if (mode) { illustration.frequency = mode[1]; if (/^Single$/i.test(mode[1])) illustration.pay = 1; }
    if (channel) illustration.channel = channel[1];
    if (/Policy Details/i.test(text) && /Basic Sum/i.test(text)) {
      const i = lines.findIndex(l => /Basic Sum/i.test(l));
      const nearby = lines.slice(i, i + 3).flatMap(cells).find(c => /^\d[\d,]+$/.test(c));
      if (nearby) illustration.sumAssured = number(nearby);
    }
    if (/Amount of Instalment|Instalment Premium for/i.test(text)) {
      const premium = lines.find(l => /^\d[\d,]*\.\d{2}$/.test(l));
      if (premium) illustration.basePremium = number(premium);
    }
    const single = text.match(/Amount of Single Premium\s*:\s*\|?\s*([\d,]+\.\d{2})/i);
    if (single) illustration.basePremium = number(single[1]);
    for (let i = 0; i < lines.length; i++) {
      const cols = cells(lines[i]).map(number);
      if (cols.length < 5 || cols.some(v => v === null) || !cols.every((v, j) => v === cols[0] + j)
          || cols[0] < 1 || cols.at(-1) > 40) continue;
      const rows = [];
      for (const line of lines.slice(i + 1, i + 101)) {
        const values = cells(line).map(number);
        if (values.length !== cols.length || values.some(v => v === null)) break;
        rows.push(values);
      }
      if (rows.length) illustration.tables.push({ page: page.page, columns: cols, rows });
    }
    if (page.page - illustration.page >= 5 || /Grievance Redressal Mechanism/i.test(text)) inIllustration = false;
  }
  result.illustrations = result.illustrations.filter(i => i.age && i.term && i.pay);
  return result;
}
