# LOVERS GH Admin Control Centre

This folder replaces the project root's existing `admin/` folder. It is a single-page admin application: navigation buttons switch the active section without sending the browser to separate admin HTML pages. The shared sidebar is in `sidebar.html` and is loaded by `index.html`; a local embedded fallback is used when the page is opened through `file://` because browsers block `fetch()` from that origin. Use `http://localhost:8000/admin/login.html` or the deployed site for normal development and production use.

## Package layout

- `index.html` — single-page control centre and view host.
- `login.html` — existing password login and database role verification.
- `sidebar.html` — shared navigation component.
- `assets/css/admin.css` — shared dashboard styling, responsive layout and theme variables.
- `assets/js/admin.js` — authentication, session heartbeat, SPA routing and section logic.
- `database/202612170001_lovers_gh_admin_foundation.sql` — admin roles, audit, member status ledger, overview and member directory.
- `database/202612170002_lovers_gh_admin_sessions.sql` — registered admin sessions, presence and remote admin-session revocation.
- `database/202612170003_lovers_gh_admin_operations.sql` — allow-listed module explorer and admin workflows.
- `backend/supabase/functions/admin-api/` — server-side provider checks, test SMS, verified Paystack subscription payment reconciliation, short-lived support-attachment links and Supabase Auth ban synchronisation.
- `backend/supabase/config.toml` — the `[functions.admin-api]` configuration stanza to merge into the project root Supabase config.

## Installation order

1. Back up the current repository `admin/` folder. Replace it with this folder. Keep the main project assets folder beside it so `../assets/logo.jpeg` resolves.
2. Apply the three SQL migrations in numerical order. Either copy each SQL file into the project's `supabase/migrations/` directory and deploy migrations, or run each complete SQL file in Supabase SQL Editor in this order: `001`, `002`, `003`.
3. Run `database/OWNER-BOOTSTRAP.sql` once. It only grants the owner role to the existing Supabase Auth account matching `musahsayibu840@gmail.com`. If there is no such account, it changes zero rows; confirm the exact Auth email before editing the SQL.
4. Copy `backend/supabase/functions/admin-api/index.ts` into the project at `supabase/functions/admin-api/index.ts`. Merge the `[functions.admin-api]` stanza from `backend/supabase/config.toml` into the project root `supabase/config.toml`. Do not replace the existing project configuration. Deploy with `supabase functions deploy admin-api --project-ref icmoskjyhldsqcyxhxui`.
5. Configure the secrets listed below in Supabase Edge Function secrets. Never paste them into HTML, JavaScript, GitHub Pages, or this admin ZIP.
6. Sign in at `/admin/login.html`. The admin page must be opened through localhost or the deployed HTTP(S) site for the shared `sidebar.html` fetch to be used; direct-file mode has an embedded navigation fallback only.

## Edge Function secrets

Set these only in Supabase Edge Function secrets (Dashboard → Edge Functions → Secrets, or Supabase CLI):

- `PAYSTACK_SECRET_KEY` — secret Paystack API key used for account-balance checks and verification.
- `ARKESEL_API_KEY` — Arkesel API key used for balance checks and explicitly requested test SMS.
- `ARKESEL_SENDER_ID` — sender identity used by the existing Arkesel integration.
- `SEND_SMS_HOOK_SECRET` — Supabase Auth SMS Hook signing secret used by the existing `arkesel-send-sms` function.
- `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL` — required LiveKit connection configuration. The included admin API checks presence only; the supplied project archive did not contain a LiveKit health or room-administration server function.
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key used only inside Edge Function runtime. Supabase normally injects this for deployed functions; verify it exists in the function environment.

The `admin-api` function uses these exact provider endpoints:

- Paystack: `GET https://api.paystack.co/balance` and `GET /transaction/verify/:reference`.
- Arkesel: `GET https://sms.arkesel.com/api/v2/clients/balance-details` and `POST https://sms.arkesel.com/api/v2/sms/send`.

Support-attachment links are generated only after verifying the file path belongs to the selected ticket; links expire after five minutes.

The Arkesel test SMS is a real, billable message. Sending requires an explicit confirmation in the admin UI. The recipient number is masked in the audit record. Provider credentials and full provider responses are never returned to the browser.

## Modules brought into the admin workspace

The SPA contains sections for overview; member directory and restrictions; feed posts, post media, comments, likes, reposts, saves and reports; communities, community posts, members, join requests, reports, polls, poll options/votes, rules, reactions, bookmarks and available moderation records; dating/message metadata, message reports, requests, blocks, conversation metadata, attachments, reactions and receipts; live rooms, participants and room blocks; stories, views, audience, reactions and replies; events, tickets, scanner staff, scans, organiser payout methods and withdrawal requests; business listings; AI assistant conversation/message metadata (private prompt and response text redacted); premium plans, prices, subscriptions, payments and webhook receipts; support tickets, conversations and private customer attachments (short-lived signed links generated server-side); support articles; support staff; support contact settings and categories; provider APIs; storage buckets and table availability; admin users/sessions; audit and security.

The explorer only offers actions where the supplied project code proves the table columns and expected state values. Current actionable controls include member status + Supabase Auth ban synchronisation, post/community-post/event/business status changes, moderation-decision ledger entries, support ticket assignment/status/replies/internal notes, help article create/update, support staff management, support contact and ticket-category maintenance, event withdrawal review, subscription plan availability, admin role management, and registered-session revocation.

## Security and known boundaries

- The browser contains only the Supabase publishable key. It does not contain the service-role key, Paystack secret, Arkesel API key, SMS hook signing secret or LiveKit API secret.
- Privileged admin RPCs are `SECURITY DEFINER`, have execute permissions limited to authenticated users, and verify the registered admin session through `lovers_gh_is_admin()` after migration 002.
- The module explorer only accesses a strict table allow-list; it redacts common credential fields, webhook payloads, and private message text from messaging metadata views.
- Moderation report decisions are recorded in `lovers_gh_admin_moderation_reviews`; they do not automatically delete or hide the reported content. Any direct takedown should be implemented against the exact report and content schema, not inferred.
- Member status is written to `profiles.account_status`. The Edge Function also applies/removes a Supabase Auth ban for owner/super-admin actions. Already-issued access tokens may remain valid until expiry unless every relevant client-facing RLS policy also checks the account status. Review and update all table/storage RLS policies before claiming instant access termination.
- Event withdrawal approval is a review decision only. It does not transfer money. Finance must complete the payment manually through the approved process and record the transfer reference.
- Payment verification only processes an existing pending `subscription_payments` row for the exact Paystack reference, then compares verified amount and currency before calling the existing subscription-activation RPC. Subscription prices are read-only in this build because the supplied `subscription-api` enforces hard-coded GHS prices (2499 monthly / 24999 yearly); changing database prices without changing the checkout pricing guard would stop checkout. No Paystack recurring-plan cancellation API was included in the source, so renewal cancellation is read-only.
- Paystack and Arkesel health checks require valid server secrets and network access. LiveKit secret presence is shown separately, and the LiveKit token route is checked for deployment but not for an active room connection. The source ZIP references `event-payments`, `livekit-token`, and `ai-assistant` client functions but does not include their function source. The API health panel reports their routes as not deployed when Supabase returns 404; obtain and deploy those source functions before relying on event checkout/promotions, LiveKit session creation, or AI responses. The admin package does not invent replacements for missing business logic.
- The supplied project archive did not include all table-creation migrations, every RLS policy, or a LiveKit management function. The SQL migration uses exact table names/columns evidenced in the supplied project where available. Tables not present at runtime appear as unavailable rather than being invented.
- This package does not perform live database migrations, deploy Edge Functions, configure provider secrets, or deploy to GitHub on your behalf.

## Recommended post-install checks

1. Verify `admin_is_authorized()`, then register a session and confirm the Overview page loads.
2. Check each admin role in turn; confirm moderator, support and finance accounts see only their permitted sections. Confirm moderator directory searches do not reveal email/phone fields or private report text.
3. Test a support ticket reply and an internal note using a non-customer test ticket.
4. Run provider diagnostics; confirm Paystack and Arkesel health checks do not disclose keys.
5. Use a controlled low-cost Arkesel test number only after confirming the displayed charge warning.
6. Verify a known pending Paystack test payment; never test against a live customer reference without authorization.
7. Test admin-session revocation with a secondary test admin account.
8. Audit the platform RLS policies and storage policies for inactive users before relying on Auth bans as immediate enforcement.
