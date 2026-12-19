# LOVERS GH — Admin Management System

This folder contains the LOVERS GH administration workspace only. The client-side website and member dashboard are not included or changed by this package.

## What is included

- Separate HTML pages for the 19 admin modules.
- One shared `sidebar.html` used by every admin page.
- Shared login, session verification, permissions, theme, database and display utilities.
- Individual JavaScript files in `modules/` for each page.
- Database migrations for administrator access, session tracking, protected admin operations, diagnostic overview data and financial reporting.
- Protected Supabase Edge Function source for admin API checks and existing supported actions.
- Windows local-server launcher and setup/troubleshooting guides.

## Start the admin locally (Windows)

1. Keep the `admin/` folder inside the main LOVERS GH project, beside `dashboard.html` and the shared `assets/` folder.
2. Double-click `admin/run-admin.bat`.
3. Open `http://localhost:8000/admin/login.html`.
4. Keep the command window open while using the system. Press `Ctrl+C` to stop the server.

Do not open HTML pages through `file:///...`. Browser security blocks the shared sidebar fetch from file URLs.

## Install the database updates

Back up your Supabase database first. In Supabase SQL Editor, run the files in this order if the corresponding updates are not already installed:

1. `database/202612170001_lovers_gh_admin_foundation.sql`
2. `database/202612170002_lovers_gh_admin_sessions.sql`
3. `database/202612170003_lovers_gh_admin_operations.sql`
4. `database/202612170004_lovers_gh_admin_diagnostic_overview.sql`
5. `database/202612190001_lovers_gh_admin_financial_reporting.sql`
6. `database/202612190002_lovers_gh_admin_status_reason_guard.sql`
7. `database/202612190003_lovers_gh_admin_financial_fee_separation.sql`

Run each complete file once. If an earlier migration is already installed, verify its functions and tables before running it again. Migration 005 adds read-only financial reporting. Migration 006 strengthens server-side validation by requiring reasons for restricted member statuses and supported status changes. Migration 007 safely replaces the financial reporting functions to separate LOVERS GH commissions, provider processing fees and unclassified fees, and to report partial refunds separately. It does not change client-side RLS policies, checkout, subscription pricing or provider keys.

For a first-time admin installation only, review `database/OWNER-BOOTSTRAP.sql` and confirm the target email exists in Supabase Authentication before running it. Do not use the bootstrap file to overwrite an existing role without checking first.

After SQL installation, run `NOTIFY pgrst, 'reload schema';` if Supabase reports that a newly installed function is missing from its API schema cache.

## Deploy the admin API function

The server-side API source is in `edge-functions/admin-api/index.ts` and mirrored under `backend/supabase/functions/admin-api/index.ts`. From the root of the LOVERS GH project, copy the source to `supabase/functions/admin-api/index.ts`, merge the settings in `backend/supabase/config.toml` into the existing root `supabase/config.toml`, and deploy:

```sh
supabase functions deploy admin-api --project-ref icmoskjyhldsqcyxhxui
```

Do not replace the whole Supabase config file. Merge only the function configuration stanza. Add server secrets from `EDGE-SECRETS.example.txt` using Supabase Edge Function Secrets. Never put a service-role key or provider secret in HTML, browser JavaScript or this admin folder.

The browser health check cannot prove an Edge Function is deployed unless the deployed function responds. After deploying, use **APIs & integrations → Run checks again**. A missing function, missing secret, failed login or provider rejection must remain amber/red/grey—not green.

## Important limits (do not misinterpret the controls)

- Member status changes update `profiles.account_status` and request Supabase Auth ban synchronisation. Future sign-ins are blocked by an Auth ban. Already-issued access tokens may still work until expiry on client tables whose RLS policies do not check `profiles.account_status`. Review those RLS policies before claiming instant platform-wide lockout.
- Report reviews are recorded in the moderation review ledger. They do not automatically delete or hide a post.
- Event withdrawal approval is a review decision, not a bank transfer. The financial page only calls a withdrawal paid when a completed state and a transfer reference are both recorded. The supplied schema may not contain either, so paid totals can correctly show as unavailable.
- Paystack payment verification is limited to an existing pending subscription payment and checks provider status, amount and currency before running the existing activation operation. It does not perform refunds or recurring-plan cancellations.
- Arkesel test SMS is real and may be billable. It requires explicit confirmation and is restricted to owner/super-admin.
- The included package did not contain a secure LiveKit room-termination endpoint, a verified event-withdrawal transfer endpoint, a Paystack refund endpoint, or full AI usage controls. These operations are not fabricated as working buttons.
- Business advertising income is reported only if the database contains a recognised business payment/advertising ledger with both an amount and an explicit payment status. Business profiles or campaign records alone are not proof of money received.

## Plain-English display

Normal admin pages use member names, readable dates, friendly status labels and formatted money. Record IDs, SQL details and raw technical responses are kept in expandable troubleshooting areas where practical. Sensitive message content, AI prompts, provider secrets and webhook payloads are redacted.

## Financial reporting rules

Read `FINANCIAL-REPORTING.md` before interpreting the figures. The report separates providers, sources and currencies. Confirmed payment collections are not the same as net profit. Event ticket money may be owed to organisers and is not automatically treated as LOVERS GH income. Recorded fees are displayed only where the underlying payment record stores them. Missing or unverified sources say **Not currently tracked** instead of displaying a false zero.

## Validation and deployment boundary

This package has been statically checked for JavaScript syntax, local HTML/CSS/JS links, sidebar destinations, migration references and accidental client-side secret strings. It has not been deployed to your Supabase project and has not been live-tested against your Paystack or Arkesel accounts. SQL migrations must be applied and the Edge Function deployed before the related backend features are live.
