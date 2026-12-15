import "server-only";
import { releaseRest } from "@/lib/releases/store";
import { getFreshStreamingInclusion, getStreamingProviders } from "@/lib/tmdb";
import { groupStreamingProviders } from "@/lib/streaming-providers";

const batchSize = 12;

type Candidate = {
  user_id: string;
  movie_id: string;
  watchlist_id: string;
  country: string;
  provider_ids: number[];
  revision: string;
};

export function watchlistAlertPilotEnabled() {
  return process.env.WATCHLIST_ALERTS_PILOT === "1" && (process.env.VERCEL_ENV === "preview" ||
    (!process.env.VERCEL_ENV && process.env.NODE_ENV !== "production"));
}

export { releaseRest as alertPilotRest };

async function recipientAllowed(userId: string) {
  const base = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return false;
  const response = await fetch(`${base.replace(/\/$/, "")}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return false;
  const user: { email?: string; email_confirmed_at?: string } = await response.json();
  if (!user.email || !user.email_confirmed_at) return false;
  const query = new URLSearchParams({ email: `eq.${user.email.trim().toLowerCase()}`, select: "reason", limit: "1" });
  const suppression = await releaseRest<unknown[]>(`monthly_watchlist_suppressions?${query}`);
  return suppression.length === 0;
}

export async function reviewWatchlistAvailability(afterUser: string | null, afterMovie: string | null) {
  const candidates = await releaseRest<Candidate[]>("rpc/watchlist_alert_candidates", {
    method: "POST", body: JSON.stringify({ p_after_user: afterUser, p_after_movie: afterMovie, p_limit: batchSize }),
  });
  const regions = new Map([...new Set(candidates.map(row => row.country))].map(region =>
    [region, getStreamingProviders(region).then(groupStreamingProviders).catch(() => [])]));
  const eligibility = new Map([...new Set(candidates.map(row => row.user_id))].map(user =>
    [user, recipientAllowed(user).catch(() => false)]));
  const reads = new Map<string, ReturnType<typeof getFreshStreamingInclusion>>();
  const processed = await Promise.allSettled(candidates.map(async row => {
    const eligible = await eligibility.get(row.user_id);
    const key = `${row.country}:${row.movie_id}`;
    if (eligible && !reads.has(key)) {
      reads.set(key, getFreshStreamingInclusion(Number(row.movie_id), row.country)
        .catch(() => ({ checkedAt: new Date().toISOString(), providers: null })));
    }
    const [availability, providers] = eligible
      ? await Promise.all([reads.get(key)!, regions.get(row.country)!])
      : [{ checkedAt: new Date().toISOString(), providers: null }, []] as const;
    const offers = row.provider_ids.map(providerId => {
      const service = providers.find(item => (item.provider_ids ?? [item.provider_id]).includes(providerId));
      const included = !service || !availability.providers ? null
        : availability.providers.some(id => (service.provider_ids ?? [service.provider_id]).includes(id));
      return { provider: providerId, included };
    });
    return releaseRest<number>("rpc/record_watchlist_alert_batch", {
      method: "POST", body: JSON.stringify({
        p_user: row.user_id, p_movie: row.movie_id, p_watchlist_id: row.watchlist_id,
        p_revision: row.revision, p_country: row.country, p_checked_at: availability.checkedAt, p_offers: offers,
      }),
    });
  }));
  const last = candidates.at(-1);
  return {
    checked: candidates.length,
    queued: processed.reduce((count, result) => count + (result.status === "fulfilled" ? result.value : 0), 0),
    failures: processed.filter(result => result.status === "rejected").length,
    next: candidates.length === batchSize && last ? { user: last.user_id, movie: last.movie_id } : null,
  };
}
