# Roister Lead List Qualification

A TypeScript application foundation for importing, cleaning, and qualifying B2B lead lists against an Ideal Customer Profile (ICP).

## Technology stack

- Next.js App Router, React, TypeScript, and Tailwind CSS
- Node.js TypeScript background worker
- Neon PostgreSQL with Drizzle ORM (campaign and file metadata persistence)
- Private S3-compatible object storage for CSV and ICP PDF uploads
- Zod shared validation schemas
- OpenAI structured ICP extraction behind a replaceable worker adapter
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

Phases 1–2 provide the workspace foundation, health endpoint, shared status schemas, and Neon/Drizzle schema. Phase 3 added the campaign UI. Phase 4 connected campaign metadata and private CSV/PDF uploads. Phase 5 adds queued CSV streaming and deterministic email preprocessing. Phase 6 adds page-preserving PDF text extraction, OCR adapter support, structured ICP extraction with evidence validation, and independently versioned company-fit/title-fit prompt templates. Lead evaluation remains out of scope.

## Database architecture

The `@roister/database` workspace uses Neon PostgreSQL and Drizzle ORM. Its schema tracks campaigns, uploaded-file metadata (object keys only; file bytes stay in object storage), extracted ICP profiles, immutable prompt versions, processing jobs and leases, source leads, qualification results, processing errors, and per-stage checkpoints. Phase 5 workers claim import jobs with `FOR UPDATE SKIP LOCKED`, stream private CSV objects, and atomically persist lead batches with counters and checkpoints.

The database module is safe to import without credentials. `getDatabase()` reads `DATABASE_URL` only when called, and `checkDatabaseHealth()` reports an unconfigured database without trying to connect. ICP source text and page/extraction metadata are persisted separately from structured criteria and prompts. A unique source-file profile key and prompt generation key make retries idempotent. Prompt edits create a new version; each fit stage has an independent sequence and one active version.

### Configure campaign uploads

Copy `.env.example` to `.env.local` and set `DATABASE_URL` plus private S3-compatible bucket credentials. `OBJECT_STORAGE_ENDPOINT` should be the provider's S3 API endpoint; `OBJECT_STORAGE_REGION` defaults to `auto`. The default file caps are 52,428,800 bytes (50 MiB) for CSV and 20,971,520 bytes (20 MiB) for PDF. Override them with positive integer byte counts in `MAX_CSV_FILE_SIZE_BYTES` and `MAX_PDF_FILE_SIZE_BYTES`. `CSV_IMPORT_BATCH_SIZE` defaults to 250 rows and accepts values from 1 to 3,000. The web upload endpoint accepts bounded multipart requests and requires a Content-Length header. The worker uses a read stream from the private object store rather than downloading the whole CSV.

Campaign endpoints also include `POST/GET /api/campaigns/:campaignId/icp`, `GET/POST /api/campaigns/:campaignId/prompts`, and `POST /api/campaigns/:campaignId/prompts/:versionId/activate`. The worker handles ICP extraction and CSV import jobs. File downloads are not exposed. Configure the bucket as private and apply access controls at the provider. Authentication and tenant authorization are not implemented, so these APIs must not be exposed publicly until an auth/authorization layer is added.

Each uploaded CSV and ICP PDF has one idempotent job keyed by its source file. Import retries resume committed batches. ICP retries update one profile and do not duplicate generated prompts. OCR is optional: configure `OCR_API_URL` and `OCR_API_KEY` for a service that accepts PDF bytes and returns page-numbered text JSON; without it, image-only or low-text PDFs are marked `needs_review`. PDF.js extracts text page by page. Empty, corrupt, password-protected, or unsupported PDFs produce explicit errors. LLM structured extraction uses `OPENAI_API_KEY` and `LLM_MODEL`; output is Zod-validated and evidence quotes are checked against their cited page text. No company-fit or title-fit evaluation runs in this phase.

The ICP and prompt editor appears in the campaign Prompts tab. It shows source quotes, page numbers, evidence status, extraction metadata, prompt versions, active markers, and save/activate actions. The Files tab can start or retry extraction. The supplied sample PDF's extraction and deterministic mocked structured response are covered by automated worker tests; no live LLM or OCR provider call is required by tests.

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
