-- LOVERS GH Admin Operations API
-- Apply after 202612170001 and 202612170002.
-- Dynamic data access is limited to a strict table/role allow-list.
-- This is additive and does not alter client-facing RLS policies.

begin;

create table if not exists public.lovers_gh_admin_moderation_reviews (
  id bigint generated always as identity primary key,
  report_type text not null,
  report_id text not null,
  decision text not null check (decision in ('actioned','dismissed','follow_up')),
  notes text,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists lovers_gh_admin_moderation_reviews_report_idx
  on public.lovers_gh_admin_moderation_reviews(report_type, report_id, created_at desc);
alter table public.lovers_gh_admin_moderation_reviews enable row level security;
revoke all on public.lovers_gh_admin_moderation_reviews from public, anon, authenticated;

create or replace function public.admin_list_module_rows(
  p_module text,
  p_search text default '',
  p_limit integer default 60,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_role text;
  v_table text;
  v_search text := left(trim(coalesce(p_search,'')),120);
  v_limit integer := greatest(1,least(coalesce(p_limit,60),100));
  v_offset integer := greatest(0,least(coalesce(p_offset,0),5000));
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
  v_redact text := 'to_jsonb(t) - ARRAY[''password'',''secret'',''access_token'',''refresh_token'',''token'',''api_key'',''service_role_key'',''webhook_secret'']::text[]';
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role := public.admin_current_role();
  v_table := case lower(p_module)
    when 'posts' then 'posts'
    when 'post_reports' then 'post_reports'
    when 'post_comments' then 'post_comments'
    when 'post_likes' then 'post_likes'
    when 'post_reposts' then 'post_reposts'
    when 'post_saves' then 'post_saves'
    when 'post_media' then 'post_media'
    when 'profile_photos' then 'profile_photos'
    when 'community_posts' then 'community_posts'
    when 'communities' then 'communities'
    when 'community_members' then 'community_members'
    when 'community_reports' then 'community_reports'
    when 'community_join_requests' then 'community_join_requests'
    when 'community_categories' then 'community_categories'
    when 'community_polls' then 'community_polls'
    when 'community_post_media' then 'community_post_media'
    when 'community_comments' then 'community_comments'
    when 'community_reactions' then 'community_reactions'
    when 'community_bookmarks' then 'community_bookmarks'
    when 'community_rules' then 'community_rules'
    when 'community_bans' then 'community_bans'
    when 'community_appeals' then 'community_appeals'
    when 'community_invitations' then 'community_invitations'
    when 'community_poll_votes' then 'community_poll_votes'
    when 'community_moderation_actions' then 'community_moderation_actions'
    when 'moderation_actions' then 'moderation_actions'
    when 'community_poll_options' then 'community_poll_options'
    when 'message_reports' then 'message_reports'
    when 'message_attachments' then 'message_attachments'
    when 'message_reactions' then 'message_reactions'
    when 'message_receipts' then 'message_receipts'
    when 'message_requests' then 'message_requests'
    when 'user_blocks' then 'user_blocks'
    when 'conversations' then 'conversations'
    when 'conversation_members' then 'conversation_members'
    when 'messages' then 'messages'
    when 'notifications' then 'notifications'
    when 'events' then 'events'
    when 'event_tickets' then 'event_tickets'
    when 'event_ticket_scans' then 'event_ticket_scans'
    when 'event_scanners' then 'event_scanners'
    when 'event_withdrawal_requests' then 'event_withdrawal_requests'
    when 'event_organizer_payout_methods' then 'event_organizer_payout_methods'
    when 'live_rooms' then 'live_rooms'
    when 'live_participants' then 'live_participants'
    when 'live_room_blocks' then 'live_room_blocks'
    when 'businesses' then 'businesses'
    when 'user_stories' then 'user_stories'
    when 'user_story_views' then 'user_story_views'
    when 'user_story_reactions' then 'user_story_reactions'
    when 'user_story_replies' then 'user_story_replies'
    when 'user_story_audience' then 'user_story_audience'
    when 'user_subscriptions' then 'user_subscriptions'
    when 'subscription_payments' then 'subscription_payments'
    when 'subscription_plans' then 'subscription_plans'
    when 'subscription_prices' then 'subscription_prices'
    when 'subscription_webhook_events' then 'subscription_webhook_events'
    when 'support_tickets' then 'support_tickets'
    when 'support_messages' then 'support_messages'
    when 'support_attachments' then 'support_attachments'
    when 'support_staff' then 'support_staff'
    when 'support_articles' then 'support_articles'
    when 'support_categories' then 'support_categories'
    when 'support_settings' then 'support_settings'
    when 'ai_conversations' then 'ai_conversations'
    when 'ai_messages' then 'ai_messages'
    when 'profiles' then 'profiles'
    when 'public_profiles' then 'public_profiles'
    when 'matches' then 'matches'
    when 'admin_audit' then 'lovers_gh_admin_audit'
    when 'admin_sessions' then 'lovers_gh_admin_sessions'
    else null end;
  if v_table is null then raise exception 'module_not_allowed' using errcode='22023'; end if;

  if v_role in ('owner','super_admin') then null;
  elsif v_role='moderator' and lower(p_module) in ('posts','post_reports','post_comments','post_likes','post_reposts','post_saves','post_media','profile_photos','businesses','message_reports','communities','community_posts','community_post_media','community_comments','community_reactions','community_bookmarks','community_rules','community_bans','community_appeals','community_invitations','community_members','community_reports','community_join_requests','community_categories','community_polls','community_poll_options','community_poll_votes','community_moderation_actions','moderation_actions','live_rooms','live_participants','live_room_blocks','user_stories','user_story_views','user_story_reactions','user_story_replies') then null;
  elsif v_role='support' and lower(p_module) in ('support_tickets','support_messages','support_attachments','support_staff','support_articles','support_categories','support_settings') then null;
  elsif v_role='finance' and lower(p_module) in ('events','event_tickets','event_ticket_scans','event_scanners','event_withdrawal_requests','event_organizer_payout_methods','user_subscriptions','subscription_payments','subscription_plans','subscription_prices','subscription_webhook_events') then null;
  else raise exception 'module_access_denied' using errcode='42501'; end if;

  if to_regclass('public.'||v_table) is null then
    return jsonb_build_object('module',p_module,'table',v_table,'available',false,'total',0,'rows','[]'::jsonb,'message','Table is not present in this project database.');
  end if;
  if lower(p_module)='subscription_webhook_events' then
    v_redact := v_redact || ' - ARRAY[''payload'']::text[]';
  end if;
  if lower(p_module) in ('messages','conversation_members','message_requests','message_attachments','message_reactions','message_receipts','user_blocks','conversations','message_reports','ai_conversations','ai_messages','notifications') then
    v_redact := v_redact || ' - ARRAY[''body'',''content'',''message'',''text'',''prompt'',''response'',''transcript'']::text[]';
  end if;
  if v_role = 'moderator' then
    v_redact := v_redact || ' - ARRAY[''email'',''phone'',''phone_number'',''contact_email'']::text[]';
  end if;

  execute format('select count(*) from public.%I t where ($1 = '''' or (%s)::text ilike ''%%'' || $1 || ''%%'')',v_table,v_redact)
    using v_search into v_total;
  execute format(
    'select coalesce(jsonb_agg(x.row_json order by x.sort_at desc nulls last), ''[]''::jsonb) from (
       select %s as row_json,
              coalesce(nullif(to_jsonb(t)->>''updated_at'','''')::timestamptz,
                       nullif(to_jsonb(t)->>''created_at'','''')::timestamptz) as sort_at
       from public.%I t
       where ($1 = '''' or (%s)::text ilike ''%%'' || $1 || ''%%'')
       order by coalesce(nullif(to_jsonb(t)->>''updated_at'','''')::timestamptz,
                         nullif(to_jsonb(t)->>''created_at'','''')::timestamptz) desc nulls last
       limit $2 offset $3
     ) x', v_redact, v_table, v_redact)
    using v_search,v_limit,v_offset into v_rows;
  return jsonb_build_object('module',p_module,'table',v_table,'available',true,'total',v_total,'rows',v_rows,'limit',v_limit,'offset',v_offset);
end;
$$;
revoke all on function public.admin_list_module_rows(text,text,integer,integer) from public,anon;
grant execute on function public.admin_list_module_rows(text,text,integer,integer) to authenticated;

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
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role := public.admin_current_role();
  v_table := case lower(p_module)
    when 'posts' then 'posts'
    when 'community_posts' then 'community_posts'
    when 'events' then 'events'
    when 'businesses' then 'businesses'
    else null end;
  if v_table is null then raise exception 'status_update_not_supported_for_module' using errcode='22023'; end if;

  v_allowed := case lower(p_module)
    when 'posts' then p_status in ('published','draft')
    when 'community_posts' then p_status in ('published','draft','scheduled')
    when 'events' then p_status in ('draft','published','completed','cancelled')
    when 'businesses' then p_status in ('pending','approved','rejected')
    else false end;
  if not v_allowed then raise exception 'unsupported_status_for_module' using errcode='22023'; end if;
  if v_role='moderator' and lower(p_module) not in ('posts','community_posts','businesses') then raise exception 'module_access_denied' using errcode='42501'; end if;
  if v_role not in ('owner','super_admin','moderator') then raise exception 'module_access_denied' using errcode='42501'; end if;
  if to_regclass('public.'||v_table) is null then raise exception 'module_table_missing' using errcode='42P01'; end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name=v_table and column_name='status') then raise exception 'status_column_missing' using errcode='42703'; end if;
  execute format('update public.%I t set status=$1 where t.id::text=$2',v_table) using p_status,p_record_id;
  get diagnostics v_rows = row_count;
  if v_rows=0 then raise exception 'record_not_found_or_not_updated' using errcode='P0002'; end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details)
    values(auth.uid(),'module_status_changed',p_record_id,jsonb_build_object('module',p_module,'status',p_status,'reason',left(coalesce(p_reason,''),500)));
  return jsonb_build_object('success',true,'module',p_module,'id',p_record_id,'status',p_status);
end;
$$;
revoke all on function public.admin_update_module_status(text,text,text,text) from public,anon;
grant execute on function public.admin_update_module_status(text,text,text,text) to authenticated;

create or replace function public.admin_resolve_report(
  p_report_type text,
  p_report_id text,
  p_decision text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role();
  if v_role not in ('owner','super_admin','moderator') then raise exception 'moderation_access_denied' using errcode='42501'; end if;
  if p_report_type not in ('post_reports','community_reports','message_reports') then raise exception 'report_type_not_allowed' using errcode='22023'; end if;
  if p_decision not in ('actioned','dismissed','follow_up') then raise exception 'invalid_report_decision' using errcode='22023'; end if;
  insert into public.lovers_gh_admin_moderation_reviews(report_type,report_id,decision,notes,actor_id)
    values(p_report_type,left(p_report_id,100),p_decision,left(coalesce(p_notes,''),1000),auth.uid());
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details)
    values(auth.uid(),'moderation_review_recorded',left(p_report_id,100),jsonb_build_object('report_type',p_report_type,'decision',p_decision,'notes',left(coalesce(p_notes,''),1000)));
  return jsonb_build_object('success',true,'decision',p_decision,'note','This records the moderation decision; it does not delete or suppress the reported item.');
end;
$$;
revoke all on function public.admin_resolve_report(text,text,text,text) from public,anon;
grant execute on function public.admin_resolve_report(text,text,text,text) to authenticated;

create or replace function public.admin_set_admin_role(p_user_id uuid,p_role text,p_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_existing_role text;
begin
  if not public.lovers_gh_is_admin() or public.admin_current_role()<>'owner' then raise exception 'owner_only' using errcode='42501'; end if;
  if p_user_id is null or p_user_id=auth.uid() then raise exception 'invalid_admin_target' using errcode='22023'; end if;
  if p_role not in ('super_admin','moderator','support','finance') then raise exception 'role_not_assignable' using errcode='22023'; end if;
  if not exists(select 1 from auth.users where id=p_user_id) then raise exception 'auth_user_not_found' using errcode='P0002'; end if;
  select role into v_existing_role from public.lovers_gh_admin_roles where user_id=p_user_id for update;
  if v_existing_role='owner' then raise exception 'owner_role_is_protected' using errcode='42501'; end if;
  insert into public.lovers_gh_admin_roles(user_id,role,is_active,granted_by,granted_at,updated_at)
    values(p_user_id,p_role,p_active,auth.uid(),now(),now())
  on conflict(user_id) do update set role=excluded.role,is_active=excluded.is_active,granted_by=auth.uid(),updated_at=now();
  if not p_active then update public.lovers_gh_admin_sessions set revoked_at=coalesce(revoked_at,now()),revoked_by=auth.uid() where user_id=p_user_id and revoked_at is null; end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_user_id,details)
    values(auth.uid(),'admin_role_updated',p_user_id,jsonb_build_object('role',p_role,'is_active',p_active));
  return jsonb_build_object('success',true,'user_id',p_user_id,'role',p_role,'is_active',p_active);
end;
$$;
revoke all on function public.admin_set_admin_role(uuid,text,boolean) from public,anon;
grant execute on function public.admin_set_admin_role(uuid,text,boolean) to authenticated;

create or replace function public.admin_get_support_ticket(p_ticket_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text; v_ticket jsonb; v_messages jsonb; v_attachments jsonb;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role();
  if v_role not in ('owner','super_admin','support') then raise exception 'support_access_denied' using errcode='42501'; end if;
  select to_jsonb(t) into v_ticket from public.support_tickets t where t.id=p_ticket_id;
  if v_ticket is null then raise exception 'ticket_not_found' using errcode='P0002'; end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at),'[]'::jsonb) into v_messages from public.support_messages m where m.ticket_id=p_ticket_id;
  select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) into v_attachments from public.support_attachments a where a.ticket_id=p_ticket_id;
  return jsonb_build_object('ticket',v_ticket,'messages',v_messages,'attachments',v_attachments);
end;
$$;
revoke all on function public.admin_get_support_ticket(uuid) from public,anon;
grant execute on function public.admin_get_support_ticket(uuid) to authenticated;

create or replace function public.admin_support_update_ticket(p_ticket_id uuid,p_status text,p_priority text,p_assigned_to uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text; v_rows integer;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role(); if v_role not in ('owner','super_admin','support') then raise exception 'support_access_denied' using errcode='42501'; end if;
  if p_status not in ('open','in_progress','waiting_for_user','resolved','closed') then raise exception 'invalid_ticket_status' using errcode='22023'; end if;
  if p_priority not in ('low','normal','high','urgent') then raise exception 'invalid_ticket_priority' using errcode='22023'; end if;
  if p_assigned_to is not null and not exists(select 1 from public.support_staff where user_id=p_assigned_to) then raise exception 'assignee_not_support_staff' using errcode='22023'; end if;
  update public.support_tickets set status=p_status,priority=p_priority,assigned_to=p_assigned_to,updated_at=now() where id=p_ticket_id;
  get diagnostics v_rows=row_count; if v_rows=0 then raise exception 'ticket_not_found' using errcode='P0002'; end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details) values(auth.uid(),'support_ticket_updated',p_ticket_id::text,jsonb_build_object('status',p_status,'priority',p_priority,'assigned_to',p_assigned_to));
  return jsonb_build_object('success',true);
end;
$$;
revoke all on function public.admin_support_update_ticket(uuid,text,text,uuid) from public,anon;
grant execute on function public.admin_support_update_ticket(uuid,text,text,uuid) to authenticated;

create or replace function public.admin_support_add_message(p_ticket_id uuid,p_body text,p_is_internal boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text; v_id text;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role(); if v_role not in ('owner','super_admin','support') then raise exception 'support_access_denied' using errcode='42501'; end if;
  if length(trim(coalesce(p_body,'')))=0 or length(p_body)>10000 then raise exception 'message_length_invalid' using errcode='22023'; end if;
  if not exists(select 1 from public.support_tickets where id=p_ticket_id) then raise exception 'ticket_not_found' using errcode='P0002'; end if;
  insert into public.support_messages(ticket_id,sender_id,sender_role,body,is_internal)
    values(p_ticket_id,auth.uid(),'staff',trim(p_body),coalesce(p_is_internal,false)) returning id::text into v_id;
  update public.support_tickets set updated_at=now() where id=p_ticket_id;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details) values(auth.uid(),case when p_is_internal then 'support_internal_note_added' else 'support_reply_sent' end,p_ticket_id::text,jsonb_build_object('message_id',v_id));
  return jsonb_build_object('success',true,'message_id',v_id);
end;
$$;
revoke all on function public.admin_support_add_message(uuid,text,boolean) from public,anon;
grant execute on function public.admin_support_add_message(uuid,text,boolean) to authenticated;

create or replace function public.admin_support_save_article(
  p_article_id uuid,p_title text,p_slug text,p_category text,p_excerpt text,p_content text,
  p_is_published boolean,p_is_featured boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text; v_id uuid;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role(); if v_role not in ('owner','super_admin') then raise exception 'owner_only_for_articles' using errcode='42501'; end if;
  if length(trim(coalesce(p_title,''))) not between 3 and 180 or length(trim(coalesce(p_slug,''))) not between 3 and 180 or length(trim(coalesce(p_content,'')))<5 then raise exception 'article_fields_invalid' using errcode='22023'; end if;
  if p_article_id is null then
    insert into public.support_articles(title,slug,category,excerpt,content,is_published,is_featured,author_id,updated_at)
    values(trim(p_title),trim(p_slug),nullif(trim(coalesce(p_category,'')),''),nullif(trim(coalesce(p_excerpt,'')),''),p_content,p_is_published,p_is_featured,auth.uid(),now()) returning id into v_id;
  else
    update public.support_articles set title=trim(p_title),slug=trim(p_slug),category=nullif(trim(coalesce(p_category,'')),''),excerpt=nullif(trim(coalesce(p_excerpt,'')),''),content=p_content,is_published=p_is_published,is_featured=p_is_featured,updated_at=now() where id=p_article_id returning id into v_id;
    if v_id is null then raise exception 'article_not_found' using errcode='P0002'; end if;
  end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details) values(auth.uid(),'support_article_saved',v_id::text,jsonb_build_object('published',p_is_published,'featured',p_is_featured));
  return jsonb_build_object('success',true,'id',v_id);
end;
$$;
revoke all on function public.admin_support_save_article(uuid,text,text,text,text,text,boolean,boolean) from public,anon;
grant execute on function public.admin_support_save_article(uuid,text,text,text,text,text,boolean,boolean) to authenticated;

create or replace function public.admin_support_update_settings(
  p_support_email text,p_facebook_url text,p_instagram_url text,p_tiktok_url text,
  p_youtube_url text,p_x_url text,p_whatsapp_channel_url text,p_whatsapp_community_url text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text; v_rows integer;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role(); if v_role not in ('owner','super_admin') then raise exception 'owner_only_for_support_settings' using errcode='42501'; end if;
  update public.support_settings set support_email=nullif(trim(coalesce(p_support_email,'')),''),facebook_url=nullif(trim(coalesce(p_facebook_url,'')),''),instagram_url=nullif(trim(coalesce(p_instagram_url,'')),''),tiktok_url=nullif(trim(coalesce(p_tiktok_url,'')),''),youtube_url=nullif(trim(coalesce(p_youtube_url,'')),''),x_url=nullif(trim(coalesce(p_x_url,'')),''),whatsapp_channel_url=nullif(trim(coalesce(p_whatsapp_channel_url,'')),''),whatsapp_community_url=nullif(trim(coalesce(p_whatsapp_community_url,'')),'') where id=1;
  get diagnostics v_rows=row_count; if v_rows=0 then raise exception 'support_settings_row_missing' using errcode='P0002'; end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,details) values(auth.uid(),'support_settings_updated','{}'::jsonb);
  return jsonb_build_object('success',true);
end;
$$;
revoke all on function public.admin_support_update_settings(text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.admin_support_update_settings(text,text,text,text,text,text,text,text) to authenticated;

-- Owner-only direct management of the support_staff rows; the existing table columns are user_id, role and created_at.
create or replace function public.admin_support_staff_action(p_user_id uuid,p_role text,p_action text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if not public.lovers_gh_is_admin() or public.admin_current_role()<>'owner' then raise exception 'owner_only' using errcode='42501'; end if;
  if p_user_id is null or p_user_id=auth.uid() then raise exception 'invalid_staff_target' using errcode='22023'; end if;
  if p_action not in ('upsert','remove') then raise exception 'invalid_action' using errcode='22023'; end if;
  if p_action='upsert' and p_role not in ('owner','agent') then raise exception 'invalid_support_role' using errcode='22023'; end if;
  if p_action='remove' then
    delete from public.support_staff where user_id=p_user_id;
  else
    if not exists(select 1 from auth.users where id=p_user_id) then raise exception 'auth_user_not_found' using errcode='P0002'; end if;
    delete from public.support_staff where user_id=p_user_id;
    insert into public.support_staff(user_id,role,created_at) values(p_user_id,p_role,now());
  end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_user_id,details) values(auth.uid(),'support_staff_'||p_action,p_user_id,jsonb_build_object('role',p_role));
  return jsonb_build_object('success',true);
end;
$$;
revoke all on function public.admin_support_staff_action(uuid,text,text) from public,anon;
grant execute on function public.admin_support_staff_action(uuid,text,text) to authenticated;

create or replace function public.admin_review_event_withdrawal(p_request_id uuid,p_decision text,p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text; v_rows integer;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role(); if v_role not in ('owner','super_admin','finance') then raise exception 'finance_access_denied' using errcode='42501'; end if;
  if p_decision not in ('approved','rejected','held') then raise exception 'invalid_withdrawal_decision' using errcode='22023'; end if;
  update public.event_withdrawal_requests set status=p_decision,admin_note=left(coalesce(p_note,''),1000),reviewed_at=now() where id=p_request_id and status in ('pending','held');
  get diagnostics v_rows=row_count; if v_rows=0 then raise exception 'withdrawal_not_found_or_already_processed' using errcode='P0002'; end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details) values(auth.uid(),'event_withdrawal_reviewed',p_request_id::text,jsonb_build_object('decision',p_decision,'note',left(coalesce(p_note,''),1000),'requires_manual_payment',true));
  return jsonb_build_object('success',true,'decision',p_decision,'note','Review only. No money was transferred.');
end;
$$;
revoke all on function public.admin_review_event_withdrawal(uuid,text,text) from public,anon;
grant execute on function public.admin_review_event_withdrawal(uuid,text,text) to authenticated;




create or replace function public.admin_support_save_category(
  p_category_id uuid,p_name text,p_description text,p_is_active boolean,p_sort_order integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text; v_id uuid;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role(); if v_role not in ('owner','super_admin') then raise exception 'owner_only_for_support_categories' using errcode='42501'; end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 80 then raise exception 'category_name_invalid' using errcode='22023'; end if;
  if p_category_id is null then
    insert into public.support_categories(name,description,is_active,sort_order)
      values(trim(p_name),nullif(trim(coalesce(p_description,'')),''),p_is_active,greatest(0,least(coalesce(p_sort_order,0),10000))) returning id into v_id;
  else
    update public.support_categories set name=trim(p_name),description=nullif(trim(coalesce(p_description,'')),''),is_active=p_is_active,sort_order=greatest(0,least(coalesce(p_sort_order,0),10000)) where id=p_category_id returning id into v_id;
    if v_id is null then raise exception 'support_category_not_found' using errcode='P0002'; end if;
  end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details) values(auth.uid(),'support_category_saved',v_id::text,jsonb_build_object('active',p_is_active,'sort_order',p_sort_order));
  return jsonb_build_object('success',true,'id',v_id);
end;
$$;
revoke all on function public.admin_support_save_category(uuid,text,text,boolean,integer) from public,anon;
grant execute on function public.admin_support_save_category(uuid,text,text,boolean,integer) to authenticated;

create or replace function public.admin_update_subscription_plan(p_plan_id uuid,p_is_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_role text; v_rows integer;
begin
  if not public.lovers_gh_is_admin() then raise exception 'admin_access_denied' using errcode='42501'; end if;
  v_role:=public.admin_current_role(); if v_role not in ('owner','super_admin','finance') then raise exception 'finance_access_denied' using errcode='42501'; end if;
  update public.subscription_plans set is_active=p_is_active where id=p_plan_id;
  get diagnostics v_rows=row_count; if v_rows=0 then raise exception 'subscription_plan_not_found' using errcode='P0002'; end if;
  insert into public.lovers_gh_admin_audit(actor_id,action,target_label,details) values(auth.uid(),'subscription_plan_updated',p_plan_id::text,jsonb_build_object('is_active',p_is_active));
  return jsonb_build_object('success',true);
end;
$$;
revoke all on function public.admin_update_subscription_plan(uuid,boolean) from public,anon;
grant execute on function public.admin_update_subscription_plan(uuid,boolean) to authenticated;

commit;
notify pgrst,'reload schema';
