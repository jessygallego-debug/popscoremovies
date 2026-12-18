import { importFailure, importRest, importUser } from "@/lib/imports/server";
import type { ImportedMovie } from "@/lib/imports/letterboxd";
export async function GET(request: Request) {
  try {
    const user = await importUser(request);
    const offset = Math.max(
      0,
      Math.min(
        100000,
        Math.floor(
          Number(new URL(request.url).searchParams.get("offset")) || 0,
        ),
      ),
    );
    const rows = await importRest<
      { movie_id: string | null; record_key: string; data: ImportedMovie }[]
    >(
      `external_movie_history?user_id=eq.${user}&select=movie_id,record_key,data&order=record_key&limit=25&offset=${offset}`,
    );
    return Response.json(
      rows.map((row) => ({
        key: row.record_key,
        movieId: row.movie_id,
        title: row.data.title,
        year: row.data.year,
        stars: row.data.rating,
        watched: row.data.watched,
        watchlist: row.data.watchlist,
        liked: row.data.liked,
        views: row.data.views.length,
      })),
    );
  } catch (error) {
    return importFailure(error);
  }
}
