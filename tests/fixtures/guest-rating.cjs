const originalFetch = globalThis.fetch;
const movies = [
  { id: 155, title: "The Dark Knight", release_date: "2008-07-18", genre_ids: [28, 80, 18], genres: [{id: 28, name: "Action"}, {id: 80, name: "Crime"}, {id: 18, name: "Drama"}] },
  { id: 4, title: "The Dark Knight", release_date: "1990-01-01", genre_ids: [28], genres: [{id: 28, name: "Action"}] },
  { id: 2, title: "Fixture Documentary", release_date: "2020-01-01", genre_ids: [99], genres: [{id: 99, name: "Documentary"}] },
  { id: 3, title: "Fixture Comedy Drama", release_date: "2021-01-01", genre_ids: [35, 18], genres: [{id: 35, name: "Comedy"}, {id: 18, name: "Drama"}] }
].map(movie => ({ adult: false, poster_path: "/fixture.png", backdrop_path: "/fixture.png", runtime: 100, ...movie }));
const ratings = new Map();
const watches = new Set();
globalThis.fetch = async (input, options) => {
  const url = new URL(typeof input === "string" ? input : input.url || String(input));
  if (url.hostname === "image.tmdb.org") {
    return new Response(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/xcAAwMCAO+wT7sAAAAASUVORK5CYII=", "base64"), {
      headers: { "Content-Type": "image/png" },
    });
  }
  if (url.hostname === "rating-fixture.invalid") {
    const headers = new Headers(options?.headers ?? (input instanceof Request ? input.headers : undefined));
    const token = headers.get("authorization");
    const userId = token === "Bearer fixture-token" || token === "Bearer fail-save-token" ? "member" : null;
    const method = options?.method ?? "GET";
    if (url.pathname === "/auth/v1/user") {
      return userId ? Response.json({ id: userId }) : Response.json({}, { status: 401 });
    }
    if (url.pathname === "/rest/v1/profiles" && userId) {
      return Response.json([{ user_id: userId, username: "moviefan", favorite_genre: "action" }]);
    }
    if (url.pathname === "/rest/v1/movie_ratings" && userId) {
      if (method === "GET") {
        const movieId = url.searchParams.get("movie_id")?.slice(3);
        return Response.json(ratings.has(movieId) ? [ratings.get(movieId)] : []);
      }
      if (token === "Bearer fail-save-token") return Response.json({ message: "Fixture save failed" }, { status: 403 });
      const body = JSON.parse(options.body);
      if (body.user_id !== userId) return Response.json({}, { status: 403 });
      const row = {
        ...body,
        id: body.movie_id,
        created_at: "2026-06-01",
        updated_at: "2026-06-01",
      };
      ratings.set(body.movie_id, row);
      return Response.json([row]);
    }
    if (url.pathname === "/rest/v1/user_movie_watches" && method === "POST" && userId) {
      const body = JSON.parse(options.body);
      if (watches.has(body.id)) return Response.json([]);
      watches.add(body.id);
      return Response.json([{ ...body, created_at: "2026-06-01", updated_at: "2026-06-01" }]);
    }
    return Response.json([]);
  }
  if (url.hostname !== "api.themoviedb.org") return originalFetch(input, options);
  const id = url.pathname.match(/^\/3\/movie\/(\d+)$/)?.[1];
  if (id) {
    const movie = movies.find(item => String(item.id) === id);
    return movie ? Response.json(movie) : Response.json({}, { status: 404 });
  }
  if (url.pathname === "/3/collection/10") return Response.json({ id: 10, name: "Fixture Collection", parts: movies });
  return Response.json({ results: movies, total_pages: 1 });
};
