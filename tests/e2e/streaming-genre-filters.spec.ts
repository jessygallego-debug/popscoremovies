import { expect, test } from "@playwright/test";
import { GET } from "../../app/api/streaming/route";
import { MOVIE_GENRE_FILTERS } from "../../lib/tmdb";

const userId = "11111111-1111-4111-8111-111111111111";
const netflix = { provider_id: 8, provider_name: "Netflix" };
const prime = { provider_id: 9, provider_name: "Prime Video" };
const films = [
  { id: 101, title: "Fixture Date Night", genre_ids: [35, 10749], hero: false, availability: "selected" },
  { id: 102, title: "Fixture Caped Hero", genre_ids: [28], hero: true, availability: "selected" },
  { id: 103, title: "Fixture Action", genre_ids: [28], hero: false, availability: "selected" },
  { id: 104, title: "Fixture Romantic Horror", genre_ids: [35, 10749, 27], hero: false, availability: "selected" },
  { id: 105, title: "Fixture Rental Romance", genre_ids: [35, 10749], hero: false, availability: "rental" },
  { id: 106, title: "Fixture Other Service Hero", genre_ids: [28], hero: true, availability: "other" },
  { id: 107, title: "Fixture Other Country Romance", genre_ids: [35, 10749], hero: false, availability: "country" },
].map(movie => ({
  ...movie, adult: false, release_date: "2020-01-01", poster_path: "/fixture.jpg", popularity: movie.id,
}));

function mockTmdb(input: Parameters<typeof fetch>[0]) {
  const url = new URL(String(input));
  if (url.pathname.endsWith("/watch/providers/movie")) return Response.json({ results: [netflix, prime] });
  if (url.pathname.endsWith("/discover/movie")) {
    const required = (url.searchParams.get("with_genres") ?? "").split(",").filter(Boolean).map(Number);
    const omitted = (url.searchParams.get("without_genres") ?? "").split(",").filter(Boolean).map(Number);
    const keywords = url.searchParams.get("with_keywords");
    const results = url.searchParams.has("with_release_type") ? [] : films.filter(movie =>
      required.every(id => movie.genre_ids.includes(id)) &&
      !omitted.some(id => movie.genre_ids.includes(id)) &&
      (!keywords || (keywords === "9715" && movie.hero))
    );
    return Response.json({ results, total_pages: 1 });
  }
  if (url.pathname.endsWith("/search/movie")) return Response.json({ results: films, total_pages: 1 });
  const match = url.pathname.match(/\/movie\/(\d+)(\/watch\/providers)?$/);
  const movie = films.find(item => item.id === Number(match?.[1]));
  if (movie && match?.[2]) {
    const ca = movie.availability === "selected" ? { flatrate: [netflix] }
      : movie.availability === "other" ? { flatrate: [prime] }
      : movie.availability === "rental" ? { rent: [netflix] } : {};
    return Response.json({ results: { CA: ca, US: { flatrate: [netflix] } } });
  }
  if (movie) return Response.json({
    ...movie,
    genres: movie.genre_ids.map(id => ({ id })),
    keywords: { keywords: movie.hero ? [{ id: 9715, name: "superhero" }] : [] },
  });
  return Response.json({}, { status: 404 });
}

let originalFetch: typeof fetch;
let originalToken: string | undefined;

test.beforeEach(() => {
  originalFetch = globalThis.fetch;
  originalToken = process.env.TMDB_API_TOKEN;
  process.env.TMDB_API_TOKEN = "streaming-fixture-token";
  globalThis.fetch = async input => mockTmdb(input);
});

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalToken === undefined) delete process.env.TMDB_API_TOKEN;
  else process.env.TMDB_API_TOKEN = originalToken;
});

test("streaming API filters featured, search and saved subscriptions by browse category", async () => {
  const movies = films.map(movie => movie.id).join(",");
  for (const mode of ["featured", "search", "saved"]) {
    for (const [genre, expected] of [["romcom", [101]], ["superhero", [102]], ["", [101, 102, 103, 104]]] as const) {
      const params = new URLSearchParams({ country: "CA", services: "8", mode, genre });
      if (mode === "search") params.set("query", "Fixture");
      if (mode === "saved") params.set("movies", movies);
      const response = await GET(new Request("http://localhost/api/streaming?" + params));
      expect(response.status).toBe(200);
      const body = await response.json();
      const ids: number[] = mode === "saved"
        ? body.matches.map((entry: { id: string }) => Number(entry.id))
        : body.movies.map((movie: { id: number }) => movie.id);
      expect(ids.sort((a, b) => a - b)).toEqual(expected);
    }
  }
  const invalid = await GET(new Request("http://localhost/api/streaming?mode=featured&country=CA&genre=unknown"));
  expect(invalid.status).toBe(400);
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`streaming genre filters preserve search, sort and Watchlist Only at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      localStorage.setItem("popscore.streaming.v1", JSON.stringify({ country: "CA", services: ["8"], customized: true }));
      localStorage.setItem("popscore_supabase_session", JSON.stringify({
        access_token: "fixture-token",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }));
    });
    await page.route("**/auth/v1/user", route => route.fulfill({ json: { id: userId } }));
    await page.route("**/rest/v1/**", route => route.fulfill({
      json: new URL(route.request().url()).pathname.endsWith("/watchlist") ? films.map(movie => ({
        id: String(movie.id), user_id: userId, movie_id: String(movie.id), movie_title: movie.title,
        poster_path: null, release_date: movie.release_date, created_at: movie.release_date,
        genre: null, genre_names: [],
      })) : [],
    }));
    await page.route("**/api/streaming?*", async route => {
      const response = await GET(new Request(route.request().url()));
      await route.fulfill({ status: response.status, json: await response.json() });
    });
    await page.goto("/streaming");
    const genreMenu = page.getByRole("navigation", { name: "Filter movies by genre" });
    const headings = page.locator("article h3");
    const search = page.getByRole("textbox", { name: "Search streaming movies" });
    const toggle = genreMenu.getByRole("button", { name: "All Genres" });
    const sort = page.getByLabel("Sort streaming movies", { exact: true }).first();
    await expect(headings).toHaveCount(4);
    await toggle.click();
    expect(await genreMenu.getByRole("button").allTextContents()).toEqual([
      "All Genres −", "All Movies", ...MOVIE_GENRE_FILTERS.map(option => option.name),
    ]);
    await genreMenu.getByRole("button", { name: "All Movies", exact: true }).click();
    await sort.click();
    await page.getByRole("button", { name: "Alphabetical (A–Z)", exact: true }).click();

    async function checkGenres() {
      for (const [label, title] of [["Rom-Com", "Fixture Date Night"], ["Superhero", "Fixture Caped Hero"]] as const) {
        await toggle.click();
        await genreMenu.getByRole("button", { name: label, exact: true }).click();
        await expect(headings).toHaveText([title]);
        await expect(sort).toContainText("Alphabetical (A–Z)");
      }
      await toggle.click();
      await expect(genreMenu.getByRole("button", { name: "Superhero", exact: true })).toHaveAttribute("aria-pressed", "true");
      await genreMenu.getByRole("button", { name: "All Movies", exact: true }).click();
      await expect(headings).toHaveText(["Fixture Action", "Fixture Caped Hero", "Fixture Date Night", "Fixture Romantic Horror"]);
      await toggle.click();
      await expect(genreMenu.getByRole("button", { name: "All Movies", exact: true })).toHaveAttribute("aria-pressed", "true");
      await genreMenu.getByRole("button", { name: "All Movies", exact: true }).click();
    }

    await checkGenres();
    await search.fill("Fixture");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await checkGenres();
    await expect(search).toHaveValue("Fixture");
    const watchlist = page.getByRole("checkbox", { name: "Watchlist Only" });
    await watchlist.check();
    await checkGenres();
    await expect(watchlist).toBeChecked();
    await expect(search).toHaveValue("Fixture");
  });
}

