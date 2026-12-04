"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import GenreSelector from "@/app/components/genre-selector";
import { usePopFile } from "@/app/components/popfile-provider";
import { useHomeScores } from "@/app/components/use-home-scores";
import { MOVIE_REGION_OPTIONS } from "@/lib/movie-locale";
import { movieFilterGenreTmdbIdForKey } from "@/lib/profile-config";
import { addToWatchlist, getUserRatings, getWatchlist, removeFromWatchlist, type WatchlistMovie } from "@/lib/profile-store";
import { MOVIE_GENRE_FILTERS } from "@/lib/tmdb";
import WatchlistCard from "./watchlist-card";

const sortOptions = [
  ["added-desc", "Recently Added"],
  ["added-asc", "Oldest Added"],
  ["score", "Highest PopScore"],
  ["release-desc", "Newest Release"],
  ["release-asc", "Oldest Release"],
  ["title", "Alphabetical (A–Z)"],
] as const;
type Sort = typeof sortOptions[number][0];
type Availability = { key: string; ids: Set<string>; incomplete: boolean };

const primary = "inline-flex min-h-11 items-center justify-center rounded-full bg-yellow-400 px-5 text-sm font-black text-slate-950 hover:bg-yellow-300";
const control = "min-h-11 rounded-xl border border-white/20 bg-slate-950 px-3 text-sm text-white focus-visible:outline-2 focus-visible:outline-yellow-400";
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

function genresFor(movie: WatchlistMovie) {
  const ids = new Set([...(movie.genreNames ?? []), movie.genre ?? ""].map(movieFilterGenreTmdbIdForKey).filter(Boolean));
  if (ids.has("35") && ids.has("10749")) ids.add("romcom");
  return ids;
}

function streamingPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem("popscore.streaming.v1") ?? "null");
    if (MOVIE_REGION_OPTIONS.some(option => option.value && option.value === saved?.country)) {
      const services = Array.isArray(saved.services)
        ? saved.services.filter((id: unknown) => typeof id === "string" && /^[1-9]\d{0,9}$/.test(id)).slice(0, 50)
        : [];
      return { country: String(saved.country), services: services.join(",") };
    }
  } catch {
    // The streaming catalog defaults to the US when browser preferences are unavailable.
  }
  return { country: "US", services: "" };
}

function WatchlistHeading({ count }: { count?: number }) {
  return <header className="mb-4 pt-5 sm:pt-6">
    <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">My Watchlist</h1>
    <p className="mt-1 text-sm text-slate-300">Your next movie night starts here.</p>
    {count !== undefined && <p aria-live="polite" className="mt-2 text-xs font-bold text-yellow-300">{count.toLocaleString("en-US")} saved {count === 1 ? "movie" : "movies"}</p>}
  </header>;
}

function PersonalWatchlist({ userId }: { userId: string }) {
  const [movies, setMovies] = useState<WatchlistMovie[]>();
  const [ratedIds, setRatedIds] = useState(new Set<string>());
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState<string>();
  const [sort, setSort] = useState<Sort>("added-desc");
  const [streaming, setStreaming] = useState<ReturnType<typeof streamingPreferences> | null>(null);
  const [availability, setAvailability] = useState<Availability>();
  const [notice, setNotice] = useState<{ text: string; undo?: WatchlistMovie; error?: boolean }>();
  const pending = useRef(new Set<string>());
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    let current = true;
    void getWatchlist(userId).then(result => { if (current) setMovies(result); })
      .catch(() => { if (current) setLoadError("Could not load your watchlist."); });
    void getUserRatings(userId).then(ratings => {
      if (current) setRatedIds(new Set(ratings.filter(item => item.weights.length && Object.keys(item.ratings).length).map(item => String(item.movieId))));
    }).catch(() => {});
    return () => { current = false; };
  }, [userId, retry]);

  const scores = useHomeScores((movies ?? []).map(movie => ({ id: movie.movieId })));
  const genreIndex = useMemo(() => new Map((movies ?? []).map(movie => [movie.movieId, genresFor(movie)])), [movies]);
  const represented = new Set([...genreIndex.values()].flatMap(ids => [...ids]));
  const genreOptions = MOVIE_GENRE_FILTERS.filter(option => represented.has(option.id));
  const active = genre && represented.has(genre) ? genre : undefined;
  const eligibleIds = [...new Set((movies ?? []).filter(movie => movie.releaseDate && movie.releaseDate <= today && /^[1-9]\d{0,9}$/.test(movie.movieId)).map(movie => movie.movieId))].sort().join(",");
  const availabilityKey = streaming ? `${streaming.country}|${streaming.services}|${eligibleIds}` : "";
  const hasAvailability = availability?.key === availabilityKey;
  const checking = Boolean(streaming && eligibleIds && !hasAvailability);

  useEffect(() => {
    if (!streaming || !eligibleIds || hasAvailability) return;
    const controller = new AbortController();
    const preferences = streaming;
    async function check() {
      const ids = eligibleIds.split(",");
      const verified = new Set<string>();
      let incomplete = false;
      for (let index = 0; index < ids.length && !controller.signal.aborted; index += 20) {
        const params = new URLSearchParams({ ...preferences, movies: ids.slice(index, index + 20).join(",") });
        try {
          const response = await fetch(`/api/streaming/availability?${params}`, { signal: controller.signal });
          if (!response.ok) throw new Error("Availability unavailable");
          const result: { movies: string[]; incomplete: boolean } = await response.json();
          result.movies.forEach(id => verified.add(id));
          incomplete ||= result.incomplete;
        } catch {
          incomplete = true;
        }
      }
      if (!controller.signal.aborted) setAvailability({ key: availabilityKey, ids: verified, incomplete });
    }
    void check();
    return () => controller.abort();
  }, [streaming, eligibleIds, hasAvailability, availabilityKey]);

  async function remove(movie: WatchlistMovie) {
    if (pending.current.has(movie.movieId)) return;
    pending.current.add(movie.movieId);
    setMovies(current => current?.filter(item => item.movieId !== movie.movieId));
    try {
      await removeFromWatchlist(movie.movieId);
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
  const visible = (movies ?? []).filter(movie => (!active || genreIndex.get(movie.movieId)?.has(active)) &&
    (!search || movie.movieTitle.toLocaleLowerCase().includes(search)) &&
    (!streaming || (hasAvailability && availability?.ids.has(movie.movieId))));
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
          <select aria-label="Sort watchlist" value={sort} onChange={event => setSort(event.target.value as Sort)} className={control}>
            {sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button type="button" aria-pressed={Boolean(streaming)} onClick={() => setStreaming(streaming ? null : streamingPreferences())}
            className={`min-h-11 rounded-full border px-3 text-xs font-bold ${streaming ? "border-yellow-400 bg-yellow-400 text-slate-950" : "border-white/15 text-slate-200 hover:border-yellow-400 hover:text-yellow-300"}`}>
            Streaming Now
          </button>
        </div>
        <GenreSelector active={active} genres={genreOptions} onSelect={setGenre} className="mb-4" />
        {checking ? <p role="status" className="text-sm text-slate-300">Checking subscription availability…</p> : <>
          {streaming && hasAvailability && availability?.incomplete && <p role="status" className="mb-3 text-sm text-amber-300">Some availability could not be checked. <button type="button" className="underline" onClick={() => setAvailability(undefined)}>Try again</button></p>}
          {!visible.length ? <section className="py-5">
            <h2 className="text-lg font-bold">No matching movies</h2>
            <p className="mt-1 text-sm text-slate-300">{streaming ? "Try a different search, genre, or streaming selection." : "Try a different search or genre."}</p>
            <button type="button" className="mt-3 min-h-10 text-sm font-bold text-yellow-300 underline" onClick={() => { setQuery(""); setGenre(undefined); setStreaming(null); }}>Clear Filters</button>
          </section> : <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {visible.map(movie => <WatchlistCard key={movie.movieId} movie={movie} score={scores[movie.movieId]} today={today}
              rated={ratedIds.has(movie.movieId)} onRemove={() => void remove(movie)} />)}
          </div>}
        </>}
      </>}
  </>;
}

export default function WatchlistClient() {
  const { user, isLoading } = usePopFile();
  if (user) return <PersonalWatchlist key={user.id} userId={user.id} />;

  return <>
    <WatchlistHeading />
    {isLoading ? <p role="status" className="text-sm text-slate-300">Loading your watchlist…</p> : <section className="py-5">
      <h2 className="text-xl font-bold">Sign in to see your watchlist</h2>
      <Link href="/profile/edit?returnTo=%2Fwatchlist&mode=signin" className={`mt-4 ${primary}`}>Sign In</Link>
    </section>}
  </>;
}
