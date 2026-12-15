"use client";

import { calculatePopScore, fetchRatingRows, mergeRatingSources, type PopScoreAggregate } from "./popscore-aggregate";
export { ratingToPercent } from "./rating-score";

export const POPSCORE_RATINGS_UPDATED_EVENT = "popscore-ratings-updated";

const pendingScores = new Map<string, Promise<PopScoreAggregate | null>>();
let queuedScores = new Map<string, Array<(score: PopScoreAggregate | null) => void>>();
let batchScheduled = false;

function flushScoreBatch() {
  const batch = queuedScores;
  queuedScores = new Map();
  batchScheduled = false;
  const ids = [...batch.keys()];
  for (let index = 0; index < ids.length; index += 40) {
    const chunk = ids.slice(index, index + 40);
    void Promise.all([fetchRatingRows("movie_ratings", chunk), fetchRatingRows("ratings", chunk)])
      .then(([profileRows, legacyRows]) => {
        for (const id of chunk) {
          const score = calculatePopScore(mergeRatingSources(
            profileRows.filter(row => String(row.movie_id) === id),
            legacyRows.filter(row => String(row.movie_id) === id)
          ));
          batch.get(id)?.forEach(resolve => resolve(score));
        }
      });
  }
}

export function notifyPopScoreUpdates() {
  pendingScores.clear();
  window.dispatchEvent(new Event(POPSCORE_RATINGS_UPDATED_EVENT));
}

export function getPopScore(movieId: string): Promise<PopScoreAggregate | null> {
  const pending = pendingScores.get(movieId);
  if (pending) return pending;
  const request = new Promise<PopScoreAggregate | null>(resolve => {
    queuedScores.set(movieId, [...(queuedScores.get(movieId) ?? []), resolve]);
  });
  pendingScores.set(movieId, request);
  void request.then(() => {
    if (pendingScores.get(movieId) === request) pendingScores.delete(movieId);
  });
  if (!batchScheduled) {
    batchScheduled = true;
    setTimeout(flushScoreBatch, 0);
  }
  return request;
}

export async function getCommunityPopScore(movieId: string) {
  const [profileRows, legacyRows] = await Promise.all([
    fetchRatingRows("movie_ratings", [movieId], undefined, true),
    fetchRatingRows("ratings", [movieId], undefined, true),
  ]);
  return calculatePopScore(mergeRatingSources(profileRows, legacyRows));
}

export function subscribeToPopScoreUpdates(callback: () => void) {
  window.addEventListener(POPSCORE_RATINGS_UPDATED_EVENT, callback);

  return () => {
    window.removeEventListener(POPSCORE_RATINGS_UPDATED_EVENT, callback);
  };
}
