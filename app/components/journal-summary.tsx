"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { track } from "@vercel/analytics";
import { monthInMovies } from "@/lib/movie-dna";
import {
  getJournalDates,
  movieWatchDateKey,
  POPSCORE_WATCHES_UPDATED_EVENT,
  type UserMovieRating,
} from "@/lib/profile-store";

export default function JournalSummary({
  owner,
  username,
  ratings,
}: {
  owner: string;
  username: string;
  ratings: UserMovieRating[];
}) {
  const today = new Date();
  const year = today.getFullYear();
  const month = movieWatchDateKey(today).slice(0, 7);
  const prior = movieWatchDateKey(
    new Date(year, today.getMonth() - 1, 1),
  ).slice(0, 7);
  const storageKey = "popscore:journal:" + owner;
  const [dates, setDates] =
    useState<Awaited<ReturnType<typeof getJournalDates>>>();
  const [goal, setGoal] = useState(0);
  const [remind, setRemind] = useState(false);
  const [dismissed, setDismissed] = useState("");
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    const from = prior.startsWith(String(year))
      ? year + "-01-01"
      : prior + "-01";
    function load() {
      void getJournalDates(owner, from, year + 1 + "-01-01")
        .then((rows) => {
          if (active) setDates(rows);
        })
        .catch(() => {
          if (active) setDates(undefined);
        });
    }
    load();
    queueMicrotask(() => {
      if (!active) return;
      try {
        const prefs = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
        if (
          prefs.year === year &&
          Number.isInteger(prefs.goal) &&
          prefs.goal > 0 &&
          prefs.goal <= 9999
        )
          setGoal(prefs.goal);
        setRemind(prefs.remind === true);
        setDismissed(prefs.dismissed ?? "");
      } catch {
        setMessage("Browser preferences unavailable.");
      }
      setReady(true);
    });
    window.addEventListener(POPSCORE_WATCHES_UPDATED_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(POPSCORE_WATCHES_UPDATED_EVENT, load);
    };
  }, [month, prior, owner, storageKey, year]);
  function save(target: number, enabled: boolean, last: string) {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          year,
          goal: target,
          remind: enabled,
          dismissed: last,
        }),
      );
      setGoal(target);
      setRemind(enabled);
      setDismissed(last);
      setMessage("Saved on this browser.");
    } catch {
      setMessage("Could not save on this browser.");
    }
  }
  const { average, topMovie } = monthInMovies(ratings, [], today);
  const films = (prefix: string) =>
    new Set(
      dates
        ?.filter((row) => row.watched_date.startsWith(prefix))
        .map((row) => row.movie_id),
    ).size;
  const url = "/profile/" + encodeURIComponent(username) + "?tab=stats";
  return (
    <section className="mx-auto mb-4 max-w-3xl rounded-2xl border border-white/10 bg-slate-900/75 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">
          {today.toLocaleString("en-US", { month: "long" })} in movies
        </h2>
        <button
          className="min-h-11 rounded-full bg-yellow-400 px-4 text-sm font-bold text-black"
          onClick={() =>
            document
              .querySelector<HTMLInputElement>(
                '#rate-movie-search input[name="query"]',
              )
              ?.focus()
          }
        >
          Rate a movie
        </button>
      </div>
      <p className="mt-2 text-sm text-slate-200">
        {dates
          ? films(month) +
            (films(month) === 1
              ? " unique film watched"
              : " unique films watched")
          : "Viewing total unavailable"}{" "}
        ·{" "}
        {average === null
          ? "No new PopScore ratings"
          : average + "% average score"}
      </p>
      {topMovie && (
        <p className="mt-1 break-words text-sm">
          Highest rated · {topMovie.movieTitle} · {topMovie.popscore}%
        </p>
      )}
      {goal > 0 && dates && (
        <p className="mt-2 text-sm">
          {year} goal · {films(String(year))} of {goal} unique films watched
        </p>
      )}
      <Link
        className="inline-flex min-h-11 items-center font-bold text-yellow-300"
        href={url + "#month-in-movies"}
        onClick={() => track("monthly_recap_opened")}
      >
        Open my journal →
      </Link>
      {ready && remind && dismissed !== prior && dates && films(prior) > 0 && (
        <aside className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-800 px-3">
          <Link
            className="py-3 font-bold text-yellow-300"
            onClick={() => save(goal, true, prior)}
            href={url + "&month=" + prior + "#month-in-movies"}
          >
            Your{" "}
            {new Date(prior + "-01T12:00:00").toLocaleString("en-US", {
              month: "long",
            })}{" "}
            recap is ready
          </Link>
          <button className="min-h-11" onClick={() => save(goal, true, prior)}>
            Dismiss
          </button>
        </aside>
      )}
      {ready && (
        <details>
          <summary className="cursor-pointer py-3 text-sm text-slate-300">
            Annual goal & reminders
          </summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save(Number(f.get("target")), f.has("reminder"), dismissed);
            }}
            className="space-y-2 text-sm"
          >
            <label className="block">
              Unique films to watch in {year}{" "}
              <input
                className="min-h-11 w-24 rounded-lg bg-black px-2"
                name="target"
                type="number"
                min={1}
                max={9999}
                defaultValue={goal || ""}
              />
            </label>
            <p>
              Only dated viewings count. Rewatches count once per film. Clear
              the goal to opt out.
            </p>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="reminder" defaultChecked={remind} />
              Show a monthly recap reminder on this browser
            </label>
            <button className="min-h-11 rounded-xl bg-slate-700 px-3">
              Save preferences
            </button>
            <p role="status">{message}</p>
          </form>
        </details>
      )}
    </section>
  );
}
