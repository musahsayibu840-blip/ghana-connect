-- Run once after migrations 001, 002 and 003.
-- This grants owner access only to the existing auth user with this exact email.
-- If zero rows are inserted/updated, verify that this email exists in Supabase Auth.
insert into public.lovers_gh_admin_roles (user_id, role, is_active, granted_at, updated_at)
select id, 'owner', true, now(), now()
from auth.users
where lower(email) = 'musahsayibu840@gmail.com'
on conflict (user_id)
do update set role = 'owner', is_active = true, granted_at = now(), updated_at = now();

notify pgrst, 'reload schema';
