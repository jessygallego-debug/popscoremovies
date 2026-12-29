create table public.member_requests (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id),
 kind text not null check (kind in ('report','support','deletion')),
 subject text not null check(length(trim(subject)) between 1 and 500),
 status text not null default 'open' check(status in ('open','reviewing','resolved','dismissed')),
 created_at timestamptz not null default now()
);
create index member_requests_owner on public.member_requests(owner_id,created_at desc);
create index member_requests_queue on public.member_requests(status,created_at);
alter table public.member_requests enable row level security;
revoke all on public.member_requests from public, anon, authenticated;
grant insert(kind,subject) on public.member_requests to authenticated;
grant select, update(status) on public.member_requests to service_role;
create policy submit_own on public.member_requests for insert to authenticated
with check(owner_id = (select auth.uid()) and status = 'open');
