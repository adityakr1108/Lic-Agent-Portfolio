/**
 * Curated, version-specific premium rates. Add rows only after verifying the
 * applicable LIC rate schedule and all conditions. See docs/premium-rates.md.
 * Rates are effective base premiums per ₹1,000 BSA for the stated mode,
 * including any applicable mode and sum-assured adjustments.
 */
export const premiumTables = [];

export function tablePremium(rows, { uin, age, term, pay, frequency, sum }) {
  if (!uin || !Number.isInteger(age) || !Number.isInteger(term) || !Number.isInteger(pay)
      || !Number.isFinite(sum) || sum <= 0 || pay <= 0 || pay > term) return null;
  const matches = rows.filter(r => r.uin === uin && r.age === age && r.term === term
    && r.pay === pay && r.frequency === frequency && typeof r.source === 'string'
    && r.source.startsWith('https://') && Number.isFinite(r.ratePerThousand)
    && r.ratePerThousand > 0 && Number.isFinite(r.sumMin) && sum >= r.sumMin
    && (r.sumMax == null || sum <= r.sumMax)
    && (r.sumStep == null || (r.sumStep > 0 && (sum - r.sumMin) % r.sumStep === 0))
    && (r.fee == null || (Number.isFinite(r.fee) && r.fee >= 0)));
  if (matches.length !== 1) return null;
  const row = matches[0];
  return { base: Math.round((sum / 1000 * row.ratePerThousand + (row.fee || 0)) * 100) / 100,
    pay: row.pay, source: row.source };
}