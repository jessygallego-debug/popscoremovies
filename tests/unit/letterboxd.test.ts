import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, deflateRawSync } from "node:zlib";
import type { ImportedMovie, ImportMovieMeta } from "../../lib/imports/letterboxd";
// Node needs the runtime extension; the type-only import uses bundler resolution.
const {
  exactMovieMatch,
  importedPopScore,
  matchImportedMovie,
  parseLetterboxdFiles,
  readLetterboxdZip,
  MAX_ZIP_BYTES,
} = await import("../../lib/imports/" + "letterboxd.ts") as typeof import("../../lib/imports/letterboxd");

function zip(files: Record<string, string>, sizeOverride?: number) {
  const locals: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const filename = Buffer.from(name),
      data = Buffer.from(text),
      compressed = deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(sizeOverride ?? data.length, 22);
    local.writeUInt16LE(filename.length, 26);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(8, 10);
    header.writeUInt32LE(crc32(data), 16);
    header.writeUInt32LE(compressed.length, 20);
    header.writeUInt32LE(sizeOverride ?? data.length, 24);
    header.writeUInt16LE(filename.length, 28);
    header.writeUInt32LE(offset, 42);
    locals.push(local, filename, compressed);
    central.push(header, filename);
    offset += local.length + filename.length + compressed.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const header = "Date,Name,Year,Letterboxd URI";
const film =
  "2025-01-01,Interstellar,2014,https://letterboxd.com/film/interstellar/";
test("realistic export: optional files, quoted CSV, likes, watches, stars and rewatches", async () => {
  const result = await readLetterboxdZip(
    zip({
      "watched.csv": `${header}\n${film}\n`,
      "ratings.csv": `${header},Rating\n${film},5\n`,
      "watchlist.csv": `${header}\n${film}\n${film}\n`,
      "likes/films.csv": `${header}\n${film}\n`,
      "diary.csv": `${header},Watched Date,Rewatch\n${film},2023-04-16,No\n${film},2024-01-12,Yes\n${film},2025-11-08,Yes\n`,
      "profile.csv": "private account information",
      "lists/test.csv": "ignored",
    }),
  );
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].liked, true);
  assert.equal(result.records[0].views.length, 3);
  assert.deepEqual(result.summary, {
    movies: 1,
    watched: 1,
    ratings: 1,
    fiveStar: 1,
    watchlist: 1,
    likes: 1,
    diary: 3,
  });
  const quoted = parseLetterboxdFiles(
    new Map([
      ["watched", `${header}\n2025-01-01,"Movie, With ""Quotes""",2020,\n`],
    ]),
  );
  assert.equal(quoted.records[0].title, 'Movie, With "Quotes"');
});
test("only EXACT five stars generate a PopScore", () => {
  for (let stars = 0.5; stars <= 5; stars += 0.5)
    assert.equal(importedPopScore(stars), stars === 5 ? 100 : null);
  assert.equal(importedPopScore(null), null);
  assert.equal(importedPopScore(4.9999), null);
});
test("diary identities stay stable across larger exports and preserve same-day rewatches", () => {
  const parse = (extra = "") =>
    parseLetterboxdFiles(
      new Map([
        [
          "diary",
          `${header},Watched Date\n${film},2024-01-01\n${film},2024-01-01\n${extra}`,
        ],
      ]),
    ).records[0];
  const before = parse(),
    after = parse(`${film},2025-01-01\n`);
  assert.notEqual(before.views[0].key, before.views[1].key);
  assert.deepEqual(before.views, after.views.slice(0, 2));
});
test("invalid archive, traversal, bombs, file limits, malformed CSV and bad headers fail", async () => {
  for (const buffer of [
    Buffer.from("not a zip"),
    Buffer.alloc(MAX_ZIP_BYTES + 1),
    zip({ "../watched.csv": `${header}\n${film}` }),
    zip({ "watched.csv": `${header}\n${film}` }, 100_000_000),
    zip({ "watched.csv": 'Name,Year\n"broken,2000' }),
    zip({ "ratings.csv": "Name,Year\nMovie,2000" }),
    zip({ "watched.csv": "Name,Year\nMovie,2000,extra" }),
    zip(
      Object.fromEntries(
        Array.from({ length: 513 }, (_, i) => [`${i}.txt`, "x"]),
      ),
    ),
  ])
    await assert.rejects(readLetterboxdZip(buffer));
});
test("large export: 10k movies and 20k diary events", async () => {
  const rows = Array.from(
    { length: 10000 },
    (_, i) => `2025-01-01,Movie ${i},2000,`,
  );
  const start = performance.now();
  const result = await readLetterboxdZip(
    zip({
      "watched.csv": `${header}\n${rows.join("\n")}`,
      "diary.csv": `${header},Watched Date\n${rows.flatMap((row) => [`${row},2024-01-01`, `${row},2025-01-01`]).join("\n")}`,
    }),
  );
  assert.equal(result.summary.movies, 10000);
  assert.equal(result.summary.diary, 20000);
  assert.ok(performance.now() - start < 10000);
});
test("matching requires identity or an unambiguous title AND year", () => {
  const record = parseLetterboxdFiles(
    new Map([["watched", `${header}\n${film}`]]),
  ).records[0] as ImportedMovie;
  const candidate = {
    movieId: "157336",
    title: "Interstellar",
    releaseDate: "2014-11-07",
    genre: "science-fiction",
    genreNames: [],
    runtime: null,
    posterPath: null,
  } as ImportMovieMeta;
  assert.equal(exactMovieMatch(record, [candidate])?.movieId, "157336");
  assert.equal(exactMovieMatch({ ...record, year: 2000 }, [candidate]), null);
  assert.equal(
    exactMovieMatch(record, [candidate, { ...candidate, movieId: "999" }]),
    null,
  );
  assert.equal(exactMovieMatch({ ...record, year: null }, [candidate]), null);
  assert.equal(exactMovieMatch(record, []), null);
  assert.equal(
    exactMovieMatch({ ...record, tmdbId: "157336", year: null }, [candidate])
      ?.movieId,
    "157336",
  );
});

test("matching uses identifiers first and keeps API failures retryable", async () => {
  const record = parseLetterboxdFiles(
    new Map([["watched", `${header}\n${film}`]]),
  ).records[0];
  const movie = {
    movieId: "1",
    title: "Interstellar",
    releaseDate: "2014-01-01",
    posterPath: null,
    genre: "drama",
    genreNames: ["Drama"],
    runtime: 120,
  };
  let searches = 0;
  const lookup = {
    movie: async () => movie,
    imdb: async () => 1,
    search: async () => {
      searches++;
      return [movie];
    },
  };
  assert.equal(
    (await matchImportedMovie(record, [movie], lookup))?.movieId,
    "1",
  );
  assert.equal(searches, 0);
  assert.equal(
    (
      await matchImportedMovie(
        { ...record, imdbId: "tt1234567" },
        [{ ...movie, movieId: "2" }],
        lookup,
      )
    )?.movieId,
    "1",
  );
  assert.equal((await matchImportedMovie(record, [], lookup))?.movieId, "1");
  assert.equal(searches, 1);
  for (const error of ["429 Too Many Requests", "503 Unavailable"])
    await assert.rejects(
      matchImportedMovie(record, [], {
        ...lookup,
        search: async () => {
          throw new Error(error);
        },
      }),
      new RegExp(error),
    );
  assert.equal(
    await matchImportedMovie(record, [], { ...lookup, search: async () => [] }),
    null,
  );
});
