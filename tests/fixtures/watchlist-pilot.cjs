// eslint-disable-next-line @typescript-eslint/no-require-imports -- Runs as a Node preload.
require("./guest-rating.cjs");
const downstream = globalThis.fetch;
const user = "00000000-0000-0000-0000-000000000001";
const membership = "00000000-0000-0000-0000-000000000002";
const revision = "00000000-0000-0000-0000-000000000003";
const service = { provider_id: 8, provider_name: "Netflix" };
let settings = null;
let scans = 0;
globalThis.fetch = async (input, options) => {
  const url = new URL(typeof input === "string" ? input : input.url || String(input));
  const path = url.pathname;
  if (url.hostname === "api.themoviedb.org" && path.endsWith("/watch/providers/movie")) {
    return Response.json({ results: [service] });
  }
  if (url.hostname === "api.themoviedb.org" && path.endsWith("/movie/155/watch/providers")) {
    scans++;
    const flatrate = scans === 1 ? [] : [service];
    return Response.json({ results: { CA: { flatrate, rent: [service] } } },
      { headers: scans === 3 ? { age: "2000" } : {} });
  }
  if (url.hostname !== "rating-fixture.invalid") return downstream(input, options);
  const token = new Headers(options?.headers).get("authorization");
  if (path === "/auth/v1/user") {
    return token === "Bearer fixture-token" ? Response.json({ id: user }) : new Response(null, { status: 401 });
  }
  if (!path.includes("watchlist_alert") && !path.startsWith("/auth/v1/admin/") && !path.endsWith("monthly_watchlist_suppressions")) return downstream(input, options);
  if (token !== "Bearer test-service-key") return new Response(null, { status: 403 });
  if (path.startsWith("/auth/v1/admin/users/")) return Response.json({ email: "fixture@example.test", email_confirmed_at: "2026-12-01" });
  if (path === "/rest/v1/monthly_watchlist_suppressions") return Response.json(scans === 3 ? [{ reason: "bounce" }] : []);
  if (path === "/rest/v1/watchlist_alert_settings") {
    if (options?.method === "PATCH") {
      if (settings) settings = { ...settings, enabled: false };
      return new Response(null, { status: 204 });
    }
    return Response.json(settings ? [settings] : []);
  }
  if (path.endsWith("/rpc/set_watchlist_alert_pilot")) {
    const body = JSON.parse(options.body);
    if (body.p_user !== user) return new Response(null, { status: 403 });
    settings = { enabled: true, country: body.p_country, provider_ids: body.p_providers };
    return new Response(null, { status: 204 });
  }
  if (path.endsWith("/rpc/watchlist_alert_candidates")) {
    return Response.json(settings?.enabled ? [{
      user_id: user, movie_id: "155", watchlist_id: membership, country: settings.country, provider_ids: settings.provider_ids, revision,
    }] : []);
  }
  if (path.endsWith("/rpc/record_watchlist_alert_batch")) {
    const { p_offers: offers } = JSON.parse(options.body);
    const expected = scans === 1 ? false : scans === 2 ? true : null;
    if (offers[0]?.included !== expected || offers[0]?.provider !== 8) return new Response(null, { status: 400 });
    return Response.json(scans === 2 ? 1 : 0);
  }
  return downstream(input, options);
};
