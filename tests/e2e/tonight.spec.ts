import { expect, test } from "@playwright/test";

const netflix = { provider_id: 8, provider_name: "Netflix" };
const included = { providerId: 8, providerName: "Netflix", payment: "subscription" };
const rental = { providerId: 8, providerName: "Netflix", payment: "rent-buy" };
const movies = ["The Dark Knight", "Fixture Documentary", "Fixture Comedy Drama", "Fourth Movie"].map((title, index) => ({
  id: [155, 2, 3, 6][index], title, release_date: "2008-07-18", popularity: 100 - index, runtime: 105,
  streamingProviderIds: [8], offers: index === 0 ? [included, rental] : index === 1 ? [rental] : [included],
}));

test("Tonight shows up to three verified picks, explains zero results, and restores filters on Back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/streaming?*", route => {
    const filters = new URL(route.request().url()).searchParams;
    if (filters.get("mode")?.includes("providers")) return route.fulfill({ json: { providers: [netflix] } });
    const runtime = Number(filters.get("runtime"));
    const matches = runtime && runtime < 105 ? [] : movies;
    return route.fulfill({ json: { movies: matches, totalPages: 1 } });
  });
  await page.goto("/streaming?country=CA&services=8&genre=superhero&sort=popular");
  await page.getByRole("button", { name: "Tonight", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tonight’s picks" })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(3);
  const both = page.locator("article").filter({ has: page.getByRole("heading", { name: "The Dark Knight" }) });
  const rentOnly = page.locator("article").filter({ has: page.getByRole("heading", { name: "Fixture Documentary" }) });
  await expect(both.getByText("Included with subscription")).toBeVisible();
  await expect(both.getByText("Rent or buy")).toHaveCount(0);
  await expect(rentOnly).toHaveCount(0);
  await page.getByLabel("Include rent or buy").check();
  await expect(both.getByText("Rent or buy")).toBeVisible();
  await expect(rentOnly.getByText("Rent or buy")).toBeVisible();
  await expect(rentOnly.getByText("Included with subscription")).toHaveCount(0);
  await page.getByRole("button",{name:"Show remaining picks"}).click();
  await expect(page.getByRole("heading",{name:"Fourth Movie"})).toBeVisible();
  await expect(both).toHaveCount(0);
  await page.getByLabel("Runtime limit").selectOption("90");
  await expect(page.getByText("No matching movies")).toBeVisible();
  await page.getByRole("button", { name: "Allow Longer Movies" }).click();
  await expect(page.locator("article")).toHaveCount(3);
  await expect(page.getByLabel("Runtime limit")).toHaveValue("105");
  await page.getByRole("link", { name: "Rate Movie: The Dark Knight" }).click();
  await expect(page).toHaveURL(/\/rate\?/);
  await page.goBack();
  await expect(page.getByRole("button", { name: "Tonight", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Runtime limit")).toHaveValue("105");
  await expect(page.getByLabel("Country", { exact: true })).toContainText("Canada");
  await expect(page.getByRole("button", { name: "Netflix", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Sort streaming movies", { exact: true }).first()).toContainText("Most Popular");
  await expect(page).toHaveURL(url => url.searchParams.get("genre") === "superhero");
  await page.getByRole("button", { name: "Clear service selection", exact: true }).click();
  await expect(page.getByText(/Showing subscription and rent\/buy options across all services/)).toBeVisible();
});

test("legacy streaming URL keeps query filters, subscription mode, navigation and Back", async ({ page }) => {
  await page.route("**/api/streaming?*", route => {
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: params.get("mode")?.includes("providers") ? { providers: [netflix] }
      : { movies: [{ ...movies[0], offers: undefined }], totalPages: 1 } });
  });
  await page.goto("/now-streaming?country=CA&services=8&genre=romcom&query=Knight&sort=title&view=tonight");
  await expect(page.getByRole("heading", { name: "Now Streaming", exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Search streaming movies" })).toHaveValue("Knight");
  await expect(page.getByRole("heading", { name: "Tonight’s picks" })).toHaveCount(0);
  await expect(page.getByText("Included with your selected subscriptions.")).toBeVisible();
  const rate = page.getByRole("link", { name: "Rate Movie: The Dark Knight" });
  const href = new URL((await rate.getAttribute("href"))!, "http://localhost");
  expect(href.searchParams.get("returnTo")).toContain("/now-streaming?genre=romcom&query=Knight&sort=title");
  await rate.click();
  await expect(page).toHaveURL(/\/rate\?/);
  await page.goBack();
  await expect(page.getByRole("textbox", { name: "Search streaming movies" })).toHaveValue("Knight");
  await expect(page.getByRole("button", { name: "Netflix", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Find a movie for Tonight" }).click();
  await expect(page).toHaveURL(url => url.pathname === "/streaming" && url.searchParams.get("view") === "tonight");
  await expect(page.getByRole("textbox", { name: "Search streaming movies" })).toHaveValue("Knight");
  await expect(page.getByRole("button", { name: "Tonight", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("Movie Match separates popular picks from evidence-backed matches and links to availability", async ({ page }) => {
  await page.route("**/api/recommendations?*", route => route.fulfill({ json: {
    mode: "fallback",
    movies: [
      { ...movies[0], recommendationMode: "fallback", tasteMatchScore: 96, explanation: "Never shown for fallback" },
      { ...movies[1], recommendationMode: "personalized", tasteMatchScore: 90, explanation: "Community ratings for insight are close to what you tend to rate highly." },
      { ...movies[2], recommendationMode: "personalized", tasteMatchScore: 85, explanation: "" },
    ],
  } }));
  await page.goto("/discover");
  await expect(page.getByRole("heading", { name: /Popular .* Picks/ })).toBeVisible();
  await expect(page.getByText("Popular Pick", { exact: true })).toBeVisible();
  await expect(page.getByText("96% Match")).toHaveCount(0);
  await expect(page.getByText("Never shown for fallback")).toHaveCount(0);
  await expect(page.getByText("Why it fits", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Where to Watch The Dark Knight" })).toHaveAttribute("href", /\/movies\/the-dark-knight-155\?.*#where-to-watch$/);
});
