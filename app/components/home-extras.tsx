"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { HomeShelf } from "@/app/components/home-shelf";
import { useHomeScores } from "@/app/components/use-home-scores";
import { usePopFile } from "@/app/components/popfile-provider";
import type { HomeScore } from "@/app/components/home-movie-card";
import { getRecentCommunityRatings, type CommunityRatingFeedItem } from "@/lib/profile-store";
import { FALLBACK_MOVIE_LANGUAGE, MOVIE_REGION_OPTIONS, movieLocalePartsFromTag, normalizeMovieLanguage, normalizeMovieRegion } from "@/lib/movie-locale";
import { MOVIE_FILTER_GENRES, normalizeMovieFilterGenreKey } from "@/lib/profile-config";
import { type MovieSummary } from "@/lib/tmdb";
import { movieHref } from "@/lib/urls";

const sectionLink = "inline-flex min-h-11 items-center rounded-full border border-white/20 px-4 text-sm font-bold text-yellow-300 hover:border-yellow-400";
type RenderMovie = (movie: MovieSummary, score?: HomeScore) => ReactNode;

function useNearViewport() {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setReady(true);
        observer.disconnect();
      }
    }, { rootMargin: "400px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, ready };
}

function preferDistinct(movies: MovieSummary[], seen: Set<number>) {
  return [...movies.filter(movie => !seen.has(movie.id)), ...movies.filter(movie => seen.has(movie.id))].slice(0, 12);
}

function StreamingShelf({ seen, today, onMovies, renderMovie }: {
  seen: Set<number>;
  today: string;
  onMovies: (movies: MovieSummary[]) => void;
  renderMovie: RenderMovie;
}) {
  const { ref, ready } = useNearViewport();
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const visible = preferDistinct(movies, seen);
  const scores = useHomeScores(visible);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ mode: "homepage" });
    try {
      const saved = JSON.parse(localStorage.getItem("popscore.streaming.v1") ?? "null");
      if (MOVIE_REGION_OPTIONS.some(option => option.value && option.value === saved?.country)) {
        params.set("country", saved.country);
        const ids = Array.isArray(saved.services) ? saved.services.filter((id: unknown) => typeof id === "string" && /^\d+$/.test(id)).slice(0, 50) : [];
        if (ids.length) params.set("services", ids.join(","));
      }
    } catch {
      // The streaming endpoint supplies its default country.
    }
    void fetch(`/api/streaming?${params}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ movies: MovieSummary[] }> : { movies: [] })
      .then(result => setMovies(result.movies.filter(movie => movie.poster_path && movie.release_date && movie.release_date <= today)))
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [ready, today]);

  useEffect(() => { onMovies(movies); }, [movies, onMovies]);

  return <div ref={ref} className={loading ? "min-h-px" : "empty:hidden"}>
    {ready && loading && <div aria-label="Loading Now Streaming" role="status" className="flex gap-4 overflow-hidden">
      {Array.from({ length: 6 }, (_, index) => <div key={index} className="aspect-[2/3] w-[42%] shrink-0 rounded-xl bg-white/5 motion-safe:animate-pulse sm:w-[26%] lg:w-[16%]" />)}
    </div>}
    <HomeShelf id="streaming-movies" title="Now Streaming" description="Find your next movie night pick." href="/streaming" movies={visible} renderMovie={movie => renderMovie(movie, scores[movie.id])} />
  </div>;
}

function MovieMatch({ ratedIds, today, seen, renderMovie }: {
  ratedIds?: Set<string>;
  today: string;
  seen: Set<number>;
  renderMovie: RenderMovie;
}) {
  const { ref, ready } = useNearViewport();
  const { user, profile, isLoading } = usePopFile();
  const [result, setResult] = useState<{ userId: string; movies: MovieSummary[] }>();
  const userId = user?.id;
  useEffect(() => {
    if (!ready || isLoading || !userId || !ratedIds || ratedIds.size < 3) return;
    const controller = new AbortController();
    const browser = movieLocalePartsFromTag(navigator.languages?.[0] ?? navigator.language);
    const read = (suffix: string) => {
      try { return localStorage.getItem(`popscore-discovery-${suffix}`); } catch { return null; }
    };
    const genre = normalizeMovieFilterGenreKey(profile?.favorite_genre) || MOVIE_FILTER_GENRES[0].key;
    const language = normalizeMovieLanguage(profile?.preferred_movie_language) || normalizeMovieLanguage(read("movie-language")) || browser.language || FALLBACK_MOVIE_LANGUAGE;
    const storedRegion = read("movie-region");
    const region = normalizeMovieRegion(profile?.preferred_movie_region) || (storedRegion === null ? browser.region : normalizeMovieRegion(storedRegion));
    const international = profile?.include_international_movies ?? read("include-international") === "true";
    const era = profile?.preferred_movie_era || read("movie-era") || "1960";
    const year = era === "custom" ? profile?.preferred_movie_custom_year || read("custom-year") || "" : era;
    const params = new URLSearchParams({ genre, userId, preferredLanguage: language, includeInternationalMovies: String(international) });
    if (region) params.set("preferredRegion", region);
    if (/^\d{4}$/.test(year) && Number(year) >= 1888 && Number(year) <= Number(today.slice(0, 4)) + 1) params.set("minReleaseYear", year);
    void fetch(`/api/recommendations?${params}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ mode: string; movies?: MovieSummary[] }> : null)
      .then(data => {
        if (!controller.signal.aborted) setResult({ userId, movies: data?.mode === "personalized" ? data.movies ?? [] : [] });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [ready, isLoading, userId, profile, ratedIds, today]);

  const movies = preferDistinct((result?.userId === userId ? result?.movies ?? [] : []).filter(movie =>
    movie.poster_path && movie.release_date && movie.release_date <= today && !ratedIds?.has(String(movie.id))
  ), seen);
  const scores = useHomeScores(movies);
  return <div ref={ref} className="border-y border-white/10 py-5">
    {movies.length > 0
      ? <HomeShelf id="match-movies" title="Find Your Next Favorite" description="Discover movies matched to your taste." movies={movies} renderMovie={movie => renderMovie(movie, scores[movie.id])} />
      : <div>
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Find Your Next Favorite</h2>
          <p className="mt-1 text-sm text-slate-300">Discover movies matched to your taste.</p>
          {user && <p className="mt-2 text-sm text-slate-300">Rate movies you love to improve your matches.</p>}
        </div>}
    <Link href="/discover" className={`mt-3 ${sectionLink}`}>{user ? "Find My Next Movie" : "Try Movie Match"}</Link>
  </div>;
}

function useCommunityPreview() {
  const { ref, ready } = useNearViewport();
  const [reviews, setReviews] = useState<CommunityRatingFeedItem[]>([]);
  useEffect(() => {
    if (!ready) return;
    let current = true;
    void getRecentCommunityRatings(20).then(items => { if (current) setReviews(items); }).catch(() => {});
    return () => { current = false; };
  }, [ready]);
  return { ref, reviews };
}

export function HomeExtras({ trending, upcoming, ratedIds, today, renderUpcoming, renderMovie }: {
  trending: MovieSummary[];
  upcoming: MovieSummary[];
  ratedIds?: Set<string>;
  today: string;
  renderUpcoming: () => ReactNode;
  renderMovie: RenderMovie;
}) {
  const [streaming, setStreaming] = useState<MovieSummary[]>([]);
  const { ref, reviews } = useCommunityPreview();
  const trendingIds = new Set(trending.map(movie => movie.id));
  const seen = new Set([...trending, ...preferDistinct(streaming, trendingIds), ...upcoming].map(movie => movie.id));
  const { ref: topRef, ready: loadTop } = useNearViewport();
  const [ranked, setRanked] = useState<{ movie: MovieSummary; score: HomeScore }[]>([]);
  useEffect(() => {
    if (!loadTop) return;
    const controller = new AbortController();
    void fetch("/api/home-top-rated", { signal: controller.signal })
      .then(response => response.json() as Promise<{ movies: typeof ranked }>)
      .then(result => { if (!controller.signal.aborted) setRanked(result.movies); })
      .catch(() => {});
    return () => controller.abort();
  }, [loadTop]);
  const topMovies = ranked.map(item => item.movie);
  const scores = Object.fromEntries(ranked.map(item => [item.movie.id, item.score]));
  topMovies.forEach(movie => seen.add(movie.id));

  return <>
    <StreamingShelf seen={trendingIds} today={today} onMovies={setStreaming} renderMovie={renderMovie} />
    {renderUpcoming()}
    <div ref={topRef} className="empty:min-h-px">
      {topMovies.length > 0 && <HomeShelf id="top-movies" title="Top Rated on PopScore" description="The movies our community loves most." href="/?view=top-rated#trending" movies={topMovies} renderMovie={movie => renderMovie(movie, scores[movie.id])} />}
    </div>
    <MovieMatch ratedIds={ratedIds} today={today} seen={seen} renderMovie={renderMovie} />
    <section aria-labelledby="home-community"><div ref={ref} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 id="home-community" className="text-2xl font-extrabold tracking-tight sm:text-3xl">From the PopScore Community</h2>
        <p className="mt-1 text-sm text-slate-300">See what movie fans are talking about.</p></div>
        <Link href="/community" className={sectionLink}>Visit Community</Link>
      </div>
      {reviews.length ? <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {reviews.slice(0, 3).map(review => <article key={review.id} className="min-w-0 border-t border-white/10 pt-3">
          <Link href={movieHref({ id: review.movieId, title: review.movieTitle })} className="font-bold hover:text-yellow-300">{review.movieTitle}</Link>
          <p className="mt-1 text-xs text-slate-300">@{review.username}</p>
          <p className="mt-2 line-clamp-3 break-words text-sm text-slate-200">{review.reviewComment}</p>
        </article>)}
      </div> : <p className="mt-3 text-sm text-slate-300">Join the conversation and share what you’ve been watching.</p>}
    </section>
  </>;
}
