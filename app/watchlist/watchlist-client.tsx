"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import GenreSelector from "@/app/components/genre-selector";
import { usePopFile } from "@/app/components/popfile-provider";
import { useHomeScores } from "@/app/components/use-home-scores";
import MobileFilterMenu from "@/app/components/mobile-filter-menu";
import { movieFilterGenreTmdbIdForKey } from "@/lib/profile-config";
import { addToWatchlist, getUserRatings, getWatchlist, removeFromWatchlist, type WatchlistMovie } from "@/lib/profile-store";
import { MOVIE_GENRE_FILTERS } from "@/lib/tmdb";
import WatchlistCard from "./watchlist-card";
import { useWatchlistAvailability } from "./use-watchlist-availability";
import WatchlistAlertPilot from "./watchlist-alert-pilot";

const sortOptions = [
  ["added-desc", "Recently Added"],
  ["added-asc", "Oldest Added"],
  ["score", "Highest PopScore"],
  ["release-desc", "Newest Release"],
  ["release-asc", "Oldest Release"],
  ["title", "Alphabetical (A–Z)"],
] as const;
type Sort = typeof sortOptions[number][0];

const primary = "inline-flex min-h-11 items-center justify-center rounded-full bg-yellow-400 px-5 text-sm font-black text-slate-950 hover:bg-yellow-300";
const control = "min-h-11 rounded-xl border border-white/20 bg-slate-950 px-3 text-sm text-white focus-visible:outline-2 focus-visible:outline-yellow-400";
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

function genresFor(movie: WatchlistMovie) {
  const ids = new Set([...(movie.genreNames ?? []), movie.genre ?? ""].map(movieFilterGenreTmdbIdForKey).filter(Boolean));
  if (ids.has("35") && ids.has("10749")) ids.add("romcom");
  return ids;
}

function WatchlistHeading({ count }: { count?: number }) {
  return <header className="mb-4 pt-5 sm:pt-6">
    <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">My Watchlist</h1>
    <p className="mt-1 text-sm text-slate-300">Your next movie night starts here.</p>
    {count !== undefined && <p aria-live="polite" className="mt-2 text-xs font-bold text-yellow-300">{count.toLocaleString("en-US")} saved {count === 1 ? "movie" : "movies"}</p>}
  </header>;
}

function PersonalWatchlist({ userId, alertsEnabled }: { userId: string; alertsEnabled: boolean }) {
  const [movies, setMovies] = useState<WatchlistMovie[]>();
  const [ratedIds, setRatedIds] = useState(new Set<string>());
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState<string>();
  const [upcoming,setUpcoming]=useState(false);
  const [maxRuntime,setMaxRuntime]=useState(0);
  const [year,setYear]=useState("");
  const [onMyServices, setOnMyServices] = useState(false);
  const availability = useWatchlistAvailability((movies ?? []).map(movie => movie.movieId));
  const [sort, setSort] = useState<Sort>("added-desc");
  const [notice, setNotice] = useState<{ text: string; undo?: WatchlistMovie; error?: boolean }>();
  const pending = useRef(new Set<string>());
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    let current = true;
    void getWatchlist(userId).then(result => { if (current) setMovies(result); })
      .catch(() => { if (current) setLoadError("Could not load your watchlist."); });
    void getUserRatings(userId).then(ratings => {
      if (current) setRatedIds(new Set(ratings.filter(item => item.weights.length && Object.keys(item.ratings).length || item.ratingSource === "letterboxd_import" && item.popscore === 100).map(item => String(item.movieId))));
    }).catch(() => {});
    return () => { current = false; };
  }, [userId, retry]);

  const scores = useHomeScores((movies ?? []).map(movie => ({ id: movie.movieId })));
  const genreIndex = useMemo(() => new Map((movies ?? []).map(movie => [movie.movieId, genresFor(movie)])), [movies]);
  const represented = new Set([...genreIndex.values()].flatMap(ids => [...ids]));
  const genreOptions = MOVIE_GENRE_FILTERS.filter(option => represented.has(option.id));
  const active = genre && represented.has(genre) ? genre : undefined;
  async function remove(movie: WatchlistMovie) {
    if (pending.current.has(movie.movieId)) return;
    pending.current.add(movie.movieId);
    setMovies(current => current?.filter(item => item.movieId !== movie.movieId));
    try {
      if (!(await removeFromWatchlist(movie.movieId, userId))) throw new Error("Account changed.");
      setNotice({ text: `${movie.movieTitle} removed.`, undo: movie });
    } catch {
      setMovies(current => [...(current ?? []), movie]);
      setNotice({ text: "Could not remove that movie. Please try again.", error: true });
    } finally {
      pending.current.delete(movie.movieId);
    }
  }

  async function undo(movie: WatchlistMovie) {
    if (pending.current.has(movie.movieId)) return;
    pending.current.add(movie.movieId);
    setNotice({ text: "Restoring movie…" });
    try {
      await addToWatchlist({ ...movie, genre: movie.genre ?? undefined });
      const restored = await getWatchlist(userId).then(list => list.find(item => item.movieId === movie.movieId)).catch(() => undefined);
      setMovies(current => [...(current ?? []).filter(item => item.movieId !== movie.movieId), restored ?? { ...movie, created_at: new Date().toISOString() }]);
      setNotice({ text: `${movie.movieTitle} restored.` });
    } catch {
      setNotice({ text: "Could not restore that movie. Please try again.", error: true, undo: movie });
    } finally {
      pending.current.delete(movie.movieId);
    }
  }

  const search = query.trim().toLocaleLowerCase();
  const visible = (movies ?? []).filter(movie => {
    const coverage = availability.coverage.get(movie.movieId);
    return (!upcoming || Boolean(movie.releaseDate && movie.releaseDate>today)) &&
      (!year || movie.releaseDate?.startsWith(year+"-")) &&
      (!maxRuntime || (coverage?.runtime && coverage.runtime>0 && coverage.runtime<=maxRuntime)) &&
      (!active || genreIndex.get(movie.movieId)?.has(active)) &&
      (!search || movie.movieTitle.toLocaleLowerCase().includes(search)) &&
      (!onMyServices || coverage?.offers.some(availability.matches));
  });
  visible.sort((a, b) => {
    const byAdded = Date.parse(b.created_at) - Date.parse(a.created_at);
    if (sort === "added-asc") return -byAdded;
    if (sort === "score") return (scores[b.movieId]?.score ?? -1) - (scores[a.movieId]?.score ?? -1) || byAdded;
    if (sort === "title") return collator.compare(a.movieTitle, b.movieTitle) || byAdded;
    if (sort === "release-desc" || sort === "release-asc") {
      if (!a.releaseDate || !b.releaseDate) return Number(!a.releaseDate) - Number(!b.releaseDate) || byAdded;
      return (sort === "release-desc" ? b.releaseDate.localeCompare(a.releaseDate) : a.releaseDate.localeCompare(b.releaseDate)) || byAdded;
    }
    return byAdded;
  });

  return <>
    <WatchlistHeading count={movies?.length} />
    {alertsEnabled && <WatchlistAlertPilot userId={userId} country={availability.country} services={[...availability.serviceIds]} />}
    {notice && <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span role={notice.error ? "alert" : "status"} className={notice.error ? "text-amber-300" : "text-slate-300"}>{notice.text}</span>
      {notice.undo && <button type="button" className="min-h-9 font-bold text-yellow-300 underline" onClick={() => void undo(notice.undo!)}>Undo</button>}
    </div>}
    {loadError ? <div role="alert" className="text-sm text-amber-300">{loadError} <button type="button" className="ml-2 underline" onClick={() => { setLoadError(""); setRetry(value => value + 1); }}>Try again</button></div>
      : !movies ? <p role="status" className="text-sm text-slate-300">Loading your watchlist…</p>
      : !movies.length ? <section className="py-6">
        <h2 className="text-xl font-bold">Your next movie night starts here.</h2>
        <p className="mt-2 text-sm text-slate-300">Save movies you&apos;re interested in watching and find them here whenever you&apos;re ready.</p>
        <Link href="/#trending" className={`mt-4 ${primary}`}>Explore Movies</Link>
      </section>
      : <>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[10rem] max-w-md flex-1">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute left-3 top-3.5 size-4 text-slate-400"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
            <input aria-label="Search watchlist" placeholder="Search watchlist..." value={query} onChange={event => setQuery(event.target.value)} className={`w-full pl-9 pr-9 ${control}`} />
            {query && <button type="button" aria-label="Clear watchlist search" onClick={() => setQuery("")} className="absolute inset-y-0 right-0 grid w-9 place-items-center text-lg text-slate-300 hover:text-yellow-300">×</button>}
          </div>
          <select aria-label="Sort watchlist" value={sort} onChange={event => setSort(event.target.value as Sort)} className={`hidden sm:block ${control}`}>
            {sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <MobileFilterMenu ariaLabel="Sort watchlist" label="Sort watchlist" labelClassName="sr-only"
            className="relative w-36 shrink-0 sm:hidden"
            summaryClassName="flex min-h-11 cursor-pointer list-none items-center justify-between gap-1 whitespace-nowrap rounded-xl border border-white/20 bg-background px-3 text-xs text-white focus-visible:outline-2 focus-visible:outline-yellow-400 [&::-webkit-details-marker]:hidden"
            menuClassName="absolute left-0 top-full z-50 mt-2 grid w-44 gap-1 rounded-xl border border-white/15 bg-background p-1.5 shadow-xl min-[360px]:left-auto min-[360px]:right-0"
            selectedValue={sort} options={sortOptions.map(([value, label]) => ({ value, label }))}
            onSelect={value => setSort(value as Sort)} />
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={onMyServices} onChange={event => setOnMyServices(event.target.checked)} className="accent-yellow-400" />
            On my services
          </label>
          <Link href="/streaming" className="text-sm font-bold text-yellow-300 hover:underline">Manage streaming services</Link>
        </div>
        <p className="mb-3 text-xs text-slate-400">Availability in {availability.country} from JustWatch. {onMyServices && !availability.serviceIds.size ? "Select streaming services to see what your subscriptions include." : availability.incomplete ? "Some titles could not be checked." : ""}</p>
        <div className="mb-4 flex flex-wrap items-center gap-4">
          <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={upcoming} onChange={e=>setUpcoming(e.target.checked)}/>Coming soon</label>
          <select className={control} aria-label="Maximum runtime" value={maxRuntime} onChange={e=>setMaxRuntime(Number(e.target.value))}>
            <option value={0}>Any runtime</option>
            {[90,105,120,150,180].map(n=><option key={n} value={n}>Up to {n} minutes</option>)}
          </select>
          <select className={control} aria-label="Release year" value={year} onChange={e=>setYear(e.target.value)}>
            <option value="">All release years</option>
            {[...new Set((movies??[]).map(m=>m.releaseDate?.slice(0,4)).filter(Boolean))].sort().reverse().map(y=><option key={y}>{y}</option>)}
          </select>
        </div>
        {maxRuntime>0&&<p className="mb-3 text-sm text-slate-300">Only movies with a verified runtime are shown.</p>}
        <GenreSelector active={active} genres={genreOptions} onSelect={setGenre} className="mb-4" />
        {!visible.length && availability.loading && (onMyServices || maxRuntime>0) ? <p role="status" className="text-sm text-slate-300">Checking saved movies…</p> : !visible.length ? <section className="py-5">
            <h2 className="text-lg font-bold">No matching movies</h2>
            <p className="mt-1 text-sm text-slate-300">Try a different search or genre, or turn off the service filter.</p>
            <button type="button" className="mt-3 min-h-10 text-sm font-bold text-yellow-300 underline" onClick={() => { setQuery(""); setGenre(undefined); setOnMyServices(false); setUpcoming(false); setYear(""); setMaxRuntime(0); }}>Clear Filters</button>
          </section> : <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {visible.map(movie => <WatchlistCard key={movie.movieId} movie={movie} score={scores[movie.movieId]} today={today} country={availability.country}
              coverage={availability.coverage.get(movie.movieId)}
              rated={ratedIds.has(movie.movieId)} onRemove={() => void remove(movie)} />)}
          </div>}
      </>}
  </>;
}

export default function WatchlistClient({ alertsEnabled }: { alertsEnabled: boolean }) {
  const { user, isLoading } = usePopFile();
  if (user) return <PersonalWatchlist alertsEnabled={alertsEnabled} key={user.id} userId={user.id} />;

  return <>
    <WatchlistHeading />
    {isLoading ? <p role="status" className="text-sm text-slate-300">Loading your watchlist…</p> : <section className="py-5">
      <h2 className="text-xl font-bold">Sign in to see your watchlist</h2>
      <Link href="/profile/edit?returnTo=%2Fwatchlist&mode=signin" className={`mt-4 ${primary}`}>Sign In</Link>
    </section>}
  </>;
}
