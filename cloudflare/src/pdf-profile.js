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
