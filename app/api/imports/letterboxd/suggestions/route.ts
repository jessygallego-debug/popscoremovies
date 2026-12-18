import { importFailure, importRest, importUser } from "@/lib/imports/server";
export async function GET(request: Request) {
  try {
    const user = await importUser(request);
    const rows = await importRest<
      { movie_id: string; data: { title: string; rating: number } }[]
    >(
      `external_movie_history?user_id=eq.${user}&movie_id=not.is.null&data->>rating=in.(4.5,4)&select=movie_id,data&order=data->>rating.desc&limit=60`,
    );
    if (!rows.length) return Response.json([]);
    const ratings = await importRest<{ movie_id: string }[]>(
      `movie_ratings?user_id=eq.${user}&movie_id=in.(${rows.map((r) => r.movie_id).join(",")})&select=movie_id`,
    );
    const rated = new Set(ratings.map((r) => r.movie_id));
    return Response.json(
      rows
        .filter((r) => !rated.has(r.movie_id))
        .slice(0, 8)
        .map((r) => ({
          movieId: r.movie_id,
          title: r.data.title,
          stars: r.data.rating,
        })),
    );
  } catch (error) {
    return importFailure(error);
  }
}
