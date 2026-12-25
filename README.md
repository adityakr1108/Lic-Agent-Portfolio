# PolicyMitra

The app runs on the Cloudflare Worker backend locally and in production. For Worker configuration, OAuth setup, D1 pipelines and deployment, see [cloudflare/README.md](cloudflare/README.md). A separate legacy Node prototype remains available with `npm run start:node`.

An independent insurance-agent workspace for reviewing client policy records and premium notifications. The initial dashboard uses clearly labeled sample records. Connect an authorized Gmail account to import matching notifications. PolicyMitra is not an official LIC website or service.

## Run locally

Install Node.js 24 or newer, install the Worker dependencies, then run from this folder:

```powershell
npm install
npm ci --prefix cloudflare
Copy-Item cloudflare/.dev.vars.example cloudflare/.dev.vars
npm start
```

`npm start` applies local D1 migrations and starts Wrangler at http://localhost:8787. Add your local Google OAuth credentials and other required values to `cloudflare/.dev.vars` before using sign-in or Gmail. Keep that file private and untracked. Register both localhost callback URLs from [cloudflare/README.md](cloudflare/README.md) in Google Cloud. Run `npm test` to check the sample data, notification parser and catalog extraction.

## Policy schemes

The **Policy schemes** section searches the LIC plan lists and withdrawn archive. Versions are identified by UIN where available and include links to available official documents. Where documents have machine-readable, matching text, the app extracts selected policy facts and eligibility limits for listed plans. Category explanations are general guidance. The linked policy document governs the actual terms.

The catalog refreshes on startup when it is missing or more than 24 hours old, and is checked hourly while the app runs. Use **Refresh from LIC** for a manual refresh or run `npm run sync:schemes` from the folder. A full refresh can take several minutes. The previous catalog is retained if a category list cannot be read. Individual document failures are reported as warnings.

The source is [LIC Insurance Plans](https://licindia.in/insurance-plan) and its linked category pages, including the [withdrawn archive](https://licindia.in/web/guest/withdrawn-plans), [pension and group products](https://licindia.in/pension-group-schemes-new-product) and [pension and group archive](https://licindia.in/pension-group-schemes-withdrawn-products). GIFT City listings may have no individual document link. Some archived documents have no listed UIN. Withdrawn versions are retained for reference and should not be presented as available for new sale.

Payment details link to a scheme when a matching UIN, unambiguous listed plan number, or exact normalized plan name is available. A match does not verify the customer’s policy. Confirm the UIN and issue date against the actual policy document.

## Data and limitations

- Gmail access uses Google's read-only Gmail scope. Google grants access to the mailbox through OAuth, while the app searches using the configured query. No mail is sent or modified.
- Tokens, extracted records, and review markers are held in server memory. They disappear when the server restarts or the session expires. Disconnect removes local data and attempts to revoke the Google token.
- Parsing is heuristic. A matching message may describe a due or failed payment, and extracted fields can be incomplete. Imported records are marked **Needs review**. Open the original Gmail message to verify each record. The displayed date is the email receipt date.
- This is a local prototype, bound to the loopback interface. It has no employee authentication, authorization, audit trail, durable storage, or LIC system integration. Do not deploy it publicly or use real customer information without an approved privacy and security design. Production use of restricted Gmail scopes may require Google verification and a security assessment.
- Customer names in the sample directory are fictional. The directory groups records by name, which can merge different people with the same name. A production system should use a verified customer identifier.
