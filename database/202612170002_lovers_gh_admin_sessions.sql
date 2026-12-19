-- LOVERS GH Admin Session Registry
-- Adds owner/super-admin session visibility and remote revocation of admin-console access.
-- Apply AFTER 202612170001_lovers_gh_admin_foundation.sql.
-- No Supabase secret/service-role key is exposed to the browser.

begin;

create table if not exists public.lovers_gh_admin_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_label text not null default 'Unknown device',
  user_agent text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null
);

create index if not exists lovers_gh_admin_sessions_user_last_seen_idx
  on public.lovers_gh_admin_sessions(user_id, last_seen_at desc);

create index if not exists lovers_gh_admin_sessions_last_seen_idx
  on public.lovers_gh_admin_sessions(last_seen_at desc);

alter table public.lovers_gh_admin_sessions enable row level security;
revoke all on public.lovers_gh_admin_sessions from anon, authenticated, public;

-- A privileged admin RPC is valid only for a registered, non-revoked session.
-- Admin login still checks admin_is_authorized(); the admin page registers this session
-- immediately after role verification and then maintains last_seen_at with a heartbeat.
create or replace function public.lovers_gh_is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select
    exists (
      select 1
      from public.lovers_gh_admin_roles r
      where r.user_id = auth.uid()
        and r.is_active = true
    )
    and exists (
      select 1
      from public.lovers_gh_admin_sessions s
      where s.user_id = auth.uid()
        and s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
        and s.revoked_at is null
        and s.last_seen_at > now() - interval '15 minutes'
    );
$$;
revoke all on function public.lovers_gh_is_admin() from public, anon;
grant execute on function public.lovers_gh_is_admin() to authenticated;

create or replace function public.admin_register_session(p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid;
  v_user_agent text := left(coalesce(p_user_agent, ''), 500);
  v_device_label text := 'Unknown device';
  v_rows integer;
begin
  if v_user_id is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session_id is null then
    raise exception 'auth_session_id_missing' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.lovers_gh_admin_roles r
    where r.user_id = v_user_id and r.is_active = true
  ) then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;

  if v_user_agent ilike '%ipad%' then
    v_device_label := 'iPad';
  elsif v_user_agent ilike '%iphone%' then
    v_device_label := 'iPhone';
  elsif v_user_agent ilike '%android%' then
    v_device_label := 'Android device';
  elsif v_user_agent ilike '%windows%' then
    v_device_label := 'Windows device';
  elsif v_user_agent ilike '%macintosh%' or v_user_agent ilike '%mac os%' then
    v_device_label := 'Mac';
  elsif v_user_agent ilike '%linux%' then
    v_device_label := 'Linux device';
  end if;

  insert into public.lovers_gh_admin_sessions (
    session_id, user_id, device_label, user_agent, first_seen_at, last_seen_at
  ) values (
    v_session_id, v_user_id, v_device_label, nullif(v_user_agent, ''), now(), now()
  )
  on conflict (session_id) do update
    set last_seen_at = now(),
        user_agent = coalesce(excluded.user_agent, public.lovers_gh_admin_sessions.user_agent),
        device_label = case
          when excluded.device_label <> 'Unknown device' then excluded.device_label
          else public.lovers_gh_admin_sessions.device_label
        end
    where public.lovers_gh_admin_sessions.user_id = excluded.user_id
      and public.lovers_gh_admin_sessions.revoked_at is null;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'admin_session_revoked_or_mismatched' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'registered', true,
    'session_id', v_session_id,
    'device_label', v_device_label
  );
end;
$$;
revoke all on function public.admin_register_session(text) from public, anon;
grant execute on function public.admin_register_session(text) to authenticated;

create or replace function public.admin_touch_session()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid;
  v_rows integer;
begin
  if v_user_id is null then
    return jsonb_build_object('active', false, 'reason', 'authentication_required');
  end if;

  v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session_id is null then
    return jsonb_build_object('active', false, 'reason', 'auth_session_id_missing');
  end if;

  if not exists (
    select 1 from public.lovers_gh_admin_roles r
    where r.user_id = v_user_id and r.is_active = true
  ) then
    return jsonb_build_object('active', false, 'reason', 'admin_role_inactive');
  end if;

  update public.lovers_gh_admin_sessions
  set last_seen_at = now()
  where session_id = v_session_id
    and user_id = v_user_id
    and revoked_at is null;

  get diagnostics v_rows = row_count;
  return jsonb_build_object('active', v_rows = 1, 'last_seen_at', case when v_rows = 1 then now() else null end);
end;
$$;
revoke all on function public.admin_touch_session() from public, anon;
grant execute on function public.admin_touch_session() to authenticated;

create or replace function public.admin_list_admins()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_actor_role text;
  v_rows jsonb;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;

  select r.role into v_actor_role
  from public.lovers_gh_admin_roles r
  where r.user_id = auth.uid() and r.is_active = true;

  if v_actor_role not in ('owner', 'super_admin') then
    raise exception 'admin_roster_access_denied' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.granted_at asc), '[]'::jsonb)
  into v_rows
  from (
    select
      r.user_id,
      r.role,
      r.is_active,
      r.granted_at,
      coalesce(p.full_name, 'Unnamed administrator') as full_name,
      p.email,
      count(s.session_id) filter (
        where s.revoked_at is null
          and s.last_seen_at >= now() - interval '3 minutes'
      ) as active_session_count,
      max(s.last_seen_at) filter (where s.revoked_at is null) as last_seen_at
    from public.lovers_gh_admin_roles r
    left join public.profiles p on p.id = r.user_id
    left join public.lovers_gh_admin_sessions s on s.user_id = r.user_id
    group by r.user_id, r.role, r.is_active, r.granted_at, p.full_name, p.email
    order by r.granted_at asc
    limit 100
  ) x;

  return v_rows;
end;
$$;
revoke all on function public.admin_list_admins() from public, anon;
grant execute on function public.admin_list_admins() to authenticated;

create or replace function public.admin_list_sessions()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_actor_role text;
  v_rows jsonb;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;

  select r.role into v_actor_role
  from public.lovers_gh_admin_roles r
  where r.user_id = auth.uid() and r.is_active = true;

  if v_actor_role not in ('owner', 'super_admin') then
    raise exception 'admin_roster_access_denied' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.last_seen_at desc), '[]'::jsonb)
  into v_rows
  from (
    select
      s.session_id,
      s.user_id,
      s.device_label,
      s.user_agent,
      s.first_seen_at,
      s.last_seen_at,
      (s.last_seen_at >= now() - interval '3 minutes') as is_active,
      (s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid) as is_current,
      r.role as admin_role,
      coalesce(p.full_name, 'Unnamed administrator') as full_name,
      p.email
    from public.lovers_gh_admin_sessions s
    join public.lovers_gh_admin_roles r
      on r.user_id = s.user_id and r.is_active = true
    left join public.profiles p on p.id = s.user_id
    where s.revoked_at is null
      and s.last_seen_at > now() - interval '30 days'
    order by s.last_seen_at desc
    limit 200
  ) x;

  return v_rows;
end;
$$;
revoke all on function public.admin_list_sessions() from public, anon;
grant execute on function public.admin_list_sessions() to authenticated;

create or replace function public.admin_revoke_other_sessions()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_current_session_id uuid;
  v_revoked integer;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;

  v_current_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;

  update public.lovers_gh_admin_sessions
  set revoked_at = now(), revoked_by = auth.uid()
  where user_id = v_user_id
    and session_id <> v_current_session_id
    and revoked_at is null;

  get diagnostics v_revoked = row_count;

  insert into public.lovers_gh_admin_audit(actor_id, action, target_user_id, details)
  values (
    auth.uid(),
    'admin_other_sessions_revoked',
    v_user_id,
    jsonb_build_object('revoked_sessions', v_revoked)
  );

  return jsonb_build_object('success', true, 'revoked_sessions', v_revoked);
end;
$$;
revoke all on function public.admin_revoke_other_sessions() from public, anon;
grant execute on function public.admin_revoke_other_sessions() to authenticated;

create or replace function public.admin_revoke_user_sessions(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_actor_role text;
  v_target_role text;
  v_revoked integer;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;

  select r.role into v_actor_role
  from public.lovers_gh_admin_roles r
  where r.user_id = auth.uid() and r.is_active = true;

  if v_actor_role not in ('owner', 'super_admin') then
    raise exception 'admin_session_revoke_denied' using errcode = '42501';
  end if;

  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'cannot_revoke_own_sessions_from_roster' using errcode = '22023';
  end if;

  select r.role into v_target_role
  from public.lovers_gh_admin_roles r
  where r.user_id = p_user_id and r.is_active = true;

  if v_target_role is null then
    raise exception 'target_admin_not_found_or_inactive' using errcode = 'P0002';
  end if;
  if v_target_role = 'owner' then
    raise exception 'owner_sessions_are_protected' using errcode = '42501';
  end if;

  if v_actor_role = 'super_admin' and v_target_role in ('owner', 'super_admin') then
    raise exception 'insufficient_admin_hierarchy' using errcode = '42501';
  end if;

  update public.lovers_gh_admin_sessions
  set revoked_at = now(), revoked_by = auth.uid()
  where user_id = p_user_id and revoked_at is null;

  get diagnostics v_revoked = row_count;

  insert into public.lovers_gh_admin_audit(actor_id, action, target_user_id, details)
  values (
    auth.uid(),
    'admin_sessions_revoked',
    p_user_id,
    jsonb_build_object('revoked_sessions', v_revoked, 'target_role', v_target_role)
  );

  return jsonb_build_object('success', true, 'revoked_sessions', v_revoked, 'target_user_id', p_user_id);
end;
$$;
revoke all on function public.admin_revoke_user_sessions(uuid) from public, anon;
grant execute on function public.admin_revoke_user_sessions(uuid) to authenticated;

create or replace function public.admin_deactivate_admin(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_actor_role text;
  v_target_role text;
  v_revoked integer;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode = '42501';
  end if;

  select r.role into v_actor_role
  from public.lovers_gh_admin_roles r
  where r.user_id = auth.uid() and r.is_active = true;

  if v_actor_role <> 'owner' then
    raise exception 'only_owner_can_deactivate_admins' using errcode = '42501';
  end if;

  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'owner_cannot_deactivate_own_account' using errcode = '22023';
  end if;

  select r.role into v_target_role
  from public.lovers_gh_admin_roles r
  where r.user_id = p_user_id and r.is_active = true
  for update;

  if v_target_role is null then
    raise exception 'target_admin_not_found_or_inactive' using errcode = 'P0002';
  end if;
  if v_target_role = 'owner' then
    raise exception 'owner_role_is_protected' using errcode = '42501';
  end if;

  update public.lovers_gh_admin_roles
  set is_active = false
  where user_id = p_user_id;

  update public.lovers_gh_admin_sessions
  set revoked_at = coalesce(revoked_at, now()),
      revoked_by = coalesce(revoked_by, auth.uid())
  where user_id = p_user_id and revoked_at is null;

  get diagnostics v_revoked = row_count;

  insert into public.lovers_gh_admin_audit(actor_id, action, target_user_id, details)
  values (
    auth.uid(),
    'admin_role_deactivated',
    p_user_id,
    jsonb_build_object('previous_role', v_target_role, 'revoked_sessions', v_revoked)
  );

  return jsonb_build_object('success', true, 'admin_deactivated', true, 'revoked_sessions', v_revoked);
end;
$$;
revoke all on function public.admin_deactivate_admin(uuid) from public, anon;
grant execute on function public.admin_deactivate_admin(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
