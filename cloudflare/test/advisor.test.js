import test from 'node:test';
import assert from 'node:assert/strict';
import { advisorRoute } from '../src/advisor.js';

const brochure = 'https://licindia.in/documents/fixture-brochure.pdf';
const longText = 'लाभ और शर्तें "पॉलिसी" '.repeat(40);
const planRows = Array.from({ length: 8 }, (_, index) => {
  const code = String(715 + index);
  return {
    id: 'plan-' + code, name: 'Sample savings plan ' + code, plan_no: code,
    uin: '512N279V03', status: 'Listed', category: 'Endowment',
    details_json: JSON.stringify({
      selectedBrochure: { url: brochure, from: '2025-01-01' },
      brochureApplicability: 'current',
      eligibilitySource: brochure,
      eligibilityFacts: [
        { label: 'Minimum entry age', value: '18 years (completed)' },
        { label: 'Maximum entry age', value: '50 years (nearer birthday)' },
        { label: 'Minimum policy term', value: '15 years' },
        { label: 'Maximum policy term', value: '35 years' },
        { label: 'Minimum basic sum assured', value: '₹200,000' }
      ],
      factSource: brochure,
      facts: [{ label: 'Maturity base', value: 'Basic sum assured' }],
      brochureProfile: {
        fields: Array.from({ length: 12 }, (_, i) => ({ label: 'Condition ' + i, value: longText, source: brochure, page: 3 })),
        sections: [{ heading: 'Maturity benefit', excerpt: longText, page: 4 }, { heading: 'Surrender', excerpt: longText, page: 7 }]
      }
    })
  };
});

function request() {
  return new Request('https://app.example/api/advisor/recommend', {
    method: 'POST',
    headers: { Origin: 'https://app.example', 'X-Requested-With': 'LICPortfolio', Cookie: '__Host-app_session=fixture' },
    body: JSON.stringify({ age: 32, goal: 'savings', sumAssured: 500000, term: 25 })
  });
}

const env = {
  DB: {
    prepare: sql => sql.includes('app_sessions')
      ? { bind: () => ({ first: async () => ({ email: 'agent@example.test' }) }) }
      : { all: async () => ({ results: planRows }) }
  },
  GROQ_API_KEY: 'fixture'
};

test('advisor caps the encoded context and retries HTTP 413 with smaller evidence', async t => {
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/responses');
    const payload = JSON.parse(options.body);
    sent.push({ bytes: Buffer.byteLength(options.body), payload, input: JSON.parse(payload.input) });
    if (sent.length === 1) return new Response('Too large', { status: 413 });
    return Response.json({ output: [{ content: [{ type: 'output_text', text: '## Best fit\n**Sample savings plan 715 (Plan 715)**' }] }] });
  });

  const response = await advisorRoute(request(), env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(sent.length, 2);
  assert.ok(sent[0].bytes <= 10 * 1024);
  assert.ok(sent[1].bytes <= 5 * 1024);
  assert.ok(sent[1].bytes < sent[0].bytes);
  assert.ok(sent[1].payload.max_output_tokens < sent[0].payload.max_output_tokens);
  assert.ok(sent[1].input.candidatePlans.length <= 2);
  assert.equal(sent[1].input.anonymousNeeds.desiredSumAssuredRupees, 500000);
  const plan = sent[1].input.candidatePlans[0];
  assert.ok(plan.facts.some(fact => fact.label === 'Minimum entry age'));
  assert.ok(plan.facts.some(fact => fact.label === 'Maturity base'));
  assert.deepEqual(result.plans.map(plan => plan.planNo), sent[1].input.candidatePlans.map(plan => plan.planNumber));
  assert.equal(result.recommendedPlan.facts[0].source, brochure);
});

test('advisor stops after one compact retry', async t => {
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response('Too large', { status: 413 }));
  const response = await advisorRoute(request(), env);
  assert.equal(response.status, 502);
  assert.equal(provider.mock.callCount(), 2);
  assert.match((await response.json()).error, /shortened request/);
});

test('advisor preserves the original rate limit response without retrying', async t => {
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response('Rate limited', { status: 429 }));
  const response = await advisorRoute(request(), env);
  assert.equal(response.status, 502);
  assert.equal(provider.mock.callCount(), 1);
  assert.match((await response.json()).error, /rate limit/);
});
