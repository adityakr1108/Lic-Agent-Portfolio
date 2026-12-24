const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

export function extractFacts(raw, uin) {
  const t = clean(raw);
  if (!t.toUpperCase().includes(uin.toUpperCase())) return [];
  const facts = [];
  const add = (label, value) => { if (value && !facts.some(f => f.label === label)) facts.push({ label, value }); };
  const type = t.match(/Type of Insurance Policy\s+(.{3,85}?)\s+Part B/i);
  if (type) add('Product type', type[1].replace(/^\W+/, ''));
  const look = t.match(/Free Look Period\s+(\d{1,2})\s*Days/i);
  if (look) add('Free-look period', look[1] + ' days');
  const grace = t.match(/Grace period.{0,65}?(\d{1,2})\s*Days for Yearly, Half-yearly, Quarterly.{0,100}?(\d{1,2})\s*Days for Monthly/i);
  if (grace) add('Grace period', grace[1] + ' days for yearly, half-yearly or quarterly payments and ' + grace[2] + ' days for monthly payments');
  const multiple = t.match(/Sum Assured on Death is defined as Higher of Basic Sum Assured or (\d+(?:\.\d+)?) times of Annualized Premium/i);
  if (multiple) add('Death cover basis', 'Higher of basic sum assured or ' + multiple[1] + ' × annualized premium');
  if (/Sum Assured on Maturity: Sum Assured on Maturity is equal to Basic Sum Assured/i.test(t)) add('Maturity base', 'Basic sum assured');
  const floor = t.match(/Death Benefit shall not be less than (\d+(?:\.\d+)?)% of total premiums paid/i);
  if (floor) add('Death benefit floor', floor[1] + '% of total premiums paid, subject to policy conditions');
  const suicide = t.match(/Suicide Exclusion:.{0,350}?within (\d{1,2}) months/i);
  if (suicide) add('Suicide exclusion window', suicide[1] + ' months. Check commencement and revival conditions.');
  const surrender = t.match(/Guaranteed Surrender Value on payment of atleast (\w+) full years/i);
  if (surrender) add('Guaranteed surrender value', 'Requires at least ' + surrender[1] + ' full years of premiums under the cited conditions');
  const benefitSection = label => {
    const match = t.match(new RegExp('Benefit payable on ' + label + ':?(.{0,600}?)(?:|-- \\d+ of|Benefit payable on|$)', 'i'));
    return match?.[1] || '';
  };
  const death = benefitSection('Death');
  if (death && /in-force/i.test(death) && /Sum Assured on Death/i.test(death)) {
    const parts = ['Sum assured on death'];
    if (/vested Simple Reversionary Bonuses/i.test(death)) parts.push('vested simple reversionary bonuses');
    if (/Final Additional Bonus/i.test(death)) parts.push('final additional bonus, if applicable');
    add('Death benefit components', parts.join(', ') + '. In-force conditions apply.');
  }
  const maturity = benefitSection('Maturity');
  if (maturity && /surviving/i.test(maturity) && /in-force/i.test(maturity)) {
    const parts = ['Payable on survival to maturity with the policy in force'];
    if (/Simple Reversionary Bonuses/i.test(maturity)) parts.push('vested simple reversionary bonuses may be included');
    if (/Final Additional Bonus/i.test(maturity)) parts.push('final additional bonus may be included');
    add('Maturity conditions', parts.join(', ') + '.');
  }
  const free = t.match(/free.look period (?:of |is )?(\d{1,2}) days/i);
  if (free && !facts.some(f => f.label === 'Free-look period')) add('Free-look period', free[1] + ' days');
  return facts;
}
export function extractEligibility(raw, uin) {
  const t = clean(raw);
  if (!uin || !t.toUpperCase().includes(uin.toUpperCase())) return [];
  const start = t.search(/Eligibility (?:Conditions|Criteria|Details)/i);
  if (start < 0) return [];
  const section = t.slice(start, start + 1800);
  const fields = [
    ['Minimum entry age', 'Minimum Age at Entry', 'age'], ['Maximum entry age', 'Maximum Age at Entry', 'age'],
    ['Minimum maturity age', 'Minimum Maturity Age', 'age'], ['Maximum maturity age', 'Maximum Maturity Age', 'age'],
    ['Minimum policy term', 'Minimum Policy Term', 'duration'], ['Maximum policy term', 'Maximum Policy Term', 'duration'],
    ['Minimum premium payment term', 'Minimum Premium Payment Term', 'duration'], ['Maximum premium payment term', 'Maximum Premium Payment Term', 'duration'],
    ['Minimum basic sum assured', 'Minimum Basic Sum Assured', 'money'], ['Maximum basic sum assured', 'Maximum Basic Sum Assured', 'money']
  ];
  const facts = [];
  for (const [label, phrase, kind] of fields) {
    const pattern = new RegExp(phrase + '\\s*(?:\\([^)]{1,35}\\))?\\s*[:–-]?\\s*(?:Rs\\.?|₹|\x60)?\\s*(No Limit|\\d[\\d,]*(?:\\.\\d+)?)\\s*(years?|months?)?\\s*(\\((?:completed|nearer birthday|last birthday)\\))?', 'i');
    const match = section.match(pattern);
    if (!match || (kind !== 'money' && !match[2])) continue;
    const value = match[1].toLowerCase() === 'no limit' ? 'No limit stated' :
      kind === 'money' ? '₹' + match[1] : [match[1], match[2], match[3] || ''].filter(Boolean).join(' ');
    facts.push({ label, value });
  }
  return facts;
}
