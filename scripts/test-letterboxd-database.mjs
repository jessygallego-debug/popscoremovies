import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema public,auth to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;`);
for (const file of [
  "supabase/phase1_profiles.sql",
  "supabase/user_movie_watches.sql",
])
  await db.exec(
    readFileSync(file, "utf8").replace(
      /create extension if not exists pgcrypto;/g,
      "",
    ),
  );
// December watch-journal schema already has this column. The import must coexist.
await db.exec("alter table public.user_movie_watches add column movie_metadata jsonb");
await db.exec(
  "grant select,insert,update,delete on public.movie_ratings,public.watchlist,public.user_movie_watches to authenticated,service_role; grant select on public.movie_ratings,public.watchlist,public.user_movie_watches to anon;",
);
await db.exec(
  readFileSync(
    "supabase/migrations/20261218193710_letterboxd_import.sql",
    "utf8",
  ),
);
const user = "00000000-0000-0000-0000-000000000001",
  other = "00000000-0000-0000-0000-000000000002";
await db.query("insert into auth.users values ($1),($2)", [user, other]);
await db.exec("set role service_role");
const meta = (id) => ({
  movieId: String(id),
  title: `Movie ${id}`,
  releaseDate: "2000-01-01",
  genre: "drama",
  genreNames: ["Drama"],
  posterPath: null,
  runtime: 120,
});
const record = (id, stars = 5) => ({
  key: String(id),
  title: `Movie ${id}`,
  year: 2000,
  rating: stars,
  watched: true,
  watchlist: true,
  liked: true,
  views: [
    { key: `${id}-a`, date: "2024-01-01", rewatch: false },
    { key: `${id}-b`, date: "2025-01-01", rewatch: true },
  ],
});
async function create(records, hash) {
  return (
    await db.query("select public.create_movie_import($1,$2,$3,$4) id", [
      user,
      hash.padEnd(64, "0"),
      JSON.stringify({ movies: records.length }),
      JSON.stringify(records),
    ])
  ).rows[0].id;
}
async function match(id, records) {
  for (const r of records)
    await db.query(
      "update public.movie_import_records set movie=$1,match_status='matched' where import_id=$2 and record_key=$3",
      [JSON.stringify(meta(r.key)), id, r.key],
    );
  await db.query("select public.refresh_movie_import_progress($1,$2)", [
    id,
    user,
  ]);
}
async function commit(id) {
  await db.query("select public.commit_movie_import_batch($1,$2)", [id, user]);
}
const records = Array.from({ length: 10 }, (_, i) =>
  record(i + 1, (i + 1) / 2),
);
await db.query(
  "insert into public.movie_ratings(user_id,movie_id,movie_title,genre,popscore,ratings,weights) values($1,'1','Native 92','drama',92,'{}','[]'),($1,'6','Native 100','drama',100,'{}','[]')",
  [user],
);
records[0].rating = 5;
const id = await create(records, "a");
await match(id, records);
await commit(id);
assert.deepEqual(
  (
    await db.query(
      "select movie_id,popscore,rating_source,ratings,weights from public.movie_ratings where rating_source='letterboxd_import'",
    )
  ).rows,
  [
    {
      movie_id: "10",
      popscore: "100",
      rating_source: "letterboxd_import",
      ratings: {},
      weights: [],
    },
  ],
);
assert.equal(
  (
    await db.query(
      "select popscore from public.movie_ratings where movie_id='1'",
    )
  ).rows[0].popscore,
  "92",
);
assert.equal(
  (
    await db.query(
      "select popscore from public.movie_ratings where movie_id='6'",
    )
  ).rows[0].popscore,
  "100",
);
assert.equal(
  (await db.query("select count(*) n from public.watchlist")).rows[0].n,
  10,
);
assert.equal(
  (await db.query("select count(*) n from public.user_movie_watches")).rows[0]
    .n,
  20,
);
assert.equal(await create(records, "a"), id);
await commit(id);
assert.equal(
  (await db.query("select count(*) n from public.user_movie_watches")).rows[0]
    .n,
  20,
);
// Native replacement, then newer export. Legacy client omits provenance.
await db.exec("reset role; set role authenticated");
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
await db.query(
  `update public.movie_ratings set popscore=94,ratings='{"a":4,"b":4,"c":4,"d":4,"e":4}',weights='[{"key":"a"},{"key":"b"},{"key":"c"},{"key":"d"},{"key":"e"}]' where movie_id='10'`,
);
assert.equal(
  (
    await db.query(
      "select rating_source from public.movie_ratings where movie_id='10'",
    )
  ).rows[0].rating_source,
  null,
);
await assert.rejects(
  db.query(
    "update public.movie_ratings set rating_source='letterboxd_import',popscore=100,ratings='{}',weights='[]' where movie_id='10'",
  ),
);
await assert.rejects(
  db.query("select public.commit_movie_import_batch($1,$2)", [id, user]),
);
assert.equal(
  (await db.query("select * from public.movie_imports")).rows.length,
  1,
);
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
for (const table of [
  "movie_imports",
  "movie_import_records",
  "external_movie_history",
]) {
  assert.equal(
    (await db.query(`select * from public.${table}`)).rows.length,
    0,
  );
  await assert.rejects(db.exec(`delete from public.${table}`));
}
await db.exec("reset role; set role anon");
for (const table of [
  "movie_imports",
  "movie_import_records",
  "external_movie_history",
  "movie_import_catalog",
])
  await assert.rejects(db.query(`select * from public.${table}`));
await assert.rejects(
  db.query("select public.create_movie_import($1,$2,$3,$4)", [
    user,
    "b".repeat(64),
    "{}",
    "[]",
  ]),
);
await db.exec("reset role; set role service_role");
const newer = await create([...records, record(11)], "b");
await match(newer, [...records, record(11)]);
await commit(newer);
assert.equal(
  (
    await db.query(
      "select popscore from public.movie_ratings where movie_id='10'",
    )
  ).rows[0].popscore,
  "94",
);
assert.equal(
  (await db.query("select count(*) n from public.user_movie_watches")).rows[0]
    .n,
  22,
);
assert.equal(
  (await db.query("select count(*) n from public.watchlist")).rows[0].n,
  11,
);
await assert.rejects(
  db.query("select public.commit_movie_import_batch($1,$2)", [id, other]),
);
// 10k movies and 20k legitimate diary events; retry every batch.
const large = Array.from({ length: 10000 }, (_, i) => record(i + 100));
const largeId = await create(large, "c");
await db.query(
  `update public.movie_import_records set movie=jsonb_build_object('movieId',record_key,'title','Large movie','releaseDate','2000-01-01','genre','drama','genreNames',jsonb_build_array('Drama'),'runtime',100),match_status='matched' where import_id=$1`,
  [largeId],
);
await db.query("select public.refresh_movie_import_progress($1,$2)", [
  largeId,
  user,
]);
for (let i = 0; i < 101; i++) await commit(largeId);
assert.equal(
  (
    await db.query(
      "select imported,ratings_added,views_added,status from public.movie_imports where id=$1",
      [largeId],
    )
  ).rows[0].views_added,
  20000,
);
assert.equal(
  (
    await db.query("select imported from public.movie_imports where id=$1", [
      largeId,
    ])
  ).rows[0].imported,
  10000,
);
// Current documentary questionnaire supports four answers; legacy clients omit source.
await db.query("insert into public.movie_ratings(user_id,movie_id,movie_title,genre,popscore,rating_source,ratings,weights) values($1,'doc','Documentary','documentary',100,'letterboxd_import','{}','[]')", [user]);
await db.exec("reset role; set role authenticated");
await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
const docAnswers = { story: 4, informativeValue: 3, presentation: 4, rewatchability: 5 };
const docWeights = Object.keys(docAnswers).map(key => ({ key }));
for (const [answers, weights, genre] of [
  [{ ...docAnswers, story: 6 }, docWeights, 'documentary'],
  [docAnswers, docWeights.map(() => ({key:'story'})), 'documentary'],
  [docAnswers, docWeights, 'drama'],
  [{ ...docAnswers, story: '4' }, docWeights, 'documentary'],
]) await assert.rejects(db.query("update public.movie_ratings set ratings=$1,weights=$2,genre=$3,rating_source=null where movie_id='doc'", [JSON.stringify(answers),JSON.stringify(weights),genre]));
await db.query("update public.movie_ratings set ratings=$1,weights=$2,popscore=73 where movie_id='doc'", [JSON.stringify(docAnswers),JSON.stringify(docWeights)]);
assert.equal((await db.query("select rating_source from public.movie_ratings where movie_id='doc'")).rows[0].rating_source, null);
await db.exec("reset role; set role service_role");
const unresolved = await create([record(90001, 4.5)], "d");
await db.query(
  "update public.movie_import_records set match_status='unmatched' where import_id=$1",
  [unresolved],
);
await db.query("select public.refresh_movie_import_progress($1,$2)", [
  unresolved,
  user,
]);
await commit(unresolved);
assert.equal(
  (
    await db.query(
      "select status,unmatched from public.movie_imports where id=$1",
      [unresolved],
    )
  ).rows[0].status,
  "completed",
);
const historical = (
  await db.query(
    "select data,movie_id from public.external_movie_history where record_key='90001'",
  )
).rows[0];
assert.equal(historical.movie_id, null);
assert.equal(historical.data.rating, 4.5);
assert.equal(historical.data.liked, true);
await db.close();
console.log(
  "PASS: migration, all 10 star mappings, native replacement/re-import priority, owner reads, cross-user/anonymous denials, idempotency, watchlist merge, rewatches, 10k movies/20k views.",
);
