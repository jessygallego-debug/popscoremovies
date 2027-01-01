import {
  getMovieSearchQueries,
  withoutDuplicatePremieres,
  movieTitleSearchScore,
} from "@/lib/movie-search";
import { normalizeMovieRegion } from "@/lib/movie-locale";
import type { secondarySubscriptions } from "@/lib/secondary-subscriptions";

export type MovieSummary = {
  adult?: boolean;
  id: number;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  original_language?: string;
  popularity: number;
  vote_average: number;
  release_date: string;
  genre_ids?: number[];
};

export type MovieDetails = MovieSummary & {
  genres: { id: number; name: string }[];
  keywords?: {
    keywords?: { id: number; name: string }[];
    results?: { id: number; name: string }[];
  };
  runtime: number | null;
  tagline: string;
  videos?: {
    results?: {
      id: string;
      key: string;
      name: string;
      official: boolean;
      site: string;
      type: string;
    }[];
  };
  credits?: {
    cast?: {
      id: number;
      name: string;
      character: string;
      order: number;
    }[];
    crew?: {
      id: number;
      name: string;
      job: string;
    }[];
  };
};

type TmdbListResponse = {
  results?: MovieSummary[];
  total_pages?: number;
  status_message?: string;
};

type TmdbItMiniseries = {
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  original_language?: string;
  popularity: number;
  vote_average: number;
  first_air_date: string;
  videos?: MovieDetails["videos"];
  credits?: MovieDetails["credits"];
};

type TmdbMovieImage = {
  file_path: string | null;
  iso_639_1: string | null;
  vote_average?: number;
  vote_count?: number;
};

type TmdbMovieImagesResponse = {
  backdrops?: TmdbMovieImage[];
  posters?: TmdbMovieImage[];
};

type TmdbWatchProvider = {
  display_priority?: number;
  logo_path: string | null;
  provider_id: number;
  provider_name: string;
};

type TmdbMovieWatchProviderRegion = {
  ads?: TmdbWatchProvider[];
  buy?: TmdbWatchProvider[];
  flatrate?: TmdbWatchProvider[];
  free?: TmdbWatchProvider[];
  link?: string;
  rent?: TmdbWatchProvider[];
};

type TmdbMovieWatchProvidersResponse = {
  id: number;
  results?: Record<string, TmdbMovieWatchProviderRegion>;
};

type TmdbWatchProviderResponseKey =
  | "ads"
  | "buy"
  | "flatrate"
  | "free"
  | "rent";

type TmdbFetchOptions = {
  reuseParsed?: boolean;
  strict?: boolean;
  allowNotFound?: boolean;
  signal?: AbortSignal;
  revalidate?: number;
  maxResponseAgeSeconds?: number;
};

const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE_URL = "https://image.tmdb.org/t/p";
const MAX_MOVIE_RESULTS = 300;
const TMDB_PAGE_SIZE = 20;
const TMDB_DEFAULT_CACHE_SECONDS = 3600;
const TMDB_WATCH_PROVIDER_CACHE_SECONDS = 43200;
// Keep the 1990 TV miniseries distinct from TMDB movie IDs in PopScore's numeric-ID routes.
const IT_1990_POPSCORE_ID = 9000019614;
const IT_1990_TMDB_TV_ID = 19614;
const ACTION_GENRE_ID = 28;
const ADVENTURE_GENRE_ID = 12;
const ANIMATION_GENRE_ID = 16;
const COMEDY_GENRE_ID = 35;
const DOCUMENTARY_GENRE_ID = 99;
const DRAMA_GENRE_ID = 18;
const FAMILY_GENRE_ID = 10751;
const FANTASY_GENRE_ID = 14;
const HORROR_GENRE_ID = 27;
const MUSIC_GENRE_ID = 10402;
const MYSTERY_GENRE_ID = 9648;
const ROMANCE_GENRE_ID = 10749;
const SCIENCE_FICTION_GENRE_ID = 878;
const THRILLER_GENRE_ID = 53;
const WAR_GENRE_ID = 10752;
const WESTERN_GENRE_ID = 37;
const MUSICAL_KEYWORD_ID = 4344;
const SUPERHERO_KEYWORD_ID = 9715;
export const ROMCOM_GENRE_FILTER_ID = "romcom";
export const SUPERHERO_GENRE_FILTER_ID = "superhero";
export const SUPERHERO_GENRE_FILTER_NAME = "Superhero";

export type MovieWatchProviderAvailability =
  | "subscription"
  | "free"
  | "rent-buy";

export type MovieWatchProvider = {
  availability: MovieWatchProviderAvailability;
  displayPriority: number;
  logoPath: string | null;
  providerId: number;
  providerName: string;
};

export type MovieWatchProviderGroup = {
  availability: MovieWatchProviderAvailability;
  label: string;
  providers: MovieWatchProvider[];
};

export type MovieWatchProviders = {
  groups: MovieWatchProviderGroup[];
  link: string | null;
  region: string;
};

const WATCH_PROVIDER_GROUPS = [
  {
    availability: "subscription",
    label: "Included with Subscription",
    responseKeys: ["flatrate"],
  },
  {
    availability: "free",
    label: "Free",
    responseKeys: ["free", "ads"],
  },
  {
    availability: "rent-buy",
    label: "Rent/Buy",
    responseKeys: ["rent", "buy"],
  },
] as const satisfies readonly {
  availability: MovieWatchProviderAvailability;
  label: string;
  responseKeys: readonly TmdbWatchProviderResponseKey[];
}[];

const WATCH_PROVIDER_PLATFORM_ALIASES: Record<string, string> = {
  "prime video": "amazon",
  "amazon prime video": "amazon",
  "amazon video": "amazon",
  "apple tv plus": "apple tv",
  "apple tv store": "apple tv",
  "peacock premium": "peacock",
  "peacock premium plus": "peacock",
  "netflix standard with ads": "netflix",
};

type RecommendationMovieOptions = {
  includeInternationalMovies?: boolean;
  preferredLanguage?: string;
  preferredRegion?: string;
};

type DiscoverGenreFilter = {
  searchAnyGenres?: readonly number[];
  searchFallbackGenres?: readonly number[];
  withAnyGenres?: readonly number[];
  withGenres?: readonly number[];
  withKeywords?: readonly number[];
  withoutGenres?: readonly number[];
};

const HARD_MISMATCH_GENRE_IDS = [
  HORROR_GENRE_ID,
  SCIENCE_FICTION_GENRE_ID,
  THRILLER_GENRE_ID,
] as const;

const CUSTOM_GENRE_FILTERS: Record<string, DiscoverGenreFilter> = {
  [String(FAMILY_GENRE_ID)]: {
    searchAnyGenres: [FAMILY_GENRE_ID, ANIMATION_GENRE_ID],
    withAnyGenres: [FAMILY_GENRE_ID, ANIMATION_GENRE_ID],
  },
  [String(MUSIC_GENRE_ID)]: {
    searchFallbackGenres: [MUSIC_GENRE_ID],
    withKeywords: [MUSICAL_KEYWORD_ID],
    withoutGenres: HARD_MISMATCH_GENRE_IDS,
  },
  [ROMCOM_GENRE_FILTER_ID]: {
    searchFallbackGenres: [ROMANCE_GENRE_ID, COMEDY_GENRE_ID],
    withGenres: [ROMANCE_GENRE_ID, COMEDY_GENRE_ID],
    withoutGenres: HARD_MISMATCH_GENRE_IDS,
  },
  [SUPERHERO_GENRE_FILTER_ID]: {
    searchAnyGenres: [
      ACTION_GENRE_ID,
      ADVENTURE_GENRE_ID,
      COMEDY_GENRE_ID,
      FANTASY_GENRE_ID,
      SCIENCE_FICTION_GENRE_ID,
    ],
    withKeywords: [SUPERHERO_KEYWORD_ID],
  },
};

export const MOVIE_GENRE_FILTERS = [
  { id: String(ACTION_GENRE_ID), name: "Action" },
  { id: String(ADVENTURE_GENRE_ID), name: "Adventure" },
  { id: String(ANIMATION_GENRE_ID), name: "Animation" },
  { id: String(COMEDY_GENRE_ID), name: "Comedy" },
  { id: String(DOCUMENTARY_GENRE_ID), name: "Documentary" },
  { id: String(DRAMA_GENRE_ID), name: "Drama" },
  { id: String(FAMILY_GENRE_ID), name: "Family" },
  { id: String(FANTASY_GENRE_ID), name: "Fantasy" },
  { id: String(HORROR_GENRE_ID), name: "Horror" },
  { id: String(MYSTERY_GENRE_ID), name: "Mystery" },
  { id: String(MUSIC_GENRE_ID), name: "Musical" },
  { id: String(ROMANCE_GENRE_ID), name: "Romance" },
  { id: ROMCOM_GENRE_FILTER_ID, name: "Rom-Com" },
  { id: String(SCIENCE_FICTION_GENRE_ID), name: "Sci-Fi" },
  { id: SUPERHERO_GENRE_FILTER_ID, name: SUPERHERO_GENRE_FILTER_NAME },
  { id: String(THRILLER_GENRE_ID), name: "Thriller" },
  { id: String(WAR_GENRE_ID), name: "War" },
  { id: String(WESTERN_GENRE_ID), name: "Western" },
];

function getToken() {
  return process.env.TMDB_API_TOKEN;
}

export function tmdbImagePath(path?: string | null) {
  const trimmedPath = path?.trim();

  if (
    !trimmedPath ||
    trimmedPath.toLowerCase() === "null" ||
    trimmedPath.toLowerCase() === "undefined"
  ) {
    return null;
  }

  if (trimmedPath.startsWith("http://") || trimmedPath.startsWith("https://")) {
    try {
      const url = new URL(trimmedPath);

      if (url.pathname === "/_next/image") {
        return tmdbImagePath(url.searchParams.get("url"));
      }

      if (url.hostname !== "image.tmdb.org") {
        return null;
      }

      return url.pathname.match(/^\/t\/p\/[^/]+(\/.+)$/)?.[1] ?? null;
    } catch {
      return null;
    }
  }

  if (trimmedPath.startsWith("/_next/image")) {
    try {
      const nextImageUrl = new URL(trimmedPath, "https://popscoremovies.com");
      return tmdbImagePath(nextImageUrl.searchParams.get("url"));
    } catch {
      return null;
    }
  }

  if (trimmedPath.startsWith("/t/p/")) {
    return trimmedPath.match(/^\/t\/p\/[^/]+(\/.+)$/)?.[1] ?? null;
  }

  return trimmedPath.startsWith("/") ? trimmedPath : `/${trimmedPath}`;
}

function normalizeTmdbImageUrl(path: string | null, size: string) {
  try {
    const imagePath = tmdbImagePath(path);

    return imagePath ? `${TMDB_IMAGE_BASE_URL}/${size}${imagePath}` : null;
  } catch {
    return null;
  }
}

export function posterUrl(path: string | null, size = "w500") {
  return normalizeTmdbImageUrl(path, size);
}

export function backdropUrl(path: string | null, size = "w1280") {
  return normalizeTmdbImageUrl(path, size);
}

export function movieHasBrowseArtwork(movie: MovieSummary) {
  return Boolean(
    tmdbImagePath(movie.poster_path) && tmdbImagePath(movie.backdrop_path)
  );
}

export function formatReleaseMonthYear(releaseDate: string) {
  const [year, month] = releaseDate.split("-");
  const monthNumber = Number(month);

  if (!year || !monthNumber) {
    return "";
  }

  const monthName = new Intl.DateTimeFormat("en-US", {
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(Number(year), monthNumber - 1, 1)));

  return `${monthName} ${year}`;
}

// Only opt-in, read-only TMDB responses. Never store request headers, user
// preferences or supplemental provider results. Limit retention on warm workers.
const parsedPages = new Map<string, { expires: number; value: unknown }>();

async function parseTmdbJson<T>(response: Response, key?: string) {
  try {
    const jsonText = await response.text();
    const value = JSON.parse(jsonText) as T;
    if (key && value && jsonText.length <= 256_000) {
      if (parsedPages.size >= 64) {
        const oldest = parsedPages.keys().next().value;
        if (oldest) parsedPages.delete(oldest);
      }
      parsedPages.set(key, { expires: Date.now() + 60_000, value });
    }
    return value;
  } catch {
    return null;
  }
}

async function tmdbFetch<T>(
  path: string,
  options: TmdbFetchOptions = {}
): Promise<T | null> {
  const token = getToken();

  if (!token) {
    if (options.strict) throw new Error("TMDB is not configured.");
    return null;
  }

  const key = options.reuseParsed && typeof window === "undefined" ? path : undefined;
  if (key) {
    const hit = parsedPages.get(key);
    if (hit && hit.expires > Date.now()) return hit.value as T;
    if (hit) parsedPages.delete(key);
  }

  const response = await fetch(`${TMDB_BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Accept-Encoding": "identity",
    },
    next: { revalidate: options.revalidate ?? TMDB_DEFAULT_CACHE_SECONDS },
    signal: options.signal,
  });

  if (!response.ok) {
    if (options.strict && !(options.allowNotFound && response.status === 404)) throw new Error("Movie lookup temporarily unavailable. Retry later.");
    return null;
  }

  if (options.maxResponseAgeSeconds !== undefined) {
    const age = response.headers.get("age");
    const date = response.headers.get("date");
    if ((age !== null && (!/^\d+$/.test(age) || Number(age) > options.maxResponseAgeSeconds)) ||
        (date !== null && (!Number.isFinite(Date.parse(date)) ||
          Date.now() - Date.parse(date) > options.maxResponseAgeSeconds * 1000))) return null;
  }
  return parseTmdbJson<T>(response, key);
}

function compareWatchProviders(
  firstProvider: MovieWatchProvider,
  secondProvider: MovieWatchProvider
) {
  const priorityDifference =
    firstProvider.displayPriority - secondProvider.displayPriority;

  if (priorityDifference !== 0) {
    return priorityDifference;
  }

  return firstProvider.providerName.localeCompare(secondProvider.providerName);
}

function watchProviderDisplayPriority(provider: TmdbWatchProvider) {
  return typeof provider.display_priority === "number" &&
    Number.isFinite(provider.display_priority)
    ? provider.display_priority
    : Number.MAX_SAFE_INTEGER;
}

function normalizeWatchProviderName(providerName: string) {
  return providerName
    .replace(/\s*\((?:standard|basic)?\s*with ads\)\s*$/i, "")
    .replace(/\s+(?:standard|basic)?\s*with ads\s*$/i, "")
    .replace(/\s+(?:amazon|apple tv|roku premium)\s+channel\s*$/i, "")
    .replace(/\s+premium\s+plus\s*$/i, "")
    .replace(/\s+(?:premium|essential|ad-free|no ads)\s*$/i, "")
    .replace(/\s+store\s*$/i, "")
    .trim();
}

function watchProviderPlatformKey(providerName: string) {
  const normalizedName = normalizeWatchProviderName(providerName)
    .toLowerCase()
    .replace(/\+/g, " plus")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

  return WATCH_PROVIDER_PLATFORM_ALIASES[normalizedName] ?? normalizedName;
}

function movieWatchProviderGroups(
  regionData: TmdbMovieWatchProviderRegion
): MovieWatchProviderGroup[] {
  return WATCH_PROVIDER_GROUPS.map((group) => {
    const seenProviderKeys = new Set<string>();
    const providers = group.responseKeys
      .flatMap((responseKey) => regionData[responseKey] ?? [])
      .filter((provider) => {
        const providerName = normalizeWatchProviderName(provider.provider_name);
        const providerKey = watchProviderPlatformKey(provider.provider_name);

        if (
          !providerName ||
          !Number.isFinite(provider.provider_id) ||
          !providerKey ||
          seenProviderKeys.has(providerKey)
        ) {
          return false;
        }

        seenProviderKeys.add(providerKey);
        return true;
      })
      .map<MovieWatchProvider>((provider) => ({
        availability: group.availability,
        displayPriority: watchProviderDisplayPriority(provider),
        logoPath: tmdbImagePath(provider.logo_path),
        providerId: provider.provider_id,
        providerName: normalizeWatchProviderName(provider.provider_name),
      }))
      .sort(compareWatchProviders);

    return {
      availability: group.availability,
      label: group.label,
      providers,
    };
  }).filter((group) => group.providers.length > 0);
}

function recentReleaseDates() {
  const today = new Date().toISOString().slice(0, 10);
  const recentCutoff = new Date();
  recentCutoff.setFullYear(recentCutoff.getFullYear() - 2);

  return {
    recentCutoffDate: recentCutoff.toISOString().slice(0, 10),
    today,
  };
}

function genreFilterForId(genreId = ""): DiscoverGenreFilter | null {
  const trimmedGenreId = genreId.trim();

  if (!trimmedGenreId) {
    return null;
  }

  const customFilter = CUSTOM_GENRE_FILTERS[trimmedGenreId];

  if (customFilter) {
    return customFilter;
  }

  const tmdbGenreId = Number(trimmedGenreId);

  if (!Number.isFinite(tmdbGenreId)) {
    return null;
  }

  return {
    searchFallbackGenres: [tmdbGenreId],
    withGenres: [tmdbGenreId],
  };
}

function addDiscoverGenreFilter(
  params: URLSearchParams,
  filter: DiscoverGenreFilter | null
) {
  if (!filter) {
    return;
  }

  if (filter.withGenres?.length || filter.withAnyGenres?.length) {
    params.set(
      "with_genres",
      filter.withGenres?.length
        ? filter.withGenres.join(",")
        : filter.withAnyGenres?.join("|") ?? ""
    );
  }

  if (filter.withKeywords?.length) {
    params.set("with_keywords", filter.withKeywords.join("|"));
  }

  if (filter.withoutGenres?.length) {
    params.set("without_genres", filter.withoutGenres.join(","));
  }
}

function hasAllGenreIds(movie: MovieSummary, genreIds: readonly number[] = []) {
  return genreIds.every((genreId) => movie.genre_ids?.includes(genreId));
}

function hasAnyGenreId(movie: MovieSummary, genreIds: readonly number[] = []) {
  return genreIds.some((genreId) => movie.genre_ids?.includes(genreId));
}

function movieMatchesGenreFilter(
  movie: MovieSummary,
  genreId = "",
  source: "discover" | "search" = "discover"
) {
  if (movie.adult === true) return false;
  const filter = genreFilterForId(genreId);

  if (!filter) {
    return true;
  }

  const requiredGenres =
    source === "search"
      ? (filter.searchFallbackGenres ?? filter.withGenres)
      : filter.withGenres;
  const anyGenres =
    source === "search"
      ? (filter.searchAnyGenres ?? filter.withAnyGenres)
      : filter.withAnyGenres;

  return (
    hasAllGenreIds(movie, requiredGenres) &&
    (!anyGenres?.length || hasAnyGenreId(movie, anyGenres)) &&
    !hasAnyGenreId(movie, filter.withoutGenres)
  );
}

export function isCustomStreamingGenre(genre: string) {
  return genre === ROMCOM_GENRE_FILTER_ID || genre === SUPERHERO_GENRE_FILTER_ID;
}

export function applyStreamingGenreFilter(params: URLSearchParams, genre: string) {
  if (isCustomStreamingGenre(genre)) {
    addDiscoverGenreFilter(params, genreFilterForId(genre));
  } else if (genre) {
    params.set("with_genres", genre);
  }
}

export function matchesStreamingGenre(movie: MovieSummary, genre: string) {
  return isCustomStreamingGenre(genre)
    ? movieMatchesGenreFilter(movie, genre)
    : !genre || Boolean(movie.genre_ids?.includes(Number(genre)));
}

export async function matchesSavedStreamingGenre(movieId: number, genre: string) {
  const filter = genreFilterForId(genre);
  const movie = await tmdbFetch<MovieDetails>(
    `/movie/${movieId}${filter?.withKeywords?.length ? "?append_to_response=keywords" : ""}`,
    { strict: true, allowNotFound: true, signal: AbortSignal.timeout(15000) }
  );
  if (!movie || !matchesStreamingGenre({ ...movie, genre_ids: movie.genres.map(item => item.id) }, genre)) {
    return false;
  }
  return movie.adult !== true && (genre !== SUPERHERO_GENRE_FILTER_ID || movieHasSuperheroKeyword(movie));
}

function discoverMoviesPath({
  genreId = "",
  includeInternationalMovies,
  includeRecentDates,
  page,
  preferredLanguage,
  preferredRegion,
}: {
  genreId?: string;
  includeRecentDates: boolean;
  page: number;
} & RecommendationMovieOptions) {
  const params = new URLSearchParams({
    include_adult: "false",
    include_video: "false",
    language: "en-US",
    page: String(page),
    sort_by: "popularity.desc",
  });

  if (includeRecentDates) {
    const { recentCutoffDate, today } = recentReleaseDates();

    params.set(preferredRegion ? "release_date.gte" : "primary_release_date.gte", recentCutoffDate);
    params.set(preferredRegion ? "release_date.lte" : "primary_release_date.lte", today);
    if (preferredRegion) params.set("with_release_type", "2|3|4|5|6");
  }

  addDiscoverGenreFilter(params, genreFilterForId(genreId));

  if (preferredLanguage) {
    params.set(
      "language",
      preferredRegion
        ? `${preferredLanguage}-${preferredRegion}`
        : preferredLanguage
    );

    if (!includeInternationalMovies) {
      params.set("with_original_language", preferredLanguage);
    }
  }

  if (preferredRegion) {
    params.set("region", preferredRegion);
  }

  return `/discover/movie?${params.toString()}`;
}

function moviesPath(query: string, page: number, genreId = "", preferredRegion = "") {
  const trimmedQuery = query.trim();

  if (trimmedQuery) {
    const params = new URLSearchParams({
      include_adult: "false",
      language: "en-US",
      page: String(page),
      query: trimmedQuery,
    });

    return `/search/movie?${params.toString()}`;
  }

  return discoverMoviesPath({ genreId, includeRecentDates: true, page, preferredRegion });
}

function releaseTime(movie: MovieSummary) {
  const time = new Date(movie.release_date).getTime();

  return Number.isNaN(time) ? 0 : time;
}

function compareLatestPopular(a: MovieSummary, b: MovieSummary) {
  const popularityDifference = (b.popularity ?? 0) - (a.popularity ?? 0);

  if (popularityDifference !== 0) {
    return popularityDifference;
  }

  return releaseTime(b) - releaseTime(a);
}

function uniqueMovies(movies: MovieSummary[], keepEvents = false) {
  const seenMovieIds = new Set<number>();

  const distinct = movies.filter((movie) => {
    if (seenMovieIds.has(movie.id)) {
      return false;
    }

    seenMovieIds.add(movie.id);
    return true;
  });
  return keepEvents ? distinct : withoutDuplicatePremieres(distinct);
}

function compareSearchMatches(query: string) {
  return (a: MovieSummary, b: MovieSummary) => {
    const scoreDifference =
      movieTitleSearchScore(a.title, query) -
      movieTitleSearchScore(b.title, query);

    if (scoreDifference !== 0) {
      return scoreDifference;
    }

    return compareLatestPopular(a, b);
  };
}

function includesIt1990(query: string, genreId: string) {
  return (
    (!genreId || genreId === String(HORROR_GENRE_ID)) &&
    /^(?:it|it 1990|stephen kings it|stephen kings it 1990)$/i.test(
      query.trim().replace(/[’']/g, "").replace(/\s+/g, " ")
    )
  );
}

async function getIt1990(): Promise<MovieDetails | null> {
  const tv = await tmdbFetch<TmdbItMiniseries>(
    `/tv/${IT_1990_TMDB_TV_ID}?append_to_response=credits,videos`
  );

  if (!tv) return null;

  return {
    id: IT_1990_POPSCORE_ID,
    title: "It (1990)",
    overview: tv.overview,
    poster_path: tv.poster_path,
    backdrop_path: tv.backdrop_path,
    original_language: tv.original_language,
    popularity: tv.popularity,
    vote_average: tv.vote_average,
    release_date: tv.first_air_date,
    genre_ids: [HORROR_GENRE_ID],
    genres: [{ id: HORROR_GENRE_ID, name: "Horror" }],
    runtime: null,
    tagline: "The 1990 TV miniseries starring Tim Curry.",
    videos: tv.videos,
    credits: tv.credits,
  };
}

async function getFuzzyMovieFallbacks(
  query: string,
  limit: number,
  genreId = "",
  existingMovies: MovieSummary[] = []
) {
  const fallbackLimit = Math.min(MAX_MOVIE_RESULTS, Math.max(limit, 120));
  const fallbackPages = Math.ceil(fallbackLimit / TMDB_PAGE_SIZE);
  const existingMovieIds = new Set(existingMovies.map((movie) => movie.id));
  const movies: MovieSummary[] = [];

  for (
    let page = 1;
    page <= fallbackPages && movies.length < fallbackLimit;
    page++
  ) {
    const data = await tmdbFetch<TmdbListResponse>(
      discoverMoviesPath({ genreId, includeRecentDates: false, page })
    );

    if (!data?.results?.length) {
      break;
    }

    movies.push(
      ...data.results.filter(
        (movie) =>
          !existingMovieIds.has(movie.id) &&
          movieHasBrowseArtwork(movie) &&
          movieMatchesGenreFilter(movie, genreId) &&
          Number.isFinite(movieTitleSearchScore(movie.title, query))
      )
    );
  }

  return uniqueMovies(movies)
    .sort(compareSearchMatches(query))
    .slice(0, Math.max(limit - existingMovies.length, 0));
}

// Read the first page to discover the limit, then overlap at most three pages.
// Yield in page order so filtering, ranking, and early termination stay stable.
async function* moviePages(pathForPage: (page: number) => string, requestedPages: number, reuseParsed = false) {
  const first = await tmdbFetch<TmdbListResponse>(pathForPage(1), { reuseParsed });
  if (!first?.results?.length) return;
  yield { ...first, results: first.results };
  const lastPage = Math.min(requestedPages, first.total_pages ?? requestedPages);
  for (let start = 2; start <= lastPage; start += 3) {
    const pages = await Promise.all(Array.from(
      { length: Math.min(3, lastPage - start + 1) },
      (_, index) => tmdbFetch<TmdbListResponse>(pathForPage(start + index), { reuseParsed })
    ));
    for (const page of pages) {
      if (!page?.results?.length) return;
      yield { ...page, results: page.results };
    }
  }
}

export async function getMovies(
  query = "",
  limit = MAX_MOVIE_RESULTS,
  genreId = "",
  preferredRegion = ""
) {
  const requestedLimit = Math.min(Math.max(limit, 1), MAX_MOVIE_RESULTS);
  const requestedPages = Math.ceil(requestedLimit / TMDB_PAGE_SIZE);
  const movies: MovieSummary[] = [];
  const resultSource = query.trim() ? "search" : "discover";
  const searchQueries =
    resultSource === "search" ? getMovieSearchQueries(query) : [query];

  for (const searchQuery of searchQueries) {
    if (movies.length >= requestedLimit && uniqueMovies(movies).length >= requestedLimit) break;
    const isOriginalQuery = searchQuery === query;
    const pageLimit =
      resultSource === "search" && !isOriginalQuery
        ? Math.min(requestedPages, 3)
        : requestedPages;

    for await (const data of moviePages(page => moviesPath(searchQuery, page, genreId, preferredRegion), pageLimit, resultSource === "discover" && Boolean(genreId))) {
      if (movies.length >= requestedLimit && uniqueMovies(movies).length >= requestedLimit) break;
      const nextMovies = data.results.filter(
        (movie) =>
          movieMatchesGenreFilter(movie, genreId, resultSource) &&
          (isOriginalQuery ||
            Number.isFinite(movieTitleSearchScore(movie.title, query))) &&
          (resultSource === "search" || movieHasBrowseArtwork(movie))
      );

      movies.push(...nextMovies);
    }
  }

  if (resultSource === "search") {
    const it1990 = includesIt1990(query, genreId) ? await getIt1990() : null;
    const fuzzyMatches =
      movies.length < requestedLimit
        ? await getFuzzyMovieFallbacks(query, requestedLimit, genreId, movies)
        : [];

    const movieMatches = uniqueMovies([...movies, ...fuzzyMatches])
      .sort(compareSearchMatches(query))
      .slice(0, requestedLimit - (it1990 ? 1 : 0));

    return it1990
      ? [...movieMatches, it1990].sort(compareSearchMatches(query))
      : movieMatches;
  }

  if (genreId === String(HORROR_GENRE_ID)) {
    const it1990 = await getIt1990();
    if (it1990) {
      return [it1990, ...uniqueMovies(movies).sort(compareLatestPopular)].slice(
        0,
        requestedLimit
      );
    }
  }

  return uniqueMovies(movies).sort(compareLatestPopular).slice(0, requestedLimit);
}

function recommendationMoviesPath(
  page: number,
  genreId: string,
  options: RecommendationMovieOptions = {}
) {
  return discoverMoviesPath({
    genreId,
    includeRecentDates: false,
    page,
    ...options,
  });
}

export async function getRecommendationMovies(
  genreId: string,
  limit = MAX_MOVIE_RESULTS,
  options: RecommendationMovieOptions = {}
) {
  const requestedLimit = Math.min(Math.max(limit, 10), MAX_MOVIE_RESULTS);
  const requestedPages = Math.ceil(requestedLimit / TMDB_PAGE_SIZE);
  const movies: MovieSummary[] = [];
  for await (const data of moviePages(page => recommendationMoviesPath(page, genreId, options), requestedPages)) {
    if (movies.length >= requestedLimit) break;
    const nextMovies = data.results.filter(
      (movie) =>
        movieMatchesGenreFilter(movie, genreId) && movieHasBrowseArtwork(movie)
    );

    movies.push(...nextMovies);
  }

  return withoutDuplicatePremieres(movies).sort(compareLatestPopular).slice(0, requestedLimit);
}

// Questionnaire selection needs keywords but never cast, crew or videos.
export async function getRatingMovie(id: string) {
  if (id === String(IT_1990_POPSCORE_ID)) return getIt1990();
  if (!/^[1-9]\d*$/.test(id)) return null;
  const movie = await tmdbFetch<MovieDetails>(`/movie/${id}?append_to_response=keywords`, { reuseParsed: true });
  return movie?.adult === true ? null : movie;
}

export async function getMovie(id: string, options: TmdbFetchOptions = {}) {
  if (id === String(IT_1990_POPSCORE_ID)) {
    return getIt1990();
  }

  if (!/^[1-9]\d*$/.test(id)) return null;
  const movie = await tmdbFetch<MovieDetails>(
    `/movie/${id}?append_to_response=credits,videos,keywords`, options
  );
  return movie?.adult === true ? null : movie;
}

export async function getMovieWatchProviders(
  movieId: string,
  preferredRegion: string,
  supplement: typeof secondarySubscriptions
): Promise<MovieWatchProviders | null> {
  const normalizedMovieId = movieId.trim();

  if (!/^\d+$/.test(normalizedMovieId)) {
    return null;
  }

  const region = normalizeMovieRegion(preferredRegion) || "US";
  const title = normalizedMovieId === String(IT_1990_POPSCORE_ID)
    ? `tv/${IT_1990_TMDB_TV_ID}`
    : `movie/${normalizedMovieId}`;
  const data = await tmdbFetch<TmdbMovieWatchProvidersResponse>(`/${title}/watch/providers`, {
    revalidate: TMDB_WATCH_PROVIDER_CACHE_SECONDS,
  }).catch(() => null);
  const regionData = data?.results?.[region] ?? {};
  const platforms = new Set(regionData.flatrate?.map(p => watchProviderPlatformKey(p.provider_name)));
  // Reuse cached results for everyone, only spend quota on sparse listings.
  const subscriptions = await supplement(title, region, platforms.size < 2);
  const groups = movieWatchProviderGroups({
    ...regionData,
    flatrate: [...(regionData.flatrate ?? []), ...subscriptions],
  });

  if (!groups.length) {
    return null;
  }

  return {
    groups,
    link: regionData.link ?? null,
    region,
  };
}

export function movieHasSuperheroKeyword(movie: MovieDetails) {
  const keywords = [
    ...(movie.keywords?.keywords ?? []),
    ...(movie.keywords?.results ?? []),
  ];

  return keywords.some(
    (keyword) =>
      keyword.id === SUPERHERO_KEYWORD_ID ||
      keyword.name.trim().toLowerCase() === "superhero"
  );
}

export function movieFilterGenreNames(movie: MovieDetails) {
  const genres = movie.genres.map((genre) => genre.name);

  if (movieHasSuperheroKeyword(movie)) {
    genres.push(SUPERHERO_GENRE_FILTER_NAME);
  }

  return Array.from(new Set(genres));
}

function bestImagePath(
  images: TmdbMovieImage[] = [],
  excludePaths: (string | null | undefined)[] = []
) {
  const excludedImagePaths = new Set(
    excludePaths
      .map((path) => tmdbImagePath(path))
      .filter((path): path is string => Boolean(path))
  );

  return [...images]
    .filter((image) => {
      const imagePath = tmdbImagePath(image.file_path);

      return Boolean(
        imagePath &&
          !excludedImagePaths.has(imagePath) &&
          posterUrl(imagePath)
      );
    })
    .sort((a, b) => {
      const languageScore =
        Number(b.iso_639_1 === null) - Number(a.iso_639_1 === null);

      if (languageScore !== 0) {
        return languageScore;
      }

      const voteCountDifference = (b.vote_count ?? 0) - (a.vote_count ?? 0);

      if (voteCountDifference !== 0) {
        return voteCountDifference;
      }

      return (b.vote_average ?? 0) - (a.vote_average ?? 0);
    })[0]?.file_path ?? null;
}

export async function getMovieImageFallbacks(
  id: string,
  excludePaths: (string | null | undefined)[] = []
) {
  const images = await tmdbFetch<TmdbMovieImagesResponse>(
    id === String(IT_1990_POPSCORE_ID)
      ? `/tv/${IT_1990_TMDB_TV_ID}/images`
      : `/movie/${id}/images`
  );

  return {
    backdropPath: bestImagePath(images?.backdrops, excludePaths),
    posterPath: bestImagePath(images?.posters, excludePaths),
  };
}

export async function getStreamingProviders(region: string) {
  const data = await tmdbFetch<{ results: TmdbWatchProvider[] }>(
    `/watch/providers/movie?watch_region=${encodeURIComponent(region)}&language=en-US`,
    { strict: true, signal: AbortSignal.timeout(15000), revalidate: 43200 }
  );
  if (!data) throw new Error("Streaming services unavailable.");
  return data.results.sort((a, b) => (a.display_priority ?? 999) - (b.display_priority ?? 999));
}

export async function getStreamingMovies(params: URLSearchParams) {
  const data = await tmdbFetch<TmdbListResponse>(`/discover/movie?${params}`, {
    strict: true, signal: AbortSignal.timeout(15000), revalidate: 3600,
  });
  if (!data) throw new Error("Streaming movies unavailable.");
  return { movies: (data.results ?? []).filter(movie => !movie.adult), totalPages: Math.min(data.total_pages ?? 1, 500) };
}

export function isTmdbConfigured() {
  return Boolean(getToken());
}

export type MovieCollectionSummary = {
  adult?: boolean;
  id: number;
  name: string;
  poster_path: string | null;
};

// Confirmed explicit collection reported on PopScore. Block even if the
// provider's classification is missing or incorrect.
const BLOCKED_COLLECTION_IDS = new Set([1400726]);

export async function searchMovieCollections(query: string): Promise<MovieCollectionSummary[]> {
  if (query.trim().length < 2) return [];
  const params = new URLSearchParams({ query: query.trim(), include_adult: "false", language: "en-US" });
  const data = await tmdbFetch<{ results?: MovieCollectionSummary[] }>(`/search/collection?${params}`);
  const candidates = (data?.results ?? []).filter(item => item.adult !== true && !BLOCKED_COLLECTION_IDS.has(item.id) && Number.isSafeInteger(item.id) && item.id > 0 && item.name).slice(0, 4);
  const verified = await Promise.all(candidates.map(async item => {
    const collection = await getMovieCollection(String(item.id)).catch(() => null);
    return collection?.parts.length ? item : null;
  }));
  return verified.filter((item): item is MovieCollectionSummary => item !== null);
}

export async function getMovieCollection(id: string) {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return null;
  if (BLOCKED_COLLECTION_IDS.has(Number(id))) return null;
  const data = await tmdbFetch<MovieCollectionSummary & { parts?: MovieSummary[] }>(`/collection/${id}?language=en-US`);
  if (!data?.name || data.adult === true || !Array.isArray(data.parts)) return null;
  const safeParts: MovieSummary[] = [];
  const parts = uniqueMovies(data.parts);
  for (let index = 0; index < parts.length; index += 4) {
    const verified = await Promise.all(parts.slice(index, index + 4).map(async movie => {
      if (movie.adult === true) return null;
      if (movie.adult === false) return movie;
      const details = await getMovie(String(movie.id)).catch(() => null);
      return details?.adult === false ? movie : null;
    }));
    safeParts.push(...verified.filter((movie): movie is MovieSummary => movie !== null));
  }
  // Do not expose the title or artwork of collections with no eligible movies.
  if (!safeParts.length) return null;
  return {
    ...data,
    parts: safeParts.sort((a, b) =>
      (a.release_date || "9999").localeCompare(b.release_date || "9999") || a.id - b.id
    ),
  };
}

// A bounded, complete title search for background identity matching. Unlike
// discovery search, it never adds trending/fuzzy fallback movies.
export async function getMatchingMovieCandidates(query: string) {
  const movies: MovieSummary[] = [];
  for (let page = 1; page <= 10; page++) {
    const params = new URLSearchParams({ query, include_adult: "false", language: "en-US", page: String(page) });
    const data = await tmdbFetch<TmdbListResponse>(`/search/movie?${params}`, { signal: AbortSignal.timeout(15000) });
    if (!data || !Array.isArray(data.results) || typeof data.total_pages !== "number" || !Number.isInteger(data.total_pages)) throw new Error("Movie matching search unavailable.");
    if (data.total_pages > 10) return []; // Too broad: leave for administrator review.
    movies.push(...data.results.filter(movie => movie.adult === false));
    if (page >= data.total_pages) return uniqueMovies(movies, true);
  }
  throw new Error("Movie matching search incomplete.");
}

// Used only on the server by migration identity matching.
export async function getMovieByImdbId(id: string) {
  if (!/^tt\d{5,12}$/.test(id)) return null;
  const data = await tmdbFetch<{ movie_results: MovieSummary[] }>(`/find/${id}?external_source=imdb_id`, { strict: true, signal: AbortSignal.timeout(15000) });
  if (!data) throw new Error("Movie identifier lookup unavailable.");
  const movies = data.movie_results.filter(movie => movie.adult === false);
  return movies.length === 1 ? movies[0].id : null;
}

export async function getImportSeedRecommendations(ids: string[]) {
  const results = await Promise.all(ids.slice(0, 3).filter(id => /^[1-9]\d*$/.test(id)).map(id => tmdbFetch<TmdbListResponse>(`/movie/${id}/recommendations?language=en-US&page=1`)));
  return uniqueMovies(results.flatMap(result => result?.results ?? []).filter(movie => movie.adult === false));
}

export async function getStreamingSearchPage(query: string, page: number) {
  const params = new URLSearchParams({ query, page: String(page), include_adult: "false", language: "en-US" });
  const result = await tmdbFetch<TmdbListResponse>(`/search/movie?${params}`, { strict: true, signal: AbortSignal.timeout(15000) });
  if (!result) throw new Error("Streaming search unavailable.");
  return result;
}

export async function getStreamingSubscriptionIds(movieId: number, region: string) {
  const result = await tmdbFetch<TmdbMovieWatchProvidersResponse>(`/movie/${movieId}/watch/providers`, { strict: true, allowNotFound: true, signal: AbortSignal.timeout(15000), revalidate: 43200 });
  if (!result) return []; // A removed movie (404) has no verified subscription availability.
  return (result.results?.[region]?.flatrate ?? []).map(provider => provider.provider_id);
}

export type StreamingOffer = {
  providerId: number;
  providerName: string;
  payment: "subscription" | "rent-buy";
};

export async function getMovieStreamingCoverage(movieId: number, region: string) {
  const details = await tmdbFetch<Pick<MovieDetails, "adult" | "release_date" | "runtime"> & {
    "watch/providers"?: TmdbMovieWatchProvidersResponse;
  }>(`/movie/${movieId}?append_to_response=watch/providers`, {
    strict: true, allowNotFound: true, signal: AbortSignal.timeout(8000), revalidate: 3600,
  });
  if (!details || details.adult || !details.release_date ||
      details.release_date > new Date().toISOString().slice(0, 10)) return null;
  const data = details["watch/providers"]?.results?.[region];
  const offers = new Map<string, StreamingOffer>();
  function add(providers: TmdbWatchProvider[], payment: StreamingOffer["payment"]) {
    for (const provider of providers) {
      if (!Number.isInteger(provider.provider_id) || !provider.provider_name?.trim()) continue;
      offers.set(`${provider.provider_id}:${payment}`, {
        providerId: provider.provider_id, providerName: provider.provider_name, payment,
      });
    }
  }
  add(data?.flatrate ?? [], "subscription");
  add([...(data?.rent ?? []), ...(data?.buy ?? [])], "rent-buy");
  const runtime = typeof details.runtime === "number" && Number.isFinite(details.runtime) && details.runtime > 0 ? details.runtime : null;
  return { runtime, releaseDate: details.release_date, offers: [...offers.values()], availabilityKnown: Boolean(data && Array.isArray(data.flatrate)) || offers.size > 0 };
}

export async function getStreamingRuntimeAndOffers(movieId: number, region: string) {
  const coverage = await getMovieStreamingCoverage(movieId, region);
  return coverage?.runtime ? { ...coverage, runtime: coverage.runtime } : null;
}

// Use an uncached provider read for alert decisions. Sparse responses do not
// establish that a subscription was removed.
export async function getFreshStreamingInclusion(movieId: number, region: string) {
  const checkedAt = new Date().toISOString();
  const data = await tmdbFetch<TmdbMovieWatchProvidersResponse>(`/movie/${movieId}/watch/providers`, {
    strict: true, allowNotFound: true, signal: AbortSignal.timeout(8000), revalidate: 0, maxResponseAgeSeconds: 900,
  });
  const result = data?.results?.[region];
  if (!result || !Array.isArray(result.flatrate)) return { checkedAt, providers: null };
  const providers = result.flatrate.map(offer => offer?.provider_id);
  const hasEvidence = providers.length > 0 || [result.rent, result.buy, result.free, result.ads].some(list =>
    Array.isArray(list) && list.some(offer => Number.isSafeInteger(offer?.provider_id) && offer.provider_id > 0));
  return { checkedAt, providers: hasEvidence && providers.every(id => Number.isSafeInteger(id) && id > 0) ? providers : null };
}

export async function getRecentlyReleasedStreamingMovie(movie: MovieSummary, region: string, today: string) {
  const details = await tmdbFetch<Pick<MovieSummary, "adult" | "release_date"> & {
    "watch/providers"?: TmdbMovieWatchProvidersResponse;
  }>(`/movie/${movie.id}?append_to_response=watch/providers`, {
    signal: AbortSignal.timeout(8000),
    revalidate: 43200,
  });
  if (!details?.release_date || details.release_date > today || details.adult) return null;
  const providers = details["watch/providers"]?.results?.[region]?.flatrate ?? [];
  return {
    movie: { ...movie, release_date: details.release_date },
    providers: providers.map(provider => provider.provider_id),
  };
}


export async function getHomepageMovies(
  shelf: "trending" | "upcoming",
  region: string,
  today: string,
  expanded: boolean
) {
  const params = new URLSearchParams({ language: "en-US", include_adult: "false" });
  if (shelf === "upcoming") {
    const end = new Date(today + "T00:00:00Z");
    end.setUTCDate(end.getUTCDate() + 120);
    params.set("sort_by", "popularity.desc");
    params.set("release_date.gte", today);
    params.set("release_date.lte", end.toISOString().slice(0, 10));
    params.set("with_release_type", "2|3");
    if (region) params.set("region", region);
  }

  const path = shelf === "upcoming" ? "/discover/movie" : "/trending/movie/week";
  const pages = await Promise.all(Array.from({ length: expanded ? 3 : 1 }, (_, index) => {
    const pageParams = new URLSearchParams(params);
    pageParams.set("page", String(index + 1));
    return tmdbFetch<TmdbListResponse>(`${path}?${pageParams}`, {
      reuseParsed: true,
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
  }));
  return uniqueMovies(pages.flatMap(page => page?.results ?? []))
    .filter(movie => !movie.adult && movieHasBrowseArtwork(movie) && movie.release_date &&
      (shelf === "upcoming"
        ? movie.release_date > today && movie.release_date <= (params.get("release_date.lte") ?? "")
        : movie.release_date <= today));
}
