"use client";

import Link from "next/link";
import AddToWatchlistButton from "@/app/components/add-to-watchlist-button";
import MoviePosterImage from "@/app/components/movie-poster-image";
import type { HomeScore } from "@/app/components/home-movie-card";
import { getPopScoreTitle } from "@/lib/popscore-presentation";
import { formatReleaseMonthYear, MOVIE_GENRE_FILTERS, posterUrl, type MovieSummary } from "@/lib/tmdb";
import { movieHref } from "@/lib/urls";

export type MatchMovie = MovieSummary & {
  recommendationMode: "fallback" | "personalized";
  tasteMatchScore: number | null;
  explanation?: string;
};

const genreLabels = new Map(MOVIE_GENRE_FILTERS.map(option => [Number(option.id), option.name]));

export default function MatchCard({ movie, score, genre, genreLabel, today }: {
  movie: MatchMovie;
  score?: HomeScore;
  genre: string;
  genreLabel: string;
  today: string;
}) {
  const returnTo = `/discover?${new URLSearchParams({ genre })}`;
  const details = `${movieHref(movie)}?${new URLSearchParams({ returnTo })}`;
  const rate = `/rate?${new URLSearchParams({ from: "discover", genre, movie: String(movie.id), returnTo })}`;
  const match = movie.tasteMatchScore;
  const validMatch = movie.recommendationMode === "personalized" && typeof match === "number" && Number.isFinite(match) && match >= 0 && match <= 100;
  const upcoming = !movie.release_date || movie.release_date > today;
  const relatedGenres = (movie.genre_ids ?? []).map(id => genreLabels.get(id)).filter((label): label is string => Boolean(label));
  const release = upcoming ? formatReleaseMonthYear(movie.release_date ?? "") || "Coming Soon" : movie.release_date.slice(0, 4);

  return (
    <article className="group flex min-w-0 flex-col">
      <div className="relative motion-safe:transition-transform motion-safe:duration-200 motion-safe:lg:group-hover:-translate-y-1">
        <Link href={details} prefetch={false} aria-label={movie.title} className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-slate-900">
          <MoviePosterImage src={posterUrl(movie.poster_path)} alt="" sizes="(min-width: 1280px) 20vw, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" fallbackMovieId={String(movie.id)} />
          <span className={`absolute left-2 top-2 rounded-full px-2 py-1 text-xs font-extrabold ${validMatch ? "bg-yellow-400 text-slate-950" : "bg-black/85 text-white"}`}>
            {validMatch ? `${match}% Match` : movie.recommendationMode === "personalized" ? "Movie Match Pick" : "Popular Pick"}
          </span>
        </Link>
        <AddToWatchlistButton variant="poster" className="right-3 top-2 sm:right-4" movie={{
          genre, genreNames: [...new Set([genreLabel, ...relatedGenres])], movieId: String(movie.id),
          movieTitle: movie.title, posterPath: movie.poster_path, releaseDate: movie.release_date,
        }} />
      </div>
      <h3 className="mt-2 truncate text-sm font-bold sm:text-base" title={movie.title}>
        <Link href={details} prefetch={false} className="hover:text-yellow-300">{movie.title}</Link>
      </h3>
      <p className="mt-0.5 truncate text-xs text-slate-300">{relatedGenres[0] ?? genreLabel} · {release}</p>
      <div className="mt-1 min-h-4 text-xs text-slate-300">
        {score && <span>PopScore: {score.score}% · {getPopScoreTitle(score.score).label} · {score.count} {score.count===1?"rating":"ratings"}{score.count<3?" · Early score":""}</span>}
      </div>
      {validMatch && movie.explanation && <p className="mt-2 text-xs leading-relaxed text-slate-300">
        <strong>Why it fits</strong> · {movie.explanation}
      </p>}
      {!upcoming && <Link href={details+"#where-to-watch"} data-remember-scroll data-scroll-return-to={returnTo} prefetch={false} aria-label={"Where to Watch "+movie.title} className="inline-flex min-h-11 items-center text-sm font-bold text-slate-200 hover:text-yellow-300">Where to Watch</Link>}
      {!upcoming && <Link href={rate} data-remember-scroll data-scroll-return-to={returnTo} prefetch={false} aria-label={`Rate Movie: ${movie.title}`}
        className="mt-2 inline-flex min-h-10 items-center justify-center rounded-full border border-white/20 px-3 text-xs font-bold hover:border-yellow-400 hover:text-yellow-300">
        Rate Movie
      </Link>}
    </article>
  );
}
