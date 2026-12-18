-- Raw archives are never stored. Sessions and historical metadata are private.
create table public.movie_import_catalog (
  movie_id text primary key, title_key text not null, release_year integer, imdb_id text, movie jsonb not null
);
create index movie_import_catalog_title_idx on public.movie_import_catalog(title_key,release_year);
create index movie_import_catalog_imdb_idx on public.movie_import_catalog(imdb_id) where imdb_id is not null;
alter table public.movie_import_catalog enable row level security;
revoke all on public.movie_import_catalog from public,anon,authenticated;
grant select,insert,update on public.movie_import_catalog to service_role;
create table public.movie_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'letterboxd' check (provider = 'letterboxd'),
  file_hash text not null check (length(file_hash) = 64),
  status text not null default 'matching' check (status in ('matching','preview','importing','completed')),
  summary jsonb not null,
  matched integer not null default 0,
  unmatched integer not null default 0,
  imported integer not null default 0,
  ratings_added integer not null default 0,
  watchlist_added integer not null default 0,
  views_added integer not null default 0,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  unique(user_id, file_hash)
);
create index movie_imports_user_started_idx on public.movie_imports(user_id, started_at desc);
create table public.movie_import_records (
  import_id uuid not null references public.movie_imports(id) on delete cascade,
  record_key text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null,
  movie jsonb,
  match_status text not null default 'pending' check (match_status in ('pending','matched','unmatched')),
  committed boolean not null default false,
  primary key(import_id, record_key)
);
create index movie_import_records_work_idx on public.movie_import_records(import_id, match_status, committed);
create index movie_import_records_owner_idx on public.movie_import_records(user_id);
create table public.external_movie_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'letterboxd' check (provider = 'letterboxd'),
  record_key text not null,
  movie_id text,
  data jsonb not null,
  import_id uuid not null references public.movie_imports(id),
  updated_at timestamptz not null default now(),
  primary key(user_id, provider, record_key)
);
create index external_movie_history_movie_idx on public.external_movie_history(user_id, movie_id);
alter table public.movie_imports enable row level security;
alter table public.movie_import_records enable row level security;
alter table public.external_movie_history enable row level security;
revoke all on public.movie_imports, public.movie_import_records, public.external_movie_history from public, anon, authenticated;
grant select on public.movie_imports, public.movie_import_records, public.external_movie_history to authenticated;
grant select, insert, update, delete on public.movie_imports, public.movie_import_records, public.external_movie_history to service_role;
create policy "Owners read import sessions" on public.movie_imports for select to authenticated using ((select auth.uid()) = user_id);
create policy "Owners read import records" on public.movie_import_records for select to authenticated using ((select auth.uid()) = user_id);
create policy "Owners read external history" on public.external_movie_history for select to authenticated using ((select auth.uid()) = user_id);

-- Preserve all existing native source values and permissions.
alter table public.movie_ratings drop constraint if exists movie_ratings_rating_source_check;
alter table public.movie_ratings drop constraint if exists movie_ratings_rating_source_valid;
alter table public.movie_ratings add constraint movie_ratings_rating_source_valid
check (rating_source is null or rating_source in ('movie_match','onboarding','bulk','imported','letterboxd_import'));
alter table public.movie_ratings add constraint movie_ratings_letterboxd_shape
check (rating_source is distinct from 'letterboxd_import' or (popscore = 100 and ratings = '{}'::jsonb and weights = '[]'::jsonb));
alter table public.user_movie_watches add column if not exists source_record_identifier text;
alter table public.user_movie_watches add column if not exists movie_metadata jsonb;
create unique index user_movie_watches_import_identity_idx on public.user_movie_watches(user_id, source_record_identifier) where source_record_identifier is not null;

-- A native edit clears provenance even for older clients that omit rating_source.
-- Reject downgrade attempts at the database boundary, including concurrent imports.
create function public.protect_native_import_rating() returns trigger language plpgsql set search_path = '' as $$
declare question_count integer;
begin
  if tg_op = 'UPDATE' and old.rating_source = 'letterboxd_import'
    and (new.rating_source is distinct from 'letterboxd_import' or new.ratings <> '{}'::jsonb or new.weights <> '[]'::jsonb) then
    if jsonb_typeof(new.weights) is distinct from 'array' or jsonb_typeof(new.ratings) is distinct from 'object' then
      raise exception 'Native ratings require complete question responses';
    end if;
    question_count := jsonb_array_length(new.weights);
    if not (question_count = 5 or (question_count = 4 and lower(trim(new.genre)) = 'documentary'
      and new.ratings ?& array['story','informativeValue','presentation','rewatchability']))
      or (select count(distinct q->>'key') from jsonb_array_elements(new.weights) q) <> question_count
      or (select count(*) from jsonb_object_keys(new.ratings)) <> question_count
      or exists (
        select 1 from jsonb_array_elements(new.weights) q
        where case when jsonb_typeof(new.ratings->(q->>'key')) = 'number'
          then (new.ratings->>(q->>'key'))::numeric not between 1 and 5
          else true end
      ) then raise exception 'Native ratings require complete question responses'; end if;
    if new.rating_source = 'letterboxd_import' then new.rating_source := null; end if;
  elsif tg_op = 'UPDATE' and old.rating_source is distinct from 'letterboxd_import'
    and new.rating_source = 'letterboxd_import' then
    raise exception 'A native PopScore cannot be replaced by an import';
  end if;
  if new.rating_source = 'letterboxd_import' and current_user <> 'service_role' then
    raise exception 'Imported ratings must be created by the import service';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_native_import_rating() from public, anon, authenticated;
create trigger protect_native_import_rating before insert or update on public.movie_ratings for each row execute function public.protect_native_import_rating();

-- Service-only RPCs are SECURITY INVOKER: no elevated client-callable functions.
-- Session creation is atomic and serialized per user to bound active work.
create function public.create_movie_import(p_user uuid, p_hash text, p_summary jsonb, p_records jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 42));
  select id into v_id from public.movie_imports where user_id=p_user and file_hash=p_hash;
  if found then return v_id; end if;
  if (select count(*) from public.movie_imports where user_id=p_user and started_at > now()-interval '1 day') >= 5 then
    raise exception 'Daily import limit reached';
  end if;
  if jsonb_array_length(p_records) > 30000 then raise exception 'Too many movies'; end if;
  insert into public.movie_imports(user_id,file_hash,summary) values(p_user,p_hash,p_summary) returning id into v_id;
  insert into public.movie_import_records(import_id,record_key,user_id,data)
  select v_id, value->>'key', p_user, value from jsonb_array_elements(p_records);
  return v_id;
end;
$$;

create function public.commit_movie_import_batch(p_import uuid, p_user uuid)
returns void language plpgsql set search_path = '' as $$
declare s public.movie_imports; r record; v jsonb; n integer; nr integer:=0; nw integer:=0; nv integer:=0; ni integer:=0;
begin
  select * into s from public.movie_imports where id=p_import and user_id=p_user for update;
  if not found then raise exception 'Import not found'; end if;
  if s.status='completed' then return; end if;
  if s.status not in ('preview','importing') then raise exception 'Matching must finish first'; end if;
  update public.movie_imports set status='importing' where id=p_import;
  for r in select * from public.movie_import_records where import_id=p_import and not committed order by record_key limit 100 for update loop
    insert into public.external_movie_history(user_id,record_key,movie_id,data,import_id)
      values(p_user,r.record_key,r.movie->>'movieId',r.data,p_import)
      on conflict(user_id,provider,record_key) do update set data=excluded.data,
        movie_id=coalesce(excluded.movie_id,public.external_movie_history.movie_id),import_id=excluded.import_id,updated_at=now();
    if r.movie is not null then
      ni:=ni+1;
      if (r.data->>'rating')::numeric = 5 then
        insert into public.movie_ratings(user_id,movie_id,movie_title,poster_path,release_date,genre,genre_names,popscore,rating_source,ratings,weights)
        values(p_user,r.movie->>'movieId',r.movie->>'title',r.movie->>'posterPath',r.movie->>'releaseDate',r.movie->>'genre',
          array(select jsonb_array_elements_text(r.movie->'genreNames')),100,'letterboxd_import','{}','[]')
        on conflict(user_id,movie_id) do nothing;
        get diagnostics n = row_count; nr:=nr+n;
      end if;
      if (r.data->>'watchlist')::boolean then
        insert into public.watchlist(user_id,movie_id,movie_title,poster_path,release_date,genre,genre_names)
        values(p_user,r.movie->>'movieId',r.movie->>'title',r.movie->>'posterPath',r.movie->>'releaseDate',r.movie->>'genre',array(select jsonb_array_elements_text(r.movie->'genreNames')))
        on conflict(user_id,movie_id) do nothing;
        get diagnostics n = row_count; nw:=nw+n;
      end if;
      if jsonb_array_length(r.data->'views') > 0 then
        -- Remove only the import's undated placeholder once actual diary events exist.
        delete from public.user_movie_watches where user_id=p_user and source_record_identifier='letterboxd:watched:'||r.record_key and watched_date is null;
        for v in select value from jsonb_array_elements(r.data->'views') loop
          insert into public.user_movie_watches(user_id,movie_id,watched_date,watch_type,runtime_minutes,source_record_identifier,movie_metadata)
          values(p_user,r.movie->>'movieId',(v->>'date')::date,case when (v->>'rewatch')::boolean then 'rewatch' else 'imported' end,
            (r.movie->>'runtime')::integer,'letterboxd:diary:'||(v->>'key'),r.movie)
          on conflict(user_id,source_record_identifier) where source_record_identifier is not null do nothing;
          get diagnostics n = row_count; nv:=nv+n;
        end loop;
      elsif (r.data->>'watched')::boolean and not exists(select 1 from public.user_movie_watches where user_id=p_user and movie_id=r.movie->>'movieId') then
        insert into public.user_movie_watches(user_id,movie_id,watch_type,runtime_minutes,source_record_identifier,movie_metadata)
        values(p_user,r.movie->>'movieId','imported',(r.movie->>'runtime')::integer,'letterboxd:watched:'||r.record_key,r.movie)
        on conflict(user_id,source_record_identifier) where source_record_identifier is not null do nothing;
      end if;
    end if;
    update public.movie_import_records set committed=true where import_id=p_import and record_key=r.record_key;
  end loop;
  update public.movie_imports set imported=imported+ni,ratings_added=ratings_added+nr,watchlist_added=watchlist_added+nw,views_added=views_added+nv where id=p_import;
  if not exists(select 1 from public.movie_import_records where import_id=p_import and not committed) then
    update public.movie_imports set status='completed',completed_at=now() where id=p_import;
  end if;
end;
$$;
revoke all on function public.create_movie_import(uuid,text,jsonb,jsonb), public.commit_movie_import_batch(uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_movie_import(uuid,text,jsonb,jsonb), public.commit_movie_import_batch(uuid,uuid) to service_role;

create function public.refresh_movie_import_progress(p_import uuid,p_user uuid) returns void language plpgsql set search_path = '' as $$
declare m integer; u integer; p integer;
begin
  perform 1 from public.movie_imports where id=p_import and user_id=p_user and status='matching' for update;
  if not found then return; end if;
  select count(*) filter(where match_status='matched'),count(*) filter(where match_status='unmatched'),count(*) filter(where match_status='pending') into m,u,p
    from public.movie_import_records where import_id=p_import;
  update public.movie_imports set matched=m,unmatched=u,status=case when p=0 then 'preview' else 'matching' end where id=p_import;
end;
$$;
revoke all on function public.refresh_movie_import_progress(uuid,uuid) from public,anon,authenticated;
grant execute on function public.refresh_movie_import_progress(uuid,uuid) to service_role;

create function public.store_movie_import_matches(p_import uuid,p_user uuid,p_matches jsonb) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.movie_imports where id=p_import and user_id=p_user and status='matching' for update;
  if not found then return; end if;
  update public.movie_import_records r set movie=nullif(m.value->'movie','null'::jsonb),
    match_status=case when m.value->'movie'='null'::jsonb then 'unmatched' else 'matched' end
  from jsonb_array_elements(p_matches) m where r.import_id=p_import and r.user_id=p_user and r.record_key=m.value->>'key' and r.match_status='pending';
  perform public.refresh_movie_import_progress(p_import,p_user);
end;
$$;
revoke all on function public.store_movie_import_matches(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.store_movie_import_matches(uuid,uuid,jsonb) to service_role;
