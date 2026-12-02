import { unstable_cache } from "next/cache";
import { calculatePopScore, fetchRatingRows, mergeRatingSources, type RatingRow } from "@/lib/popscore-aggregate";
import type { MovieSummary } from "@/lib/tmdb";

const DEFAULT_MINIMUM_RATINGS = 3;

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
    if (!score || score.count < minimum) return [];
    const movie: MovieSummary = {
      id: Number(id), title: metadata.movie_title, poster_path: metadata.poster_path ?? null,
      release_date: metadata.release_date, overview: "", backdrop_path: null, popularity: 0, vote_average: 0,
    };
    return [{ movie, score }];
  });
  return ranked.sort((a, b) => b.score.score - a.score.score || b.score.count - a.score.count || a.movie.id - b.movie.id).slice(0, 12);
}, ["homepage-popscore-ranking-v1"], { revalidate: 300 });

export async function GET() {
  const minimum = Number(process.env.HOME_TOP_RATED_MIN_VOTES);
  try {
    const movies = await loadRanking(new Date().toISOString().slice(0, 10),
      Number.isSafeInteger(minimum) && minimum > 0 ? minimum : DEFAULT_MINIMUM_RATINGS);
    return Response.json({ movies: movies.length >= 4 ? movies : [] });
  } catch {
    return Response.json({ movies: [] }, { status: 503 });
  }
}
