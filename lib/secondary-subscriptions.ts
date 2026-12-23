type Offer = {
  type?: string;
  service?: { id?: string; name?: string };
  addon?: unknown;
  expiresOn?: number;
  availableSince?: number;
};

type Catalog = Record<string, Offer[]>;

async function rpc(name: string, args: object) {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secret) throw new Error("Missing quota configuration");
  const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: secret,
      ...(secret.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${secret}` }),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) throw new Error("Quota storage unavailable");
  return response;
}

async function catalog(title: string, sparse: boolean, key: string) {
  const claim = await rpc("claim_streaming_lookup", { p_title: title, p_sparse: sparse });
  const { options, ticket }: { options?: Catalog; ticket?: string } = await claim.json();
  if (!ticket) return options;

  // Only a fresh database reservation authorizes an external request.
  const response = await fetch(
    `https://api.movieofthenight.com/v4/shows/${title}`,
    {
      headers: { "X-API-Key": key },
      redirect: "error",
      signal: AbortSignal.timeout(1800),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    console.warn("Movie of the Night lookup failed", response.status);
    return;
  }
  const data = await response.json();
  const raw = data?.streamingOptions;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const compact: Catalog = {};
  for (const [country, offers] of Object.entries(raw)) {
    if (!Array.isArray(offers) || !/^[a-z]{2}$/i.test(country)) continue;
    compact[country.toLowerCase()] = offers
      .filter(o => o?.type === "subscription" && !o.addon)
      .map(({ type, service, expiresOn, availableSince }) => ({
        type, service: { id: service?.id, name: service?.name }, expiresOn, availableSince,
      }));
  }
  await rpc("save_streaming_lookup", {
    p_title: title, p_ticket: ticket, p_options: compact,
  }).catch(() => console.warn("Streaming cache write unavailable"));
  return compact;
}

export async function secondarySubscriptions(
  title: string, region: string, sparse: boolean, onCatalog?: () => void
) {
  const key = process.env.MOVIE_OF_THE_NIGHT_API_KEY?.trim();
  if (!key) return [];
  try {
    const data = await catalog(title, sparse, key);
    if (data) onCatalog?.();
    const offers = data?.[region.toLowerCase()];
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
