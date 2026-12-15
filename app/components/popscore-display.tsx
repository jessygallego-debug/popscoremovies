"use client";

import Image from "next/image";
import { getPopScoreTitle } from "@/lib/popscore-presentation";
import { useEffect, useState } from "react";
import EmojiIcon from "@/app/components/emoji-icon";
import { getCommunityPopScore, getPopScore, subscribeToPopScoreUpdates } from "@/lib/popscore-store";

type PopScoreDisplayProps = {
  movieId: string;
  className?: string;
  compactOnDesktop?: boolean;
  showNumericScore?: boolean;
  initialScore?: { score: number; count: number } | null;
  variant?: "inline" | "card" | "posterBadge" | "detail";
};


export default function PopScoreDisplay({
  movieId,
  className,
  compactOnDesktop = false,
  showNumericScore = true,
  initialScore = null,
  variant = "inline",
}: PopScoreDisplayProps) {
  const [score, setScore] = useState<Awaited<ReturnType<typeof getPopScore>>>(
    initialScore
  );

  const [communityStatus, setCommunityStatus] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    let isCurrent = true;

    const updateScore = () => {
      const load = variant === "detail" ? getCommunityPopScore : getPopScore;
      load(movieId)
        .then((nextScore) => {
          if (isCurrent) {
            setScore(nextScore);
            setCommunityStatus("ready");
          }
        })
        .catch(() => {
          if (isCurrent) {
            setCommunityStatus("unavailable");
            if (variant !== "detail") setScore(null);
          }
        });
    };

    updateScore();

    const unsubscribe = subscribeToPopScoreUpdates(updateScore);

    return () => {
      isCurrent = false;
      unsubscribe();
    };
  }, [movieId, variant]);

  if (variant === "detail") {
    const rating = score?.count ? score : null;
    const title = rating ? getPopScoreTitle(rating.score) : null;
    return (
      <div className="inline-flex max-w-full items-center gap-2 rounded-xl border border-yellow-400/25 bg-black/60 px-2 py-1.5 sm:px-3 sm:py-2">
        {title ? (
          <Image src={title.iconSrc} alt="" width={28} height={28} className="shrink-0 object-contain" />
        ) : (
          <EmojiIcon emoji="🍿" size={24} />
        )}
        <div className="min-w-0 leading-tight">
          <p className="text-sm font-black text-yellow-300">
            {rating ? `Community PopScore ${rating.score}%` : communityStatus === "ready" ? "No community ratings yet" : "Community PopScore"}
          </p>
          <p className="text-xs font-semibold text-gray-200">
            {rating && title
              ? (rating.count === 1 ? "Early score · 1 rating" : `${title.label} · ${rating.count} ratings`)
              : communityStatus === "ready" ? "Be the first to rate" : communityStatus === "loading" ? "Loading ratings…" : "Rating count unavailable"}
          </p>
        </div>
      </div>
    );
  }

  if (variant === "posterBadge") {
    return (
      <span
        className={
          className ??
          "flex h-14 w-14 items-center justify-center rounded-full border-2 border-yellow-400 bg-black/75 text-center text-xl font-black text-white shadow-lg shadow-yellow-400/20"
        }
      >
        <span className="leading-none text-white">{score ? score.score : "NR"}</span>
      </span>
    );
  }

  if (variant === "card" && !showNumericScore) {
    const title = score ? getPopScoreTitle(score.score) : null;

    return (
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-yellow-400/10">
          {title ? (
            <Image
              src={title.iconSrc}
              alt=""
              width={24}
              height={24}
              className="object-contain"
            />
          ) : (
            <EmojiIcon emoji="🍿" label="Not rated yet" size={24} />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold leading-tight text-white">
            {title?.label ?? "Not rated yet"}
          </p>
          <p className="mt-0.5 text-[10px] font-medium leading-tight text-slate-400">
            {score
              ? `${score.count} ${score.count === 1 ? "rating" : "ratings"}`
              : "Be the first!"}
          </p>
        </div>
      </div>
    );
  }

  if (!score && variant === "card") {
    return (
      <div
        className={`flex items-center gap-2 sm:gap-3 ${
          compactOnDesktop ? "lg:gap-2" : ""
        }`}
      >
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-yellow-400/20 bg-yellow-400/10 text-xl sm:h-12 sm:w-12 sm:text-2xl ${
            compactOnDesktop ? "lg:h-9 lg:w-9 lg:text-xl" : ""
          }`}
        >
          <EmojiIcon emoji="🍿" label="Not rated yet" size={32} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-col items-start leading-tight sm:flex-row sm:items-baseline sm:gap-2">
            <span
              className={`text-xl font-black text-yellow-400 sm:text-2xl ${
                compactOnDesktop ? "lg:text-xl" : ""
              }`}
            >
              NR
            </span>
            <span className="max-w-full text-sm font-black leading-tight text-white">
              Not rated yet
            </span>
          </div>
          <p
            className={`mt-1 text-[11px] font-bold text-slate-500 sm:text-xs ${
              compactOnDesktop ? "lg:mt-0.5 lg:text-[10px]" : ""
            }`}
          >
            Be the first!
          </p>
        </div>
      </div>
    );
  }

  if (!score) {
    return (
      <p className={className ?? "mt-1 text-sm font-bold text-yellow-400"}>
        PopScore: Not rated yet
      </p>
    );
  }

  const popScoreTitle = getPopScoreTitle(score.score);
  if (variant === "card") {
    return (
      <div
        className={`flex items-center gap-2 sm:gap-3 ${
          compactOnDesktop ? "lg:gap-2" : ""
        }`}
      >
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-yellow-400/20 bg-yellow-400/10 sm:h-12 sm:w-12 ${
            compactOnDesktop ? "lg:h-9 lg:w-9" : ""
          }`}
        >
          <span
            className={`relative block h-8 w-8 sm:h-10 sm:w-10 ${
              compactOnDesktop ? "lg:h-7 lg:w-7" : ""
            }`}
          >
            <Image
              src={popScoreTitle.iconSrc}
              alt={`${popScoreTitle.label} PopScore icon`}
              fill
              sizes="(min-width: 640px) 40px, 32px"
              className="object-contain"
            />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-col items-start leading-tight sm:flex-row sm:items-baseline sm:gap-2">
            <span
              className={`text-xl font-black text-yellow-400 sm:text-2xl ${
                compactOnDesktop ? "lg:text-xl" : ""
              }`}
            >
              {showNumericScore ? `${score.score}%` : "Rated"}
            </span>
            <span className="max-w-full whitespace-normal break-words text-sm font-black leading-tight text-white">
              {popScoreTitle.label}
            </span>
          </div>
          <p
            className={`mt-1 text-[11px] font-bold text-slate-500 sm:text-xs ${
              compactOnDesktop ? "lg:mt-0.5 lg:text-[10px]" : ""
            }`}
          >
            {score.count} {score.count === 1 ? "Rating" : "Ratings"}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={className ?? "mt-1 text-sm font-bold text-yellow-400"}>
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-yellow-400/10">
          <span className="relative block h-7 w-7">
            <Image
              src={popScoreTitle.iconSrc}
              alt={`${popScoreTitle.label} PopScore icon`}
              fill
              sizes="28px"
              className="object-contain"
            />
          </span>
        </span>
        <span>
          PopScore: {showNumericScore ? `${score.score}% - ` : ""}
          {popScoreTitle.label} ({score.count}{" "}
          {score.count === 1 ? "rating" : "ratings"})
        </span>
      </div>
    </div>
  );
}
