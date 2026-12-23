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
hooks.deregister();

process.env.TMDB_API_TOKEN = "fixture";
process.env.MOVIE_OF_THE_NIGHT_API_KEY = "fixture-secondary";
const prime = { type: "subscription", service: { id: "prime", name: "Prime Video" } };
const rental = { provider_id: 10, provider_name: "Amazon Video", logo_path: null };

function fixture(t, offers, flatrate = []) {
  t.mock.method(globalThis, "fetch", async url => {
    if (url === "https://api.movieofthenight.com/v4/shows/movie/70160") {
      if (!offers) throw new Error("offline");
      return Response.json({ streamingOptions: { us: offers, ca: [prime] } });
    }
    return Response.json({ results: { US: { rent: [rental], flatrate } } });
  });
  return getMovieWatchProviders("70160", "US");
}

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
