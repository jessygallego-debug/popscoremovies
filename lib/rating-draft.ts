import { GENRE_RATING_CONFIGS, type GenreKey } from "./genre-rating-config";
import { ratingToPercent } from "./rating-score";

export const RATING_DRAFT_TTL = 24 * 60 * 60 * 1000;

export function safeReturnPath(value?: string | null) {
  if (typeof value !== "string" || !value.startsWith("/") || /^\/[/\\]|[\\\u0000-\u0020\u007f]/.test(value)) return "/";
  const url = new URL(value, "https://popscore.local");
  if (url.origin !== "https://popscore.local" || url.pathname.startsWith("//")) return "/";
  return url.pathname + url.search + url.hash;
}

export function ratingQuestionVersion(genre: GenreKey) {
  return JSON.stringify([1, GENRE_RATING_CONFIGS[genre].questions]);
}

export function isRatingAnswer(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

export function calculateRatingScore(genre: GenreKey, answers: Record<string, number>) {
  const { questions } = GENRE_RATING_CONFIGS[genre];
  if (!questions.every(({ key }) => isRatingAnswer(answers[key]))) return null;
  return Math.round(questions.reduce((total, { key, weight }) =>
    total + weight * ratingToPercent(answers[key], genre, questions), 0) * 100);
}

export type RatingDraft = {
  id: string;
  movieId: string;
  owner: string | null;
  genre: GenreKey;
  version: string;
  answers: Record<string, number>;
  preview: boolean;
  expiresAt: number;
  returnTo: string;
  entrySource?: string;
};

export function ratingDraftKey(movieId: string, owner: string | null) {
  return `popscore:rating-draft:${movieId}:${owner ?? "guest"}`;
}

export function parseRatingDraft(
  raw: string | null, movieId: string, owner: string | null, genres: readonly GenreKey[],
  returnTo: string, now = Date.now(), entrySource?: string,
): RatingDraft | null {
  try {
    if (!raw) return null;
    const draft = JSON.parse(raw) as RatingDraft;
    if (draft.movieId !== movieId || draft.owner !== owner || draft.returnTo !== returnTo || draft.entrySource !== entrySource ||
        typeof draft.id !== "string" || !/^[a-f0-9-]{36}$/.test(draft.id) ||
        !Number.isFinite(draft.expiresAt) || draft.expiresAt <= now ||
        draft.expiresAt > now + RATING_DRAFT_TTL ||
        !genres.includes(draft.genre) || draft.version !== ratingQuestionVersion(draft.genre) ||
        typeof draft.preview !== "boolean" || !draft.answers || typeof draft.answers !== "object") return null;
    const keys: string[] = GENRE_RATING_CONFIGS[draft.genre].questions.map(question => question.key);
    if (!Object.entries(draft.answers).every(([key, value]) => keys.includes(key) && isRatingAnswer(value))) return null;
    if (draft.preview && calculateRatingScore(draft.genre, draft.answers) === null) return null;
    return draft;
  } catch {
    return null;
  }
}

export function isRatingDraftExpired(draft: RatingDraft) {
  return draft.expiresAt <= Date.now();
}

export function updateRatingDraft(
  existing: RatingDraft | null,
  fields: Omit<RatingDraft, "id" | "expiresAt" | "version">,
): RatingDraft {
  const previous = existing && !isRatingDraftExpired(existing) ? existing : null;
  return {
    ...fields,
    id: previous?.id ?? crypto.randomUUID(),
    version: ratingQuestionVersion(fields.genre),
    expiresAt: previous?.expiresAt ?? Date.now() + RATING_DRAFT_TTL,
  };
}
