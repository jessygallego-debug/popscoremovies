import { searchStreamingCatalog } from "@/lib/streaming-search";
import { groupStreamingProviders } from "@/lib/streaming-providers";
import { getRecentlyReleasedStreamingMovie, getStreamingMovies, getStreamingProviders, getStreamingSearchPage, getStreamingSubscriptionIds, MOVIE_GENRE_FILTERS } from "@/lib/tmdb";
import { MOVIE_REGION_OPTIONS } from "@/lib/movie-locale";

const RECENT_RELEASE_DAYS = 90;
const HOMEPAGE_MOVIE_LIMIT = 12;

export async function GET(request: Request) {
  const input = new URL(request.url).searchParams;
  const region = input.get("country") ?? "US";
  if (!MOVIE_REGION_OPTIONS.some(option => option.value === region && region)) {
    return Response.json({ error: "Choose a supported country." }, { status: 400 });
  }
  try {
    const homepage = input.get("mode") === "homepage";
    const providers = homepage && !input.get("services") ? [] : await getStreamingProviders(region);
    if (input.get("mode") === "providers") return Response.json({ providers: groupStreamingProviders(providers) });
    const ids = [...new Set((input.get("services") ?? "").split(",").filter(Boolean))];
    if ((!homepage && !ids.length) || ids.length > 50 || (!homepage && ids.some(id => !providers.some(p => String(p.provider_id) === id)))) {
      return Response.json({ error: "Choose valid streaming services for this country." }, { status: 400 });
    }
    const genre = input.get("genre") ?? "";
    const query = (input.get("query") ?? "").trim();
    const page = input.get("page") ?? "1";
    if ((homepage && (query || genre || page !== "1")) ||
      (genre && !MOVIE_GENRE_FILTERS.some(g => g.id === genre && /^\d+$/.test(g.id))) ||
      (query && (query.length < 2 || query.length > 100)) ||
      !/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 500) {
      return Response.json({ error: "Invalid movie filters." }, { status: 400 });
    }
    const groups = groupStreamingProviders(providers);
    const selectedIds = homepage ? ids.filter(id => /^\d+$/.test(id)) : ids;
    const expandedIds = [...new Set(groups.filter(group => group.provider_ids?.some(id => selectedIds.includes(String(id)))).flatMap(group => group.provider_ids ?? [group.provider_id]))];
    if (homepage && ids.length && !expandedIds.length) return Response.json({ movies: [], totalPages: 0 });
    if (query) {
      try {
        return Response.json(await searchStreamingCatalog(query, expandedIds, genre, Number(page), getStreamingSearchPage, id => getStreamingSubscriptionIds(id, region)));
      } catch (error) {
        if (error instanceof Error && error.message === "Please use a more specific movie title.") return Response.json({ error: error.message }, { status: 422 });
        throw error;
      }
    }
    const params = new URLSearchParams({ watch_region: region,
      with_watch_monetization_types: "flatrate", include_adult: "false", sort_by: "popularity.desc", language: "en-US", page });
    if (expandedIds.length) params.set("with_watch_providers", expandedIds.join("|"));
    if (genre) params.set("with_genres", genre);

    const matchesServices = (providerIds: number[]) =>
      providerIds.some(id => (homepage && !ids.length) || expandedIds.includes(id));

    if (homepage) {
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

      const recent = await getStreamingMovies(recentParams).catch(() => null);
      const verified = await Promise.all((recent?.movies ?? [])
        .filter(movie => movie.poster_path && movie.release_date >= startDate && movie.release_date <= today)
        .map(movie => getRecentlyReleasedStreamingMovie(movie, region, today).catch(() => null)));
      const movies = verified.flatMap(entry => entry && matchesServices(entry.providers) ? [entry.movie] : []);

      if (movies.length < HOMEPAGE_MOVIE_LIMIT) {
        const seen = new Set(movies.map(movie => movie.id));
        const fallback = await getStreamingMovies(params).catch(error => {
          if (!movies.length) throw error;
          return null;
        });
        const availability = await Promise.all((fallback?.movies ?? [])
          .filter(movie => !seen.has(movie.id) && movie.poster_path && movie.release_date && movie.release_date <= today)
          .map(async movie => ({ movie, providers: await getStreamingSubscriptionIds(movie.id, region).catch(() => []) })));
        movies.push(...availability.filter(entry => matchesServices(entry.providers)).map(entry => entry.movie));
      }

      return Response.json({ movies: movies.slice(0, HOMEPAGE_MOVIE_LIMIT), totalPages: 1 });
    }

    const result = await getStreamingMovies(params);
    const availability = await Promise.all(result.movies.map(async movie => ({
      movie, providers: await getStreamingSubscriptionIds(movie.id, region),
    })));
    return Response.json({
      ...result,
      movies: availability.filter(item => matchesServices(item.providers)).map(item => item.movie),
    });
  } catch {
    return Response.json({ error: "Streaming availability is temporarily unavailable. Please try again." }, { status: 503 });
  }
}
