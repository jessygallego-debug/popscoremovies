import { expect, test, type Page } from "@playwright/test";
import { calculateMovieDna } from "../../lib/movie-dna";
import { mkdirSync } from "node:fs";
import { NextRequest } from "next/server";
import { GET as recommend } from "../../app/api/recommendations/route";

const session = {
  id: "00000000-0000-0000-0000-000000000010",
  user_id: "user-1",
  status: "matching",
  summary: {
    movies: 4,
    watched: 3,
    ratings: 2,
    fiveStar: 1,
    watchlist: 1,
    diary: 3,
    likes: 1,
  },
  matched: 0,
  unmatched: 0,
  imported: 0,
  ratings_added: 0,
  watchlist_added: 0,
  views_added: 0,
};
async function signIn(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem(
      "popscore_supabase_session",
      JSON.stringify({
        access_token: "test-access-token",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        last_used_at: Math.floor(Date.now() / 1000),
      }),
    ),
  );
  await page.route("**/auth/v1/user", (route) =>
    route.fulfill({ json: { id: "user-1", email: "test@example.com" } }),
  );
  await page.route("**/rest/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/profiles?")
        ? [
            {
              id: "profile-1",
              user_id: "user-1",
              username: "movie_fan",
              avatar_key: "popcorn",
              favorite_genre: "drama",
              created_at: "2025-01-01",
              updated_at: "2025-01-01",
            },
          ]
        : [],
    }),
  );
}
for (const width of [390, 1280])
  test(`import preview, confirmation, completion and duplicate UI at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await signIn(page);
    let current: typeof session | null = null,
      commits = 0;
    let releaseResume: () => void = () => {};
    const resumeGate = new Promise<void>(resolve => { releaseResume = resolve; });
    await page.route("**/api/imports/letterboxd", async (route) => {
      expect(route.request().headers()["x-popscore-user"]).toBe("user-1");
      if (width === 1280 && route.request().method() === "GET") {
        await resumeGate;
        await route.fulfill({ json: null });
        return;
      }
      if (route.request().method() === "POST") {
        if (route.request().headers()["content-type"] === "application/zip")
          current ??= { ...session };
        else if (route.request().postDataJSON().action === "match")
          current = { ...session, status: "preview", matched: 3, unmatched: 1 };
        else {
          commits++;
          current = {
            ...session,
            status: "completed",
            matched: 3,
            unmatched: 1,
            imported: 3,
            ratings_added: 1,
            watchlist_added: 1,
            views_added: 3,
          };
        }
      }
      await route.fulfill({ json: current });
    });
    await page.route("**/api/imports/letterboxd/suggestions", (route) =>
      route.fulfill({
        json: [{ movieId: "603", title: "The Matrix", stars: 4.5 }],
      }),
    );
    await page.route("**/api/imports/letterboxd/history**", (route) =>
      route.fulfill({
        json: [
          {
            key: "history",
            movieId: "157336",
            title: "Interstellar",
            year: 2014,
            stars: 5,
            watched: true,
            watchlist: false,
            liked: true,
            views: 3,
          },
        ],
      }),
    );
    await page.goto("/import/letterboxd");
    await expect(page.getByLabel("Import Letterboxd Data")).toBeVisible();
    await page.getByLabel("Import Letterboxd Data").setInputFiles({
      name: "letterboxd-export.zip",
      mimeType: "application/zip",
      buffer: Buffer.from("fixture-ui-only"),
    });
    await expect(
      page.getByRole("heading", { name: "We found your movies. 🍿" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Your 5-star Letterboxd ratings will import as 100 PopScores.",
      ),
    ).toBeVisible();
    if (width === 1280) {
      const resumed = page.waitForResponse(response => response.url().endsWith("/api/imports/letterboxd") && response.request().method() === "GET");
      releaseResume();
      await resumed;
    }
    expect(commits).toBe(0);
    await page.getByRole("button", { name: "Continue Import" }).click();
    await expect(
      page.getByRole("heading", { name: "Your movie history is home. 🍿" }),
    ).toBeVisible();
    await expect(page.getByText("The Matrix")).toBeVisible();
    expect(commits).toBe(1);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    mkdirSync("artifacts/letterboxd", { recursive: true });
    await page.screenshot({
      path: `artifacts/letterboxd/completion-${width}.png`,
      fullPage: true,
    });
    await page.getByLabel("Import a newer export").setInputFiles({
      name: "letterboxd-export.zip",
      mimeType: "application/zip",
      buffer: Buffer.from("fixture-ui-only"),
    });
    await expect(
      page.getByText(
        "You've already imported this export. No duplicate activity was created.",
      ),
    ).toBeVisible();
    expect(commits).toBe(1);
  });
test("import API rejects unauthenticated reads, uploads and commits", async ({
  request,
}) => {
  for (const method of ["GET", "POST"]) {
    const response = await request.fetch("/api/imports/letterboxd", {
      method,
      ...(method === "POST"
        ? { data: { action: "commit", id: session.id } }
        : {}),
    });
    expect(response.status()).toBe(401);
  }
});
test("Movie DNA counts imported 100s without question traits", () => {
  const imported = Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    movieId: String(i),
    movieTitle: `Movie ${i}`,
    genre: "drama",
    genreNames: ["Drama"],
    popscore: 100,
    ratingSource: "letterboxd_import",
    ratings: {},
    weights: [],
    created_at: "2025-01-01",
    updated_at: "2025-01-01",
  }));
  const dna = calculateMovieDna(imported);
  expect(dna.eligibleRatings).toHaveLength(5);
  expect(dna.averagePopScore).toBe(100);
  expect(dna.favoriteGenre?.genre).toBe("Drama");
  expect(dna.personality).toBeNull();
  expect(dna.strongestTrait).toBeNull();
  expect(dna.storyAverage).toBe(0);
});

test("Discovery uses imported favorites and excludes watched movies without inventing questions", async () => {
  const originalFetch = globalThis.fetch;
  const names = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "TMDB_API_TOKEN",
  ];
  const previous = names.map((name) => process.env[name]);
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
  process.env.TMDB_API_TOKEN = "test-token";
  const user = "00000000-0000-0000-0000-000000000001";
  let seedRequested = false;
  const movies = [1, 2, 3].map((id) => ({
    id,
    title: `Movie ${id}`,
    genre_ids: [18],
    release_date: "2025-01-01",
    original_language: "en",
    adult: false,
    poster_path: "/p.jpg",
    backdrop_path: "/b.jpg",
    overview: "A film",
    popularity: 10,
    vote_average: 8,
  }));
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/movie_ratings?"))
      return Response.json([
        {
          user_id: user,
          movie_id: "1",
          movie_title: "Movie 1",
          genre: "drama",
          genre_names: ["Drama"],
          popscore: 100,
          rating_source: "letterboxd_import",
          ratings: {},
          weights: [],
          created_at: "2025-01-01",
          updated_at: "2025-01-01",
        },
      ]);
    if (url.includes("/user_movie_watches?"))
      return Response.json([{ movie_id: "1" }, { movie_id: "2" }]);
    if (url.includes("/movie/1/recommendations")) seedRequested = true;
    return Response.json({
      results: movies,
      total_pages: 1,
      total_results: 3,
      page: 1,
    });
  };
  try {
    const response = await recommend(
      new NextRequest(
        `http://localhost/api/recommendations?genre=drama&userId=${user}`,
      ),
    );
    const result = await response.json();
    expect(seedRequested).toBe(true);
    expect(result.mode).toBe("personalized");
    expect(result.highRatedCount).toBe(1);
    expect(result.movies.map((movie: { id: number }) => movie.id)).toEqual([3]);
  } finally {
    globalThis.fetch = originalFetch;
    names.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  }
});
