import type { UserMovieRating, UserMovieWatch } from "./profile-store";
import { movieFilterGenreTmdbIdForKey } from "./profile-config";

export const activities = {
  all: "All Movies",
  rated: "Rated",
  reviewed: "Reviewed",
  rewatched: "Rewatched",
};
export const sorts = {
  watched: "Recently Watched",
  rated: "Recently Rated",
  highest: "Highest Rated",
  lowest: "Lowest Rated",
};
export type JournalFilters = {
  activity: keyof typeof activities;
  sort: keyof typeof sorts;
  genre: string;
  year: string;
  month: string;
};
export type JournalEntry = {
  id: string;
  rating?: UserMovieRating;
  watches: UserMovieWatch[];
  genres: Set<string>;
  ratedAt: number;
  ratingYear: string;
  ratingMonth: string;
};

export function groupJournal(
  ratings: UserMovieRating[],
  watches: UserMovieWatch[],
) {
  const movies = new Map<string, JournalEntry>();
  const years = new Set<string>();
  function entry(id: string) {
    let row = movies.get(id);
    if (!row) {
      row = { id, watches: [], genres: new Set(), ratedAt: 0, ratingYear: "", ratingMonth: "" };
      movies.set(id, row);
    }
    return row;
  }
  for (const rating of ratings) {
    const row = entry(String(rating.movieId));
    const stamp = Date.parse(rating.created_at);
    if (row.rating && row.ratedAt >= stamp) continue;
    row.rating = rating;
    if (Number.isFinite(stamp)) {
      row.ratedAt = stamp;
      const date = new Date(stamp);
      row.ratingYear = String(date.getFullYear());
      row.ratingMonth = String(date.getMonth() + 1).padStart(2, "0");
      years.add(row.ratingYear);
    }
  }
  for (const watch of watches) {
    const row = entry(String(watch.movieId));
    row.watches.push(watch);
    if (watch.watchedDate) years.add(watch.watchedDate.slice(0, 4));
  }
  for (const row of movies.values()) {
    row.watches.sort(
      (a, b) =>
        (b.watchedDate ?? "").localeCompare(a.watchedDate ?? "") ||
        b.createdAt.localeCompare(a.createdAt),
    );
    const names = [
      ...(row.rating?.genreNames ?? []),
      ...row.watches.flatMap((w) => w.movieMetadata?.genreNames ?? []),
    ];
    if (row.rating?.genre) names.push(row.rating.genre);
    for (const name of names) {
      const genre = movieFilterGenreTmdbIdForKey(
        name === "Music" ? "musical" : name,
      );
      if (genre) row.genres.add(genre);
    }
    if (row.genres.has("16")) row.genres.add("10751");
    if (
      row.genres.has("35") &&
      row.genres.has("10749") &&
      !["27", "878", "53"].some((id) => row.genres.has(id))
    )
      row.genres.add("romcom");
  }
  return {
    movies: Array.from(movies.values()),
    years: Array.from(years).sort().reverse(),
  };
}

export function selectJournal(movies: JournalEntry[], filters: JournalFilters) {
  const { activity, genre, year, month, sort } = filters;
  const byRating = activity === "rated" || activity === "reviewed";
  const selected = movies.flatMap((row) => {
    if (genre && !row.genres.has(genre)) return [];
    if (byRating && (!row.rating || (year && year !== row.ratingYear) || (month && month !== row.ratingMonth)))
      return [];
    if (activity === "reviewed" && !row.rating?.reviewComment?.trim())
      return [];
    const matching = row.watches.filter(
      (w) =>
        (activity !== "rewatched" || w.watchType === "rewatch") &&
        (byRating ||
          ((!year || w.watchedDate?.startsWith(year + "-")) &&
            (!month || w.watchedDate?.slice(5, 7) === month))),
    );
    if (
      !byRating &&
      (year || month || activity === "rewatched") &&
      !matching.length
    )
      return [];
    return [
      {
        ...row,
        latest: matching[0]?.watchedDate ?? "",
        rewatchCount: row.watches.filter((w) => w.watchType === "rewatch")
          .length,
      },
    ];
  });
  return selected.sort((a, b) => {
    if (sort === "watched") {
      const watched = b.latest.localeCompare(a.latest);
      if (watched) return watched;
    } else {
      if (!!a.rating !== !!b.rating) return a.rating ? -1 : 1;
      if (a.rating && b.rating && sort !== "rated") {
        const diff = a.rating.popscore - b.rating.popscore;
        if (diff) return sort === "highest" ? -diff : diff;
      }
    }
    return (
      b.ratedAt - a.ratedAt ||
      b.latest.localeCompare(a.latest) ||
      a.id.localeCompare(b.id)
    );
  });
}
