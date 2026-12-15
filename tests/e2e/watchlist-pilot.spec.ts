import { expect, test } from "@playwright/test";

const userId = "00000000-0000-0000-0000-000000000001";
const netflix = { provider_id: 8, provider_name: "Netflix", provider_ids: [8, 81] };
const included = { providerId: 81, providerName: "Netflix with ads", payment: "subscription" };
const rental = { providerId: 8, providerName: "Netflix", payment: "rent-buy" };
const films = [
  { id: "155", title: "Subscription Movie", coverage: { runtime: 105, availabilityKnown: true, offers: [included, rental] } },
  { id: "2", title: "Rental Movie", coverage: { runtime: 89, availabilityKnown: true, offers: [rental] } },
  { id: "3", title: "Unverified Movie", coverage: { runtime: null, availabilityKnown: false, offers: [] } },
];

test("Watchlist filters verified subscriptions and known runtimes, with clear labels", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("popscore.streaming.v1", JSON.stringify({ country: "CA", services: ["8"] }));
    localStorage.setItem("popscore_supabase_session", JSON.stringify({ access_token: "fixture-token" }));
  });
  await page.route("**/auth/v1/user", route => route.fulfill({ json: { id: userId } }));
  await page.route("**/rest/v1/**", route => route.fulfill({ json: route.request().url().includes("/watchlist?")
    ? films.map(film => ({ id: film.id, movie_id: film.id, movie_title: film.title, release_date: "2020-01-01", created_at: "2026-10-06" }))
    : [],
  }));
  await page.route("**/api/streaming?*", route => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get("country")).toBe("CA");
    return route.fulfill({ json: query.get("mode") === "providers"
      ? { providers: [netflix] } : { results: films.map(film => ({ id: film.id, coverage: film.coverage })) } });
  });

  await page.route("**/api/watchlist-alerts", async route => {
    if (route.request().method() === "GET") return route.fulfill({ body: "null", contentType: "application/json" });
    const settings = route.request().postDataJSON();
    expect(settings.expectedUserId).toBe(userId);
    expect(settings.country).toBe("CA");
    expect(settings.services).toEqual([8]);
    return route.fulfill({
      body: JSON.stringify(settings.enabled ? { enabled: true, country: "CA", provider_ids: [8] } : null),
      contentType: "application/json",
    });
  });
  await page.goto("/watchlist");
  await page.getByRole("button", { name: "Opt in to pilot alerts" }).click();
  await expect(page.getByText("Pilot alerts are on.")).toBeVisible();
  await page.getByRole("button", { name: "Turn off pilot alerts" }).click();
  await expect(page.getByText("Pilot alerts are off.")).toBeVisible();
  await expect(page.getByText("Included with subscription")).toBeVisible();
  await expect(page.getByText("Rent or buy")).toHaveCount(2);
  await expect(page.getByText("Availability unverified", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "On my services" }).check();
  await expect(page.locator("article h2")).toHaveText(["Subscription Movie"]);
  await page.getByLabel("Runtime limit").selectOption("90");
  await expect(page.getByText("No matching movies")).toBeVisible();
  await page.getByRole("checkbox", { name: "On my services" }).uncheck();
  await expect(page.locator("article h2")).toHaveText(["Rental Movie"]);
  await page.getByLabel("Runtime limit").selectOption("");
  await expect(page.locator("article h2")).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("authenticated preview pilot respects consent, fresh coverage, opt-out and suppression", async ({ request }) => {
  test.skip(process.env.WATCHLIST_ALERTS_PILOT !== "1", "Requires the isolated watchlist pilot fixture");
  const userHeaders = { Authorization: "Bearer fixture-token" };
  const cronHeaders = { Authorization: "Bearer test-cron-key" };
  expect((await request.get("/api/watchlist-alerts")).status()).toBe(401);
  expect((await request.post("/api/cron/watchlist-alerts", { headers: userHeaders })).status()).toBe(401);
  expect((await request.get("/api/watchlist-alerts", { headers: userHeaders })).ok()).toBe(true);
  const settings = { enabled: true, expectedUserId: userId, country: "CA", services: [8] };
  expect((await request.put("/api/watchlist-alerts", { headers: userHeaders, data: { ...settings, expectedUserId: "other" } })).status()).toBe(403);
  expect((await request.put("/api/watchlist-alerts", { headers: userHeaders, data: { ...settings, services: [] } })).status()).toBe(400);
  expect((await request.put("/api/watchlist-alerts", { headers: userHeaders, data: { ...settings, country: "ZZ" } })).status()).toBe(400);
  const enable = await request.put("/api/watchlist-alerts", { headers: userHeaders, data: settings });
  expect(await enable.json()).toEqual({ enabled: true, country: "CA", provider_ids: [8] });
  for (const queued of [0, 1, 0, 0]) {
    const response = await request.post("/api/cron/watchlist-alerts", { headers: cronHeaders });
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({ checked: 1, queued, failures: 0, next: null });
  }
  const disable = await request.put("/api/watchlist-alerts", { headers: userHeaders, data: { ...settings, enabled: false } });
  expect(disable.ok()).toBe(true);
  const after = await request.post("/api/cron/watchlist-alerts", { headers: cronHeaders });
  expect(await after.json()).toEqual({ checked: 0, queued: 0, failures: 0, next: null });
});
