import "server-only";

import { unstable_cache } from "next/cache";
import { calculatePopScore, fetchRatingRows, mergeRatingSources, type RatingRow } from "@/lib/popscore-aggregate";
import type { MovieSummary } from "@/lib/tmdb";
import { movieFilterGenreTmdbIdForKey } from "@/lib/profile-config";

const DEFAULT_MINIMUM_RATINGS = 3;
const TOP_RATED_MIN_SCORE = 90;

function indexRatings(rows: RatingRow[]) {
  const byMovie = new Map<string, RatingRow[]>();
  for (const row of rows) {
    const id = String(row.movie_id);
    const existing = byMovie.get(id);
    if (existing) existing.push(row);
    else byMovie.set(id, [row]);
  }
  return byMovie;
}

const loadRanking = unstable_cache(async (today: string, minimum: number) => {
  const signal = AbortSignal.timeout(5000);
  const [profileRows, legacyRows] = await Promise.all([
    fetchRatingRows("movie_ratings", undefined, signal),
    fetchRatingRows("ratings", undefined, signal),
  ]);
  const profile = indexRatings(profileRows);
  const legacy = indexRatings(legacyRows);
  const ranked = [...profile.entries()].flatMap(([id, rows]) => {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return [];
    const metadata = rows.find(row => row.movie_title && row.poster_path && row.release_date && row.release_date <= today);
    if (!metadata?.movie_title || !metadata.release_date) return [];
    const score = calculatePopScore(mergeRatingSources(rows, legacy.get(id) ?? []));
    if (!score || score.count < minimum || score.score < TOP_RATED_MIN_SCORE) return [];
    const genreIds = new Set(rows.flatMap(row => {
      const names = row.genre_names?.length ? row.genre_names : [row.genre];
      const ids = names.map(movieFilterGenreTmdbIdForKey).filter(Boolean);
      const ratedGenre = movieFilterGenreTmdbIdForKey(row.genre);
      if (ratedGenre === "romcom" || ratedGenre === "10402") ids.push(ratedGenre);
      return ids;
    }));
    if (genreIds.has("16")) genreIds.add("10751");
    if (genreIds.has("35") && genreIds.has("10749")) genreIds.add("romcom");
    const movie: MovieSummary = {
      id: Number(id), title: metadata.movie_title, poster_path: metadata.poster_path ?? null,
      release_date: metadata.release_date, overview: "", backdrop_path: null, popularity: 0, vote_average: 0,
    };
    return [{ movie, score, genreIds: [...genreIds] }];
  });
  return ranked.sort((a, b) => b.score.score - a.score.score || b.score.count - a.score.count || a.movie.id - b.movie.id);
}, ["homepage-popscore-ranking-v2"], { revalidate: 300 });

export async function getTopRatedMovies(today: string, limit: number, genreId?: string) {
  const configuredMinimum = Number(process.env.HOME_TOP_RATED_MIN_VOTES);
  const minimum = Number.isSafeInteger(configuredMinimum) && configuredMinimum > 0
    ? configuredMinimum
    : DEFAULT_MINIMUM_RATINGS;
  const ranking = await loadRanking(today, minimum);
  return (genreId ? ranking.filter(entry => entry.genreIds.includes(genreId)) : ranking)
    .slice(0, limit)
    .map(({ movie, score }) => ({ movie, score }));
}
