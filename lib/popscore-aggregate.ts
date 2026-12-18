import { ratingToPercent } from "./rating-score";

type RatingQuestion = {
  key: string;
  weight: number;
};

type RatingSubmission = {
  genre: string;
  ratings: Record<string, number>;
  weights: RatingQuestion[];
};

export type RatingRow = RatingSubmission & {
  rating_source?: string | null;
  popscore?: number | null;
  movie_title?: string;
  genre_names?: string[] | null;
  poster_path?: string | null;
  release_date?: string | null;
  id: string;
  movie_id: string;
  created_at: string;
};

export type PopScoreAggregate = {
  count: number;
  score: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function calculateSubmissionScore(submission: RatingRow) {
  if (submission.rating_source === "letterboxd_import" && Number(submission.popscore) === 100) return 1;
  const score = submission.weights.reduce(
    (total, question) => {
      const rating = submission.ratings[question.key];

      if (!rating) {
        return total;
      }

      return {
        percent: total.percent + question.weight * ratingToPercent(rating, submission.genre, submission.weights),
        weight: total.weight + question.weight,
      };
    },
    { percent: 0, weight: 0 }
  );

  if (score.weight === 0) {
    return null;
  }

  return clamp(score.percent / score.weight, 0, 1);
}

function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    return null;
  }

  return {
    key,
    restUrl: `${url.replace(/\/$/, "")}/rest/v1`,
  };
}

async function supabaseFetch(path: string, options: RequestInit = {}) {
  const config = getSupabaseConfig();

  if (!config) {
    throw new Error("Supabase is not configured.");
  }

  const response = await fetch(`${config.restUrl}${path}`, {
    signal: AbortSignal.timeout(8000),
    ...options,
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!response.ok) {
    throw new Error(`Supabase request failed with ${response.status}.`);
  }

  return response;
}

export async function fetchRatingRows(
  tableName: "movie_ratings" | "ratings",
  movieIds?: string[],
  signal?: AbortSignal,
  requireAvailable = false,
) {
  const rows: RatingRow[] = [];
  const filter = movieIds ? `movie_id=in.(${movieIds.map(id => encodeURIComponent(JSON.stringify(id))).join(",")})&` : "";
  const profileFields = tableName === "movie_ratings" ? ",rating_source,popscore" : "";
  const metadataFields = tableName === "movie_ratings" && !movieIds ? ",movie_title,poster_path,release_date,genre_names" : "";
  try {
    // Page the result so popular movies cannot truncate other movies' ratings.
    for (let offset = 0; ; offset += 1000) {
      const response = await supabaseFetch(
        `/${tableName}?${filter}select=id,genre,ratings,weights,created_at,movie_id${profileFields}${metadataFields}&order=id&limit=1000&offset=${offset}`,
        signal ? { signal } : undefined
      );
      const page = await response.json() as RatingRow[];
      rows.push(...page.filter(hasCompletedRating));
      if (page.length < 1000) return rows;
    }
  } catch (error) {
    if (!movieIds || requireAvailable) throw error;
    return [];
  }
}

function hasCompletedRating(submission: RatingRow) {
  if (submission.rating_source === "letterboxd_import" && Number(submission.popscore) === 100) return true;
  return Boolean(
    submission.weights?.length &&
      submission.ratings &&
      Object.keys(submission.ratings).length > 0
  );
}

export function calculatePopScore(submissions: RatingRow[]): PopScoreAggregate | null {
  if (submissions.length === 0) {
    return null;
  }

  const submissionScores = submissions
    .map(calculateSubmissionScore)
    .filter((score): score is number => score !== null);

  if (submissionScores.length === 0) {
    return null;
  }

  const weightedScore =
    submissionScores.reduce((total, score) => total + score, 0) /
    submissionScores.length;

  return {
    score: clamp(Math.round(weightedScore * 100), 0, 100),
    count: submissionScores.length,
  };
}

export function mergeRatingSources(
  profileRows: RatingRow[],
  legacyRows: RatingRow[]
) {
  if (legacyRows.length <= profileRows.length) {
    return profileRows;
  }

  return [...profileRows, ...legacyRows.slice(profileRows.length)];
}
