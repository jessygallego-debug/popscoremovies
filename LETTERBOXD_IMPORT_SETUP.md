# Letterboxd import

Entry points: **My PopFile → Import Movie History**, or the link in **Edit / Set Up PopFile**. Route: `/import/letterboxd`.

## Deployment

Release update, December 18, 2026: migration `20261218193710_letterboxd_import.sql` was applied to production. Grants, RLS, service RPC access, owner reads, cross-user isolation, anonymous denial, and forbidden client writes/RPCs passed hosted SQL checks inside a rolled-back transaction. Preview database branch creation was declined; local PostgreSQL and HTTP integration tests passed. Application deployment is in progress. The review notes below record the earlier pre-release state.

Apply `supabase/migrations/20261218193710_letterboxd_import.sql` to a Supabase preview database before deploying this code. On December 17, 2026, the connected production project had no preview branches and no applied Letterboxd migration. The migration has been executed and tested against local PostgreSQL (PGlite), including existing PopScore schema and RLS. Hosted Supabase/PostgREST preview verification remains required.

### December compatibility review

- Fixed native replacement of imported documentary ratings: the trigger now accepts the current four-question documentary shape as well as legacy five-question ratings. Missing, duplicate, nonnumeric, and out-of-range answers are rejected. Native ratings remain protected from import overwrites.
- The live watch journal already has `movie_metadata` (migration `20261215150216`). This migration uses `ADD COLUMN IF NOT EXISTS`; the database regression includes that pre-existing column. Existing table grants and ownership policies were inspected read-only and are unchanged.
- Import screen state is scoped to the signed-in account. Requests carry an expected account ID checked against the authenticated user; stale requests cannot update an unmounted account view. A delayed resume response cannot replace a newly uploaded session. History copy now describes genre-specific questions.
- Current documentary scoring, Movie DNA statistics, and imported recommendation seeds/exclusions pass regression checks. The optional watchlist-alert pilot uses separate settings; imports do not enable it and preserve existing watchlist membership IDs through conflict-safe insertion.

### Release requirements

1. Prepare a focused release against the latest deployed source. This checkout contains many unrelated modified/untracked features and release artifacts; do not deploy the whole working directory as the Letterboxd release.
2. Apply this draft migration explicitly to a preview database first, then verify authenticated ALLOW/DENY behavior through hosted PostgREST. Its October filename predates already-applied migrations, and some local migration versions differ from hosted history. Do not run an unreviewed bulk `supabase db push` or repair production migration history to force it through. Use a targeted migration application with a new recorded version, or give this unapplied draft a current migration version in the isolated release and update its test references.
3. Verify the Vercel project/environment and function duration before promotion. The available team's project list returned no projects during this review, so deployed commit, hosting settings, and environment presence could not be confirmed. The local build succeeds but reports Supabase is not configured during community prerendering; it does not establish production environment readiness.
4. Apply the verified migration before releasing the import UI/API. Test one small export, native documentary re-rating, duplicate upload, and an account change on preview. Production was neither migrated nor deployed by this review.

Use the project's existing server environment variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — server only
- `TMDB_API_TOKEN` — server only

No new provider, queue, storage bucket, or environment variable is required. Apply the migration before enabling the UI. The import endpoint uses the Node runtime and a 120-second maximum duration; ensure the hosting plan supports that duration. Uploads are limited to **4 MiB**, beneath Vercel's request-size ceiling. Archives are bounded to 512 entries, 64 MiB total declared expansion, 32 MiB per entry, and 100,000 supported CSV rows. At most 30,000 distinct movies can be staged in a session. The supported large-library test covers 10,000 movies and 20,000 diary events.

## Data and processing

- ZIPs are streamed into bounded server memory, never extracted or stored. Unsupported files are ignored. Only movie fields from `watched.csv`, `ratings.csv`, `diary.csv`, `watchlist.csv`, and `likes/films.csv` are parsed.
- `movie_imports` tracks private, resumable sessions, counts and archive fingerprints. `movie_import_records` stages movie-only data and matching results; `external_movie_history` preserves original stars, likes, dates, identifiers and unmatched records.
- `movie_import_catalog` is a service-only cache of verified movie metadata, not a separate user-rating system. Matching uses identifiers, existing catalog data and PopScore rating rows before title/year TMDB searches. User-writable rating metadata is verified before entering the shared cache. Ambiguous or missing matches remain unresolved. No fuzzy matching or profile scraping is used.
- The browser drives bounded matching batches and transactional commit batches of 100 movies. Keep the page open during processing; returning to the page offers **Resume import**. Network interruptions leave durable progress intact. TMDB timeouts/rate limits pause matching for a retry instead of recording false unmatched results. This is resumable server-side processing, not an unattended background worker.
- Confirmation is required after preview and before any ratings, watchlist or viewing history are changed. The matching stage stores only private staging records and shared movie metadata.
- Exactly five stars inserts a `movie_ratings` row with `popscore=100`, `rating_source='letterboxd_import'`, empty `ratings`, and empty `weights`. All other stars stay external metadata. Native ratings always win through conflict-safe insertion and a database trigger. Native replacement clears imported provenance, including for older clients that omit the source field.
- Imports merge into the existing `watchlist` and `user_movie_watches` tables. Stable per-user source keys prevent duplicate diary events. Same-day views use deterministic occurrence ordinals because exports do not always provide durable diary IDs. A renamed movie in an export may need future manual reconciliation because fallback identity uses title/year.
- The `Date` field in watched exports is preserved as source metadata, not falsely treated as a viewing date. Diary `Watched Date` populates actual activity dates. Watched-only movies receive an undated placeholder only if no existing viewing record exists. Later diary data replaces only that import's undated placeholder.
- Movie DNA counts imported 100s for movie/genre statistics; question traits use actual native responses. Discovery uses imported favorites as TMDB recommendation seeds and excludes all existing watches. Lower stars remain separate from PopScores and drive rating-onboarding suggestions.
- Re-importing never deletes existing ratings, watchlists or history. An older imported 100 remains if a later export lowers its Letterboxd stars; users can replace it by completing PopScore's genre-specific questions. External metadata reflects the re-import.
- New tables have explicit grants and RLS. Authenticated users can read only their own private import records and cannot write import tables or invoke import RPCs. Service-only RPCs are security-invoker functions. Existing table grants and RLS are preserved. UUID keys require no sequence grants. Account deletion cascades only to that user's import data, consistent with existing account-owned tables.

## Verification

Use Node 24 for the test scripts (ZIP fixture generation uses Node's CRC utility):

```text
npm run test:letterboxd
node scripts/test-letterboxd-api.mjs
npx playwright test tests/e2e/letterboxd.spec.ts
npx tsc --noEmit
npm run build
```

The API integration script starts a local PostgreSQL-backed test adapter on port 54328 and a local Next server on port 3013. Stop any other `next dev` process for this checkout first. It does not connect to hosted Supabase. Browser tests use mocked accounts/import responses; parser and database tests separately exercise real archives and PostgreSQL, and the API integration test joins the real route/parser/matcher/RPC pipeline.

Verified: all ten star values; pre-existing native 92/100; imported 100 replaced with native 94 and re-imported; duplicate exports; updated exports; watchlist merging; legitimate rewatches; private ownership and forbidden client RPCs; traversal, malformed ZIP/CSV and size limits; exact/ambiguous matching; retryable API errors; large libraries; actual HTTP upload-to-commit; responsive UI at 390px and 1280px; Discovery watched exclusions and imported seeds; Movie DNA without invented question traits.

December 17 review results: parser/database suite passed (including 10k movies/20k views and current documentary replacement); real HTTP integration passed, including account-mismatch rejection before staging; 12 combined Letterboxd/documentary checks passed in installed Chrome; the updated five-test Letterboxd suite also passed with delayed-resume coverage. Feature-scoped ESLint, TypeScript, and the production build passed. Browser tests used dummy local Supabase configuration and intercepted account/data responses; homepage statistics emitted expected connection-refused messages against the dummy backend. Playwright's bundled browser is absent on this machine; set `PLAYWRIGHT_BROWSER_CHANNEL=chrome` to use installed Chrome. Live TMDB and hosted Supabase preview smoke tests remain unverified. These results do not certify unrelated dirty-workspace changes or a live deployment.
