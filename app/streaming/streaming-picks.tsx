"use client";
import {track} from "@vercel/analytics";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import GenreSelector from "@/app/components/genre-selector";
import MobileFilterMenu from "@/app/components/mobile-filter-menu";
import { usePopFile } from "@/app/components/popfile-provider";
import { useHomeScores } from "@/app/components/use-home-scores";
import { MOVIE_REGION_OPTIONS } from "@/lib/movie-locale";
import { movieFilterGenreTmdbIdForKey, movieFilterGenreLabelForKey } from "@/lib/profile-config";
import { getWatchlist, POPSCORE_WATCHLIST_UPDATED_EVENT, type WatchlistMembershipUpdate, type WatchlistMovie } from "@/lib/profile-store";
import { groupStreamingProviders, STREAMING_PREFERENCES_KEY, type StreamingProvider } from "@/lib/streaming-providers";
import { isCustomStreamingGenre, MOVIE_GENRE_FILTERS, type StreamingOffer } from "@/lib/tmdb";
import StreamingCard, { ProviderLogo, streamingCardGrid, useStreamingRatingIds, type StreamingMovie } from "./streaming-card";

const featuredServices = ["Netflix", "Prime Video", "Disney+", "HBO Max", "Max", "Hulu", "Apple TV", "Paramount+", "Peacock"];
const countryOptions = MOVIE_REGION_OPTIONS.filter(option => option.value).map(option => ({ ...option }));
const control = "min-h-11 rounded-xl border border-white/20 bg-background px-3 text-sm text-white focus-visible:outline-2 focus-visible:outline-yellow-400";
const outline = "inline-flex min-h-10 items-center justify-center rounded-full border border-white/20 px-3 text-sm font-bold hover:border-yellow-400 hover:text-yellow-300";
const primary = "inline-flex min-h-10 items-center justify-center rounded-full bg-yellow-400 px-4 text-sm font-bold text-slate-950 hover:bg-yellow-300";
const sorts = [
  ["recent", "Recent Digital Releases"], ["popular", "Most Popular"], ["score", "Highest PopScore"],
  ["new", "Newest Release"], ["old", "Oldest Release"], ["title", "Alphabetical (A–Z)"],
];
const runtimeLimits = [90, 105, 120, 150, 180, 240];

type Results = { movies: StreamingMovie[]; totalPages: number; availabilityIncomplete?: boolean; searchLimited?: boolean; error?: string };

async function json<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Could not retrieve streaming availability.");
  return data as T;
}

function searchable(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

async function savedResults(movies: WatchlistMovie[], country: string, services: string, genre: string, runtime: number | null, signal: AbortSignal): Promise<Results> {
  const verified: StreamingMovie[] = [];
  let incomplete = false;
  let successful = false;
  for (let index = 0; index < movies.length; index += 20) {
    if (signal.aborted) break;
    const batch = movies.slice(index, index + 20);
    const params = new URLSearchParams({ mode: "saved", country, services, movies: batch.map(movie => movie.movieId).join(",") });
    if (genre) params.set("genre", genre);
    if (runtime) params.set("runtime", String(runtime));
    try {
      const data = await json<{ matches: { id: string; providers: number[]; runtime?: number; offers?: StreamingOffer[] }[]; availabilityIncomplete?: boolean }>(`/api/streaming?${params}`, signal);
      successful = true;
      incomplete ||= Boolean(data.availabilityIncomplete);
      const matches = new Map(data.matches.map(match => [match.id, match]));
      for (const movie of batch) {
        const match = matches.get(movie.movieId);
        if (!match?.providers.length) continue;
        verified.push({
          id: Number(movie.movieId), title: movie.movieTitle, release_date: movie.releaseDate ?? "",
          poster_path: movie.posterPath ?? null, backdrop_path: null, overview: "", popularity: 0, vote_average: 0,
          streamingProviderIds: match.providers, runtime: match.runtime, offers: match.offers,
          savedGenreNames: [...new Set([...(movie.genreNames ?? []), movie.genre ?? ""].filter(Boolean).map(movieFilterGenreLabelForKey))],
        });
      }
    } catch { incomplete = true; }
  }
  if (movies.length && !successful && !signal.aborted) throw new Error("Could not check your saved movies. Try again.");
  return { movies: verified, totalPages: 1, availabilityIncomplete: incomplete };
}

export default function StreamingPicks({ path = "/streaming" }: { path?: "/streaming" | "/now-streaming" }) {
  const { user } = usePopFile();
  const userId = user?.id;
  const [prefs, setPrefs] = useState<{ country: string; services: string[]; customized?: boolean }>();
  const [providerData, setProviderData] = useState<{ country: string; providers: StreamingProvider[]; error?: string }>();
  const [movieProviders, setMovieProviders] = useState<{ country: string; providers: StreamingProvider[]; incomplete?: boolean; error?: string }>();
  const [providerRetry, setProviderRetry] = useState(0);
  const manageServices = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<string[]>();
  const [providerSearch, setProviderSearch] = useState("");
  const [genre, setGenre] = useState<string>();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [rentals,setRentals]=useState(false);
  const [batch,setBatch]=useState({key:"",offset:0});
  const [tonight, setTonight] = useState(false);
  const [runtimeLimit, setRuntimeLimit] = useState(120);
  const runtime = tonight ? runtimeLimit : null;
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("recent");
  const [watchlistEnabled, setWatchlistOnly] = useState(false);
  const watchlistOnly = Boolean(userId && watchlistEnabled);
  const [watchlist, setWatchlist] = useState<{ userId: string; movies: WatchlistMovie[]; error?: string }>();
  const ratedIds = useStreamingRatingIds(userId);
  const [result, setResult] = useState<{ key: string; data: Results }>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      const params = new URLSearchParams(window.location.search);
      const restoredGenre = params.get("genre");
      setTonight(path === "/streaming" && params.get("view") === "tonight");
      setRentals(params.get("rentals")==="1");
      const restoredRuntime = Number(params.get("runtime"));
      if (runtimeLimits.includes(restoredRuntime)) setRuntimeLimit(restoredRuntime);
      if (MOVIE_GENRE_FILTERS.some(option => option.id === restoredGenre)) setGenre(restoredGenre!);
      const rawQuery = params.get("query")?.trim().slice(0, 100) ?? "";
      const restoredQuery = rawQuery.length >= 2 ? rawQuery : "";
      setInput(restoredQuery);
      setQuery(restoredQuery);
      const restoredSort = params.get("sort");
      if (restoredSort && ["new", "old", "popular", "title", "score"].includes(restoredSort)) setSort(restoredSort);
      const restoredPage = Number(params.get("page"));
      if (restoredQuery && Number.isSafeInteger(restoredPage) && restoredPage > 1 && restoredPage <= 500) setPage(restoredPage);
      setWatchlistOnly(params.get("watchlist") === "1");
      let saved: { country?: string; services?: unknown; customized?: boolean } | null = null;
      try { saved = JSON.parse(localStorage.getItem(STREAMING_PREFERENCES_KEY) ?? "null"); } catch { /* Browser storage is optional. */ }
      const country = [params.get("country"), saved?.country].find(value => countryOptions.some(option => option.value === value)) ?? "US";
      const ids = params.has("services") ? params.get("services")?.split(",") : saved?.country === country ? saved.services : [];
      const services = Array.isArray(ids) ? [...new Set(ids.filter((id: unknown): id is string => typeof id === "string" && /^\d+$/.test(id)))].slice(0, 500) : [];
      setPrefs({ country, services, customized: params.has("services") || saved?.customized === true || services.length > 0 });
    });
    return () => { current = false; };
  }, [path]);

  useEffect(() => {
    if (prefs) {
      try { localStorage.setItem(STREAMING_PREFERENCES_KEY, JSON.stringify(prefs)); } catch { /* Storage is optional. */ }
    }
  }, [prefs]);

  const country = prefs?.country;
  const managing = draft !== undefined;
  const managed = movieProviders?.country === country ? movieProviders : undefined;
  useEffect(() => {
    if (!country || !managing || managed) return;
    const controller = new AbortController();
    void json<{ providers: StreamingProvider[]; incomplete?: boolean }>(`/api/streaming?mode=movie-providers&country=${encodeURIComponent(country)}`, controller.signal)
      .then(data => { if (!controller.signal.aborted) setMovieProviders({ country, ...data }); })
      .catch(() => { if (!controller.signal.aborted) setMovieProviders({ country, providers: [], error: "Could not check which services carry movies." }); });
    return () => controller.abort();
  }, [country, managing, managed, providerRetry]);
  useEffect(() => {
    if (!country) return;
    const controller = new AbortController();
    void json<{ providers: StreamingProvider[] }>(`/api/streaming?mode=providers&country=${encodeURIComponent(country)}`, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        const providers = groupStreamingProviders(data.providers);
        setProviderData({ country, providers });
        setPrefs(previous => {
          if (!previous || previous.country !== country) return previous;
          const services = providers.filter(provider => (provider.provider_ids ?? [provider.provider_id]).some(id => previous.services.includes(String(id))))
            .map(provider => String(provider.provider_id));
          return services.join(",") === previous.services.join(",") ? previous : { ...previous, services };
        });
      })
      .catch(() => { if (!controller.signal.aborted) setProviderData({ country, providers: [], error: "Could not load streaming services." }); });
    return () => controller.abort();
  }, [country, retry]);

  useEffect(() => {
    if (!watchlistOnly || !userId) return;
    let current = true;
    void getWatchlist(userId).then(movies => { if (current) setWatchlist({ userId, movies }); })
      .catch(() => { if (current) setWatchlist({ userId, movies: [], error: "Could not load your watchlist." }); });
    function removeSaved(event: Event) {
      const update = (event as CustomEvent<WatchlistMembershipUpdate>).detail;
      if (update.userId !== userId || update.isOnWatchlist) return;
      setWatchlist(previous => previous?.userId === userId
        ? { ...previous, movies: previous.movies.filter(movie => movie.movieId !== update.movieId) }
        : previous);
    }
    window.addEventListener(POPSCORE_WATCHLIST_UPDATED_EVENT, removeSaved);
    return () => {
      current = false;
      window.removeEventListener(POPSCORE_WATCHLIST_UPDATED_EVENT, removeSaved);
    };
  }, [watchlistOnly, userId, retry]);

  const regional = providerData?.country === country ? providerData : undefined;
  const providers = regional?.providers ?? [];
  const selected = providers.filter(provider => (provider.provider_ids ?? [provider.provider_id]).some(id => prefs?.services.includes(String(id))));
  const serviceKey = selected.map(provider => provider.provider_id).join(",");
  const activeWatchlist = watchlistOnly && watchlist?.userId === userId ? watchlist : undefined;
  const savedMovies = activeWatchlist?.movies;
  const searchSort = query && !watchlistOnly && ["title", "new", "old"].includes(sort) ? sort : "";
  const key = JSON.stringify([country, serviceKey, genre, query, page, searchSort, runtime, watchlistOnly, userId, savedMovies?.map(movie => movie.movieId), retry]);
  const current = result?.key === key ? result.data : undefined;
  const data = current?.movies ?? [];
  const scores = useHomeScores(data);
  const today = new Date().toISOString().slice(0, 10);
  const lookupReady = Boolean(regional && !regional.error);

  useEffect(() => {
    if (!country || !lookupReady || (watchlistOnly && !savedMovies)) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ country, services: serviceKey, genre: genre ?? "", query, page: query ? String(page) : "1", mode: query ? "search" : "featured" });
    if (searchSort) params.set("sort", searchSort);
    if (runtime) params.set("runtime", String(runtime));
    const terms = searchable(query).split(" ").filter(Boolean);
    const customGenre = genre && isCustomStreamingGenre(genre) ? genre : "";
    const request = watchlistOnly
      ? savedResults((savedMovies ?? []).filter(movie => /^[1-9]\d{0,9}$/.test(movie.movieId) &&
          (!genre || customGenre || [...(movie.genreNames ?? []), movie.genre ?? ""].some(name => movieFilterGenreTmdbIdForKey(name) === genre)) &&
          (!terms.length || terms.every(term => searchable(movie.movieTitle).includes(term)))), country, serviceKey, customGenre, runtime, controller.signal)
      : json<Results>(`/api/streaming?${params}`, controller.signal);
    void request.then(data => { if (!controller.signal.aborted) setResult({ key, data }); })
      .catch((error: Error) => { if (!controller.signal.aborted) setResult({ key, data: { movies: [], totalPages: 0, error: error.message } }); });
    return () => controller.abort();
  }, [key, country, lookupReady, watchlistOnly, savedMovies, serviceKey, genre, query, page, searchSort, runtime]);

  const eligible=tonight?data.flatMap(movie=>{
    if(!movie.runtime || movie.runtime>runtimeLimit || !movie.offers?.length)return [];
    const offers=movie.offers.filter(o=>o.payment==="subscription"||rentals);
    return offers.length?[{...movie,offers}]:[];
  }):data;
  const sorted = [...eligible].sort((a, b) => {
    if (query && !watchlistOnly && sort !== "score") return 0;
    if (sort === "popular") return b.popularity - a.popularity;
    if (sort === "score") return (scores[b.id]?.score ?? -1) - (scores[a.id]?.score ?? -1);
    if (sort === "title") return a.title.localeCompare(b.title, "en", { sensitivity: "base" });
    if (sort === "new" || sort === "old") {
      if (!a.release_date || !b.release_date) return Number(!a.release_date) - Number(!b.release_date);
      return sort === "new" ? b.release_date.localeCompare(a.release_date) : a.release_date.localeCompare(b.release_date);
    }
    return 0;
  });
  const batchKey=JSON.stringify([key,rentals,sort]);
  const offset=batch.key===batchKey && batch.offset<sorted.length?batch.offset:0;
  const movies=tonight?sorted.slice(offset,offset+3):sorted;
  const selectedIds = new Set(selected.map(provider => provider.provider_id));
  function priority(provider: StreamingProvider) {
    const index = featuredServices.indexOf(provider.provider_name);
    return index === -1 ? featuredServices.length : index;
  }
  const popular = [...(managed && !managed.error ? managed.providers : providers)].sort((a, b) =>
    priority(a) - priority(b) || (a.display_priority ?? 999) - (b.display_priority ?? 999)).slice(0, 5);
  const tiles = prefs?.customized || selected.length ? selected : popular;
  const error = regional?.error || activeWatchlist?.error || current?.error;
  const loading = !error && (!current || !lookupReady || (watchlistOnly && !activeWatchlist));
  const browseParams = new URLSearchParams();
  if (genre) browseParams.set("genre", genre);
  if (query) browseParams.set("query", query);
  if (sort !== "recent") browseParams.set("sort", sort);
  if (page > 1) browseParams.set("page", String(page));
  if (watchlistEnabled) browseParams.set("watchlist", "1");
  if (tonight) {
    browseParams.set("view", "tonight");
    if(rentals)browseParams.set("rentals","1");
    browseParams.set("runtime", String(runtimeLimit));
  }
  if (prefs) {
    browseParams.set("country", prefs.country);
    browseParams.set("services", prefs.services.join(","));
  }
  const ratingReturnTo = browseParams.size ? `${path}?${browseParams}` : path;
  useEffect(() => {
    if (!prefs) return;
    const url = new URL(window.location.href);
    if (url.pathname !== path) return;
    const filters = new URL(ratingReturnTo, url.origin).searchParams;
    for (const key of ["genre", "query", "sort", "page", "watchlist", "view", "runtime", "rentals", "country", "services"]) {
      const value = filters.get(key);
      if (value === null) url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [path, prefs, ratingReturnTo]);
  const tonightParams = new URLSearchParams(browseParams);
  tonightParams.set("view", "tonight");
  tonightParams.delete("page");
  const selectedGenre = MOVIE_GENRE_FILTERS.find(option => option.id === genre);
  function setServices(ids: string[]) {
    if (prefs) setPrefs({ ...prefs, services: ids, customized: true });
    setPage(1);
  }
  function toggle(ids: string[], id: string) {
    return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
  }

  return <div className="space-y-5">
    {path === "/now-streaming" && <Link href={`/streaming?${tonightParams}`} className="inline-flex min-h-10 items-center font-bold text-yellow-300 hover:underline">Find a movie for Tonight</Link>}
    {path === "/streaming" && <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={tonight ? outline : primary} aria-pressed={!tonight} onClick={() => { setTonight(false); setPage(1); }}>Browse subscriptions</button>
      <button type="button" className={tonight ? primary : outline} aria-pressed={tonight} onClick={() => { if(!tonight)track("tonight_opened");setTonight(true); setPage(1); }}>Tonight</button>
      {tonight && <label className="inline-flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" checked={rentals} onChange={e=>setRentals(e.target.checked)}/>Include rent or buy</label>}
      {tonight && <label className="ml-2 text-sm font-bold">Runtime limit <select className={control} value={runtimeLimit} onChange={event => { setRuntimeLimit(Number(event.target.value)); setPage(1); }}>
        {runtimeLimits.map(limit => <option key={limit} value={limit}>{limit} minutes</option>)}
      </select></label>}
    </div>}
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]">
      <form role="search" className="flex min-w-0 gap-2" onSubmit={event => { event.preventDefault(); setQuery(input.trim()); setPage(1); }}>
        <div className="relative min-w-0 flex-1">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute left-3 top-3.5 size-4 text-slate-400"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
          <input aria-label="Search streaming movies" placeholder="Search streaming movies..." minLength={2} maxLength={100} value={input}
            onChange={event => setInput(event.target.value)} className={`w-full pl-9 pr-9 ${control}`} />
          {input && <button type="button" aria-label="Clear streaming search" onClick={() => { setInput(""); setQuery(""); setPage(1); }}
            className="absolute inset-y-0 right-0 w-9 text-lg text-slate-300 hover:text-yellow-300">×</button>}
        </div>
        <button type="submit" className={outline}>Search</button>
      </form>
      <div className="relative min-w-0">
        <MobileFilterMenu ariaLabel="Country" className="relative min-w-0" label="Country" labelClassName="sr-only"
          summaryClassName={`flex cursor-pointer list-none items-center justify-between gap-2 ${control} pl-9 [&::-webkit-details-marker]:hidden`}
          options={countryOptions} selectedValue={country ?? "US"}
          onSelect={value => { if (value !== country) { setPrefs({ country: value, services: [] }); setDraft(undefined); setPage(1); } }} />
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="pointer-events-none absolute left-3 top-3.5 z-[501] size-4 text-slate-400">
          <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z" />
        </svg>
      </div>
    </div>

    <section aria-labelledby="streaming-services" className="relative">
      <div className="flex items-center justify-between gap-2">
        <h2 id="streaming-services" className="text-lg font-bold">Your Streaming Services</h2>
        <button ref={manageServices} type="button" className={outline} disabled={!lookupReady} aria-expanded={Boolean(draft)} aria-controls="manage-streaming-services"
          onClick={() => { setDraft(draft ? undefined : selected.map(provider => String(provider.provider_id))); setProviderSearch(""); }}>Manage Services</button>
      </div>
      <div id="manage-streaming-services" hidden={!draft}>
        {draft && <div className="absolute right-0 top-11 z-[1000] w-[min(100%,24rem)] rounded-xl border border-slate-700 bg-background p-3 shadow-xl"
          onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setDraft(undefined); manageServices.current?.focus(); } }}>
          <input aria-label="Find a streaming service" placeholder="Find a service..." value={providerSearch} onChange={event => setProviderSearch(event.target.value)} className={`w-full ${control}`} />
          <div className="flex flex-wrap gap-3 py-2 text-sm text-yellow-300">
            <button type="button" disabled={!managed || Boolean(managed.error)} onClick={() => setDraft(managed?.providers.map(provider => String(provider.provider_id)) ?? [])}>Select All</button>
            <button type="button" onClick={() => setDraft([])}>Clear All</button>
          </div>
          {!managed && <p role="status" className="py-2 text-sm text-slate-300">Checking movie catalogs…</p>}
          {(managed?.error || managed?.incomplete) && <p role="status" className="py-2 text-sm text-amber-300">
            {managed.error || "Some movie catalogs could not be checked."} <button type="button" className="underline" onClick={() => { setMovieProviders(undefined); setProviderRetry(value => value + 1); }}>Try again</button>
          </p>}
          <div className="max-h-56 overflow-y-auto">
            {(managed?.providers ?? []).filter(provider => searchable(provider.provider_name).includes(searchable(providerSearch))).map(provider => {
              const id = String(provider.provider_id);
              return <label key={id} className="flex min-h-10 items-center gap-2 text-sm">
                <input type="checkbox" className="accent-yellow-400" checked={draft.includes(id)} onChange={() => setDraft(toggle(draft, id))} />
                {provider.provider_name}
              </label>;
            })}
          </div>
          <button type="button" disabled={!managed || Boolean(managed.error)} className={`mt-2 disabled:opacity-50 ${primary}`} onClick={() => {
            const available = new Set(managed?.providers.map(provider => String(provider.provider_id)));
            setServices(draft.filter(id => available.has(id)));
            setDraft(undefined);
            manageServices.current?.focus();
          }}>Apply</button>
        </div>}
      </div>
      <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto py-1" aria-label="Streaming services">
        {tiles.map(provider => {
          const active = selectedIds.has(provider.provider_id);
          return <button key={provider.provider_id} type="button" aria-pressed={active} aria-label={provider.provider_name} title={provider.provider_name}
            onClick={() => setServices(toggle(selected.map(item => String(item.provider_id)), String(provider.provider_id)))}
            className={`relative grid h-14 w-20 shrink-0 place-items-center rounded-xl border px-1 ${active ? "border-yellow-400 bg-yellow-400/10" : "border-white/15 hover:border-yellow-400"}`}>
            <ProviderLogo provider={provider} />
            {active && <span aria-hidden="true" className="absolute right-1 top-0.5 text-xs font-bold text-yellow-400">✓</span>}
          </button>;
        })}
      </div>
      {lookupReady && <p className="mt-1 text-xs text-slate-400">{selected.length ? `${selected.length} services selected` : tonight && rentals ? "No services selected. Showing subscription and rent/buy options across all services in this country." : "Showing all subscription services in this country."}{selected.length > 0 && <button type="button" className="ml-2 font-bold text-yellow-300 underline" onClick={() => setServices([])}>Clear service selection</button>}</p>}
    </section>

    <GenreSelector active={genre} onSelect={value => { setGenre(value); setPage(1); }}
      toolbarClassName="flex items-center gap-3" afterToggle={selectedGenre && <span className="text-sm font-bold text-yellow-300">{selectedGenre.name}</span>} />

    <section aria-busy={loading}>
      <header className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold">{tonight ? "Tonight’s picks" : watchlistOnly ? "Streaming from Your Watchlist" : selectedGenre ? `${selectedGenre.name} Movies to Stream` : "Available to Stream"}</h2>
          <p className="mt-1 text-sm text-slate-300">{tonight ? `Up to three picks within ${runtimeLimit} minutes. ${rentals?"Rental or purchase costs are separate.":"Included with a subscription only."}` : selected.length ? "Included with your selected subscriptions." : "Included with a subscription in your country."}</p>
          {movies.length > 0 && <p className="mt-1 text-xs text-slate-400">{movies.length} {movies.length === 1 ? "movie" : "movies"} shown</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user ? <label className={`inline-flex items-center gap-2 ${control}`}><input type="checkbox" checked={watchlistOnly} className="accent-yellow-400"
            onChange={event => { setWatchlistOnly(event.target.checked); setPage(1); }} /> Watchlist Only</label>
            : <Link href={`/profile/edit?${new URLSearchParams({ mode: "signin", returnTo: ratingReturnTo })}`} title="Sign in to filter by your personal watchlist" className={outline}>Watchlist Only · Sign in</Link>}
          <MobileFilterMenu ariaLabel="Sort streaming movies" label="Sort streaming movies" labelClassName="sr-only" className="relative w-44"
            summaryClassName={`flex cursor-pointer list-none items-center justify-between gap-1 ${control} [&::-webkit-details-marker]:hidden`}
            options={sorts.filter(([value]) => !watchlistOnly || value !== "popular").map(([value,label]) => ({
              value, label: value === "recent" && (query || watchlistOnly) ? "Default Order" : label,
            }))}
            selectedValue={watchlistOnly && sort === "popular" ? "recent" : sort}
            onSelect={value => { setSort(value); if (query && !watchlistOnly && value !== "score") setPage(1); }} />
        </div>
      </header>
      {error ? <p role="alert" className="text-sm text-amber-300">{error} <button type="button" className="font-bold underline" onClick={() => setRetry(value => value + 1)}>Try Again</button></p>
        : loading ? <div role="status" aria-label="Updating streaming movies" className={streamingCardGrid}>
          {Array.from({ length: 5 }, (_, index) => <div key={index} aria-hidden="true" className="aspect-[2/3] rounded-xl bg-white/5 motion-safe:animate-pulse" />)}
        </div> : watchlistOnly && !savedMovies?.length ? <div>
          <h3 className="text-lg font-bold">Your watchlist is empty.</h3><Link href="/#trending" className={`mt-3 ${primary}`}>Explore Movies</Link>
        </div> : !movies.length && !current?.availabilityIncomplete ? <div>
          <h3 className="text-lg font-bold">{watchlistOnly ? "No saved movies available on your selected services." : "No matching movies"}</h3>
          <p className="mt-1 text-sm text-slate-300">{watchlistOnly ? "Try selecting more streaming services or adjusting your filters." : "Try adjusting your streaming services, genre or search."}</p>
          <button type="button" className={`mt-3 ${outline}`} onClick={() => { setGenre(undefined); setQuery(""); setInput(""); setWatchlistOnly(false); setPage(1); }}>Clear Filters</button>
          {selected.length > 0 && <button type="button" className={`ml-2 mt-3 ${outline}`} onClick={() => setServices([])}>Show All Services</button>}
          {tonight && runtimeLimit < 240 && <button type="button" className={`ml-2 mt-3 ${outline}`} onClick={() => { setRuntimeLimit(runtimeLimits.find(limit => limit > runtimeLimit) ?? 240); setPage(1); }}>Allow Longer Movies</button>}
        </div> : <>
          {current?.availabilityIncomplete && <p role="status" className="mb-3 text-sm text-amber-300">Some availability could not be checked. <button type="button" className="font-bold underline" onClick={() => setRetry(value => value + 1)}>Try Again</button></p>}
          <div className={streamingCardGrid}>
            {movies.map(movie => {
              const available = providers.filter(provider => (provider.provider_ids ?? [provider.provider_id]).some(id => movie.streamingProviderIds?.includes(id)));
              available.sort((a, b) => Number(selectedIds.has(b.provider_id)) - Number(selectedIds.has(a.provider_id)));
              return <StreamingCard key={movie.id} movie={movie} score={scores[movie.id]} country={country ?? "US"} today={today} returnTo={path} ratingReturnTo={ratingReturnTo}
                rated={Boolean(ratedIds?.has(String(movie.id)))} providers={available} />;
            })}
          </div>
          {tonight && sorted.length>3 && <button type="button" className={outline} onClick={()=>setBatch({key:batchKey,offset:offset+3<sorted.length?offset+3:0})}>{offset+3>=sorted.length?"Back to first picks":sorted.length-offset>=6?"Give me 3 more":"Show remaining picks"}</button>}
          {current?.searchLimited && <p className="mt-3 text-xs text-slate-400">Search includes the first 1,000 title matches. Add another word to narrow your search.</p>}
          {!tonight && (current?.totalPages ?? 0) > 1 && sort === "score" && <p className="mt-3 text-xs text-slate-400">PopScore sorting applies to the movies shown on this page.</p>}
          {!tonight && (current?.totalPages ?? 0) > 1 && <nav aria-label="Streaming movie pages" className="mt-5 flex items-center justify-center gap-3">
            <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} className={`${outline} disabled:opacity-40`}>Previous</button>
            <span className="text-sm text-slate-300">Page {page} of {current?.totalPages}</span>
            <button type="button" disabled={page === current?.totalPages} onClick={() => setPage(page + 1)} className={`${outline} disabled:opacity-40`}>Next</button>
          </nav>}
        </>}
      {tonight && <p className="mt-4 text-xs text-slate-400">Availability data from JustWatch.</p>}
    </section>
  </div>;
}
