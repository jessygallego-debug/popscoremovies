"use client";

import { useEffect, useState } from "react";
import { getSupabaseAccessToken } from "@/lib/profile-store";

type Settings = { enabled: boolean; country: string; provider_ids: number[] } | null;

async function preferencesRequest(method: "GET" | "PUT", body?: object, signal?: AbortSignal) {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Sign in again to manage your alerts.");
  return fetch("/api/watchlist-alerts", {
    method, signal, cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

export default function WatchlistAlertPilot({ userId, country, services }: { userId: string; country: string; services: number[] }) {
  const [settings, setSettings] = useState<Settings>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void preferencesRequest("GET", undefined, controller.signal).then(async response => {
      if (response.ok) {
        const value = await response.json() as Settings;
        if (!controller.signal.aborted) setSettings(value);
      }
    }).catch(() => undefined);
    return () => controller.abort();
  }, []);

  if (settings === undefined) return null;
  const enabled = Boolean(settings?.enabled);
  const changed = settings?.country !== country || !settings?.provider_ids.every(id => services.includes(id)) ||
    settings.provider_ids.length !== services.length;

  async function save(value: boolean) {
    setSaving(true);
    setMessage("");
    try {
      const response = await preferencesRequest("PUT", { expectedUserId: userId, enabled: value, country, services });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? "Could not save alert preferences.");
      }
      setSettings(await response.json() as Settings);
      setMessage(value ? "Pilot alerts are on." : "Pilot alerts are off.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save alert preferences.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="mb-4 rounded-xl border border-white/15 p-3" aria-labelledby="watchlist-alerts">
    <h2 id="watchlist-alerts" className="text-sm font-bold">New streaming alerts · Preview pilot</h2>
    <p className="mt-1 text-xs text-slate-300">Opt in to preview alerts when a saved movie becomes included with one of your selected subscriptions. This pilot queues previews without sending email.</p>
    {enabled && <p className="mt-1 text-xs text-slate-300">Tracking {settings?.provider_ids.length} services in {settings?.country}.</p>}
    <div className="mt-1 flex flex-wrap gap-3">
      <button type="button" disabled={saving || (!enabled && !services.length)} onClick={() => void save(!enabled)}
        className="min-h-11 text-sm font-bold text-yellow-300 underline disabled:opacity-50">
        {enabled ? "Turn off pilot alerts" : "Opt in to pilot alerts"}
      </button>
      {enabled && changed && services.length > 0 && <button type="button" disabled={saving} onClick={() => void save(true)}
        className="min-h-11 text-sm font-bold text-yellow-300 underline">Use current country and services</button>}
    </div>
    {!services.length && !enabled && <p className="text-xs text-slate-300">Select services in Streaming Picks to opt in.</p>}
    {message && <p role="status" className="text-xs text-slate-300">{message}</p>}
  </section>;
}
