import { expect, test } from "@playwright/test";
import { selectFeaturedFilmDiscussion, type CommunityDiscussion } from "../../lib/community-discussions";
import { saveUserMovieRating } from "../../lib/profile-store";
import { GENRE_RATING_CONFIGS } from "../../lib/genre-rating-config";

test("weekly feature chooses one real film and falls back to the last valid discussion", () => {
  const make = (id: string, createdAt: string, movieId = "155") =>
    ({ id, createdAt, movieId, movieTitle: "The Dark Knight" }) as CommunityDiscussion;
  const old = make("previous", "2026-12-12T12:00:00Z");
  const first = make("first", "2026-12-14T12:00:00Z");
  const second = make("second", "2026-12-15T12:00:00Z");
  const now = new Date("2026-12-16T12:00:00Z");
  expect(selectFeaturedFilmDiscussion([second, old, first, make("placeholder", "2026-12-14T00:00:00Z", "mock")], now))
    .toEqual({ discussion: first, currentWeek: true });
  expect(selectFeaturedFilmDiscussion([old], now)).toEqual({ discussion: old, currentWeek: false });
  expect(selectFeaturedFilmDiscussion([], now)).toBeNull();
});

test("first full rating attaches to the most recent dated viewing without creating a duplicate", async () => {
  const realFetch = globalThis.fetch;
  const requests: { url: string; method: string; body?: string | null }[] = [];
  const watch = { id: "logged-watch", user_id: "journal-owner", movie_id: "155", watched_date: "2026-12-10", watch_type: "first_watch" };
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    requests.push({ url, method, body: init?.body as string | undefined });
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: "journal-owner" });
    if (url.includes("/movie_ratings") && method === "POST") return Response.json([{ ...JSON.parse(String(init?.body)), id: "rating-1", created_at: "2026-12-15" }]);
    if (url.includes("watched_date=not.is.null") && method === "GET") return Response.json([watch]);
    if (url.includes("/user_movie_watches") && method === "PATCH") return Response.json([{ ...watch, rating_id: "rating-1" }]);
    return Response.json([]);
  };
  try {
    const questions = GENRE_RATING_CONFIGS.action.questions;
    const saved = await saveUserMovieRating({
      authenticatedSave: { accessToken: "journal-owner-fixture", userId: "journal-owner", watchedDate: "2026-12-15" },
      movie: { movieId: "155", movieTitle: "The Dark Knight" },
      genre: "action", popscore: 80, questions, ratings: Object.fromEntries(questions.map(question => [question.key, 4])),
    });
    expect(saved?.watch).toMatchObject({ id: "logged-watch", watchedDate: "2026-12-10", ratingId: "rating-1" });
    expect(requests.filter(item => item.url.includes("/user_movie_watches") && item.method === "POST")).toHaveLength(0);
    const patch = requests.find(item => item.method === "PATCH");
    expect(patch?.url).toContain("user_id=eq.journal-owner");
    expect(patch?.url).toContain("rating_id=is.null");
    expect(JSON.parse(patch!.body!)).toEqual({ rating_id: "rating-1" });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("logging an unrated viewing and deliberate rewatch preserves titles and dates", async ({ page }) => {
  test.skip(!process.env.PLAYWRIGHT_GUEST_RATING_FIXTURE, "Requires isolated movie catalog");
  await page.addInitScript(() => localStorage.setItem("popscore_supabase_session", JSON.stringify({
    access_token: "journal-ui-fixture", expires_at: Math.floor(Date.now() / 1000) + 3600,
  })));
  await page.route("**/auth/v1/user", route => route.fulfill({ json: { id: "journal-owner" } }));
  const logs: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profiles")) {
      return route.fulfill({ json: [{ id: "journal-profile", user_id: "journal-owner", username: "journal_fan", favorite_genre: "action", created_at: "2026-01-01T00:00:00Z" }] });
    }
    if (path.endsWith("/user_movie_watches")) {
      if (route.request().method() === "GET") return route.fulfill({ json: logs });
      const watch = route.request().postDataJSON();
      watch.created_at = "2026-12-14T13:00:00Z";
      logs.push(watch);
      return route.fulfill({ json: [watch] });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto("/movies/the-dark-knight-155");
  const open = page.getByRole("button", { name: "Log viewing" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: /Log a viewing of/ });
  await expect(dialog.getByLabel("Watched date")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.click();
  await dialog.getByLabel("Watched date").fill("2026-12-10");
  await dialog.getByRole("button", { name: "Save viewing" }).click();
  await expect(page.getByText("Viewing logged.", { exact: true })).toBeVisible();
  expect(logs[0]).toMatchObject({
    user_id: "journal-owner", rating_id: null, watched_date: "2026-12-10", watch_type: "first_watch",
    movie_metadata: { title: "The Dark Knight" },
  });
  await open.click();
  await dialog.getByLabel("This was a rewatch").check();
  await dialog.getByRole("button", { name: "Save viewing" }).click();
  await expect(page.getByText("Rewatch logged.", { exact: true })).toBeVisible();
  expect(logs[1]).toMatchObject({ rating_id: null, watch_type: "rewatch" });
  expect(logs[1].id).not.toBe(logs[0].id);
  await page.goto("/profile/journal_fan?activityYear=2026");
  const journal = page.getByRole("region", { name: "Watch Journal" });
  await expect(journal.getByRole("heading", { name: "Dec 10, 2026" })).toBeVisible();
  await expect(journal.getByRole("img", { name: "The Dark Knight poster" }).first()).toBeVisible();
  await expect(journal.getByText("Rewatch", { exact: true })).toBeVisible();
});

test("guest notification bell is hidden and logging returns to the film after sign-in", async ({ page }) => {
  test.skip(!process.env.PLAYWRIGHT_GUEST_RATING_FIXTURE, "Requires isolated movie catalog");
  await page.goto("/movies/the-dark-knight-155");
  await expect(page.getByRole("button", { name: /Open notifications/ })).toHaveCount(0);
  const log = page.getByRole("link", { name: "Log viewing" });
  await expect(log).toHaveAttribute("href", /returnTo=%2Fmovies%2Fthe-dark-knight-155/);
});


test("Community features one public film ahead of the tabs without showing spoiler copy", async ({ page }) => {
  test.skip(!process.env.PLAYWRIGHT_GUEST_RATING_FIXTURE, "Requires local account fixtures");
  const created = new Date(Date.now() - 60_000).toISOString();
  await page.route("**/rest/v1/**", route => route.fulfill({ json: route.request().url().includes("/community_discussions?")
    ? [{ id: "00000000-0000-0000-0000-000000000155", user_id: "film-fan", movie_title: "The Dark Knight", movie_id: "155",
      title: "Spoiler headline", body: "Secret ending", is_spoiler: true, created_at: created, last_active_at: created, type: "General",
      tags: [], movie_genres: ["Action"] }]
    : [],
  }));
  await page.goto("/community");
  const featured = page.getByRole("region", { name: /featured-film discussion/ });
  await expect(featured.getByText("The Dark Knight", { exact: true })).toBeVisible();
  await expect(featured.getByRole("link", { name: "Join the discussion" })).toHaveAttribute("href", /discussion/);
  await expect(featured.getByText(/Secret ending|Spoiler headline/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Top Reviewers" })).toHaveCount(0);
});
