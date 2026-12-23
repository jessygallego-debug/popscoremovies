-- Server only. No client policies: service_role bypasses RLS.
create schema streaming_quota;
revoke all on schema streaming_quota from public, anon, authenticated;
grant usage on schema streaming_quota to service_role;

create table streaming_quota.months (
  month_start date primary key,
  attempts integer not null check (attempts between 0 and 999)
);
create table streaming_quota.catalog (
  title text primary key check (title ~ '^(movie|tv)/[0-9]+$'),
  options jsonb,
  fresh_until timestamptz,
  lease_until timestamptz,
  ticket uuid
);
alter table streaming_quota.months enable row level security;
alter table streaming_quota.catalog enable row level security;
revoke all on streaming_quota.months, streaming_quota.catalog from public, anon, authenticated, service_role;
grant select, insert, update on streaming_quota.months, streaming_quota.catalog to service_role;

create function public.claim_streaming_lookup(p_title text, p_sparse boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  period date := date_trunc('month', now() at time zone 'UTC')::date;
  cached streaming_quota.catalog%rowtype;
  token uuid := gen_random_uuid();
begin
  select * into cached from streaming_quota.catalog where title = p_title;
  if cached.fresh_until > now() then
    return jsonb_build_object('options', cached.options);
  end if;
  if p_sparse is not true or cached.lease_until > now() then return '{}'; end if;

  -- Serialize misses for one title and recheck after waiting.
  perform pg_advisory_xact_lock(hashtextextended(p_title, 421));
  select * into cached from streaming_quota.catalog where title = p_title;
  if cached.fresh_until > now() then
    return jsonb_build_object('options', cached.options);
  end if;
  if cached.lease_until > now() then return '{}'; end if;

  insert into streaming_quota.months as m values (period, 1)
    on conflict (month_start) do update set attempts = m.attempts + 1
    where m.attempts < 999;
  if not found then return '{}'; end if;

  insert into streaming_quota.catalog (title, ticket, lease_until)
    values (p_title, token, now() + interval '15 minutes')
    on conflict (title) do update set ticket = excluded.ticket, lease_until = excluded.lease_until;
  return jsonb_build_object('ticket', token);
end $$;

create function public.save_streaming_lookup(p_title text, p_ticket uuid, p_options jsonb)
returns void language sql security invoker set search_path = '' as $$
  update streaming_quota.catalog
  set options = p_options, fresh_until = now() + interval '168 hours',
      ticket = null, lease_until = null
  where title = p_title and ticket = p_ticket and lease_until > now()
    and jsonb_typeof(p_options) = 'object';
$$;
revoke execute on function public.claim_streaming_lookup(text,boolean),
  public.save_streaming_lookup(text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.claim_streaming_lookup(text,boolean),
  public.save_streaming_lookup(text,uuid,jsonb) to service_role;
