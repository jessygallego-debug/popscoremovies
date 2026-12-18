// Local-only integration adapter: real Next route handlers + real PostgreSQL RPCs.
// Never connects to a hosted Supabase project or retains a user's export.
import { PGlite } from "@electric-sql/pglite";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { crc32, deflateRawSync } from "node:zlib";
import assert from "node:assert/strict";
const db = new PGlite();
const user = "00000000-0000-0000-0000-000000000001",
  other = "00000000-0000-0000-0000-000000000002";
await db.exec(
  `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select null::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;`,
);
for (const file of [
  "supabase/phase1_profiles.sql",
  "supabase/user_movie_watches.sql",
  "supabase/migrations/20261218193710_letterboxd_import.sql",
])
  await db.exec(
    readFileSync(file, "utf8").replace(
      /create extension if not exists pgcrypto;/g,
      "",
    ),
  );
await db.exec(
  "grant select,insert,update,delete on public.movie_ratings,public.watchlist,public.user_movie_watches to service_role",
);
await db.query("insert into auth.users values($1),($2)", [user, other]);
await db.exec("set role service_role");
for (const [id, title] of [
  ["1", "Interstellar"],
  ["2", "The Matrix"],
]) {
  const movie = {
    movieId: id,
    title,
    releaseDate: "2000-01-01",
    posterPath: null,
    genre: "drama",
    genreNames: ["Drama"],
    runtime: 120,
  };
  await db.query(
    "insert into public.movie_import_catalog values($1,$2,2000,null,$3)",
    [id, title.toLowerCase(), JSON.stringify(movie)],
  );
}
const tables = new Set([
  "movie_imports",
  "movie_import_records",
  "movie_import_catalog",
  "movie_ratings",
  "external_movie_history",
]);
const rpcArgs = {
  create_movie_import: ["p_user", "p_hash", "p_summary", "p_records"],
  store_movie_import_matches: ["p_import", "p_user", "p_matches"],
  refresh_movie_import_progress: ["p_import", "p_user"],
  commit_movie_import_batch: ["p_import", "p_user"],
};
const backend = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/auth/v1/user") {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          id: req.headers.authorization === "Bearer other-user" ? other : user,
        }),
      );
      return;
    }
    assert.equal(req.headers.apikey, "test-service");
    let raw = "";
    for await (const part of req) raw += part;
    const body = raw ? JSON.parse(raw) : null;
    const name = url.pathname.split("/").at(-1);
    let result;
    if (url.pathname.includes("/rpc/")) {
      assert.ok(rpcArgs[name]);
      const args = rpcArgs[name];
      const values = args.map((k) =>
        typeof body[k] === "object" ? JSON.stringify(body[k]) : body[k],
      );
      result = (
        await db.query(
          `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) result`,
          values,
        )
      ).rows[0].result;
    } else {
      assert.ok(tables.has(name));
      if (req.method === "POST" && name === "movie_import_catalog") {
        for (const row of body)
          await db.query(
            "insert into public.movie_import_catalog(movie_id,title_key,release_year,movie) values($1,$2,$3,$4) on conflict(movie_id) do update set movie=excluded.movie",
            [
              row.movie_id,
              row.title_key,
              row.release_year,
              JSON.stringify(row.movie),
            ],
          );
        res.statusCode = 204;
        res.end();
        return;
      }
      const clauses = [],
        values = [];
      for (const [key, value] of url.searchParams) {
        if (["select", "order", "limit", "offset"].includes(key)) continue;
        assert.match(key, /^[a-z_]+$/);
        if (value.startsWith("eq.")) {
          values.push(value.slice(3));
          clauses.push(`${key}=$${values.length}`);
        } else if (value.startsWith("in.")) {
          const items = JSON.parse(`[${value.slice(4, -1)}]`);
          const params = items.map((item) => {
            values.push(item);
            return `$${values.length}`;
          });
          clauses.push(`${key} in (${params.join(",")})`);
        } else throw new Error(`Unsupported test operator: ${value}`);
      }
      result = (
        await db.query(
          `select * from public.${name}${clauses.length ? " where " + clauses.join(" and ") : ""} limit ${Number(url.searchParams.get("limit") || 1000)}`,
          values,
        )
      ).rows;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(result));
  } catch (error) {
    console.error(error.message);
    res.statusCode = 500;
    res.end("{}");
  }
});
await new Promise((resolve) => backend.listen(54328, "127.0.0.1", resolve));
const next = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "dev", "-p", "3013"],
  {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54328",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-publishable",
      SUPABASE_SERVICE_ROLE_KEY: "test-service",
      TMDB_API_READ_ACCESS_TOKEN: "",
      TMDB_API_KEY: "",
    },
  },
);
let logs = "";
next.stdout.on("data", (data) => (logs += data));
next.stderr.on("data", (data) => (logs += data));
const base = "http://localhost:3013/api/imports/letterboxd";
function archive(files) {
  const local = [],
    central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const f = Buffer.from(name),
      data = Buffer.from(text),
      compressed = deflateRawSync(data),
      l = Buffer.alloc(30),
      c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50);
    l.writeUInt16LE(20, 4);
    l.writeUInt16LE(8, 8);
    l.writeUInt32LE(crc32(data), 14);
    l.writeUInt32LE(compressed.length, 18);
    l.writeUInt32LE(data.length, 22);
    l.writeUInt16LE(f.length, 26);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc32(data), 16);
    c.writeUInt32LE(compressed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(f.length, 28);
    c.writeUInt32LE(offset, 42);
    local.push(l, f, compressed);
    central.push(c, f);
    offset += l.length + f.length + compressed.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base)).status === 401) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const headers = {
    Authorization: "Bearer test-user",
    "Content-Type": "application/zip",
  };
  const zip = archive({
    "ratings.csv":
      "Date,Name,Year,Letterboxd URI,Rating\n2025-01-01,Interstellar,2000,,5\n2025-01-01,The Matrix,2000,,4.5",
    "watchlist.csv": "Name,Year\nThe Matrix,2000",
    "diary.csv":
      "Name,Year,Watched Date,Rewatch\nInterstellar,2000,2023-04-16,No\nInterstellar,2000,2024-01-12,Yes\nInterstellar,2000,2025-11-08,Yes",
  });
  assert.equal((await fetch(base, { method: "POST", headers: { ...headers, "X-PopScore-User": other }, body: zip })).status, 409);
  assert.equal((await db.query("select count(*) n from public.movie_imports")).rows[0].n, 0);
  const upload = await fetch(base, { method: "POST", headers, body: zip });
  assert.equal(upload.status, 200);
  let session = await upload.json();
  assert.equal(session.status, "matching");
  const action = async (name, token = "test-user") =>
    fetch(base, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: session.id, action: name }),
    });
  assert.equal((await action("commit", "other-user")).status, 404);
  assert.equal((await action("commit")).status, 409); // Cannot commit an unpreviewed import.
  const matched = await action("match");
  assert.equal(matched.status, 200);
  session = await matched.json();
  assert.equal(session.status, "preview");
  assert.equal(session.matched, 2);
  assert.equal(
    (await db.query("select count(*) n from public.movie_ratings")).rows[0].n,
    0,
  );
  const committed = await action("commit");
  assert.equal(committed.status, 200);
  session = await committed.json();
  assert.equal(session.status, "completed");
  assert.equal(session.ratings_added, 1);
  assert.equal(session.views_added, 3);
  const duplicate = await fetch(base, { method: "POST", headers, body: zip });
  assert.equal((await duplicate.json()).id, session.id);
  assert.equal(
    (await db.query("select movie_id from public.movie_ratings")).rows[0]
      .movie_id,
    "1",
  );
  assert.equal(
    (await db.query("select count(*) n from public.user_movie_watches")).rows[0]
      .n,
    4,
  );
  assert.equal(
    (await db.query("select count(*) n from public.watchlist")).rows[0].n,
    1,
  );
  assert.equal(
    (await fetch(base, { method: "POST", headers, body: Buffer.from("bad") }))
      .status,
    400,
  );
  console.log(
    "PASS: real HTTP upload → ZIP parser → PostgreSQL staging → cached matching → preview → confirmed commit; cross-user denial, duplicate export and malformed upload.",
  );
} catch (error) {
  console.error(logs.slice(-4000));
  throw error;
} finally {
  next.kill();
  backend.close();
  await db.close();
}
