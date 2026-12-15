import { getCurrentUser } from "@/lib/profile-store";
import { MOVIE_REGION_OPTIONS, normalizeMovieRegion } from "@/lib/movie-locale";
import { getStreamingProviders } from "@/lib/tmdb";
import { groupStreamingProviders } from "@/lib/streaming-providers";
import { alertPilotRest, watchlistAlertPilotEnabled } from "@/lib/watchlist-alert-pilot";

type Settings = { enabled: boolean; country: string; provider_ids: number[] };

async function userFor(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  return token ? getCurrentUser(token) : null;
}

export async function GET(request: Request) {
  if (!watchlistAlertPilotEnabled()) return new Response(null, { status: 404 });
  try {
    const user = await userFor(request);
    if (!user) return new Response(null, { status: 401 });
    const query = new URLSearchParams({ user_id: `eq.${user.id}`, select: "enabled,country,provider_ids" });
    const settings = await alertPilotRest<Settings[]>(`watchlist_alert_settings?${query}`);
    return Response.json(settings[0] ?? null, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Could not load alert preferences." }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  if (!watchlistAlertPilotEnabled()) return new Response(null, { status: 404 });
  try {
    const user = await userFor(request);
    if (!user) return new Response(null, { status: 401 });
    const body = await request.json().catch(() => null);
    if (body?.expectedUserId !== user.id) return new Response(null, { status: 403 });
    if (typeof body.enabled !== "boolean") return Response.json({ error: "Choose whether to opt in." }, { status: 400 });
    if (!body.enabled) {
      await alertPilotRest(`watchlist_alert_settings?${new URLSearchParams({ user_id: `eq.${user.id}`, enabled: "eq.true" })}`, {
        method: "PATCH", body: JSON.stringify({ enabled: false, revision: crypto.randomUUID() }),
      });
      return Response.json(null);
    }

    const country = typeof body.country === "string" ? normalizeMovieRegion(body.country) : "";
    if (!country || !MOVIE_REGION_OPTIONS.some(option => option.value === country) || !Array.isArray(body.services) || !body.services.length || body.services.length > 500 ||
        !body.services.every((id: unknown) => typeof id === "number" && Number.isSafeInteger(id) && id > 0)) {
      return Response.json({ error: "Select streaming services in your country first." }, { status: 400 });
    }
    const providers = groupStreamingProviders(await getStreamingProviders(country));
    const selected = providers.filter(provider => (provider.provider_ids ?? [provider.provider_id]).some(id => body.services.includes(id)))
      .map(provider => provider.provider_id).sort((a, b) => a - b);
    if (!selected.length) return Response.json({ error: "Select streaming services in your country first." }, { status: 400 });
    await alertPilotRest("rpc/set_watchlist_alert_pilot", {
      method: "POST", body: JSON.stringify({ p_user: user.id, p_country: country, p_providers: selected }),
    });
    return Response.json({ enabled: true, country, provider_ids: selected });
  } catch {
    return Response.json({ error: "Could not save alert preferences." }, { status: 503 });
  }
}
