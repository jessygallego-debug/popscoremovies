"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseAccessToken } from "@/lib/profile-store";

type HistoryMovie = {
  key: string;
  movieId: string | null;
  title: string;
  year: number | null;
  stars: number | null;
  watched: boolean;
  watchlist: boolean;
  liked: boolean;
  views: number;
};
export default function ImportedHistory({ userId }: { userId: string }) {
  const [offset, setOffset] = useState(0);
  const [movies, setMovies] = useState<HistoryMovie[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void getSupabaseAccessToken()
      .then(async (token) => {
        const response = await fetch(
          `/api/imports/letterboxd/history?offset=${offset}`,
          { headers: { Authorization: `Bearer ${token}`, "X-PopScore-User": userId } },
        );
        if (!response.ok)
          throw new Error("Your imported history is temporarily unavailable.");
        const rows = (await response.json()) as HistoryMovie[];
        if (!cancelled) setMovies(rows);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [offset, userId]);
  const move = (next: number) => {
    setLoading(true);
    setError("");
    setOffset(next);
  };
  return (
    <section className="mt-10">
      <h2 className="text-2xl font-black">Your imported movie history</h2>
      <p className="mt-2 text-sm leading-6 text-slate-400">
        These are your original Letterboxd stars. Ratings below five stars have
        no numerical PopScore until you complete the genre-specific questions.
      </p>
      {error ? (
        <p role="alert" className="mt-4 text-red-300">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p role="status" className="mt-4 text-slate-300">
          Loading history…
        </p>
      ) : (
        <div className="mt-5 space-y-3">
          {movies.map((movie) => (
            <article
              key={movie.key}
              className="rounded-2xl border border-slate-700 bg-slate-950 p-4"
            >
              <h3 className="font-black">
                {movie.title}
                {movie.year ? ` (${movie.year})` : ""}
              </h3>
              <p className="mt-2 text-sm text-slate-300">
                {movie.stars !== null
                  ? `${movie.stars} stars on Letterboxd · `
                  : ""}
                {movie.views
                  ? `Watched ${movie.views} ${movie.views === 1 ? "time" : "times"}`
                  : movie.watched
                    ? "Watched"
                    : movie.watchlist
                      ? "On your watchlist"
                      : "Liked"}
                {movie.liked ? " · Liked on Letterboxd" : ""}
              </p>
              {movie.movieId ? (
                <div className="mt-3 flex gap-4 text-sm font-bold text-yellow-300">
                  <Link href={`/movie/${movie.movieId}`}>View movie</Link>
                  <Link
                    href={`/rate?movie=${movie.movieId}&returnTo=%2Fimport%2Fletterboxd`}
                  >
                    Rate with PopScore
                  </Link>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-400">
                  Couldn’t be matched. Saved for future resolution.
                </p>
              )}
            </article>
          ))}
        </div>
      )}
      <div className="mt-5 flex gap-4">
        <button
          className="min-h-11 font-bold text-yellow-300 disabled:text-slate-600"
          disabled={loading || offset === 0}
          onClick={() => move(Math.max(0, offset - 25))}
        >
          Previous
        </button>
        <button
          className="min-h-11 font-bold text-yellow-300 disabled:text-slate-600"
          disabled={loading || movies.length < 25}
          onClick={() => move(offset + 25)}
        >
          Next
        </button>
      </div>
    </section>
  );
}
