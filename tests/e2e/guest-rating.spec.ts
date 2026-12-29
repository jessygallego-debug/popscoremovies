import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { calculateRatingScore, parseRatingDraft, ratingQuestionVersion, safeReturnPath } from "../../lib/rating-draft";
import { GENRE_RATING_CONFIGS } from "../../lib/genre-rating-config";

test("draft validation checks identity, expiry, genre, version and answers", () => {
  const now = 10_000;
  const draft = {
    id: "00000000-0000-4000-8000-000000000001", movieId: "155", owner: "member",
    genre: "action", version: ratingQuestionVersion("action"), expiresAt: now + 100,
    answers: { story: 4 }, preview: false, returnTo: "/?query=batman",
  };
  const read = (value: unknown, owner = "member") =>
    parseRatingDraft(JSON.stringify(value), "155", owner, ["action"], "/?query=batman", now);
  expect(read(draft)).toEqual(draft);
  expect(read(draft, "another")).toBeNull();
  for (const patch of [{ movieId: "156" }, { expiresAt: now }, { genre: "horror" },
    { version: "previous" }, { answers: { story: 6 } }, { answers: { story: 2.5 } },
    { preview: true }, { returnTo: "/other" }]) {
    expect(read({ ...draft, ...patch })).toBeNull();
  }
  expect(safeReturnPath("/?query=The+Dark+Knight#results")).toBe("/?query=The+Dark+Knight#results");
  for (const path of ["https://external.test", "//external.test", "/\\external.test", "/.//external.test"]) {
    expect(safeReturnPath(path)).toBe("/");
  }
});

test("preview uses the production scoring scale and requires all answers", () => {
  for (const [genre, count, expected] of [["documentary", 4, 25], ["action", 5, 40]] as const) {
    const keys = GENRE_RATING_CONFIGS[genre].questions.map(question => question.key);
    expect(keys).toHaveLength(count);
    expect(calculateRatingScore(genre, Object.fromEntries(keys.map(key => [key, 2])))).toBe(expected);
    expect(calculateRatingScore(genre, Object.fromEntries(keys.slice(1).map(key => [key, 2])))).toBeNull();
  }
});

async function mockAccount(context: BrowserContext, initialProfile = true) {
  let hasProfile = initialProfile;
  const state = { rating: null as Record<string, unknown> | null, ratingWrites: 0, watchWrites: 0, watchlistDeletes: 0, failSave: false, redirect: "" };
  await context.route("**/api/ratings", async route => {
    state.ratingWrites++;
    const response = await route.fetch(state.failSave ? {
      headers: { ...route.request().headers(), authorization: "Bearer fail-save-token" },
    } : {});
    if (response.ok()) {
      const result = await response.json();
      state.rating = result.rating;
      if (result.watch) state.watchWrites++;
    }
    await route.fulfill({ response });
  });
  await context.route("https://rating-fixture.invalid/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const memberId = request.headers().authorization === "Bearer other-token" ? "other-member" : "member";
    const profile = { user_id: memberId, username: "moviefan", favorite_genre: "action" };
    const ok = (json: unknown, status = 200) => route.fulfill({ json, status });
    if (path === "/auth/v1/signup") {
      state.redirect = url.searchParams.get("redirect_to") ?? "";
      return ok({ id: memberId });
    }
    if (path === "/auth/v1/token") {
      return ok({ access_token: "fixture-token", expires_in: 3600 });
    }
    if (path === "/auth/v1/user") return ok({ id: memberId });
    if (path === "/rest/v1/watchlist" && method === "DELETE") state.watchlistDeletes++;
    if (path === "/rest/v1/profiles") {
      if (method === "POST") hasProfile = true;
      return ok(hasProfile ? [profile] : []);
    }
    return ok([]);
  });
  return state;
}

async function chooseAnswers(page: Page, count = 5) {
  const answers = page.getByRole("button", { name: /: 2 Salty$/ });
  await expect(answers).toHaveCount(count);
  await expect(answers.first()).toBeEnabled();
  await expect(page.getByRole("button", { name: "See my score" })).toBeDisabled();
  for (const answer of await answers.all()) await answer.press("Space");
  await page.getByRole("button", { name: "See my score" }).press("Enter");
}

test.describe("guest rating with isolated movie and account fixtures", () => {
  test.skip(!process.env.PLAYWRIGHT_GUEST_RATING_FIXTURE, "Requires the guest-rating fixture server");

  test("server rejects unsigned, cross-account and stale questionnaire saves", async ({ request }) => {
    const payload = {
      movieId: "155", expectedUserId: "other-member", genre: "action",
      answers: { story: 4 }, version: "stale", reviewComment: "",
    };
    const send = (data: typeof payload, token?: string) => request.post("/api/ratings", {
      data, headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    expect((await send(payload)).status()).toBe(401);
    expect((await send(payload, "fixture-token")).status()).toBe(401);
    expect((await send({ ...payload, expectedUserId: "member" }, "fixture-token")).status()).toBe(409);
  });

  test("homepage preview, refresh, sign-in, failed save, retry and member edit", async ({ page, context }) => {
    const state = await mockAccount(context);
    await page.goto("/");
    await page.getByRole("button", { name: "Rate a movie you know" }).click();
    await expect(page.getByRole("textbox", { name: "Search movies and collections" })).toBeFocused();
    await page.getByRole("link", { name: /^(Rate Movie|Be the first to rate): The Dark Knight$/ }).and(page.locator('a[href^="/rate?movie=155&"]')).click();
    await expect(page).toHaveURL(/\/rate\?movie=155/);
    await expect(page.getByRole("main").getByText("The Dark Knight", { exact: true })).toBeVisible();
    await chooseAnswers(page);
    await expect(page.getByRole("heading", { name: "40%" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "40%" })).toBeVisible();
    expect(state.ratingWrites).toBe(0);
    await page.getByRole("button", { name: "Save my score" }).click();
    await expect(page).toHaveURL(/\/profile\/edit/);
    await expect(page.getByPlaceholder("you@example.com")).toBeEnabled();
    await page.getByPlaceholder("you@example.com").fill("fixture@example.test");
    await page.getByPlaceholder("Password", { exact: true }).fill("test-password");
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(page.getByRole("heading", { name: "40%" })).toBeVisible();
    expect(state.ratingWrites).toBe(0);
    await expect(page.getByText(/saving removes it/)).toBeVisible();
    state.failSave = true;
    await page.getByRole("button", { name: "Save my score" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Could not save your rating" })).toBeVisible();
    expect(state.watchlistDeletes).toBe(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: "40%" })).toBeVisible();
    state.failSave = false;
    await page.getByRole("button",{name:"Add an optional review"}).click();
    await page.getByLabel("Movie review",{exact:true}).fill("The hidden ending");
    await page.getByRole("checkbox",{name:"This review contains spoilers"}).check();
    await page.getByRole("button", { name: "Save my score" }).evaluate(button => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    await expect(page.getByText("Rating saved", { exact: true })).toBeVisible();
    await expect(page.getByText("It’s now off your Watchlist.")).toBeVisible();
    expect(state.watchlistDeletes).toBe(1);
    expect(state.ratingWrites).toBe(2);
    expect(state.watchWrites).toBe(1);
    expect(state.rating?.popscore).toBe(40);
    expect(state.rating?.reviewComment).toBe("[Spoiler] The hidden ending");
    await page.getByRole("link", { name: "Done" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/rate?movie=155");
    await chooseAnswers(page);
    await page.getByRole("button", { name: "Save my score" }).click();
    await expect(page.getByText("Rating updated", { exact: true })).toBeVisible();
    expect(state.ratingWrites).toBe(3);
    expect(state.watchWrites).toBe(1);
  });

  test("signup callback in a new tab, profile setup and account switch", async ({ page, context, browser, baseURL }) => {
    const state = await mockAccount(context, false);
    await page.goto("/rate?movie=2&from=home&returnTo=%2F%3Fquery%3Ddocumentary");
    await chooseAnswers(page, 4);
    await expect(page.getByRole("heading", { name: "25%" })).toBeVisible();
    await page.getByRole("button", { name: "Save my score" }).click();
    await page.getByRole("link", { name: "Back to your rating" }).click();
    await expect(page.getByRole("heading", { name: "25%" })).toBeVisible();
    await page.getByRole("button", { name: "Save my score" }).click();
    await page.getByRole("link", { name: "Join Free" }).last().click();
    await expect(page.getByRole("heading", { name: "Create Your PopFile" })).toBeVisible();
    await page.getByPlaceholder("you@example.com").fill("fixture@example.test");
    await page.getByPlaceholder("Password", { exact: true }).fill("test-password");
    await expect(page.getByRole("button", { name: "Create Account", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await page.getByLabel("Password", { exact: true }).press("Enter");
    await expect(page.getByText(/Check your email to confirm/)).toBeVisible();
    const callback = new URL(state.redirect);
    const resume = callback.searchParams.get("returnTo");
    expect(resume).toContain("movie=2");
    expect(resume).not.toContain("fixture@example.test");
    const newTab = await context.newPage();
    await newTab.goto(callback.pathname + callback.search + "#access_token=fixture-token&type=signup");
    await newTab.getByRole("textbox", { name: /Username/ }).fill("moviefan");
    await newTab.getByRole("button", { name: "Save PopFile", exact: true }).click();
    await expect(newTab.getByRole("heading", { name: "25%" })).toBeVisible();
    expect(state.ratingWrites).toBe(0);

    const otherBrowser = await browser.newContext({ baseURL });
    try {
      const otherPage = await otherBrowser.newPage();
      await otherPage.goto(resume!);
      await expect(otherPage.getByText(/That draft is unavailable/)).toBeVisible();
      await expect(otherPage.getByRole("main").getByText("Fixture Documentary", { exact: true })).toBeVisible();
    } finally {
      await otherBrowser.close();
    }
    await newTab.evaluate(() => {
      localStorage.setItem("popscore_supabase_session", JSON.stringify({ access_token: "other-token" }));
    });
    await newTab.getByRole("button", { name: "Save my score" }).click();
    await expect(newTab.getByText(/The signed-in account changed/)).toBeVisible();
    expect(state.ratingWrites).toBe(0);
    await newTab.evaluate(() => {
      localStorage.setItem("popscore_supabase_session", JSON.stringify({ access_token: "fixture-token" }));
    });
    await newTab.getByRole("button", { name: "Save my score" }).click();
    await expect(newTab.getByText("Rating saved", { exact: true })).toBeVisible();
    expect(state.rating?.popscore).toBe(25);
    await newTab.getByRole("link", { name: "Done" }).click();
    await expect(newTab).toHaveURL(/query=documentary/);
  });

  test("public entry points preserve the selected movie and return path", async ({ page }) => {
    await page.route("**/api/recommendations?**", route => route.fulfill({ json: {
      mode: "fallback", movies: [{
        id: 155, title: "The Dark Knight", release_date: "2008-07-18",
        genre_ids: [28], recommendationMode: "fallback",
      }],
    } }));
    await page.route("**/api/streaming?**", route => route.fulfill({ json:
      route.request().url().includes("mode=providers") ? { providers: [] } : {
        movies: [{ id: 155, title: "The Dark Knight", release_date: "2008-07-18", genre_ids: [28] }],
        totalPages: 1,
      },
    }));
    const links = [
      ["/?query=dark+knight", "query=dark+knight", /The Dark Knight$/],
      ["/?collection=10", "collection=10", /The Dark Knight$/],
      ["/genre/action", "/genre/action", /Rate Movie: The Dark Knight/],
      ["/movies/the-dark-knight-155", "/movies/the-dark-knight-155", /Rate This Movie/],
      ["/discover?genre=28", "/discover?genre=action", /Rate Movie: The Dark Knight/],
      ["/streaming?genre=28&sort=title", "/streaming?genre=28&sort=title", /Rate Movie: The Dark Knight/],
      ["/now-streaming?genre=28", "/now-streaming?genre=28", /Rate Movie: The Dark Knight/],
    ] as const;
    for (const [entry, destination, label] of links) {
      await test.step(entry, async () => {
        await page.goto(entry);
        await page.getByRole("link", { name: label }).and(page.locator("a[href^='/rate?'][href*='movie=155']")).first().click({ timeout: 8_000 });
        await expect(page).toHaveURL(url => url.pathname === "/rate" && url.searchParams.get("movie") === "155");
        await expect(page.getByRole("main").getByText("2008", { exact: true })).toBeVisible();
        await page.getByRole("link", { name: "Exit rating screen" }).click();
        await expect(page).toHaveURL(url => (url.pathname + url.search).includes(destination));
      });
    }
  });

  test("same-title movies keep separate drafts and display the selected release year", async ({ page }) => {
    await page.goto("/?query=dark+knight");
    const movieLink = (id: number) => page.getByRole("link", { name: /The Dark Knight$/ })
      .and(page.locator(`a[href^="/rate?movie=${id}&"]`));
    await movieLink(155).click();
    await chooseAnswers(page);
    await expect(page.getByRole("heading", { name: "40%" })).toBeVisible();
    await page.getByRole("link", { name: "Exit rating screen" }).click();
    await movieLink(4).click();
    await expect(page.getByRole("main").getByText("1990", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "See my score" })).toBeDisabled();
    await page.getByRole("link", { name: "Exit rating screen" }).click();
    await movieLink(155).click();
    await expect(page.getByRole("heading", { name: "40%" })).toBeVisible();
  });

  test("labels a zero-percent community score with one vote separately from no votes", async ({ page }) => {
    await page.route("**/rest/v1/**", route => route.fulfill({ json:
      route.request().url().includes("/movie_ratings?movie_id=in.") && route.request().url().includes("155")
        ? [{ id: "one", movie_id: "155", genre: "action", ratings: { story: 1 }, weights: [{ key: "story", weight: 1 }] }]
        : [],
    }));
    await page.goto("/movies/the-dark-knight-155");
    await expect(page.getByRole("main").getByText("Community PopScore 0%", { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText("Early score · 1 rating", { exact: true })).toBeVisible();
    await page.goto("/movies/fixture-documentary-2");
    await expect(page.getByRole("main").getByText("No community ratings yet", { exact: true })).toBeVisible();
  });

  test("genre confirmation, recovery, mobile overflow and keyboard help", async ({ page }) => {
    await page.goto("/rate?movie=3");
    const first = page.getByRole("button", { name: /: 2 Salty$/ }).first();
    await expect(first).toBeEnabled();
    await first.press("Space");
    const unselectedGenre = page.getByRole("button", { name: /^(Comedy|Drama)$/, pressed: false });
    page.once("dialog", dialog => dialog.dismiss());
    await unselectedGenre.click();
    await expect(page.getByRole("status")).toHaveText("1 of 5 answered. Answer every question to see your score.");
    page.once("dialog", dialog => dialog.accept());
    await unselectedGenre.click();
    await expect(page.getByRole("status")).toHaveText("0 of 5 answered. Answer every question to see your score.");

    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const help = page.getByRole("button", { name: /Learn more about/ }).first();
      await help.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await dialog.press("Escape");
      await expect(help).toBeFocused();
    }

    await chooseAnswers(page);
    await page.evaluate(() => {
      const key = "popscore:rating-draft:3:guest";
      const draft = JSON.parse(localStorage.getItem(key)!);
      localStorage.setItem(key, JSON.stringify({ ...draft, expiresAt: 1 }));
    });
    await page.reload();
    await expect(page.getByText(/That draft is unavailable/)).toBeVisible();
    await expect(page.getByRole("button", { name: "See my score" })).toBeDisabled();
  });
});

test("member request queue denies unauthenticated and non-admin access",async({request})=>{
 const path="/api/admin/member-requests";
 expect((await request.get(path)).status()).toBe(401);
 const headers={Authorization:"Bearer fixture-token"};
 expect((await request.get(path,{headers})).status()).toBe(403);
 expect((await request.patch(path,{headers,data:{status:"resolved"}})).status()).toBe(403);
});

test("Watchlist filters require matching dates and known runtimes",async({page,context})=>{
 await mockAccount(context);
 await page.addInitScript(()=>localStorage.setItem("popscore_supabase_session",JSON.stringify({access_token:"fixture-token"})));
 await page.route("**/rest/v1/watchlist?*",route=>route.fulfill({json:["2000-01-01","2001-02-01","2099-02-01"].map((release_date,i)=>({id:String(i+1),movie_id:String(i+1),movie_title:["Short movie","Long movie","Future movie"][i],release_date,created_at:"2025-01-01",user_id:"member",genre_names:[]}))}));
 await page.route("**/api/streaming?*",route=>route.fulfill({json:{providers:[],results:[{id:"1",coverage:{runtime:82,offers:[]}},{id:"2",coverage:{runtime:152,offers:[]}},{id:"3",coverage:null}]}}));
 await page.goto("/watchlist");
 const short=page.getByRole("heading",{name:"Short movie"});
 const long=page.getByRole("heading",{name:"Long movie"});
 const future=page.getByRole("heading",{name:"Future movie"});
 await expect(short).toBeVisible();await expect(long).toBeVisible();await expect(future).toBeVisible();
 await page.getByLabel("Coming soon",{exact:true}).check();
 await expect(future).toBeVisible();await expect(short).toHaveCount(0);await expect(long).toHaveCount(0);
 await page.getByLabel("Coming soon",{exact:true}).uncheck();
 await page.getByLabel("Release year",{exact:true}).selectOption("2001");
 await expect(long).toBeVisible();await expect(future).toHaveCount(0);await expect(short).toHaveCount(0);
 await page.getByLabel("Release year",{exact:true}).selectOption("");
 await page.getByLabel("Maximum runtime",{exact:true}).selectOption("90");
 await expect(short).toBeVisible();await expect(future).toHaveCount(0);await expect(long).toHaveCount(0);
});

test("annual goal counts unique dated titles and monthly reminders are opt-in",async({page,context})=>{
 await mockAccount(context);
 await page.addInitScript(()=>localStorage.setItem("popscore_supabase_session",JSON.stringify({access_token:"fixture-token"})));
 const date=new Date();
 const first=(offset:number)=>new Date(date.getFullYear(),date.getMonth()+offset,1,12).toISOString().slice(0,10);
 await page.route("**/rest/v1/user_movie_watches?*",route=>route.fulfill({json:[{movie_id:"155",watched_date:first(0)},{movie_id:"155",watched_date:first(0)},{movie_id:"155",watched_date:first(-1)}]}));
 await page.goto("/");
 await expect(page.getByText(/1 unique film watched/)).toBeVisible();
 const reminder=page.getByRole("link",{name:/recap is ready/});
 await expect(reminder).toHaveCount(0);
 await page.getByText("Annual goal & reminders").click();
 await page.getByLabel(/Unique films to watch in/).fill("10");
 await page.getByLabel(/Show a monthly recap reminder/).check();
 await page.getByRole("button",{name:"Save preferences"}).click();
 await expect(page.getByText(/1 of 10 unique films watched/)).toBeVisible();
 await expect(reminder).toBeVisible();
 await page.getByRole("button",{name:"Dismiss",exact:true}).click();
 await page.reload();
 await expect(page.getByText(/1 of 10 unique films watched/)).toBeVisible();
 await expect(reminder).toHaveCount(0);
});
