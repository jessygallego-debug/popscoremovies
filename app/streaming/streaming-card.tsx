"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import AddToWatchlistButton from "@/app/components/add-to-watchlist-button";
import StreamingOfferLabels from "@/app/components/streaming-offer-labels";
import MoviePosterImage from "@/app/components/movie-poster-image";
import type { HomeScore } from "@/app/components/home-movie-card";
import { getPopScoreTitle } from "@/lib/popscore-presentation";
import { getUserRatings } from "@/lib/profile-store";
import type { StreamingProvider } from "@/lib/streaming-providers";
import { formatReleaseMonthYear, MOVIE_GENRE_FILTERS, posterUrl, type StreamingOffer, type MovieSummary } from "@/lib/tmdb";
import { movieHref } from "@/lib/urls";

export const streamingCardGrid = "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 xl:grid-cols-5";

export function useStreamingRatingIds(userId?: string) {
  const [rated, setRated] = useState<{ userId: string; ids: Set<string> }>();

  useEffect(() => {
    if (!userId) return;
    let current = true;
    void getUserRatings(userId).then(rows => {
      if (current) setRated({ userId, ids: new Set(rows.filter(row => row.weights.length && Object.keys(row.ratings).length).map(row => row.movieId)) });
    }).catch(() => {});
    return () => { current = false; };
  }, [userId]);

  return rated?.userId === userId ? rated?.ids : undefined;
}

export type StreamingMovie = MovieSummary & {
  streamingProviderIds: number[];
  savedGenreNames?: string[];
  runtime?: number;
  offers?: StreamingOffer[];
};
const genres = new Map(MOVIE_GENRE_FILTERS.map(({ id, name }) => [Number(id), name]));

export function ProviderLogo({ provider, compact = false }: { provider: StreamingProvider; compact?: boolean }) {
  const logo = posterUrl(provider.logo_path ?? null, "w92");
  return logo ? <Image src={logo} alt={provider.provider_name} unoptimized width={compact ? 24 : 32} height={compact ? 24 : 32} className="shrink-0 rounded object-contain" />
    : <span className={compact ? "block max-w-24 truncate text-[10px]" : "max-w-20 text-center text-[10px] font-bold"}>{provider.provider_name}</span>;
}

export default function StreamingCard({ movie, score, rated, providers, country, today, returnTo = "/streaming", ratingReturnTo = returnTo }: {
  movie: StreamingMovie; score?: HomeScore; rated: boolean; providers: StreamingProvider[];
  country: string; today: string; returnTo?: string; ratingReturnTo?: string;
}) {
  const title = score ? getPopScoreTitle(score.score) : null;
  const release = movie.release_date ?? "";
  const eligible = Boolean(release && release <= today);
  const genreNames = movie.savedGenreNames ?? (movie.genre_ids ?? []).flatMap(id => {
    const name = genres.get(id);
    return name ? [name] : [];
  });
  const details = movieHref(movie) + "?" + new URLSearchParams({ returnTo: ratingReturnTo });
  const where = movieHref(movie) + "?" + new URLSearchParams({ returnTo: ratingReturnTo, region: country }) + "#where-to-watch";
  const rate = "/rate?" + new URLSearchParams({ movie: String(movie.id), returnTo: ratingReturnTo, from: "streaming" });
  return <article className="group flex min-w-0 flex-col">
    <div className="relative motion-safe:transition-transform motion-safe:duration-200 motion-safe:lg:group-hover:-translate-y-1">
      <Link href={details} data-remember-scroll prefetch={false} aria-label={movie.title} className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-slate-900">
        <MoviePosterImage src={posterUrl(movie.poster_path)} alt="" sizes="(min-width: 1280px) 20vw, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" fallbackMovieId={String(movie.id)} />
        {score && <span aria-label={`PopScore ${score.score}%`} className="absolute left-2 top-2 rounded-full bg-black/85 px-2 py-1 text-xs font-extrabold text-yellow-300">{score.score}%</span>}
      </Link>
      <AddToWatchlistButton variant="poster" className="right-3 top-2 sm:right-4" movie={{ movieId: String(movie.id), movieTitle: movie.title, posterPath: movie.poster_path, releaseDate: release, genreNames }} />
    </div>
    <h3 className="mt-2 truncate text-sm font-bold sm:text-base" title={movie.title}>
      <Link href={details} data-remember-scroll prefetch={false} className="hover:text-yellow-300">{movie.title}</Link>
    </h3>
    <p className="mt-0.5 truncate text-xs text-slate-300">{[eligible ? release.slice(0, 4) : formatReleaseMonthYear(release) || "Coming Soon", genreNames[0], movie.runtime ? `${movie.runtime} min` : null].filter(Boolean).join(" · ")}</p>
    <div className="mt-1 flex min-h-5 items-center gap-1 text-xs text-slate-300">
      {title && score && <><Image src={title.iconSrc} alt="" width={17} height={17} className="shrink-0 object-contain" /><span>{title.label} · {score.count} {score.count === 1 ? "rating" : "ratings"}</span></>}
    </div>
    <div className="mb-2 mt-1 flex min-h-7 flex-wrap items-center gap-1.5">
      {movie.offers ? <Link href={where} data-remember-scroll prefetch={false} aria-label={`Where to Watch ${movie.title}`} className="space-y-1 text-xs text-slate-200 hover:text-yellow-300">
        <StreamingOfferLabels offers={movie.offers} />
      </Link> : <>
      {providers.slice(0, 3).map(provider => <Link key={provider.provider_id} href={where} data-remember-scroll prefetch={false} aria-label={`${provider.provider_name}: Where to Watch ${movie.title}`} title={provider.provider_name} className="rounded hover:ring-1 hover:ring-yellow-400">
        <ProviderLogo provider={provider} compact />
      </Link>)}
      {providers.length > 3 && <Link href={where} data-remember-scroll prefetch={false} className="text-[10px] text-slate-300 hover:text-yellow-300">+{providers.length - 3} more</Link>}
      </>}
    </div>
    {eligible && <Link href={rate} aria-label={`${rated ? "Edit Rating" : "Rate Movie"}: ${movie.title}`} data-remember-scroll data-scroll-return-to={ratingReturnTo} prefetch={false} className="mt-auto inline-flex min-h-10 items-center justify-center rounded-full border border-white/20 px-2 text-center text-xs font-bold hover:border-yellow-400 hover:text-yellow-300">
      {rated ? "Edit Rating" : score === null ? "Be the first to rate" : "Rate Movie"}
    </Link>}
  </article>;
}
