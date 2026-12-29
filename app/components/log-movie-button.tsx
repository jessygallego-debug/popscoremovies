"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { usePopFile } from "@/app/components/popfile-provider";
import { logUserMovieViewing, movieWatchDateKey, type MovieMeta } from "@/lib/profile-store";

export default function LogMovieButton({ movie, moviePath, className, defaultRewatch = false }: {
  defaultRewatch?: boolean;
  movie: MovieMeta;
  moviePath: string;
  className: string;
}) {
  const { user, isLoading } = usePopFile();
  const dialog = useRef<HTMLDialogElement>(null);
  const requestId = useRef("");
  const pending = useRef(false);
  const [date, setDate] = useState("");
  const [rewatch, setRewatch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const watch = await logUserMovieViewing({
        movie, watchedDate: date, rewatch, requestId: requestId.current, expectedUserId: user.id,
      });
      if (!watch) throw new Error("Could not confirm the viewing. Please try again.");
      dialog.current?.close();
      setNotice(rewatch ? "Rewatch logged." : "Viewing logged.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not log the viewing. Please try again.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  if (!user && !isLoading) return <Link className={className}
    href={`/profile/edit?${new URLSearchParams({ mode: "signin", returnTo: moviePath })}`}>Log viewing</Link>;

  return <div>
    <button type="button" className={className} disabled={isLoading || saving} aria-haspopup="dialog" onClick={() => {
      requestId.current = crypto.randomUUID();
      setDate(movieWatchDateKey());
      setRewatch(defaultRewatch);
      setError("");
      setNotice("");
      dialog.current?.showModal();
    }}>{defaultRewatch ? "Log rewatch" : "Log viewing"}</button>
    <dialog ref={dialog} aria-label={`Log a viewing of ${movie.movieTitle}`} className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-white/20 bg-slate-950 p-5 text-white backdrop:bg-black/75"
      onCancel={event => { if (pending.current) event.preventDefault(); }}>
      <form onSubmit={submit} className="space-y-4">
        <h2 className="text-xl font-black">Log a viewing</h2>
        <p className="text-sm text-slate-300">This viewing appears in your Movie Journal.</p>
        <label className="block text-sm font-bold">Watched date
          <input autoFocus type="date" required value={date} max={movieWatchDateKey()}
            className="mt-1 block min-h-11 w-full rounded-lg border border-white/25 bg-slate-900 px-3" onChange={event => setDate(event.target.value)} />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={rewatch} onChange={event => setRewatch(event.target.checked)} /> This was a rewatch
        </label>
        {error && <p role="alert" className="text-sm text-yellow-200">{error}</p>}
        <div className="flex gap-3">
          <button type="submit" disabled={saving} className="min-h-11 rounded-lg bg-yellow-400 px-4 font-black text-black">{saving ? "Logging…" : "Save viewing"}</button>
          <button type="button" disabled={saving} className="min-h-11 px-3 text-sm" onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
    {notice && <p role="status" className="mt-1 text-sm text-slate-200">{notice}</p>}
  </div>;
}
