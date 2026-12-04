import { MOVIE_REGION_OPTIONS } from "@/lib/movie-locale";
import { groupStreamingProviders } from "@/lib/streaming-providers";
import { getStreamingProviders, getStreamingSubscriptionIds } from "@/lib/tmdb";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const country = params.get("country") ?? "US";
  const ids = [...new Set((params.get("movies") ?? "").split(",").filter(Boolean))];
  const services = [...new Set((params.get("services") ?? "").split(",").filter(Boolean))];
  if (!MOVIE_REGION_OPTIONS.some(option => option.value && option.value === country) ||
      !ids.length || ids.length > 20 || ids.some(id => !/^[1-9]\d{0,9}$/.test(id)) ||
      services.length > 50 || services.some(id => !/^[1-9]\d{0,9}$/.test(id))) {
    return Response.json({ error: "Invalid availability filters." }, { status: 400 });
  }

  try {
    const selected = new Set(services);
    const providerIds = services.length
      ? new Set(groupStreamingProviders(await getStreamingProviders(country))
          .filter(group => (group.provider_ids ?? [group.provider_id]).some(id => selected.has(String(id))))
          .flatMap(group => group.provider_ids ?? [group.provider_id]))
      : null;
    if (providerIds?.size === 0) return Response.json({ movies: [], incomplete: false });

    const results = await Promise.allSettled(ids.map(id => getStreamingSubscriptionIds(Number(id), country)));
    const movies = ids.filter((_, index) => {
      const result = results[index];
      return result.status === "fulfilled" && result.value.some(id => !providerIds || providerIds.has(id));
    });
    return Response.json({ movies, incomplete: results.some(result => result.status === "rejected") });
  } catch {
    return Response.json({ error: "Could not check streaming availability." }, { status: 503 });
  }
}
