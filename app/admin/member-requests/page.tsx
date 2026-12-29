"use client";
import { useState } from "react";
import { getSupabaseAccessToken } from "@/lib/profile-store";
import { usePopFile } from "@/app/components/popfile-provider";
type Ticket = {
  id: string;
  owner_id: string;
  kind: string;
  subject: string;
  status: string;
  created_at: string;
};
const states = ["open", "reviewing", "resolved", "dismissed"];
export default function Requests() {
  const { user } = usePopFile();
  return (
    <main className="mx-auto w-full max-w-3xl p-5 text-slate-100">
      <h1 className="text-3xl font-black">Member requests</h1>
      {user ? (
        <Queue key={user.id} />
      ) : (
        <p>Sign in with an administrator account.</p>
      )}
    </main>
  );
}
function Queue() {
  const [rows, setRows] = useState<Ticket[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("open");
  async function load(next: string, ticket?: Ticket, status?: string) {
    setBusy(true);
    setRows([]);
    setFilter(next);
    setNotice("");
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw Error("Sign in first.");
      const headers = {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      };
      const path = "/api/admin/member-requests";
      if (ticket) {
        const response = await fetch(path, {
          headers,
          method: "PATCH",
          body: JSON.stringify({ id: ticket.id, from: ticket.status, status }),
        });
        if (!response.ok)
          throw Error("Update failed. Refresh before trying again.");
      }
      const result = await fetch(path + "?status=" + next, {
        headers,
        cache: "no-store",
      });
      if (!result.ok) throw Error("Access denied or queue unavailable.");
      const data: Ticket[] = await result.json();
      setRows(data);
      setNotice(
        data.length ? "Oldest first · up to 50 requests" : "No requests here.",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Queue unavailable.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <p className="my-4">
        Status updates record review progress only. Verify identities separately
        before processing deletion requests.
      </p>
      <div className="flex flex-wrap gap-3">
        {states.map((s) => (
          <button
            key={s}
            disabled={busy}
            className="min-h-11 rounded-lg bg-slate-800 px-3 capitalize aria-pressed:text-yellow-300"
            aria-pressed={filter === s}
            onClick={() => load(s)}
          >
            {s}
          </button>
        ))}
      </div>
      <p role="status">{busy ? "Loading…" : notice}</p>
      {rows.map((r) => (
        <article
          key={r.id}
          className="my-3 space-y-2 rounded-xl bg-slate-900 p-4"
        >
          <h2 className="font-bold capitalize">
            {r.kind} · {new Date(r.created_at).toLocaleString()}
          </h2>
          <p className="break-all text-sm">Member {r.owner_id}</p>
          <p className="wrap-anywhere">{r.subject}</p>
          {states
            .filter((s) => s !== r.status)
            .map((s) => (
              <button
                className="mr-4 min-h-11 text-yellow-300"
                disabled={busy}
                key={s}
                onClick={() => load(filter, r, s)}
              >
                Mark {s}
              </button>
            ))}
        </article>
      ))}
    </section>
  );
}
