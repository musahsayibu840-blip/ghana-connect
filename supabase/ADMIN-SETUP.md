# LOVERS GH Admin setup

## What was added
- `admin/login.html`: separate Supabase Auth sign-in.
- `admin/index.html`: initial control centre.
- `assets/js/admin-nav.js`: displays the dashboard Admin control link only after the database confirms an active role.
- `supabase/migrations/202612170001_lovers_gh_admin_foundation.sql`: role registry, audit log, member status field, and protected admin RPC functions.

## Deployment order

1. Wait for the GitHub Pages deployment to finish.
2. In Supabase SQL Editor, run the migration file above in full.
3. Assign the owner role to the exact existing Auth account you intend to use. Replace the placeholder with the email or phone on that Supabase Auth user:

```sql
insert into public.lovers_gh_admin_roles (user_id, role, is_active)
select id, 'owner', true
from auth.users
where email = 'YOUR-ADMIN-EMAIL'
   or phone = 'YOUR-ADMIN-PHONE-IN-E164-FORMAT'
on conflict (user_id) do update
set role = 'owner', is_active = true;
```

4. Sign out of LOVERS GH and sign back in to the same account. Open the dashboard. The Admin control link should appear.
5. Open Admin control and sign in with that same Supabase Auth identity and password.

Do not paste your password, service-role key, database password, or any secret into chat or frontend files.

## Security boundary and current scope

The browser uses only the Supabase publishable key. Admin RPC functions verify the caller's active role inside Postgres. The role table and audit table have RLS enabled and no direct browser grants. Role assignment is intentionally an owner-operated SQL action at this stage.

The first member moderation control updates `profiles.account_status` and writes an audit record. This is an administrative status ledger, not yet a complete global enforcement mechanism. Before treating suspend/ban as fully enforced, add account-status checks to every relevant RLS policy and server-side action (posts, comments, messages, matching, communities, events, uploads, live sessions, and other write paths), and decide how active sessions are revoked. Do not describe a user as fully banned until those checks are deployed and tested.

The current overview uses the known platform tables `profiles`, `posts`, `events`, `communities`, and `user_subscriptions`. The member list expects the profile columns `id`, `full_name`, `email`, `phone`, and `created_at`.

## Owner access

Keep only one `owner` account at first. Do not create moderator/support/finance accounts until their individual permissions and allowed actions are defined. Never put the Supabase service-role/secret key in browser JavaScript.
