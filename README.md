# Bridge DATA-102 database

Priority 1 database foundation for PostgreSQL 16. This repository segment contains the relational schema, row-level security, reference seed data, and SQL assertions only.

## Run locally

Create an empty PostgreSQL 16 database, then apply files in order as the database owner:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/001_init_schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/002_enable_rls.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/seed/001_seed_reference.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/rls_isolation_check.sql
```

The application must derive these transaction-local PostgreSQL settings from a verified authenticated identity before issuing queries: `bridge.user_id`, `bridge.school_id`, `bridge.role`, `bridge.region`, and `bridge.sponsor_id`. Never accept these settings directly from an untrusted client. The policies deny access when the relevant claims are absent. Use a non-owner runtime role; table owners and roles with `BYPASSRLS` bypass ordinary RLS unless `FORCE ROW LEVEL SECURITY` is enabled.

School users are scoped to their school; regional officers can read only schools in their assigned region. Teacher/principal write permissions are limited to school-owned operational rows, with principal-only administration of school/user/sponsorship rows. Sponsor admins receive aggregate view access only; the raw learner table has no sponsor policy. Configure grants for the runtime database roles as part of deployment, granting the sponsor role `SELECT` on `sponsor_cohort_metrics_view` only, and never granting it raw learner access.

The seed is deterministic and repeatable. It creates one pilot school, four terms, phase-correct reference subjects for Grades 1–12, and five learners in each transition grade (1, 4, 8, 10).

## Priority 3 local client

The Next.js App Router shell stores local entity caches and pending mutations in IndexedDB with Dexie. Mutations through `src/lib/db/mutationInterceptor.ts` update the cache and append an outbox envelope in a single transaction. The `/diagnostics` route queues a device-only sample and displays the live pending count. Use **Export emergency backup** there to download the local entities and outbox as JSON.

Run the client with `npm install`, `npm run dev`, `npm run typecheck`, and `npm test`. Copy `.env.example` to `.env.local` only when connecting a client to Supabase; it contains placeholders for public URL and anon key only. The app shell does not implement a sync endpoint or background sync.
