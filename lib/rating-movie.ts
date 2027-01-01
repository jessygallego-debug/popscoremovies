import { getMovieRatingGenreConsensus } from "./rating-genre-consensus";
import { applyRatingGenreConsensus, hasSupportedRatingGenre, resolveAutomaticRatingGenre } from "./rating-genre-resolver";
import { getRatingMovie } from "./tmdb";

export async function loadRatingMovie(movieId: string) {
  const [movie, consensus] = await Promise.all([
    getRatingMovie(movieId),
    getMovieRatingGenreConsensus(movieId).catch(() => null),
  ]);
  const genreNames = movie?.genres.map(genre => genre.name) ?? [];
  if (!movie || String(movie.id) !== movieId || !hasSupportedRatingGenre(genreNames)) {
    return { movie, decision: null };
  }
  const decision = resolveAutomaticRatingGenre({
    movieId,
    genreNames,
    keywords: [...(movie.keywords?.keywords ?? []), ...(movie.keywords?.results ?? [])].map(keyword => keyword.name),
  });
  return { movie, decision: applyRatingGenreConsensus(decision, consensus) };
}
