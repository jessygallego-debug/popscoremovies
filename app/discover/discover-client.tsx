"use client";

import { useEffect, useRef, useState } from "react";
import GenreSelector from "@/app/components/genre-selector";
import MobileFilterMenu from "@/app/components/mobile-filter-menu";
import { usePopFile } from "@/app/components/popfile-provider";
import { useHomeScores } from "@/app/components/use-home-scores";
import {
  FALLBACK_MOVIE_LANGUAGE,
  movieLanguageOptionsWithSelection,
  movieLocalePartsFromTag,
  movieRegionOptionsWithSelection,
  normalizeMovieLanguage,
  normalizeMovieRegion,
} from "@/lib/movie-locale";
import { MOVIE_FILTER_GENRES, normalizeMovieFilterGenreKey } from "@/lib/profile-config";
import { updateProfileDiscoveryPreferences, type ProfileRecord } from "@/lib/profile-store";
import MatchCard, { type MatchMovie } from "./match-card";

const batchSize = 10;
const genreOptions = MOVIE_FILTER_GENRES.map(({ key, label }) => ({ id: key, name: label }));
const eraOptions = [
  { label: "Any year", value: "any" },
  ...["1960", "1970", "1980", "1990", "2000", "2010", "2020"].map(value => ({ label: `${value}s and newer`, value })),
  { label: "Custom year", value: "custom" },
];
const storage = {
  era: "popscore-discovery-movie-era",
  customYear: "popscore-discovery-custom-year",
  language: "popscore-discovery-movie-language",
  region: "popscore-discovery-movie-region",
  international: "popscore-discovery-include-international",
};
const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-yellow-400 px-5 text-sm font-bold text-slate-950 hover:bg-yellow-300 disabled:opacity-60";
const secondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-white/20 px-4 text-sm font-bold hover:border-yellow-400 hover:text-yellow-300";
const grid = "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 xl:grid-cols-5";
const filterMenu = {
  className: "relative min-w-0",
  labelClassName: "mb-1 block text-xs font-bold text-slate-200",
  summaryClassName: "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl border border-white/20 bg-background px-3 text-sm text-slate-100 hover:border-yellow-400 focus-visible:outline-2 focus-visible:outline-yellow-400 [&::-webkit-details-marker]:hidden",
};

type Preferences = { era: string; customYear: string; language: string; region: string; international: boolean };
type Recommendations = { movies: MatchMovie[]; hasMore?: boolean; mode: "fallback" | "personalized"; message?: string };
type Result = Recommendations & { key: string; error?: string };

function defaults(): Preferences {
  const locale = movieLocalePartsFromTag(navigator.languages?.[0] ?? navigator.language);
  return { era: "1960", customYear: "", language: locale.language || FALLBACK_MOVIE_LANGUAGE, region: locale.region, international: false };
}

function validYear(value?: string | null) {
  const year = value?.trim() ?? "";
  return /^\d{4}$/.test(year) && Number(year) >= 1888 && Number(year) <= new Date().getFullYear() + 1 ? year : "";
}

function validEra(value?: string | null) {
  return eraOptions.some(option => option.value === value) ? value : undefined;
}

function loadPreferences(profile: ProfileRecord | null): Preferences {
  const preferred = defaults();
  function read(key: keyof typeof storage) {
    try { return localStorage.getItem(storage[key]); } catch { return null; }
  }
  const region = read("region");
  return {
    era: validEra(profile?.preferred_movie_era) ?? validEra(read("era")) ?? preferred.era,
    customYear: validYear(profile?.preferred_movie_custom_year) || validYear(read("customYear")),
    language: normalizeMovieLanguage(profile?.preferred_movie_language) || normalizeMovieLanguage(read("language")) || preferred.language,
    region: normalizeMovieRegion(profile?.preferred_movie_region) || (region === null ? preferred.region : normalizeMovieRegion(region)),
    international: profile?.include_international_movies ?? read("international") === "true",
  };
}

function uniqueMovies(movies: MatchMovie[], exclude?: number) {
  const seen = new Set<number>();
  return movies.filter(movie => {
    if (movie.id === exclude || seen.has(movie.id)) return false;
    seen.add(movie.id);
    return true;
  });
}

async function getMatches(params: URLSearchParams, signal: AbortSignal): Promise<Recommendations> {
  const response = await fetch(`/api/recommendations?${params}`, { signal });
  const data = await response.json() as Recommendations;
  if (!response.ok) throw new Error(data.message || "Could not load movie matches.");
  return { ...data, movies: data.movies ?? [] };
}

export default function DiscoverClient({ hasRequestedGenre, initialGenre, recentlyRatedMovieId }: {
  hasRequestedGenre: boolean;
  initialGenre: string;
  recentlyRatedMovieId?: number;
}) {
  const { user, profile, isLoading: profileLoading, setCachedProfile } = usePopFile();
  const userKey = user?.id ?? "guest";
  const [settings, setSettings] = useState<{ userKey: string; preferences: Preferences; genre: string }>();
  const [draft, setDraft] = useState<Preferences>();
  const [result, setResult] = useState<Result>();
  const [moreError, setMoreError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [retry, setRetry] = useState(0);
  const initialized = useRef<string | undefined>(undefined);
  const moreRequest = useRef<AbortController | null>(null);
  const pendingSave = useRef<Promise<unknown>>(Promise.resolve());
  const currentUserKey = useRef(userKey);
  const filtersButton = useRef<HTMLButtonElement>(null);

  useEffect(() => { currentUserKey.current = userKey; }, [userKey]);

  useEffect(() => {
    if (profileLoading || initialized.current === userKey) return;
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      initialized.current = userKey;
      setSettings({
        userKey,
        preferences: loadPreferences(profile),
        genre: hasRequestedGenre ? initialGenre : normalizeMovieFilterGenreKey(profile?.favorite_genre) || initialGenre,
      });
      setDraft(undefined);
    });
    return () => { current = false; };
  }, [profileLoading, userKey, profile, hasRequestedGenre, initialGenre]);

  const active = settings?.userKey === userKey ? settings : undefined;
  const genre = active?.genre ?? initialGenre;
  const preferences = active?.preferences;
  const genreLabel = genreOptions.find(option => option.id === genre)?.name ?? "Movie";
  const query = new URLSearchParams({ genre });
  if (user) query.set("userId", user.id);
  if (preferences) {
    query.set("preferredLanguage", preferences.language);
    query.set("includeInternationalMovies", String(preferences.international));
    if (preferences.region) query.set("preferredRegion", preferences.region);
    const year = preferences.era === "custom" ? validYear(preferences.customYear) : preferences.era;
    if (year && year !== "any") query.set("minReleaseYear", year);
  }
  if (recentlyRatedMovieId) query.set("exclude", String(recentlyRatedMovieId));
  const queryKey = preferences ? query.toString() : "";
  const requestKey = queryKey ? `${queryKey}|${retry}` : "";
  const currentResult = result?.key === requestKey ? result : undefined;
  const movies = currentResult?.movies ?? [];
  const scores = useHomeScores(movies);
  const summary = preferences ? [
    preferences.era === "custom" ? `${preferences.customYear || "Custom year"} and newer` : eraOptions.find(option => option.value === preferences.era)?.label,
    movieLanguageOptionsWithSelection(preferences.language).find(option => option.value === preferences.language)?.label,
    movieRegionOptionsWithSelection(preferences.region).find(option => option.value === preferences.region)?.label,
    preferences.international ? "Includes international movies" : null,
  ].filter(Boolean).join(" · ") : "Loading preferences…";

  useEffect(() => {
    if (!queryKey) return;
    const controller = new AbortController();
    void getMatches(new URLSearchParams(queryKey), controller.signal).then(data => {
      if (!controller.signal.aborted) {
        setResult({ ...data, key: requestKey, movies: uniqueMovies(data.movies, recentlyRatedMovieId).slice(0, batchSize) });
      }
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, movies: [], mode: "fallback", error: error.message });
    });
    return () => {
      controller.abort();
      moreRequest.current?.abort();
      moreRequest.current = null;
    };
  }, [queryKey, requestKey, recentlyRatedMovieId]);

  function changeGenre(next?: string) {
    if (!active || !next || next === genre) return;
    setResult(undefined);
    setLoadingMore(false);
    setMoreError("");
    setSettings({ ...active, genre: next });
  }

  function apply(next: Preferences) {
    if (!active) return;
    setDraft(undefined);
    filtersButton.current?.focus();
    if (JSON.stringify(next) === JSON.stringify(active.preferences)) return;
    setLoadingMore(false);
    setMoreError("");
    setSettings({ ...active, preferences: next });
    try {
      localStorage.setItem(storage.era, next.era);
      localStorage.setItem(storage.customYear, next.customYear);
      localStorage.setItem(storage.language, next.language);
      localStorage.setItem(storage.region, next.region || "none");
      localStorage.setItem(storage.international, String(next.international));
    } catch {
      // The applied preferences remain usable for this visit.
    }
    if (user) {
      pendingSave.current = pendingSave.current.then(() => currentUserKey.current === user.id ? updateProfileDiscoveryPreferences({
        preferredMovieEra: next.era,
        preferredMovieCustomYear: next.customYear || null,
        preferredMovieLanguage: next.language,
        preferredMovieRegion: next.region || null,
        includeInternationalMovies: next.international,
      }) : null).then(saved => {
        if (saved?.user_id === user.id && currentUserKey.current === user.id) setCachedProfile(saved);
      }).catch(() => {});
    }
  }

  async function findMore() {
    if (!currentResult || currentResult.hasMore === false || moreRequest.current) return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setLoadingMore(true);
    setMoreError("");
    const params = new URLSearchParams(queryKey);
    params.set("exclude", [...movies.map(movie => movie.id), ...(recentlyRatedMovieId ? [recentlyRatedMovieId] : [])].join(","));
    try {
      const data = await getMatches(params, controller.signal);
      if (controller.signal.aborted) return;
      const existingIds = new Set(movies.map(movie => movie.id));
      const next = uniqueMovies(data.movies, recentlyRatedMovieId).filter(movie => !existingIds.has(movie.id)).slice(0, batchSize);
      if (data.mode !== currentResult.mode) {
        setMoreError("Your movie matches changed. Refresh to see the latest picks.");
        return;
      }
      setResult({ ...currentResult, movies: [...movies, ...next], hasMore: next.length > 0 && (data.hasMore ?? next.length === batchSize) });
    } catch (error) {
      if (!controller.signal.aborted) setMoreError(error instanceof Error ? error.message : "Could not load more matches.");
    } finally {
      if (moreRequest.current === controller) {
        moreRequest.current = null;
        setLoadingMore(false);
      }
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const personalized = currentResult?.mode === "personalized";
  return (
    <div className="space-y-5">
      <section>
        <h2 className="mb-2 text-lg font-bold">What are you in the mood for?</h2>
        <GenreSelector active={genre} genres={genreOptions} onSelect={changeGenre} includeAllMovies={false}
          toolbarClassName="flex items-center gap-3" afterToggle={<span className="text-sm font-bold text-yellow-300">{genreLabel}</span>} />
      </section>

      <section className="border-y border-white/10 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold">Your preferences</h2>
            <p className="mt-1 text-xs text-slate-300">{summary}</p>
          </div>
          <button ref={filtersButton} type="button" aria-expanded={Boolean(draft)} aria-controls="movie-match-filters" disabled={!preferences}
            onClick={() => setDraft(draft ? undefined : preferences)} className={`shrink-0 ${secondary}`}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="size-4"><path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6" /></svg>
            Filters <span aria-hidden="true" className={`motion-safe:transition-transform ${draft ? "rotate-180" : ""}`}>⌄</span>
          </button>
        </div>
        <div id="movie-match-filters" hidden={!draft} onKeyDown={event => {
          if (event.key === "Escape" && !(event.target as HTMLElement).closest("details[open]")) {
            event.preventDefault();
            setDraft(undefined);
            filtersButton.current?.focus();
          }
        }}>
          {draft && <div className="mt-4 grid gap-3 motion-safe:animate-[ratingInfoIn_160ms_ease-out] sm:grid-cols-2 lg:grid-cols-4">
            <MobileFilterMenu {...filterMenu} ariaLabel="Release Era" label="Release Era" options={eraOptions} selectedValue={draft.era} onSelect={era => setDraft({ ...draft, era })} />
            <MobileFilterMenu {...filterMenu} ariaLabel="Language" label="Language" options={movieLanguageOptionsWithSelection(draft.language).map(option => ({ ...option }))} selectedValue={draft.language} onSelect={language => setDraft({ ...draft, language })} />
            <MobileFilterMenu {...filterMenu} ariaLabel="Region" label="Region" options={movieRegionOptionsWithSelection(draft.region).map(option => ({ ...option }))} selectedValue={draft.region} onSelect={region => setDraft({ ...draft, region })} />
            <label className="min-w-0 text-xs font-bold text-slate-200">
              International Movies
              <span className="mt-1 flex min-h-11 items-center gap-2 rounded-xl border border-white/20 px-3 text-sm font-normal">
                <input type="checkbox" checked={draft.international} onChange={event => setDraft({ ...draft, international: event.target.checked })} className="size-4 accent-yellow-400" /> Include international movies
              </span>
            </label>
            {draft.era === "custom" && <label className="grid gap-1 text-xs font-bold text-slate-200">
              Custom year
              <input inputMode="numeric" maxLength={4} value={draft.customYear} onChange={event => setDraft({ ...draft, customYear: event.target.value.replace(/\D/g, "") })}
                className="min-h-11 rounded-xl border border-white/20 bg-background px-3 text-sm" />
            </label>}
            <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
              <button type="button" disabled={draft.era === "custom" && !validYear(draft.customYear)} className={primary}
                onClick={() => apply({ ...draft, customYear: validYear(draft.customYear) })}>Apply Filters</button>
              <button type="button" className={secondary} onClick={() => setDraft(defaults())}>Reset Filters</button>
            </div>
          </div>}
        </div>
      </section>

      {!currentResult ? <div role="status" aria-label="Loading movie matches" className={grid}>
        {Array.from({ length: 5 }, (_, index) => <div key={index} aria-hidden="true" className="aspect-[2/3] rounded-xl bg-white/5 motion-safe:animate-pulse" />)}
      </div> : currentResult.error ? <div role="alert" className="text-sm text-amber-300">
        {currentResult.error} <button type="button" className="font-bold underline" onClick={() => setRetry(value => value + 1)}>Try again</button>
      </div> : !movies.length ? <section className="py-4">
        <h2 className="text-xl font-bold">No matches found</h2>
        <p className="mt-1 text-sm text-slate-300">Try adjusting your filters or selecting another genre.</p>
        <button type="button" className={`mt-3 ${secondary}`} onClick={() => { setDraft(preferences); filtersButton.current?.focus(); }}>Adjust Filters</button>
      </section> : <>
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-extrabold sm:text-2xl">{personalized ? `Your ${genreLabel} Matches` : `Popular ${genreLabel} Picks`}</h2>
            <p className="mt-1 text-sm text-slate-300">{personalized
              ? currentResult.message || "Personalized to your movie taste."
              : "Rate more movies to improve your personalized matches."}</p>
          </div>
          <p aria-live="polite" className="shrink-0 pt-1 text-xs text-slate-300">{movies.length} {movies.length === 1 ? "movie" : "movies"}</p>
        </header>
        <div className={grid}>
          {movies.map(movie => <MatchCard key={movie.id} movie={movie} score={scores[movie.id]} genre={genre} genreLabel={genreLabel} today={today} />)}
        </div>
        <section className="border-t border-white/10 pt-5">
          {currentResult.hasMore === false ? <>
            <h2 className="text-lg font-bold">You&apos;ve explored all your current matches.</h2>
            <p className="mt-1 text-sm text-slate-300">Try adjusting your filters or selecting another genre to discover more movies.</p>
          </> : <>
            <h2 className="text-lg font-bold">Still looking for the perfect movie?</h2>
            <p className="mt-1 text-sm text-slate-300">Discover more movies that match your taste.</p>
            <button type="button" onClick={() => void findMore()} disabled={loadingMore} className={`mt-3 ${primary}`}>
              <span aria-hidden="true">↻</span> {loadingMore ? "Finding more matches…" : "Find More Matches"}
            </button>
            {moreError && <p role="alert" className="mt-2 text-sm text-amber-300">{moreError}</p>}
          </>}
        </section>
      </>}
    </div>
  );
}
