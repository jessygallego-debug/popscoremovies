"use client";

import { useEffect, useMemo, useState } from "react";
import { normalizeMovieRegion } from "@/lib/movie-locale";
import { STREAMING_PREFERENCES_KEY, streamingServiceName, type StreamingProvider } from "@/lib/streaming-providers";
import type { StreamingOffer } from "@/lib/tmdb";

type MovieCoverage = { runtime: number | null; releaseDate?: string; offers: StreamingOffer[]; availabilityKnown: boolean };
type CoverageResult = { id: string; coverage: MovieCoverage | null };

async function getJson<T>(params: URLSearchParams, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/api/streaming?${params}`, { signal });
  if (!response.ok) throw new Error("Could not check streaming availability.");
  return response.json() as Promise<T>;
}

export function useWatchlistAvailability(movieIds: string[]) {
  const [preferences, setPreferences] = useState<{ country: string; services: string[] }>();
  const [providers, setProviders] = useState<{ country: string; items: StreamingProvider[] }>();
  const [results, setResults] = useState<{ key: string; items: CoverageResult[]; incomplete: boolean; done: boolean }>();
  const ids = [...new Set(movieIds.filter(id => /^[1-9]\d{0,9}$/.test(id)))].sort().join(",");
  const country = preferences?.country;
  const key = `${country}:${ids}`;

  useEffect(() => {
    function read() {
      let saved: { country?: string; services?: unknown } | null = null;
      try { saved = JSON.parse(localStorage.getItem(STREAMING_PREFERENCES_KEY) ?? "null"); } catch { /* Optional browser preferences. */ }
      const services = Array.isArray(saved?.services)
        ? saved.services.filter((id): id is string => typeof id === "string" && /^\d+$/.test(id)) : [];
      setPreferences({ country: normalizeMovieRegion(saved?.country) || "US", services });
    }
    queueMicrotask(read);
    function handleStorage(event: StorageEvent) { if (!event.key || event.key === STREAMING_PREFERENCES_KEY) read(); }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  useEffect(() => {
    if (!country) return;
    const controller = new AbortController();
    void getJson<{ providers: StreamingProvider[] }>(new URLSearchParams({ mode: "providers", country }), controller.signal)
      .then(data => { if (!controller.signal.aborted) setProviders({ country, items: data.providers }); })
      .catch(() => { if (!controller.signal.aborted) setProviders({ country, items: [] }); });
    return () => controller.abort();
  }, [country]);

  useEffect(() => {
    if (!country || !ids) return;
    const controller = new AbortController();
    async function check(region: string) {
      const movies = ids.split(",");
      const items: CoverageResult[] = [];
      let incomplete = false;
      for (let index = 0; index < movies.length && !controller.signal.aborted; index += 12) {
        const batch = movies.slice(index, index + 12);
        try {
          const data = await getJson<{ results: CoverageResult[] }>(new URLSearchParams({
            mode: "watchlist-availability", country: region, movies: batch.join(","),
          }), controller.signal);
          items.push(...data.results);
          if (data.results.some(row => !row.coverage?.availabilityKnown)) incomplete = true;
        } catch {
          items.push(...batch.map(id => ({ id, coverage: null })));
          incomplete = true;
        }
        if (!controller.signal.aborted) setResults({ key, items: [...items], incomplete, done: index + 12 >= movies.length });
      }
    }
    void check(country);
    return () => controller.abort();
  }, [country, ids, key]);

  const coverage = useMemo(() => new Map(results?.key === key ? results.items.map(row => [row.id, row.coverage]) : []), [key, results]);
  const selected = (providers?.country === country ? providers?.items : [])?.filter(provider =>
    (provider.provider_ids ?? [provider.provider_id]).some(id => preferences?.services.includes(String(id)))) ?? [];
  const serviceIds = new Set(selected.map(provider => provider.provider_id));
  return {
    country: country ?? "US", coverage, serviceIds, loading: Boolean(ids) && (results?.key !== key || !results.done),
    incomplete: results?.key === key && results.incomplete,
    matches(offer: StreamingOffer) {
      return offer.payment === "subscription" && selected.some(provider =>
        (provider.provider_ids ?? [provider.provider_id]).includes(offer.providerId) ||
        provider.provider_name.toLowerCase() === streamingServiceName(offer.providerName).toLowerCase());
    },
  };
}
