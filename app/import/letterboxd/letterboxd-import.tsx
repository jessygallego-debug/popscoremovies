"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import { usePopFile } from "@/app/components/popfile-provider";
import {
  getSupabaseAccessToken,
  POPSCORE_WATCHES_UPDATED_EVENT,
  POPSCORE_WATCHLIST_UPDATED_EVENT,
} from "@/lib/profile-store";
import { notifyPopScoreUpdates } from "@/lib/popscore-store";
import type { ImportSession } from "@/lib/imports/server";
import ImportedHistory from "./imported-history";

const button =
  "inline-flex min-h-12 items-center justify-center rounded-xl bg-yellow-400 px-5 py-3 font-black text-black disabled:opacity-50";
async function requestImport(userId: string, options: RequestInit = {}) {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Sign in to import your movie history.");
  const response = await fetch("/api/imports/letterboxd", {
    ...options,
    headers: { Authorization: `Bearer ${token}`, "X-PopScore-User": userId, ...options.headers },
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      result.error || "Something interrupted the import. Try again.",
    );
  return result as ImportSession | null;
}
export default function LetterboxdImport() {
  const { user } = usePopFile();
  return <AccountImport key={user?.id ?? "signed-out"} />;
}
function AccountImport() {
  const { user, profile, isLoading } = usePopFile();
  const [session, setSession] = useState<ImportSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  const [suggestions, setSuggestions] = useState<
    { movieId: string; title: string; stars: number }[]
  >([]);
  const active = useRef(true);
  const resumePending = useRef(true);
  async function api(options: RequestInit = {}) {
    if (!active.current || !user) throw new Error("Sign in to continue.");
    const result = await requestImport(user.id, options);
    if (!active.current) throw new Error("Your account changed. Reopen the import.");
    return result;
  }
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    requestImport(user.id)
      .then((s) => {
        if (!cancelled && resumePending.current) setSession(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);
  useEffect(() => {
    if (session?.status !== "completed" || !user) return;
    let cancelled = false;
    void getSupabaseAccessToken()
      .then(async (token) => {
        const response = await fetch("/api/imports/letterboxd/suggestions", {
          headers: { Authorization: `Bearer ${token}`, "X-PopScore-User": user.id },
        });
        const rows = response.ok ? await response.json() : [];
        if (!cancelled) setSuggestions(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session?.id, session?.status, user]);

  async function run(initial: ImportSession, action: "match" | "commit") {
    let current = initial;
    while (
      active.current &&
      (action === "match"
        ? current.status === "matching"
        : current.status === "preview" || current.status === "importing")
    ) {
      setStage(
        action === "match"
          ? "Matching your movies…"
          : "Importing your watch history and favorites…",
      );
      const next = await api({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: current.id, action }),
      });
      if (!next) throw new Error("Import not found.");
      current = next;
      if (active.current) setSession(current);
    }
    if (current.status === "preview")
      track("letterboxd_import_previewed", {
        movies_found: current.summary.movies,
        unmatched_count: current.unmatched,
      });
    if (current.status === "completed") {
      notifyPopScoreUpdates();
      window.dispatchEvent(new Event(POPSCORE_WATCHES_UPDATED_EVENT));
      window.dispatchEvent(new Event(POPSCORE_WATCHLIST_UPDATED_EVENT));
      track("letterboxd_import_completed", {
        movies_imported: current.imported,
        imported_100_count: current.ratings_added,
        unmatched_count: current.unmatched,
      });
    }
  }
  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      if (!active.current) return;
      setError(
        e instanceof Error
          ? e.message
          : "Something interrupted the import. Try again.",
      );
      track("letterboxd_import_failed");
    } finally {
      if (active.current) {
        setBusy(false);
        setStage("");
      }
    }
  }
  async function upload(file: File) {
    resumePending.current = false;
    if (
      !file.name.toLowerCase().endsWith(".zip") ||
      file.size > 4 * 1024 * 1024
    ) {
      setError("Choose the original Letterboxd ZIP, up to 4 MB.");
      return;
    }
    await perform(async () => {
      track("letterboxd_import_started");
      setStage("Reading your Letterboxd library…");
      setDuplicate(false);
      const next = await api({
        method: "POST",
        headers: { "Content-Type": "application/zip" },
        body: file,
      });
      if (!next) throw new Error("No movie records were found.");
      setSession(next);
      track("letterboxd_file_uploaded", { movies_found: next.summary.movies });
      if (next.status === "completed") setDuplicate(true);
      else if (next.status === "matching") await run(next, "match");
    });
  }
  const completed = session?.status === "completed";
  const stats = session
    ? completed
      ? [
          [session.imported, "Movies imported"],
          [session.ratings_added, "Extra Buttery ratings created"],
          [session.watchlist_added, "Watchlist movies added"],
          [session.views_added, "Viewing entries imported"],
        ]
      : [
          [session.summary.watched, "Movies watched"],
          [session.summary.ratings, "Letterboxd ratings"],
          [session.summary.fiveStar, "Five-star favorites"],
          [session.summary.watchlist, "Watchlist movies"],
          [session.summary.diary, "Diary entries"],
          [session.summary.likes, "Liked movies"],
        ]
    : [];

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-10 text-white sm:py-16">
      <Link href="/profile/edit" className="text-sm font-bold text-yellow-300">
        ← My PopFile
      </Link>
      <p className="mt-8 text-sm font-black uppercase tracking-widest text-yellow-400">
        Import Movie History
      </p>
      <h1 className="mt-3 text-3xl font-black sm:text-5xl">
        {completed
          ? "Your movie history is home. 🍿"
          : session?.status === "preview"
            ? "We found your movies. 🍿"
            : "Bring your Letterboxd years with you."}
      </h1>
      <p className="mt-5 leading-7 text-slate-300">
        Already have years of movie history on Letterboxd? Import your watched
        movies, ratings, diary history, likes, and watchlist into PopScore.
      </p>
      {!user && !isLoading ? (
        <Link
          className={`${button} mt-6`}
          href="/profile/edit?returnTo=%2Fimport%2Fletterboxd"
        >
          Sign in to import
        </Link>
      ) : null}
      {user ? (
        <section className="mt-8 rounded-3xl border border-slate-700 bg-slate-950 p-5 sm:p-8">
          {!session || completed ? (
            <>
              {!completed ? (
                <>
                  <h2 className="text-xl font-black">Import from Letterboxd</h2>
                  <p className="mt-3 text-slate-300">
                    Export your data from Letterboxd, then upload the original
                    ZIP file here.
                  </p>
                </>
              ) : null}
              <details className="my-5 rounded-xl border border-slate-700 p-4">
                <summary className="cursor-pointer font-bold text-yellow-300">
                  How to Export from Letterboxd
                </summary>
                <ol className="mt-4 list-decimal space-y-2 pl-5 text-slate-300">
                  <li>
                    Sign in to Letterboxd and open{" "}
                    <a
                      className="underline"
                      href="https://letterboxd.com/settings/data/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Settings → Data
                    </a>
                    .
                  </li>
                  <li>
                    Choose Export your data and download the ZIP when it is
                    ready.
                  </li>
                  <li>Upload that ZIP here. There is no need to extract it.</li>
                </ol>
              </details>
              <label
                className="block text-sm font-bold"
                htmlFor="letterboxd-file"
              >
                {completed ? "Import a newer export" : "Import Letterboxd Data"}
              </label>
              <input
                id="letterboxd-file"
                className="mt-3 block w-full min-w-0 rounded-xl border border-slate-600 p-3 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-yellow-400 file:px-3 file:py-2 file:font-bold file:text-black"
                type="file"
                accept=".zip,application/zip"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload(file);
                  e.target.value = "";
                }}
              />
              <p className="mt-3 text-xs leading-5 text-slate-400">
                ZIP up to 4 MB. We process only supported movie data and discard
                the original archive. Existing PopScore data is merged safely.
              </p>
            </>
          ) : null}
          {session ? (
            <>
              <div className="mt-6 grid grid-cols-2 gap-3">
                {stats.map(([value, label]) => (
                  <div className="rounded-xl bg-slate-900 p-4" key={label}>
                    <p className="text-2xl font-black text-yellow-300">
                      {Number(value).toLocaleString()}
                    </p>
                    <p className="mt-1 text-sm text-slate-300">{label}</p>
                  </div>
                ))}
              </div>
              {session.status !== "matching" ? (
                <p className="mt-5 text-sm text-slate-300">
                  {session.matched.toLocaleString()} movies matched ·{" "}
                  {session.unmatched.toLocaleString()} couldn’t be matched.
                  Unmatched movie details are saved for future resolution.
                </p>
              ) : null}
              {!completed ? (
                <div className="my-6 rounded-xl border border-yellow-400/30 bg-yellow-400/10 p-4 leading-7">
                  <strong>
                    Your 5-star Letterboxd ratings will import as 100 PopScores.
                  </strong>
                  <p>
                    Other star ratings remain part of your movie history until
                    you rate those movies using PopScore. Your existing native
                    PopScores always win.
                  </p>
                </div>
              ) : null}
              {session.status === "preview" ? (
                <div className="flex flex-wrap gap-4">
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => void perform(() => run(session, "commit"))}
                  >
                    Continue Import
                  </button>
                  <button
                    className="font-bold text-slate-300"
                    disabled={busy}
                    onClick={() => setSession(null)}
                  >
                    Choose a different ZIP
                  </button>
                </div>
              ) : null}
              {!busy && ["matching", "importing"].includes(session.status) ? (
                <button
                  className={button}
                  onClick={() =>
                    void perform(() =>
                      run(
                        session,
                        session.status === "matching" ? "match" : "commit",
                      ),
                    )
                  }
                >
                  Resume import
                </button>
              ) : null}
              {completed ? (
                <div className="mt-6 flex flex-wrap gap-4">
                  <Link
                    className={button}
                    href={
                      profile ? `/profile/${profile.username}` : "/profile/edit"
                    }
                  >
                    View My PopFile
                  </Link>
                  <Link className="py-3 font-bold text-yellow-300" href="/">
                    Rate More Movies with PopScore
                  </Link>
                </div>
              ) : null}
            </>
          ) : (
            <p className="mt-6 leading-7 text-slate-300">
              Your 5-star Letterboxd ratings will import as{" "}
              <strong className="text-yellow-300">100 / Extra Buttery</strong>.
              Other ratings stay in your imported history without a numerical
              PopScore.
            </p>
          )}
          <div
            role="status"
            aria-live="polite"
            className="mt-5 text-sm text-yellow-300"
          >
            {busy
              ? `${stage} ${session?.status === "matching" ? `${session.matched + session.unmatched} of ${session.summary.movies} checked.` : ""}`
              : duplicate
                ? "You've already imported this export. No duplicate activity was created."
                : ""}
          </div>
          {busy ? (
            <p className="mt-2 text-xs text-slate-400">
              Keep this page open. If you leave, return here to resume.
            </p>
          ) : null}
          {error ? (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-red-400/30 bg-red-950/30 p-4 text-red-200"
            >
              {error}
            </p>
          ) : null}
        </section>
      ) : null}
      {completed && suggestions.length ? (
        <section className="mt-8">
          <h2 className="text-2xl font-black">
            Make your PopScore even better
          </h2>
          <p className="mt-2 text-slate-300">
            You loved these on Letterboxd. How do they score on PopScore?
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {suggestions.map((movie) => (
              <Link
                key={movie.movieId}
                className="rounded-2xl border border-slate-700 bg-slate-950 p-5"
                href={`/rate?movie=${movie.movieId}&returnTo=%2Fimport%2Fletterboxd`}
                onClick={() => track("letterboxd_rate_with_popscore_clicked")}
              >
                <p className="font-black">{movie.title}</p>
                <p className="mt-2 text-sm text-slate-400">
                  {movie.stars} stars on Letterboxd
                </p>
                <p className="mt-3 font-bold text-yellow-300">
                  Rate with PopScore →
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      {completed && user ? <ImportedHistory key={session.id} userId={user.id} /> : null}
    </main>
  );
}
