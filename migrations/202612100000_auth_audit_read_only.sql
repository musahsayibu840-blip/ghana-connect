-- LOVERS GH: READ-ONLY AUTH / PROFILE PREFLIGHT AUDIT
-- This script only reads schema metadata and aggregate counts.
-- It does NOT create, alter, update, or delete anything.

-- 1) Profiles columns, nullability and defaults.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'profiles'
order by ordinal_position;

-- 2) All non-internal triggers on auth.users and their function definitions.
select
  t.tgname as trigger_name,
  pg_get_triggerdef(t.oid) as trigger_definition,
  p.proname as function_name,
  pg_get_functiondef(p.oid) as function_definition
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_proc p on p.oid = t.tgfoid
where n.nspname = 'auth'
  and c.relname = 'users'
  and not t.tgisinternal
order by t.tgname;

-- 3) RLS status on profile-related tables.
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles', 'profile_photos')
order by c.relname;

-- 4) Existing policies. Do not replace them blindly.
select
  schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'profile_photos')
order by tablename, policyname;

-- 5) Existing profile/photo constraints.
-- FIX: sort by the underlying expression, not by casting the SELECT alias.
select
  conrelid::regclass as table_name,
  conname,
  pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in (
  to_regclass('public.profiles'),
  to_regclass('public.profile_photos')
)
order by conrelid::regclass::text, conname;

-- 6) Names of tables that may hold CRM/member/customer/support/contact records.
select table_schema, table_name
from information_schema.tables
where table_schema = 'public'
  and (
    table_name ilike '%crm%'
    or table_name ilike '%customer%'
    or table_name ilike '%member%'
    or table_name ilike '%support%'
    or table_name ilike '%contact%'
  )
order by table_name;

-- 7) Aggregate linkage check only; no personal data is returned.
select
  (select count(*) from auth.users) as auth_user_count,
  (select count(*) from public.profiles) as profile_count,
  (
    select count(*)
    from auth.users u
    left join public.profiles p on p.id = u.id
    where p.id is null
  ) as users_without_profile;
