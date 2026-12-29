"use client";
import {track} from "@vercel/analytics";

import Link from "next/link";
import localFont from "next/font/local";
import { useEffect, useState, type ReactNode } from "react";
import JournalSummary from "./journal-summary";
import HomeMovieCard, { type HomeScore } from "@/app/components/home-movie-card";
import { HomeShelf } from "@/app/components/home-shelf";
import { HomeExtras } from "@/app/components/home-extras";
import GenreSelector from "@/app/components/genre-selector";
import MovieSearch from "@/app/components/movie-search";
import { usePopFile } from "@/app/components/popfile-provider";
import { subscribeToPopScoreUpdates } from "@/lib/popscore-store";
import { useHomeScores } from "@/app/components/use-home-scores";
import { getUserRatings, getUserMovieWatches } from "@/lib/profile-store";
import type { MovieSummary } from "@/lib/tmdb";
import "./home-discovery.css";

const heroFont = localFont({ src: "../../public/fonts/manrope-extrabold.ttf", weight: "800", display: "swap" });



const outline = "inline-flex min-h-11 items-center justify-center rounded-full border border-white/20 px-5 text-sm font-bold hover:border-yellow-400 hover:text-yellow-300";

function GenreNavigation({ active, query, search, topRated, totals }: { active?: string; query: string; search?: ReactNode; topRated: boolean; totals?: ReactNode }) {
  return (
    <GenreSelector active={active} beforeToggle={search && <div id="rate-movie-search" className="col-span-2 mx-auto w-full max-w-xl py-5 sm:py-6 lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:py-0">{search}</div>}
      afterToggle={totals && <div className="min-w-0 empty:hidden lg:col-start-3 lg:row-start-1 lg:ml-3">{totals}</div>}
      className={search ? "mb-6 lg:mb-4" : "mb-6"}
      toolbarClassName={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 lg:gap-x-0 ${search ? "lg:grid-cols-[1fr_minmax(0,36rem)_1fr]" : "lg:flex lg:justify-between"}`}
      hrefForGenre={id => {
        const params = new URLSearchParams();
        if (topRated) params.set("view", "top-rated");
        if (query) params.set("query", query);
        if (id) params.set("genre", id);
        return params.size ? `/?${params}#trending` : "/#trending";
      }} />
  );
}
export default function HomeDiscovery({ activeGenreId, collectionId, collectionName, curated, initialQuery, missingToken, movies, returnTo, title, today, topRated = false, rankingUnavailable = false, rankedScores, trending, upcoming, totals }: {
  activeGenreId?: string;
  collectionId: string;
  collectionName?: string;
  curated: boolean;
  initialQuery: string;
  missingToken: boolean;
  movies: MovieSummary[];
  returnTo: string;
  title: string;
  today: string;
  topRated?: boolean;
  rankingUnavailable?: boolean;
  rankedScores?: Record<string, HomeScore>;
  trending: MovieSummary[];
  upcoming: MovieSummary[];
  totals?: ReactNode;
}) {
  const { user, profile, isLoading } = usePopFile();
  const userId = user?.id;
  const [reverse,setReverse]=useState(false);
  const [seen,setSeen]=useState<{owner:string;ids:Set<string>}>();
  const [ratingHistory, setRatingHistory] = useState<{ userId: string; ids: Set<string>; ratings:Awaited<ReturnType<typeof getUserRatings>> }>();
  useEffect(() => {
    if (!userId) return;
    let current = true;
    function update() {
      if (!userId) return;
      if(collectionId) void getUserMovieWatches(userId).then(rows=>{if(current)setSeen({owner:userId,ids:new Set(rows.map(row=>String(row.movieId)))})}).catch(()=>{});
      void getUserRatings(userId).then(ratings => {
        if (current) setRatingHistory({ userId, ratings, ids: new Set(ratings.map(rating => String(rating.movieId))) });
      }).catch(() => {});
    }
    update();
    const unsubscribe = subscribeToPopScoreUpdates(update);
    return () => { current = false; unsubscribe(); };
  }, [userId,collectionId]);

  const visibleTrending = trending.slice(0, 12);
  const visibleUpcoming = upcoming.slice(0, 12);
  const liveScores = useHomeScores(topRated ? [] : curated ? visibleTrending : movies.filter(movie => movie.release_date && movie.release_date <= today));
  const scores = rankedScores ?? liveScores;
  const ratedIds = ratingHistory?.userId === userId ? ratingHistory?.ids : undefined;
  const showMarketing = curated && !isLoading && !user;
  const searchWithGenres = !showMarketing && !collectionId;
  const search = <MovieSearch key={collectionId || initialQuery} simple genreId={activeGenreId} initialQuery={collectionName ?? initialQuery} />;

  function card(movie: MovieSummary, score = scores[String(movie.id)], comingSoon = false) {
    return <HomeMovieCard key={movie.id} movie={movie} score={score} rated={ratedIds?.has(String(movie.id)) ?? false}
      today={today} comingSoon={comingSoon} returnTo={returnTo} />;
  }

  return (
    <div className="home-discovery">
      <section className={showMarketing ? "mx-auto max-w-4xl py-8 text-center sm:py-11" : searchWithGenres ? "sr-only" : "mx-auto max-w-xl py-5 sm:py-6"}>
        <h1 className={showMarketing ? `${heroFont.className} text-[clamp(2.1rem,6.1vw,4.8rem)] leading-[1.05] tracking-[-.05em]` : "sr-only"}>
          Rate Movies <span className="text-yellow-400">Differently.</span>
        </h1>
        {showMarketing && <>
          <p className="mx-auto mt-3 max-w-[38rem] text-sm leading-relaxed text-slate-300 sm:text-lg">Answer questions tailored to the genre. See your score free, no sign-in needed.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => document.querySelector<HTMLInputElement>('#rate-movie-search input[name="query"]')?.focus()} className="inline-flex min-h-11 items-center justify-center rounded-full bg-yellow-400 px-5 text-sm font-extrabold text-slate-950 hover:bg-yellow-300">Rate a movie you know</button>
            <Link href="/streaming?view=tonight" className={outline}>What should I watch tonight?</Link>
          </div>
        </>}
        {!searchWithGenres && <div id="rate-movie-search" className={showMarketing ? "mx-auto mt-5 max-w-xl text-left" : ""}>{search}</div>}
      </section>

      {showMarketing && <section id="movie-dna-example" aria-label="Illustrative PopFile" className="mx-auto mb-5 max-w-3xl rounded-2xl border border-white/10 bg-slate-900 p-4">
        <p className="text-xs font-bold uppercase tracking-widest text-yellow-300">Example PopFile · Illustrative ratings</p>
        <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm"><span>Personal score · <strong>84%</strong></span><span>June journal · <strong>6 movies</strong></span><span>Highest average · <strong>Action</strong></span></div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm font-bold">
          <Link className="inline-flex min-h-11 items-center" href="/movies/the-dark-knight-155?returnTo=%2F%23movie-dna-example">The Dark Knight (2008)</Link>
          <Link className="inline-flex min-h-11 items-center text-yellow-300" href="/rate?movie=155&from=home&returnTo=%2F%23movie-dna-example">Rate a movie</Link>
        </div>
      </section>}
      {curated && userId && profile?.user_id===userId && ratingHistory?.userId===userId && <JournalSummary key={userId} owner={userId} username={profile.username} ratings={ratingHistory.ratings}/>}
      {curated && <nav aria-label="Discover movies" className="mb-4 flex flex-wrap justify-center gap-2">
        <Link className={outline} href="/discover" onClick={()=>track("movie_match_opened")}>Movie Match</Link>
        <Link className={outline} href="/streaming">Streaming Picks</Link>
        <Link className={outline} href="/streaming?view=tonight" onClick={()=>track("tonight_opened")}>Tonight</Link>
      </nav>}
      <div id="trending" className={searchWithGenres ? "scroll-mt-4 lg:pt-4" : "scroll-mt-4"}>
        {!collectionId && <GenreNavigation key={activeGenreId ?? "all"} active={activeGenreId} query={initialQuery} search={searchWithGenres ? search : undefined} topRated={topRated} totals={totals} />}
        {missingToken && !topRated && <p className="mb-5 text-sm text-slate-300">Live movie data is currently unavailable.</p>}
        {curated ? (
          <div className="space-y-8 pb-8 sm:space-y-10">
            <HomeShelf id="trending-movies" title="Trending Now" description="Trending on TMDB." href="/?view=trending#trending" movies={visibleTrending} renderMovie={movie => card(movie)} />
            <HomeExtras trending={visibleTrending} upcoming={visibleUpcoming} ratedIds={ratedIds} today={today}
              renderUpcoming={() => <HomeShelf id="upcoming-movies" title="Coming Soon" description="Get excited for what's next." href="/?view=upcoming#trending" movies={visibleUpcoming} renderMovie={movie => card(movie, undefined, true)} />}
              renderMovie={(movie, score) => card(movie, score)} />
          </div>
        ) : <section aria-labelledby="home-results-title" className="pb-8">
          <h2 id="home-results-title" className="mb-4 text-2xl font-extrabold sm:text-3xl">{title}</h2>
          {topRated && !rankingUnavailable && <p className="mb-4 text-sm text-slate-300">Up to 50 movies rated 90% or higher by the PopScore community.</p>}
          {collectionName && <p className="mb-4 text-sm text-slate-300">{seen && seen.owner===userId ? new Set(movies.filter(m=>seen.ids.has(String(m.id))).map(m=>m.id)).size+" of "+new Set(movies.map(m=>m.id)).size+" watched" : movies.length+" movies"} · <button className="min-h-11 text-yellow-300" onClick={()=>setReverse(!reverse)}>{reverse?"Newest first":"Oldest first"} ⇅</button></p>}
          {movies.length ? <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {(collectionId && reverse ? [...movies].reverse() : movies).map(movie => card(movie))}
          </div> : <p className="text-slate-300">{topRated
            ? rankingUnavailable ? "Top Rated is temporarily unavailable. Please try again later." : "No movies meet the Top Rated criteria for this selection."
            : collectionName ? "This collection has no movies listed yet." : collectionId ? "This collection could not be loaded. Please search again or try later." : initialQuery ? `No movies found for "${initialQuery}".` : "No movies are available right now."}</p>}
        </section>}
      </div>
    </div>
  );
}
