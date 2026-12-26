// Input constraints mirrored from the independent calculator's published plan
// pages. These are eligibility hints, not official LIC underwriting rules.
export const premiumPlanRules = {
  '714': { minAge: 8, maxAge: 55, minSum: 200000, terms: { min: 12, max: 35 }, maxMaturityAge: 75, sumBands: [{ min: 200000, max: Infinity, step: 1 }], riders: ['adbd', 'term', 'pwb'] },
  '715': { minAge: 18, maxAge: 50, minSum: 200000, terms: { min: 15, max: 35 }, maxMaturityAge: 75, sumBands: [{ min: 200000, max: Infinity, step: 1 }], riders: ['adbd', 'term'] },
  '720': { minAge: 13, maxAge: 50, minSum: 200000, terms: { allowed: [20] }, sumBands: [{ min: 200000, max: Infinity, step: 1 }], riders: ['adbd', 'term'] },
  '721': { minAge: 13, maxAge: 45, minSum: 200000, terms: { allowed: [25] }, sumBands: [{ min: 200000, max: Infinity, step: 1 }], riders: ['adbd', 'term'] },
  '733': { minAge: 18, maxAge: 50, minSum: 200000, terms: { min: 13, max: 25 }, minMaturityAge: 31, maxMaturityAge: 65,
    sumBands: [{ min: 200000, max: 400000, step: 10000 }, { min: 400001, max: Infinity, step: 50000 }], riders: ['adbd', 'term'] },
  '736': { minAge: 8, maxSum: Infinity, minSum: 200000, terms: { allowed: [16, 21, 25] }, maxMaturityAge: 75,
    maxAgeByTerm: { 16: 59, 21: 54, 25: 50 }, sumBands: [{ min: 200000, max: 450000, step: 10000 }, { min: 450001, max: Infinity, step: 25000 }], riders: ['adbd', 'term', 'pwb'] },
  '745': { minAge: 0, minSum: 200000, periods: [15, 20, 25, 30], maxAgeByPeriod: { 15: 55, 20: 50, 25: 45, 30: 40 }, minAgeAtEndPeriod: 18, maxAgeAtEndPeriod: 70, sumBands: [
    { min: 200000, max: 450000, step: 25000 }, { min: 450001, max: 900000, step: 50000 }, { min: 900001, max: Infinity, step: 100000 }
  ], riders: ['adbd', 'term', 'pwb'] },
  '883': { minAge: 0, maxAge: 65, minSum: 500000, periods: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
    sumBands: [{ min: 500000, max: 2450000, step: 25000 }, { min: 2450001, max: Infinity, step: 50000 }], riders: ['adbd', 'term'] }
};

export function validatePremiumInputs(input) {
  const code = String(input.planCode || '').replace(/\D/g, '');
  const rule = premiumPlanRules[code];
  if (!rule) return 'Choose one of the eight supported plans.';
  const selectedAgeMax = rule.maxAgeByPeriod && Number.isInteger(input.calculatorPeriod) ? rule.maxAgeByPeriod[input.calculatorPeriod] : rule.maxAge;
  if (!Number.isInteger(input.age) || input.age < rule.minAge || (selectedAgeMax != null && input.age > selectedAgeMax)) {
    return 'Plan ' + code + ' accepts entry ages from ' + rule.minAge + ' to ' + (selectedAgeMax == null ? 'the plan limit' : selectedAgeMax) + ' years for the selected option.';
  }
  if (!Number.isFinite(input.sumAssured) || input.sumAssured < rule.minSum) return 'Plan ' + code + ' requires a sum assured of at least ₹' + rule.minSum.toLocaleString('en-IN') + '.';
  if (rule.terms) {
    const valid = rule.terms.allowed ? rule.terms.allowed.includes(input.term) : Number.isInteger(input.term) && input.term >= rule.terms.min && input.term <= rule.terms.max;
    if (!valid) return 'Plan ' + code + ' accepts policy terms of ' + (rule.terms.allowed ? rule.terms.allowed.join(', ') + ' years' : rule.terms.min + ' to ' + rule.terms.max + ' years') + '.';
    if (rule.maxAgeByTerm && input.age > rule.maxAgeByTerm[input.term]) return 'For Plan 736 with a ' + input.term + '-year term, entry age must be ' + rule.maxAgeByTerm[input.term] + ' years or younger.';
    if (rule.maxMaturityAge && input.age + input.term > rule.maxMaturityAge) return 'Plan ' + code + ' requires the age at maturity to be ' + rule.maxMaturityAge + ' years or younger.';
    if (rule.minMaturityAge && input.age + input.term < rule.minMaturityAge) return 'Plan ' + code + ' requires the age at maturity to be at least ' + rule.minMaturityAge + ' years.';
  }
  if (rule.periods) {
    if (!rule.periods.includes(input.calculatorPeriod)) return 'Plan ' + code + ' accepts ' + (code === '745' ? 'premium-paying terms' : 'guaranteed-addition periods') + ' of ' + rule.periods.join(', ') + ' years.';
    if (code === '745' && (input.age + input.calculatorPeriod < rule.minAgeAtEndPeriod || input.age + input.calculatorPeriod > rule.maxAgeAtEndPeriod)) {
      return 'For Plan 745, age at the end of the premium-paying term must be between 18 and 70 years.';
    }
  }
  if (Number.isFinite(input.sumAssured)) {
    const band = rule.sumBands.find(item => input.sumAssured >= item.min && input.sumAssured <= item.max);
    if (!band || input.sumAssured % band.step !== 0) return 'Plan ' + code + ' sum assured must follow the permitted amount increments shown for this plan.';
  }
  const unsupported = Object.entries(input.riders || {}).find(([key, enabled]) => enabled && !rule.riders.includes(key));
  if (unsupported) return 'The ' + ({ adbd: 'AD & DB', term: 'Term', pwb: 'PWB' }[unsupported[0]] || unsupported[0]) + ' rider is not offered for Plan ' + code + '.';
  if (input.riders?.pwb && (!Number.isInteger(input.proposerAge) || input.proposerAge < 18 || input.proposerAge > 100)) return 'Enter a proposer age from 18 to 100 years to use the PWB rider.';
  return null;
}

export function providerRiderFieldMatches(key, name, label = '', id = '') {
  const normalizedNames = [name, id].map(value => String(value || '').replace(/[^a-z0-9_]/gi, ''));
  const normalizedLabel = String(label || '');
  const aliases = {
    adbd: /^(?:adbd|addb|accidental(?:_benefit|_death_disability)?(?:_rider)?)$/i,
    term: /^(?:term(?:_assurance)?(?:_rider)?|termrider)$/i,
    pwb: /^(?:pwb|premium_waiver(?:_benefit)?(?:_rider)?)$/i
  };
  if (!aliases[key]) return false;
  if (normalizedNames.some(value => aliases[key].test(value))) return true;
  if (key === 'adbd' && normalizedNames.some(value => /(?:^|_)(?:adbd|addb)(?:_|$)|accidental/i.test(value))) return true;
  if (key === 'term' && normalizedNames.some(value => /term/.test(value) && /(?:rider|assurance|cover)/.test(value))) return true;
  if (key === 'pwb' && normalizedNames.some(value => /(?:^|_)pwb(?:_|$)|premium.?waiver/i.test(value))) return true;
  if (key === 'adbd') return /(?:AD\s*(?:&|and)\s*DB|accidental.{0,35}(?:death|disability))/i.test(normalizedLabel);
  if (key === 'term') return /term\s+(?:assurance\s+)?rider|term.{0,24}rider|rider.{0,24}term/i.test(normalizedLabel);
  return /(?:\bPWB\b|premium\s+waiver)/i.test(normalizedLabel);
}

export function extractProviderRiderInputs(html) {
  const attr = (tag, name) => {
    const match = String(tag || '').match(new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))', 'i'));
    return match ? (match[1] ?? match[2] ?? match[3] ?? '') : '';
  };
  const tags = String(html || '').match(/<input\b(?=[^>]*\btype\s*=\s*(?:["']checkbox["']|checkbox\b))[^>]*>/gi) || [];
  return tags.map(tag => {
    const name = attr(tag, 'name'), id = attr(tag, 'id');
    if (!name) return null;
    let label = '';
    if (id) {
      const associated = [...String(html).matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/gi)]
        .find(([, opening]) => attr('<label ' + opening + '>', 'for') === id);
      if (associated) label = associated[2];
    }
    if (!label) {
      const inputIndex = String(html).indexOf(tag);
      const labelStart = String(html).lastIndexOf('<label', inputIndex);
      const labelEnd = String(html).indexOf('</label>', inputIndex);
      if (labelStart >= 0 && inputIndex - labelStart < 500 && labelEnd > inputIndex) label = String(html).slice(labelStart, labelEnd + 8);
    }
    return { name, id, value: attr(tag, 'value') || '1', label: label.replace(/<[^>]*>/g, ' ').replace(/&amp;/gi, '&').replace(/\s+/g, ' ') };
  }).filter(Boolean);
}
