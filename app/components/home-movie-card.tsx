"use client";

import Link from "next/link";
import AddToWatchlistButton from "@/app/components/add-to-watchlist-button";
import MoviePosterImage from "@/app/components/movie-poster-image";
import { getPopScoreTitle } from "@/lib/popscore-presentation";
import { backdropUrl, formatReleaseMonthYear, MOVIE_GENRE_FILTERS, posterUrl, type MovieSummary } from "@/lib/tmdb";
import { movieHref } from "@/lib/urls";

export type HomeScore = Awaited<ReturnType<typeof import("@/lib/popscore-store").getPopScore>>;

const genreLabels = new Map(MOVIE_GENRE_FILTERS.map(genre => [Number(genre.id), genre.name]));

function formatReleaseDate(date: string) {
  const parsed = new Date(date + "T00:00:00Z");
  return Number.isNaN(parsed.getTime()) ? formatReleaseMonthYear(date) || "Coming Soon"
    : new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(parsed);
}

export default function HomeMovieCard({ movie, score, rated, signedIn, today, comingSoon, returnTo }: {
  movie: MovieSummary;
  score?: HomeScore;
  rated: boolean;
  signedIn: boolean;
  today: string;
  comingSoon?: boolean;
  returnTo: string;
}) {
  const title = score ? getPopScoreTitle(score.score).label : null;
  const upcoming = comingSoon || !movie.release_date || movie.release_date > today;
  const release = upcoming ? formatReleaseDate(movie.release_date) : movie.release_date.slice(0, 4);
  const genres = (movie.genre_ids ?? []).map(id => genreLabels.get(id)).filter((label): label is string => Boolean(label)).slice(0, 3);
  const details = movieHref(movie) + (returnTo.includes("collection=") ? `?returnTo=${encodeURIComponent(returnTo)}` : "");
  const rating = `/rate?movie=${movie.id}&from=home&returnTo=${encodeURIComponent(returnTo)}`;
  const action = rated ? "Your Rating" : score === null ? "Be the first to rate" : "Rate Movie";

  return (
    <article className="group min-w-0 snap-start">
      <div className="relative motion-safe:transition-transform motion-safe:duration-200 motion-safe:lg:group-hover:-translate-y-1">
        <Link data-remember-scroll prefetch={false} href={details} aria-label={movie.title} className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-slate-900">
          <MoviePosterImage src={posterUrl(movie.poster_path) ?? backdropUrl(movie.backdrop_path, "w500")} alt="" sizes="(min-width: 1280px) 16vw, (min-width: 1024px) 19vw, (min-width: 640px) 26vw, 42vw" fallbackMovieId={String(movie.id)} />
          {score && <span aria-label={`PopScore ${score.score}%`} className="absolute left-2 top-2 rounded-full bg-black/85 px-2 py-1 text-xs font-extrabold text-yellow-300">{score.score}%</span>}
        </Link>
        <AddToWatchlistButton variant="poster" movie={{ movieId: String(movie.id), movieTitle: movie.title, posterPath: movie.poster_path, releaseDate: movie.release_date, genre: genres[0], genreNames: genres }} />
      </div>
      <h3 className="mt-2 truncate text-sm font-bold sm:text-base" title={movie.title}>
        <Link data-remember-scroll prefetch={false} href={details} className="hover:text-yellow-300">{movie.title}</Link>
      </h3>
      <p className="mt-0.5 min-h-4 text-xs text-slate-300">{release}{title && ` · ${title}`}</p>
      {!upcoming && <Link data-remember-scroll prefetch={false}
        href={signedIn ? rating : `/profile/edit?mode=signin&returnTo=${encodeURIComponent(rating)}`}
        aria-label={`${action}: ${movie.title}`}
        className="mt-1 inline-flex min-h-10 max-w-full items-center rounded-full border border-white/15 px-2.5 text-xs font-bold text-slate-100 hover:border-yellow-400 hover:text-yellow-300">
        {action}
      </Link>}
    </article>
  );
}
