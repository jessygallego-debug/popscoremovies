import { getMovie, getRatingMovie, getHomepageMovies } from "../../lib/tmdb";
import { expect, test } from "@playwright/test";
import { NextRequest } from "next/server";
import { GET as match } from "../../app/api/recommendations/route";
import { GET as streaming } from "../../app/api/streaming/route";

test("Movie Match scopes every read, excludes history and refreshes across accounts", async () => {
  const original = globalThis.fetch;
  const env = process.env;
  process.env = { ...env, TMDB_API_TOKEN: "test", NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test" };
  const user = "00000000-0000-4000-8000-000000000001";
  const movies = [1, 2, 3, 4, 5].map(id => ({
    id, title: "Film " + id, release_date: "2020-01-01", genre_ids: [28], original_language: "en",
    backdrop_path: "/backdrop.jpg", poster_path: "/poster.jpg", popularity: 50, vote_average: 7, adult: false,
  }));
  const rated = [1, 2, 3];
  let failHistory = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "api.themoviedb.org") return Response.json({ results: movies, total_pages: 1 });
    expect(init?.cache).toBe("no-store");
    const account = url.searchParams.get("user_id");
    if (account) {
      if (account !== "eq." + user) return Response.json([]);
      if (url.pathname.endsWith("watches")) return Response.json([{ movie_id: "4" }]);
      if (failHistory) return new Response(null, { status: 503 });
      return Response.json(rated.map(id => ({ movie_id: String(id), genre: "action", ratings: { story: 5 }, weights: [{ key: "story", weight: 1 }], popscore: 90 })));
    }
    expect(url.searchParams.get("movie_id")).toMatch(/^in\.\([1-5,]+\)$/);
    return Response.json([]);
  };
  const load = (id: string) => match(new NextRequest("https://fixture.invalid/api/recommendations?genre=action&preferredLanguage=en&userId=" + id));
  try {
    const first = await (await load(user)).json();
    expect(first.mode).toBe("personalized");
    expect(first.movies).toMatchObject([{ id: 5 }]);
    rated.push(5);
    expect((await (await load(user)).json()).movies).toEqual([]);
    expect((await (await load(user.slice(0, -1) + "2")).json()).movies).toHaveLength(5);
    expect((await (await load("")).json()).movies).toHaveLength(5);
    failHistory = true;
    expect((await load(user)).status).toBe(503);
  } finally {
    globalThis.fetch = original;
    process.env = env;
  }
});

test("streaming only shares complete public directories and skips unused providers", async () => {
  const original = globalThis.fetch;
  const token = process.env.TMDB_API_TOKEN;
  process.env.TMDB_API_TOKEN = "test";
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ results: [] });
  };
  const load = (params: string) => streaming(new Request("https://fixture.invalid/api/streaming?country=CA&" + params));
  try {
    const search = await load("mode=search&query=Batman");
    expect(search.headers.has("Vercel-CDN-Cache-Control")).toBe(false);
    expect(calls).toBe(1);
    expect((await load("mode=providers")).headers.get("Vercel-CDN-Cache-Control")).toContain("s-maxage=900");
  } finally {
    globalThis.fetch = original;
    if (token === undefined) delete process.env.TMDB_API_TOKEN;
    else process.env.TMDB_API_TOKEN = token;
  }
});

test("warm TMDB reads separate full details, rating keywords and regional shelves", async () => {
  const original = globalThis.fetch;
  const token = process.env.TMDB_API_TOKEN;
  process.env.TMDB_API_TOKEN = "test";
  const urls: URL[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    urls.push(url);
    if (urls.length === 1) return new Response(null, { status: 503 });
    if (url.pathname.endsWith("/discover/movie")) {
      const id = url.searchParams.get("region") === "CA" ? 3 : 4;
      return Response.json({ results: [{ id, title: "Movie", poster_path: "/p.jpg", backdrop_path: "/b.jpg", release_date: "2030-01-05" }] });
    }
    return Response.json({ id: 987654, adult: false, keywords: { keywords: [{ name: "hero" }] } });
  };
  try {
    expect(await getRatingMovie("987654")).toBeNull();
    for (let i = 0; i < 2; i++) {
      expect((await getRatingMovie("987654"))?.keywords?.keywords?.[0].name).toBe("hero");
      await getMovie("987654", { reuseParsed: true });
      expect((await getHomepageMovies("upcoming", "CA", "2030-01-01", false))[0].id).toBe(3);
      expect((await getHomepageMovies("upcoming", "US", "2030-01-01", false))[0].id).toBe(4);
    }
    expect(urls).toHaveLength(5);
    expect(urls[1].searchParams.get("append_to_response")).toBe("keywords");
    expect(urls[2].searchParams.get("append_to_response")).toBe("credits,videos,keywords");
  } finally {
    globalThis.fetch = original;
    if (token === undefined) delete process.env.TMDB_API_TOKEN;
    else process.env.TMDB_API_TOKEN = token;
  }
});
