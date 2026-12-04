# Roister Lead List Qualification

A TypeScript application foundation for importing, cleaning, and qualifying B2B lead lists against an Ideal Customer Profile (ICP).

## Technology stack

- Next.js App Router, React, TypeScript, and Tailwind CSS
- Node.js TypeScript background worker
- Neon PostgreSQL with Drizzle ORM (campaign and file metadata persistence)
- Private S3-compatible object storage for CSV and ICP PDF uploads
- Zod shared validation schemas
- LLM provider integration is planned; no provider calls are implemented yet
- npm workspaces

## Project structure

```text
apps/web/                 Next.js application and health endpoint
apps/worker/              Independently runnable worker foundation
packages/shared/          Shared types and Zod schemas
packages/database/        Neon and Drizzle connection foundation
packages/qualification/   Qualification interfaces and result types
docs/                     Phase 0 requirements and implementation plan
reference/                Supplied CSV, ICP PDF, and UI wireframe
```

## Prerequisites

- Node.js 20.9 or newer (verified with Node 20.20.2)
- npm 10 or newer (verified with npm 11.6.0)

## Install

```bash
npm install
cp .env.example .env.local
```

The app and worker start without cloud credentials or a live database. Configure `.env.local` only when adding integrations; never commit real secret values.

## Development commands

```bash
npm run dev:web       # Next.js at http://localhost:3000
npm run dev:worker    # Worker startup and graceful shutdown process
npm run build         # Build all workspaces that provide a build script
npm run typecheck     # Type-check all workspaces
npm run lint          # Lint the web application
npm start             # Start the built web application
```

Health check: `GET /api/health` returns JSON with application health and service name.

## Current implementation status

Phases 1–2 provide the workspace foundation, health endpoint, worker lifecycle shell, shared status schemas, Neon/Drizzle schema and initial SQL migration. Phase 3 added the campaign UI. Phase 4 connects campaign metadata and private CSV/PDF uploads to PostgreSQL and S3-compatible object storage. Processing, qualification, LLM calls, and worker jobs are not implemented; processing and qualification screens remain labelled illustrative data. See [Phase 0 requirements](docs/REQUIREMENTS.md) and [implementation plan](docs/IMPLEMENTATION_PLAN.md) for the recorded scope and later steps.

## Database architecture

The `@roister/database` workspace uses Neon PostgreSQL and Drizzle ORM. Its schema tracks campaigns, uploaded-file metadata (object keys only; file bytes stay in object storage), extracted ICP profiles, immutable prompt versions, processing jobs and leases, source leads, qualification results, processing errors, and per-stage checkpoints. Campaign and job counters are operational progress fields; lead and result rows remain the source of truth for metrics. A database-level job claim helper uses `FOR UPDATE SKIP LOCKED` and an expiring lease; the worker does not call it yet.

The database module is safe to import without credentials. `getDatabase()` reads `DATABASE_URL` only when called, and `checkDatabaseHealth()` reports an unconfigured database without trying to connect. Phase 4 adds campaign and campaign-file repository operations and a unique campaign/file-role constraint. Apply the new migration before using the APIs.

### Configure campaign uploads

Copy `.env.example` to `.env.local` and set `DATABASE_URL` plus private S3-compatible bucket credentials. `OBJECT_STORAGE_ENDPOINT` should be the provider's S3 API endpoint; `OBJECT_STORAGE_REGION` defaults to `auto`. The default file caps are 52,428,800 bytes (50 MiB) for CSV and 20,971,520 bytes (20 MiB) for PDF. Override them with positive integer byte counts in `MAX_CSV_FILE_SIZE_BYTES` and `MAX_PDF_FILE_SIZE_BYTES`. The upload endpoint accepts bounded multipart requests and requires a Content-Length header. The web process temporarily holds at most the configured maximum upload in memory while forwarding it; larger uploads need a future presigned multipart flow.

Campaign endpoints are `GET/POST /api/campaigns`, `GET /api/campaigns/:campaignId`, and `GET/POST /api/campaigns/:campaignId/files`. File downloads are not exposed. Configure the bucket as private and apply access controls at the provider. Authentication and tenant authorization are not implemented, so these APIs must not be exposed publicly until an auth/authorization layer is added.

### Configure Neon and manage migrations

Set the Neon connection string as `DATABASE_URL` in the shell where you run database commands. Do not commit it. Generate or update SQL migrations locally without connecting to Neon:

```bash
npm run db:generate
```

Review and commit the generated SQL under `packages/database/drizzle/`. After configuring `DATABASE_URL` for the target Neon database, apply pending migrations with:

```bash
npm run db:migrate
```

For a single shell session, set the variable before applying migrations:

```bash
export DATABASE_URL='<Neon connection string>'
npm run db:migrate
```

`npm run db:studio` opens Drizzle Studio and also requires a configured connection string. Never put real credentials in this README, `.env.example`, or source control.
