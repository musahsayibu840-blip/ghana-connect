# LOVERS GH — Modular Admin Control Centre

This folder is a modular replacement for the previous single-file admin workspace. Every sidebar destination is a separate HTML document and has a matching script under `modules/`. All pages share `sidebar.html`, shared CSS and shared authentication/database code.

## Folder architecture

- `login.html` — administrator sign-in.
- `index.html` — compatibility redirect to `overview.html`.
- `sidebar.html` — the only sidebar markup source.
- Root-level module HTML files — independent routes for each admin section.
- `assets/css/` — shared presentation layers.
- `assets/js/` — shared Supabase, auth, permissions, theme, navigation and utility code.
- `modules/` — per-page JavaScript implementations.
- `database/` — source migrations 001–003 plus the additive diagnostic overview migration 004.
- `backend/supabase/functions/admin-api/` — existing protected provider/admin Edge Function source from the supplied ZIP.

## Run locally (Windows)

1. Extract the LOVERS GH client project so `admin/` remains beside `dashboard.html` and the shared `assets/` folder.
2. Double-click `admin/run-admin.bat`.
3. Open `http://localhost:8000/admin/login.html`.
4. Do not open the pages using `file:///...`; browsers block `fetch('sidebar.html')` from file origins.

The batch file starts Python's standard HTTP server from the project root. Stop it with Ctrl+C.

## Supabase database setup

In Supabase SQL Editor, apply the migrations in this order if they have not already been installed:

1. `database/202612170001_lovers_gh_admin_foundation.sql`
2. `database/202612170002_lovers_gh_admin_sessions.sql`
3. `database/202612170003_lovers_gh_admin_operations.sql`
4. `database/202612170004_lovers_gh_admin_diagnostic_overview.sql`

The first three files are copied from the uploaded admin ZIP. Migration 004 is additive: it introduces `admin_get_overview_diagnostic()` so the dashboard can show unavailable tables separately from actual zero-row tables. It does not weaken client-facing RLS policies.

If this is a new installation, follow `database/OWNER-BOOTSTRAP.sql` after verifying the owner account exists in `auth.users`. Do not repeatedly bootstrap roles without checking the current role table first.

## Edge Function deployment and secrets

The existing `admin-api` Edge Function source is included under `edge-functions/admin-api/index.ts` (and a source-preservation copy under `backend/supabase/functions/admin-api/index.ts`). From the project root, copy it into `supabase/functions/admin-api/index.ts` if that function is not already deployed, then run `supabase functions deploy admin-api --project-ref icmoskjyhldsqcyxhxui`. Confirm `supabase/config.toml` has `verify_jwt = true` for `admin-api`. Do not add a service-role key to any browser file.

Required secret names are listed in `EDGE-SECRETS.example.txt`. Set provider values in Supabase Edge Function secrets. The health check performs server-side provider checks. The test SMS action sends a real, potentially billable SMS and is therefore hidden from roles other than owner/super administrator. Payment verification is restricted to owner, super administrator and finance roles and is limited to an existing pending Paystack subscription payment.

## Data access and supported controls

The admin browser uses the project URL and publishable key only. All privileged data and write operations go through existing role-protected RPCs or `admin-api`.

Supported workflows from the supplied source include:

- Profile directory; member status changes and server-side Auth ban synchronisation.
- Allow-listed table exploration with row-level status updates for supported modules.
- Recording report review decisions in the moderation review ledger.
- Support ticket details, status/priority/assignment, customer replies, internal notes and short-lived attachment links.
- Help article and support category editing; support settings; owner-managed support handler roster.
- Admin role/session roster, session revocation and audit history.
- Event withdrawal review decisions (not funds transfer).
- Existing pending Paystack subscription payment verification (the server checks the provider response and amount/currency before invoking the activation RPC).
- Provider health checks and an explicitly confirmed Arkesel test SMS.

The admin UI deliberately does not invent unsupported controls. In the supplied backend there is no admin LiveKit room-termination API, no Paystack refund or recurring-plan cancellation flow, no event withdrawal funds-transfer operation, and no AI usage-limit/cost-control API. Event withdrawal approval records a review state only; it does not pay the organiser. `admin_resolve_report` records a decision in a moderation review ledger; it does not automatically delete or hide the reported content.

## Important security note

The existing member Auth-ban Edge Function blocks future sign-ins. Existing access tokens may remain usable until expiry if an application's RLS policies do not check `profiles.account_status`. Audit all sensitive client-side policies before treating a ban as instant platform-wide access revocation.

## Validation scope

The package includes static validation of local page links, script/style paths, JavaScript syntax and client-bundle secret exposure. It has not been executed against the live Supabase database, Paystack or Arkesel accounts. Apply migrations and test with a real authorised session before production use. Provider results are not claimed as healthy until `Run health checks` receives a server-side response.

## Module capability map

| Module | Verified data access / controls in this archive |
|---|---|
| Overview | Diagnostic counts and recent audit rows; server-side health check on demand |
| Members | Role-filtered profile directory; owner/super-admin status changes plus Auth ban synchronisation |
| Content & reports | Allow-listed post/media/comment/reaction/report explorer; supported post status changes; report decision ledger only |
| Communities | Allow-listed community tables; supported community-post status changes; other operations are currently inspection-only |
| Dating & messaging | Match, request, block, conversation and report metadata; sensitive message body redacted; inspection-only |
| Live & stories | Room/participant/story metadata; inspection-only; no live-room termination endpoint is included |
| Events & payouts | Event/ticket/payout metadata; owner/super-admin event status; owner/super-admin/finance withdrawal review only |
| Businesses | Business listing records and supported pending/approved/rejected status updates |
| AI assistant | Conversation/message metadata with prompt/response redaction; inspection-only |
| Premium & billing | Subscription/price/payment/webhook inspection; plan activation toggle; server-side verification for pending Paystack subscription payments |
| Support inbox | Ticket assignment/status/priority, replies, internal notes and short-lived attachment links |
| Help centre | Article create/edit/publish, owner/super-admin only |
| Support team | View staff roster; owner-only add/remove |
| Support settings | View support channels/categories; owner/super-admin edit settings/categories |
| Integrations | Server-side provider health checks; owner/super-admin billable Arkesel test SMS |
| Storage & data | Server-side bucket visibility and role-permitted table availability checks; no bulk object delete |
| Admin access | Owner/super-admin role roster and session controls; owner-only role grants/deactivation |
| Audit trail | Recent administrative activity query |
| Security | Current session check and revoke other sessions for the current administrator |

Features not backed by an existing secure operation in the uploaded project remain read-only or are explicitly identified as unavailable. Do not mistake visibility of records for permission to edit them.
