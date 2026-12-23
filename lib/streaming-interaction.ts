// Additional checks on a movie-bound Next server action. Browser headers
// alone cannot prove that an interactive browser is controlled by a human.
export function allowStreamingCheck(h: Pick<Headers, "get">) {
  const agent = h.get("user-agent") ?? "";
  return h.get("sec-fetch-site") === "same-origin" &&
    h.get("sec-fetch-dest") === "empty" &&
    !!h.get("origin") && !!h.get("next-action") &&
    !h.get("purpose") && !h.get("sec-purpose") && !h.get("next-router-prefetch") &&
    /Mozilla\//i.test(agent) &&
    !/bot|crawler|spider|slurp|headless|facebookexternalhit|meta-external|preview|scraper|lighthouse|prerender/i.test(agent);
}
