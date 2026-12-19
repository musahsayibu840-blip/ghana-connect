-- Additive, diagnostic overview: distinguishes a real zero from an unavailable table.
-- Apply after migrations 001, 002 and 003. Does not weaken client RLS.
begin;
create or replace function public.admin_get_overview_diagnostic()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  r record;
  n bigint;
  metrics jsonb := '{}'::jsonb;
  report_total bigint := 0;
  reports_ready boolean := true;
  report_name text;
  report_table text;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode='42501';
  end if;
  for r in
    select * from (values
      ('total_members','profiles','true'),
      ('active_accounts','profiles','coalesce(account_status,''active'') = ''active'''),
      ('restricted_accounts','profiles','coalesce(account_status,''active'') in (''suspended'',''banned'',''blocked'')'),
      ('posts','posts','true'),
      ('comments','post_comments','true'),
      ('post_reports','post_reports','true'),
      ('communities','communities','true'),
      ('community_members','community_members','true'),
      ('matches','matches','true'),
      ('conversations','conversations','true'),
      ('messages','messages','true'),
      ('live_rooms','live_rooms','true'),
      ('stories','user_stories','true'),
      ('events','events','true'),
      ('tickets','event_tickets','true'),
      ('businesses','businesses','true'),
      ('subscriptions','user_subscriptions','status = ''active'''),
      ('payments','subscription_payments','true'),
      ('support_tickets','support_tickets','true'),
      ('ai_usage','ai_conversations','true')
    ) as v(metric, table_name, predicate)
  loop
    if to_regclass('public.'||r.table_name) is null then
      metrics := metrics || jsonb_build_object(r.metric,jsonb_build_object('available',false,'value',null,'table',r.table_name,'error','table_missing'));
    else
      begin
        execute format('select count(*) from public.%I where %s',r.table_name,r.predicate) into n;
        metrics := metrics || jsonb_build_object(r.metric,jsonb_build_object('available',true,'value',n,'table',r.table_name));
      exception when others then
        metrics := metrics || jsonb_build_object(r.metric,jsonb_build_object('available',false,'value',null,'table',r.table_name,'error',sqlstate,'message',sqlerrm));
      end;
    end if;
  end loop;
  foreach report_table in array array['post_reports','community_reports','message_reports'] loop
    if to_regclass('public.'||report_table) is null then
      reports_ready := false;
    else
      begin
        execute format('select count(*) from public.%I',report_table) into n;
        report_total := report_total + n;
      exception when others then
        reports_ready := false;
      end;
    end if;
  end loop;
  if reports_ready then
    metrics := metrics || jsonb_build_object('reports',jsonb_build_object('available',true,'value',report_total,'tables',jsonb_build_array('post_reports','community_reports','message_reports')));
  else
    metrics := metrics || jsonb_build_object('reports',jsonb_build_object('available',false,'value',null,'tables',jsonb_build_array('post_reports','community_reports','message_reports'),'error','one_or_more_report_tables_missing_or_unreadable'));
  end if;
  return jsonb_build_object('metrics',metrics,'checked_at',now(),'role',public.admin_current_role());
end;
$$;
revoke all on function public.admin_get_overview_diagnostic() from public,anon;
grant execute on function public.admin_get_overview_diagnostic() to authenticated;

-- Read-only freshness preflight for the current user's console session.
-- It allows the browser to reject an idle (>15 minute) session before calling
-- admin_touch_session(), which updates last_seen_at. Only the caller's own row is exposed.
create or replace function public.admin_check_session_freshness()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_last_seen timestamptz;
  v_revoked timestamptz;
begin
  if v_user_id is null or v_session_id is null then
    return jsonb_build_object('registered', false, 'fresh', false, 'revoked', false, 'reason', 'authentication_or_session_id_missing');
  end if;
  if not exists (select 1 from public.lovers_gh_admin_roles r where r.user_id=v_user_id and r.is_active=true) then
    return jsonb_build_object('registered', false, 'fresh', false, 'revoked', false, 'reason', 'admin_role_inactive');
  end if;
  select s.last_seen_at, s.revoked_at
    into v_last_seen, v_revoked
    from public.lovers_gh_admin_sessions s
   where s.session_id=v_session_id and s.user_id=v_user_id;
  if not found then
    return jsonb_build_object('registered', false, 'fresh', false, 'revoked', false, 'reason', 'session_not_registered');
  end if;
  return jsonb_build_object(
    'registered', true,
    'fresh', v_revoked is null and v_last_seen > now() - interval '15 minutes',
    'revoked', v_revoked is not null,
    'last_seen_at', v_last_seen,
    'reason', case when v_revoked is not null then 'session_revoked' when v_last_seen <= now() - interval '15 minutes' then 'session_idle_timeout' else 'session_fresh' end
  );
end;
$$;
revoke all on function public.admin_check_session_freshness() from public, anon;
grant execute on function public.admin_check_session_freshness() to authenticated;

commit;
notify pgrst, 'reload schema';
