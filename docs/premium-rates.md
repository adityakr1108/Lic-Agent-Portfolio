# Premium rate data

The LIC product catalog supplies names, versions, categories and some eligibility
facts. These do not contain the full premium rate schedules.

For automatic premiums, obtain the applicable LIC rate schedules or a
licensed calculator integration. Confirm the product UIN/version, age basis,
policy and premium-paying terms, mode, sum-assured bands, fees, rebates and
underwriting assumptions. Keep the source and effective dates with the data.
Check calculations against official illustrations before publishing.

## Curated tables

Add verified rows to `public/premium-tables.js`. Each row represents one
specific UIN, entry age, policy term, premium-paying term, payment frequency
and sum-assured band. The supported frequency keys are yearly, half, quarter
and month. The fields are

- `uin`, `age`, `term`, `pay`, `frequency`
- `sumMin`, optional `sumMax` and `sumStep` in rupees
- `ratePerThousand` as the effective base premium per ₹1,000 of sum assured
  for that exact band and payment mode
- optional `fee` in rupees per instalment
- `source` containing the HTTPS URL of the verified schedule

The calculation is sum assured / 1,000 × effective rate + fee. Include applicable
rebates and mode adjustments in the effective rate. Overlapping matching rows
are rejected. Unsupported combinations show no automatic quote. Tax and riders
require separate verified inputs. The module starts empty because complete
rate schedules have not been supplied.

The existing brochure samples cover only their stated yearly combinations.
They are illustrative and may refer to an older product version.

## Validation

Add tests using independently verified examples for each product version,
mode and boundary. Include rounding rules and any product-specific exclusions.
Extend the calculation model before adding plans with nonlinear premiums,
single premiums, annuities, variable payments or special benefit structures.