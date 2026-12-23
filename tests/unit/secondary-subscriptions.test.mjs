import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/lib/")) {
      return next(new URL("../../" + name.slice(2) + ".ts", import.meta.url).href, context);
    }
    return next(name, context);
  },
});
const { getMovieWatchProviders } = await import("../../lib/tmdb.ts");
const { secondarySubscriptions } = await import("../../lib/secondary-subscriptions.ts");
hooks.deregister();
process.env.SUPABASE_URL = "https://fixture.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";

process.env.TMDB_API_TOKEN = "fixture";
process.env.MOVIE_OF_THE_NIGHT_API_KEY = "fixture-secondary";
const prime = { type: "subscription", service: { id: "prime", name: "Prime Video" } };
const rental = { provider_id: 10, provider_name: "Amazon Video", logo_path: null };

function fixture(t, offers, flatrate = []) {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/claim_streaming_lookup")) {
      return Response.json(JSON.parse(init.body).p_sparse ? { ticket: "fixture" } : {});
    }
    if (url.endsWith("/save_streaming_lookup")) return new Response(null);
    if (url === "https://api.movieofthenight.com/v4/shows/movie/70160") {
      if (!offers) throw new Error("offline");
      return Response.json({ streamingOptions: { us: offers, ca: [prime] } });
    }
    return Response.json({ results: { US: { rent: [rental], flatrate } } });
  });
  return getMovieWatchProviders("70160", "US", secondarySubscriptions);
}

test("two distinct subscription platforms skip the external lookup", async t => {
  const result = await fixture(t, [prime], ["Netflix", "Hulu"].map((provider_name, provider_id) =>
    ({ provider_name, provider_id, logo_path: null })));
  assert.equal(result.groups[0].providers.length, 2);
  assert.equal(fetch.mock.calls.length, 2);
});

test("cache hits, exhausted quota and database errors never call the provider", async t => {
  const replies = [{ options: { us: [prime] } }, {}, null];
  t.mock.method(globalThis, "fetch", async () => {
    const reply = replies.shift();
    return reply ? Response.json(reply) : new Response(null, { status: 503 });
  });
  assert.equal((await secondarySubscriptions("movie/1", "US", false)).length, 1);
  assert.deepEqual(await secondarySubscriptions("movie/2", "US", true), []);
  assert.deepEqual(await secondarySubscriptions("movie/3", "US", true), []);
  assert.equal(fetch.mock.calls.length, 3);
});

test("adds Prime once alongside an Amazon rental", async t => {
  const result = await fixture(t, [prime, prime]);
  assert.deepEqual(result.groups.map(g => g.providers.map(p => p.providerName)),
    [["Prime Video"], ["Amazon Video"]]);
});

test("keeps the TMDB entry when both sources list Prime", async t => {
  const result = await fixture(t, [prime], [{ ...rental, provider_id: 9, provider_name: "Amazon Prime Video" }]);
  assert.deepEqual(result.groups[0].providers.map(p => p.providerId), [9]);
});

test("ignores other countries, expired offers, add-ons and transactions", async t => {
  const result = await fixture(t, [
    ...["rent", "buy", "addon", "free"].map(type => ({ ...prime, type })),
    { ...prime, expiresOn: 1 }, { ...prime, addon: { name: "AMC+" } },
  ]);
  assert.deepEqual(result.groups.map(g => g.availability), ["rent-buy"]);
});

test("keeps TMDB offers during an outage", async t => {
  const result = await fixture(t, null);
  assert.equal(result.groups[0].providers[0].providerId, 10);
});

test("only same-origin browser actions pass the streaming guard", async () => {
  const { allowStreamingCheck } = await import("../../lib/streaming-interaction.ts");
  const headers = new Headers({
    "sec-fetch-site": "same-origin", "sec-fetch-dest": "empty",
    "user-agent": "Mozilla/5.0 Chrome/132", origin: "https://www.popscoremovies.com",
    "next-action": "fixture",
  });
  assert.ok(allowStreamingCheck(headers));
  for (const [name, value] of [
    ["sec-fetch-site", "cross-site"], ["sec-fetch-dest", "document"],
    ["purpose", "prefetch"], ["next-action", ""], ["origin", ""],
    ...["bingbot", "SERankingBacklinksBot", "Meta-ExternalAgent", "HeadlessChrome",
      "facebookexternalhit", "Googlebot"].map(agent => ["user-agent", "Mozilla/5.0 " + agent]),
  ]) {
    const blocked = new Headers(headers);
    blocked.set(name, value);
    assert.equal(allowStreamingCheck(blocked), false);
  }
});
