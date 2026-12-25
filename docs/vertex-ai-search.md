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

## Premium accuracy

Search results can locate current LIC pages and brochures. They do not provide a dependable premium quote by themselves. The advisor only displays a premium when an extracted brochure example exactly matches age, term, sum assured, and mode. It never derives monthly, quarterly, or half-yearly figures from a yearly premium. Verified rate tables and plan-specific calculation rules are still required for a full premium calculator.

## References

- [Vertex AI Search `searchLite` REST method](https://docs.cloud.google.com/generative-ai-app-builder/docs/reference/rest/v1/projects.locations.collections.dataStores.servingConfigs/searchLite)
- [Create a website data store](https://docs.cloud.google.com/generative-ai-app-builder/docs/create-data-store-es)
