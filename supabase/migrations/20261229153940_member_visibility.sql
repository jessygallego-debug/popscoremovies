-- Additive restrictions intersect existing SELECT policies. Existing members
-- keep their current visibility until they explicitly change a setting.
create schema if not exists popscore_internal;
revoke all on schema popscore_internal from public, anon, authenticated;

create table public.member_visibility (
 user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 hide_profile boolean not null default false,
 hide_journal boolean not null default false,
 hide_watchlist boolean not null default false
);
-- Only settings and block edges are removed on account deletion, never films or ratings.
create table public.member_blocks (
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 blocked_id uuid not null references auth.users(id) on delete cascade,
 primary key(user_id, blocked_id),
 check (user_id <> blocked_id)
);
create index member_blocks_target on public.member_blocks(blocked_id);
alter table public.member_visibility enable row level security;
alter table public.member_blocks enable row level security;
revoke all on public.member_visibility, public.member_blocks from public,anon,authenticated;
grant select,insert on public.member_visibility to authenticated;
grant update(hide_profile,hide_journal,hide_watchlist) on public.member_visibility to authenticated;
grant select,delete on public.member_blocks to authenticated;
grant insert(blocked_id) on public.member_blocks to authenticated;
create policy settings_read on public.member_visibility for select to authenticated using ((select auth.uid())=user_id);
create policy settings_create on public.member_visibility for insert to authenticated with check ((select auth.uid())=user_id);
create policy settings_edit on public.member_visibility for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy blocks_read on public.member_blocks for select to authenticated using ((select auth.uid())=user_id);
create policy blocks_create on public.member_blocks for insert to authenticated with check ((select auth.uid())=user_id);
create policy blocks_remove on public.member_blocks for delete to authenticated using ((select auth.uid())=user_id);

-- The policy needs to inspect preferences that readers cannot list. No viewer
-- parameter, dynamic SQL or API-exposed schema. The caller comes from auth.uid().
create function popscore_internal.visible(target uuid, surface text)
returns boolean language sql stable security definer set search_path = '' as $$
 select case when target=auth.uid() then true
 when surface='follow' then not exists (
   select 1 from public.member_blocks b where
    (b.user_id=target and b.blocked_id=auth.uid()) or
    (b.user_id=auth.uid() and b.blocked_id=target))
 when surface in ('profile','journal','watchlist') then not exists (
   select 1 from public.member_visibility v where v.user_id=target and
   case surface when 'profile' then v.hide_profile when 'journal' then v.hide_journal else v.hide_watchlist end)
 else false end
$$;
revoke all on function popscore_internal.visible(uuid,text) from public;
grant execute on function popscore_internal.visible(uuid,text) to anon,authenticated;
create policy profile_visibility on public.profiles as restrictive for select to anon,authenticated
 using (popscore_internal.visible(user_id,'profile'));
create policy journal_visibility on public.user_movie_watches as restrictive for select to anon,authenticated
 using (popscore_internal.visible(user_id,'journal'));
create policy watchlist_visibility on public.watchlist as restrictive for select to anon,authenticated
 using (popscore_internal.visible(user_id,'watchlist'));
create policy respect_blocks on public.user_follows as restrictive for insert to authenticated
 with check (follower_id=(select auth.uid()) and popscore_internal.visible(following_id,'follow'));

-- Serialize submissions per member. The trigger must count rows hidden from clients.
create function popscore_internal.limit_requests() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.owner_id is distinct from auth.uid() or auth.uid() is null then raise exception 'Sign in required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 10));
 if (select count(*) from public.member_requests where owner_id=new.owner_id
      and created_at>now()-interval '10 minutes') >= 10 then
   raise exception 'Request limit reached. Try again later.';
 end if;
 return new;
end $$;
revoke all on function popscore_internal.limit_requests() from public,anon,authenticated;
create trigger limit_member_requests before insert on public.member_requests
 for each row execute function popscore_internal.limit_requests();
