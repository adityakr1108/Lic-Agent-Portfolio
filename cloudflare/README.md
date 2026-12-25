# Cloudflare deployment

The Worker serves the agent application and uses D1 for accounts, encrypted Gmail credentials, reports, portfolios and the public LIC policy catalog.

## Account setup

1. Configure a Google Cloud OAuth **Web application** client with these exact authorized redirect URIs:
   - `https://policymitra.adityakr1108.tech/auth/signin/callback` for Google-only sign-in
   - `https://policymitra.adityakr1108.tech/auth/google/callback` for the separate Gmail connection
   - `http://localhost:8787/auth/signin/callback` for local Google-only sign-in
   - `http://localhost:8787/auth/google/callback` for local Gmail connection
   - The production hostname is `policymitra.adityakr1108.tech`. Open the app at `https://policymitra.adityakr1108.tech/`.
2. Enable the Gmail API and configure the consent screen. In Testing, add each test user. Gmail linking requests `gmail.readonly`. Sign-in requests `openid email`. Google may require restricted-scope verification and a security assessment for production.
3. Verify `adityakr1108.tech` with Resend and configure its required DNS records. OTP emails are sent from `no-reply@adityakr1108.tech` through Resend. Create a restricted sending API key.
4. Set Worker secrets using `npx wrangler secret put NAME` from this directory. Keep them out of Git:
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_SIGNIN_REDIRECT_URI=https://policymitra.adityakr1108.tech/auth/signin/callback`
   - `GOOGLE_REDIRECT_URI=https://policymitra.adityakr1108.tech/auth/google/callback`
   - `RESEND_API_KEY`
   - `GMAIL_ENCRYPTION_KEY`, a base64-encoded random 32-byte key
   - `GROQ_API_KEY`, a Groq API key used only by the private Plan advisor Worker endpoint. Add it with `npx wrangler secret put GROQ_API_KEY`; never add the real key to `.dev.vars.example`, source control, or browser code.
   - Optional live LIC website search: set secret `GOOGLE_VERTEX_SEARCH_API_KEY`, and variables `GOOGLE_CLOUD_PROJECT_ID` plus `GOOGLE_VERTEX_DATASTORE_ID`. Create a Vertex AI Search website data store restricted to official LIC pages first. Setup and premium-accuracy limits are in [`docs/vertex-ai-search.md`](../docs/vertex-ai-search.md). The Google Programmable Search Engine `cx` from an embed snippet is not used by the Worker.
   - The Premium calculator page now offers plans 714, 715, 720, 721, 733, 736, 745, and 883. The Plan advisor can also request estimates for its top supported matches. Both use the independent LICPremiumCalculator.in site through the Worker, obtain a fresh anonymous session per estimate, and send only the supplied age, sum assured and plan-specific term/period. Results are labeled third-party and illustrative; optional riders are excluded. No extra secret is needed; see [`docs/vertex-ai-search.md`](../docs/vertex-ai-search.md) for limits.
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (optional), for a one-hour cache of listed LIC catalog rows used by Plan advisor. Set both as Worker secrets; the advisor falls back to D1 if Redis is missing or unavailable. Use the Upstash REST URL and token, not the TCP `REDIS_URL`, in Cloudflare Workers.
5. Signup verifies ownership of the entered email by a ten-minute OTP. The entered agent ID and mobile number are self-declared. No LIC registry or mobile verification service is connected.

Generate a key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Back it up securely. Changing it makes existing encrypted data unreadable without migration.

## Deploy

For Cloudflare **Workers Builds** connected to the repository root, set the
build command to `npm run build` and the deploy command to `npm run deploy`.
The root build installs the Worker dependencies and builds its assets. The
deploy command applies remote D1 migrations before deploying the Worker.
Use the existing Worker project and its D1 binding and secrets. If the
build root is set to `cloudflare` instead, use `npm ci` for installation,
`npm run build` for the build and `npm run deploy:ci` for deployment.

Use Node.js 24. From this directory run `npm ci` and `npx wrangler login`. Create a D1 database with `npx wrangler d1 create lic-policy-db` and put its UUID in `wrangler.jsonc`. Run `npm run migrate:remote` and `npm run deploy`. The deployment prints the actual Worker URL. Register that hostname in Google Cloud and set the secrets above.

GitHub Actions runs tests and the asset build on pull requests to `main` and
pushes to `main`. Cloudflare Workers Builds owns production deployment on
pushes to `main`. Configure its root directory as `/`, build command as
`npm run build` and deploy command as `npm run deploy`. The root Wrangler
configuration also targets the Worker backend if the default Wrangler command
is used. The deploy script applies D1 migrations. No sample customer data is
returned by the cloud app.

To submit local `main` changes for review, push that branch to the dedicated
PR branch (do not push directly to `main`):

```powershell
git push origin main:automation/changes
```

GitHub Actions opens a pull request from `automation/changes` to `main`, or
updates the existing open pull request. The `Test LIC policy Worker / test`
check runs both test suites and the production asset build. In GitHub
repository Settings, add a branch ruleset for `main` that requires a pull
request and requires the `Test LIC policy Worker / test` status check. Also
enable **Allow GitHub Actions to create and approve pull requests** under
Settings → Actions → General so the PR-opening workflow can create the PR.
After the PR is merged, the update to `main` triggers Cloudflare Workers Builds
and production deployment. Ensure the Cloudflare build is configured to deploy
only from `main`.

For local development copy `.dev.vars.example` to `.dev.vars`, add the local secrets and register the two localhost redirect URIs above in Google Cloud. Run `npm run migrate:local` then `npm run dev`. Never commit `.dev.vars`.

## Schedule

The five-minute Worker trigger advances background batches. LIC policy crawling starts once on the last UTC day of each month and continues until complete or seven days elapse. Gmail cycles start every 72 hours on a UTC epoch-aligned schedule. Each cycle drains the sender-filtered queue, with retries and history cursors. Users can also select Sync Gmail at any time. Linking Gmail requests the first sync immediately. Pending work continues through the Worker trigger, with retry backoff preserved.

The sender is `automailer.sdc@licindia.com`. Matching From headers alone do not authenticate a message. PDF text and explicitly labelled fields produce review drafts. Confirmed records populate the dashboard. No format-specific LIC parser has been validated against real PDFs.

## Privacy and OCR

Review `/privacy.html` and add the operator's identity and contact details before production. Reports and tokens are encrypted in D1. Disconnecting deletes the linked portfolio and attempts Google revocation. Sign-out ends the application session.

Optional private OCR is in `../ocr`. Deploy the container behind a trusted HTTPS proxy on approved infrastructure. Set `OCR_SERVICE_URL` and `OCR_SERVICE_TOKEN` as Worker secrets and `OCR_TOKEN` on the container. Each agent must opt in. Scanned reports already imported need an administrator-controlled reprocessing procedure. The container uses Poppler and Tesseract, with a ten-page English limit.

Review the [Google Workspace user data policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy) and [restricted-scope requirements](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification). External apps in Testing may receive refresh tokens that expire after seven days.

The optional Plan advisor searches the listed LIC catalog and sends Groq a
shortlist of extracted plan facts plus the age, goal, desired sum assured,
term, payment mode, budget and benefit preferences entered on that screen. It does not read or
send saved client portfolios, client names, contact details, policy numbers or
client IDs. The response is not saved in D1, and the Worker does not log request
or response contents. Review the Groq privacy terms before enabling this
provider for your workspace. The advisor is an
informational aid; verify every claim and quote against the linked LIC brochure.
Listed plan rows are cached in Upstash Redis for up to one hour to reduce D1
reads. Authenticated client and payment GET responses are cached for five
minutes with AES-GCM encryption and per-agent cache keys. Client/policy edits
and imported payment rows advance a per-agent cache revision, so subsequent
reads miss stale responses. Redis failures fall back to D1. Advisor criteria and generated responses are
not cached. The browser also keeps successful client/payment GET responses in
local storage for up to seven days to support offline viewing. These copies are
scoped by workspace account and are cleared when the agent signs out. Offline
mode is read-only; changes require a connection.

## Fund NAV scheduler

The Worker checks the public [LIC Plan NAV page](https://licindia.in/plan-nav1)
every 15 days using its linked daily NAV feed. It records the date supplied by
LIC, plan number, fund, SFIN, face value, NAV, repurchase and sale values.
Unchanged snapshots are deduplicated. Corrections for the same date are retained.
Failed checks keep the previous data and retry after 30 minutes. The feed does
not backfill dates between checks or before the scheduler started.

Apply D1 migration `0014_fund_nav.sql` before deploying the Worker. The
existing minute cron drives the scheduler. **Fund NAV** shows saved values,
date filters and up to 90 saved dates of history per plan and SFIN.
Cloudflare D1 write quotas apply to the initial import and subsequent changes.
