import { GENRE_RATING_CONFIGS, type GenreKey } from "@/lib/genre-rating-config";
import { getCurrentUser, getProfileByUserId, saveUserMovieRating } from "@/lib/profile-store";
import { calculateRatingScore, ratingQuestionVersion } from "@/lib/rating-draft";
import { loadRatingMovie } from "@/lib/rating-movie";
import { movieFilterGenreNames } from "@/lib/tmdb";
import { validateReviewComment } from "@/lib/review-comments";

export async function POST(request: Request) {
  const accessToken = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!accessToken) return Response.json({ error: "Sign in again to save this rating." }, { status: 401 });

  try {
    const payload = await request.json().catch(() => null);
    if (!payload || typeof payload.movieId !== "string" || !/^[1-9]\d{0,9}$/.test(payload.movieId) ||
        typeof payload.genre !== "string" || !Object.hasOwn(GENRE_RATING_CONFIGS, payload.genre) ||
        !payload.answers || typeof payload.answers !== "object" || Array.isArray(payload.answers) ||
        typeof payload.reviewComment !== "string") {
      return Response.json({ error: "Check your answers before saving." }, { status: 400 });
    }
    const user = await getCurrentUser(accessToken);
    if (!user || user.id !== payload.expectedUserId) {
      return Response.json({ error: "The signed-in account changed. Reopen the rating to continue with the current account." }, { status: 401 });
    }
    const [profile, { movie, decision }] = await Promise.all([
      getProfileByUserId(user.id, accessToken),
      loadRatingMovie(payload.movieId),
    ]);
    if (!profile) return Response.json({ error: "Set up your PopFile before saving." }, { status: 403 });

    const today = new Date();
    const genre = payload.genre as GenreKey;
    const questions = GENRE_RATING_CONFIGS[genre].questions;
    const answers = Object.fromEntries(questions.map(({ key }) => [key, payload.answers[key]]));
    const score = calculateRatingScore(genre, answers);
    if (!movie || !decision || (movie.release_date && movie.release_date > today.toISOString().slice(0, 10)) ||
        (genre !== decision.genre && !decision.alternatives.includes(genre)) ||
        payload.version !== ratingQuestionVersion(genre) || score === null) {
      return Response.json({ error: "The rating questions changed or this movie is unavailable. Refresh the page to check." }, { status: 409 });
    }

    const review = validateReviewComment(payload.reviewComment);
    if (review.error) return Response.json({ error: review.error }, { status: 400 });
    const offset = Number.isInteger(payload.timezoneOffset) && Math.abs(payload.timezoneOffset) <= 840 ? payload.timezoneOffset : 0;
    const watchedDate = new Date(today.getTime() - offset * 60_000).toISOString().slice(0, 10);
    const result = await saveUserMovieRating({
      authenticatedSave: { accessToken, userId: user.id, watchedDate },
      genre,
      movie: {
        movieId: String(movie.id),
        movieTitle: movie.title,
        genreNames: movieFilterGenreNames(movie),
        posterPath: movie.poster_path,
        releaseDate: movie.release_date,
        runtimeMinutes: movie.runtime,
      },
      popscore: score,
      questions,
      ratings: answers,
      ratingSource: payload.source === "movie_match" ? "movie_match" : undefined,
      reviewComment: review.reviewComment ?? "",
    });
    if (!result) return Response.json({ error: "Sign in again to save this rating." }, { status: 401 });
    return Response.json(result);
  } catch {
    return Response.json({ error: "Could not save your rating. Your answers are still here. Please try again." }, { status: 500 });
  }
}
