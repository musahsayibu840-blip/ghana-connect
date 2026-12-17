# Admin troubleshooting guide

## Sidebar does not load

- Start the project through `admin/run-admin.bat` or another localhost/HTTPS server.
- `sidebar.html` must be next to `overview.html`, `members.html` and the other admin root pages.
- Check the browser Network panel for `sidebar.html` status. A 404 means the deployment path or filename is wrong; a `file://`/CORS error means the page was opened directly from disk.

## Admin login / access rejected

- Confirm the user can sign in through Supabase Auth.
- Confirm `lovers_gh_admin_roles` contains an active role for this `auth.users.id`.
- Verify migrations 001 and 002 were applied.
- The first admin browser session is registered after a fresh successful login. If a session has been revoked, sign in again; a revoked session ID cannot be re-registered.
- Confirm that `admin_is_authorized`, `admin_touch_session` and `admin_register_session` are visible to authenticated users.

## Overview shows “Unavailable”

- Open `overview.html`, note the metric's source table and status.
- Apply migration 004 and confirm `public.admin_get_overview_diagnostic()` exists.
- A missing source table is reported unavailable, not zero. Check that the metric source table exists in `public`.
- If the source exists but is still unavailable, inspect the exact RPC SQL error and database grants/owner context.

## A module reports an RPC error

- Check that migrations 001–003 were applied in order.
- The table explorer only accepts table names explicitly allow-listed by `admin_list_module_rows` in migration 003.
- `module_access_denied` means the signed-in role does not have permission for that data source; do not fix this by weakening RLS or adding broad grants.
- `module_not_allowed` means the module name is not in the RPC allow-list; verify the SQL allow-list before changing frontend configuration.
- “Table is not present” means the table is not in the active project schema.

## Support pages

- `support-inbox.html` depends on `admin_get_support_ticket`, `admin_support_update_ticket` and `admin_support_add_message`.
- `help-centre.html` requires `admin_support_save_article`; article writes are owner/super-admin only.
- `support-team.html` requires `admin_support_staff_action`; staff membership changes are owner-only.
- `support-settings.html` requires `admin_support_update_settings` and `admin_support_save_category`; settings writes are owner/super-admin only.

## Provider health

- Deploy `backend/supabase/functions/admin-api` and set server-side secrets from `EDGE-SECRETS.example.txt`.
- A missing secret or provider endpoint error is returned as a failed/unavailable check; no browser secret is expected.
- Health checks do not send SMS. The separate “Send test SMS” action does and can incur charges.
- A LiveKit “configured” result means required configuration exists; it does not prove room connectivity or provide a room termination control.

## Member restriction warning

Member status changes update `profiles.account_status` and call Supabase Auth ban synchronisation. Existing tokens may continue to work on tables whose RLS policies do not inspect the account status. Audit all user-data policies before relying on immediate enforcement.

## Event payout and moderation limitations

- `admin_review_event_withdrawal` records approved/held/rejected review state only; it does not move money.
- `admin_resolve_report` records a decision only; it does not remove the reported post/comment/message.
- Do not advertise these review entries as completed payments or deleted content.
