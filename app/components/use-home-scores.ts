import { useEffect, useState } from "react";
import type { HomeScore } from "@/app/components/home-movie-card";
import { getPopScore, subscribeToPopScoreUpdates } from "@/lib/popscore-store";
import type { MovieSummary } from "@/lib/tmdb";
export function useHomeScores(movies: MovieSummary[]) {
  const ids = [...new Set(movies.map(movie => movie.id))].join(",");
  const [scores, setScores] = useState<Record<string, HomeScore>>({});
  useEffect(() => {
    if (!ids) return;
    let revision = 0;
    function load() {
      const request = ++revision;
      void Promise.all(ids.split(",").map(async id => [id, await getPopScore(id)] as const))
        .then(entries => { if (request === revision) setScores(Object.fromEntries(entries)); });
    }
    load();
    const unsubscribe = subscribeToPopScoreUpdates(load);
    return () => { revision++; unsubscribe(); };
  }, [ids]);
  return scores;
}
