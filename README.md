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
apps/worker/              PostgreSQL-backed worker with streaming CSV import
packages/shared/          Shared types and Zod schemas
packages/database/        Neon, Drizzle schema, and persistence repositories
packages/storage/         Shared S3-compatible object storage adapter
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
npm run test:worker   # Test streaming CSV import and recovery
npm run test:database # Test database schema and connection boundaries
npm start             # Start the built web application
```

Health check: `GET /api/health` returns JSON with application health and service name.

## Current implementation status

Phases 1–2 provide the workspace foundation, health endpoint, shared status schemas, and Neon/Drizzle schema. Phase 3 added the campaign UI. Phase 4 connected campaign metadata and private CSV/PDF uploads to PostgreSQL and S3-compatible object storage. Phase 5 adds queued CSV streaming, deterministic email filtering, persisted rejected rows, batch transactions, checkpoints, and worker leases. PDF extraction, prompt generation, company/title qualification, and LLM calls remain out of scope; the corresponding examples remain labelled illustrative data. See [Phase 0 requirements](docs/REQUIREMENTS.md) and [implementation plan](docs/IMPLEMENTATION_PLAN.md) for later phases.

## Database architecture

The `@roister/database` workspace uses Neon PostgreSQL and Drizzle ORM. Its schema tracks campaigns, uploaded-file metadata (object keys only; file bytes stay in object storage), extracted ICP profiles, immutable prompt versions, processing jobs and leases, source leads, qualification results, processing errors, and per-stage checkpoints. Phase 5 workers claim import jobs with `FOR UPDATE SKIP LOCKED`, stream private CSV objects, and atomically persist lead batches with counters and checkpoints.

The database module is safe to import without credentials. `getDatabase()` reads `DATABASE_URL` only when called, and `checkDatabaseHealth()` reports an unconfigured database without trying to connect. Phase 4 added campaign and campaign-file repository operations and a unique campaign/file-role constraint. Phase 5 adds an idempotent processing-error index. Apply pending migrations before using campaign processing.

### Configure campaign uploads

Copy `.env.example` to `.env.local` and set `DATABASE_URL` plus private S3-compatible bucket credentials. `OBJECT_STORAGE_ENDPOINT` should be the provider's S3 API endpoint; `OBJECT_STORAGE_REGION` defaults to `auto`. The default file caps are 52,428,800 bytes (50 MiB) for CSV and 20,971,520 bytes (20 MiB) for PDF. Override them with positive integer byte counts in `MAX_CSV_FILE_SIZE_BYTES` and `MAX_PDF_FILE_SIZE_BYTES`. `CSV_IMPORT_BATCH_SIZE` defaults to 250 rows and accepts values from 1 to 3,000. The web upload endpoint accepts bounded multipart requests and requires a Content-Length header. The worker uses a read stream from the private object store rather than downloading the whole CSV.

Campaign endpoints are `GET/POST /api/campaigns`, `GET /api/campaigns/:campaignId`, `GET/POST /api/campaigns/:campaignId/files`, `POST /api/campaigns/:campaignId/process`, and `GET /api/campaigns/:campaignId/processing`. CSV import is the only worker stage implemented. File downloads are not exposed. Configure the bucket as private and apply access controls at the provider. Authentication and tenant authorization are not implemented, so these APIs must not be exposed publicly until an auth/authorization layer is added.

Each uploaded CSV has one idempotent import job. Retrying a failed job keeps its checkpoint and resumes committed batches; queueing a completed job returns the existing result rather than reprocessing it. If an internal run is deliberately created with a new job identity, leads upsert by campaign, source file, and logical CSV row, so existing lead rows are updated instead of duplicated.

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
