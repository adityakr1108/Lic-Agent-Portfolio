import test from 'node:test';
import assert from 'node:assert/strict';
import { brochureEdition, latestBrochure, historicalBrochure } from '../src/source.js';
import { extractBrochureProfile } from '../src/pdf-profile.js';
import { extractPremiumData } from '../src/pdf-premiums.js';

test('selects the latest applicable dated sales brochure independently of link order', () => {
  const docs = [
    { label: 'Sales Brochure (From 01/10/2024 To 21/09/2025)', url: 'old' },
    { label: 'Policy Document', url: 'policy' },
    { label: 'Sales Brochure (From 22/09/2025 onwards)', url: 'new' },
    { label: 'Sales Brochure (From 01/01/2028 onwards)', url: 'future' }
  ];
  assert.equal(latestBrochure(docs, '2026-12-25').url, 'new');
  assert.equal(latestBrochure(docs, '2025-01-01').url, 'old');
  assert.equal(brochureEdition(docs[0]).to, '2025-09-21');
  assert.equal(latestBrochure(docs, '2024-01-01'), undefined);
  assert.equal(historicalBrochure(docs.slice(0, 2), '2026-12-25').url, 'old');
  assert.equal(historicalBrochure([docs[3]], '2026-12-25'), undefined);
});

test('extracts sourced fields and percentage tables without mixing illustration values into eligibility', () => {
  const pages = [
    { page: 2, lines: ['512N283V03', '1. ELIGIBILITY CONDITIONS', 'a) | Minimum entry age | : 30 days (completed)',
      'Surrender factors', '10 | 11 | 12', '1 | 18.60% | 18.16% | 17.85%', '2 | 19.18% | 18.60% | 18.16%'] },
    { page: 12, lines: ['13. BENEFIT ILLUSTRATION', 'Policy Term: | 25'] }
  ];
  const profile = extractBrochureProfile(pages, '512N283V03', 'source');
  assert.equal(profile.fields[0].value, '30 days (completed)');
  assert.equal(profile.fields.length, 1);
  assert.equal(profile.tables[0].rows.length, 2);
  assert.equal(profile.sections[0].page, 2);
  assert.equal(extractBrochureProfile(pages, 'OTHER', 'source').fields.length, 0);
});

test('reads single premium examples continuing on the following page', () => {
  const pages = [
    { page: 7, lines: ['512N283V03', '4. SAMPLE ILLUSTRATIVE PREMIUM',
      'The sample illustrative single premium for Basic Sum Assured of Rs 1 lakh for Standard lives',
      'Age (nbd)', '10 | 15 | 25', '10 | 77,910 | 66,650 | 50,005'] },
    { page: 8, lines: ['30 | 78,010 | 66,865 | 50,695'] }
  ];
  const { examples } = extractPremiumData(pages, '512N283V03', 'source');
  assert.equal(examples.length, 6);
  assert.deepEqual([examples[5].frequency, examples[5].pay, examples[5].premium], ['single', 1, 50695]);
});
