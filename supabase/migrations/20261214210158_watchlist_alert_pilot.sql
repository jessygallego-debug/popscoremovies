-- Preview-only records. Membership deletion retires related observations and previews.
create table public.watchlist_alert_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  country text not null check (country ~ '^[A-Z]{2}$'),
  provider_ids integer[] not null check (cardinality(provider_ids) between 1 and 500 and 0 < all(provider_ids)),
  revision uuid not null default gen_random_uuid()
);

create index watchlist_alert_enabled_users_idx
  on public.watchlist_alert_settings (user_id) where enabled;

create table public.watchlist_alert_observations (
  watchlist_id uuid not null references public.watchlist(id) on delete cascade,
  country text not null,
  provider_id integer not null,
  revision uuid not null,
  checked_at timestamptz not null,
  included boolean,
  included_since timestamptz,
  primary key (watchlist_id, country, provider_id)
);

create table public.watchlist_alert_events (
  watchlist_id uuid not null references public.watchlist(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  movie_id text not null,
  country text not null,
  provider_id integer not null,
  revision uuid not null,
  transition_at timestamptz not null,
  primary key (user_id, movie_id, provider_id, country, transition_at)
);

create index watchlist_alert_events_membership_idx
  on public.watchlist_alert_events (watchlist_id);

alter table public.watchlist_alert_settings enable row level security;
alter table public.watchlist_alert_observations enable row level security;
alter table public.watchlist_alert_events enable row level security;

revoke all on public.watchlist_alert_settings, public.watchlist_alert_observations, public.watchlist_alert_events
  from public, anon, authenticated, service_role;

grant select, insert, update on public.watchlist_alert_settings, public.watchlist_alert_observations to service_role;
grant select, insert on public.watchlist_alert_events to service_role;

create function public.set_watchlist_alert_pilot(p_user uuid, p_country text, p_providers integer[])
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.watchlist_alert_settings as settings (user_id, enabled, country, provider_ids)
  values (p_user, true, p_country, p_providers)
  on conflict (user_id) do update
  set enabled = true, country = excluded.country, provider_ids = excluded.provider_ids,
      revision = gen_random_uuid()
  where not settings.enabled or settings.country <> excluded.country or settings.provider_ids <> excluded.provider_ids;
$$;

create function public.watchlist_alert_candidates(p_after_user uuid, p_after_movie text, p_limit integer)
returns table(user_id uuid, movie_id text, watchlist_id uuid, country text, provider_ids integer[], revision uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select settings.user_id, watchlist.movie_id, watchlist.id, settings.country, settings.provider_ids, settings.revision
  from public.watchlist_alert_settings settings
  join public.watchlist watchlist on watchlist.user_id = settings.user_id
  where settings.enabled and watchlist.movie_id ~ '^[1-9][0-9]{0,9}$'
    and (p_after_user is null or (settings.user_id, watchlist.movie_id) > (p_after_user, p_after_movie))
  order by settings.user_id, watchlist.movie_id
  limit least(greatest(coalesce(p_limit, 12), 1), 12);
$$;

create function public.record_watchlist_alert_observation(
  p_user uuid, p_movie text, p_watchlist_id uuid, p_revision uuid, p_country text,
  p_provider integer, p_checked_at timestamptz, p_included boolean
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  prior public.watchlist_alert_observations%rowtype;
  started timestamptz;
begin
  if p_checked_at is null or p_checked_at < clock_timestamp() - interval '15 minutes'
    or p_checked_at > clock_timestamp() + interval '5 seconds' then
    return false;
  end if;

  -- Serialize runs and preference changes for this owner.
  perform 1 from public.watchlist_alert_settings
  where user_id = p_user and enabled and revision = p_revision and country = p_country
    and p_provider = any(provider_ids)
  for update;
  if not found then return false; end if;

  perform 1 from public.watchlist where id = p_watchlist_id and user_id = p_user and movie_id = p_movie
    and created_at <= p_checked_at
  for key share;
  if not found then return false; end if;

  select * into prior from public.watchlist_alert_observations
  where watchlist_id = p_watchlist_id and country = p_country and provider_id = p_provider;
  if prior.checked_at >= p_checked_at or (p_included is null and prior.checked_at is null) then
    return false;
  end if;

  if p_included is true then
    started := case when prior.included is true and prior.revision = p_revision
      then prior.included_since else p_checked_at end;
  end if;

  insert into public.watchlist_alert_observations (watchlist_id, country, provider_id, revision, checked_at, included, included_since)
  values (p_watchlist_id, p_country, p_provider, p_revision, p_checked_at, p_included, started)
  on conflict (watchlist_id, country, provider_id) do update
  set revision = excluded.revision, checked_at = excluded.checked_at,
      included = excluded.included, included_since = excluded.included_since;

  if p_included is true and prior.included is false and prior.revision = p_revision
    and prior.checked_at >= p_checked_at - interval '72 hours' then
    insert into public.watchlist_alert_events (watchlist_id, user_id, movie_id, country, provider_id, revision, transition_at)
    values (p_watchlist_id, p_user, p_movie, p_country, p_provider, p_revision, p_checked_at)
    on conflict do nothing;
    return found;
  end if;
  return false;
end;
$$;

create view public.watchlist_alert_previews with (security_invoker = true) as
select events.*
from public.watchlist_alert_events events
join public.watchlist_alert_settings settings on settings.user_id = events.user_id
  and settings.revision = events.revision and settings.country = events.country and settings.enabled
  and events.provider_id = any(settings.provider_ids)
join public.watchlist_alert_observations observed on observed.watchlist_id = events.watchlist_id
  and observed.country = events.country and observed.provider_id = events.provider_id
  and observed.revision = events.revision and observed.included is true
  and observed.included_since = events.transition_at
where observed.checked_at > now() - interval '72 hours';

revoke all on public.watchlist_alert_previews from public, anon, authenticated, service_role;
grant select on public.watchlist_alert_previews to service_role;

revoke all on function public.set_watchlist_alert_pilot(uuid, text, integer[]) from public, anon, authenticated, service_role;
revoke all on function public.watchlist_alert_candidates(uuid, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.record_watchlist_alert_observation(uuid, text, uuid, uuid, text, integer, timestamptz, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_watchlist_alert_pilot(uuid, text, integer[]) to service_role;
grant execute on function public.watchlist_alert_candidates(uuid, text, integer) to service_role;
grant execute on function public.record_watchlist_alert_observation(uuid, text, uuid, uuid, text, integer, timestamptz, boolean) to service_role;

create function public.record_watchlist_alert_batch(
  p_user uuid, p_movie text, p_watchlist_id uuid, p_revision uuid, p_country text,
  p_checked_at timestamptz, p_offers jsonb
)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select count(*)::integer
  from jsonb_to_recordset(p_offers) as offer(provider integer, included boolean)
  where public.record_watchlist_alert_observation(
    p_user, p_movie, p_watchlist_id, p_revision, p_country, offer.provider, p_checked_at, offer.included
  );
$$;
revoke all on function public.record_watchlist_alert_batch(uuid, text, uuid, uuid, text, timestamptz, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.record_watchlist_alert_batch(uuid, text, uuid, uuid, text, timestamptz, jsonb) to service_role;
