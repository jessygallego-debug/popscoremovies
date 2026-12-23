type Offer = {
  type?: string;
  service?: { id?: string; name?: string };
  addon?: unknown;
  expiresOn?: number;
  availableSince?: number;
};

// Movie of the Night v4 returns a country-indexed catalog for one TMDB title.
export async function secondarySubscriptions(title: string, region: string) {
  const key = process.env.MOVIE_OF_THE_NIGHT_API_KEY?.trim();
  if (!key) return [];

  try {
    const response = await fetch(
      `https://api.movieofthenight.com/v4/shows/${title}`,
      {
        headers: { "X-API-Key": key },
        redirect: "error",
        signal: AbortSignal.timeout(1800),
        next: { revalidate: 43200 },
      }
    );
    if (!response.ok) {
      console.warn("Movie of the Night lookup failed", response.status);
      return [];
    }
    const data = await response.json();
    const offers: Offer[] = data?.streamingOptions?.[region.toLowerCase()];
    if (!Array.isArray(offers)) return [];

    const now = Date.now() / 1000;
    return offers.flatMap((offer, index) => {
      if (
        offer?.type !== "subscription" || offer.addon ||
        (offer.expiresOn != null && offer.expiresOn <= now) ||
        (offer.availableSince != null && offer.availableSince > now) ||
        typeof offer.service?.name !== "string" || !offer.service.name.trim()
      ) return [];

      // Display-only IDs cannot collide with positive TMDB IDs.
      return [{
        provider_id: -(index + 1),
        provider_name: offer.service.id === "prime" ? "Prime Video" : offer.service.name.trim(),
        logo_path: null,
      }];
    });
  } catch {
    console.warn("Movie of the Night lookup unavailable");
    return [];
  }
}
