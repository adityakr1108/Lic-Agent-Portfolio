# Vertex AI Search for LIC plan research

The Plan advisor can optionally search a Google Vertex AI Search website data store before asking Groq to summarize a recommendation. Search is restricted to returned `licindia.in` URLs. Search result snippets are treated as untrusted context and are never premium quotes.

## Google Cloud setup

1. In Google Cloud Console, select or create a project and enable **Discovery Engine API**. Check the current Agent Search pricing and quotas for the selected data-store features.
2. Open **AI Applications / Agent Search → Data Stores → Create data store**. Choose **Website content** and configure the site to include `licindia.in` (include the LIC subdomain patterns you need). Use public website search. Wait until the store has indexed the site.
3. Copy the Google Cloud **project ID** and the created **data store ID**. The Programmable Search Engine `cx` ID from an embed snippet is not used by this integration.
4. Create a Google Cloud API key in the same project. Restrict it to the **Discovery Engine API**. Keep it server-side; do not put it in browser code or Git.
5. In Cloudflare Workers & Pages → `lic-policy-portfolio` → Settings → Variables and secrets, configure Production:
   - Secret `GOOGLE_VERTEX_SEARCH_API_KEY`: the restricted API key.
   - Variable `GOOGLE_CLOUD_PROJECT_ID`: the project ID.
   - Variable `GOOGLE_VERTEX_DATASTORE_ID`: the data store ID.
6. Deploy the Worker. Run a Plan advisor review and check for the **Live LIC sources** section. If configuration is missing, the UI says live search is not configured and uses the saved catalog.

The Worker calls the public-website `searchLite` endpoint. Google documents that this endpoint supports API-key authentication for public website search; it is not a general Google web search API. Search is best-effort: if it fails, the advisor keeps working from its saved LIC catalog.

## Third-party premium estimates

The Premium calculator page can call the public calculator at `licpremiumcalculator.in` for plans 714, 715, 720, 721, 733, 736, 745, and 883. The advisor can also request estimates for up to three supported candidate plans. The Worker first requests a fresh anonymous page session and CSRF token for each calculation, then submits only entry age, term when supplied, sum assured, and the optional premium-paying term / guaranteed-addition period needed by Plans 745 and 883. The calculator form only accepts a Plan 745 PPT of 15, 20, 25, or 30 years and a Plan 883 GA period of 7–17 years. It does not reuse browser cookies or send a client name, contact details, policy number, or account identifier. Optional riders are not included.

The advisor requests estimates for at most the first three matching candidates. Returned yearly, half-yearly, quarterly, monthly, or single-premium amounts are labeled as a **third-party estimate**, alongside the source link, GST status, and calculator notices when supplied. A missing, changed, or input-mismatched response is shown as unavailable. The site states that it is independent of LIC and its figures are illustrative, so agents must verify amounts, eligibility, riders, and benefits with LIC. These values are not LIC quotes and must not be presented as guaranteed premiums or benefits. The endpoint is an undocumented public website interface and may change or block automated requests; no secret is required.

## Premium accuracy

Search results can locate current LIC pages and brochures. They do not provide a dependable premium quote by themselves. The advisor only displays a premium when an extracted brochure example exactly matches age, term, sum assured, and mode. It never derives monthly, quarterly, or half-yearly figures from a yearly premium. Verified rate tables and plan-specific calculation rules are still required for a full premium calculator.

## References

- [Vertex AI Search `searchLite` REST method](https://docs.cloud.google.com/generative-ai-app-builder/docs/reference/rest/v1/projects.locations.collections.dataStores.servingConfigs/searchLite)
- [Create a website data store](https://docs.cloud.google.com/generative-ai-app-builder/docs/create-data-store-es)
