"use client";

import { useState } from "react";
import { hasSpoiler, SPOILER_PREFIX } from "@/lib/review-comments";

export default function SpoilerText({ text }: { text: string }) {
  const [revealed, setRevealed] = useState<string>();
  if (!hasSpoiler(text)) return <>{text}</>;
  const visible = revealed === text;
  return (
    <span data-nosnippet="">
      <button
        type="button"
        aria-expanded={visible}
        className="min-h-11 font-bold text-yellow-300"
        onClick={() => setRevealed(visible ? undefined : text)}
      >
        {visible ? "Hide Spoiler" : "Reveal Spoiler"}
      </button>
      {visible && (
        <span className="block break-words">
          {text.slice(SPOILER_PREFIX.length)}
        </span>
      )}
    </span>
  );
}
