"use client";

import { useState } from "react";
import { genreLabelForKey } from "@/lib/profile-config";
import type { YearlyMovieActivity } from "@/lib/movie-watch-stats";

function canvasToBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
}

function fileSafe(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "popscore";
}

function screenTime(minutes: number) {
  if (minutes <= 0) return "—";
  const hours = minutes / 60;
  return `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} hours`;
}

export default function ShareMovieActivityButton({
  activity,
  isOwnProfile,
  username,
}: {
  activity: YearlyMovieActivity;
  isOwnProfile: boolean;
  username: string;
}) {
  const [status, setStatus] = useState("");
  const profilePath = `/profile/${encodeURIComponent(username)}?tab=stats&activityYear=${activity.year}#movie-activity`;

  const createImage = async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const context = canvas.getContext("2d");
    if (!context) return null;

    const primary = [
      ["MOVIES WATCHED", String(activity.totalWatches)],
      ["SCREEN TIME", screenTime(activity.estimatedMinutes)],
      ["AVERAGE POPSCORE", activity.averagePopScore === null ? "—" : `${activity.averagePopScore}%`],
    ];
    const secondary = [
      ["TOP GENRE", activity.topGenre ? genreLabelForKey(activity.topGenre) : "—"],
      ["REWATCHES", String(activity.rewatches)],
      ...(activity.uniqueMovies !== activity.totalWatches ? [["UNIQUE MOVIES", String(activity.uniqueMovies)]] : []),
    ];

    context.fillStyle = "#020617";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "rgba(126,34,206,.16)";
    context.fillRect(0, 0, canvas.width, 445);

    context.fillStyle = "#facc15";
    context.font = "900 44px Arial, sans-serif";
    context.fillText("POPSCORE MOVIES", 96, 140);
    context.fillStyle = "#94a3b8";
    context.font = "800 25px Arial, sans-serif";
    context.fillText(`@${username.toUpperCase()}`, 96, 192);
    context.fillStyle = "#ffffff";
    context.font = "900 82px Arial, sans-serif";
    context.fillText(`MY ${activity.year}`, 96, 300);
    context.fillText("IN MOVIES", 96, 390);

    context.fillStyle = "rgba(255,255,255,.06)";
    context.beginPath();
    context.roundRect(72, 485, 936, 186, 24);
    context.fill();

    primary.forEach(([label, value], index) => {
      const x = 96 + index * 300;
      context.fillStyle = "#94a3b8";
      context.font = "800 20px Arial, sans-serif";
      context.fillText(label, x, 548);
      context.fillStyle = index === 0 ? "#facc15" : "#ffffff";
      context.font = "900 58px Arial, sans-serif";
      context.fillText(value, x, 618, 270);
    });

    secondary.forEach(([label, value], index) => {
      const x = 96 + index * 300;
      context.fillStyle = "#94a3b8";
      context.font = "800 20px Arial, sans-serif";
      context.fillText(label, x, 806);
      context.fillStyle = "#ffffff";
      context.font = "900 35px Arial, sans-serif";
      context.fillText(value, x, 858, 270);
    });

    context.fillStyle = "#94a3b8";
    context.font = "800 20px Arial, sans-serif";
    context.fillText("YOUR MOVIE OF THE YEAR", 96, 990);
    context.fillStyle = "#ffffff";
    context.font = "900 35px Arial, sans-serif";
    const winner = activity.movieOfTheYear;
    const winnerLabel = winner
      ? `${winner.movieTitle.slice(0, 32)}${winner.movieTitle.length > 32 ? "…" : ""}  ${Math.round(winner.popscore)}%`
      : "No rated releases for this year";
    context.fillText(winnerLabel, 96, 1040);
    context.fillStyle = "#facc15";
    context.font = "900 29px Arial, sans-serif";
    context.textAlign = "center";
    context.fillText("popscoremovies.com", 540, 1242);
    context.textAlign = "start";

    return canvasToBlob(canvas);
  };

  const share = async () => {
    setStatus("Preparing your recap…");
    const blob = await createImage();
    if (!blob) {
      setStatus("Could not create the recap image.");
      return;
    }

    const url = new URL(profilePath, window.location.origin).toString();
    const file = new File([blob], `${fileSafe(username)}-${activity.year}-movie-activity.png`, { type: "image/png" });
    const shareData: ShareData = {
      files: [file],
      text: `My ${activity.year} in movies: ${activity.totalWatches} watched, ${activity.averagePopScore ?? "—"}% average PopScore.`,
      url,
    };

    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share(shareData);
        setStatus("Movie activity ready to share.");
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          setStatus("");
          return;
        }
      }
    }

    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = file.name;
    anchor.click();
    URL.revokeObjectURL(href);
    setStatus("Recap image downloaded.");
    try {
      await navigator.clipboard?.writeText(url);
      if (navigator.clipboard) setStatus("Recap image downloaded and profile link copied.");
    } catch {
      // A denied clipboard request should still leave the recap available.
    }
  };

  if (!isOwnProfile) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={activity.totalWatches === 0}
        onClick={() => void share()}
        className="inline-flex min-h-9 items-center justify-center rounded-xl border border-yellow-400/40 bg-yellow-400/10 px-2.5 text-[11px] font-black text-yellow-200 transition hover:bg-yellow-400/20 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-10 sm:px-3 sm:text-sm"
      >
        <span className="sm:hidden">Share</span>
        <span className="hidden sm:inline">
          {isOwnProfile ? "Share Recap" : "Share Activity"}
        </span>
      </button>
      {status ? <p role="status" className="max-w-52 text-right text-[10px] font-bold text-slate-400">{status}</p> : null}
    </div>
  );
}
