import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const a = "00000000-0000-4000-8000-000000000001",
  b = "00000000-0000-4000-8000-000000000002";
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create table auth.users(id uuid primary key);
insert into auth.users values ('${a}'),('${b}');
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
grant usage on schema auth to authenticated,anon;`);
const tables = ["profiles", "user_movie_watches", "watchlist"];
for (const file of ["phase1_profiles.sql","user_movie_watches.sql"]){
 await db.exec(readFileSync("supabase/"+file,"utf8").replaceAll("create extension if not exists pgcrypto;",""));
}
await db.exec(`
grant select on public.profiles,public.user_movie_watches,public.watchlist to anon,authenticated,service_role;
insert into public.profiles(user_id,username,avatar_key) values('${a}','fixture','popcorn');
insert into public.user_movie_watches(user_id,movie_id) values('${a}','155');
insert into public.watchlist(user_id,movie_id,movie_title) values('${a}','2','Fixture Film');
`);
for (const f of [
  "user_follows.sql",
  "migrations/20261229153936_member_requests.sql",
  "migrations/20261229153940_member_visibility.sql",
])
  await db.exec(
    readFileSync("supabase/" + f, "utf8").replace(
      "create extension if not exists pgcrypto;",
      "",
    ),
  );
async function check(n) {
  for (const t of tables)
    assert.equal((await db.query("select * from " + t)).rows.length, n);
}
await db.exec("set role anon");
await check(1);
await assert.rejects(
  db.exec("select * from member_visibility"),
  /permission denied/,
);
await assert.rejects(
  db.exec("insert into member_blocks default values"),
  /permission denied/,
);
await db.exec(`set role authenticated;set test.uid='${a}';
 insert into member_visibility(hide_profile,hide_journal,hide_watchlist) values(true,true,true);
 insert into member_blocks(blocked_id) values('${b}');`);
await check(1);
await assert.rejects(
  db.exec(`insert into member_visibility(user_id) values('${b}')`),
  /row-level security/,
);
const request =
  "insert into member_requests(kind,subject) values('report','test')";
for (let i = 0; i < 10; i++) await db.exec(request);
await assert.rejects(db.exec(request), /limit reached/);
await db.exec(`set test.uid='${b}'`);
await check(0);
await db.exec(
  "update member_visibility set hide_profile=false;delete from member_blocks",
);
await check(0);
await assert.rejects(
  db.exec(
    `insert into user_follows(follower_id,following_id) values('${b}','${a}')`,
  ),
  /row-level security/,
);
await db.exec("set role anon;set test.uid=''");
await check(0);
await db.exec("set role service_role");
await check(1);
await db.exec(
  `set role authenticated;set test.uid='${a}';update member_visibility set hide_profile=false,hide_watchlist=false,hide_journal=false;delete from member_blocks;set test.uid='${b}';insert into user_follows(follower_id,following_id) values('${b}','${a}')`,
);
await check(1);
await db.close();
console.log("Visibility, block and request limits passed");
