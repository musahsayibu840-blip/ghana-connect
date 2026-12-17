-- LOVERS GH Admin Foundation
-- Additive only. Run once in Supabase SQL Editor after reviewing.
begin;

create table if not exists public.lovers_gh_admin_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','super_admin','moderator','support','finance')),
  granted_by uuid references auth.users(id),
  granted_at timestamptz not null default now(),
  is_active boolean not null default true
);
alter table public.lovers_gh_admin_roles enable row level security;
revoke all on public.lovers_gh_admin_roles from anon, authenticated, public;

create table if not exists public.lovers_gh_admin_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_user_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists lovers_gh_admin_audit_created_idx on public.lovers_gh_admin_audit(created_at desc);
alter table public.lovers_gh_admin_audit enable row level security;
revoke all on public.lovers_gh_admin_audit from anon, authenticated, public;

alter table public.profiles add column if not exists account_status text not null default 'active';
alter table public.profiles add column if not exists account_status_reason text;
alter table public.profiles add column if not exists account_status_updated_at timestamptz;
do $$ begin
  alter table public.profiles add constraint lovers_gh_profiles_account_status_check
    check (account_status in ('active','restricted','suspended','banned'));
exception when duplicate_object then null; end $$;

create or replace function public.lovers_gh_is_admin()
returns boolean language sql stable security definer set search_path=public,auth
as $$
  select exists (
    select 1 from public.lovers_gh_admin_roles r
    where r.user_id = auth.uid() and r.is_active = true
  );
$$;
revoke all on function public.lovers_gh_is_admin() from public, anon;
grant execute on function public.lovers_gh_is_admin() to authenticated;

create or replace function public.admin_is_authorized()
returns jsonb language plpgsql stable security definer set search_path=public,auth
as $$
declare v_role text;
begin
  select role into v_role from public.lovers_gh_admin_roles
  where user_id=auth.uid() and is_active=true;
  if v_role is null then return jsonb_build_object('authorized',false); end if;
  return jsonb_build_object('authorized',true,'role',v_role);
end;
$$;
revoke all on function public.admin_is_authorized() from public,anon;
grant execute on function public.admin_is_authorized() to authenticated;

create or replace function public.admin_get_overview()
returns jsonb language plpgsql security definer set search_path=public,auth
as $$
declare v_result jsonb; v_profiles bigint:=0; v_posts bigint:=0; v_events bigint:=0; v_communities bigint:=0; v_subs bigint:=0;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  if to_regclass('public.profiles') is not null then execute 'select count(*) from public.profiles' into v_profiles; end if;
  if to_regclass('public.posts') is not null then execute 'select count(*) from public.posts' into v_posts; end if;
  if to_regclass('public.events') is not null then execute 'select count(*) from public.events' into v_events; end if;
  if to_regclass('public.communities') is not null then execute 'select count(*) from public.communities' into v_communities; end if;
  if to_regclass('public.user_subscriptions') is not null then execute 'select count(*) from public.user_subscriptions' into v_subs; end if;
  select jsonb_build_object(
    'members',v_profiles,'posts',v_posts,'events',v_events,'communities',v_communities,'subscriptions',v_subs,
    'banned',coalesce((select count(*) from public.profiles where account_status='banned'),0),
    'suspended',coalesce((select count(*) from public.profiles where account_status='suspended'),0)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_get_overview() from public,anon;
grant execute on function public.admin_get_overview() to authenticated;

create or replace function public.admin_list_members(p_search text default '', p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path=public,auth
as $$
declare v_rows jsonb;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into v_rows
  from (
    select p.id, p.full_name, p.email, p.phone, p.account_status, p.account_status_reason, p.created_at
    from public.profiles p
    where (coalesce(p.full_name,'')||' '||coalesce(p.email,'')||' '||coalesce(p.phone,'')||' '||p.id::text) ilike '%'||coalesce(p_search,'')||'%'
    order by p.created_at desc nulls last
    limit least(greatest(coalesce(p_limit,50),1),100)
  ) x;
  return v_rows;
end;
$$;
revoke all on function public.admin_list_members(text,integer) from public,anon;
grant execute on function public.admin_list_members(text,integer) to authenticated;

create or replace function public.admin_set_member_status(p_user_id uuid,p_status text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path=public,auth
as $$
declare v_old text;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  if p_status not in ('active','restricted','suspended','banned') then raise exception 'invalid_status'; end if;
  select account_status into v_old from public.profiles where id=p_user_id for update;
  if not found then raise exception 'member_not_found'; end if;
  update public.profiles set account_status=p_status,
    account_status_reason=nullif(left(coalesce(p_reason,''),500),''),
    account_status_updated_at=now()
  where id=p_user_id;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_user_id,details)
  values(auth.uid(),'member_status_changed',p_user_id,jsonb_build_object('from',v_old,'to',p_status,'reason',left(coalesce(p_reason,''),500)));
  return jsonb_build_object('success',true,'status',p_status);
end;
$$;
revoke all on function public.admin_set_member_status(uuid,text,text) from public,anon;
grant execute on function public.admin_set_member_status(uuid,text,text) to authenticated;

create or replace function public.admin_recent_audit(p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path=public,auth
as $$
declare v_rows jsonb;
begin
 if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
 select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) into v_rows
 from (select id,actor_id,action,target_user_id,details,created_at from public.lovers_gh_admin_audit order by created_at desc limit least(greatest(coalesce(p_limit,20),1),100)) a;
 return v_rows;
end;
$$;
revoke all on function public.admin_recent_audit(integer) from public,anon;
grant execute on function public.admin_recent_audit(integer) to authenticated;

commit;
