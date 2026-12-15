import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync("supabase/migrations/20261214210158_watchlist_alert_pilot.sql", "utf8");
const owner = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
const saved = "00000000-0000-0000-0000-000000000003";
const base = Date.now() - 60_000;

for (const environment of ["clean local PostgreSQL", "preview-equivalent default grants"]) {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    create table public.watchlist (id uuid primary key, user_id uuid not null references auth.users(id),
      movie_id text not null, created_at timestamptz not null, unique(user_id, movie_id));
    alter table public.watchlist enable row level security;
    grant select, delete on public.watchlist to authenticated;
    grant select, update on public.watchlist to service_role;
    create policy watchlist_read on public.watchlist for select to authenticated using (true);
    create policy watchlist_delete on public.watchlist for delete to authenticated using (auth.uid() = user_id);`);
  if (environment.startsWith("preview")) {
    await db.exec("alter default privileges in schema public grant all on tables to anon, authenticated, service_role");
  }
  await db.query("insert into auth.users values ($1), ($2)", [owner, other]);
  await db.query("insert into public.watchlist values ($1,$2,'155', now() - interval '4 days')", [saved, owner]);
  await db.exec(migration);
  const run = (sql, params) => db.query(sql, params);
  const role = async (name, id = "") => {
    await db.exec(`reset role; set role ${name}`);
    await run("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  };
  for (const [name, id] of [["anon", ""], ["authenticated", owner], ["authenticated", other]]) {
    await role(name, id);
    for (const table of ["settings", "observations", "events", "previews"]) {
      await assert.rejects(run(`select * from public.watchlist_alert_${table}`), /permission denied/);
    }
    await assert.rejects(run("update public.watchlist_alert_settings set enabled=true"), /permission denied/);
    await assert.rejects(run("select public.set_watchlist_alert_pilot($1, 'CA', array[8])", [owner]), /permission denied/);
    await assert.rejects(run("select public.watchlist_alert_candidates(null, null, 12)"), /permission denied/);
    await assert.rejects(run("select public.record_watchlist_alert_batch($1, '155', $2, $2, 'CA', now(), '[]')", [owner, saved]), /permission denied/);
  }
  await role("service_role");
  const settings = async () => (await run("select * from public.watchlist_alert_settings")).rows[0];
  const candidates = async () => (await run("select * from public.watchlist_alert_candidates(null,null,12)")).rows;
  const previews = async () => (await run("select * from public.watchlist_alert_previews")).rows;
  const observe = async (offset, included, overrides = {}) => {
    const args = { user: owner, movie: "155", membership: saved, revision: (await settings()).revision, country: "CA", provider: 8, ...overrides };
    const { rows } = await run("select public.record_watchlist_alert_observation($1,$2,$3,$4,$5,$6,$7,$8) as queued",
      [args.user,args.movie,args.membership,args.revision,args.country,args.provider,new Date(base + offset).toISOString(),included]);
    return rows[0].queued;
  };
  assert.equal((await candidates()).length, 0);
  await run("select public.set_watchlist_alert_pilot($1, 'CA', array[8,9])", [owner]);
  const revision = (await settings()).revision;
  await run("select public.set_watchlist_alert_pilot($1, 'CA', array[8,9])", [owner]);
  assert.equal((await settings()).revision, revision);
  assert.equal((await candidates()).length, 1);
  assert.equal((await run("select * from public.watchlist_alert_candidates($1,'155',12)", [owner])).rows.length, 0);
  assert.equal(await observe(0, true), false, "First observation is a baseline");
  assert.equal(await observe(1, true), false, "Unchanged inclusion stays silent");
  assert.equal(await observe(2, false), false, "Removal stays silent");
  assert.equal(await observe(3, null), false, "Sparse response stays silent");
  assert.equal(await observe(4, true), false, "Unknown cannot establish a transition");
  assert.equal(await observe(5, false), false);
  assert.equal(await observe(6, true, { country: "US" }), false);
  assert.equal(await observe(6, true, { provider: 7 }), false);
  assert.equal(await observe(6, true, { user: other }), false);
  assert.equal(await observe(6, true, { movie: "156" }), false);
  assert.equal(await observe(-16 * 60_000, true), false, "Stale verification cannot queue");
  assert.equal(await observe(6, true), true);
  assert.equal(await observe(6, true), false, "Retry cannot duplicate a transition");
  assert.equal(await observe(7, true), false);
  assert.equal((await previews()).length, 1);
  assert.equal(await observe(8, false), false);
  assert.equal((await previews()).length, 0, "Removal immediately retires an active preview");
  assert.equal(await observe(9, true), true);
  assert.equal((await previews()).length, 1, "Only the latest confirmed inclusion stays active");
  await run("update public.watchlist_alert_settings set enabled=false, revision=gen_random_uuid()");
  assert.equal((await previews()).length, 0);
  assert.equal((await candidates()).length, 0);
  assert.equal(await observe(10, true, { revision }), false);
  await run("select public.set_watchlist_alert_pilot($1, 'CA', array[8,9])", [owner]);
  assert.equal(await observe(11, true), false, "Re-enabling establishes a fresh baseline");
  assert.equal(await observe(12, false), false);
  await run("update public.watchlist_alert_observations set checked_at = now() - interval '4 days'");
  assert.equal(await observe(13, true), false, "An old baseline cannot establish a current transition");
  assert.equal(await observe(14, false), false);
  assert.equal(await observe(15, true), true);
  await role("authenticated", other);
  assert.equal((await run("delete from public.watchlist where id=$1 returning id", [saved])).rows.length, 0);
  await role("authenticated", owner);
  assert.equal((await run("delete from public.watchlist where id=$1 returning id", [saved])).rows.length, 1);
  await role("service_role");
  assert.equal((await previews()).length, 0);
  assert.equal((await run("select * from public.watchlist_alert_events")).rows.length, 0);
  assert.equal(await observe(16, true), false, "A removed title cannot queue");
  await db.close();
  console.log(`${environment}: migration, grants, private preview access, fresh transitions, deduplication, opt-out and removals passed.`);
}
