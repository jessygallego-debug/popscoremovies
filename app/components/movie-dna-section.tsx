"use client";

import RecapActions from "./recap-actions";
import ModalSurface from "@/app/components/modal-surface";
import MonthYearPicker from "./month-year-picker";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import MobileFilterMenu from "@/app/components/mobile-filter-menu";
import MoviePosterImage from "@/app/components/movie-poster-image";
import ShareMovieDnaButton from "@/app/components/share-movie-dna-button";
import {
  calculateMovieDna,
  monthInMovies,
  getMovieDnaGenreFilters,
  getFullMovieDnaRatings,
  getMovieDnaSpotlight,
  getMovieDnaGenreQuestionAverages,
  getMovieDnaRatingsForGenre,
  type MovieDnaGenreStat,
  type MovieDnaRating,
  type MovieDnaResult,
} from "@/lib/movie-dna";
import { MOVIE_DNA_UNLOCK_COUNT } from "@/lib/movie-dna-insights";
import type { GenreKey } from "@/lib/genre-rating-config";
import { ratingToPercent } from "@/lib/popscore-store";
import { saveMovieDnaSnapshot, type ProfileTopMovie, type UserMovieRating, type UserMovieWatch } from "@/lib/profile-store";
import { posterUrl } from "@/lib/tmdb";
import { movieHref } from "@/lib/urls";

type MovieDnaSectionProps = {
  ownerUserId: string;
  isOwnProfile: boolean;
  percentile: number | null;
  ratings: UserMovieRating[];
  watches: UserMovieWatch[];
  topMovies: ProfileTopMovie[];
  totalMoviesRated: number;
  username: string;
};

function panelClass(className = "") {
  return `rounded-2xl border border-slate-800 bg-black/30 ${className}`;
}

function averageToPercent(value: number) {
  return Math.round(ratingToPercent(value) * 100);
}

function insightGenre(dna: MovieDnaResult) {
  return dna.favoriteGenre ?? dna.mostRatedGenre;
}

function MonthInMovies({ ratings, watches, isOwnProfile }: Pick<MovieDnaSectionProps, "ratings" | "watches" | "isOwnProfile">) {
  const today=new Date();
  const current=today.getFullYear()+"-"+String(today.getMonth()+1).padStart(2,"0");
  const requested=useSearchParams().get("month");
  const selected = requested && /^(19|20)\d\d(-(0[1-9]|1[012]))?$/.test(requested) && requested<=current ? requested : current;
  function chooseMonth(year: number, month: number) {
    const value = month === 0 ? String(year) : year + "-" + String(month).padStart(2, "0");
    const url = new URL(window.location.href);
    url.searchParams.set("month", value > current ? current : value);
    window.history.replaceState(null, "", url);
  }

  const allMonths = selected.length === 4;
  const now = new Date(selected + (allMonths ? "-01" : "") + "-01T12:00:00");
  const period = allMonths ? selected : now.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const events=watches.filter(w=>w.watchedDate?.startsWith(selected + "-"));
  const unique=new Set(events.map(w=>w.movieId)).size;
  const minutes=events.reduce((n,w)=>n+(w.runtimeMinutes??0),0);
  const { topMovie, mostWatchedGenre, highest, average, ranked } = monthInMovies(ratings, watches, now, allMonths);
  const time = [minutes >= 60 && Math.floor(minutes / 60).toLocaleString("en-US") + "h", minutes % 60 && minutes % 60 + "m"].filter(Boolean).join(" ");
  const metrics = [
    { label: "Unique films", value: unique.toLocaleString("en-US"), path: "M3 5h18v15H3z M3 10h18 M9 5l-3 5 M15 5l-3 5 M21 5l-3 5" },
    { label: "Viewings", value: events.length.toLocaleString("en-US"), path: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0" },
    { label: "Watch time", value: time, path: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2" },
    { label: "Avg. score", value: average === null ? null : average + "%", path: "M12 2l3 6.5 7 1-5 5 1 7-6-3.5-6 3.5 1-7-5-5 7-1Z" },
  ];
  return (
    <section id="month-in-movies" aria-label="Your Month in Movies" className={panelClass("mb-4 p-4 sm:p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-black text-white">Your Month in Movies</h3>
        <MonthYearPicker label="Ratings" allowAll month={allMonths ? 0 : now.getMonth()+1} year={now.getFullYear()}
          years={Array.from({length:today.getFullYear()-1899}, (_, i) => today.getFullYear()-i)}
          onChange={chooseMonth} />
      </div>
      <div className="my-3 grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-violet-400/10 to-slate-950/60 sm:col-span-2">
            <dl className="grid grid-cols-2 gap-y-4 py-4 sm:grid-cols-4">
              {metrics.map(({ label, value, path }) => (
                <div key={label} className="min-w-0 px-2 text-center even:border-l even:border-white/10 sm:[&:nth-child(3)]:border-l sm:[&:nth-child(3)]:border-white/10">
                  <dt className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-semibold text-slate-300">
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 fill-none stroke-yellow-300" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d={path} />
                    </svg>
                    {label}
                  </dt>
                  <dd className="mt-1 text-xl font-black tracking-tight text-white tabular-nums sm:text-2xl">
                    {value || <><span aria-hidden="true" className="text-slate-500">—</span><span className="sr-only">Unavailable</span></>}
                  </dd>
                </div>
              ))}
            </dl>
            {highest && (
              <div className="mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/10 py-3">
                <span className="text-xs font-semibold text-slate-300">Highest-rated genre</span>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <strong className="text-white">{highest.name}</strong>
                  <span className="rounded-full bg-yellow-300/10 px-2 py-0.5 font-bold text-yellow-300">{Math.round(highest.average)}%</span>
                  <span className="text-xs text-slate-400">{highest.count} {highest.count === 1 ? "film" : "films"}</span>
                </div>
              </div>
            )}
          </div>
          {topMovie ? <div className={panelClass("min-w-0 p-3")}>
            <h4 className="text-xs font-bold text-slate-300">Top Movie</h4>
            <Link href={movieHref({ id: topMovie.movieId, title: topMovie.movieTitle })}
              className="mt-2 flex items-center gap-3 hover:underline">
              <span className="relative aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-lg bg-slate-900">
                <MoviePosterImage src={posterUrl(topMovie.posterPath ?? null, "w342")} fallbackMovieId={topMovie.movieId} alt="" sizes="56px" />
              </span>
              <span className="min-w-0 font-bold text-white [overflow-wrap:anywhere]">
                {topMovie.movieTitle}
                <span className="block text-yellow-300">{Math.round(topMovie.popscore)}%</span>
              </span>
            </Link>
          </div> : <p className="text-sm text-slate-300">No movies rated yet this {allMonths ? "year" : "month"}.</p>}
          {mostWatchedGenre && <div className={panelClass("min-w-0 p-3")}>
            <h4 className="text-xs font-bold text-slate-300">Most Watched Genre</h4>
            <p className="mt-2 text-sm text-slate-300"><strong className="text-white">{mostWatchedGenre.name}</strong> · <strong className="text-yellow-300">{mostWatchedGenre.count} {mostWatchedGenre.count === 1 ? "movie" : "movies"} watched</strong></p>
          </div>}
        </div>
        {!events.length && !ranked.length ? <p>No recorded activity this {allMonths ? "year" : "month"}.</p> : <>
          {ranked.length > 0 && (
            <details key={"ratings-" + selected} className="group/ratings my-4 rounded-2xl border border-white/10 bg-slate-950/40">
              <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold hover:bg-white/5 focus-visible:outline-yellow-300 [&::-webkit-details-marker]:hidden">
                <span>{allMonths ? "Explore yearly ratings" : "Explore monthly ratings"}<span className="block text-xs font-normal text-slate-400">{period}</span></span>
                <span className="ml-auto rounded-full bg-white/10 px-2.5 py-1 text-xs tabular-nums">{ranked.length}</span>
                <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0 text-yellow-300 motion-safe:transition-transform group-open/ratings:rotate-180">
                  <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </summary>
              <ul className="mx-4 divide-y divide-white/10 border-t border-white/10">
                {ranked.map(r => (
                  <li key={r.id}>
                    <Link className="flex min-h-12 items-center justify-between gap-4 py-3 text-sm hover:text-yellow-300 focus-visible:outline-yellow-300" href={movieHref({id:r.movieId,title:r.movieTitle})}>
                      <span className="min-w-0 break-words">{r.movieTitle}</span>
                      <strong className="shrink-0 tabular-nums text-yellow-300">{r.popscore}%</strong>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {isOwnProfile&&<RecapActions key={"share-" + selected} data={{month:period,count:unique,viewings:events.length,minutes,average,genre:mostWatchedGenre?.name,top:topMovie}}/>}
        </>}
    </section>
  );
}

function UnlockCard({ count }: { count: number }) {
  return <div className={panelClass("p-5 text-center sm:p-7")}>
    <h3 className="text-xl font-black text-white">Your Movie DNA is still forming.</h3>
    <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-400">Keep rating movies and PopScore will learn what separates the movies you like from the movies you love.</p>
    <p className="mt-3 text-sm font-bold text-yellow-200">{count} {count === 1 ? "movie" : "movies"} fully rated · {MOVIE_DNA_UNLOCK_COUNT} to unlock</p>
    <Link href="/rate" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-2xl bg-yellow-400 px-5 text-sm font-black text-black">Rate a Movie</Link>
  </div>;
}

function SummaryCard({
  dna,
}: {
  dna: MovieDnaResult;
}) {
  const favorite = insightGenre(dna);
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-4">
        <div>
          <dt className="text-xs text-slate-400">{dna.favoriteGenre ? "Highest-Rated Genre" : "Most Rated Genre"}</dt>
          <dd className="mt-1 text-lg font-black text-white">{favorite?.genre ?? "Still forming"}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">Average PopScore</dt>
          <dd className="mt-1 text-lg font-black text-white">{Math.round(dna.averagePopScore)}%</dd>
        </div>
      </dl>
      <div>
        <h3 className="text-sm font-black text-white">You Love</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {!dna.loveTraits.length ? <p className="text-xs leading-5 text-slate-400">{dna.eligibleRatings.length >= 30 ? "No single trait consistently separates your favorites from your usual ratings." : "Your favorite-movie patterns are still forming."}</p> : null}
          {dna.loveTraits.map((trait) => (
            <span key={trait.key} title={trait.explanation} className="rounded-md bg-purple-500/10 px-2 py-1 text-xs font-medium text-purple-100">{trait.label}</span>
          ))}
        </div>
      </div>
      <GenreDna dna={dna} />
      <p className="text-xs text-slate-400">{dna.stage === "established" ? "Established patterns" : dna.stage === "forming" ? "Your DNA is still forming" : dna.stage === "early" ? "Early patterns" : "Your DNA is developing"} · Based on how your favorites compare with your usual ratings.</p>
    </div>
  );
}

function CoreBreakdown({ dna }: { dna: MovieDnaResult }) {
  const [selectedGenre, setSelectedGenre] = useState<"all" | GenreKey>("all");
  const genreFilters = useMemo(
    () => getMovieDnaGenreFilters(dna.eligibleRatings),
    [dna.eligibleRatings]
  );
  const overallTraits = [
    ["Storyline", dna.storyAverage],
    ["Acting", dna.actingAverage],
    ["Rewatch Score", dna.rewatchAverage],
  ] as const;
  const selectedGenreDetails =
    selectedGenre === "all"
      ? null
      : genreFilters.find((genre) => genre.key === selectedGenre) ?? null;
  const selectedGenreValue = selectedGenreDetails?.key ?? "all";
  const genreFilterOptions = [
    { label: "All Genres", value: "all" },
    ...genreFilters.map((genre) => ({
      label: `${genre.label} (${genre.count})`,
      value: genre.key,
    })),
  ];
  const traits =
    selectedGenreDetails
      ? getMovieDnaGenreQuestionAverages(
          dna.eligibleRatings,
          selectedGenreDetails.key
        )
      : overallTraits.map(([label, average]) => ({ average: average || null, key: label, label }));

  return (
    <div className={panelClass("p-5 sm:p-6")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-black text-white">How You Rate Movies</h3>
        <MobileFilterMenu
          ariaLabel="Filter How You Rate Movies by genre"
          className="relative z-[400] block w-full sm:w-auto md:hidden"
          label="Genre"
          onSelect={(value) => setSelectedGenre(value as "all" | GenreKey)}
          options={genreFilterOptions}
          selectedValue={selectedGenreValue}
        />
        <label className="hidden items-center gap-2 text-xs font-black text-slate-400 md:flex">
          <span>Genre</span>
          <select
            aria-label="Filter How You Rate Movies by genre"
            value={selectedGenreValue}
            onChange={(event) =>
              setSelectedGenre(event.target.value as "all" | GenreKey)
            }
            className="min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm font-black text-white outline-none transition focus:border-yellow-300"
          >
            <option value="all">All Genres</option>
            {genreFilters.map((genre) => (
              <option key={genre.key} value={genre.key}>
                {genre.label} ({genre.count})
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-5 space-y-4">
        {traits.map((trait) => {
          const percent =
            "percent" in trait && trait.percent !== undefined ? trait.percent : trait.average === null ? null : averageToPercent(trait.average);
          return (
            <div key={trait.key}>
              <div className="flex items-center justify-between gap-3 text-sm font-black">
                <span className="text-slate-200">{trait.label}</span>
                <span className="text-yellow-300">
                  {percent === null ? "Not yet rated" : `${percent}%`}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-purple-500"
                  style={{ width: `${percent ?? 0}%` }}
                  role="meter"
                  aria-label={`${trait.label} average`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent ?? 0}
                />
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-5 text-xs font-bold text-slate-500">
        {selectedGenreDetails
          ? `Based on your answers for ${selectedGenreDetails.count} fully rated ${selectedGenreDetails.label} ${selectedGenreDetails.count === 1 ? "movie" : "movies"}.`
          : "Based on your answers across all fully rated movies."}
      </p>
    </div>
  );
}

function GenreMoviesDialog({
  genre,
  movies,
  onClose,
}: {
  genre: string;
  movies: MovieDnaRating[];
  onClose: () => void;
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose]);

  return createPortal(
    <ModalSurface onDismiss={onClose}
      aria-labelledby="genre-movies-dialog-title"
      aria-modal="true"
      className="fixed inset-0 z-[10000] flex items-start justify-center overflow-y-auto bg-black/80 px-3 py-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:px-4 sm:py-8"
      role="dialog"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-purple-400/35 bg-slate-950 text-white shadow-2xl shadow-purple-950/40 sm:max-h-[88vh]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 p-4 sm:p-5">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.16em] text-yellow-300">
              Your Most Rated Genres
            </p>
            <h2 id="genre-movies-dialog-title" className="mt-1 text-xl font-black sm:text-2xl">
              {genre} Movies
            </h2>
            <p className="mt-1 text-xs font-bold text-slate-400">
              {movies.length} fully rated {movies.length === 1 ? "movie" : "movies"}
            </p>
          </div>
          <button
            autoFocus
            type="button"
            aria-label={`Close ${genre} movies`}
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-700 text-xl font-black text-slate-300 transition hover:border-yellow-400 hover:text-yellow-300"
          >
            ×
          </button>
        </div>

        <ol className="grid min-h-0 gap-2 overflow-y-auto p-3 sm:grid-cols-2 sm:gap-3 sm:p-4">
          {movies.map((movie) => (
            <li key={movie.id}>
              <Link
                href={movieHref({ id: movie.movieId, title: movie.movieTitle })}
                onClick={onClose}
                className="grid min-h-[92px] grid-cols-[52px_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-slate-800 bg-black/30 p-2.5 transition hover:border-yellow-400/45 hover:bg-yellow-400/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-300"
              >
                <span className="relative aspect-[2/3] w-[52px] overflow-hidden rounded-lg bg-slate-900">
                  <MoviePosterImage
                    src={posterUrl(movie.posterPath ?? null, "w342")}
                    fallbackMovieId={movie.movieId}
                    alt={`${movie.movieTitle} movie poster`}
                    sizes="52px"
                  />
                </span>
                <span className="min-w-0">
                  <span className="line-clamp-2 text-sm font-black text-white">
                    {movie.movieTitle}
                  </span>
                  <span className="mt-1 block text-xs font-bold text-slate-500">
                    {movie.releaseDate?.slice(0, 4) || "Year unknown"}
                  </span>
                  <span className="mt-1 block text-xs font-black text-yellow-300">
                    {Math.round(movie.popscore)}% PopScore
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </ModalSurface>,
    document.body
  );
}

function GenreDna({ dna }: { dna: MovieDnaResult }) {
  const [selectedGenre, setSelectedGenre] = useState<MovieDnaGenreStat | null>(
    null
  );
  const selectedMovies = selectedGenre
    ? getMovieDnaRatingsForGenre(dna.eligibleRatings, selectedGenre.genre)
    : [];
  const topGenreNames = new Set(dna.topGenres.map((genre) => genre.genre));
  const otherFavorites = [...dna.genreStats]
    .filter((genre) => !topGenreNames.has(genre.genre))
    .sort((first, second) => second.count - first.count || second.average - first.average)
    .slice(0, 3);

  return (
    <div>
      <h3 className="text-sm font-black text-white">Most Rated Genres</h3>
      {dna.topGenres.length ? (
        <ul className="mt-1">
          {dna.topGenres.map((genre) => (
            <li key={genre.genre}>
              <button
                type="button"
                aria-label={`Show ${genre.count} rated ${genre.genre} movies`}
                onClick={() => setSelectedGenre(genre)}
                className="grid min-h-10 w-full grid-cols-[minmax(5.5rem,1fr)_minmax(0,2fr)_2rem] items-center gap-2 rounded-md text-left text-sm text-slate-200 hover:bg-white/5"
              >
                <span>{genre.genre}</span>
                <span aria-hidden="true" className="h-1.5 rounded-full bg-purple-500/10">
                  <span className="block h-full rounded-full bg-purple-400" style={{ width: `${(genre.count / Math.max(...dna.topGenres.map(({ count }) => count))) * 100}%` }} />
                </span>
                <span className="text-right font-bold tabular-nums text-purple-200">{genre.count}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs font-medium leading-5 text-slate-400">
          Rate at least two movies in a genre to reveal your most rated genres.
        </p>
      )}
      {otherFavorites.length ? (
        <p className="mt-3 text-[11px] font-medium text-slate-400">
          Other favorites: {otherFavorites.map((genre) => genre.genre).join(" · ")}
        </p>
      ) : null}
      {selectedGenre ? (
        <GenreMoviesDialog
          genre={selectedGenre.genre}
          movies={selectedMovies}
          onClose={() => setSelectedGenre(null)}
        />
      ) : null}
    </div>
  );
}

export function MovieDnaSkeleton() {
  return (
    <section aria-label="Loading Movie DNA" className="animate-pulse rounded-3xl border border-slate-800 bg-slate-950/85 p-5 motion-reduce:animate-none sm:p-6">
      <div className="h-6 w-44 rounded bg-slate-800" />
      <div className="mt-3 h-4 w-72 max-w-full rounded bg-slate-800" />
      <div className="mt-6 h-40 rounded-2xl bg-slate-900" />
    </section>
  );
}

export default function MovieDnaSection({
  watches,
  ownerUserId,
  isOwnProfile,
  percentile,
  ratings,
  topMovies,
  totalMoviesRated,
  username,
}: MovieDnaSectionProps) {
  const dna = useMemo(() => calculateMovieDna(ratings), [ratings]);
  const count = getFullMovieDnaRatings(dna).length;
  const spotlight = getMovieDnaSpotlight(dna);
  useEffect(() => {
    if (!isOwnProfile || count < MOVIE_DNA_UNLOCK_COUNT) return;
    let cancelled = false;
    const input = JSON.stringify({ version: dna.algorithmVersion, year: new Date().getUTCFullYear(),
      ratings: [...dna.eligibleRatings].sort((a, b) => a.movieId.localeCompare(b.movieId)).map(r =>
        [r.movieId, r.popscore, r.genre, r.genreNames, r.ratings, r.weights, r.releaseDate, r.ratingSource, r.updated_at]) });
    async function persist() {
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
      const inputFingerprint = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
      if (!cancelled) await saveMovieDnaSnapshot({ personality: dna.personality, confidence: dna.confidence,
        ratingCount: dna.dimensionSignals.find(signal => signal.key === "story")?.count ?? 0,
        inputFingerprint, algorithmVersion: dna.algorithmVersion }, ownerUserId);
    }
    // A history failure must not prevent people from viewing or rating movies.
    void persist().catch(() => console.warn("Movie DNA history could not be saved."));
    return () => { cancelled = true; };
  }, [dna, isOwnProfile, count, ownerUserId]);

  return (
    <section
      id="movie-dna"
      className={`rounded-2xl bg-purple-950/20 w-full min-w-0 scroll-mt-6 overflow-hidden p-3 sm:p-5`}
      aria-labelledby="movie-dna-heading"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <span aria-hidden="true" className="text-2xl text-purple-400 sm:text-3xl">🧬</span>
          <h2 id="movie-dna-heading" className="min-w-0 text-lg font-black text-white sm:text-2xl">Your Movie DNA</h2>
        </div>
        {isOwnProfile && count >= MOVIE_DNA_UNLOCK_COUNT ? (
          <ShareMovieDnaButton
            dna={dna}
            spotlight={spotlight}
            percentile={percentile}
            topMovies={topMovies}
            totalMoviesRated={totalMoviesRated}
            username={username}
          />
        ) : !isOwnProfile ? (
          <Link href="/#rate-movie-search" className="inline-flex min-h-10 items-center text-sm font-bold text-yellow-300 hover:underline">Rate a movie</Link>
        ) : null}
        <p className="col-span-2 ml-9 text-sm font-medium text-slate-400 sm:ml-12">Built from the genre questions you answer when you rate.</p>
      </div>

      <div className="mt-2.5 sm:mt-4">
        <MonthInMovies ratings={ratings} watches={watches} isOwnProfile={isOwnProfile}/>
        {count < 5 ? (
          <UnlockCard count={count} />
        ) : (
          <div className="space-y-4 sm:space-y-5">
            {isOwnProfile && <Link href="/rate" className="inline-flex min-h-10 items-center text-sm font-bold text-yellow-300 hover:underline">Rate a movie</Link>}
            <SummaryCard dna={dna} />
            <details className="group rounded-2xl border border-slate-700/60 bg-[#081020]/65">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-black text-slate-200 transition duration-200 hover:text-yellow-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-300">
                Explore Your Full Movie DNA
                <span aria-hidden="true" className="text-lg text-purple-300 transition duration-200 group-open:rotate-180 motion-reduce:transform-none">⌄</span>
              </summary>
              <div className="border-t border-slate-700/60 p-3 sm:p-4">
                <CoreBreakdown dna={dna} />
              </div>
            </details>
          </div>
        )}
      </div>
    </section>
  );
}
