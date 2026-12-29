"use client";

import type { YearlyMovieActivity as AnnualSummary } from "@/lib/movie-watch-stats";
import { genreLabelForKey } from "@/lib/profile-config";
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

function formatHours(minutes: number) {
  if (minutes <= 0) return "—";
  const hours = minutes / 60;
  return `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} hrs`;
}

function ActivityMetric({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-slate-400">{label}</dt>
      <dd className="mt-0.5 font-black text-white [overflow-wrap:anywhere]">
        {value}
      </dd>
    </div>
  );
}

export default function YearlyMovieActivity({
  activity,
  watchesUnavailable,
}: {
  activity: AnnualSummary;
  watchesUnavailable: boolean;
}) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const visibleYear = activity.year;
  const averageMonths =
    visibleYear === currentYear
      ? activity.monthlyCounts.slice(0, now.getMonth() + 1)
      : activity.monthlyCounts;
  const averageMonthlyWatches =
    averageMonths.reduce((total, count) => total + count, 0) /
    averageMonths.length;
  const maxMonthlyCount = Math.max(1, ...activity.monthlyCounts);
  const knownRuntimes = activity.watches.filter((watch) =>
    Boolean(watch.runtimeMinutes),
  ).length;
  return (
    <section
      id="movie-activity"
      aria-labelledby="annual-activity-heading"
      className={`${styles.annual} min-w-0 scroll-mt-24 rounded-2xl bg-white/[0.035] p-4 sm:p-5`}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-yellow-300">
            Your year in movies
          </p>
          <h2
            id="annual-activity-heading"
            className="mt-1 text-2xl font-black text-white sm:text-3xl"
          >
            Your {visibleYear}
          </h2>
        </div>
      </div>

      {watchesUnavailable ? (
        <p role="status" className="mt-4 text-sm text-slate-400">
          Watch history is temporarily unavailable.
        </p>
      ) : activity.totalWatches ? (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-white/5 p-3 text-lg tabular-nums sm:grid-cols-4 sm:text-2xl">
            <ActivityMetric
              label="Movies Watched"
              value={activity.totalWatches}
            />
            <ActivityMetric
              label="Screen Time"
              value={formatHours(activity.estimatedMinutes)}
            />
            <ActivityMetric
              label="Average PopScore"
              value={
                activity.averagePopScore === null
                  ? "—"
                  : `${activity.averagePopScore}%`
              }
            />
            <ActivityMetric
              label="Watches / Month"
              value={averageMonthlyWatches.toFixed(1)}
            />
          </dl>
          {knownRuntimes < activity.totalWatches && (
            <p className="mt-2 text-xs text-slate-400">
              Screen time uses runtimes for {knownRuntimes} of{" "}
              {activity.totalWatches} viewings.
            </p>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <ActivityMetric
              label="Top Genre"
              value={
                activity.topGenre ? genreLabelForKey(activity.topGenre) : "—"
              }
            />
            <ActivityMetric
              label="Your Movie of the Year"
              value={activity.movieOfTheYear?.movieTitle ?? "—"}
            />
            <ActivityMetric
              label="Biggest Movie Month"
              value={
                activity.biggestMonth
                  ? MONTHS[activity.biggestMonth.month - 1]
                  : "—"
              }
            />
            <ActivityMetric label="Rewatches" value={activity.rewatches} />
            {activity.uniqueMovies !== activity.totalWatches ? (
              <ActivityMetric
                label="Unique Movies"
                value={activity.uniqueMovies}
              />
            ) : null}
            {activity.mostRewatchedMovie ? (
              <ActivityMetric
                label="Most Rewatched Movie"
                value={`${activity.mostRewatchedMovie.title} · ${activity.mostRewatchedMovie.count}×`}
              />
            ) : null}
          </dl>

          <figure className="mt-5">
            <figcaption className="text-sm font-black text-white">
              Monthly Watch Activity
            </figcaption>
            <ol className="mt-2 grid grid-cols-6 gap-2 min-[420px]:grid-cols-12 min-[420px]:gap-1 sm:gap-2">
              {MONTHS.map((month, index) => {
                const count = activity.monthlyCounts[index];
                const future =
                  count === 0 &&
                  (visibleYear > currentYear ||
                    (visibleYear === currentYear && index > now.getMonth()));
                const isPeak = activity.biggestMonth?.month === index + 1;
                return (
                  <li
                    key={month}
                    className="min-w-0 text-center"
                    title={
                      future
                        ? `${month} · Upcoming`
                        : `${month} · ${count} watched`
                    }
                  >
                    <span className="sr-only">
                      {month}
                      {future ? " · Upcoming" : ` · ${count} watched`}
                      {isPeak ? " · Most active month" : ""}
                    </span>
                    <div
                      aria-hidden="true"
                      className={`text-[10px] tabular-nums ${future ? "text-slate-500" : "text-slate-300"}`}
                    >
                      {future ? "–" : count}
                    </div>
                    <div
                      aria-hidden="true"
                      className={`flex h-20 items-end border-b ${styles.chartGrid} ${future ? "border-dashed border-slate-700" : "border-slate-600"}`}
                    >
                      {count > 0 ? (
                        <span
                          className={`w-full rounded-t-sm ${isPeak ? "bg-yellow-400" : "bg-purple-400"}`}
                          style={{
                            height: `${(count / maxMonthlyCount) * 100}%`,
                          }}
                        />
                      ) : null}
                    </div>
                    <div
                      aria-hidden="true"
                      className={`mt-1 text-[10px] ${future ? "text-slate-500" : "text-slate-300"}`}
                    >
                      {month.slice(0, 3)}
                    </div>
                  </li>
                );
              })}
            </ol>
          </figure>
        </>
      ) : (
        <div className="mt-4 rounded-xl bg-white/5 p-4">
          <p className="font-black text-white">
            No viewings recorded for {visibleYear}.
          </p>
          <p className="mt-1 text-sm text-slate-400">
            Only viewings with a watch date appear in this recap.
          </p>
        </div>
      )}
    </section>
  );
}
