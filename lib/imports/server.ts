import "server-only";
import {
  exactMovieMatch,
  matchImportedMovie,
  normalizeImportTitle,
  type ImportedMovie,
  type ImportMovieMeta,
} from "./letterboxd";
import {
  getMatchingMovieCandidates,
  getMovie,
  getMovieByImdbId,
} from "@/lib/tmdb";
import { resolveAutomaticRatingGenre } from "@/lib/rating-genre-resolver";

export class ImportError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export async function importUser(request: Request) {
  const token = request.headers.get("authorization");
  if (!token?.startsWith("Bearer "))
    throw new ImportError("Sign in to import your movie history.", 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key)
    throw new ImportError("Movie imports aren't configured yet.", 503);
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, Authorization: token },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok)
    throw new ImportError("Your session expired. Sign in again.", 401);
  const user = (await response.json()) as { id: string };
  if (!user.id) throw new ImportError("Sign in to continue.", 401);
  const expectedUser = request.headers.get("x-popscore-user");
  if (expectedUser && expectedUser !== user.id)
    throw new ImportError("Your account changed. Reopen the import.", 409);
  return user.id;
}
export async function importRest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new ImportError("Movie imports aren't configured yet.", 503);
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    if (detail?.message === "Daily import limit reached")
      throw new ImportError(
        "You've reached today's limit of five new exports. You can still resume an existing import. Try a new export tomorrow.",
        429,
      );
    throw new ImportError(
      "Something interrupted the import. Your existing PopScore data is safe. Try again.",
      503,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
export const importRpc = <T>(name: string, body: unknown) =>
  importRest<T>(`rpc/${name}`, { method: "POST", body: JSON.stringify(body) });
export type ImportSession = {
  id: string;
  user_id: string;
  status: "matching" | "preview" | "importing" | "completed";
  summary: Record<string, number>;
  matched: number;
  unmatched: number;
  imported: number;
  ratings_added: number;
  watchlist_added: number;
  views_added: number;
};
export async function ownedImport(id: string, user: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id))
    throw new ImportError("Import not found.", 404);
  const rows = await importRest<ImportSession[]>(
    `movie_imports?id=eq.${id}&user_id=eq.${user}&select=*`,
  );
  if (!rows[0]) throw new ImportError("Import not found.", 404);
  return rows[0];
}
const inFilter = (items: string[]) =>
  encodeURIComponent(`(${items.map((v) => JSON.stringify(v)).join(",")})`);

async function metadata(id: string): Promise<ImportMovieMeta | null> {
  const movie = await getMovie(id, {
    signal: AbortSignal.timeout(15000),
    strict: true,
  });
  if (!movie || movie.adult) return null;
  const genres = movie.genres.map((g) => g.name);
  return {
    movieId: String(movie.id),
    title: movie.title,
    posterPath: movie.poster_path,
    releaseDate: movie.release_date,
    genre: resolveAutomaticRatingGenre({ genreNames: genres }).genre,
    genreNames: genres,
    runtime:
      movie.runtime && movie.runtime > 0 ? Math.round(movie.runtime) : null,
  };
}

/** Bounded requests and persisted records allow retry/resume after disconnect. */
export async function matchImportBatch(session: ImportSession) {
  if (session.status !== "matching") return;
  const rows = await importRest<{ record_key: string; data: ImportedMovie }[]>(
    `movie_import_records?import_id=eq.${session.id}&match_status=eq.pending&select=record_key,data&order=record_key&limit=8`,
  );
  if (!rows.length) {
    await importRpc("refresh_movie_import_progress", {
      p_import: session.id,
      p_user: session.user_id,
    });
    return;
  }
  const keys = rows.map((r) => normalizeImportTitle(r.data.title));
  const cached = await importRest<{ movie: ImportMovieMeta }[]>(
    `movie_import_catalog?title_key=in.${inFilter(keys)}&select=movie&limit=1000`,
  );
  const local = await importRest<
    {
      movie_id: string;
      movie_title: string;
      release_date: string;
      poster_path: string | null;
      genre: string;
      genre_names: string[];
    }[]
  >(
    `movie_ratings?movie_title=in.${inFilter(rows.map((r) => r.data.title))}&select=movie_id,movie_title,release_date,poster_path,genre,genre_names&limit=1000`,
  );
  const candidates = cached.length < 1000 ? cached.map((c) => c.movie) : [];
  const localCandidates = (local.length < 1000 ? local : [])
    .map((m) => ({
      movieId: m.movie_id,
      title: m.movie_title,
      releaseDate: m.release_date || "",
      posterPath: m.poster_path,
      genre: m.genre,
      genreNames: m.genre_names,
      runtime: null,
    }))
    .filter((m) => /^[1-9]\d{0,9}$/.test(m.movieId));
  const matches: { key: string; movie: ImportMovieMeta | null }[] = [];
  for (let index = 0; index < rows.length; index += 2) {
    await Promise.all(
      rows.slice(index, index + 2).map(async (row) => {
        const verifiedCandidates = [...candidates];
        if (!row.data.imdbId && !exactMovieMatch(row.data, candidates)) {
          const hint = exactMovieMatch(row.data, localCandidates);
          if (hint) {
            // Existing rating rows are user writable. Verify their movie metadata
            // once before allowing them into the shared, service-only catalog.
            const verified = await metadata(hint.movieId);
            if (verified && exactMovieMatch(row.data, [verified]))
              verifiedCandidates.push(verified);
          }
        }
        const movie = await matchImportedMovie(row.data, verifiedCandidates, {
          movie: metadata,
          imdb: getMovieByImdbId,
          search: async (title) =>
            (await getMatchingMovieCandidates(title)).map((m) => ({
              movieId: String(m.id),
              title: m.title,
              releaseDate: m.release_date,
              posterPath: m.poster_path,
              genre: "",
              genreNames: [],
              runtime: null,
            })),
        });
        matches.push({ key: row.record_key, movie });
      }),
    );
  }
  const catalog = [
    ...new Map(
      matches.flatMap(({ movie }) =>
        movie
          ? [
              [
                movie.movieId,
                {
                  movie_id: movie.movieId,
                  title_key: normalizeImportTitle(movie.title),
                  release_year: Number(movie.releaseDate.slice(0, 4)) || null,
                  movie,
                },
              ] as const,
            ]
          : [],
      ),
    ).values(),
  ];
  if (catalog.length)
    await importRest("movie_import_catalog?on_conflict=movie_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(catalog),
    });
  await importRpc("store_movie_import_matches", {
    p_import: session.id,
    p_user: session.user_id,
    p_matches: matches,
  });
}
export function importFailure(error: unknown) {
  return Response.json(
    {
      error:
        error instanceof ImportError
          ? error.message
          : "Something interrupted the import. Your existing PopScore data is safe. Try again.",
    },
    { status: error instanceof ImportError ? error.status : 503 },
  );
}
