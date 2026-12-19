-- LOVERS GH: enforce selectable/allow-listed admin status changes and require reasons.
-- Apply after admin migrations 001-004. This does not change client-facing RLS policies.

begin;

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
  if p_user_id is null then
    raise exception 'member_id_required' using errcode = '22023';
  end if;
  if p_status not in ('active','suspended','banned','blocked') then
    raise exception 'invalid_account_status' using errcode = '22023';
  end if;
  if p_status in ('suspended','banned','blocked') and length(v_reason) < 3 then
    raise exception 'member_status_reason_required' using errcode = '22023';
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
  if v_rows = 0 then
    raise exception 'member_profile_not_found' using errcode = 'P0002';
  end if;

  insert into public.lovers_gh_admin_audit(actor_id, action, target_user_id, target_label, details)
  values (
    auth.uid(), 'member_status_changed', p_user_id, p_user_id::text,
    jsonb_build_object('status', p_status, 'reason', nullif(v_reason, ''))
  );
  return jsonb_build_object('success', true, 'user_id', p_user_id, 'account_status', p_status);
end;
$$;
revoke all on function public.admin_set_member_status(uuid,text,text) from public, anon;
grant execute on function public.admin_set_member_status(uuid,text,text) to authenticated;

create or replace function public.admin_update_module_status(
  p_module text,
  p_record_id text,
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
  v_table text;
  v_allowed boolean := false;
  v_rows integer;
  v_reason text := left(trim(coalesce(p_reason,'')),500);
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode='42501';
  end if;
  v_role := public.admin_current_role();
  v_table := case lower(p_module)
    when 'posts' then 'posts'
    when 'community_posts' then 'community_posts'
    when 'events' then 'events'
    when 'businesses' then 'businesses'
    else null end;
  if v_table is null then
    raise exception 'status_update_not_supported_for_module' using errcode='22023';
  end if;
  v_allowed := case lower(p_module)
    when 'posts' then p_status in ('published','draft')
    when 'community_posts' then p_status in ('published','draft','scheduled')
    when 'events' then p_status in ('draft','published','completed','cancelled')
    when 'businesses' then p_status in ('pending','approved','rejected')
    else false end;
  if not v_allowed then
    raise exception 'unsupported_status_for_module' using errcode='22023';
  end if;
  if length(v_reason) < 3 then
    raise exception 'status_change_reason_required' using errcode='22023';
  end if;
  if v_role='moderator' and lower(p_module) not in ('posts','community_posts','businesses') then
    raise exception 'module_access_denied' using errcode='42501';
  end if;
  if v_role not in ('owner','super_admin','moderator') then
    raise exception 'module_access_denied' using errcode='42501';
  end if;
  if to_regclass('public.'||v_table) is null then
    raise exception 'module_table_missing' using errcode='42P01';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name=v_table and column_name='status') then
    raise exception 'status_column_missing' using errcode='42703';
  end if;
  execute format('update public.%I t set status=$1 where t.id::text=$2',v_table)
    using p_status,p_record_id;
  get diagnostics v_rows = row_count;
  if v_rows=0 then
    raise exception 'record_not_found_or_not_updated' using errcode='P0002';
  end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details)
    values(auth.uid(),'module_status_changed',p_record_id,
      jsonb_build_object('module',p_module,'status',p_status,'reason',v_reason));
  return jsonb_build_object('success',true,'module',p_module,'id',p_record_id,'status',p_status);
end;
$$;
revoke all on function public.admin_update_module_status(text,text,text,text) from public, anon;
grant execute on function public.admin_update_module_status(text,text,text,text) to authenticated;

create or replace function public.admin_review_event_withdrawal(
  p_request_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_role text;
  v_rows integer;
  v_note text := left(trim(coalesce(p_note,'')),1000);
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode='42501';
  end if;
  v_role := public.admin_current_role();
  if v_role not in ('owner','super_admin','finance') then
    raise exception 'finance_access_denied' using errcode='42501';
  end if;
  if p_decision not in ('approved','rejected','held') then
    raise exception 'invalid_withdrawal_decision' using errcode='22023';
  end if;
  if length(v_note) < 3 then
    raise exception 'withdrawal_review_reason_required' using errcode='22023';
  end if;
  update public.event_withdrawal_requests
    set status=p_decision, admin_note=v_note, reviewed_at=now()
    where id=p_request_id and status in ('pending','held');
  get diagnostics v_rows=row_count;
  if v_rows=0 then
    raise exception 'withdrawal_not_found_or_already_processed' using errcode='P0002';
  end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details)
    values(auth.uid(),'event_withdrawal_reviewed',p_request_id::text,
      jsonb_build_object('decision',p_decision,'note',v_note,'requires_manual_payment',true));
  return jsonb_build_object('success',true,'decision',p_decision,'note','Review only. No money was transferred.');
end;
$$;
revoke all on function public.admin_review_event_withdrawal(uuid,text,text) from public, anon;
grant execute on function public.admin_review_event_withdrawal(uuid,text,text) to authenticated;

commit;
notify pgrst, 'reload schema';
