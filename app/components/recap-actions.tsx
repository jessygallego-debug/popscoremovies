"use client";

import { useState } from "react";
import { track } from "@vercel/analytics";
import type { MonthlyCard } from "@/lib/rating-share-image";

export default function RecapActions({ data }: { data: MonthlyCard }) {
  const [notice, setNotice] = useState("");
  async function share() {
    const text = [
      "PopScore · " + data.month,
      data.count + " films · " + data.viewings + " viewings",
      data.average !== null ? data.average + "% average" : "",
      data.top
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

        <button
          type="button"
          className="min-h-11 rounded-xl bg-yellow-400 px-4 font-bold text-black"
          onClick={share}
        >
          Share recap
        </button>
      <p role="status" className="mt-1 text-sm">
        {notice}
      </p>
    </div>
  );
}
