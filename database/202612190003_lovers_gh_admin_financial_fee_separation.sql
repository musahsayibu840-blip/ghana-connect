-- LOVERS GH financial reporting correction (fee separation and aggregation fix)
-- Apply after 202612190001_lovers_gh_admin_financial_reporting.sql. Safe CREATE OR REPLACE update for existing installations.
-- This function reports only amounts for which the underlying table has a
-- recognisable amount field AND an explicit payment status field. It never
-- treats an active subscription or an event ticket status as proof of payment.

begin;


-- Safe member-name lookup for admin tables. It returns names only, not email,
-- phone or private profile fields, and supports finance role views.
create or replace function public.admin_list_member_labels(p_user_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_role text;
  v_rows jsonb;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode='42501';
  end if;
  v_role := public.admin_current_role();
  if v_role not in ('owner','super_admin','moderator','support','finance') then
    raise exception 'member_label_access_denied' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,
    'name',coalesce(nullif(to_jsonb(p)->>'full_name',''),nullif(to_jsonb(p)->>'display_name',''),'Member')
  )),'[]'::jsonb)
  into v_rows
  from public.profiles p
  where p.id = any(coalesce(p_user_ids[1:100],'{}'::uuid[]));
  return v_rows;
end;
$$;
revoke all on function public.admin_list_member_labels(uuid[]) from public,anon;
grant execute on function public.admin_list_member_labels(uuid[]) to authenticated;

create or replace function public.admin_financial_source_summary(
  p_table text,
  p_amount_candidates text[],
  p_status_candidates text[],
  p_currency_candidates text[],
  p_date_candidates text[],
  p_fee_candidates text[],
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_amount_col text;
  v_status_col text;
  v_currency_col text;
  v_provider_col text;
  v_date_col text;
  v_platform_fee_col text;
  v_provider_fee_col text;
  v_unclassified_fee_col text;
  v_refund_amount_col text;
  v_platform_fee_unit text;
  v_provider_fee_unit text;
  v_unclassified_fee_unit text;
  v_refund_amount_unit text;
  v_unit text;
  v_currency_expr text;
  v_provider_expr text;
  v_amount_expr text;
  v_status_expr text;
  v_platform_fee_expr text;
  v_provider_fee_expr text;
  v_unclassified_fee_expr text;
  v_refund_amount_expr text;
  v_date_filter text;
  v_sql text;
  v_totals jsonb := '[]'::jsonb;
begin
  -- This helper is intentionally not granted to browser roles. The public
  -- summary RPC below is the only supported entry point.
  if p_table not in ('subscription_payments','event_tickets')
     and not (p_table like 'event%payment%' or p_table like 'ticket%payment%'
       or p_table like 'business%payment%' or p_table like 'business%advert%'
       or p_table like 'business%promotion%' or p_table like 'business%campaign%') then
    return jsonb_build_object('available',false,'table',p_table,'reason','This table is not an approved financial source.');
  end if;

  if to_regclass(format('public.%I',p_table)) is null then
    return jsonb_build_object('available',false,'table',p_table,'reason','This payment source is not present in the project database.');
  end if;

  select c.col into v_amount_col
  from unnest(coalesce(p_amount_candidates,'{}'::text[])) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  order by c.ord limit 1;

  select c.col into v_status_col
  from unnest(coalesce(p_status_candidates,'{}'::text[])) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  order by c.ord limit 1;

  select c.col into v_currency_col
  from unnest(coalesce(p_currency_candidates,'{}'::text[])) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  order by c.ord limit 1;

  -- Provider is detected from a small set of common, real column names.
  select c.col into v_provider_col
  from unnest(array['provider','payment_provider','gateway','gateway_name']::text[]) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  order by c.ord limit 1;

  select c.col into v_date_col
  from unnest(coalesce(p_date_candidates,'{}'::text[])) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  order by c.ord limit 1;

  -- Keep LOVERS GH platform charges separate from provider processing costs.
  -- Commission columns represent the platform's recorded commission; provider,
  -- transaction and generic fee columns represent payment processing costs.
  select c.col into v_platform_fee_col
  from unnest(coalesce(p_fee_candidates,'{}'::text[])) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  where c.col in ('platform_fee_minor','platform_fee_pesewas','platform_fee','commission_minor','commission_pesewas','commission')
  order by c.ord limit 1;

  select c.col into v_provider_fee_col
  from unnest(coalesce(p_fee_candidates,'{}'::text[])) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  where c.col in ('provider_fee_minor','provider_fee_pesewas','transaction_fee_minor','transaction_fee_pesewas','payment_fee_minor','processing_fee_minor','processing_fee_pesewas','provider_fee','transaction_fee','payment_fee','processing_fee')
  order by c.ord limit 1;

  select c.col into v_unclassified_fee_col
  from unnest(coalesce(p_fee_candidates,'{}'::text[])) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  where c.col in ('fee_minor','fees_minor','fee','fees')
  order by c.ord limit 1;

  select c.col into v_refund_amount_col
  from unnest(array['refunded_amount_minor','refund_amount_minor','refunded_amount_pesewas','refund_amount_pesewas','refunded_amount','refund_amount']::text[]) with ordinality as c(col,ord)
  join information_schema.columns i on i.table_schema='public' and i.table_name=p_table and i.column_name=c.col
  order by c.ord limit 1;

  if v_amount_col is null or v_status_col is null then
    return jsonb_build_object(
      'available',false,'table',p_table,
      'reason','This table does not contain both a recognised payment amount and an explicit payment status. No revenue total has been guessed.'
    );
  end if;

  v_unit := case when v_amount_col like '%_minor' or v_amount_col like '%_pesewas' then 'minor' else 'major' end;
  if v_currency_col is not null then
    v_currency_expr := format('coalesce(nullif(to_jsonb(t)->>%L, ''''), ''UNKNOWN'')',v_currency_col);
  elsif v_amount_col like '%_pesewas' then
    v_currency_expr := '''GHS''::text';
  else
    v_currency_expr := '''UNKNOWN''::text';
  end if;
  if v_provider_col is not null then
    v_provider_expr := format('coalesce(nullif(to_jsonb(t)->>%L, ''''), ''Not recorded'')',v_provider_col);
  else
    v_provider_expr := '''Not recorded''::text';
  end if;
  v_amount_expr := format(
    'case when coalesce(to_jsonb(t)->>%L, '''') ~ ''^-?[0-9]+([.][0-9]+)?$'' then (to_jsonb(t)->>%L)::numeric else 0::numeric end',
    v_amount_col,v_amount_col
  );
  v_status_expr := format('lower(coalesce(to_jsonb(t)->>%L, ''''))',v_status_col);
  v_platform_fee_unit := case when v_platform_fee_col like '%_minor' or v_platform_fee_col like '%_pesewas' then 'minor' else 'major' end;
  v_provider_fee_unit := case when v_provider_fee_col like '%_minor' or v_provider_fee_col like '%_pesewas' then 'minor' else 'major' end;
  v_unclassified_fee_unit := case when v_unclassified_fee_col like '%_minor' or v_unclassified_fee_col like '%_pesewas' then 'minor' else 'major' end;
  v_refund_amount_unit := case when v_refund_amount_col like '%_minor' or v_refund_amount_col like '%_pesewas' then 'minor' else 'major' end;
  if v_platform_fee_col is null then
    v_platform_fee_expr := '0::numeric';
  else
    v_platform_fee_expr := format(
      'case when coalesce(to_jsonb(t)->>%L, '''') ~ ''^-?[0-9]+([.][0-9]+)?$'' then (to_jsonb(t)->>%L)::numeric else 0::numeric end',
      v_platform_fee_col,v_platform_fee_col
    );
  end if;
  if v_provider_fee_col is null then
    v_provider_fee_expr := '0::numeric';
  else
    v_provider_fee_expr := format(
      'case when coalesce(to_jsonb(t)->>%L, '''') ~ ''^-?[0-9]+([.][0-9]+)?$'' then (to_jsonb(t)->>%L)::numeric else 0::numeric end',
      v_provider_fee_col,v_provider_fee_col
    );
  end if;
  if v_unclassified_fee_col is null then
    v_unclassified_fee_expr := '0::numeric';
  else
    v_unclassified_fee_expr := format(
      'case when coalesce(to_jsonb(t)->>%L, '''') ~ ''^-?[0-9]+([.][0-9]+)?$'' then (to_jsonb(t)->>%L)::numeric else 0::numeric end',
      v_unclassified_fee_col,v_unclassified_fee_col
    );
  end if;
  if v_refund_amount_col is null then
    v_refund_amount_expr := '0::numeric';
  else
    v_refund_amount_expr := format(
      'case when coalesce(to_jsonb(t)->>%L, '''') ~ ''^-?[0-9]+([.][0-9]+)?$'' then (to_jsonb(t)->>%L)::numeric else 0::numeric end',
      v_refund_amount_col,v_refund_amount_col
    );
  end if;
  if v_date_col is null then
    -- Keep the two bind placeholders even when no date column exists. This
    -- lets EXECUTE use the same two parameters while clearly applying no filter.
    v_date_filter := '($1 is null or true) and ($2 is null or true)';
  else
    v_date_filter := format(
      '($1 is null or nullif(to_jsonb(t)->>%L, '''')::timestamptz >= $1) and ($2 is null or nullif(to_jsonb(t)->>%L, '''')::timestamptz < $2)',
      v_date_col,v_date_col
    );
  end if;

  v_sql := format($query$
    select coalesce(jsonb_agg(jsonb_build_object(
      'currency',a.currency_code,
      'provider',a.provider_code,
      'confirmed_amount',a.confirmed_amount,
      'pending_amount',a.pending_amount,
      'failed_amount',a.failed_amount,
      'refunded_amount',a.refunded_amount,
      'recorded_platform_fees',a.recorded_platform_fees,
      'recorded_provider_fees',a.recorded_provider_fees,
      'recorded_unclassified_fees',a.recorded_unclassified_fees,
      'platform_fee_unit',%L,
      'provider_fee_unit',%L,
      'unclassified_fee_unit',%L,
      'refund_amount_unit',%L,
      'refund_amount_tracked',%L,
      'partially_refunded_amount',a.partially_refunded_amount,
      'partially_refunded_count',a.partially_refunded_count,
      'confirmed_count',a.confirmed_count,
      'pending_count',a.pending_count,
      'failed_count',a.failed_count,
      'refunded_count',a.refunded_count
    ) order by a.currency_code,a.provider_code),'[]'::jsonb)
    from (
      select currency_code, provider_code,
        coalesce(sum(amount_value) filter(where status_value in ('success','successful','paid','completed','succeeded','captured')),0) as confirmed_amount,
        coalesce(sum(amount_value) filter(where status_value in ('pending','processing','initiated','awaiting_payment','in_progress')),0) as pending_amount,
        coalesce(sum(amount_value) filter(where status_value in ('failed','abandoned','cancelled','canceled')),0) as failed_amount,
        coalesce(sum(amount_value) filter(where status_value in ('refunded','reversed')),0) as refunded_amount,
        coalesce(sum(refund_amount_value) filter(where status_value='partially_refunded'),0) as partially_refunded_amount,
        coalesce(sum(platform_fee_value) filter(where status_value in ('success','successful','paid','completed','succeeded','captured')),0) as recorded_platform_fees,
      coalesce(sum(provider_fee_value) filter(where status_value in ('success','successful','paid','completed','succeeded','captured')),0) as recorded_provider_fees,
      coalesce(sum(unclassified_fee_value) filter(where status_value in ('success','successful','paid','completed','succeeded','captured')),0) as recorded_unclassified_fees,
        count(*) filter(where status_value in ('success','successful','paid','completed','succeeded','captured')) as confirmed_count,
        count(*) filter(where status_value in ('pending','processing','initiated','awaiting_payment','in_progress')) as pending_count,
        count(*) filter(where status_value in ('failed','abandoned','cancelled','canceled')) as failed_count,
        count(*) filter(where status_value in ('refunded','reversed')) as refunded_count,
        count(*) filter(where status_value='partially_refunded') as partially_refunded_count
      from (
        select %s as currency_code,%s as provider_code,%s as amount_value,%s as status_value,%s as platform_fee_value,%s as provider_fee_value,%s as unclassified_fee_value,%s as refund_amount_value
        from public.%I t where %s
      ) q group by currency_code,provider_code
    ) a
  $query$,v_platform_fee_unit,v_provider_fee_unit,v_unclassified_fee_unit,v_refund_amount_unit,(v_refund_amount_col is not null),
       v_currency_expr,v_provider_expr,v_amount_expr,v_status_expr,v_platform_fee_expr,v_provider_fee_expr,v_unclassified_fee_expr,v_refund_amount_expr,p_table,v_date_filter);

  execute v_sql into v_totals using p_from,p_to;
  return jsonb_build_object(
    'available',true,'table',p_table,'amount_unit',v_unit,
    'amount_field',v_amount_col,'status_field',v_status_col,
    'currency_field',coalesce(v_currency_col,case when v_amount_col like '%_pesewas' then 'GHS implied by pesewas field' else 'not recorded' end),
    'provider_field',coalesce(v_provider_col,'not recorded'),
    'date_filter_available',v_date_col is not null,
    'platform_fee_tracked',v_platform_fee_col is not null,'platform_fee_field',v_platform_fee_col,'platform_fee_unit',v_platform_fee_unit,
    'provider_fee_tracked',v_provider_fee_col is not null,'provider_fee_field',v_provider_fee_col,'provider_fee_unit',v_provider_fee_unit,
    'unclassified_fee_tracked',v_unclassified_fee_col is not null,'unclassified_fee_field',v_unclassified_fee_col,'unclassified_fee_unit',v_unclassified_fee_unit,
    'refund_amount_tracked',v_refund_amount_col is not null,'refund_amount_field',v_refund_amount_col,'refund_amount_unit',v_refund_amount_unit,
    'fee_tracked',(v_platform_fee_col is not null or v_provider_fee_col is not null or v_unclassified_fee_col is not null),
    'by_currency',v_totals
  );
end;
$$;

revoke all on function public.admin_financial_source_summary(text,text[],text[],text[],text[],text[],timestamptz,timestamptz) from public,anon,authenticated;

create or replace function public.admin_get_financial_summary(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_role text;
  v_subscription jsonb;
  v_event_sources jsonb := '[]'::jsonb;
  v_business_sources jsonb := '[]'::jsonb;
  v_active_subscriptions bigint := null;
  v_subscription_status_counts jsonb := '[]'::jsonb;
  v_withdrawals jsonb;
  v_candidate record;
  v_source jsonb;
  v_source_found boolean := false;
  v_count bigint;
  v_pending bigint;
  v_held bigint;
  v_approved bigint;
  v_completed bigint;
  v_pending_pesewas numeric;
  v_held_pesewas numeric;
  v_approved_pesewas numeric;
  v_completed_pesewas numeric;
  v_withdrawal_date_col text;
  v_withdrawal_date_filter text;
  v_has_status boolean;
  v_has_amount boolean;
  v_has_transfer_reference boolean;
begin
  if not public.lovers_gh_is_admin() then
    raise exception 'admin_access_denied' using errcode='42501';
  end if;
  v_role := public.admin_current_role();
  if v_role not in ('owner','super_admin','finance') then
    raise exception 'finance_access_denied' using errcode='42501';
  end if;
  if p_from is not null and p_to is not null and p_to <= p_from then
    raise exception 'date_range_invalid' using errcode='22023';
  end if;

  v_subscription := public.admin_financial_source_summary(
    'subscription_payments',
    array['amount_minor','amount_pesewas','amount'],
    array['status'],
    array['currency','currency_code'],
    array['created_at','paid_at'],
    array['platform_fee_minor','platform_fee_pesewas','commission_minor','commission_pesewas','provider_fee_minor','provider_fee_pesewas','transaction_fee_minor','transaction_fee_pesewas','payment_fee_minor','processing_fee_minor','processing_fee_pesewas','fee_minor','fees_minor'],
    p_from,p_to
  );

  if to_regclass('public.user_subscriptions') is not null
     and exists(select 1 from information_schema.columns where table_schema='public' and table_name='user_subscriptions' and column_name='status') then
    execute 'select count(*) from public.user_subscriptions where lower(coalesce(status::text, '''')) = ''active''' into v_active_subscriptions;
    execute 'select coalesce(jsonb_agg(jsonb_build_object(''status'',status,''records'',record_count) order by status),''[]''::jsonb) from (select coalesce(status::text,''unknown'') status,count(*) record_count from public.user_subscriptions group by status) s'
      into v_subscription_status_counts;
  end if;

  -- Event sales are counted only when a table records an explicit payment status
  -- and an amount. A ticket's existence or ticket status alone is not revenue.
  v_source := public.admin_financial_source_summary(
    'event_tickets',
    array['amount_minor','price_minor','total_amount_minor','amount_pesewas','price_pesewas','total_pesewas'],
    array['payment_status','payment_state','transaction_status'],
    array['currency','currency_code'],
    array['paid_at','created_at'],
    array['platform_fee_minor','platform_fee_pesewas','commission_minor','commission_pesewas','provider_fee_minor','provider_fee_pesewas','transaction_fee_minor','fee_minor'],
    p_from,p_to
  );
  v_event_sources := v_event_sources || jsonb_build_array(v_source);
  if coalesce((v_source->>'available')::boolean,false) then v_source_found := true; end if;

  for v_candidate in
    select table_name from information_schema.tables
    where table_schema='public' and table_type='BASE TABLE'
      and (table_name like 'event%payment%' or table_name like 'ticket%payment%')
      and table_name <> 'event_tickets'
    order by table_name
  loop
    v_source := public.admin_financial_source_summary(
      v_candidate.table_name,
      array['amount_minor','total_amount_minor','amount_pesewas','total_pesewas','amount'],
      array['payment_status','payment_state','status'],
      array['currency','currency_code'],
      array['paid_at','created_at','created_on'],
      array['platform_fee_minor','platform_fee_pesewas','commission_minor','commission_pesewas','provider_fee_minor','provider_fee_pesewas','transaction_fee_minor','transaction_fee_pesewas','payment_fee_minor','processing_fee_minor','processing_fee_pesewas','fee_minor','fees_minor'],
      p_from,p_to
    );
    v_event_sources := v_event_sources || jsonb_build_array(v_source);
    if coalesce((v_source->>'available')::boolean,false) then v_source_found := true; end if;
  end loop;

  for v_candidate in
    select table_name from information_schema.tables
    where table_schema='public' and table_type='BASE TABLE'
      and (table_name like 'business%payment%' or table_name like 'business%advert%'
        or table_name like 'business%promotion%' or table_name like 'business%campaign%')
      and table_name <> 'businesses'
    order by table_name
  loop
    v_source := public.admin_financial_source_summary(
      v_candidate.table_name,
      array['amount_minor','total_amount_minor','budget_minor','amount_pesewas','amount'],
      array['payment_status','payment_state'],
      array['currency','currency_code'],
      array['paid_at','created_at','created_on'],
      array['platform_fee_minor','platform_fee_pesewas','commission_minor','commission_pesewas','provider_fee_minor','provider_fee_pesewas','transaction_fee_minor','transaction_fee_pesewas','payment_fee_minor','processing_fee_minor','processing_fee_pesewas','fee_minor','fees_minor'],
      p_from,p_to
    );
    v_business_sources := v_business_sources || jsonb_build_array(v_source);
  end loop;

  -- Withdrawal requests are obligations/review items, not completed revenue.
  -- Count completed payouts only where a transfer reference is actually stored.
  if to_regclass('public.event_withdrawal_requests') is not null then
    select exists(select 1 from information_schema.columns where table_schema='public' and table_name='event_withdrawal_requests' and column_name='status'),
           exists(select 1 from information_schema.columns where table_schema='public' and table_name='event_withdrawal_requests' and column_name='amount_pesewas'),
           exists(select 1 from information_schema.columns where table_schema='public' and table_name='event_withdrawal_requests' and column_name in ('transfer_reference','payout_reference','provider_reference'))
      into v_has_status,v_has_amount,v_has_transfer_reference;
    select column_name into v_withdrawal_date_col
    from information_schema.columns
    where table_schema='public' and table_name='event_withdrawal_requests'
      and column_name in ('created_at','requested_at','created_on')
    order by case column_name when 'created_at' then 1 when 'requested_at' then 2 else 3 end
    limit 1;
    if v_has_status and v_has_amount then
      if v_withdrawal_date_col is null then
        v_withdrawal_date_filter := '($1 is null or true) and ($2 is null or true)';
      else
        v_withdrawal_date_filter := format('($1 is null or nullif(to_jsonb(t)->>%L, '''')::timestamptz >= $1) and ($2 is null or nullif(to_jsonb(t)->>%L, '''')::timestamptz < $2)',v_withdrawal_date_col,v_withdrawal_date_col);
      end if;
      execute format($q$
        select
          count(*) filter(where lower(t.status::text)='pending'),
          count(*) filter(where lower(t.status::text)='held'),
          count(*) filter(where lower(t.status::text)='approved'),
          count(*) filter(where lower(t.status::text) in ('paid','completed','transferred','processed') and %s),
          count(*) filter(where lower(t.status::text)='rejected'),
          coalesce(sum(t.amount_pesewas) filter(where lower(t.status::text)='pending'),0),
          coalesce(sum(t.amount_pesewas) filter(where lower(t.status::text)='held'),0),
          coalesce(sum(t.amount_pesewas) filter(where lower(t.status::text)='approved'),0),
          coalesce(sum(t.amount_pesewas) filter(where lower(t.status::text) in ('paid','completed','transferred','processed') and %s),0)
        from public.event_withdrawal_requests t where %s
      $q$,case when v_has_transfer_reference then 'nullif(coalesce(to_jsonb(t)->>''transfer_reference'',to_jsonb(t)->>''payout_reference'',to_jsonb(t)->>''provider_reference''),'''') is not null' else 'false' end,
           case when v_has_transfer_reference then 'nullif(coalesce(to_jsonb(t)->>''transfer_reference'',to_jsonb(t)->>''payout_reference'',to_jsonb(t)->>''provider_reference''),'''') is not null' else 'false' end,
           v_withdrawal_date_filter)
      into v_pending,v_held,v_approved,v_completed,v_count,v_pending_pesewas,v_held_pesewas,v_approved_pesewas,v_completed_pesewas
      using p_from,p_to;
      v_withdrawals := jsonb_build_object(
        'available',true,'currency','GHS','amount_unit','minor',
        'pending_count',v_pending,'held_count',v_held,'approved_count',v_approved,
        'confirmed_paid_count',v_completed,'rejected_count',v_count,
        'pending_amount_pesewas',v_pending_pesewas,'held_amount_pesewas',v_held_pesewas,
        'approved_amount_pesewas',v_approved_pesewas,
        'confirmed_paid_amount_pesewas',case when v_has_transfer_reference then v_completed_pesewas else null end,
        'transfer_reference_available',v_has_transfer_reference,
        'date_filter_available',v_withdrawal_date_col is not null,
        'note','Pending, held and approved requests are shown separately. A payout is counted as paid only when a completed status and a transfer reference are both recorded.');
    else
      v_withdrawals := jsonb_build_object('available',false,'reason','The withdrawal table does not expose the expected amount and status fields.');
    end if;
  else
    v_withdrawals := jsonb_build_object('available',false,'reason','No event withdrawal request table was found.');
  end if;

  if jsonb_array_length(v_event_sources)=0 then
    v_event_sources := jsonb_build_array(jsonb_build_object('available',false,'reason','No event payment source is currently recorded.'));
  end if;
  if jsonb_array_length(v_business_sources)=0 then
    v_business_sources := jsonb_build_array(jsonb_build_object('available',false,'reason','No business advertising payment ledger was found. Business profiles alone are not proof of advertising revenue.'));
  end if;

  return jsonb_build_object(
    'checked_at',now(),
    'date_range',jsonb_build_object('from',p_from,'to',p_to),
    'subscription_payments',v_subscription,
    'active_subscriptions',v_active_subscriptions,
    'subscription_status_counts',v_subscription_status_counts,
    'event_payment_sources',v_event_sources,
    'business_advertising_sources',v_business_sources,
    'event_withdrawals',v_withdrawals,
    'other_revenue',jsonb_build_object('available',false,'reason','Other revenue sources are not included until a verified payment ledger is identified.'),
    'financial_rules',jsonb_build_array(
      'Only records with an explicit payment status and a recognised amount field are counted.',
      'Different currencies are kept separate.',
      'Active subscriptions are counts, not proof of money collected.',
      'Event withdrawals are not counted as revenue or completed payouts.',
      'Missing payment ledgers are labelled not tracked rather than shown as zero.'
    )
  );
end;
$$;

revoke all on function public.admin_get_financial_summary(timestamptz,timestamptz) from public,anon;
grant execute on function public.admin_get_financial_summary(timestamptz,timestamptz) to authenticated;

commit;
notify pgrst,'reload schema';
