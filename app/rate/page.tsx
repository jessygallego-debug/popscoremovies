import type { Metadata } from "next";
import Link from "next/link";
import { GENRE_RATING_CONFIGS } from "@/lib/genre-rating-config";
import { loadRatingMovie } from "@/lib/rating-movie";
import { movieFilterGenreNames } from "@/lib/tmdb";
import { safeReturnPath } from "@/lib/rating-draft";
import RateClient, { GenreKey } from "./rate-client";

export const metadata: Metadata = {
  title: "Rate a Movie",
  robots: {
    index: false,
    follow: true,
  },
};

const popGenreKeys = Object.keys(GENRE_RATING_CONFIGS);
const browseSources = ["home", "discover", "genre", "watchlist", "streaming"];

function isGenreKey(value: string | undefined): value is GenreKey {
  return Boolean(value && popGenreKeys.includes(value));
}

export default async function RatePage({
  searchParams,
}: {
  searchParams: Promise<{
    draft?: string;
    from?: string;
    genre?: string;
    movie?: string;
    returnTo?: string;
  }>;
}) {
  const params = await searchParams;
  const movieId = typeof params.movie === "string" && /^[1-9]\d*$/.test(params.movie) ? params.movie : null;
  const { movie, decision: movieGenreDecision } = movieId
    ? await loadRatingMovie(movieId).catch(() => ({ movie: null, decision: null }))
    : { movie: null, decision: null };
  if (movie?.release_date && movie.release_date > new Date().toISOString().slice(0, 10)) {
    return (
      <main className="min-h-screen bg-background px-5 py-14 text-foreground">
        <section className="mx-auto max-w-xl">
          <h1 className="text-3xl font-extrabold">{movie.title} is coming soon</h1>
          <p className="mt-3 text-slate-300">You can rate this movie after its release.</p>
          <Link href={safeReturnPath(params.returnTo)} className="mt-5 inline-block font-bold text-yellow-300">Back to movies</Link>
        </section>
      </main>
    );
  }
  const movieGenre = movieGenreDecision?.genre ?? null;
  const urlGenre = isGenreKey(params.genre) ? params.genre : null;
  if ((params.movie !== undefined && (!movie || !movieGenre)) || (!movie && !urlGenre)) {
    return (
      <main className="mx-auto min-h-screen max-w-xl px-5 py-14">
        <h1 className="text-3xl font-extrabold">{params.movie === undefined ? "Choose a movie to rate" : "Rating unavailable"}</h1>
        <p className="mt-3 text-slate-300">{movie ? `We don’t have a supported questionnaire for ${movie.title}.` : params.movie === undefined ? "Search for a movie you’ve seen to get its rating questions." : "We couldn’t find that movie. Search by title and check the release year."}</p>
        <Link href={safeReturnPath(params.returnTo)} className="mt-5 inline-block font-bold text-yellow-300">Back to movies</Link>
      </main>
    );
  }
  const initialGenre = movieGenre ?? urlGenre ?? "horror";
  const entrySource = params.from && browseSources.includes(params.from) ? params.from : undefined;
  const ratingSource = entrySource === "discover" ? "movie_match" : undefined;

  return (
    <RateClient
      key={`${movie?.id}:${params.draft ?? ""}:${params.returnTo ?? ""}`}
      movieId={movie ? String(movie.id) : undefined}
      resumeId={typeof params.draft === "string" ? params.draft : undefined}
      entrySource={entrySource}
      initialGenre={initialGenre}
      lockGenre={Boolean(movieGenre || urlGenre)}
      movieGenreNames={movie ? movieFilterGenreNames(movie) : undefined}
      moviePosterPath={movie?.poster_path}
      movieReleaseDate={movie?.release_date}
      movieTitle={movie?.title}
      genreChoiceOptions={movieGenreDecision?.alternatives}
      ratingSource={ratingSource}
      returnTo={safeReturnPath(params.returnTo)}
      submitReturnTo={
        entrySource ? safeReturnPath(params.returnTo) : undefined
      }
    />
  );
}
