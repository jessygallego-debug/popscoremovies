"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import GenreSelector from "./genre-selector";
import LogMovieButton from "./log-movie-button";
import MoviePosterImage from "./movie-poster-image";
import ShareRatingButton from "./share-rating-button";
import SpoilerText from "./spoiler-text";
import WatchDateEditor from "./watch-date-editor";
import {
  activities,
  groupJournal,
  selectJournal,
  sorts,
  type JournalFilters,
} from "@/lib/movie-journal";
import { getPopScoreTitle } from "@/lib/popscore-presentation";
import { POPSCORE_RATINGS_UPDATED_EVENT } from "@/lib/popscore-store";
import {
  updateJournalReview,
  type UserMovieRating,
  type UserMovieWatch,
} from "@/lib/profile-store";
import {
  hasSpoiler,
  SPOILER_PREFIX,
  REVIEW_COMMENT_MAX_LENGTH,
} from "@/lib/review-comments";
import { MOVIE_GENRE_FILTERS, posterUrl } from "@/lib/tmdb";
import { movieHref } from "@/lib/urls";

const action =
  "flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-left text-sm font-bold leading-5 text-slate-200 hover:bg-white/10 hover:text-yellow-300";
const dateLabel = (date: string) =>
  new Date(date.length === 10 ? date + "T12:00:00" : date).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", year: "numeric" },
  );

function ReviewEditor({ rating }: { rating: UserMovieRating }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const original = rating.reviewComment ?? "";
  return (
    <>
      <button
        className={action}
        type="button"
        onClick={() => {
          setEditing(true);
          dialog.current?.showModal();
        }}
      >
        {original ? "Edit review" : "Add review"}
      </button>
      <dialog
        ref={dialog}
        onClose={() => setEditing(false)}
        aria-label="Movie review"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-slate-950 p-5 text-white backdrop:bg-black/75"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        {editing && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const text = String(data.get("review") ?? "").trim();
              if (
                !text &&
                original &&
                !window.confirm(
                  "Remove this review? Your score and viewing history will stay the same.",
                )
              )
                return;
              setBusy(true);
              setError("");
              try {
                await updateJournalReview(
                  rating,
                  data.has("spoiler") && text ? SPOILER_PREFIX + text : text,
                );
                window.dispatchEvent(new Event(POPSCORE_RATINGS_UPDATED_EVENT));
                dialog.current?.close();
              } catch {
                setError(
                  "Could not save this review. Check the text and try again.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <h3 className="font-black">{rating.movieTitle}</h3>
            <textarea
              name="review"
              aria-label="Review"
              className="w-full rounded-xl border border-white/15 bg-slate-900 p-3"
              rows={5}
              maxLength={REVIEW_COMMENT_MAX_LENGTH}
              defaultValue={
                hasSpoiler(original)
                  ? original.slice(SPOILER_PREFIX.length)
                  : original
              }
            />
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                name="spoiler"
                defaultChecked={hasSpoiler(original)}
              />
              Contains spoilers
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="flex justify-end gap-4">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  dialog.current?.querySelector("form")?.reset();
                  dialog.current?.close();
                }}
              >
                Cancel
              </button>
              <button
                disabled={busy}
                className="min-h-11 rounded-xl bg-yellow-400 px-4 font-bold text-black"
              >
                Save review
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

type Row = ReturnType<typeof selectJournal>[number];

function JournalMovie({
  row,
  owner,
  returnTo,
}: {
  row: Row;
  owner: boolean;
  returnTo: string;
}) {
  const { rating, watches, id, latest, rewatchCount } = row;
  const saved = watches.find((w) => w.movieMetadata?.title)?.movieMetadata;
  const [catalog, setCatalog] = useState<{
    title?: string;
    releaseDate?: string;
    posterPath?: string;
  }>({});
  const release = rating?.releaseDate || saved?.releaseDate;
  useEffect(() => {
    if (release || !/^\d+$/.test(id)) return;
    const controller = new AbortController();
    fetch("/api/movie-poster?movie=" + id + "&metadata=1", {
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : {}))
      .then((data) => {
        if (data && !controller.signal.aborted) setCatalog(data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [id, release]);
  const title =
    rating?.movieTitle || saved?.title || catalog.title || "Movie " + id;
  const releaseDate = release || catalog.releaseDate;
  const posterPath =
    rating?.posterPath || saved?.posterPath || catalog.posterPath;
  const path = movieHref({ id, title });
  const genres = rating?.genreNames.length
    ? rating.genreNames
    : (saved?.genreNames ?? (rating ? [rating.genre] : []));
  const menu = useRef<HTMLDetailsElement>(null);
  return (
    <article className="relative flex min-w-0 gap-3 py-4 sm:gap-5">
      <Link
        href={path}
        aria-label={title}
        className="relative aspect-[2/3] w-16 shrink-0 self-start overflow-hidden rounded-lg bg-slate-900 sm:w-[72px]"
      >
        <MoviePosterImage
          src={posterUrl(posterPath ?? null, "w342")}
          fallbackMovieId={id}
          alt=""
          sizes="80px"
        />
      </Link>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <div className="flex items-start justify-between gap-1">
          <h3 className="min-w-0 font-black leading-snug text-white sm:text-lg">
            <Link href={path} className="hover:text-yellow-300">
              {title}
            </Link>
            {releaseDate && (
              <span className="ml-2 text-xs font-medium text-slate-400">
                {releaseDate.slice(0, 4)}
              </span>
            )}
          </h3>
          {owner && (
            <details
              name="journal-actions"
              ref={menu}
              className="relative -my-2 shrink-0"
              onKeyDown={(event) => {
                if (
                  event.key === "Escape" &&
                  menu.current &&
                  !document.querySelector('dialog[open],[role="dialog"]')
                ) {
                  menu.current.open = false;
                  menu.current.querySelector("summary")?.focus();
                }
              }}
            >
              <summary
                aria-label={"Actions for " + title}
                className="grid size-11 cursor-pointer list-none place-items-center rounded-full text-slate-300 hover:bg-white/10 [&::-webkit-details-marker]:hidden"
              >
                •••
              </summary>
              <div className="absolute right-0 z-20 w-52 rounded-xl border border-white/15 bg-slate-900 p-1.5 shadow-xl">
                <Link
                  href={"/rate?" + new URLSearchParams({ movie: id, returnTo })}
                  className={action}
                >
                  {rating?.ratingSource === "letterboxd_import"
                    ? "Rate with PopScore"
                    : rating
                      ? "Edit rating"
                      : "Rate movie"}
                </Link>
                {rating && (
                  <>
                    <ReviewEditor key={rating.reviewComment} rating={rating} />
                    <ShareRatingButton
                      className={action}
                      movieId={id}
                      movieTitle={title}
                      popscore={rating.popscore}
                      releaseDate={releaseDate}
                      genreNames={genres}
                      posterPath={posterPath}
                      variant="menu"
                    />
                  </>
                )}
                <LogMovieButton
                  className={action}
                  defaultRewatch={watches.length > 0}
                  moviePath={path}
                  movie={{
                    movieId: id,
                    movieTitle: title,
                    releaseDate,
                    genreNames: genres,
                    posterPath,
                    runtimeMinutes: watches[0]?.runtimeMinutes,
                  }}
                />
                {watches.length === 1 && (
                  <WatchDateEditor
                    watch={watches[0]}
                    allowDelete
                    triggerLabel="Manage watch date"
                    variant="menu"
                    className={action}
                  />
                )}
              </div>
            </details>
          )}
        </div>
        {rating && (
          <p className="mt-1 text-sm font-bold text-yellow-300">
            <strong className="text-lg tabular-nums">{rating.popscore}%</strong>{" "}
            · {getPopScoreTitle(rating.popscore).label}
          </p>
        )}
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs leading-5 text-slate-400">
          {watches.length > 0 && (
            <span>
              {latest ? "Watched " + dateLabel(latest) : "Watch date unknown"}
            </span>
          )}
          {rating && (
            <span>
              {rating.ratingSource === "letterboxd_import"
                ? "Imported from Letterboxd"
                : row.ratingYear
                  ? "Rated " + dateLabel(rating.created_at)
                  : "Rated"}
            </span>
          )}
          {rewatchCount > 0 && (
            <span className="text-slate-200">
              {rewatchCount} {rewatchCount === 1 ? "rewatch" : "rewatches"}
            </span>
          )}
        </div>
        {rating?.reviewComment && (
          <p className="mt-2 text-sm leading-relaxed text-slate-200">
            <SpoilerText text={rating.reviewComment} />
          </p>
        )}
        {watches.length > 1 && (
          <details className="mt-1">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-yellow-300">
              Viewing history ({watches.length})
            </summary>
            <ol className="divide-y divide-white/10">
              {watches.map((w) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-x-2 py-1 text-xs text-slate-300"
                  key={w.id}
                >
                  <span>
                    {w.watchedDate ? dateLabel(w.watchedDate) : "Date unknown"}
                    {w.watchType === "rewatch" ? " · Rewatch" : ""}
                  </span>
                  {owner && (
                    <WatchDateEditor
                      watch={w}
                      allowDelete
                      triggerLabel="Edit date"
                      className="min-h-11"
                    />
                  )}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </article>
  );
}

export default function MovieJournal({
  ratings,
  watches,
  isOwnProfile,
  watchesUnavailable,
}: {
  ratings: UserMovieRating[];
  watches: UserMovieWatch[];
  isOwnProfile: boolean;
  watchesUnavailable: boolean;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(24);
  const { movies, years } = useMemo(
    () => groupJournal(ratings, watches),
    [ratings, watches],
  );
  const legacy = params.get("tab");
  const activity =
    params.get("activity") ||
    (legacy === "ratings"
      ? "rated"
      : legacy === "reviews"
        ? "reviewed"
        : "all");
  const sort =
    params.get("sort") ||
    (legacy === "ratings" || legacy === "reviews" ? "rated" : "watched");
  const year =
    params.get("year") ||
    (params.get("view") === "journal" ? params.get("activityYear") : "") ||
    "";
  const month = Number(params.get("journalMonth"));
  const filters: JournalFilters = {
    activity: Object.hasOwn(activities, activity)
      ? (activity as JournalFilters["activity"])
      : "all",
    sort: Object.hasOwn(sorts, sort)
      ? (sort as JournalFilters["sort"])
      : "watched",
    year: /^\d{4}$/.test(year) ? year : "",
    month:
      Number.isInteger(month) &&
      month >= 1 &&
      month <= 12
        ? String(month).padStart(2, "0")
        : "",
    genre:
      MOVIE_GENRE_FILTERS.find((g) => g.id === params.get("genre"))?.id ?? "",
  };
  const rows = selectJournal(movies, filters);
  const selected = [
    filters.activity !== "all" && activities[filters.activity],
    filters.sort !== "watched" && sorts[filters.sort],
    filters.month &&
      new Date(2000, month - 1, 1).toLocaleString("en-US", { month: "long" }),
    filters.year,
  ].filter(Boolean);
  function change(patch: Partial<JournalFilters>) {
    const url = new URL(window.location.href);
    const query = url.searchParams;
    if (query.get("tab") !== "journal") {
      query.set("activity", filters.activity);
      query.set("sort", filters.sort);
      if (filters.year) query.set("year", filters.year);
    }
    query.set("tab", "journal");
    query.delete("view");
    for (const [key, value] of Object.entries(patch)) {
      const field = key === "month" ? "journalMonth" : key;
      if (value) query.set(field, value);
      else query.delete(field);
    }
    if (query.get("activity") === "all") query.delete("activity");
    if (query.get("sort") === "watched") query.delete("sort");
    window.history.replaceState(null, "", url.href);
    setLimit(24);
  }
  const control =
    "min-h-11 w-full min-w-0 rounded-xl border border-white/15 bg-slate-950 px-2 text-sm font-semibold text-white focus-visible:outline-yellow-300 sm:w-auto";
  const controls = (
    <div
      id="journal-controls"
      className={
        (expanded ? "grid" : "hidden") +
        " mt-3 gap-2 sm:mt-0 sm:flex sm:flex-wrap"
      }
    >
      <select
        aria-label="Activity"
        className={control}
        value={filters.activity}
        onChange={(e) =>
          change({ activity: e.target.value as JournalFilters["activity"] })
        }
      >
        {Object.entries(activities).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <select
        aria-label="Sort"
        className={control}
        value={filters.sort}
        onChange={(e) =>
          change({ sort: e.target.value as JournalFilters["sort"] })
        }
      >
        {Object.entries(sorts).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <select
        aria-label="Month"
        className={control}
        value={filters.month}
        onChange={(e) => change({ month: e.target.value })}
      >
        <option value="">All Months</option>
        {Array.from({ length: 12 }, (_, index) => (
          <option key={index} value={String(index + 1).padStart(2, "0")}>
            {new Date(2000, index, 1).toLocaleString("en-US", { month: "long" })}
          </option>
        ))}
      </select>
      <select
        aria-label="Year"
        className={control}
        value={filters.year}
        onChange={(e) => change({ year: e.target.value })}
      >
        <option value="">All Years</option>
        {Array.from(new Set([...years, filters.year]))
          .filter(Boolean)
          .sort()
          .reverse()
          .map((value) => (
            <option key={value}>{value}</option>
          ))}
      </select>
    </div>
  );
  return (
    <section
      aria-labelledby="journal-title"
      className="min-w-0 text-white"
      onPointerDown={(e) => {
        const open = e.currentTarget.querySelector<HTMLDetailsElement>(
          'details[name="journal-actions"][open]',
        );
        if (
          open &&
          !open.contains(e.target as Node) &&
          !(e.target as Element).closest('[role="dialog"]')
        )
          open.open = false;
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="journal-title" className="text-2xl font-black sm:text-3xl">
          Movie Journal
        </h2>
        <span role="status" className="text-sm text-slate-400">
          {rows.length} {rows.length === 1 ? "movie" : "movies"}
        </span>
      </div>
      <GenreSelector
        showSelected
        allLabel="All Genres"
        active={filters.genre || undefined}
        onSelect={(genre) => change({ genre: genre ?? "" })}
        className="mt-4"
        toolbarClassName="grid grid-cols-[1fr_auto] items-center gap-x-2 sm:flex sm:flex-wrap sm:gap-3"
        afterToggle={
          <>
            <button
              type="button"
              className="min-h-11 rounded-full border border-white/15 px-4 text-sm font-bold sm:hidden"
              aria-expanded={expanded}
              aria-controls="journal-controls"
              onClick={() => setExpanded(!expanded)}
            >
              Filters{selected.length ? " (" + selected.length + ")" : ""}
            </button>
            <div className="col-span-2 min-w-0">{controls}</div>
          </>
        }
      />
      {(selected.length > 0 || filters.genre) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-300">
          <span>{selected.join(" · ")}</span>
          <button
            className="min-h-11 font-bold text-yellow-300"
            type="button"
            onClick={() =>
              change({
                activity: "all",
                sort: "watched",
                genre: "",
                year: "",
                month: "",
              })
            }
          >
            Clear Filters
          </button>
        </div>
      )}
      {watchesUnavailable && (
        <p role="alert">Viewing history is temporarily unavailable.</p>
      )}
      <div className="mt-3 divide-y divide-white/10 border-t border-white/10">
        {rows.slice(0, limit).map((row) => (
          <JournalMovie
            key={row.id}
            row={row}
            owner={isOwnProfile}
            returnTo={pathname + "?" + params.toString()}
          />
        ))}
      </div>
      {!rows.length && (
        <p className="py-12 text-center text-slate-300">
          {movies.length
            ? "No movies match these filters."
            : "No movies logged or rated yet."}
        </p>
      )}
      {rows.length > limit && (
        <button
          type="button"
          className="min-h-11 font-bold text-yellow-300"
          onClick={() => setLimit(limit + 24)}
        >
          Show more movies
        </button>
      )}
    </section>
  );
}
