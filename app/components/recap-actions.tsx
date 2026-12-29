"use client";

import { useState } from "react";
import { track } from "@vercel/analytics";
import type { MonthlyCard } from "@/lib/rating-share-image";

export default function RecapActions({ data }: { data: MonthlyCard }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [include, setInclude] = useState(true);
  async function download(story: boolean) {
    setBusy(true);
    setNotice("Creating your image…");
    try {
      const { monthImage } = await import("@/lib/rating-share-image");
      const file = await monthImage(
        include ? data : { ...data, top: undefined },
        story,
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      setNotice("Image ready. Check your downloads.");
      track("monthly_recap_download", { format: story ? "story" : "portrait" });
    } catch {
      setNotice("Image export unavailable. Try sharing the text.");
    } finally {
      setBusy(false);
    }
  }
  async function share() {
    const text = [
      "PopScore · " + data.month,
      data.count + " films · " + data.viewings + " viewings",
      data.average !== null ? data.average + "% average" : "",
      include && data.top
        ? data.top.movieTitle + " · " + data.top.popscore + "%"
        : "",
      "popscoremovies.com",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      if (navigator.share) {
        await navigator.share({ text });
        track("monthly_recap_shared");
      } else {
        await navigator.clipboard.writeText(text);
        setNotice("Recap copied.");
        track("monthly_recap_copied");
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError")
        setNotice("Sharing unavailable on this device.");
    }
  }
  return (
    <div>
      {data.top && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={include}
            onChange={(e) => setInclude(e.target.checked)}
          />
          Include my top movie when sharing
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          className="min-h-11 rounded-xl bg-yellow-400 px-4 font-bold text-black"
          onClick={share}
        >
          Share recap
        </button>
        <button
          type="button"
          disabled={busy}
          className="min-h-11 rounded-xl bg-slate-800 px-3"
          onClick={() => download(false)}
        >
          Download portrait
        </button>
        <button
          type="button"
          disabled={busy}
          className="min-h-11 rounded-xl bg-slate-800 px-3"
          onClick={() => download(true)}
        >
          Download Story
        </button>
      </div>
      <p role="status" className="mt-1 text-sm">
        {notice}
      </p>
    </div>
  );
}
