# PolicyMitra

For the deployable Cloudflare Worker, signup, Google sign-in, D1 pipelines and GitHub Actions setup, see [cloudflare/README.md](cloudflare/README.md). The Node server below is a separate local prototype.

An independent insurance-agent workspace for reviewing client policy records and premium notifications. The initial dashboard uses clearly labeled sample records. Connect an authorized Gmail account to import matching notifications. PolicyMitra is not an official LIC website or service.

## Run locally

Install Node.js 24 or newer, then run from this folder.

```powershell
npm install
npm start
```

Open http://localhost:3000. Run `npm test` to check the sample data, notification parser and catalog extraction.

## Policy schemes

The **Policy schemes** section searches the LIC plan lists and withdrawn archive. Versions are identified by UIN where available and include links to available official documents. Where documents have machine-readable, matching text, the app extracts selected policy facts and eligibility limits for listed plans. Category explanations are general guidance. The linked policy document governs the actual terms.

The catalog refreshes on startup when it is missing or more than 24 hours old, and is checked hourly while the app runs. Use **Refresh from LIC** for a manual refresh or run `npm run sync:schemes` from the folder. A full refresh can take several minutes. The previous catalog is retained if a category list cannot be read. Individual document failures are reported as warnings.

The source is [LIC Insurance Plans](https://licindia.in/insurance-plan) and its linked category pages, including the [withdrawn archive](https://licindia.in/web/guest/withdrawn-plans), [pension and group products](https://licindia.in/pension-group-schemes-new-product) and [pension and group archive](https://licindia.in/pension-group-schemes-withdrawn-products). GIFT City listings may have no individual document link. Some archived documents have no listed UIN. Withdrawn versions are retained for reference and should not be presented as available for new sale.

Payment details link to a scheme when a matching UIN, unambiguous listed plan number, or exact normalized plan name is available. A match does not verify the customer’s policy. Confirm the UIN and issue date against the actual policy document.

## Connect Gmail

1. In Google Cloud, create or select a project and enable the Gmail API.
2. Configure the OAuth consent screen. For a testing app, add the intended Google account as a test user.
3. Create an OAuth client of type **Web application**. Add `http://localhost:3000/auth/google/callback` as an authorized redirect URI.
4. Copy `.env.example` to `.env` and enter the client ID and client secret. The default query is `from:automailer.sdc@licindia.com`.
5. Restart with `npm start`, select **Connect Gmail**, authorize the intended account, and select **Sync Gmail**.

If you change the port, update the redirect URI in both Google Cloud and `.env`. The local prototype reads at most 200 matching messages and does not extract PDF attachments. The Cloudflare importer supports scheduled PDF extraction and durable storage.

## Data and limitations

- Gmail access uses Google's read-only Gmail scope. Google grants access to the mailbox through OAuth, while the app searches using the configured query. No mail is sent or modified.
- Tokens, extracted records, and review markers are held in server memory. They disappear when the server restarts or the session expires. Disconnect removes local data and attempts to revoke the Google token.
- Parsing is heuristic. A matching message may describe a due or failed payment, and extracted fields can be incomplete. Imported records are marked **Needs review**. Open the original Gmail message to verify each record. The displayed date is the email receipt date.
- This is a local prototype, bound to the loopback interface. It has no employee authentication, authorization, audit trail, durable storage, or LIC system integration. Do not deploy it publicly or use real customer information without an approved privacy and security design. Production use of restricted Gmail scopes may require Google verification and a security assessment.
- Customer names in the sample directory are fictional. The directory groups records by name, which can merge different people with the same name. A production system should use a verified customer identifier.
