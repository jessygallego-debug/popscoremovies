"use client";

import MonthYearPicker from "./month-year-picker";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import MoviePosterImage from "@/app/components/movie-poster-image";
import ShareMovieActivityButton from "@/app/components/share-movie-activity-button";
import WatchDateEditor from "@/app/components/watch-date-editor";
import {
  getWatchActivityYears,
  getYearlyMovieActivity,
} from "@/lib/movie-watch-stats";
import { genreLabelForKey } from "@/lib/profile-config";
import type { UserMovieRating, UserMovieWatch } from "@/lib/profile-store";
import { posterUrl } from "@/lib/tmdb";
import { movieHref } from "@/lib/urls";
import styles from "@/app/components/profile-tabs.module.css";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function formatWatchDate(value: string | null) {
  if (!value) return "Previously watched";

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  }).format(new Date(`${value}T12:00:00Z`));
}

function formatHours(minutes: number) {
  if (minutes <= 0) return "—";
  const hours = minutes / 60;
  return `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} hrs`;
}

function ActivityMetric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-slate-400">{label}</dt>
      <dd className="mt-0.5 font-black text-white [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

export default function YearlyMovieActivity({
  journal = false,
  isOwnProfile,
  ratings,
  username,
  watches,
  watchesUnavailable = false,
}: {
  isOwnProfile: boolean;
  ratings: UserMovieRating[];
  username: string;
  watches: UserMovieWatch[];
  journal?: boolean;
  watchesUnavailable?: boolean;
}) {
  const searchParams = useSearchParams();
  const now = new Date();
  const currentYear = now.getFullYear();
  const activityYears = getWatchActivityYears(watches);
  const selectableYears = activityYears.includes(currentYear) ? activityYears : [currentYear, ...activityYears];
  const requestedYear = Number(searchParams.get("activityYear"));
  const visibleYear = selectableYears.includes(requestedYear) ? requestedYear : Number(activityYears[0] ?? currentYear);
  const requestedMonth = Number(searchParams.get("journalMonth"));
  const lastMonth = visibleYear === currentYear ? now.getMonth() + 1 : 12;
  const month = journal && Number.isInteger(requestedMonth) && requestedMonth > 0 && requestedMonth <= lastMonth ? requestedMonth : 0;
  const [showAll, setShowAll] = useState(false);

  function changePeriod(year: number, value: number) {
    const url = new URL(window.location.href);
    url.searchParams.set("activityYear", String(year));
    if (journal) {
      if (value && (year !== currentYear || value <= now.getMonth() + 1)) {
        url.searchParams.set("journalMonth", String(value));
      } else {
        url.searchParams.delete("journalMonth");
      }
    }
    window.history.replaceState(null, "", url);
    setShowAll(false);
  }

  const activity = useMemo(
    () => getYearlyMovieActivity({ ratings, watches, year: visibleYear }),
    [ratings, visibleYear, watches]
  );
  const ratingsByMovie = useMemo(
    () => new Map(ratings.map((rating) => [rating.movieId, rating])),
    [ratings]
  );
  const averageMonths = visibleYear === currentYear
    ? activity.monthlyCounts.slice(0, now.getMonth() + 1)
    : activity.monthlyCounts;
  const averageMonthlyWatches = averageMonths.reduce((total, count) => total + count, 0) / averageMonths.length;
  const maxMonthlyCount = Math.max(1, ...activity.monthlyCounts);
  const knownRuntimes = activity.watches.filter(watch => Boolean(watch.runtimeMinutes)).length;
  const filtered = month
    ? activity.watches.filter(watch => Number(watch.watchedDate?.slice(5, 7)) === month)
    : activity.watches;
  const period = month
    ? new Date(visibleYear, month - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" })
    : String(visibleYear);
  const previewSize = 24;
  const visibleWatches = showAll ? filtered : filtered.slice(0, previewSize);

  const yearPicker = selectableYears.length > 1 ? (
              <label className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-400">
                <span className="sr-only sm:not-sr-only">Year</span>
                <span className="relative inline-flex sm:ml-2">
                <select
                  aria-label="Select movie activity year"
                  value={visibleYear}
                  onChange={event => changePeriod(Number(event.target.value), 0)}
                  className="min-h-9 appearance-none rounded-xl border border-yellow-400/35 bg-slate-950 pl-2 pr-7 text-xs font-black normal-case tracking-normal text-yellow-300 outline-none focus:border-yellow-300 sm:min-h-10 sm:pl-3 sm:pr-8 sm:text-sm"
                >
                  {selectableYears.map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
                  <svg aria-hidden="true" viewBox="0 0 10 6" className="pointer-events-none absolute right-2.5 top-1/2 h-1.5 w-2.5 -translate-y-1/2 fill-yellow-300">
                    <path d="M0 0h10L5 6z" />
                  </svg>
                </span>
              </label>
            ) : null;

  return !journal ? (
      <section id="movie-activity" aria-labelledby="annual-activity-heading" className={`${styles.annual} min-w-0 scroll-mt-24 border-b border-white/10 pb-5`}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-yellow-300">
              Your year in movies
            </p>
            <h2 id="annual-activity-heading" className="mt-1 text-2xl font-black text-white sm:text-3xl">
              Your {visibleYear}
            </h2>
          </div>
          <div className="flex items-center justify-end gap-2">
            {yearPicker}
            {isOwnProfile && activity.totalWatches > 0 ? <ShareMovieActivityButton
              activity={activity}
              isOwnProfile={isOwnProfile}
              username={username}
            /> : null}
          </div>
        </div>

        {watchesUnavailable ? (
          <p role="status" className="mt-4 text-sm text-slate-400">Watch history is temporarily unavailable.</p>
        ) : activity.totalWatches ? (
          <>
            <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-white/5 p-3 text-lg tabular-nums sm:grid-cols-4 sm:text-2xl">
              <ActivityMetric label="Movies Watched" value={activity.totalWatches} />
              <ActivityMetric label="Screen Time" value={formatHours(activity.estimatedMinutes)} />
              <ActivityMetric label="Average PopScore" value={activity.averagePopScore === null ? "—" : `${activity.averagePopScore}%`} />
              <ActivityMetric label="Watches / Month" value={averageMonthlyWatches.toFixed(1)} />
            </dl>
            {knownRuntimes < activity.totalWatches && <p className="mt-2 text-xs text-slate-400">Screen time uses runtimes for {knownRuntimes} of {activity.totalWatches} viewings.</p>}
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <ActivityMetric label="Top Genre" value={activity.topGenre ? genreLabelForKey(activity.topGenre) : "—"} />
              <ActivityMetric label="Your Movie of the Year" value={activity.movieOfTheYear?.movieTitle ?? "—"} />
              <ActivityMetric label="Biggest Movie Month" value={activity.biggestMonth ? MONTHS[activity.biggestMonth.month - 1] : "—"} />
              <ActivityMetric label="Rewatches" value={activity.rewatches} />
              {activity.uniqueMovies !== activity.totalWatches ? <ActivityMetric label="Unique Movies" value={activity.uniqueMovies} /> : null}
              {activity.mostRewatchedMovie ? <ActivityMetric label="Most Rewatched Movie" value={`${activity.mostRewatchedMovie.title} · ${activity.mostRewatchedMovie.count}×`} /> : null}
            </dl>

            <figure className="mt-5">
              <figcaption className="text-sm font-black text-white">Monthly Watch Activity</figcaption>
              <ol className="mt-2 grid grid-cols-12 gap-1 sm:gap-2">
                {MONTHS.map((month, index) => {
                  const count = activity.monthlyCounts[index];
                  const future = count === 0 && (visibleYear > currentYear || (visibleYear === currentYear && index > now.getMonth()));
                  const isPeak = activity.biggestMonth?.month === index + 1;
                  return (
                    <li key={month} className="min-w-0 text-center" title={future ? `${month} · Upcoming` : `${month} · ${count} watched`}>
                      <span className="sr-only">{month}{future ? " · Upcoming" : ` · ${count} watched`}{isPeak ? " · Most active month" : ""}</span>
                      <div aria-hidden="true" className={`text-[10px] tabular-nums ${future ? "text-slate-500" : "text-slate-300"}`}>{future ? "–" : count}</div>
                      <div aria-hidden="true" className={`flex h-20 items-end border-b ${styles.chartGrid} ${future ? "border-dashed border-slate-700" : "border-slate-600"}`}>
                        {count > 0 ? <span className={`w-full rounded-t-sm ${isPeak ? "bg-yellow-400" : "bg-purple-400"}`} style={{ height: `${(count / maxMonthlyCount) * 100}%` }} /> : null}
                      </div>
                      <div aria-hidden="true" className={`mt-1 text-[10px] ${future ? "text-slate-500" : "text-slate-300"}`}>{month.slice(0, 3)}</div>
                    </li>
                  );
                })}
              </ol>
            </figure>
          </>
        ) : (
          <div className="mt-4 rounded-xl bg-white/5 p-4">
            <p className="font-black text-white">Your movie year starts here.</p>
            <p className="mt-1 text-sm text-slate-400">Log the movies you watch to build your annual movie recap.</p>
          </div>
        )}
      </section>
  ) : (
      <section aria-labelledby="recent-watches-heading" className={styles.watches}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="recent-watches-heading" className="text-xl font-black text-white">Watch Journal</h2>
          <MonthYearPicker label="Watch Journal" month={month} year={visibleYear}
            years={selectableYears} allowAll onChange={changePeriod} />
        </div>
        <div className="mt-2 flex items-center justify-between text-sm text-slate-400">
          <span role="status">{filtered.length} {filtered.length === 1 ? "viewing" : "viewings"}</span>
          {filtered.length > previewSize ? (
            <button
              type="button"
              onClick={() => setShowAll((value) => !value)}
              className="min-h-11 text-sm font-black text-yellow-300 hover:text-yellow-200"
            >
              {showAll ? "Show less" : "View all"}
            </button>
          ) : null}
        </div>
        <div className="mt-2">
          {visibleWatches.map((watch, index) => {
            const rating = ratingsByMovie.get(watch.movieId);
            const movieTitle = rating?.movieTitle ?? watch.movieMetadata?.title ?? `Movie ${watch.movieId}`;
            return (
              <div key={watch.id}>
              {visibleWatches[index - 1]?.watchedDate !== watch.watchedDate && <h3 className="mt-3 border-b border-white/10 pb-1 text-xs font-bold text-slate-300">{formatWatchDate(watch.watchedDate)}</h3>}
              <article className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3 py-2">
                <Link
                  href={movieHref({ id: watch.movieId, title: movieTitle })}
                  aria-label={movieTitle}
                  className="relative h-[54px] overflow-hidden rounded-lg bg-slate-900"
                >
                  <MoviePosterImage
                    alt={`${movieTitle} poster`}
                    className="object-cover"
                    fallbackMovieId={watch.movieId}
                    fallbackLabel={movieTitle.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}
                    sizes="36px"
                    src={posterUrl(rating?.posterPath ?? watch.movieMetadata?.posterPath ?? null, "w342")}
                  />
                </Link>
                <div className="min-w-0 self-center">
                  <Link href={movieHref({ id: watch.movieId, title: movieTitle })} className="line-clamp-2 text-sm font-black text-white [overflow-wrap:anywhere] hover:text-yellow-300">
                    {movieTitle}
                  </Link>
                  <p className="mt-1 text-xs font-bold text-slate-400">
                    {[rating?.releaseDate?.slice(0, 4), watch.runtimeMinutes ? `${watch.runtimeMinutes} min` : null].filter(Boolean).join(" · ")}
                  </p>
                  <p className="mt-1 text-[10px] font-black uppercase tracking-[0.1em] text-yellow-300">
                    {watch.watchType === "rewatch"
                      ? "Rewatch"
                      : watch.ratingId && rating?.popscore !== undefined
                        ? `Rated ${rating.popscore}%`
                        : "Watched"}
                  </p>
                </div>
                {isOwnProfile ? (
                  <WatchDateEditor
                    allowDelete
                    triggerLabel="Edit"
                    watch={watch}
                    className="self-start"
                  />
                ) : null}
              </article>
              </div>
            );
          })}
        </div>
        {!visibleWatches.length ? (
          <p className="mt-2 text-sm text-slate-400">
            {watchesUnavailable ? "Watch history is temporarily unavailable." : `No watches logged for ${period}.`} {!watchesUnavailable && isOwnProfile ? <Link href="/#rate-movie-search" className="font-bold text-yellow-300 hover:underline">Find a movie to log</Link> : null}
          </p>
        ) : null}
      </section>
  );
}
