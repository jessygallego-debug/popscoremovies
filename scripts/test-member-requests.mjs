import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
insert into auth.users values ('00000000-0000-4000-8000-000000000001');
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
grant usage on schema auth to authenticated;`);
await db.exec(
  readFileSync(
    "supabase/migrations/20261229153936_member_requests.sql",
    "utf8",
  ),
);
const insert =
  "insert into member_requests(kind,subject) values ('report','post 10')";
await db.exec("set role anon");
await assert.rejects(db.exec(insert), /permission denied/);
await db.exec("set role authenticated");
await db.exec(insert);
for (const sql of [
  "select * from member_requests",
  "update member_requests set status='resolved'",
  "insert into member_requests(kind,subject,owner_id) values ('report','a',gen_random_uuid())",
])
  await assert.rejects(db.exec(sql), /permission denied/);
await db.exec(
  "set role service_role;update member_requests set status='reviewing'",
);
assert.equal(
  (await db.query("select status from member_requests")).rows[0].status,
  "reviewing",
);
await db.close();
