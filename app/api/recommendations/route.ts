import { NextRequest, NextResponse } from "next/server";
import { GENRE_RATING_CONFIGS, type GenreKey } from "@/lib/genre-rating-config";
import {
  FALLBACK_MOVIE_LANGUAGE,
  movieLocalePartsFromTag,
  normalizeMovieLanguage,
  normalizeMovieRegion,
} from "@/lib/movie-locale";
import {
  MOVIE_FILTER_GENRES,
  genreLabelForKey,
  movieFilterGenreLabelForKey,
  movieFilterGenreTmdbIdForKey,
  normalizeMovieFilterGenreKey,
} from "@/lib/profile-config";
import { getRecommendationMovies, getImportSeedRecommendations, type MovieSummary } from "@/lib/tmdb";

const RECOMMENDATION_LIMIT = 10;
const CANDIDATE_LIMIT = 300;
const FALLBACK_MESSAGE =
  "Rate more movies in this genre to unlock personalized recommendations.";

type MovieFilterGenreKey = (typeof MOVIE_FILTER_GENRES)[number]["key"];

type MovieLocalePreference = {
  includeInternationalMovies: boolean;
  preferredLanguage: string;
  preferredRegion: string;
};

type RatingQuestion = {
  key: string;
  name: string;
  weight: number;
};

type MovieRatingRow = {
  rating_source?: string | null;
  genre: string;
  genre_names: string[] | null;
  movie_id: string;
  popscore: number | null;
  ratings: Record<string, number> | null;
  weights: { key: string; weight: number }[] | null;
};

type MovieAggregate = {
  overallPopScore: number;
  questionAverages: Record<string, number>;
  totalRatings: number;
};

type DiscoveryRecommendation = MovieSummary & {
  explanation: string;
  overallPopScore: number;
  recommendationMode: "fallback" | "personalized";
  tasteMatchScore: number | null;
  totalRatings: number;
};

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

async function supabaseFetch<T>(path: string): Promise<T | null> {
  const config = getSupabaseConfig();

  if (!config) {
    return null;
  }

  const response = await fetch(`${config.restUrl}${path}`, {
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    return null;
  }

  return response.json() as Promise<T>;
}

async function getMovieRatingRows(filter: string) {
  const pageSize = 1000;
  const rows: MovieRatingRow[] = [];
  let offset = 0;

  for (;;) {
    const page = await supabaseFetch<MovieRatingRow[]>(
      `/movie_ratings?${filter}&select=movie_id,genre,genre_names,ratings,weights,popscore,rating_source&order=updated_at.desc,id.asc&limit=${pageSize}&offset=${offset}`
    );

    if (!page) return null;
    if (!page.length) {
      break;
    }

    rows.push(...page);

    if (page.length < pageSize) {
      break;
    }

    offset += pageSize;
  }

  return rows;
}

function isGenreKey(value: string): value is GenreKey {
  return value in GENRE_RATING_CONFIGS;
}

function normalize(value?: string | null) {
  return value?.trim().toLowerCase() ?? "";
}

function normalizeMovieId(value: number | string | null | undefined) {
  return String(value ?? "").trim();
}

function getPreferredLanguageFromRequest(request: NextRequest) {
  const requestedLanguage = normalizeMovieLanguage(
    request.nextUrl.searchParams.get("preferredLanguage")
  );

  if (requestedLanguage) {
    return requestedLanguage;
  }

  const acceptLanguage = request.headers.get("accept-language") ?? "";
  const firstLocale = acceptLanguage.split(",")[0]?.split(";")[0];

  return (
    movieLocalePartsFromTag(firstLocale).language || FALLBACK_MOVIE_LANGUAGE
  );
}

function getPreferredRegionFromRequest(request: NextRequest) {
  const requestedRegion = normalizeMovieRegion(
    request.nextUrl.searchParams.get("preferredRegion")
  );

  if (requestedRegion) {
    return requestedRegion;
  }

  const acceptLanguage = request.headers.get("accept-language") ?? "";
  const firstLocale = acceptLanguage.split(",")[0]?.split(";")[0];

  return movieLocalePartsFromTag(firstLocale).region;
}

function getMovieLocalePreference(request: NextRequest): MovieLocalePreference {
  return {
    includeInternationalMovies:
      request.nextUrl.searchParams.get("includeInternationalMovies") === "true",
    preferredLanguage: getPreferredLanguageFromRequest(request),
    preferredRegion: getPreferredRegionFromRequest(request),
  };
}

function getMinReleaseYearFromRequest(request: NextRequest) {
  const value = request.nextUrl.searchParams.get("minReleaseYear") ?? "";

  if (!/^\d{4}$/.test(value)) {
    return null;
  }

  const year = Number(value);
  const nextYear = new Date().getFullYear() + 1;

  return year >= 1888 && year <= nextYear ? year : null;
}

function movieMatchesPreferredLanguage(
  movie: MovieSummary,
  preferredLanguage: string
) {
  return normalizeMovieLanguage(movie.original_language) === preferredLanguage;
}

function releaseYearForMovie(movie: MovieSummary) {
  const releaseYear = movie.release_date
    ? new Date(movie.release_date).getFullYear()
    : null;

  return releaseYear && Number.isFinite(releaseYear) ? releaseYear : null;
}

function comparePreferredLanguage(
  preferredLanguage: string,
  firstMovie: MovieSummary,
  secondMovie: MovieSummary
) {
  return (
    Number(movieMatchesPreferredLanguage(secondMovie, preferredLanguage)) -
    Number(movieMatchesPreferredLanguage(firstMovie, preferredLanguage))
  );
}

function filterCandidateMoviesByLocale(
  movies: MovieSummary[],
  preference: MovieLocalePreference
) {
  if (preference.includeInternationalMovies) {
    return movies;
  }

  return movies.filter((movie) =>
    movieMatchesPreferredLanguage(movie, preference.preferredLanguage)
  );
}

function filterCandidateMoviesByReleaseYear(
  movies: MovieSummary[],
  minReleaseYear: number | null
) {
  if (!minReleaseYear) {
    return movies;
  }

  return movies.filter((movie) => {
    const releaseYear = releaseYearForMovie(movie);

    if (!releaseYear) {
      return false;
    }

    return releaseYear >= minReleaseYear;
  });
}

function ratingHasPopScore(row: MovieRatingRow) {
  return Boolean(
    row.weights?.length && row.ratings && Object.keys(row.ratings).length > 0
  );
}

function buildCompletedRatingMovieIds(rows: MovieRatingRow[]) {
  return rows.reduce((movieIds, row) => {
    const movieId = normalizeMovieId(row.movie_id);

    if (movieId && (ratingHasPopScore(row) || (row.rating_source === "letterboxd_import" && Number(row.popscore) === 100))) {
      movieIds.add(movieId);
    }

    return movieIds;
  }, new Set<string>());
}

function rowMatchesGenre(row: MovieRatingRow, genre: GenreKey) {
  const selectedLabel = normalize(genreLabelForKey(genre));
  const rowGenre = normalize(row.genre);
  const rowGenreLabel = normalize(genreLabelForKey(row.genre));
  const rowGenreNames = row.genre_names?.map(normalize) ?? [];
  const rowGenreValues = new Set(
    [rowGenre, rowGenreLabel, ...rowGenreNames].filter(Boolean)
  );

  if (genre === "family") {
    return (
      rowGenreValues.has("family") ||
      rowGenreValues.has("animation") ||
      rowGenreValues.has("animated")
    );
  }

  if (genre === "romcom") {
    return (
      rowGenreValues.has("romcom") ||
      rowGenreValues.has("rom-com") ||
      (rowGenreValues.has("romance") && rowGenreValues.has("comedy"))
    );
  }

  return (
    rowGenre === genre ||
    rowGenre === selectedLabel ||
    rowGenreLabel === selectedLabel ||
    rowGenreNames.includes(selectedLabel)
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function tmdbPopScore(movie: MovieSummary) {
  return Math.round(clamp((movie.vote_average || 6.8) * 10, 0, 100));
}

function ratingFromScore(score: number) {
  return 1 + (clamp(score, 0, 100) / 100) * 4;
}

function buildMovieAggregates(
  rows: MovieRatingRow[],
  questions: readonly RatingQuestion[]
) {
  const rawAggregates = new Map<
    string,
    {
      popScoreTotal: number;
      questionTotals: Map<string, { count: number; total: number }>;
      totalRatings: number;
    }
  >();

  rows.forEach((row) => {
    if (!ratingHasPopScore(row) && !(row.rating_source === "letterboxd_import" && Number(row.popscore) === 100)) {
      return;
    }

    const current = rawAggregates.get(row.movie_id) ?? {
      popScoreTotal: 0,
      questionTotals: new Map<string, { count: number; total: number }>(),
      totalRatings: 0,
    };

    current.popScoreTotal += Number(row.popscore ?? 0);
    current.totalRatings += 1;

    questions.forEach((question) => {
      const value = Number(row.ratings?.[question.key]);

      if (!Number.isFinite(value) || value <= 0) {
        return;
      }

      const questionTotal = current.questionTotals.get(question.key) ?? {
        count: 0,
        total: 0,
      };

      current.questionTotals.set(question.key, {
        count: questionTotal.count + 1,
        total: questionTotal.total + value,
      });
    });

    rawAggregates.set(row.movie_id, current);
  });

  const aggregates = new Map<string, MovieAggregate>();

  rawAggregates.forEach((aggregate, movieId) => {
    const questionAverages: Record<string, number> = {};

    questions.forEach((question) => {
      const questionTotal = aggregate.questionTotals.get(question.key);

      if (questionTotal?.count) {
        questionAverages[question.key] = questionTotal.total / questionTotal.count;
      }
    });

    aggregates.set(movieId, {
      overallPopScore: Math.round(
        aggregate.popScoreTotal / Math.max(aggregate.totalRatings, 1)
      ),
      questionAverages,
      totalRatings: aggregate.totalRatings,
    });
  });

  return aggregates;
}

function buildUserTasteProfile(
  highRatedRows: MovieRatingRow[],
  questions: readonly RatingQuestion[]
) {
  const tasteProfile: Record<string, number> = {};

  questions.forEach((question) => {
    const values = highRatedRows
      .map((row) => Number(row.ratings?.[question.key]))
      .filter((value) => Number.isFinite(value) && value > 0);

    tasteProfile[question.key] =
      values.length > 0
        ? values.reduce((total, value) => total + value, 0) / values.length
        : 3;
  });

  return tasteProfile;
}

function explainPersonalizedMatch(
  tasteProfile: Record<string, number>,
  questions: readonly RatingQuestion[],
  averages?: Record<string, number>,
) {
  const aligned = questions.filter(question => {
    const average = averages?.[question.key];
    const taste = tasteProfile[question.key];
    return typeof average === "number" && taste > 3 && average > 3 && Math.abs(taste - average) <= 0.5;
  }).sort((left, right) => right.weight - left.weight).slice(0, 2);
  return aligned.length
    ? `Community ratings for ${aligned.map(question => question.name.toLowerCase()).join(" and ")} are close to what you tend to rate highly.`
    : "";
}

function uniqueMovies(movies: MovieSummary[]) {
  const byId = new Map<number, MovieSummary>();

  movies.forEach((movie) => {
    if (!byId.has(movie.id)) {
      byId.set(movie.id, movie);
    }
  });

  return Array.from(byId.values());
}

function personalizeRecommendations({
  aggregates,
  movies,
  preferredLanguage,
  questions,
  tasteProfile,
}: {
  aggregates: Map<string, MovieAggregate>;
  movies: MovieSummary[];
  preferredLanguage: string;
  questions: readonly RatingQuestion[];
  tasteProfile: Record<string, number>;
}) {
  return movies
    .map((movie): DiscoveryRecommendation & { tasteMatchScore: number } => {
      const aggregate = aggregates.get(String(movie.id));
      const overallPopScore = aggregate?.overallPopScore ?? tmdbPopScore(movie);
      const difference = questions.reduce((total, question) => {
        const movieQuestionScore =
          aggregate?.questionAverages[question.key] ??
          ratingFromScore(overallPopScore);

        return (
          total +
          Math.abs((tasteProfile[question.key] ?? 3) - movieQuestionScore) *
            question.weight
        );
      }, 0);
      const tasteMatchScore = Math.round(clamp(100 - difference * 20, 0, 100));

      return {
        ...movie,
        explanation: explainPersonalizedMatch(tasteProfile, questions, aggregate?.questionAverages),
        overallPopScore,
        recommendationMode: "personalized",
        tasteMatchScore,
        totalRatings: aggregate?.totalRatings ?? 0,
      };
    })
    .sort((first, second) => {
      return (
        comparePreferredLanguage(preferredLanguage, first, second) ||
        second.tasteMatchScore - first.tasteMatchScore ||
        second.overallPopScore - first.overallPopScore ||
        second.totalRatings - first.totalRatings ||
        (second.popularity ?? 0) - (first.popularity ?? 0)
      );
    });
}

function fallbackRecommendations({
  aggregates,
  genre,
  movies,
  preferredLanguage,
}: {
  aggregates: Map<string, MovieAggregate>;
  genre: MovieFilterGenreKey;
  movies: MovieSummary[];
  preferredLanguage: string;
}) {
  const genreLabel = movieFilterGenreLabelForKey(genre);
  const maxRatings = Math.max(
    1,
    ...movies.map(
      (movie) => aggregates.get(String(movie.id))?.totalRatings ?? 0
    )
  );
  const maxPopularity = Math.max(
    1,
    ...movies.map((movie) => movie.popularity ?? 0)
  );

  return movies
    .map((movie): DiscoveryRecommendation & { fallbackScore: number } => {
      const aggregate = aggregates.get(String(movie.id));
      const overallPopScore = aggregate?.overallPopScore ?? tmdbPopScore(movie);
      const totalRatings = aggregate?.totalRatings ?? 0;
      const ratingVolumeScore = (totalRatings / maxRatings) * 100;
      const trendingScore = ((movie.popularity ?? 0) / maxPopularity) * 100;
      const fallbackScore =
        overallPopScore * 0.6 + ratingVolumeScore * 0.3 + trendingScore * 0.1;

      return {
        ...movie,
        explanation:
          totalRatings > 0
            ? `A strong ${genreLabel} pick with high PopScore fan ratings.`
            : `A trending ${genreLabel} pick while you build your taste profile.`,
        fallbackScore,
        overallPopScore,
        recommendationMode: "fallback",
        tasteMatchScore: Math.round(clamp(fallbackScore, 0, 100)),
        totalRatings,
      };
    })
    .sort((first, second) => {
      return (
        comparePreferredLanguage(preferredLanguage, first, second) ||
        second.fallbackScore - first.fallbackScore ||
        second.overallPopScore - first.overallPopScore ||
        second.totalRatings - first.totalRatings ||
        (second.popularity ?? 0) - (first.popularity ?? 0)
      );
    })
    .map((movie) => ({
      backdrop_path: movie.backdrop_path,
      explanation: movie.explanation,
      genre_ids: movie.genre_ids,
      id: movie.id,
      original_language: movie.original_language,
      overview: movie.overview,
      overallPopScore: movie.overallPopScore,
      popularity: movie.popularity,
      poster_path: movie.poster_path,
      recommendationMode: movie.recommendationMode,
      release_date: movie.release_date,
      tasteMatchScore: movie.tasteMatchScore,
      title: movie.title,
      totalRatings: movie.totalRatings,
      vote_average: movie.vote_average,
    }));
}

export async function GET(request: NextRequest) {
  const excludedIds = new Set((request.nextUrl.searchParams.get("exclude") ?? "").split(",")
    .slice(0, CANDIDATE_LIMIT + 60).filter(id => /^[1-9]\d{0,9}$/.test(id)));
  const batch = (ranked: DiscoveryRecommendation[]) => {
    const available = ranked.filter(movie => !excludedIds.has(String(movie.id)));
    return { movies: available.slice(0, RECOMMENDATION_LIMIT), hasMore: available.length > RECOMMENDATION_LIMIT };
  };
  const genre = normalizeMovieFilterGenreKey(
    request.nextUrl.searchParams.get("genre")
  ) as MovieFilterGenreKey;
  const userId = request.nextUrl.searchParams.get("userId") ?? "";
  const movieLocalePreference = getMovieLocalePreference(request);
  const minReleaseYear = getMinReleaseYearFromRequest(request);

  if (!genre) {
    return NextResponse.json({
      highRatedCount: 0,
      message: "Choose a valid genre to get recommendations.",
      mode: "fallback",
      movies: [],
    });
  }

  const tmdbGenreId = movieFilterGenreTmdbIdForKey(genre);

  if (!tmdbGenreId) {
    return NextResponse.json({
      highRatedCount: 0,
      message: "Choose a valid genre to get recommendations.",
      mode: "fallback",
      movies: [],
    });
  }

  const ratingGenre = isGenreKey(genre) ? genre : null;
  const questions = ratingGenre
    ? GENRE_RATING_CONFIGS[ratingGenre].questions
    : [];
  const hasUser = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(userId);
  const [movies, userRows] = await Promise.all([
    getRecommendationMovies(tmdbGenreId, CANDIDATE_LIMIT, movieLocalePreference),
    hasUser ? getMovieRatingRows(`user_id=eq.${userId}`) : [],
  ]);
  if (!userRows) return NextResponse.json({ movies: [], mode: "fallback", highRatedCount: 0, message: "Your ratings are temporarily unavailable. Please try again." }, { status: 503 });
  const userRatedMovieIds = buildCompletedRatingMovieIds(userRows);
  // Existing watches are public activity. Paginate so large imported libraries
  // cannot silently leak already-watched movies back into recommendations.
  if (hasUser) {
    for (let offset = 0; ; offset += 1000) {
      const watches = await supabaseFetch<{ movie_id: string }[]>(`/user_movie_watches?user_id=eq.${userId}&select=movie_id&order=id&limit=1000&offset=${offset}`);
      if (!watches) return NextResponse.json({ movies: [], mode: "fallback", highRatedCount: 0, message: "Your watch history is temporarily unavailable. Please try again." }, { status: 503 });
      watches.forEach(watch => userRatedMovieIds.add(normalizeMovieId(watch.movie_id)));
      if (watches.length < 1000) break;
    }
  }
  const importedFavorites = userRows.filter(row => row.rating_source === "letterboxd_import" && Number(row.popscore) === 100 && (!ratingGenre || rowMatchesGenre(row, ratingGenre)));
  importedFavorites.forEach(row => userRatedMovieIds.add(normalizeMovieId(row.movie_id)));
  const seededMovies = importedFavorites.length ? await getImportSeedRecommendations(importedFavorites.map(row => row.movie_id)) : [];
  const userGenreRows = ratingGenre
    ? userRows.filter(
        (row) => rowMatchesGenre(row, ratingGenre) && ratingHasPopScore(row)
      )
    : [];
  const highRatedRows = userGenreRows.filter(
    (row) => Number(row.popscore ?? 0) >= 75
  );
  const candidateMovies = filterCandidateMoviesByReleaseYear(
    filterCandidateMoviesByLocale(uniqueMovies([...seededMovies.filter(movie => movie.genre_ids?.includes(Number(tmdbGenreId))), ...movies]), movieLocalePreference),
    minReleaseYear
  ).filter((movie) => !userRatedMovieIds.has(normalizeMovieId(movie.id)));
  // Rank only eligible candidates. Keep the full personal history for taste and exclusions.
  const ids = candidateMovies.map(movie => String(movie.id)).filter(id => /^\d+$/.test(id));
  const genreRatingRows: MovieRatingRow[] = [];
  for (let start = 0; start < ids.length; start += 150) {
    const filter = `movie_id=in.(${ids.slice(start, start + 150).join(",")})`;
    const rows = await getMovieRatingRows(filter);
    if (!rows) return NextResponse.json({ movies: [], mode: "fallback", highRatedCount: 0, message: "Movie ratings are temporarily unavailable. Please try again." }, { status: 503 });
    for (const row of rows) {
      if (!ratingGenre || rowMatchesGenre(row, ratingGenre)) genreRatingRows.push(row);
    }
  }
  const aggregates = buildMovieAggregates(genreRatingRows, questions);

  if (!ratingGenre || highRatedRows.length < 3) {
    if (importedFavorites.length) {
      const seedIds = new Set(seededMovies.map(movie => movie.id));
      const ranked = fallbackRecommendations({ aggregates, genre, movies: candidateMovies, preferredLanguage: movieLocalePreference.preferredLanguage });
      const seedRanked = fallbackRecommendations({ aggregates, genre, movies: candidateMovies.filter(movie => seedIds.has(movie.id)), preferredLanguage: movieLocalePreference.preferredLanguage });
      const combined = [...new Map([...seedRanked, ...ranked].map(movie => [movie.id, movie])).values()];
      return NextResponse.json({ highRatedCount: importedFavorites.length, message: "Inspired by your Letterboxd five-star favorites.", mode: "personalized", ...batch(combined.map(movie => ({ ...movie, recommendationMode: "personalized", tasteMatchScore: null, explanation: "Inspired by your imported five-star favorites and this genre's highest-rated movies." }))) });
    }
    return NextResponse.json({
      highRatedCount: highRatedRows.length,
      message: ratingGenre ? FALLBACK_MESSAGE : "",
      mode: "fallback",
      ...batch(fallbackRecommendations({
        aggregates,
        genre,
        movies: candidateMovies,
        preferredLanguage: movieLocalePreference.preferredLanguage,
      })),
    });
  }

  const tasteProfile = buildUserTasteProfile(highRatedRows, questions);

  return NextResponse.json({
    highRatedCount: highRatedRows.length,
    message: "",
    mode: "personalized",
    ...batch(personalizeRecommendations({
      aggregates,
      movies: candidateMovies,
      preferredLanguage: movieLocalePreference.preferredLanguage,
      questions,
      tasteProfile,
    })),
  });
}
