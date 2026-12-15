alter table public.user_movie_watches
  add column if not exists movie_metadata jsonb;
