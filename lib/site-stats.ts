import "server-only";
import { unstable_cache } from "next/cache";

import {loadTimedSiteEngagementTotals,EMPTY_SITE_ENGAGEMENT_TOTALS,type SiteEngagementTotals} from "./site-stats-loader";

// Cache only complete, successful totals. Failed refreshes must not replace good data.
const getCachedSiteEngagementTotals = unstable_cache(
  loadTimedSiteEngagementTotals,
  ["site-engagement-totals-v2"],
  { revalidate: 60, tags: ["site-engagement-totals"] }
);

export async function getSiteEngagementTotals(): Promise<SiteEngagementTotals> {
  try {
    return await getCachedSiteEngagementTotals();
  } catch (error) {
    console.error("Site engagement totals failed", error instanceof Error ? error.message : String(error));
    return EMPTY_SITE_ENGAGEMENT_TOTALS;
  }
}
