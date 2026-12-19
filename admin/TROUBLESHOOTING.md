# Admin troubleshooting guide

## The sidebar does not load

Open the site using `http://localhost:8000/admin/login.html` or your deployed HTTPS site. Do not open `file:///...` pages. The sidebar is a shared file loaded by each module. A 404 means the file path is wrong; a CORS error usually means the page was opened directly from disk.

## Admin login is rejected

Confirm the account can sign in through Supabase Auth and has an active entry in `lovers_gh_admin_roles`. Confirm migrations 001 and 002 have been installed. The admin browser session is registered after a fresh login. If it was remotely revoked, sign out and sign in again.

## A page says an admin database operation is missing

Confirm migrations 001–004 were run in order. For Premium & billing, run `202612190001_lovers_gh_admin_financial_reporting.sql` followed by `202612190003_lovers_gh_admin_financial_fee_separation.sql`. If the first migration was already applied, run 007 as an additive update. Verify the exact function name with `to_regprocedure(...)`. If SQL finds the function but the browser still receives a missing-function error, run `NOTIFY pgrst, 'reload schema';`. Also confirm `public` is included in the Data API exposed schemas.

## The page says information is unavailable

This may mean the source table is absent, the current admin role is not allowed to read it, or a required column is missing. Open the expandable Technical troubleshooting details. Do not change RLS to make a page show information without checking the data source and role first.

## The Admin API reports “could not be reached”

The browser's `admin-api` call needs a deployed Supabase Edge Function. Deploy the `admin-api` source from `edge-functions/admin-api/index.ts`, confirm the function config has `verify_jwt = true`, confirm its Supabase runtime secrets exist, then inspect Edge Function logs.

Common causes:

- Function not deployed or wrong name → HTTP 404.
- Invalid or expired administrator session → HTTP 401.
- Role does not have permission → HTTP 403.
- Missing server secret → HTTP 503.
- Startup exception/provider timeout → HTTP 500 or network error; inspect function logs.

The friendly screen message is not the whole diagnosis. Open Technical troubleshooting for the original response and use the Supabase function logs for server-side stack traces.

## Provider health colours

- Green: a real provider check passed.
- Amber: the service responded but only partly passed, or the route is reachable but not fully tested.
- Red: a check failed or the service is unreachable.
- Grey: not configured or not available for checking.
- Blue: a check is currently running.

A LiveKit configured result is not proof of an active room connection. A 405 response from a POST-only function means its route responded, not that its main function was tested.

## Financial totals seem missing

Run migration `202612190001_lovers_gh_admin_financial_reporting.sql` and verify `admin_get_financial_summary(timestamptz,timestamptz)` is available. The report only counts a source if it has a recognised amount field and an explicit payment-status field. Migration 007 keeps a recorded LOVERS GH commission separate from provider processing costs and from generic fees whose purpose is unknown. A subscription marked active is not counted as a payment. Business profile rows are not advertising revenue. A ticket status alone is not proof of a paid ticket.

If a source says Not currently tracked, check whether the project has a real payment ledger with amount, currency, payment status, date and (where available) provider/fee information. Do not invent totals or treat an unverified amount as income.

## Member status changes

The status selector offers Active, Suspended, Banned and Blocked. Migration 006 enforces the allowed choices and requires a reason when restricting a member. It also requires a reason for supported post, community post, event, business and event withdrawal review changes. A profile status update and Auth-ban synchronisation are separate steps; if one succeeds and the other fails, the page reports the partial result. Existing access tokens may still be usable until expiry where client-side RLS policies do not check `profiles.account_status`. Audit those policies before claiming immediate global restriction.

## Event withdrawals

Pending, held, approved and rejected withdrawal requests are review states. Approval does not transfer funds. A withdrawal is reported as paid only when the database stores a completed payment state and a transfer reference. The uploaded project may not contain that transfer ledger; if so, paid amounts remain unavailable.

## Paystack balance or verification fails

Confirm `PAYSTACK_SECRET_KEY` is configured as a Supabase Edge Function secret and matches the intended live/test environment. Do not share the key. Inspect `admin-api` logs and the provider response. Payment verification is limited to existing pending subscription payment records and compares amount/currency before activation. Refund and recurring-plan cancellation APIs are not included in this package.

## Arkesel checks fail

Confirm `ARKESEL_API_KEY` and `ARKESEL_SENDER_ID` are configured in Supabase Edge Function secrets. The optional test SMS sends a real billable message; only send it to a phone number you control.
