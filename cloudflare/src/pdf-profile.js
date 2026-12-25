const tidy = s => String(s || '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const labels = /^(minimum entry age|maximum entry age|minimum age at entry|maximum age at entry|minimum maturity age|maximum maturity age|minimum age at maturity|maximum age at maturity|minimum policy term|maximum policy term|minimum premium paying term|maximum premium paying term|minimum premium payment term|maximum premium payment term|premium paying term|premium payment term|minimum sum assured|maximum sum assured|minimum basic sum assured|maximum basic sum assured|basic sum assured|premium payment mode|mode of premium payment|premium payment modes|policy term|policy option|plan option|distribution channel|bonus type|sum assured on maturity|sum assured on death)\s*:+\s*(.+)$/i;
const section = /^(?:\d+\.|[A-Z]\.|[IVX]+\.)\s*(?:key features|eligibility conditions|benefits|death benefit|maturity benefit|participation in profits|options available|rider benefits|settlement option|premium payment|rebates|high sum assured rebate|mode rebate|surrender|loan|exclusions|suicide exclusion|tax benefits|other features|sample illustrative premium|benefit illustration)\b/i;

// Extract labelled facts and a page index. Keep each item tied to its brochure page.
export function extractBrochureProfile(pages, uin, source) {
  if (!uin || !pages.some(p => p.lines.join(' ').toUpperCase().includes(uin.toUpperCase()))) return { fields: [], sections: [], tables: [] };
  const fields = [], sections = [], tables = [];
  let illustrationStarted = false;
  for (const page of pages) {
    const lines = page.lines.map(tidy);
    for (let n = 0; n < page.lines.length && tables.length < 30; n++) {
      const split = s => s.split(' | ').map(v => v.trim());
      const columns = split(page.lines[n]);
      if (columns.length < 3 || columns.length > 40 || !columns.every(v => /^\d+$/.test(v))) continue;
      const rows = [];
      for (let j = n + 1; j < Math.min(page.lines.length, n + 151); j++) {
        const row = split(page.lines[j]);
        if (row.length !== columns.length + 1 || !row.every(v => /^\d+(?:\.\d+)?%?$/.test(v))) break;
        rows.push(row);
      }
      if (rows.length >= 2 && rows.some(row => row.some(v => v.endsWith('%')))) {
        const heading = lines.slice(Math.max(0, n - 8), n).findLast(v => /factor|rebate|rate|surrender/i.test(v)) || 'Published percentage table';
        tables.push({ heading, columns, rows, page: page.page, source });
        n += rows.length;
      }
    }
    for (let n = 0; n < lines.length; n++) {
      const line = lines[n].replace(/^(?:[a-z]\)|\d+\.)\s*/i, '');
      if (/\bBENEFIT ILLUSTRATION\b/i.test(lines[n])) illustrationStarted = true;
      const match = line.match(labels);
      if (!illustrationStarted && match && match[2].length <= 220 && !fields.some(f => f.label.toLowerCase() === match[1].toLowerCase())) {
        fields.push({ label: match[1][0].toUpperCase() + match[1].slice(1).toLowerCase(), value: match[2].replace(/^:+\s*/, ''), page: page.page, source });
      }
      if (section.test(lines[n]) && sections.length < 80) {
        const heading = lines[n].slice(0, 120);
        const parts = [];
        for (let j = n + 1; j < Math.min(lines.length, n + 9); j++) {
          if (section.test(lines[j]) || /^(?:\d+\.|[A-Z]\.)\s/.test(lines[j])) break;
          if (parts.join(' ').length + lines[j].length > 450) break;
          parts.push(lines[j]);
        }
        sections.push({ heading, excerpt: parts.join(' '), page: page.page, source });
      }
    }
  }
  return { fields, sections, tables };
}

// Preserve the source wording where a rule depends on the purchase channel.
export function extractPlanningRules(pages, uin, source) {
  const empty = { limits: {}, modes: [], options: [], riders: [], notes: [] };
  const text = pages.map(p => p.lines.map(tidy).join(' ')).join(' ').replace(/\s+/g, ' ');
  if (!/^\d{3}[A-Z]\d{3}V\d{2}$/i.test(uin || '') || !text.toUpperCase().includes(uin.toUpperCase())) return empty;
  const start = text.search(/Eligibility Conditions(?: and Other Restrictions)?/i);
  const end = start < 0 ? -1 : text.slice(start).search(/\b(?:\d+\.\s*)?Benefits\s*:/i);
  const eligibility = start < 0 ? '' : text.slice(start, end > 0 ? start + end : start + 1800);
  const rules = { ...empty, limits: {}, source };
  const ages = [...eligibility.matchAll(/\b(Minimum|Maximum) Age at\b/gi)];
  for (let i = 0; i < ages.length; i++) {
    const segment = eligibility.slice(ages[i].index, ages[i + 1]?.index ?? ages[i].index + 120).slice(0, 120);
    const kind = segment.match(/\b(entry|maturity)\b/i);
    const age = segment.match(/(\d+)\s*(years?|months?|days?)(?:\s*\(([^)]{1,45})\))?/i);
    if (!kind || !age) continue;
    const key = (ages[i][1].toLowerCase() === 'minimum' ? 'min' : 'max') + (kind[1].toLowerCase() === 'entry' ? 'Age' : 'MaturityAge');
    rules.limits[key] = { value: Number(age[1]), unit: age[2].toLowerCase(), basis: age[3] || '' };
  }
  for (const [label, key] of [['Minimum Policy Term', 'minTerm'], ['Maximum Policy Term', 'maxTerm']]) {
    const prefix = label.replace(/ Term$/, '');
    const m = eligibility.match(new RegExp(prefix + '\\s*(.{0,260}?)(?=\\b(?:Maximum Policy|Premium Payment Term|Minimum Sum|Basic Sum Assured|Date of commencement)\\b|$)', 'i'));
    if (!m) continue;
    const limited = m[1].match(/Limited Premium Payment\s*:\s*(\d+)\s*years?/i);
    const single = m[1].match(/Single Premium Payment\s*:\s*(\d+)\s*years?/i);
    const common = m[1].match(/^(?:\s*Term)?[:\s–-]*(\d+)\s*years?/i);
    if (limited || single || common) rules.limits[key] = {
      ...(limited && { limited: Number(limited[1]) }), ...(single && { single: Number(single[1]) }),
      ...(common && { all: Number(common[1]) })
    };
  }
  const termStart = eligibility.search(/Minimum Policy/i);
  if (termStart >= 0) {
    const section = eligibility.slice(termStart, termStart + 350);
    const limited = [...section.matchAll(/Limited Premium Payment\s*:\s*(\d+)\s*years?/gi)].map(m => Number(m[1]));
    const single = [...section.matchAll(/Single Premium Payment\s*:\s*(\d+)\s*years?/gi)].map(m => Number(m[1]));
    if (limited.length === 2 && single.length === 2) {
      rules.limits.minTerm = { limited: limited[0], single: single[0] };
      rules.limits.maxTerm = { limited: limited[1], single: single[1] };
    }
  }
  const maturity = eligibility.match(/\b(Minimum|Maximum) Maturity Age\s*[:–-]*\s*(\d+)\s*(years?)(?:\s*\(([^)]{1,45})\))?/gi) || [];
  for (const item of maturity) {
    const m = item.match(/(Minimum|Maximum) Maturity Age\s*[:–-]*\s*(\d+)\s*(years?)(?:\s*\(([^)]{1,45})\))?/i);
    rules.limits[(m[1].toLowerCase() === 'minimum' ? 'min' : 'max') + 'MaturityAge'] =
      { value: Number(m[2]), unit: m[3].toLowerCase(), basis: m[4] || '' };
  }
  const money = eligibility.match(/Minimum (?:Basic )?Sum[^₹\d]{0,30}(?:Rs\.?|₹|\x60)\s*([\d,]+)/i);
  if (money) rules.limits.minSum = Number(money[1].replaceAll(',', ''));
  let bandStart = text.search(/Basic Sum Assured Range/i);
  if (bandStart < 0 && /Basic Sum.{0,150}Multiples/i.test(text)) bandStart = text.search(/From Rs\./i);
  const moneyText = (bandStart >= 0 ? text.slice(bandStart, bandStart + 350) : eligibility).replace(/Rs\.?/gi, '').replace(/\/-/g, '');
  const multiple = moneyText.match(/From\s*([\d,]+)\s*to\s*([\d,]+)\s+([\d,]+)\s*above\s*([\d,]+)\s+([\d,]+)/i);
  if (multiple) {
    const n = i => Number(multiple[i].replaceAll(',', ''));
    rules.limits.sumBands = [{ min: n(1), max: n(2), step: n(3) }, { above: n(4), step: n(5) }];
  }
  if (!multiple && bandStart >= 0) {
    const interleaved = moneyText.match(/From\s+([\d,]+)\s+([\d,]+)\s+to\s+([\d,]+)\s+above\s+([\d,]+)\s+([\d,]+)/i);
    if (interleaved) {
      const n = i => Number(interleaved[i].replaceAll(',', ''));
      rules.limits.sumBands = [{ min: n(2), max: n(3), step: n(1) }, { above: n(5), step: n(4) }];
    }
  }
  if (!rules.limits.sumBands && bandStart >= 0) {
    const table = text.slice(bandStart, bandStart + 350);
    const amounts = [...table.matchAll(/([\d,]+)\/-/g)].map(m => Number(m[1].replaceAll(',', '')));
    if (/From Rs\./i.test(table) && /above Rs\./i.test(table) && amounts.length === 5
        && amounts[1] < amounts[2] && amounts[2] === amounts[4]) {
      rules.limits.sumBands = [{ min: amounts[1], max: amounts[2], step: amounts[0] }, { above: amounts[4], step: amounts[3] }];
    }
  }
  if (!rules.limits.sumBands) {
    const bands = pages.flatMap(p => p.lines).map(l => l.replaceAll('|', ' ').replace(/[₹\x60]/g, '').replace(/\s+/g, ' ').trim()
      .match(/^(From|Above)\s+([\d,]+)\/-\s*(?:to\s+([\d,]+)\/-)?\s*([\d,]+)\/-/i)).filter(Boolean);
    if (bands.length >= 2 && bands[0][1].toLowerCase() === 'from' && bands[0][3]) {
      rules.limits.sumBands = bands.map(m => m[1].toLowerCase() === 'from'
        ? { min: Number(m[2].replaceAll(',', '')), max: Number(m[3].replaceAll(',', '')), step: Number(m[4].replaceAll(',', '')) }
        : { above: Number(m[2].replaceAll(',', '')), step: Number(m[4].replaceAll(',', '')) });
    }
  }
  const pay = eligibility.match(/Limited Premium Payment\s*:\s*([\d, &]+)(?:\s*years?)?.{0,40}?Single Premium Payment\s*:\s*Single Pay/i);
  if (pay) rules.limits.payTerms = [...new Set(pay[1].match(/\d+/g).map(Number))];
  if (!pay && /premiums? can be paid regularly.{0,180}over the Policy Term/i.test(text))
    rules.limits.payTermEqualsPolicyTerm = true;
  const modeSection = text.match(/PREMIUM CONVERSION FACTORS(.{0,850}?)(?=\b(?:\d+\.\s*)?REBATES\s*:|$)/i)?.[1] || '';
  for (const [label, key] of [['Yearly', 'yearly'], ['Half-yearly', 'half'], ['Quarterly', 'quarter'], ['Monthly', 'month']]) {
    const m = modeSection.match(new RegExp('\\b' + label + '\\s+(\\d+\\.\\d{3,6})', 'i'));
    if (m) rules.modes.push({ key, factor: Number(m[1]) });
  }
  const ga = text.match(/Guaranteed Additions shall accrue at the rate of Rs\.?\s*(\d+(?:\.\d+)?)\s*per thousand Basic Sum Assured/i);
  if (ga) rules.guaranteedAdditionPerThousand = Number(ga[1]);
  if (/Sum Assured on Maturity[”"']?\s*(?:is\s+)?equal(?:s|\s+to)?\s+(?:the\s+)?Basic Sum Assured/i.test(text))
    rules.maturityBaseIsSumAssured = true;
  const rider = text.match(/LIC[’']s Premium Waiver Benefit Rider\s*\(UIN:\s*([A-Z0-9]+)\)/i);
  if (rider && /available under Limited Premium payment/i.test(text)) {
    rules.riders.push({ key: 'premium-waiver', label: 'Premium Waiver Benefit Rider', uin: rider[1],
      paymentType: 'limited', excludedChannels: /No rider shall be available[^.]{0,150}POSP/i.test(text) ? ['POSP-LI/CPSC-SPV'] : [] });
  }
  if (!rules.riders.length) {
    const section = text.match(/Rider Benefits\s*:\s*(.{0,6000}?)(?=\bII\.\s*(?:Option|Settlement)|\b\d+\.\s*(?:Payment of Premiums|Grace Period)|$)/i)?.[1] || '';
    if (/optional riders?.{0,100}available under this plan/i.test(section)) {
      for (const m of section.matchAll(/LIC[’']s\s+([A-Za-z ]{4,85}Rider)\s*\(UIN:\s*([A-Z0-9]+)\)/gi)) {
        if (!rules.riders.some(r => r.uin === m[2])) rules.riders.push({ key: m[2], uin: m[2], label: m[1].trim() });
      }
      if (/either of.{0,160}Accidental Death and Disability Benefit Rider.{0,80}Accident Benefit Rider/i.test(section)) {
        for (const r of rules.riders.filter(r => /Accidental Death and Disability Benefit Rider|^Accident Benefit Rider$/i.test(r.label)))
          r.exclusiveGroup = 'accident';
      }
    }
  }
  const settlement = text.match(/Settlement Option is an option to receive Maturity Benefit in instalments over a period of (\d+)\s+or\s+(\d+)\s+or\s+(\d+)\s+years/i);
  if (settlement) rules.maturitySettlementTerms = settlement.slice(1).map(Number);
  // These four options are explicitly defined by this product's death-benefit table.
  if (/Option I\s+Higher of.{0,180}7 times/i.test(text) && /Option II\s+Higher of.{0,180}10 times/i.test(text)
      && /Option III\s+Higher of.{0,180}1\.25 times/i.test(text) && /Option IV\s+10 times of Single Premium/i.test(text)) {
    rules.options = [
      { key: 'I', label: 'Option I · Higher of 7× annualized premium or sum assured', paymentType: 'limited' },
      { key: 'II', label: 'Option II · Higher of 10× annualized premium or sum assured', paymentType: 'limited' },
      { key: 'III', label: 'Option III · Higher of 1.25× single premium or sum assured', paymentType: 'single' },
      { key: 'IV', label: 'Option IV · 10× single premium', paymentType: 'single', excludedChannels: ['POSP-LI/CPSC-SPV'] }
    ];
  }
  if (/Maximum Policy Term:\s*20 years/i.test(text) && /POSP-LI|CPSC-SPV/i.test(text))
    rules.notes.push('POSP-LI/CPSC-SPV: maximum policy term 20 years and death cover ₹25 lakh, subject to underwriting.');
  return rules;
}
