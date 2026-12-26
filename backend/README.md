# CloudSpace Backend (MySQL + Express + TypeScript)

Multi-tenant REST API connected to **MySQL 8.x** (managed visually in **MySQL Workbench**) and ready to switch to **PostgreSQL / Amazon RDS** via `DB_CLIENT=postgres`.

## Quick Start

1. Ensure MySQL 8.x is running and initialized with [db/workbench_setup.sql](db/workbench_setup.sql) (creates database `cloudspace` and user `cloudspace_app`).
2. Copy `.env.example` to `.env` if needed and verify `MYSQL_*` values.
3. Install dependencies, run migrations/seed, and start the API:
   ```sh
   npm install
   npm run build
   npm start
   ```
4. Start the frontend (`Multi-Tenant-SaaS-Application/`):
   ```sh
   cd ../Multi-Tenant-SaaS-Application
   npm install
   npm run dev
   ```
   Vite proxies `/api/*` to `http://127.0.0.1:4000`.

## Scripts
- `npm run build` — compile TypeScript (`src/` -> `dist/`)
- `npm run start` — run compiled server (`auto-migrates` and seeds empty DB in dev)
- `npm run migrate` — apply pending SQL migrations
- `npm run seed` — seed sample dataset (`-- --force` to insert missing sample rows)
- `npm test` — run full MySQL integration test suite (auth, RBAC, tenant isolation, cascades, audit logs)

## Security Notes
- Production deployments MUST set `NODE_ENV=production` and `ENABLE_DEMO_AUTH=false` (disables email-only demo auth endpoints so only `scrypt`-verified password auth is allowed).
- Sessions are opaque 256-bit tokens stored as SHA-256 hashes in the `sessions` MySQL table.
- Composite tenant foreign keys `(organization_id, id)` prevent cross-tenant references directly inside InnoDB.
- PostgreSQL schema with Row-Level Security (RLS) is included at `src/db/migrations/postgres/001_initial_rls.sql`.
