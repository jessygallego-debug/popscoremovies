import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

for (const legacy of [false, true]) {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;`);
  if (legacy) await db.exec("alter default privileges grant execute on functions to anon, authenticated;");
  await db.exec(readFileSync("supabase/migrations/20261223141808_secondary_streaming_quota.sql", "utf8"));
  const claim = async (title, sparse = true) => (await db.query(
    "select public.claim_streaming_lookup($1,$2) as result", [title, sparse])).rows[0].result;
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(claim("movie/1"), /permission denied/);
    await assert.rejects(db.query("select * from streaming_quota.months"), /permission denied/);
    await assert.rejects(db.query("select public.save_streaming_lookup('movie/1',null,'{}')"), /permission denied/);
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  assert.deepEqual(await claim("movie/1", false), {});
  const {ticket} = await claim("movie/1");
  assert.ok(ticket);
  assert.deepEqual(await claim("movie/1"), {});
  await db.query("select public.save_streaming_lookup('movie/1',$1,'{}')", [ticket]);
  assert.deepEqual(await claim("movie/1"), {options:{}});
  await db.exec("update streaming_quota.catalog set fresh_until = fresh_until - interval '6 days'");
  assert.deepEqual(await claim("movie/1"), {options:{}});
  await db.exec("update streaming_quota.catalog set fresh_until = fresh_until - interval '1 day'; update streaming_quota.months set attempts=998");
  assert.ok((await claim("movie/1")).ticket);
  assert.deepEqual(await claim("movie/2"), {});
  assert.equal((await db.query("select attempts from streaming_quota.months")).rows[0].attempts,999);
  await db.exec("update streaming_quota.months set month_start = month_start - interval '1 month'");
  assert.ok((await claim("movie/2")).ticket);
  await db.close();
  console.log("Quota checks passed", legacy ? "legacy grants" : "clean database");
}
