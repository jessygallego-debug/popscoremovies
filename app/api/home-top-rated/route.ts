import { getTopRatedMovies } from "@/lib/home-top-rated";

export async function GET() {
  try {
    const movies = await getTopRatedMovies(new Date().toISOString().slice(0, 10), 12);
    return Response.json({ movies });
  } catch {
    return Response.json({ movies: [] }, { status: 503 });
  }
}
