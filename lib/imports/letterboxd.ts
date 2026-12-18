import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { fromBuffer, type Entry } from "yauzl";

export const MAX_ZIP_BYTES = 4 * 1024 * 1024;
const MAX_EXPANDED = 64 * 1024 * 1024;
const MAX_ROWS = 100_000;
export type ImportedMovie = {
  key: string;
  title: string;
  year: number | null;
  uri: string | null;
  tmdbId: string | null;
  imdbId: string | null;
  rating: number | null;
  watched: boolean;
  watchedDate: string | null;
  watchlist: boolean;
  liked: boolean;
  views: { key: string; date: string; rewatch: boolean }[];
};
export type ImportMovieMeta = {
  movieId: string;
  title: string;
  releaseDate: string;
  posterPath: string | null;
  genre: string;
  genreNames: string[];
  runtime: number | null;
};
export const fingerprint = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
export const normalizeImportTitle = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const importedPopScore = (stars: number | null) =>
  stars === 5 ? 100 : null;

function date(value: string | undefined) {
  if (!value) return null;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new Error("The export contains an invalid viewing date.");
  return value;
}
function letterboxdUri(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      !["letterboxd.com", "www.letterboxd.com", "boxd.it"].includes(
        url.hostname,
      ) ||
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error();
    return `https://${url.hostname}${url.pathname}`;
  } catch {
    throw new Error("The export contains an invalid Letterboxd link.");
  }
}

/** Never extracts files to disk. Bounds metadata and actual inflated bytes. */
export async function readLetterboxdZip(buffer: Buffer) {
  if (buffer.length > MAX_ZIP_BYTES)
    throw new Error("Choose a ZIP smaller than 4 MB.");
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50)
    throw new Error("That doesn't look like a Letterboxd export ZIP.");
  const files = await new Promise<Map<string, string>>((resolve, reject) => {
    fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true, strictFileNames: true },
      (error, zip) => {
        if (error || !zip)
          return reject(new Error("That doesn't look like a valid ZIP file."));
        const found = new Map<string, string>();
        let expanded = 0,
          actual = 0,
          count = 0,
          ended = false;
        const fail = () => {
          if (!ended) {
            ended = true;
            zip.close();
            reject(
              new Error(
                "This archive is malformed or exceeds the safe import limits.",
              ),
            );
          }
        };
        zip.on("error", fail);
        zip.on("end", () => {
          if (!ended) {
            ended = true;
            resolve(found);
          }
        });
        zip.on("entry", (entry: Entry) => {
          expanded += entry.uncompressedSize;
          const name = entry.fileName.toLowerCase();
          const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
          if (
            ++count > 512 ||
            expanded > MAX_EXPANDED ||
            entry.uncompressedSize > 32 * 1024 * 1024 ||
            entry.isEncrypted() ||
            mode === 0xa000 ||
            name.includes("\\") ||
            name.startsWith("/") ||
            name.split("/").includes("..") ||
            /[\x00-\x1f:]/.test(name)
          )
            return fail();
          const kind = /(?:^|\/)likes\/films\.csv$/.test(name)
            ? "likes"
            : /(?:^|\/)(watched|ratings|diary|watchlist)\.csv$/.exec(name)?.[1];
          if (!kind) {
            zip.readEntry();
            return;
          }
          if (found.has(kind)) return fail();
          zip.openReadStream(entry, (err, stream) => {
            if (err || !stream) return fail();
            const chunks: Buffer[] = [];
            stream.on("data", (chunk: Buffer) => {
              actual += chunk.length;
              if (actual > MAX_EXPANDED) {
                stream.destroy();
                fail();
              } else chunks.push(chunk);
            });
            stream.on("error", fail);
            stream.on("end", () => {
              if (!ended) {
                found.set(kind, Buffer.concat(chunks).toString("utf8"));
                zip.readEntry();
              }
            });
          });
        });
        zip.readEntry();
      },
    );
  });
  return parseLetterboxdFiles(files);
}

export function parseLetterboxdFiles(files: Map<string, string>) {
  if (!files.size)
    throw new Error(
      "That doesn't look like a Letterboxd export. No supported movie CSV files were found.",
    );
  const movies = new Map<string, ImportedMovie>();
  const occurrences = new Map<string, number>();
  let totalRows = 0;
  for (const [kind, csv] of files) {
    let rows: Record<string, string>[];
    try {
      rows = parse(csv, {
        bom: true,
        skip_empty_lines: true,
        max_record_size: 32_768,
        on_record: (record: Record<string, string>) => {
          if (++totalRows > MAX_ROWS) throw new Error("row_limit");
          return record;
        },
        columns: (headers: string[]) => {
          if (
            !headers.includes("Name") ||
            !headers.includes("Year") ||
            (kind === "ratings" && !headers.includes("Rating")) ||
            (kind === "diary" && !headers.includes("Watched Date")) ||
            new Set(headers).size !== headers.length
          )
            throw new Error();
          return headers;
        },
      });
    } catch (error) {
      if (error instanceof Error && error.message === "row_limit")
        throw new Error("This export exceeds 100,000 movie records.");
      throw new Error(
        `The ${kind} CSV has missing headers or malformed rows. Upload the original Letterboxd export.`,
      );
    }
    for (const row of rows) {
      const title = row.Name?.trim();
      if (!title || title.length > 500)
        throw new Error("The export contains an invalid movie title.");
      const year = row.Year ? Number(row.Year) : null;
      if (
        year !== null &&
        (!Number.isInteger(year) || year < 1870 || year > 2200)
      )
        throw new Error("The export contains an invalid release year.");
      const uri = letterboxdUri(row["Letterboxd URI"]);
      // Diary URIs can be user-specific; merge movie facts by title/year, retaining view IDs separately.
      const key = fingerprint(`${title.toLowerCase()}|${year ?? ""}`);
      const movie = movies.get(key) ?? {
        key,
        title,
        year,
        uri,
        tmdbId: null,
        imdbId: null,
        rating: null,
        watched: false,
        watchedDate: null,
        watchlist: false,
        liked: false,
        views: [],
      };
      const tmdb = row["TMDB ID"] || row["TMDb ID"];
      const imdb = row["IMDb ID"] || row["IMDB ID"];
      if (tmdb && !/^[1-9]\d{0,9}$/.test(tmdb))
        throw new Error("Invalid TMDB identifier.");
      if (imdb && !/^tt\d{5,12}$/.test(imdb))
        throw new Error("Invalid IMDb identifier.");
      if (
        (tmdb && movie.tmdbId && tmdb !== movie.tmdbId) ||
        (imdb && movie.imdbId && imdb !== movie.imdbId)
      )
        throw new Error(
          "Two movie records have conflicting identifiers. Please download a fresh export.",
        );
      movie.tmdbId ||= tmdb || null;
      movie.imdbId ||= imdb || null;
      if (kind === "ratings" && row.Rating) {
        const stars = Number(row.Rating);
        if (
          !Number.isFinite(stars) ||
          stars < 0.5 ||
          stars > 5 ||
          (stars * 2) % 1 !== 0
        )
          throw new Error("Invalid Letterboxd star rating.");
        movie.rating = stars;
      }
      if (["watched", "ratings", "diary"].includes(kind)) movie.watched = true;
      // Date in watched.csv is when it was logged, not proof of the viewing date.
      if (kind === "watched") movie.watchedDate = date(row.Date);
      if (kind === "watchlist") movie.watchlist = true;
      if (kind === "likes") movie.liked = true;
      if (kind === "diary") {
        const watchedDate = date(row["Watched Date"]);
        if (!watchedDate)
          throw new Error("A diary entry is missing its viewing date.");
        const identity = `${key}|${watchedDate}`;
        const occurrence = (occurrences.get(identity) ?? 0) + 1;
        occurrences.set(identity, occurrence);
        // Ordinal preserves legitimate same-day rewatches and remains stable on re-export.
        movie.views.push({
          key: fingerprint(`${identity}|${occurrence}`),
          date: watchedDate,
          rewatch: row.Rewatch?.toLowerCase() === "yes",
        });
      }
      movies.set(key, movie);
      if (movies.size > 30000)
        throw new Error("This export exceeds 30,000 distinct movies.");
    }
  }
  if (!movies.size) throw new Error("No movies were found in this export.");
  const records = [...movies.values()];
  return {
    records,
    summary: {
      movies: records.length,
      watched: records.filter((m) => m.watched).length,
      ratings: records.filter((m) => m.rating !== null).length,
      fiveStar: records.filter((m) => importedPopScore(m.rating) === 100)
        .length,
      watchlist: records.filter((m) => m.watchlist).length,
      likes: records.filter((m) => m.liked).length,
      diary: records.reduce((sum, m) => sum + m.views.length, 0),
    },
  };
}

export function exactMovieMatch(
  record: ImportedMovie,
  candidates: ImportMovieMeta[],
) {
  const unique = [...new Map(candidates.map((m) => [m.movieId, m])).values()];
  if (record.tmdbId)
    return unique.find((m) => m.movieId === record.tmdbId) ?? null;
  if (!record.year) return null;
  const matches = unique.filter(
    (m) =>
      Number(m.releaseDate.slice(0, 4)) === record.year &&
      normalizeImportTitle(m.title) === normalizeImportTitle(record.title),
  );
  return matches.length === 1 ? matches[0] : null;
}

export async function matchImportedMovie(
  record: ImportedMovie,
  candidates: ImportMovieMeta[],
  lookup: {
    movie: (id: string) => Promise<ImportMovieMeta | null>;
    imdb: (id: string) => Promise<number | null>;
    search: (title: string) => Promise<ImportMovieMeta[]>;
  },
) {
  if (record.tmdbId)
    return exactMovieMatch(record, candidates) ?? lookup.movie(record.tmdbId);
  if (record.imdbId) {
    const id = await lookup.imdb(record.imdbId);
    return id ? lookup.movie(String(id)) : null;
  }
  const cached = exactMovieMatch(record, candidates);
  if (cached || !record.year) return cached;
  // A failed/rate-limited lookup throws, leaving persisted work retryable.
  const match = exactMovieMatch(record, await lookup.search(record.title));
  return match ? lookup.movie(match.movieId) : null;
}
