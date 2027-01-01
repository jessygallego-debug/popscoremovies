import {
  easternCalendarParts,
  generateMonthlyWatchlist,
  getMonthlyWatchlistSnapshot,
  monthKeyWithOffset,
  sendMonthlyWatchlist,
} from "@/lib/monthly-watchlist";
import { collectMovieReleases } from "@/lib/releases/collector";

import { releaseRest } from "@/lib/releases/store";

// Reuse only a successful month-end sweep covering the entire campaign month.
async function hasRecentCollection(monthKey: string, now: Date) {
  const end = new Date(monthKey + "T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const since = new Date(now.getTime() - 30 * 3600_000).toISOString();
  const runs = await releaseRest<{ report: { start: string; end: string } }[]>(
    `release_collection_runs?status=eq.complete&finished_at=gte.${since}&select=report&order=finished_at.desc&limit=5`,
  ).catch(() => []);
  return runs.some(({ report }) => report?.start <= monthKey && report?.end >= end.toISOString().slice(0, 10));
}

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isAuthorized(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  return Boolean(
    cronSecret &&
    request.headers.get("authorization") === `Bearer ${cronSecret}`,
  );
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  if (process.env.MONTHLY_WATCHLIST_ENABLED !== "true") {
    return Response.json({ reason: "campaign_disabled", skipped: true });
  }

  const now = new Date();
  const easternDate = easternCalendarParts(now);

  try {
    if (easternDate.day === 1) {
      const monthKey = monthKeyWithOffset(now, 0);
      if (
        monthKey < (process.env.MONTHLY_WATCHLIST_START_MONTH ?? "2026-11-01")
      ) {
        return Response.json({ skipped: true, reason: "before_start_month" });
      }
      const existing = await getMonthlyWatchlistSnapshot(monthKey);

      if (existing?.campaign.status === "sent") {
        return Response.json({
          monthKey,
          reason: "already_sent",
          skipped: true,
        });
      }

      if (existing?.campaign.status === "sending") {
        return Response.json({
          monthKey,
          reason: "send_in_progress",
          skipped: true,
        });
      }

      if (process.env.MONTHLY_RELEASE_COLLECTOR_ENABLED === "true" && !(await hasRecentCollection(monthKey, now)))
        await collectMovieReleases();
      const final = await generateMonthlyWatchlist(monthKey, {
        finalize: true,
      });
      const minimum = Number(
        process.env.MONTHLY_WATCHLIST_MIN_AUTOMATIC_PICKS ?? "2",
      );
      if (!Number.isInteger(minimum) || minimum < 1 || minimum > 5)
        throw new Error("Invalid automatic campaign minimum.");
      const coverage = ["digital", "subscription_streaming"].map(
        (category) => ({
          category,
          count: final.movies.filter((movie) => movie.category === category)
            .length,
        }),
      );
      if (coverage.some((section) => section.count < minimum)) {
        return Response.json({
          monthKey,
          skipped: true,
          reason: "insufficient_trustworthy_coverage",
          coverage,
        });
      }
      const sendResult = await sendMonthlyWatchlist(monthKey);

      return Response.json({
        finalized: final.movies.length,
        monthKey,
        ...sendResult,
      });
    }

    return Response.json({ reason: "not_campaign_day", skipped: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Monthly Watchlist cron failed", {
      easternDate,
      message,
    });
    return Response.json({ error: message }, { status: 500 });
  }
}
