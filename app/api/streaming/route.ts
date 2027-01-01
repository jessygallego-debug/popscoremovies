import { withoutDuplicatePremieres } from "@/lib/movie-search";
import { searchStreamingCatalog } from "@/lib/streaming-search";
import { groupStreamingProviders, streamingServiceName } from "@/lib/streaming-providers";
import { applyStreamingGenreFilter, getRecentlyReleasedStreamingMovie, getStreamingMovies, getStreamingProviders, getMovieStreamingCoverage, getStreamingSearchPage, getStreamingRuntimeAndOffers, getStreamingSubscriptionIds, isCustomStreamingGenre, matchesSavedStreamingGenre, matchesStreamingGenre, MOVIE_GENRE_FILTERS, type MovieSummary, type StreamingOffer } from "@/lib/tmdb";
import { MOVIE_REGION_OPTIONS } from "@/lib/movie-locale";

// Only successful public directories, keyed by the country in the URL.
const directoryHeaders = { "Vercel-CDN-Cache-Control": "public, s-maxage=900" };

const RECENT_RELEASE_DAYS = 90;
const HOMEPAGE_MOVIE_LIMIT = 12;
const TONIGHT_CANDIDATE_LIMIT = 12;
const FEATURED_MOVIE_LIMIT = 50;
type StreamingMovie = MovieSummary & {
  streamingProviderIds: number[];
  runtime?: number;
  offers?: StreamingOffer[];
};

async function getFeaturedStreamingMovies(
  params: URLSearchParams, region: string, matchesServices: (ids: number[]) => boolean, limit: number, maxPages: number, customGenre: string,
  tonightAvailability?: (movieId: number) => ReturnType<typeof getStreamingRuntimeAndOffers>,
) {
  // TMDB lists regional digital dates and current availability separately.
  const today = new Date().toISOString().slice(0, 10);
  const start = new Date(today + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - RECENT_RELEASE_DAYS);
  const startDate = start.toISOString().slice(0, 10);
  const recentParams = new URLSearchParams(params);
  recentParams.set("region", region);
  recentParams.set("with_release_type", "4");
  recentParams.set("release_date.gte", startDate);
  recentParams.set("release_date.lte", today);

  const movies = new Map<number, StreamingMovie>();
  let availabilityIncomplete = false;
  let catalogAvailable = false;

  async function collect(catalog: URLSearchParams, recent: boolean) {
    const checked = new Set<number>();
    for (let page = 1; page <= maxPages && movies.size < limit; page++) {
      catalog.set("page", String(page));
      const result = await getStreamingMovies(catalog).catch(() => null);
      if (!result) {
        availabilityIncomplete = true;
        break;
      }
      catalogAvailable = true;
      const candidates = result.movies.filter(movie => {
        if (checked.has(movie.id) || movies.has(movie.id)) return false;
        checked.add(movie.id);
        return matchesStreamingGenre(movie, customGenre) && movie.poster_path && movie.release_date && movie.release_date <= today &&
          (!recent || movie.release_date >= startDate);
      });
      const verified = await Promise.all(candidates.map(async movie => {
        try {
          if (tonightAvailability) {
            const entry = await tonightAvailability(movie.id);
            if (!entry || (customGenre && !(await matchesSavedStreamingGenre(movie.id, customGenre)))) return null;
            return { movie: { ...movie, release_date: entry.releaseDate }, providers: entry.offers.map(offer => offer.providerId), runtime: entry.runtime, offers: entry.offers };
          }
          return recent
            ? await getRecentlyReleasedStreamingMovie(movie, region, today)
            : { movie, providers: await getStreamingSubscriptionIds(movie.id, region) };
        } catch {
          availabilityIncomplete = true;
          return null;
        }
      }));
      for (const entry of verified) {
        if (entry && (tonightAvailability || matchesServices(entry.providers))) {
          movies.set(entry.movie.id, { ...entry.movie, streamingProviderIds: entry.providers,
            ...("runtime" in entry ? { runtime: entry.runtime, offers: entry.offers } : {}) });
        }
      }
      if (page >= result.totalPages) break;
    }
  }

  await collect(recentParams, true);
  if (movies.size < limit) await collect(new URLSearchParams(params), false);
  if (tonightAvailability && movies.size < 3 && params.has("with_watch_providers")) {
    // The country directory can omit a storefront that still has a verified offer.
    const broaderCatalog = new URLSearchParams(params);
    broaderCatalog.delete("with_watch_providers");
    await collect(broaderCatalog, false);
  }
  if (!catalogAvailable) throw new Error("Streaming catalogs unavailable.");
  return { movies: withoutDuplicatePremieres([...movies.values()]).slice(0, limit), totalPages: 1, availabilityIncomplete };
}

export async function GET(request: Request) {
  const input = new URL(request.url).searchParams;
  const region = input.get("country") ?? "US";
  if (!MOVIE_REGION_OPTIONS.some(option => option.value === region && region)) {
    return Response.json({ error: "Choose a supported country." }, { status: 400 });
  }
  try {
    if (input.get("mode") === "watchlist-availability") {
      const ids = [...new Set((input.get("movies") ?? "").split(","))];
      if (ids.length > 12 || ids.some(id => !/^[1-9]\d{0,9}$/.test(id))) {
        return Response.json({ error: "Invalid movie IDs." }, { status: 400 });
      }
      const checked = await Promise.allSettled(ids.map(async id => ({ id, coverage: await getMovieStreamingCoverage(Number(id), region) })));
      return Response.json({ results: checked.map((entry, index) => entry.status === "fulfilled"
        ? entry.value : { id: ids[index], coverage: null }) });
    }
    if (input.get("mode") === "movie-providers") {
      const groups = groupStreamingProviders(await getStreamingProviders(region));
      const verified = [];
      let failures = 0;
      for (let index = 0; index < groups.length; index += 12) {
        if (request.signal.aborted) throw new Error("Provider lookup cancelled.");
        const results = await Promise.allSettled(groups.slice(index, index + 12).map(async provider => {
          const params = new URLSearchParams({
            watch_region: region, with_watch_monetization_types: "flatrate",
            with_watch_providers: (provider.provider_ids ?? [provider.provider_id]).join("|"),
            include_adult: "false", sort_by: "popularity.desc",
          });
          const catalog = await getStreamingMovies(params);
          return catalog.movies.length ? provider : null;
        }));
        for (const result of results) {
          if (result.status === "rejected") failures++;
          else if (result.value) verified.push(result.value);
        }
      }
      if (groups.length && failures === groups.length) throw new Error("Provider catalogs unavailable.");
      return Response.json({ providers: verified, incomplete: failures > 0 }, failures ? undefined : { headers: directoryHeaders });
    }
    const homepage = input.get("mode") === "homepage";
    const featured = input.get("mode") === "featured";
    const saved = input.get("mode") === "saved";
    const ranked = homepage || featured;
    const runtimeParam = input.get("runtime");
    const runtime = Number(runtimeParam);
    if (runtimeParam !== null && (!/^\d{2,3}$/.test(runtimeParam) || runtime < 45 || runtime > 240 || homepage)) {
      return Response.json({ error: "Choose a runtime limit from 45 to 240 minutes." }, { status: 400 });
    }
    const providers = input.get("mode") !== "providers" && !input.get("services") ? [] : await getStreamingProviders(region);
    if (input.get("mode") === "providers") return Response.json({ providers: groupStreamingProviders(providers) }, { headers: directoryHeaders });
    const ids = [...new Set((input.get("services") ?? "").split(",").filter(Boolean))];
    if ((!ranked && !saved && !ids.length && runtimeParam === null && input.get("mode") !== "search") || ids.length > 500 ||
      (!homepage && ids.some(id => !providers.some(p => String(p.provider_id) === id)))) {
      return Response.json({ error: "Choose valid streaming services for this country." }, { status: 400 });
    }
    const genre = input.get("genre") ?? "";
    const query = (input.get("query") ?? "").trim();
    const page = input.get("page") ?? "1";
    if ((ranked && (query || page !== "1")) || (homepage && genre) ||
      (genre && !MOVIE_GENRE_FILTERS.some(g => g.id === genre)) ||
      (query && (query.length < 2 || query.length > 100)) ||
      !/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 500) {
      return Response.json({ error: "Invalid movie filters." }, { status: 400 });
    }
    const groups = groupStreamingProviders(providers);
    const selectedIds = homepage ? ids.filter(id => /^\d+$/.test(id)) : ids;
    const selected = new Set(selectedIds);
    const selectedGroups = groups.filter(group => group.provider_ids?.some(id => selected.has(String(id))));
    const expandedIds = [...new Set(selectedGroups.flatMap(group => group.provider_ids ?? [group.provider_id]))];
    const selectedNames = new Set(selectedGroups.map(group => group.provider_name.toLowerCase()));
    async function tonightAvailability(movieId: number) {
      const details = await getStreamingRuntimeAndOffers(movieId, region);
      if (!details || details.runtime > runtime) return null;
      const offers = details.offers.filter(offer => !ids.length || expandedIds.includes(offer.providerId) ||
        selectedNames.has(streamingServiceName(offer.providerName).toLowerCase()));
      return offers.length ? { ...details, offers } : null;
    }

    if (ids.length && !expandedIds.length && !homepage) {
      return Response.json(saved ? { matches: [] } : { movies: [], totalPages: 0 });
    }
    if (saved) {
      const movieIds = [...new Set((input.get("movies") ?? "").split(","))];
      if (movieIds.length > 20 || movieIds.some(id => !/^[1-9]\d{0,9}$/.test(id))) {
        return Response.json({ error: "Invalid saved movie IDs." }, { status: 400 });
      }
      const availability = await Promise.allSettled(movieIds.map(async id => {
        const details = runtimeParam === null ? null : await tonightAvailability(Number(id));
        if (runtimeParam !== null && !details) return null;
        const providers = details ? details.offers.map(offer => offer.providerId) : await getStreamingSubscriptionIds(Number(id), region);
        if (!details && !providers.some(providerId => !ids.length || expandedIds.includes(providerId))) return null;
        if (isCustomStreamingGenre(genre) && !(await matchesSavedStreamingGenre(Number(id), genre))) return null;
        return { id, providers, ...(details ? { runtime: details.runtime, offers: details.offers } : {}) };
      }));
      if (availability.every(entry => entry.status === "rejected")) throw new Error("Streaming availability unavailable.");
      const matches = availability.flatMap(entry => entry.status === "fulfilled" && entry.value ? [entry.value] : []);
      return Response.json({ matches, availabilityIncomplete: availability.some(entry => entry.status === "rejected") });
    }
    if (homepage && ids.length && !expandedIds.length) return Response.json({ movies: [], totalPages: 0 });
    if (query) {
      try {
        return Response.json(await searchStreamingCatalog(query, runtimeParam === null ? expandedIds : [], genre, Number(page), getStreamingSearchPage, async id => {
          if (runtimeParam === null) return getStreamingSubscriptionIds(id, region);
          const details = await tonightAvailability(id);
          return details ? { runtime: details.runtime, offers: details.offers, streamingProviderIds: details.offers.map(offer => offer.providerId) } : [];
        }, input.get("sort") ?? undefined, id => matchesSavedStreamingGenre(id, genre)));
      } catch (error) {
        if (error instanceof Error && error.message === "Please use a more specific movie title.") return Response.json({ error: error.message }, { status: 422 });
        throw error;
      }
    }
    const params = new URLSearchParams({ watch_region: region,
      with_watch_monetization_types: runtimeParam === null ? "flatrate" : "flatrate|rent|buy", include_adult: "false", sort_by: "popularity.desc", language: "en-US", page });
    if (runtimeParam !== null) params.set("with_runtime.lte", String(runtime));
    if (expandedIds.length && !groups.every(group => selectedIds.includes(String(group.provider_id)))) {
      // Include storefront aliases when searching for Tonight offers. The per-movie lookup verifies payment.
      const catalogProviderIds = runtimeParam === null ? expandedIds : [...new Set([
        ...expandedIds,
        ...providers.filter(provider => selectedNames.has(streamingServiceName(provider.provider_name).toLowerCase()))
          .map(provider => provider.provider_id),
      ])];
      params.set("with_watch_providers", catalogProviderIds.join("|"));
    }
    applyStreamingGenreFilter(params, genre);
    const customGenre = isCustomStreamingGenre(genre) ? genre : "";

    const matchesServices = (providerIds: number[]) =>
      providerIds.some(id => (ranked && !ids.length) || expandedIds.includes(id));

    if (ranked) {
      return Response.json(await getFeaturedStreamingMovies(
        params, region, matchesServices, homepage ? HOMEPAGE_MOVIE_LIMIT : runtimeParam === null ? FEATURED_MOVIE_LIMIT : TONIGHT_CANDIDATE_LIMIT, homepage ? 1 : 4, customGenre, runtimeParam === null ? undefined : tonightAvailability
      ));
    }

    if (runtimeParam !== null) return Response.json({ error: "Choose the Tonight catalog." }, { status: 400 });
    const result = await getStreamingMovies(params);
    const availability = await Promise.all(result.movies.filter(movie => matchesStreamingGenre(movie, customGenre)).map(async movie => ({
      movie, providers: await getStreamingSubscriptionIds(movie.id, region),
    })));
    return Response.json({
      ...result,
      movies: withoutDuplicatePremieres(availability.filter(item => matchesServices(item.providers)).map(item => ({ ...item.movie, streamingProviderIds: item.providers }))),
    });
  } catch {
    return Response.json({ error: "Streaming availability is temporarily unavailable. Please try again." }, { status: 503 });
  }
}
