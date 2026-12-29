import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  calculateMovieDna,
  monthInMovies,
  getEligibleMovieDnaRatings,
  getMovieDnaSpotlight,
  getMovieDnaGenreFilters,
  getMovieDnaGenreQuestionAverages,
  getMovieDnaRatingsForGenre,
  type MovieDnaRating,
} from "../../lib/movie-dna";

import { GENRE_RATING_CONFIGS } from "../../lib/genre-rating-config";

const coreWeights = [
  { key: "story", weight: 0.3 },
  { key: "acting", weight: 0.2 },
  { key: "rewatchability", weight: 0.1 },
  { key: "pace", weight: 0.2 },
  { key: "originality", weight: 0.2 },
];

function rating(
  id: string,
  values: {
    acting?: number;
    genre?: string;
    popscore?: number;
    rewatch?: number;
    story?: number;
    updated?: string;
    voiceActing?: number;
  } = {}
): MovieDnaRating {
  const actingKey = values.voiceActing === undefined ? "acting" : "voiceActing";
  return {
    created_at: values.updated ?? `2026-01-${id.padStart(2, "0")}T12:00:00.000Z`,
    genre: values.genre ?? "horror",
    genreNames: [],
    id: `rating-${id}`,
    movieId: id,
    movieTitle: `Movie ${id}`,
    popscore: values.popscore ?? 80,
    posterPath: `/poster-${id}.jpg`,
    ratingSource: null,
    ratings: {
      story: values.story ?? 4,
      [actingKey]: values.voiceActing ?? values.acting ?? 4,
      rewatchability: values.rewatch ?? 4,
      pace: 4,
      originality: 4,
    },
    releaseDate: `202${Number(id) % 6}-01-01`,
    updated_at: values.updated ?? `2026-01-${id.padStart(2, "0")}T12:00:00.000Z`,
    weights: coreWeights.map((question) =>
      question.key === "acting" ? { ...question, key: actingKey } : question
    ),
  };
}

function actionSpotlightRatings() {
  const questions = GENRE_RATING_CONFIGS.action.questions;
  return Array.from({ length: 12 }, (_, index) => {
    const film = rating(index === 0 ? "155" : String(200 + index), {
      genre: "action", popscore: index < 5 ? 96 : 68, updated: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    });
    return {
      ...film,
      movieTitle: index === 0 ? "The Dark Knight" : film.movieTitle,
      weights: [...questions],
      ratings: Object.fromEntries(questions.map(question => [
        question.key, question.key === "actionSequences" ? (index < 5 ? 5 : 2) : 4,
      ])),
    };
  });
}

test("monthly winners use original rating dates and distinct movies watched this month", () => {
  const now = new Date(2026, 11, 15);
  const start = new Date(2026, 11, 1).getTime();
  const row = (id: string, score: number, genre: string, time = start) => ({
    ...rating(id, { genre, popscore: score }), created_at: new Date(time).toISOString(), updated_at: now.toISOString(),
  });
  const excluded = [row("1", 100, "action", start - 1), row("2", 100, "action", +new Date(2027, 0, 1)),
    { ...row("10", 100, "action"), ratings: {}, weights: [] },
    { ...row("3", 100, "action"), ratingSource: "letterboxd_import" }];
  const watch = (movieId: string, watchedDate: string, genre: string) => ({
    movieId, watchedDate, movieMetadata: { title: movieId, posterPath: null, genreNames: [genre] },
  });
  const watches = [
    watch("4", "2026-12-01", "Action"), watch("4", "2026-12-20", "Action"),
    watch("5", "2026-12-31", "Comedy"), watch("6", "2026-12-01", "Comedy"),
    watch("7", "2026-11-30", "Action"), watch("8", "2027-01-01", "Action"),
  ];
  expect(monthInMovies(excluded, [], now).average).toBeNull();
  expect(monthInMovies(excluded, [], now).topMovie).toBeUndefined();
  const solo = row("4", 92.4, "horror");
  expect(monthInMovies([solo], watches.slice(0, 2), now).mostWatchedGenre).toEqual({ name: "Horror", count: 1 });
  expect(monthInMovies([solo], [], now).mostWatchedGenre).toBeUndefined();
  const newest = row("9", 92.4, "", start + 1);
  const winners = monthInMovies([...excluded, solo, newest], watches, now);
  expect(winners.topMovie).toBe(newest);
  expect(winners.mostWatchedGenre).toEqual({ name: "Comedy", count: 2 });
  expect(monthInMovies([], watches, now).mostWatchedGenre).toEqual({ name: "Comedy", count: 2 });
});

test("spotlight uses actual genre-question evidence and ignores incomplete and imported ratings", () => {
  const ratings = actionSpotlightRatings();
  expect(getMovieDnaSpotlight(calculateMovieDna(ratings))).toEqual({
    label: "Action: Action Sequences", lift: 35, favoriteCount: 5, count: 12,
    film: { id: "155", title: "The Dark Knight" },
  });
  expect(getMovieDnaSpotlight(calculateMovieDna(ratings.slice(0, 5)))).toBeNull();
  const noContrast = ratings.map(item => ({ ...item, ratings: { ...item.ratings, actionSequences: 5 } }));
  expect(getMovieDnaSpotlight(calculateMovieDna(noContrast))).toBeNull();
  const imported = ratings.slice(0, 5).map(item => ({ ...item, popscore: 100, ratingSource: "letterboxd_import" }));
  const incomplete = { ...ratings[5], ratings: { story: 4 } };
  expect(getMovieDnaSpotlight(calculateMovieDna([...imported, incomplete, ...ratings.slice(6)]))).toBeNull();
});

test("guest homepage omits recap and discovery shortcuts", async ({ page }) => {
  test.skip(!process.env.PLAYWRIGHT_GUEST_RATING_FIXTURE, "Requires the isolated movie catalog");
  await page.goto("/");
  await page.getByRole("button",{name:"Rate a movie you know"}).click();
  await expect(page.locator('#rate-movie-search').getByRole("textbox", {name:"Search movies and collections"})).toBeFocused();
  await expect(page.locator("#movie-dna-example, nav[aria-label='Discover movies']")).toHaveCount(0);
  await expect(page.getByText(/monthly recap reminder|unique films? watched/i)).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Support",exact:true})).toHaveAttribute("href","/help#support");
});

function dnaFor(story: number, acting: number, rewatch: number) {
  return calculateMovieDna(
    [1, 2, 3, 4, 5].map((id) =>
      rating(String(id), { acting, rewatch, story })
    )
  );
}

test.describe("Movie DNA calculations", () => {
  test("does not infer personality from raw averages without favorite contrasts", () => {
    for (const scores of [[5,3,2],[3,5,2],[3,2,5],[4,4,4],[4.35,4,4],[5,5,2]]) {
      const dna = dnaFor(...scores as [number, number, number]);
      expect(dna.personality).toBeNull();
      expect(dna.strongestTrait).toBeNull();
      expect(dna.loveTraits).toEqual([]);
    }
  });

  test("normalizes Acting and Voice Acting", () => {
    const dna = calculateMovieDna([
      rating("1", { acting: 3 }),
      rating("2", { voiceActing: 5 }),
      rating("3", { acting: 4 }),
      rating("4", { voiceActing: 4 }),
      rating("5", { acting: 4 }),
    ]);
    expect(dna.actingAverage).toBe(4);
  });

  test("requires three ratings for Favorite Genre", () => {
    const twoGenres = calculateMovieDna([
      rating("1", { genre: "horror", popscore: 99 }),
      rating("2", { genre: "horror", popscore: 98 }),
      rating("3", { genre: "comedy" }),
      rating("4", { genre: "drama" }),
      rating("5", { genre: "action" }),
    ]);
    expect(twoGenres.favoriteGenre).toBeNull();

    const eligible = calculateMovieDna([
      rating("1", { genre: "horror", popscore: 80 }),
      rating("2", { genre: "horror", popscore: 80 }),
      rating("3", { genre: "horror", popscore: 80 }),
      rating("4", { genre: "comedy", popscore: 99 }),
      rating("5", { genre: "comedy", popscore: 99 }),
    ]);
    expect(eligible.favoriteGenre?.genre).toBe("Horror");
  });

  test("breaks genre ties by count, highest movie, then alphabetically", () => {
    const dna = calculateMovieDna([
      rating("1", { genre: "horror", popscore: 90 }),
      rating("2", { genre: "horror", popscore: 80 }),
      rating("3", { genre: "horror", popscore: 70 }),
      rating("4", { genre: "action", popscore: 88 }),
      rating("5", { genre: "action", popscore: 82 }),
      rating("6", { genre: "action", popscore: 70 }),
    ]);
    expect(dna.favoriteGenre?.genre).toBe("Horror");

    const alphabetical = calculateMovieDna([
      rating("1", { genre: "horror", popscore: 90 }),
      rating("2", { genre: "horror", popscore: 80 }),
      rating("3", { genre: "horror", popscore: 70 }),
      rating("4", { genre: "action", popscore: 90 }),
      rating("5", { genre: "action", popscore: 80 }),
      rating("6", { genre: "action", popscore: 70 }),
    ]);
    expect(alphabetical.favoriteGenre?.genre).toBe("Action");
  });

  test("excludes deleted, incomplete, reaction-only, imported-only, and older duplicates", () => {
    const old = rating("same", { updated: "2026-01-01T00:00:00Z" });
    const newest = {
      ...rating("same", { updated: "2026-02-01T00:00:00Z" }),
      id: "newest",
      movieTitle: "Newest",
    };
    const deleted = { ...rating("deleted"), deleted_at: "2026-03-01" };
    const incomplete = { ...rating("incomplete"), ratings: { story: 5 } };
    const reaction = { ...rating("reaction"), ratings: {}, weights: [] };
    const imported = { ...rating("imported"), ratingSource: "letterboxd_import" };
    const eligible = getEligibleMovieDnaRatings([
      old,
      newest,
      deleted,
      incomplete,
      reaction,
      imported,
    ]);
    expect(eligible).toHaveLength(1);
    expect(eligible[0].id).toBe("newest");
  });

  test("builds a five-question breakdown for a selected genre", () => {
    const horrorRatings = [
      {
        ...rating("1", { genre: "horror" }),
        ratings: {
          acting: 3,
          originality: 4,
          rewatchability: 4,
          scareFactor: 5,
          story: 4,
        },
      },
      {
        ...rating("2", { genre: "horror" }),
        ratings: {
          acting: 5,
          originality: 4,
          rewatchability: 2,
          scareFactor: 3,
          story: 4,
        },
      },
      rating("3", { genre: "comedy" }),
    ];

    expect(getMovieDnaGenreFilters(horrorRatings)).toEqual([
      { count: 1, key: "comedy", label: "Comedy" },
      { count: 2, key: "horror", label: "Horror" },
    ]);
    expect(getMovieDnaGenreQuestionAverages(horrorRatings, "horror")).toEqual([
      { average: 4, key: "story", label: "Storyline" },
      { average: 4, key: "acting", label: "Acting" },
      { average: 3, key: "rewatchability", label: "Rewatch Score" },
      { average: 4, key: "scareFactor", label: "Scare Factor" },
      { average: 4, key: "originality", label: "Originality" },
    ]);
  });

  test("returns the movies represented by a top-genre count", () => {
    const ratings = [
      rating("1", { genre: "horror", popscore: 81 }),
      rating("2", { genre: "comedy", popscore: 99 }),
      rating("3", { genre: "horror", popscore: 93 }),
    ];

    expect(
      getMovieDnaRatingsForGenre(ratings, "Horror").map((movie) => movie.movieId)
    ).toEqual(["3", "1"]);
  });
});

const browserRatings = [
  rating("1", { genre: "horror", popscore: 94, story: 5 }),
  rating("2", { genre: "horror", popscore: 90, story: 5 }),
  rating("3", { genre: "horror", popscore: 88, story: 4 }),
  rating("4", { genre: "comedy", popscore: 82, story: 4 }),
  rating("5", { genre: "comedy", popscore: 78, story: 4 }),
  rating("6", { genre: "drama", popscore: 86, story: 5 }),
];

const hasSupabaseBrowserConfig = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

async function mockPopFile(
  page: Page,
  movieRatings: MovieDnaRating[],
  options: {
    review?: string;
    followDelayMs?: number;
    isFollowing?: boolean;
    profileUserId?: string;
    topMoviesMissingPosterPaths?: boolean;
  } = {}
) {
  const profileUserId = options.profileUserId ?? "user-1";
  let topMovies = movieRatings.slice(0, 3).map((rating) => ({
    genreNames: rating.genreNames ?? [],
    movieId: rating.movieId,
    movieTitle: rating.movieTitle,
    posterPath: options.topMoviesMissingPosterPaths
      ? null
      : (rating.posterPath ?? null),
    releaseDate: rating.releaseDate ?? null,
  }));

  await page.addInitScript(() => {
    window.localStorage.setItem(
      "popscore_supabase_session",
      JSON.stringify({
        access_token: "test-access-token",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        last_used_at: Math.floor(Date.now() / 1000),
      })
    );
  });
  await page.route("**/auth/v1/user", (route) =>
    route.fulfill({
      contentType: "application/json",
      json: { email: "movie-fan@example.com", id: "user-1" },
    })
  );
  await page.route("**/api/search-suggestions**", (route) =>
    route.fulfill({
      contentType: "application/json",
      json: {
        suggestions: [
          {
            genreNames: ["Science Fiction"],
            id: 999,
            posterPath: "/favorite.jpg",
            releaseDate: "1979-05-25",
            title: "Catalog Favorite",
          },
        ],
      },
    })
  );
  await page.route("**/api/movie-poster?**", (route) =>
    route.fulfill({
      contentType: "application/json",
      json: { posterPath: "/recovered-poster.jpg" },
    })
  );
  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const table = url.pathname.split("/").at(-1);
    let json: unknown[] = [];

    if (table === "profiles") {
      if (route.request().method() === "PATCH") {
        const payload = route.request().postDataJSON() as {
          top_movies?: typeof topMovies;
        };
        topMovies = payload.top_movies ?? topMovies;
      }
      json = [
        {
          avatar_key: "popcorn",
          created_at: "2026-01-01T00:00:00Z",
          favorite_genre: "horror",
          id: "profile-1",
          top_movies: topMovies,
          updated_at: "2026-01-01T00:00:00Z",
          user_id: url.searchParams.get("user_id") === "eq.user-1" ? "user-1" : profileUserId,
          username: profileUserId !== "user-1" && url.searchParams.get("user_id") === "eq.user-1" ? "viewer" : "movie_fan",
        },
      ];
    } else if (table === "movie_ratings") {
      json = movieRatings.map((item) => ({
        created_at: item.created_at,
        genre: item.genre,
        genre_names: item.genreNames,
        id: item.id,
        movie_id: item.movieId,
        movie_title: item.movieTitle,
        popscore: item.popscore,
        poster_path: item.posterPath,
        rating_source: item.ratingSource,
        ratings: item.ratings,
        release_date: item.releaseDate,
        review_comment: options.review ?? null,
        updated_at: item.updated_at,
        user_id: profileUserId,
        weights: item.weights,
      }));
    } else if (table === "user_follows") {
      if (options.followDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, options.followDelayMs));
      }

      const rows = options.isFollowing
        ? [
            {
              created_at: "2026-01-01T00:00:00Z",
              follower_id: "user-1",
              following_id: profileUserId,
              id: "follow-1",
            },
          ]
        : [];
      const followerId = url.searchParams.get("follower_id")?.replace(/^eq\./, "");
      const followingId = url.searchParams.get("following_id")?.replace(/^eq\./, "");
      json = rows.filter(
        (row) =>
          (!followerId || row.follower_id === followerId) &&
          (!followingId || row.following_id === followingId)
      );
    }

    await route.fulfill({ contentType: "application/json", json });
  });
  await page.route("https://image.tmdb.org/**", (route) =>
    route.fulfill({
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><rect width="342" height="513" fill="#facc15"/><path d="M0 513L342 0V513Z" fill="#7e22ce"/></svg>',
      contentType: "image/svg+xml",
    })
  );
}

test.describe("Movie DNA PopFile UI", () => {
  test.skip(
    !hasSupabaseBrowserConfig,
    "Requires public Supabase browser configuration."
  );

test("owner previews one genuine spotlight and shares or downloads a private Story", async ({ page }) => {
  await mockPopFile(page, actionSpotlightRatings());
  await page.goto("/profile/movie_fan#movie-dna");
  const section = page.locator("#movie-dna");
  await expect(page.getByRole("heading", { name: "Your Month in Movies" })).toBeVisible();
  await expect(section.getByText("Movie DNA spotlight", { exact: true })).toHaveCount(0);
  await page.getByLabel("Share profile and recaps").click();
  const open = page.getByRole("button", { name: "Share Movie DNA", exact:true });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Share Movie DNA" });
  await expect(dialog.getByRole("button", { name: "Story / Reel · 9:16" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText("+35 points in my favorites")).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Rate a movie/ })).toHaveAttribute("href", "/movies/the-dark-knight-155");
  await expect(dialog.getByText("movie_fan", { exact: false })).toHaveCount(0);

  await page.evaluate(() => {
    Object.defineProperties(navigator, {
      canShare: { configurable: true, value: () => true },
      share: { configurable: true, value: (data: ShareData) => {
        document.body.dataset.dnaShare = JSON.stringify({ name: data.files?.[0]?.name, url: data.url, text: data.text });
        return Promise.resolve();
      }},
    });
  });
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect.poll(() => page.locator("body").getAttribute("data-dna-share")).toContain("/movies/the-dark-knight-155");
  await expect.poll(() => page.locator("body").getAttribute("data-dna-share")).not.toContain("movie_fan");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true, value: { writeText: () => Promise.reject(new Error("Fixture clipboard unavailable")) },
    });
  });
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("You can download the image to share it.");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download Image" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("movie-dna-spotlight-story.png");
  const png = readFileSync((await file.path())!);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();

  await page.unrouteAll({ behavior: "wait" });
  await mockPopFile(page, actionSpotlightRatings(), { profileUserId: "other-profile" });
  await page.reload();
  await expect(page.locator("#movie-dna").getByRole("heading", { name: "Your Movie DNA" })).toBeVisible();
  await expect(page.locator("#movie-dna").getByRole("button", { name: /Share.*DNA/ })).toHaveCount(0);
  await expect(page.locator("#movie-dna").getByRole("heading", { name: "Action: Action Sequences" })).toHaveCount(0);
  await expect(page.locator("#movie-dna").getByRole("link", { name: "Rate a movie", exact: true })).toHaveCount(0);
});

test("spoiler reviews stay hidden until revealed", async ({ page })=>{
  await mockPopFile(page,browserRatings.slice(0,1),{review:"[Spoiler] The ending is a dream"});
  await page.goto("/profile/movie_fan?tab=reviews");
  const reveal=page.getByRole("button",{name:"Reveal Spoiler"});
  await expect(reveal).toBeVisible();
  const secret=page.getByText(/The ending is a dream/);
  await expect(secret).toHaveCount(0);
  await reveal.click();
  await expect(secret).toBeVisible();
  await page.getByRole("button",{name:"Hide Spoiler"}).click();
  await expect(secret).toHaveCount(0);
});

test("journal filters watch dates and expands the year", async ({page}) => {
  await mockPopFile(page, []);
  const dates = [...Array(25).fill("2024-03-10"), "2024-04-10", "2025-04-10"];
  await page.route("**/rest/v1/user_movie_watches?**", route => route.fulfill({json: dates.map((date, i) => ({
    id: "watch-" + i, user_id: "user-1", movie_id: String(i+1), watched_date: date,
    movie_metadata: {title: "Film " + i, posterPath: null, genreNames: ["Drama"]},
    created_at: date + "T12:00:00Z", updated_at: date + "T12:00:00Z", watch_type: "first_watch",
  }))}));
  await page.setViewportSize({width:320,height:844});
  await page.goto("/profile/movie_fan?tab=stats&view=journal&activityYear=2024");
  const journal = page.getByRole("region",{name:"Movie Journal"});
  const rows = journal.getByRole("article");
  await expect(rows).toHaveCount(24);
  await journal.getByRole("button",{name:"Show more movies"}).click();
  await expect(rows).toHaveCount(26);
  await page.goto("/profile/movie_fan?tab=stats&view=journal&activityYear=2024&journalMonth=4");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Film 25");
  await journal.getByRole("button",{name:/^Filters/}).click();
  const month = journal.getByLabel("Month", {exact:true});
  await expect(month).toHaveValue("04");
  await expect(month.locator("option")).toHaveCount(13);
  await month.selectOption("03");
  await expect(journal.getByText("25 movies")).toBeVisible();
  await month.selectOption("04");
  await journal.getByLabel("Year",{exact:true}).selectOption("");
  await expect(rows).toHaveCount(2);
  await journal.getByLabel("Year",{exact:true}).selectOption("2025");
  await expect(rows).toContainText("Film 26");
  await page.reload();
  await expect(rows).toContainText("Film 26");
  await journal.getByText("Clear Filters").click();
  await expect(journal.getByText("27 movies")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("selected month limits the ratings list across year changes", async ({page}) => {
  await mockPopFile(page, [
    rating("1",{updated:"2024-12-15T12:00:00Z"}),
    rating("3",{updated:"2024-05-15T12:00:00Z"}),
    rating("2",{updated:"2025-01-15T12:00:00Z"}),
  ]);
  await page.goto("/profile/movie_fan?tab=stats&month=2024-12");
  const card = page.getByRole("region",{name:"Your Month in Movies"});
  const list = card.locator("details");
  await list.locator("summary").click();
  await expect(list.getByRole("link")).toHaveText(["Movie 1"+"80%"]);
  const month = card.getByLabel("Ratings month");
  await month.selectOption("5");
  await expect(list).toHaveCount(1);
  await expect(list.locator("summary")).toContainText("May 2024");
  await list.locator("summary").click();
  await expect(list.getByRole("link")).toHaveText(["Movie 380%"]);
  await month.selectOption({label:"All months"});
  await expect(list).toHaveCount(1);
  await list.locator("summary").click();
  await expect(list.getByRole("link")).toHaveText(["Movie 180%", "Movie 380%"]);
  await month.selectOption("12");
  await expect(list).toHaveCount(1);
  await card.getByLabel("Ratings year").selectOption("2025");
  await expect(list).toHaveCount(0);
  await card.getByLabel("Ratings month").selectOption("1");
  await list.locator("summary").click();
  await expect(list.getByRole("link")).toHaveText(["Movie 2"+"80%"]);
  await expect(page).toHaveURL(/month=2025-01/);
});

test("monthly card wraps its linked poster and title on desktop and mobile", async ({ page }) => {
  const title = "A very long movie title " + "Unbroken".repeat(12);
  await mockPopFile(page, [{ ...rating("155", { updated: new Date().toISOString() }), movieTitle: title, created_at: new Date().toISOString() }]);
  const today = new Date();
  const watchedDate = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), "01"].join("-");
  await page.route("**/rest/v1/user_movie_watches?**", route => route.fulfill({ json: [{
    id: "watch-1", user_id: "user-1", movie_id: "155", watched_date: watchedDate, runtime_minutes: 122,
    movie_metadata: { title, posterPath: null, genreNames: ["Horror"] },
    created_at: today.toISOString(), updated_at: today.toISOString(), watch_type: "first_watch",
  }] }));
  await page.goto("/profile/movie_fan#movie-dna");
  for (const name of ["Your Movie Journey", "Achievements"]) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  const card = page.getByRole("region", { name: "Your Month in Movies" });
  await expect(card.getByText("Horror · 1 movie watched")).toBeVisible();
  await expect(card.locator("dt")).toHaveText(["Unique films","Viewings","Watch time","Avg. score"]);
  await expect(card.locator("dd")).toHaveText(["1","1","2h 2m","80%"]);
  await expect(card.getByText("Highest-rated genre")).toBeVisible();
  await expect(card.getByText(/Viewings use recorded/)).toHaveCount(0);
  const link = card.getByRole("link", { name: new RegExp(title) });
  await expect(link).toHaveAttribute("href", /-155$/);
  for (const width of [1280, 320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const journal = page.getByRole("region", { name: "Movie Journal" });
    await expect(journal).toHaveCount(0);
    const movie = await card.getByRole("heading",{name:"Top Movie",exact:true}).boundingBox();
    const genre = await card.getByText("Most Watched Genre").boundingBox();
    expect(width < 640 ? genre!.y > movie!.y : genre!.y === movie!.y).toBeTruthy();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await link.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  const trigger = page.getByLabel("Share profile and recaps");
  await trigger.click();
  await expect(page.getByRole("button",{name:"Share Monthly Recap"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Share Yearly Recap"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(card.getByText(/Download portrait|Download Story|Include my top movie/i)).toHaveCount(0);
  const summary = card.locator("summary").filter({hasText:"Explore monthly ratings"});
  await summary.click();
  await expect(card.locator("details a").filter({hasText:title})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await summary.press("Enter");
  const menu = page.getByRole("navigation",{name:"PopFile sections"});
  const journalButton = menu.getByRole("button",{name:"Movie Journal"});
  await expect(menu.getByRole("button")).toHaveText(["Stats","Movie Journal"]);
  await expect(page.getByRole("navigation",{name:"Stats views"})).toHaveCount(0);
  await page.setViewportSize({width:1304,height:900});
  const stats = menu.getByRole("button",{name:"Stats",exact:true});
  expect((await journalButton.boundingBox())!.y).toBeGreaterThan((await stats.boundingBox())!.y);
  await journalButton.click();
  await expect(journalButton).toHaveAttribute("aria-current","page");
  await expect(page.getByRole("region",{name:"Movie Journal"}).getByText(title,{exact:true})).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading",{name:"Movie Journal"})).toBeVisible();
  await stats.click();
  await expect(stats).toHaveAttribute("aria-current","page");
  await expect(card).toBeVisible();
  await link.locator("img").click();
  await expect(page).toHaveURL(/-155$/);
});

test("shows the zero and progress unlock states", async ({ page }) => {
  await mockPopFile(page, []);
  await page.goto("/profile/movie_fan#movie-dna");
  await expect(page.getByRole("region", { name: "Your Month in Movies" }).getByRole("link", { name: "Rate a movie" })).toHaveCount(0);
  await expect(page.getByText("No movies rated yet this month.")).toBeVisible();
  await expect(page.getByText("Your Movie DNA is still forming.")).toBeVisible();

  await page.unrouteAll({ behavior: "wait" });
  await mockPopFile(page, browserRatings.slice(0, 3));
  await page.reload();
  await expect(page.getByText("Your Movie DNA is still forming.")).toBeVisible();
  await expect(page.getByText("3 movies fully rated · 5 to unlock")).toBeVisible();

  await page.unrouteAll({ behavior: "wait" });
  await mockPopFile(page, actionSpotlightRatings().slice(0, 5));
  await page.reload();
  await expect(page.getByText("Explore Your Full Movie DNA")).toBeVisible();
  await expect(page.getByText("Movie DNA spotlight", { exact: true })).toHaveCount(0);
});

test("compact profile navigation, owner menus and shared year", async ({page}) => {
  await mockPopFile(page, browserRatings);
  await page.route("**/rest/v1/user_movie_watches?**", route => route.fulfill({json: browserRatings.map((movie,i) => ({
    id: "entry-" + i, user_id: "user-1", movie_id: movie.movieId, watched_date: i < 4 ? "2026-01-05" : "2026-02-12",
    runtime_minutes: 107, movie_metadata: {title: movie.movieTitle, genreNames: ["Horror"]},
    created_at: movie.created_at, updated_at: movie.created_at, watch_type:"first_watch"
  }))}));
  await page.goto("/profile/movie_fan?tab=stats&month=2026-01");
  const menu = page.getByRole("navigation",{name:"PopFile sections"});
  const dna = page.locator("#movie-dna");
  await expect(dna).toBeVisible();
  const lifetime = await dna.innerText();
  for (const width of [320,390,768,1024,1440]) {
    await page.setViewportSize({width,height:920});
    await expect(menu.getByRole("button")).toHaveText(["Stats","Movie Journal"]);
    expect(await menu.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.getByText("Monthly Watch Activity")).toBeVisible();
    await checkAchievementLayout(page, width);
    if (width === 320 || width === 1440) {
      await page.getByLabel("Share profile and recaps").click();
      await expect(page.getByRole("button",{name:"Share Yearly Recap"})).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({path:"artifacts/stats-share-"+width+".png"});
      await page.keyboard.press("Escape");
    }
    await page.screenshot({path:"artifacts/stats-review-"+width+".png",fullPage:true});
  }
  await page.getByLabel("More profile options").click();
  await expect(page.getByRole("link",{name:"Movie settings"})).toHaveAttribute("href","/profile/edit#movie-settings");
  await page.keyboard.press("Escape");
  await page.getByLabel("Ratings year").selectOption("2025");
  await expect(page.locator("#annual-activity-heading")).toContainText("2025");
  expect(await dna.innerText()).toBe(lifetime);
  await expect(page.getByText("Monthly Watch Activity")).toHaveCount(0);
  await menu.getByText("Movie Journal").click();
  await page.getByLabel("Activity",{exact:true}).selectOption("reviewed");
  await expect(page).toHaveURL(/activity=reviewed/);
  await expect(page.getByLabel("Activity",{exact:true})).toHaveValue("reviewed");
  await page.reload();
  await expect(page.getByLabel("Activity",{exact:true})).toHaveValue("reviewed");
  await expect(page.getByText("No movies match these filters.")).toBeVisible();
  await menu.getByText("Stats").click();
  await page.getByRole("heading",{name:"Achievements",exact:true}).locator("..").getByText("View all").click();
  await expect(page.getByRole("heading",{name:"All Achievements"})).toBeVisible();
});

test("Stats labels the overview and rating streaks", async ({ page }) => {
  const proRatings = Array.from({ length: 100 }, (_, index) => {
    const source = browserRatings[index % browserRatings.length];
    return {
      ...source,
      id: `pro-rating-${index + 1}`,
      movieId: `pro-movie-${index + 1}`,
      movieTitle: `Pro Movie ${index + 1}`,
    };
  });
  await mockPopFile(page, proRatings);
  await page.goto("/profile/movie_fan");

  await expect(page.getByText(/^Longest streak · \d+ days?$/)).toBeVisible();
  await expect(page.getByText("Current Streak", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Stats", exact: true })).toBeVisible();
  const journey = page.getByRole("heading", { name: "Your Movie Journey", exact: true }).locator("xpath=ancestor::section[1]");
  await expect(journey).toBeVisible();
  await expect(journey.getByText("PopScore Pro", { exact: true })).toBeVisible();
  await expect(journey.getByRole("progressbar", { name: "PopScore level progress" })).toBeVisible();
  await expect(journey.getByText("Movies Rated", { exact: true })).toBeVisible();
  const navigationLabels = await page
    .getByRole("navigation", { name: "PopFile sections" })
    .locator("button, a")
    .allTextContents();
  expect(navigationLabels.map((label) => label.trim())).toEqual([
    "Stats",
    "Movie Journal",
  ]);

});

test("legacy ratings route, sorting, actions and genre filters", async ({page}) => {
  await mockPopFile(page,browserRatings);
  await page.goto("/profile/movie_fan?tab=ratings");
  const journal = page.getByRole("region",{name:"Movie Journal"});
  await expect(journal.getByLabel("Activity",{exact:true})).toHaveValue("rated");
  await expect(journal.getByLabel("Sort",{exact:true})).toHaveValue("rated");
  await expect(page.locator("#movie-dna")).toHaveCount(0);
  await journal.getByRole("button",{name:"All Genres"}).click();
  await journal.getByRole("button",{name:"Horror",exact:true}).click();
  await journal.getByLabel("Sort",{exact:true}).selectOption("highest");
  const rows = journal.getByRole("article");
  await journal.getByLabel("Month",{exact:true}).selectOption("02");
  await expect(rows).toHaveCount(0);
  await journal.getByLabel("Month",{exact:true}).selectOption("01");
  await expect(rows.first()).toContainText("94%");
  await rows.first().locator("summary").first().click();
  await expect(rows.first().getByRole("button",{name:"Share My Rating"})).toBeVisible();
  await expect(rows.first().getByRole("link",{name:"Edit rating"})).toHaveAttribute("href",/movie=1/);
  await expect(rows.first().getByRole("button",{name:"Add review"})).toBeVisible();
  await rows.first().locator("summary").first().click();
  await journal.getByLabel("Sort",{exact:true}).selectOption("lowest");
  await expect(rows.last()).toContainText("94%");
});

test("journal keeps review edits and rewatch writes separate", async ({page}) => {
  const options = {review:"Original"};
  await mockPopFile(page,[rating("1")],options);
  const writes: string[] = [];
  const watches: Record<string,unknown>[] = [{movie_id:"1",id:"w1",watched_date:"2024-03-20",watch_type:"first_watch",created_at:"2024-03-20",user_id:"user-1"}];
  await page.route("**/rest/v1/movie_ratings?**", async route => {
    const req = route.request();
    if(req.method()==="GET") return route.fallback();
    writes.push(req.method());
    expect(req.postDataJSON()).toEqual({review_comment:"Updated review"});
    expect(new URL(req.url()).searchParams.get("user_id")).toBe("eq.user-1");
    options.review = req.postDataJSON().review_comment;
    await route.fulfill({json:[{id:"rating-1"}]});
  });
  await page.route("**/rest/v1/user_movie_watches?**", async route => {
    const req = route.request();
    if(req.method()==="GET") return route.fulfill({json:watches});
    writes.push(req.method());
    const watch = req.postDataJSON();
    expect(watch.watch_type).toBe("rewatch");
    watches.push(watch);
    await route.fulfill({json:[watch]});
  });
  await page.goto("/profile/movie_fan?tab=journal");
  const row = page.getByRole("article");
  await row.getByLabel("Actions for Movie 1").click();
  const items = row.locator('details[name="journal-actions"] > div :is(a,button):visible');
  await expect(items).toHaveCount(5);
  const styles = await items.evaluateAll(elements => elements.map(el => {
    const style = getComputedStyle(el);
    return [style.font, style.fontSize, style.fontWeight, style.lineHeight, style.paddingLeft, style.color, style.height, style.width, style.textDecorationLine].join("|");
  }));
  expect(new Set(styles).size).toBe(1);
  await page.screenshot({path:"artifacts/journal-actions.png"});
  await row.getByRole("button",{name:"Edit review"}).click();
  await page.getByLabel("Review",{exact:true}).fill("Updated review");
  await page.getByRole("button",{name:"Save review"}).click();
  await expect(row.getByText("Updated review",{exact:true})).toBeVisible();
  expect(writes).toEqual(["PATCH"]);
  await row.getByRole("button",{name:"Log rewatch"}).click();
  await page.getByRole("button",{name:"Save viewing"}).click();
  await expect(row.getByText("Viewing history (2)")).toBeVisible();
  await expect(row).toHaveCount(1);
  await expect(row.getByText("80%",{exact:true})).toBeVisible();
  expect(writes).toEqual(["PATCH","POST"]);
});

test("journal combines dated watches, rewatches, undated entries and reviews", async ({page})=>{
  await mockPopFile(page,[{...rating("1",{updated:"2024-01-15T12:00:00Z",genre:"comedy"}),genreNames:["Comedy","Romance"],releaseDate:"2000-01-01"},rating("2",{updated:"2023-05-01T12:00:00Z"})],{review:"Great ending"});
  await page.route("**/rest/v1/user_movie_watches?**",route=>route.fulfill({json:["2023-03-01","2025-01-02",null].map((date,i)=>({
    movie_id:i===2?"3":"1", id:"w"+i,user_id:"user-1",watch_type:i===1?"rewatch":"first_watch",
    watched_date:date,created_at:"2025-03-02T00:00:00Z",movie_metadata:{title:"Undated",genreNames:["Drama"]}
  }))}));
  await page.goto("/profile/movie_fan?tab=journal");
  const journal = page.getByRole("region",{name:"Movie Journal"});
  const rows = journal.getByRole("article");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("1 rewatch");
  await expect(rows.last()).toContainText("Watch date unknown");
  await rows.first().getByText("Viewing history (2)").click();
  await expect(rows.first().getByRole("button",{name:"Edit date"})).toHaveCount(2);
  await rows.first().getByText("Viewing history (2)").click();
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    await expect(journal.getByRole("button",{name:"All Genres"})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:"artifacts/movie-journal-"+width+".png",fullPage:true});
  }
  await journal.getByLabel("Activity",{exact:true}).selectOption("rewatched");
  await expect(journal.getByLabel("Activity",{exact:true})).toHaveValue("rewatched");
  await journal.getByLabel("Year",{exact:true}).selectOption("2023");
  await expect(rows).toHaveCount(0);
  await journal.getByLabel("Year",{exact:true}).selectOption("2025");
  await expect(rows).toHaveCount(1);
  await journal.getByRole("button",{name:"All Genres"}).click();
  await journal.getByRole("button",{name:"Rom-Com",exact:true}).click();
  await expect(rows).toHaveCount(1);
  await journal.getByLabel("Activity",{exact:true}).selectOption("reviewed");
  await expect(rows).toHaveCount(0);
  await journal.getByLabel("Year",{exact:true}).selectOption("2024");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Great ending");
  await journal.getByLabel("Month",{exact:true}).selectOption("02");
  await expect(rows).toHaveCount(0);
  await journal.getByLabel("Month",{exact:true}).selectOption("01");
  await expect(rows).toHaveCount(1);
  await journal.getByRole("button",{name:"Clear Filters"}).click();
  await expect(rows).toHaveCount(3);
});

test("PopFile section buttons return the page to the top", async ({ page }) => {
  await mockPopFile(page, browserRatings);
  await page.setViewportSize({ height: 420, width: 1280 });
  await page.goto("/profile/movie_fan");

  for (const tabName of ["Movie Journal", "Stats", "Movie Journal"]) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page
      .getByRole("navigation", { name: "PopFile sections" })
      .getByRole("button", { name: tabName, exact: true })
      .click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  }
});

test("mobile follow status does not show Follow while an existing relationship loads", async ({
  page,
}) => {
  await page.setViewportSize({ height: 844, width: 390 });
  await mockPopFile(page, browserRatings, {
    followDelayMs: 500,
    isFollowing: true,
    profileUserId: "user-2",
  });
  await page.goto("/profile/movie_fan");

  await expect(page.getByRole("button", { name: "Checking..." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Following" })).toBeVisible();
  await expect(
    page.getByRole("button", { exact: true, name: "Follow" })
  ).toHaveCount(0);
});

test("renders the full Movie DNA, links, filters, and share/download controls", async ({
  page,
}) => {
  const currentRatings = [...browserRatings];
  await mockPopFile(page, currentRatings, {
    topMoviesMissingPosterPaths: true,
  });
  await page.goto("/profile/movie_fan#movie-dna");
  await expect(page.getByRole("heading", { name: "Your Movie DNA", exact: true })).toBeVisible();
  await expect(page.getByText(/^Early patterns ·/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Most Rated Genres" })).toBeVisible();
  await page
    .locator("#movie-dna summary")
    .filter({ hasText: "Explore your full Movie DNA" })
    .click();
  await expect(page.getByRole("heading", { name: "How You Rate Movies" })).toBeVisible();

  const ratingBreakdown = page
    .getByRole("heading", { name: "How You Rate Movies" })
    .locator("../..");
  await page
    .getByRole("combobox", {
      name: "Filter How You Rate Movies by genre",
    })
    .selectOption("horror");
  await expect(ratingBreakdown.getByRole("meter")).toHaveCount(5);
  await expect(page.getByText("Scare Factor", { exact: true })).toBeVisible();
  await expect(page.getByText("Originality", { exact: true })).toBeVisible();
  await expect(page.getByText("Based on your answers for 3 fully rated Horror movies.")).toBeVisible();

  await page.getByRole("button", { name: "Show 3 rated Horror movies" }).click();
  const genreDialog = page.getByRole("dialog", { name: "Horror Movies" });
  await expect(genreDialog).toBeVisible();
  await expect(genreDialog.getByRole("link")).toHaveCount(3);
  await expect(genreDialog.getByText("Movie 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close Horror movies" }).click();
  await expect(genreDialog).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Show 3 rated Horror movies" }).click();
  await expect(genreDialog).toBeVisible();
  const mobileDialog = await genreDialog.locator("section").boundingBox();
  expect(mobileDialog).not.toBeNull();
  expect(mobileDialog!.width).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");
  await expect(genreDialog).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });

  const topFive = page
    .getByRole("heading", { name: "My Top 5 Movies", exact:true })
    .locator("xpath=ancestor::section[1]");
  await expect(topFive).toBeVisible();
  await expect(topFive.getByRole("link")).toHaveCount(3);
  await expect(topFive.getByText("Movie 1", { exact: true })).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: undefined,
    });
  });
  const posterRecoveryRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/movie-poster?")) {
      posterRecoveryRequests.push(request.url());
    }
  });
  const topFiveDownloadPromise = page.waitForEvent("download");
  await page.getByLabel("Share profile and recaps").click();
  await page.getByRole("button", { name: "Share Top 5 Movies" }).click();
  const topFiveDownload = await topFiveDownloadPromise;
  expect(topFiveDownload.suggestedFilename()).toBe(
    "movie-fan-top-5-movies.png"
  );
  mkdirSync(join(process.cwd(), "artifacts"), { recursive: true });
  await topFiveDownload.saveAs(
    join(process.cwd(), "artifacts", "top-5-movies-share.png")
  );
  await expect(
    page.getByText("Top 5 image downloaded and PopFile link copied.")
  ).toBeVisible();
  expect(posterRecoveryRequests).toHaveLength(3);

  await topFive.getByRole("button", { name: "Edit Top 5" }).click();
  const topFiveDialog = page.getByRole("dialog", { name: "Choose Your Top 5" });
  await expect(topFiveDialog).toBeVisible();
  await expect(topFiveDialog.getByRole("listitem")).toHaveCount(3);
  await topFiveDialog.getByLabel("Add a movie").fill("Catalog Favorite");
  await topFiveDialog.getByRole("button", { name: /Catalog Favorite/ }).click();
  await expect(topFiveDialog.getByRole("listitem")).toHaveCount(4);
  await topFiveDialog.getByRole("button", { name: "Move Catalog Favorite up" }).click();
  await topFiveDialog.getByRole("button", { name: "Save My Top 5" }).click();
  await expect(topFiveDialog).toHaveCount(0);
  await expect(topFive.getByText("Catalog Favorite", { exact: true })).toBeVisible();

  if (!(await page.getByRole("button",{name:"Share Movie DNA",exact:true}).isVisible())) await page.getByLabel("Share profile and recaps").click();
  await page.getByRole("button", { name: "Share Movie DNA", exact:true }).click();
  const shareDialog = page.getByRole("dialog", { name: "Share Movie DNA" });
  await expect(shareDialog).toBeVisible();
  await expect(shareDialog.getByText("Highest-Rated Genre", { exact: true })).toBeVisible();
  await expect(shareDialog.getByText("Most Rated Genres", { exact: true })).toBeVisible();
  await expect(shareDialog.getByText("You Love", { exact: true })).toBeVisible();
  await expect(shareDialog.getByText("Your Movie Personality", { exact: true })).toBeVisible();
  await expect(shareDialog.getByText("Average PopScore", { exact: true })).toBeVisible();
  await expect(shareDialog.getByText("My Top 5 Movies of All Time", { exact: true })).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Image" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("movie-fan-movie-dna.png");
  mkdirSync(join(process.cwd(), "artifacts"), { recursive: true });
  await download.saveAs(join(process.cwd(), "artifacts", "movie-dna-share.png"));
  await page.getByRole("button", { name: "Close share dialog" }).click();

  currentRatings.splice(4);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("popscore-ratings-updated"))
  );
  await expect(page.getByText("Your Movie DNA is still forming.")).toBeVisible();
  await expect(page.getByText("4 movies fully rated")).toBeVisible();
});

test("mobile Stats genre filter uses the PopScore filter colors", async ({
  page,
}) => {
  await page.setViewportSize({ height: 844, width: 390 });
  await mockPopFile(page, browserRatings);
  await page.goto("/profile/movie_fan");

  await page
    .locator("summary")
    .filter({ hasText: "Explore your full Movie DNA" })
    .click();

  const genreSummary = page.locator(
    'summary[aria-label="Filter How You Rate Movies by genre"]'
  );
  const genreMenu = genreSummary.locator("..");

  await expect(genreSummary).toBeVisible();
  await expect(genreSummary).toHaveClass(/bg-\[#020617\]/);
  await expect(genreSummary).toHaveClass(/border-yellow-400\/55/);
  await expect(genreSummary).toHaveClass(/text-yellow-300/);

  await genreSummary.click();
  await genreMenu.getByRole("button", { name: /Horror/ }).click();
  await expect(genreSummary).toContainText("Horror");
});

test("Movie DNA is responsive and produces desktop and mobile screenshots", async ({
  page,
}) => {
  mkdirSync(join(process.cwd(), "artifacts"), { recursive: true });
  const adventureRatings = browserRatings.map((rating) => ({
    ...rating,
    genre: "adventure",
  }));
  await mockPopFile(page, adventureRatings);

  await page.setViewportSize({ width: 1800, height: 1050 });
  await page.goto("/profile/movie_fan#movie-dna");
  const section = page.locator("#movie-dna");
  await expect(section).toBeVisible();
  const favoriteGenre = section.getByRole("definition").filter({ hasText: /^Adventure$/ });
  const getFavoriteGenreLineCount = () =>
    favoriteGenre.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length;
    });
  expect(await getFavoriteGenreLineCount()).toBe(1);
  await section.screenshot({ path: join(process.cwd(), "artifacts", "movie-dna-wide-desktop.png") });

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(favoriteGenre).toBeVisible();
  expect(await getFavoriteGenreLineCount()).toBe(1);
  await section.screenshot({ path: join(process.cwd(), "artifacts", "movie-dna-desktop.png") });
  await page.screenshot({ fullPage: true, path: join(process.cwd(), "artifacts", "popfile-overview-desktop.png") });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const titleBox = await page.getByRole("heading", { name: "Your Movie DNA", exact: true }).boundingBox();
  const shareBox = await page.getByLabel("Share profile and recaps").boundingBox();
  expect(titleBox).not.toBeNull();
  expect(shareBox).not.toBeNull();
  expect(shareBox!.y).toBeLessThan(titleBox!.y);
  await expect(section).toBeVisible();
  const mobileLayout = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    offenders: Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .map((element) => ({
        className: typeof element.className === "string" ? element.className : "",
        right: Math.round(element.getBoundingClientRect().right),
        tagName: element.tagName,
        width: Math.round(element.getBoundingClientRect().width),
      }))
      .filter((element) => element.right > document.documentElement.clientWidth + 1)
      .slice(0, 8),
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(mobileLayout, JSON.stringify(mobileLayout.offenders)).toMatchObject({
    clientWidth: mobileLayout.scrollWidth,
  });
  const collapsedDnaHeight = await section.evaluate((element) => element.getBoundingClientRect().height);
  await expect(section.getByRole("heading", { name: "How You Rate Movies" })).toBeHidden();
  await page.screenshot({ fullPage: true, path: join(process.cwd(), "artifacts", "popfile-overview-mobile.png") });
  await page
    .locator("#movie-dna summary")
    .filter({ hasText: "Explore your full Movie DNA" })
    .click();
  await expect(page.getByRole("heading", { name: "How You Rate Movies" })).toBeVisible();
  const expandedDnaHeight = await section.evaluate((element) => element.getBoundingClientRect().height);
  expect(expandedDnaHeight).toBeGreaterThan(collapsedDnaHeight);
  await section.screenshot({ path: join(process.cwd(), "artifacts", "movie-dna-mobile.png") });
});

});


test("distinctive DNA persists only its owner's history and keeps sharing consistent", async ({ page }) => {
  const history = Array.from({ length: 40 }, (_, i) => rating(String(i + 1), {
    genre: i < 12 || i >= 32 ? "horror" : i < 22 ? "comedy" : "drama",
    popscore: i < 32 ? 75 : 96, story: i < 32 ? 4.7 : 4.8, acting: 4, rewatch: i < 32 ? 2 : 5,
    updated: new Date(Date.UTC(2025, 0, i + 1)).toISOString(),
  }));
  await mockPopFile(page, history);
  const writes: Record<string, unknown>[] = [];
  let saved: Record<string, unknown> | null = null;
  await page.route("**/rest/v1/movie_dna_snapshots**", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: saved ? [saved] : [] });
    saved = route.request().postDataJSON();
    writes.push(saved!);
    return route.fulfill({ status: 204, body: "" });
  });
  await page.goto("/profile/movie_fan#movie-dna");
  const section = page.locator("#movie-dna");
  await expect(section.getByRole("heading", { name: "Your Movie DNA", exact: true })).toBeVisible();
  await expect(section.getByText("Highest-Rated Genre", { exact: true })).toBeVisible();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ user_id: "user-1", personality: "The Comfort Watcher", rating_count: 40, algorithm_version: 3 });
  expect(writes[0].input_fingerprint).toMatch(/^[a-f0-9]{64}$/);
  await page.reload();
  await expect(section.getByRole("heading", { name: "Your Movie DNA", exact: true })).toBeVisible();
  await expect.poll(() => writes.length).toBe(1);
  if (!(await page.getByRole("button",{name:"Share Movie DNA",exact:true}).isVisible())) await page.getByLabel("Share profile and recaps").click();
  await page.getByRole("button", { name: "Share Movie DNA", exact:true }).click();
  const share = page.getByRole("dialog", { name: "Share Movie DNA" });
  await expect(share.getByText("The Comfort Watcher", { exact: true })).toBeVisible();
  await expect(share.getByText("Horror", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close share dialog" }).click();
  mkdirSync(join(process.cwd(), "artifacts"), { recursive: true });
  await section.screenshot({ path: join(process.cwd(), "artifacts", "movie-dna-redesign-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await section.screenshot({ path: join(process.cwd(), "artifacts", "movie-dna-redesign-mobile.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const pageErrors: string[] = [], historyWarnings: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => { if (message.text().includes("Movie DNA history could not be saved")) historyWarnings.push(message.text()); });
  await page.route("**/rest/v1/movie_dna_snapshots**", route => route.fulfill({ status: 503, json: { message: "History temporarily unavailable" } }));
  await page.reload();
  await expect(section.getByRole("heading", { name: "Your Movie DNA", exact: true })).toBeVisible();
  await expect.poll(() => historyWarnings.length).toBeGreaterThan(0);
  expect(pageErrors).toEqual([]);
});

test("profile activity omits retired reaction-only rows and keeps zero PopScores", async ({ page }) => {
  await mockPopFile(page, [
    { ...rating("1"), movieTitle: "Completed zero rating", popscore: 0 },
    { ...rating("2"), movieTitle: "Retired reaction placeholder", ratings: {}, weights: [] },
  ]);
  await page.goto("/profile/movie_fan?tab=activity");
  await expect(page.getByRole("heading", { name: "Recent Activity" })).toBeVisible();
  const activity = page.locator("section").filter({ has: page.getByRole("heading", { name: "Recent Activity" }) }).last();
  await expect(activity.getByText("Rated Completed zero rating")).toBeVisible();
  await expect(activity.getByText("0%", { exact: true })).toBeVisible();
  await expect(activity.getByText("Retired reaction placeholder")).toHaveCount(0);
  await expect(page.getByText("First Reaction", { exact: true })).toHaveCount(0);
});

for (const width of [320, 390, 768, 1280]) {
  test(`other profiles cannot share personal stats at ${width}px`, async ({ page }) => {
    const snapshotRequests: string[] = [];
    page.on("request", request => { if (request.url().includes("/movie_dna_snapshots")) snapshotRequests.push(request.url()); });
    await page.setViewportSize({ width, height: 900 });
    await mockPopFile(page, browserRatings, { profileUserId: "user-2" });
    await page.goto("/profile/movie_fan");
    await expect(page.getByRole("button", { exact: true, name: "Follow" })).toBeVisible();
    await expect(page.locator("#movie-dna")).toBeVisible();
    await checkAchievementLayout(page, width);
    const movieLink = page.locator("#top-five-movies a").first();
    const movieUrl = new URL((await movieLink.getAttribute("href"))!, "http://localhost");
    expect(movieUrl.searchParams.get("returnTo")).toBe("/profile/movie_fan?tab=stats#top-five-movies");
    await expect(page.getByLabel("More profile options")).toHaveCount(0);
    await page.getByLabel("Share profile and recaps").click();
    await expect(page.getByRole("button",{name:/Share (Monthly|Yearly) Recap/})).toHaveCount(0);
    const personalShare = page.getByRole("button", { name: /share.*(?:movie dna|top 5|activity|rating)/i });
    await expect(page.getByRole("button", { name: "Share PopFile" })).toBeVisible();
    await expect(personalShare).toHaveCount(0);
    await page.getByRole("button", { exact: true, name: "Movie Journal" }).click();
    await expect(page.getByRole("region",{name:"Movie Journal"})).toBeVisible();
    await expect(page.locator("article summary[aria-label]")).toHaveCount(0);
    await expect(personalShare).toHaveCount(0);
    expect(snapshotRequests).toEqual([]);
  });
}

test("cinematic rating shares preserve actual scores, tiers, metadata and story files", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [score, label] of [[0, "Burnt"], [40, "Salty"], [60, "Fresh"], [84, "Buttery"], [100, "Extra Buttery"]] as const) {
    await page.unrouteAll({ behavior: "wait" });
    await mockPopFile(page, [{ ...rating("1"), popscore: score, movieTitle: score === 100 ? "A Very Long Movie Title That Must Wrap Gracefully Without Overlapping the Poster or the Score" : "12 Angry Men", genreNames: ["Drama"], releaseDate: "1957-04-10" }]);
    await page.goto("/profile/movie_fan?tab=ratings");
    await page.locator("article summary").first().click();
    await page.getByRole("button", { name: "Share My Rating" }).click();
    const dialog = page.getByRole("dialog");
    const canvas = dialog.locator("canvas");
    await expect(canvas).toBeVisible();
    await expect.poll(() => canvas.evaluate((node: HTMLCanvasElement) => node.getContext("2d")!.getImageData(0, 0, 1, 1).data[3])).toBe(255);
    await expect(dialog.getByText(new RegExp(`${score} ${label} on PopScore`))).toBeVisible();
    mkdirSync(join(process.cwd(), "artifacts"), { recursive: true });
    await canvas.screenshot({ path: join(process.cwd(), "artifacts", `rating-share-${score}.png`) });
    await page.evaluate(() => {
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
      Object.defineProperty(navigator, "share", { configurable: true, value: async ({ files }: { files: File[] }) => {
        const bitmap = await createImageBitmap(files[0]);
        (window as unknown as { sharedImage: unknown }).sharedImage = { width: bitmap.width, height: bitmap.height, type: files[0].type };
        bitmap.close();
      }});
    });
    await dialog.getByRole("button", { exact: true, name: "Share" }).click();
    await expect(dialog.getByText("Story image ready to post.")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { sharedImage: unknown }).sharedImage)).toEqual({ width: 1080, height: 1920, type: "image/png" });
    await dialog.getByRole("button", { name: "Close share dialog" }).click();
  }
});

async function checkAchievementLayout(page: Page, width: number) {
  const preview = page.getByRole("region", { name: "Achievements", exact: true });
  await expect(preview).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Recent Activity" })).toHaveCount(0);
  const badges = preview.locator("details");
  await expect(badges).toHaveCount(4);
  const positions = await badges.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().y));
  expect(new Set(positions).size).toBe(width >= 640 && width < 1024 ? 1 : 2);
  const bounds = (await preview.boundingBox())!;
  const dna = (await page.locator("#movie-dna").boundingBox())!;
  if (width >= 1024) {
    const menu = (await page.getByRole("navigation",{name:"PopFile sections"}).boundingBox())!;
    expect(bounds.y).toBeGreaterThan(menu.y + menu.height);
    expect(bounds.x + bounds.width).toBeLessThan(dna.x);
    expect(dna.width).toBeGreaterThan(width * 0.6);
    const poster = page.locator("#top-five-movies li a img").first();
    const box = (await poster.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(180);
    expect(box.height / box.width).toBeCloseTo(1.5, 1);
  } else {
    expect(bounds.y).toBeGreaterThanOrEqual(dna.y + dna.height);
  }
  await expect(preview.getByRole("progressbar")).toBeVisible();
  await badges.first().locator("summary").click();
  await expect(badges.first().locator(":scope > p")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await badges.first().locator("summary").click();
  await page.mouse.move(0,0);
}
