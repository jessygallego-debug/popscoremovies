"use client";

import Link from "next/link";
import type { HomeScore } from "@/app/components/home-movie-card";
import StreamingOfferLabels from "@/app/components/streaming-offer-labels";
import MoviePosterImage from "@/app/components/movie-poster-image";
import { getPopScoreTitle } from "@/lib/popscore-presentation";
import type { WatchlistMovie } from "@/lib/profile-store";
import { formatReleaseMonthYear, posterUrl, type StreamingOffer } from "@/lib/tmdb";
import { movieHref } from "@/lib/urls";

const menuItem = "block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-yellow-300";

export default function WatchlistCard({ movie, score, rated, today, country, coverage, onRemove }: {
  movie: WatchlistMovie;
  score?: HomeScore;
  rated: boolean;
  today: string;
  country: string;
  coverage?: { runtime: number | null; releaseDate?: string; offers: StreamingOffer[]; availabilityKnown: boolean } | null;
  onRemove: () => void;
}) {
  const release = movie.releaseDate || coverage?.releaseDate || "";
  const upcoming = !release || release > today;
  const details = movieHref({ id: movie.movieId, title: movie.movieTitle }) + "?returnTo=%2Fwatchlist";
  const where = `${details}&region=${encodeURIComponent(country)}#where-to-watch`;
  const rate = `/rate?movie=${encodeURIComponent(movie.movieId)}&returnTo=%2Fwatchlist&from=watchlist`;
  return (
    <article className="group flex min-w-0 flex-col">
      <Link href={details} data-remember-scroll prefetch={false} aria-label={movie.movieTitle}
        className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-slate-900 motion-safe:transition-transform motion-safe:duration-200 motion-safe:lg:group-hover:-translate-y-1">
        <MoviePosterImage src={posterUrl(movie.posterPath ?? null)} alt="" sizes="(min-width: 1280px) 16vw, (min-width: 1024px) 20vw, (min-width: 768px) 25vw, (min-width: 640px) 33vw, 50vw" fallbackMovieId={movie.movieId} />
        {score && <span aria-label={`PopScore ${score.score}%`} className="absolute left-2 top-2 rounded-full bg-black/85 px-2 py-1 text-xs font-extrabold text-yellow-300">{score.score}%</span>}
      </Link>
      <div className="mt-2 flex min-h-11 items-start justify-between gap-1">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-bold sm:text-base" title={movie.movieTitle}>
            <Link href={details} data-remember-scroll prefetch={false} className="hover:text-yellow-300">{movie.movieTitle}</Link>
          </h2>
          <p className="truncate text-xs text-slate-300">{upcoming ? formatReleaseMonthYear(release) || "Coming Soon" : release.slice(0, 4)}
            {score && ` · ${getPopScoreTitle(score.score).label}`}
          </p>
        </div>
        <details className="relative shrink-0" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={event => {
          if (event.key === "Escape" && event.currentTarget.open) {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}>
          <summary aria-label={`Actions for ${movie.movieTitle}`} className="grid size-10 cursor-pointer list-none place-items-center rounded-full text-slate-300 hover:bg-white/10 hover:text-yellow-300 [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="text-lg leading-none">⋯</span>
          </summary>
          <div className="absolute right-0 top-full z-30 w-48 rounded-xl border border-slate-700 bg-slate-950 p-1 shadow-xl max-sm:group-odd:left-0 max-sm:group-odd:right-auto">
            <Link href={details} data-remember-scroll prefetch={false} className={menuItem}>Movie Details</Link>
            <Link href={where} data-remember-scroll prefetch={false} className={menuItem}>Where to Watch</Link>
            <button type="button" onClick={onRemove} className={menuItem}>Remove from Watchlist</button>
          </div>
        </details>
      </div>
      {!upcoming && <div className="mb-2 text-xs text-slate-300">
        {coverage?.runtime && <p>{coverage.runtime} min</p>}
        {coverage?.offers.length ? <Link href={where} className="space-y-1 hover:text-yellow-300">
          <StreamingOfferLabels offers={coverage.offers} />
        </Link> : <p>{coverage === undefined ? "Checking availability…" : coverage?.availabilityKnown ? "No subscription or rent/buy offers listed" : "Availability unverified"}</p>}
      </div>}
      {!upcoming && <Link href={rate} prefetch={false} className="mt-auto inline-flex min-h-10 w-full items-center justify-center rounded-full bg-yellow-400 px-2 text-xs font-black text-slate-950 hover:bg-yellow-300 sm:text-sm">
        {rated ? "Edit Rating" : "Rate Movie"}
      </Link>}
    </article>
  );
}
