import { reviewWatchlistAvailability, watchlistAlertPilotEnabled } from "@/lib/watchlist-alert-pilot";

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!watchlistAlertPilotEnabled()) return new Response(null, { status: 404 });
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response(null, { status: 401 });
  const params = new URL(request.url).searchParams;
  const user = params.get("user");
  const movie = params.get("movie");
  if ((user || movie) && (!user || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(user) || !movie || !/^[1-9]\d{0,9}$/.test(movie))) {
    return Response.json({ error: "Invalid pilot cursor." }, { status: 400 });
  }
  try {
    return Response.json(await reviewWatchlistAvailability(user, movie), { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Could not check pilot availability." }, { status: 503 });
  }
}
