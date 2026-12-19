# Install LOVERS GH Admin

## A. Place the folder

1. Back up your current `admin/` folder.
2. Replace only the project's `admin/` folder with this one.
3. Keep the main project `assets/` folder beside `dashboard.html`; the admin logo loads from `../assets/logo.jpeg`.

## B. Start the local site

Double-click `admin/run-admin.bat`, then visit `http://localhost:8000/admin/login.html`. The launcher serves the project root, not the admin folder by itself. Leave the server window open.

If port 8000 is already used, stop the other server or change the port in `run-admin.bat` and use the same port in your browser.

## C. Apply database migrations

Back up first. Run SQL files in Supabase SQL Editor in this order:

1. `database/202612170001_lovers_gh_admin_foundation.sql`
2. `database/202612170002_lovers_gh_admin_sessions.sql`
3. `database/202612170003_lovers_gh_admin_operations.sql`
4. `database/202612170004_lovers_gh_admin_diagnostic_overview.sql`
5. `database/202612190001_lovers_gh_admin_financial_reporting.sql`
6. `database/202612190002_lovers_gh_admin_status_reason_guard.sql`
7. `database/202612190003_lovers_gh_admin_financial_fee_separation.sql`

Migration 005 adds the read-only financial report. Migration 006 adds server-side validation that requires an explanation when restricting a member and when changing supported record statuses. Migration 007 is a safe `CREATE OR REPLACE` update to the financial report. It separates recorded LOVERS GH fees/commissions from provider processing costs and generic unclassified fees, and reports partial refunds separately. Run migration 007 after migration 005. If migration 005 is already installed, migration 007 is the financial-reporting correction to apply. Do not rerun earlier migrations blindly; verify existing functions and tables first. After a migration, if a function exists in SQL but PostgREST returns a missing-function error, run `NOTIFY pgrst, 'reload schema';`.

For the first owner setup only, inspect `database/OWNER-BOOTSTRAP.sql`, confirm the correct Auth user exists, and then run it.

## D. Deploy admin-api

From the LOVERS GH project root, ensure the function source is at `supabase/functions/admin-api/index.ts`. Use this package's `edge-functions/admin-api/index.ts` as the source. Merge `[functions.admin-api] verify_jwt = true` from `backend/supabase/config.toml` into the existing root Supabase config, then deploy:

```sh
supabase functions deploy admin-api --project-ref icmoskjyhldsqcyxhxui
```

Set required provider secrets in Supabase Dashboard → Edge Functions → Secrets. Refer to `EDGE-SECRETS.example.txt`. Never paste secret values into any browser file.

## E. Verify setup

1. Sign in at `/admin/login.html`.
2. Open Overview and refresh. A source that cannot be queried must say unavailable, not zero.
3. Open Members and test search before trying any status change.
4. Open APIs & integrations and run checks. Confirm the admin-api call returns a real response.
5. Open Premium & billing. If the financial-reporting migration is installed, review the currency/provider/source breakdown.
6. Test with non-production accounts and small safe operations first.

## F. If the Admin API cannot be reached

- Confirm the function name is exactly `admin-api`.
- Confirm it has been deployed to project `icmoskjyhldsqcyxhxui`.
- Confirm `verify_jwt = true` is configured.
- Confirm the user has an active admin role and registered console session.
- Open Supabase Edge Functions → `admin-api` → Logs and inspect the time of the failed request.
- Confirm secrets exist by name; never reveal their values in screenshots or messages.
- Read `TROUBLESHOOTING.md` for the common fixes.
