-- LOVERS GH phone-first authentication + conservative SMS cost control.
-- Additive migration: does not delete users, subscriptions, posts, messages or profile data.
-- Review the trigger inventory in AUDIT-AND-DEPLOY.md before applying in production.

begin;

-- Phone-only Auth users must be able to have a NULL email in public.profiles.
do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles does not exist; stop and inspect the project schema.';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='profiles' and column_name='email'
  ) then
    execute 'alter table public.profiles alter column email drop not null';
  end if;
end $$;

alter table public.profiles
  add column if not exists phone_verified_at timestamptz,
  add column if not exists email_verified_at timestamptz,
  add column if not exists crm_marketing_opt_in boolean not null default false,
  add column if not exists crm_marketing_opt_in_at timestamptz;

comment on column public.profiles.phone_verified_at is 'Timestamp when Supabase Auth confirmed this account phone.';
comment on column public.profiles.email_verified_at is 'Timestamp when Supabase Auth confirmed the optional account email.';
comment on column public.profiles.crm_marketing_opt_in is 'Explicit opt-in for optional LOVERS GH marketing messages; security/transactional messages are separate.';
comment on column public.profiles.crm_marketing_opt_in_at is 'When the member explicitly opted in to marketing communications.';

-- Minimal SMS throttle ledger. It stores a one-way phone hash, never the phone or OTP.
create table if not exists public.lovers_gh_auth_sms_limits (
  id bigint generated always as identity primary key,
  phone_hash text not null,
  sent_at timestamptz not null default now()
);
create index if not exists lovers_gh_auth_sms_limits_phone_time_idx
  on public.lovers_gh_auth_sms_limits (phone_hash, sent_at desc);
alter table public.lovers_gh_auth_sms_limits enable row level security;
revoke all on public.lovers_gh_auth_sms_limits from public, anon, authenticated;
grant all on public.lovers_gh_auth_sms_limits to service_role;

create or replace function public.claim_lovers_gh_sms_send(p_phone_hash text)
returns table(allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_last timestamptz;
  v_hour_count integer;
  v_day_count integer;
  v_wait integer;
begin
  if p_phone_hash is null or p_phone_hash !~ '^[a-f0-9]{64}$' then
    return query select false, 3600;
    return;
  end if;

  -- Serialize simultaneous resend clicks for the same number.
  perform pg_advisory_xact_lock(hashtextextended(p_phone_hash, 0));
  delete from public.lovers_gh_auth_sms_limits where sent_at < now() - interval '2 days';

  select max(sent_at) into v_last
  from public.lovers_gh_auth_sms_limits
  where phone_hash = p_phone_hash;
  if v_last is not null and v_last > now() - interval '60 seconds' then
    v_wait := greatest(1, ceil(extract(epoch from (v_last + interval '60 seconds' - now())))::integer);
    return query select false, v_wait;
    return;
  end if;

  select count(*) into v_hour_count
  from public.lovers_gh_auth_sms_limits
  where phone_hash = p_phone_hash and sent_at > now() - interval '1 hour';
  if v_hour_count >= 3 then
    select greatest(1, ceil(extract(epoch from (min(sent_at) + interval '1 hour' - now())))::integer)
      into v_wait
    from public.lovers_gh_auth_sms_limits
    where phone_hash = p_phone_hash and sent_at > now() - interval '1 hour';
    return query select false, coalesce(v_wait, 3600);
    return;
  end if;

  select count(*) into v_day_count
  from public.lovers_gh_auth_sms_limits
  where phone_hash = p_phone_hash and sent_at > now() - interval '24 hours';
  if v_day_count >= 5 then
    select greatest(1, ceil(extract(epoch from (min(sent_at) + interval '24 hours' - now())))::integer)
      into v_wait
    from public.lovers_gh_auth_sms_limits
    where phone_hash = p_phone_hash and sent_at > now() - interval '24 hours';
    return query select false, coalesce(v_wait, 86400);
    return;
  end if;

  insert into public.lovers_gh_auth_sms_limits(phone_hash) values (p_phone_hash);
  return query select true, 0;
end;
$$;

revoke all on function public.claim_lovers_gh_sms_send(text) from public, anon, authenticated;
grant execute on function public.claim_lovers_gh_sms_send(text) to service_role;

-- IMPORTANT: Existing auth.users profile-creation triggers are intentionally not
-- replaced or duplicated here. Their live definitions must be inspected with
-- the read-only preflight first. If the existing function assumes NEW.email is
-- always non-NULL, update that exact function after reviewing its source and
-- keep all of its existing profile fields/logic. The email column above is
-- made nullable to support phone-only Auth users.

-- Keep profile contact/verification metadata synchronized from Auth on the server.
-- The profile BEFORE trigger prevents a client from forging verification timestamps.
create or replace function public.lovers_gh_sync_auth_identity_to_profile()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if TG_OP = 'UPDATE' and NEW.phone is not distinct from OLD.phone
     and NEW.email is not distinct from OLD.email
     and NEW.phone_confirmed_at is not distinct from OLD.phone_confirmed_at
     and NEW.email_confirmed_at is not distinct from OLD.email_confirmed_at then
    return NEW;
  end if;
  update public.profiles p
  set phone = coalesce(NEW.phone, p.phone),
      email = case when NEW.email_confirmed_at is not null then NEW.email else p.email end,
      phone_verified_at = NEW.phone_confirmed_at,
      email_verified_at = NEW.email_confirmed_at
  where p.id = NEW.id;
  return NEW;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='auth' and c.relname='users'
      and t.tgname='zz_lovers_gh_auth_identity_sync' and not t.tgisinternal
  ) then
    create trigger zz_lovers_gh_auth_identity_sync
      after insert or update on auth.users for each row
      execute function public.lovers_gh_sync_auth_identity_to_profile();
  end if;
end $$;

create or replace function public.lovers_gh_protect_profile_verification_fields()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_phone_verified_at timestamptz;
  v_email_verified_at timestamptz;
  v_auth_phone text;
  v_auth_email text;
begin
  select u.phone_confirmed_at, u.email_confirmed_at, u.phone, u.email
    into v_phone_verified_at, v_email_verified_at, v_auth_phone, v_auth_email
  from auth.users u where u.id = NEW.id;
  NEW.phone_verified_at := v_phone_verified_at;
  NEW.email_verified_at := v_email_verified_at;
  if v_phone_verified_at is not null then NEW.phone := v_auth_phone; end if;
  if v_email_verified_at is not null then NEW.email := v_auth_email; end if;
  return NEW;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='profiles'
      and t.tgname='zz_lovers_gh_protect_verification_fields' and not t.tgisinternal
  ) then
    create trigger zz_lovers_gh_protect_verification_fields
      before insert or update on public.profiles
      for each row execute function public.lovers_gh_protect_profile_verification_fields();
  end if;
end $$;

commit;
