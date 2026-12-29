"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import MoviePosterImage from "@/app/components/movie-poster-image";
import ProfileMenu from "@/app/components/profile-menu";
import RatingInfoPopover from "@/app/components/rating-info-popover";
import ShareRatingButton from "@/app/components/share-rating-button";
import WatchDateEditor from "@/app/components/watch-date-editor";
import {
  getCurrentProfile,
  getCurrentUser,
  getProfileByUserId,
  getUserRatings,
  getSupabaseAccessToken,
  POPSCORE_WATCHES_UPDATED_EVENT,
  movieWatchDateKey,
  removeFromWatchlist,
  saveMovieRatingGenreVote,
  type SavedUserMovieRating,
  type UserMovieWatch,
  type UserMovieRatingSource,
} from "@/lib/profile-store";
import { ratingInfoForKey } from "@/lib/rating-info-copy";
import { posterUrl } from "@/lib/tmdb";
import {
  GENRE_RATING_CONFIGS,
  type GenreKey as RatingGenreKey,
} from "@/lib/genre-rating-config";
import { notifyPopScoreUpdates } from "@/lib/popscore-store";
import { calculateRatingScore, isRatingDraftExpired, parseRatingDraft, ratingDraftKey, ratingQuestionVersion, updateRatingDraft, type RatingDraft } from "@/lib/rating-draft";
import {
  REVIEW_COMMENT_MAX_LENGTH, SPOILER_PREFIX,
  validateReviewComment,
} from "@/lib/review-comments";
import { checkAchievementEmails } from "@/lib/achievement-email-notifications";
import { movieHref } from "@/lib/urls";

const genreConfigs = GENRE_RATING_CONFIGS;

const scoreOptions = [
  {
    value: 1,
    iconSrc: "/rating-icons/burnt.png",
    label: "Burnt",
    description: "Bad",
  },
  {
    value: 2,
    iconSrc: "/rating-icons/salty.png",
    label: "Salty",
    description: "Meh",
  },
  {
    value: 3,
    iconSrc: "/rating-icons/fresh-popcorn.png",
    label: "Fresh",
    description: "Good",
  },
  {
    value: 4,
    iconSrc: "/rating-icons/buttery.png",
    label: "Buttery",
    description: "Great",
  },
  {
    value: 5,
    iconSrc: "/rating-icons/extra-buttery-v2.png",
    label: "Extra Buttery",
    description: "Amazing",
  },
];

export type GenreKey = RatingGenreKey;

type GenreEntry = [GenreKey, (typeof genreConfigs)[GenreKey]];

type RateClientProps = {
  movieId?: string;
  resumeId?: string;
  entrySource?: string;
  movieGenreNames?: string[];
  moviePosterPath?: string | null;
  movieReleaseDate?: string | null;
  initialGenre: GenreKey;
  genreChoiceOptions?: GenreKey[];
  lockGenre: boolean;
  movieTitle?: string;
  ratingSource?: UserMovieRatingSource;
  returnTo?: string;
  submitReturnTo?: string;
};

function getPopRating(score: number) {
  if (score >= 90) {
    return {
      iconSrc: "/rating-icons/extra-buttery-v2.png",
      label: "Extra Buttery",
      description: "Amazing",
    };
  }

  if (score >= 75) {
    return {
      iconSrc: "/rating-icons/buttery.png",
      label: "Buttery",
      description: "Great",
    };
  }

  if (score >= 60) {
    return {
      iconSrc: "/rating-icons/fresh-popcorn.png",
      label: "Fresh",
      description: "Good",
    };
  }

  if (score >= 40) {
    return {
      iconSrc: "/rating-icons/salty.png",
      label: "Salty",
      description: "Meh",
    };
  }

  return {
    iconSrc: "/rating-icons/burnt.png",
    label: "Burnt",
    description: "Bad",
  };
}

export function isGenreKey(value: string | undefined): value is GenreKey {
  return Boolean(value && value in genreConfigs);
}

function movieReleaseYear(value?: string | null) {
  return value?.split("-")[0] ?? "";
}

function watchedDateLabel(value: string) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  if (value === movieWatchDateKey(today)) return "Watched today";
  if (value === movieWatchDateKey(yesterday)) return "Watched yesterday";
  return `Watched ${new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  }).format(new Date(`${value}T12:00:00Z`))}`;
}

function addRecentlyRatedMovie(path: string, movieId: string) {
  const url = new URL(path, "https://popscore.local");
  url.searchParams.set("ratedMovie", movieId);

  return `${url.pathname}${url.search}${url.hash}`;
}

export default function RateClient({
  movieId,
  resumeId,
  entrySource,
  movieGenreNames,
  moviePosterPath,
  movieReleaseDate,
  initialGenre,
  genreChoiceOptions = [],
  lockGenre,
  movieTitle,
  ratingSource,
  returnTo = "/",
  submitReturnTo,
}: RateClientProps) {
  const [selectedGenre, setSelectedGenre] = useState<GenreKey>(initialGenre);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [spoiler, setSpoiler] = useState(false);
  const reviewLimit = REVIEW_COMMENT_MAX_LENGTH - (spoiler ? SPOILER_PREFIX.length : 0);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewCommentError, setReviewCommentError] = useState("");
  const [submittedScore, setSubmittedScore] = useState<number | null>(null);
  const [submittedWatch, setSubmittedWatch] = useState<UserMovieWatch | null>(null);
  const [submitMessage, setSubmitMessage] = useState("");

  const [preview, setPreview] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [account, setAccount] = useState<{ id: string | null; hasProfile: boolean }>();
  const [draftMessage, setDraftMessage] = useState("");
  const [saveResult, setSaveResult] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);
  const started = useRef(false);
  const completed = useRef(false);
  const activeDraft = useRef<RatingDraft | null>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const answerForm = useRef<HTMLDivElement>(null);
  const genreOptions = JSON.stringify(genreChoiceOptions);
  const answerCount = Object.keys(ratings).length;

  useEffect(() => {
    let current = true;
    async function restore() {
      const user = await getCurrentUser();
      const profile = user ? await getProfileByUserId(user.id) : null;
      if (!current) return;
      const owner = user?.id ?? null;
      setAccount({ id: owner, hasProfile: Boolean(profile) });
      if (!movieId) return;
      const alternatives = JSON.parse(genreOptions) as GenreKey[];
      const allowedGenres = alternatives.length > 1 ? alternatives : [initialGenre];
      try {
        const ownKey = ratingDraftKey(movieId, owner);
        const guestKey = ratingDraftKey(movieId, null);
        const readDraft = (key: string, draftOwner: string | null) =>
          parseRatingDraft(localStorage.getItem(key), movieId, draftOwner, allowedGenres, returnTo, undefined, entrySource);
        const ownDraft = readDraft(ownKey, owner);
        let restored = resumeId ? (ownDraft?.id === resumeId ? ownDraft : null) : ownDraft;
        if (resumeId && !restored && owner && !ownDraft) {
          const claimGuestDraft = () => {
            if (!current) return null;
            const currentDraft = readDraft(ownKey, owner);
            if (currentDraft) return currentDraft.id === resumeId ? currentDraft : null;
            const guestDraft = readDraft(guestKey, null);
            if (guestDraft?.id !== resumeId) return null;
            const claimed = { ...guestDraft, owner };
            localStorage.setItem(ownKey, JSON.stringify(claimed));
            localStorage.removeItem(guestKey);
            return claimed;
          };
          restored = navigator.locks ? await navigator.locks.request(guestKey, claimGuestDraft) : claimGuestDraft();
        }
        if (!current) return;
        if (restored) {
          activeDraft.current = restored;
          setSelectedGenre(restored.genre);
          setRatings(restored.answers);
          setPreview(restored.preview);
          started.current = Object.keys(restored.answers).length > 0;
        } else if (resumeId || localStorage.getItem(ownKey)) {
          setDraftMessage("That draft is unavailable in this browser or account, has expired, or uses different questions. You can start again below.");
        }
      } catch {
        setDraftMessage("This browser could not restore the draft. You can answer the questions again.");
      }
    }
    void restore().catch(() => {
      if (current) setDraftMessage("Could not check your sign-in. Refresh before saving.");
    });
    return () => { current = false; };
  }, [entrySource, genreOptions, initialGenre, movieId, resumeId, returnTo]);

  function keepDraft(genre: GenreKey, answers: Record<string, number>, showPreview: boolean) {
    if (!movieId || !account) return null;
    const draft = updateRatingDraft(activeDraft.current, {
      movieId, owner: account.id, genre, answers, preview: showPreview, returnTo, entrySource,
    });
    activeDraft.current = draft;
    try {
      localStorage.setItem(ratingDraftKey(movieId, account.id), JSON.stringify(draft));
      setDraftMessage("");
      return draft;
    } catch {
      setDraftMessage("This browser could not keep your draft. Allow site storage to resume after signing in.");
      return null;
    }
  }

  const currentGenre = genreConfigs[selectedGenre];
  const score = calculateRatingScore(selectedGenre, ratings);
  const popScore = score ?? 0;
  const hasSubmittedScore = submittedScore !== null;

  const genresToShow: GenreEntry[] = genreChoiceOptions.length > 1
    ? genreChoiceOptions.map((genre) => [genre, genreConfigs[genre]])
    : lockGenre
      ? [[selectedGenre, currentGenre]]
      : (Object.entries(genreConfigs) as GenreEntry[]);
  const detailExitHref =
    movieId && movieTitle
      ? `${movieHref({
          id: movieId,
          title: movieTitle,
        })}?returnTo=${encodeURIComponent(returnTo)}`
      : returnTo;
  const exitHref = submitReturnTo ?? detailExitHref;
  const submitHref = submitReturnTo ?? detailExitHref;
  const completedExitHref =
    hasSubmittedScore && ratingSource === "movie_match" && movieId
      ? addRecentlyRatedMovie(exitHref, movieId)
      : exitHref;
  const completedSubmitHref =
    hasSubmittedScore && ratingSource === "movie_match" && movieId
      ? addRecentlyRatedMovie(submitHref, movieId)
      : submitHref;
  const popRating = getPopRating(popScore);
  const moviePosterSrc = posterUrl(moviePosterPath ?? null);
  const releaseYear = movieReleaseYear(movieReleaseDate);

  async function handleSubmit() {
    if (!movieId || score === null || !preview || !account || saving.current || hasSubmittedScore) return;
    if (activeDraft.current && isRatingDraftExpired(activeDraft.current)) {
      setDraftMessage("This draft expired. Answer the questions again to save a new rating.");
      activeDraft.current = null;
      setRatings({});
      setPreview(false);
      return;
    }
    if (!account.hasProfile) {
      const draft = keepDraft(selectedGenre, ratings, true);
      if (!draft) return;
      const resume = new URLSearchParams({ movie: movieId, draft: draft.id, returnTo });
      if (entrySource) resume.set("from", entrySource);
      track("rating_auth_started");
      window.location.assign(`/profile/edit?${new URLSearchParams({ mode: "signin", returnTo: `/rate?${resume}` })}`);
      return;
    }

    const reviewValidation = validateReviewComment(spoiler && reviewComment.trim() ? SPOILER_PREFIX + reviewComment : reviewComment);
    if (reviewValidation.error) {
      setReviewCommentError(reviewValidation.error);
      setShowReview(true);
      return;
    }

    saving.current = true;
    setIsSaving(true);
    setSubmitMessage("");
    setReviewCommentError("");
    const draft = activeDraft.current;
    const draftKey = ratingDraftKey(movieId, account.id);
    const save = async () => {
      const profile = await getCurrentProfile();
      if (!profile || profile.user_id !== account.id) {
        throw new Error("The signed-in account changed. Reopen the rating to continue with the current account.");
      }
      if (draft) {
        let stored: string | null | undefined;
        try { stored = localStorage.getItem(draftKey); } catch { /* Storage can be disabled. */ }
        if (stored !== undefined && stored !== JSON.stringify(draft)) {
          throw new Error("This draft changed in another tab. Refresh to check its latest state.");
        }
      }
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error("Sign in again to save this rating. Your draft is still here.");
      const response = await fetch("/api/ratings", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          movieId,
          expectedUserId: profile.user_id,
          genre: selectedGenre,
          answers: ratings,
          version: ratingQuestionVersion(selectedGenre),
          source: ratingSource,
          reviewComment: reviewValidation.reviewComment ?? "",
          timezoneOffset: new Date().getTimezoneOffset(),
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? "Could not save your rating.");
      }
      const result: SavedUserMovieRating = await response.json();

      try { localStorage.removeItem(draftKey); } catch { /* The rating already saved. */ }
      activeDraft.current = null;
      if (result.watch) window.dispatchEvent(new Event(POPSCORE_WATCHES_UPDATED_EVENT));
      if (!result.updated) {
        void getUserRatings(profile.user_id).then(history => {
          const total=history.filter(rating => rating.weights?.length && Object.keys(rating.ratings ?? {}).length).length;
          if(total===1)track("rating_first_saved");
          if(total===2)track("rating_second_saved");
        }).catch(() => null);
      }
      if (genreChoiceOptions.length > 1) {
        void saveMovieRatingGenreVote(movieId, selectedGenre, profile.user_id).catch(() => null);
      }
      notifyPopScoreUpdates();
      void checkAchievementEmails();
      const removed = await removeFromWatchlist(movieId, profile.user_id).catch(() => false);
      setSubmittedScore(result.rating.popscore);
      setSubmittedWatch(result.watch);
      setSaveResult(result.updated ? "Rating updated" : "Rating saved");
      const watchlistMessage = removed ? "It’s now off your Watchlist." : "Could not check or update your Watchlist.";
      setSubmitMessage(result.watchSaveFailed
        ? `The rating saved, but the viewing could not be logged. ${watchlistMessage}`
        : watchlistMessage);
    };
    try {
      if (navigator.locks) await navigator.locks.request(draftKey, save);
      else await save();
    } catch (error) {
      track("rating_save_error");
      const detail = error instanceof Error ? error.message : "";
      setSubmitMessage(detail.startsWith("This draft") || detail.startsWith("The signed-in") || detail.startsWith("Sign in again") || detail.startsWith("The rating questions changed") || detail.startsWith("Set up your PopFile")
        ? detail : "Could not save your rating. Your answers are still here. Please try again.");
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  function showScore() {
    if (score === null) return;
    keepDraft(selectedGenre, ratings, true);
    setPreview(true);
    track("rating_preview_shown");
    requestAnimationFrame(() => previewHeading.current?.focus());
  }

  function editAnswers() {
    keepDraft(selectedGenre, ratings, false);
    setPreview(false);
    setShowReview(false);
    setSubmitMessage("");
    requestAnimationFrame(() => answerForm.current?.focus());
  }

  return (
    <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-8 sm:py-12">
      <section className="relative mx-auto max-w-6xl rounded-3xl border border-white/10 bg-black/60 p-5 shadow-2xl shadow-yellow-400/10 backdrop-blur sm:p-8">
        <Link
          href={completedExitHref}
          aria-label="Exit rating screen"
          className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-lg font-black text-gray-300 transition hover:border-yellow-400/50 hover:bg-yellow-400/10 hover:text-yellow-300"
        >
          X
        </Link>

        <div className="mb-6 flex flex-wrap items-start justify-between gap-4 pr-12">
          <Link
            href="/"
            aria-label="Go to PopScore Movies home"
            className="inline-flex items-center gap-2 text-lg font-bold text-yellow-400 transition hover:text-yellow-300"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-yellow-400/10"
            >
              <span className="relative block h-6 w-6">
                <Image
                  src="/rating-icons/extra-buttery-v2.png"
                  alt=""
                  fill
                  sizes="24px"
                  className="object-contain"
                />
              </span>
            </span>
            <span>PopScore Movies</span>
          </Link>

          <ProfileMenu />
        </div>

        <div className="mb-5 text-center sm:mb-8">
          <h1 className="text-3xl font-black text-white sm:text-6xl">
            {movieTitle ? "Rate This Movie" : "Rate Movies Online"}
          </h1>
          <p className="mt-3 text-base font-bold text-gray-200 sm:mt-4 sm:text-xl">
            {movieTitle
              ? "How did this movie feel overall?"
              : "Use genre-specific PopScore questions to build your movie taste profile."}
          </p>
        </div>

        {movieTitle ? (
          <div className="mb-5 flex flex-col items-center justify-center gap-3 text-center sm:mb-8 sm:flex-row sm:gap-4">
            {movieId ? (
              <Link
                href={detailExitHref}
                aria-label={`View ${movieTitle}`}
                className="group relative block h-28 w-[74px] overflow-hidden rounded-xl border border-yellow-400/35 bg-slate-950 shadow-xl shadow-black/40 transition hover:-translate-y-0.5 hover:border-yellow-300/80 sm:h-32 sm:w-[86px]"
              >
                <MoviePosterImage
                  src={moviePosterSrc}
                  alt={`${movieTitle} movie poster`}
                  sizes="(min-width: 640px) 86px, 74px"
                  className="object-cover transition group-hover:scale-105"
                  fallbackMovieId={movieId}
                />
              </Link>
            ) : null}
            <div>
              <p className="text-base font-bold text-yellow-300 sm:text-xl">
                {movieTitle}
              </p>
              {releaseYear ? (
                <p className="mt-1 text-xs font-bold text-slate-400 sm:text-sm">
                  {releaseYear}
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mb-5 sm:mb-8" />
        )}

        {draftMessage && <p role="status" className="mb-4 text-sm font-bold text-yellow-200">{draftMessage}</p>}
        <div hidden={preview} ref={answerForm} tabIndex={-1}>
        {genreChoiceOptions.length > 1 ? (
          <p className="mb-2 text-center text-xs font-bold text-slate-300 sm:text-sm">
            Using {currentGenre.title} questions. Switching genres changes the scoring criteria and clears your answers.
          </p>
        ) : null}
        <div className="mb-4 flex flex-wrap justify-center gap-2 sm:mb-6">
          {genresToShow.map(([key, genre]) => (
            <button
              type="button"
              key={key}
              onClick={() => {
                if (key === selectedGenre || (lockGenre && genreChoiceOptions.length <= 1)) return;
                if (answerCount && !window.confirm("Changing genre will clear your current answers. Change genre?")) return;
                setSelectedGenre(key);
                setRatings({});
                keepDraft(key, {}, false);
              }}
              disabled={Boolean(movieId && !account)}
              aria-pressed={selectedGenre === key}
              className={`rounded-lg border px-4 py-2 text-sm font-bold transition sm:text-base ${
                selectedGenre === key
                  ? "border-yellow-300 bg-yellow-400 text-black shadow-lg shadow-yellow-400/20"
                  : "border-white/20 bg-white/5 text-slate-200 hover:border-yellow-400/60 hover:text-yellow-300"
              }`}
            >
              {genre.title}
            </button>
          ))}
        </div>

        <div className="space-y-3 sm:space-y-5">
          {currentGenre.questions.map((question) => {
            const isDocumentary = selectedGenre === "documentary";
            const infoKey = isDocumentary && question.key === "rewatchability" ? "impact" : question.key;
            const ratingInfo = isDocumentary && question.key === "story"
              ? { title: question.name, description: "How clearly and engagingly did the documentary tell its story? Consider structure, pacing, context, and how well its ideas connect." }
              : ratingInfoForKey(infoKey, question.name);

            return (
              <div
                key={question.key}
                className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 shadow-xl shadow-black/40 sm:p-4"
              >
                <div className="relative mb-2 flex items-center gap-2 sm:mb-3">
                  <h2 className="text-base font-bold text-white sm:text-xl">
                    {question.name}
                  </h2>
                  <RatingInfoPopover
                    title={isDocumentary ? question.name : ratingInfo.title}
                    description={ratingInfo.description}
                  />
                </div>

                <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
                  {scoreOptions.map((option) => {
                    const isSelected = ratings[question.key] === option.value;
                    const imageSize =
                      option.value === 5
                        ? "h-10 w-10 sm:h-20 sm:w-20"
                        : "h-8 w-8 sm:h-14 sm:w-14";

                    return (
                      <button
                        key={option.value}
                        type="button"
                        disabled={Boolean(movieId && !account)}
                        aria-pressed={isSelected}
                        aria-label={`${question.name}: ${option.value} ${option.label}`}
                        onClick={() => {
                          const answers = { ...ratings, [question.key]: option.value };
                          if(!completed.current&&currentGenre.questions.every(q=>answers[q.key]!==undefined)){completed.current=true;track("rating_questions_completed");}
                          setRatings(answers);
                          keepDraft(selectedGenre, answers, false);
                          if (!started.current) {
                            started.current = true;
                            track("rating_started");
                          }
                        }}
                        className={`flex min-h-20 min-w-0 flex-col items-center rounded-xl border px-0.5 py-1.5 focus-visible:outline-2 focus-visible:outline-yellow-300 text-center transition sm:min-h-24 sm:p-2 ${
                          isSelected
                            ? "border-yellow-300 bg-yellow-400/15 text-yellow-300 shadow-[0_0_34px_rgba(250,204,21,0.35)]"
                            : "border-white/10 bg-white/5 text-slate-200 hover:border-yellow-400/60 hover:bg-yellow-400/10"
                        }`}
                      >
                        <span className="flex h-10 w-full items-center justify-center sm:h-16">
                          <span
                            className={`relative block overflow-hidden rounded-lg ${imageSize}`}
                          >
                            <Image
                              src={option.iconSrc}
                              alt={`${option.label} rating icon`}
                              fill
                              unoptimized
                              sizes={
                                option.value === 5
                                  ? "(min-width: 640px) 80px, 40px"
                                  : "(min-width: 640px) 56px, 32px"
                              }
                              className="object-contain"
                            />
                          </span>
                        </span>
                        <span className="mt-0.5 block text-base font-black sm:mt-2 sm:text-3xl">
                          {option.value}
                        </span>
                        <span className="mt-0.5 block text-[11px] [overflow-wrap:anywhere] font-black leading-tight break-words max-w-full sm:mt-1.5 sm:text-xs">
                          {option.label}
                        </span>
                        <span
                          className={`mx-auto my-1 block h-px w-7 sm:my-2 sm:w-10 ${
                            isSelected ? "bg-yellow-300/70" : "bg-white/15"
                          }`}
                        />
                        <span className="block text-[11px] [overflow-wrap:anywhere] font-bold leading-tight text-gray-400 sm:text-xs">
                          {option.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <p role="status" className="mt-4 text-sm text-slate-300">{answerCount} of {currentGenre.questions.length} answered{score === null && ". Answer every question to see your score."}</p>
        <button type="button" disabled={score === null} onClick={showScore}
          className="mt-3 min-h-12 w-full rounded-xl bg-yellow-400 px-5 font-black text-black focus-visible:outline-2 focus-visible:outline-yellow-300 disabled:opacity-50 sm:w-auto">
          See my score
        </button>
        </div>

        {preview && score !== null && (
          <div className="mt-6 rounded-3xl border border-yellow-400/40 bg-yellow-400/10 p-4 text-white shadow-xl shadow-yellow-400/20 sm:p-6">
            <h2 ref={previewHeading} tabIndex={-1} className="text-base font-bold sm:text-lg">Your PopScore</h2>
            <div className="mt-1 flex items-center gap-3 sm:gap-4">
              <h2 className="shrink-0 text-5xl font-black text-yellow-300 sm:text-6xl">
                {popScore}%
              </h2>
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-full border border-yellow-300/40 bg-yellow-400/10 shadow-[0_0_24px_rgba(250,204,21,0.25)] sm:h-16 sm:w-16">
                  <Image
                    src={popRating.iconSrc}
                    alt={`${popRating.label} PopScore icon`}
                    fill
                    sizes="64px"
                    className="object-contain"
                  />
                </span>
                <p className="text-lg font-bold text-yellow-200 sm:text-xl">
                  {popRating.label}
                </p>
              </div>
            </div>

            <dl className="mt-4 space-y-1 text-sm text-slate-200">
              {currentGenre.questions.map(({ key, name }) => (
                <div key={key} className="flex flex-wrap justify-between gap-x-3">
                  <dt>{name}</dt>
                  <dd>{ratings[key]}/5 · {scoreOptions[ratings[key] - 1].label}</dd>
                </div>
              ))}
            </dl>
            {!hasSubmittedScore && (
              <button type="button" disabled={isSaving} onClick={editAnswers}
                className="mt-2 min-h-11 font-bold text-yellow-300 underline">
                Edit answers
              </button>
            )}
            {movieId && account?.hasProfile && !hasSubmittedScore && (
              <button type="button" disabled={isSaving} onClick={() => setShowReview(!showReview)} aria-expanded={showReview}
                className="ml-4 mt-2 min-h-11 font-bold text-yellow-300 underline">
                {showReview ? "Hide review" : "Add an optional review"}
              </button>
            )}
            {showReview && !hasSubmittedScore && <div className="mt-1">
              <textarea
                aria-label="Movie review"
                aria-describedby="review-guidance"
                disabled={isSaving}
                value={reviewComment}
                maxLength={reviewLimit}
                onChange={(event) => {
                  setReviewComment(event.target.value);
                  setReviewCommentError("");
                  setSubmitMessage("");
                }}
                placeholder="What stood out about this movie?"
                className="block min-h-20 w-full resize-y rounded-xl border border-yellow-400/30 bg-black/40 p-3 text-sm font-bold leading-5 text-white outline-none transition placeholder:text-gray-300 focus:border-yellow-400/60 focus:bg-yellow-400/5 focus:shadow-[0_0_22px_rgba(250,204,21,0.18)]"
              />
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={spoiler} onChange={e=>setSpoiler(e.target.checked)} disabled={isSaving}/>
                This review contains spoilers
              </label>
              <p id="review-guidance" className="mt-1 flex justify-between gap-2 text-xs font-bold text-gray-400">
                <span>Keep it respectful. Mark plot reveals.</span>
                <span className="whitespace-nowrap">
                  {reviewComment.length}/{reviewLimit}<span className="sr-only"> characters</span>
                </span>
              </p>
              {reviewCommentError ? (
                <p className="mt-2 text-sm font-black text-yellow-200">
                  {reviewCommentError}
                </p>
              ) : null}
            </div>}

            {movieId && !hasSubmittedScore ? (
              <>
              {!account?.hasProfile && <p className="mt-3 text-sm text-slate-300">Sign in or join to save. You’ll return here to confirm.</p>}
              <p className="mt-3 text-sm text-slate-300">Saving adds your rating to your PopFile and the Community PopScore. If the movie is on your Watchlist, saving removes it.</p>
              <button
                type="button"
                disabled={isSaving || !account}
                onClick={handleSubmit}
                className="mt-5 min-h-14 w-full rounded-2xl bg-yellow-400 px-6 text-lg font-black text-black shadow-[0_0_28px_rgba(250,204,21,0.42)] hover:bg-yellow-300 sm:w-auto"
              >
                {isSaving ? "Saving…" : "Save my score"}
              </button>
              </>
            ) : (
              !hasSubmittedScore ? (
                <p className="mt-6 font-bold">
                  Select a movie before submitting a rating.
                </p>
              ) : null
            )}

            {submitMessage ? (
              <p role="status" className="mt-4 font-bold text-yellow-200">{submitMessage}</p>
            ) : null}

            {movieId && hasSubmittedScore ? (
              <div className="mt-5 rounded-2xl border border-yellow-400/30 bg-black/45 p-4">
                <p role="status" className="font-black text-yellow-200">
                  {saveResult}
                </p>
                {submittedWatch ? (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-slate-300">
                    <span>
                      {submittedWatch.watchedDate
                        ? `In your ${submittedWatch.watchedDate.slice(0, 4)} journal · ${watchedDateLabel(submittedWatch.watchedDate)}`
                        : "Saved as previously watched · Not counted in yearly totals"}
                    </span>
                    <WatchDateEditor
                      watch={submittedWatch}
                      onChanged={(watch) => setSubmittedWatch(watch)}
                    />
                  </div>
                ) : null}
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <ShareRatingButton
                    className="w-full !px-2 !text-xs sm:!px-5 sm:!text-base"
                    movieId={movieId}
                    movieTitle={movieTitle ?? `Movie ${movieId}`}
                    popscore={submittedScore}
                    posterPath={moviePosterPath}
                    releaseDate={movieReleaseDate}
                    genreNames={movieGenreNames}
                    ratingLabel={popRating.label}
                  />
                  <Link
                    href={completedSubmitHref}
                    className="inline-flex min-h-12 w-full items-center justify-center rounded-2xl border border-white/10 bg-white/5 px-2 text-xs font-black text-white transition hover:border-yellow-400/50 hover:text-yellow-300 sm:px-5 sm:text-base"
                  >
                    Done
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </main>
  );
}
