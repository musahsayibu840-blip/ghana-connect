-- LOVERS GH administrator foundation
-- Safe, additive installation. This migration does not remove or rewrite client data.
-- Apply before 202612170002_lovers_gh_admin_sessions.sql and 202612170003_lovers_gh_admin_operations.sql.

begin;

create table if not exists public.lovers_gh_admin_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','super_admin','moderator','support','finance')),
  is_active boolean not null default true,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists lovers_gh_admin_roles_active_role_idx
  on public.lovers_gh_admin_roles(role, is_active);

create table if not exists public.lovers_gh_admin_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_user_id uuid references auth.users(id) on delete set null,
  target_label text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists lovers_gh_admin_audit_created_idx
  on public.lovers_gh_admin_audit(created_at desc);
create index if not exists lovers_gh_admin_audit_target_idx
  on public.lovers_gh_admin_audit(target_user_id, created_at desc);

-- The status ledger is additive. The companion server function can also apply
-- a Supabase Auth ban, but existing RLS policies must still be reviewed for
-- immediate enforcement on already-issued access tokens.
alter table public.profiles
  add column if not exists account_status text not null default 'active',
  add column if not exists account_status_reason text,
  add column if not exists account_status_updated_at timestamptz;

create index if not exists profiles_account_status_idx
  on public.profiles(account_status);

alter table public.lovers_gh_admin_roles enable row level security;
alter table public.lovers_gh_admin_audit enable row level security;
revoke all on public.lovers_gh_admin_roles from public, anon, authenticated;
revoke all on public.lovers_gh_admin_audit from public, anon, authenticated;

create or replace function public.admin_current_role()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select r.role
  from public.lovers_gh_admin_roles r
  where r.user_id = auth.uid() and r.is_active = true
  limit 1;
$$;
revoke all on function public.admin_current_role() from public, anon;
grant execute on function public.admin_current_role() to authenticated;

-- This is intentionally a role-only check so login can verify access before
-- the browser registers its protected admin-console session.
create or replace function public.admin_is_authorized()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_role text;
begin
  select r.role into v_role
  from public.lovers_gh_admin_roles r
  where r.user_id = auth.uid() and r.is_active = true;
  return jsonb_build_object('authorized', v_role is not null, 'role', v_role);
end;
$$;
revoke all on function public.admin_is_authorized() from public, anon;
grant execute on function public.admin_is_authorized() to authenticated;

-- Initial role check. Migration 002 strengthens this function to require a
-- registered, non-revoked console session before privileged operations run.
create or replace function public.lovers_gh_is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1 from public.lovers_gh_admin_roles r
    where r.user_id = auth.uid() and r.is_active = true
  );
$$;
revoke all on function public.lovers_gh_is_admin() from public, anon;
grant execute on function public.lovers_gh_is_admin() to authenticated;

create or replace function public.admin_get_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_total bigint := 0;
  v_active bigint := 0;
  v_restricted bigint := 0;
  v_posts bigint := 0;
  v_events bigint := 0;
  v_communities bigint := 0;
  v_subscriptions bigint := 0;
  v_live_rooms bigint := 0;
  v_businesses bigint := 0;
  v_tickets bigint := 0;
  v_webhooks bigint := 0;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;

  if to_regclass('public.profiles') is not null then
    execute 'select count(*) from public.profiles' into v_total;
    execute 'select count(*) from public.profiles where coalesce(account_status, ''active'') = ''active''' into v_active;
    execute 'select count(*) from public.profiles where coalesce(account_status, ''active'') in (''suspended'',''banned'',''blocked'')' into v_restricted;
  end if;
  if to_regclass('public.posts') is not null then execute 'select count(*) from public.posts' into v_posts; end if;
  if to_regclass('public.events') is not null then execute 'select count(*) from public.events' into v_events; end if;
  if to_regclass('public.communities') is not null then execute 'select count(*) from public.communities' into v_communities; end if;
  if to_regclass('public.user_subscriptions') is not null then execute 'select count(*) from public.user_subscriptions' into v_subscriptions; end if;
  if to_regclass('public.live_rooms') is not null then execute 'select count(*) from public.live_rooms' into v_live_rooms; end if;
  if to_regclass('public.businesses') is not null then execute 'select count(*) from public.businesses' into v_businesses; end if;
  if to_regclass('public.support_tickets') is not null then execute 'select count(*) from public.support_tickets' into v_tickets; end if;
  if to_regclass('public.subscription_webhook_events') is not null then execute 'select count(*) from public.subscription_webhook_events' into v_webhooks; end if;

  return jsonb_build_object(
    'total_members', v_total,
    'active_members', v_active,
    'restricted_members', v_restricted,
    'total_posts', v_posts,
    'total_events', v_events,
    'total_communities', v_communities,
    'total_subscriptions', v_subscriptions,
    'total_live_rooms', v_live_rooms,
    'total_businesses', v_businesses,
    'support_tickets', v_tickets,
    'webhook_events', v_webhooks
  );
end;
$$;
revoke all on function public.admin_get_overview() from public, anon;
grant execute on function public.admin_get_overview() to authenticated;

create or replace function public.admin_list_members(
  p_search text default '',
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_rows jsonb;
  v_search text := left(trim(coalesce(p_search, '')), 120);
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 200));
  v_role text;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;
  v_role := public.admin_current_role();
  if v_role not in ('owner','super_admin','moderator','support') then
    raise exception 'member_directory_access_denied' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(x.member_row order by x.created_at desc nulls last), '[]'::jsonb)
  into v_rows
  from (
    select
      jsonb_build_object(
        'id', p.id,
        'full_name', to_jsonb(p)->>'full_name',
        'display_name', to_jsonb(p)->>'display_name',
        'email', case when v_role in ('owner','super_admin','support') then to_jsonb(p)->>'email' else null end,
        'phone', case when v_role in ('owner','super_admin','support') then to_jsonb(p)->>'phone' else null end,
        'country', to_jsonb(p)->>'country',
        'city', to_jsonb(p)->>'city',
        'region', to_jsonb(p)->>'region',
        'verification_status', to_jsonb(p)->>'verification_status',
        'account_status', coalesce(to_jsonb(p)->>'account_status', 'active'),
        'account_status_reason', to_jsonb(p)->>'account_status_reason',
        'created_at', to_jsonb(p)->>'created_at'
      ) as member_row,
      nullif(to_jsonb(p)->>'created_at','')::timestamptz as created_at
    from public.profiles p
    where v_search = ''
      or (v_role = 'moderator' and concat_ws(' ',
          to_jsonb(p)->>'full_name', to_jsonb(p)->>'display_name',
          to_jsonb(p)->>'city', to_jsonb(p)->>'region',
          to_jsonb(p)->>'country', to_jsonb(p)->>'verification_status',
          coalesce(to_jsonb(p)->>'account_status','active')
        ) ilike '%' || v_search || '%')
      or (v_role <> 'moderator' and to_jsonb(p)::text ilike '%' || v_search || '%')
    order by nullif(to_jsonb(p)->>'created_at','')::timestamptz desc nulls last
    limit v_limit
  ) x;
  return v_rows;
end;
$$;
revoke all on function public.admin_list_members(text, integer) from public, anon;
grant execute on function public.admin_list_members(text, integer) to authenticated;

create or replace function public.admin_set_member_status(
  p_user_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_role text;
  v_existing_role text;
  v_rows integer;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;
  v_role := public.admin_current_role();
  if v_role not in ('owner','super_admin') then
    raise exception 'member_status_change_denied' using errcode = '42501';
  end if;
  if p_user_id is null then raise exception 'member_id_required' using errcode = '22023'; end if;
  if p_status not in ('active','suspended','banned','blocked') then
    raise exception 'invalid_account_status' using errcode = '22023';
  end if;

  select r.role into v_existing_role
  from public.lovers_gh_admin_roles r
  where r.user_id = p_user_id and r.is_active = true;
  if v_existing_role in ('owner','super_admin') and v_role <> 'owner' then
    raise exception 'cannot_change_higher_admin_account' using errcode = '42501';
  end if;
  if v_existing_role = 'owner' then
    raise exception 'owner_account_is_protected' using errcode = '42501';
  end if;

  update public.profiles
  set account_status = p_status,
      account_status_reason = nullif(v_reason, ''),
      account_status_updated_at = now()
  where id = p_user_id;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then raise exception 'member_profile_not_found' using errcode = 'P0002'; end if;

  insert into public.lovers_gh_admin_audit(actor_id, action, target_user_id, target_label, details)
  values (auth.uid(), 'member_status_changed', p_user_id, p_user_id::text,
    jsonb_build_object('status', p_status, 'reason', nullif(v_reason,'')));
  return jsonb_build_object('success', true, 'user_id', p_user_id, 'account_status', p_status);
end;
$$;
revoke all on function public.admin_set_member_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_member_status(uuid, text, text) to authenticated;

create or replace function public.admin_recent_audit(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_rows jsonb;
  v_limit integer := greatest(1, least(coalesce(p_limit, 30), 200));
  v_role text;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;
  v_role := public.admin_current_role();
  if v_role not in ('owner','super_admin','moderator','support','finance') then
    raise exception 'audit_access_denied' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  into v_rows
  from (
    select a.id, a.actor_id, a.action, a.target_user_id, a.target_label,
           a.details, a.created_at,
           actor.email as actor_email,
           target.email as target_email
    from public.lovers_gh_admin_audit a
    left join public.profiles actor on actor.id = a.actor_id
    left join public.profiles target on target.id = a.target_user_id
    order by a.created_at desc
    limit v_limit
  ) x;
  return v_rows;
end;
$$;
revoke all on function public.admin_recent_audit(integer) from public, anon;
grant execute on function public.admin_recent_audit(integer) to authenticated;

commit;
notify pgrst, 'reload schema';
