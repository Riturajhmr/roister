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

Keep the single local environment file at the repository root as `.env.local`; do not copy secrets into workspace-specific files. The root `.gitignore` excludes `.env` and `.env.*` while allowing the committed `.env.example`. Web and worker scripts preload that root file into their own Node processes before startup, so `DATABASE_URL` is available at runtime without relying on `next.config.ts`.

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

The root commands and direct workspace `dev`/`start`/`build` commands use `scripts/load-root-env.mjs`. It loads the root `.env.local` with Next's environment loader in the same process that starts Next.js or the worker. Set `DATABASE_URL` once in that file for both applications; worker startup uses the same file and variable as the web app. The web `build` script also preloads the file so build-time and runtime configuration are consistent.

Health check: `GET /api/health` returns JSON with application health and service name.

## Current implementation status

Phases 1–2 provide the workspace foundation, health endpoint, shared status schemas, and Neon/Drizzle schema. Phase 3 added the campaign UI. Phase 4 connected campaign metadata and private CSV/PDF uploads. Phase 5 adds queued CSV streaming and deterministic email preprocessing. Phase 6 adds page-preserving PDF text extraction, OCR adapter support, structured ICP extraction with evidence validation, and independently versioned prompts. Phase 7 adds company-fit evaluation, evidence-checked structured results, prompt/ICP snapshots, resumable jobs, and a version-aware company-input cache. Phase 8 adds persistent title-fit evaluation for current company-fit matches, with a distinct prompt/ICP-aware cache and stage reporting. Personal email, domain matching, and final qualification remain out of scope.

## Database architecture

The `@roister/database` workspace uses Neon PostgreSQL and Drizzle ORM. Its schema tracks campaigns, uploaded-file metadata (object keys only; file bytes stay in object storage), extracted ICP profiles, immutable prompt versions, processing jobs and leases, source leads, qualification results, company-fit cache rows, processing errors, and per-stage checkpoints. Workers claim stage-specific jobs with `FOR UPDATE SKIP LOCKED` and persist batches, results, counters, and checkpoints transactionally.

The database module is safe to import without credentials. `getDatabase()` reads `DATABASE_URL` only when called, and `checkDatabaseHealth()` reports an unconfigured database without trying to connect. ICP source text and page/extraction metadata are persisted separately from structured criteria and prompts. A unique source-file profile key and prompt generation key make retries idempotent. Prompt edits create a new version; each fit stage has an independent sequence and one active version.

### Configure campaign uploads

Copy `.env.example` to `.env.local` and set `DATABASE_URL` plus private S3-compatible bucket credentials. `OBJECT_STORAGE_ENDPOINT` should be the provider's S3 API endpoint; `OBJECT_STORAGE_REGION` defaults to `auto`. The default file caps are 52,428,800 bytes (50 MiB) for CSV and 20,971,520 bytes (20 MiB) for PDF. Override them with positive integer byte counts in `MAX_CSV_FILE_SIZE_BYTES` and `MAX_PDF_FILE_SIZE_BYTES`. `CSV_IMPORT_BATCH_SIZE` defaults to 250 rows and accepts values from 1 to 3,000. The web upload endpoint accepts bounded multipart requests and requires a Content-Length header. The worker uses a read stream from the private object store rather than downloading the whole CSV.

Campaign endpoints also include `POST/GET /api/campaigns/:campaignId/icp`, `GET/POST /api/campaigns/:campaignId/prompts`, `POST /api/campaigns/:campaignId/prompts/:versionId/activate`, `POST/GET /api/campaigns/:campaignId/company-fit`, `GET /api/campaigns/:campaignId/company-fit/results`, `GET /api/campaigns/:campaignId/leads/:leadId/company-fit`, `POST/GET /api/campaigns/:campaignId/title-fit`, `GET /api/campaigns/:campaignId/title-fit/results`, and `GET /api/campaigns/:campaignId/leads/:leadId/title-fit`. The worker handles ICP extraction, CSV import, company-fit, and title-fit jobs. File downloads are not exposed. Configure the bucket as private and apply access controls at the provider. Authentication and tenant authorization are not implemented, so these APIs must not be exposed publicly until an auth/authorization layer is added.

Each uploaded CSV and ICP PDF has one idempotent job keyed by its source file. Import retries resume committed batches. ICP retries update one profile and do not duplicate generated prompts. OCR is optional: configure `OCR_API_URL` and `OCR_API_KEY` for a service that accepts PDF bytes and returns page-numbered text JSON; without it, image-only or low-text PDFs are marked `needs_review`. PDF.js extracts text page by page. Empty, corrupt, password-protected, or unsupported PDFs produce explicit errors. Configure `LLM_PROVIDER` as `openai` (default) or `anthropic`. OpenAI uses `OPENAI_API_KEY` and `LLM_MODEL`; Anthropic uses `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` (defaults to `claude-sonnet-5`). The worker validates the selected provider's credentials/model at startup. Both providers use structured JSON output, Zod validation, and the existing evidence checks. The Anthropic SDK's automatic retries are disabled; the worker application owns bounded retries and shares `LLM_REQUESTS_PER_MINUTE` pacing across ICP, company-fit, and title-fit requests in each worker process. Changing provider or model invalidates company-fit and title-fit cache fingerprints. ICP extraction is not cached across provider calls; re-run ICP extraction to regenerate an existing profile with a different provider/model.

The ICP and prompt editor appears in the campaign Prompts tab. It shows source quotes, page numbers, evidence status, extraction metadata, prompt versions, active markers, and save/activate actions. The Files tab can start or retry extraction. The supplied sample PDF's extraction and deterministic mocked structured response are covered by automated worker tests; no live LLM or OCR provider call is required by tests.

Company-fit cache identity is a SHA-256 fingerprint of campaign ID, selected ICP profile ID and extracted-criteria content hash, active company prompt version ID, provider/model identity, and a canonical serialization of company-level source fields. Person fields are excluded. Records share an outcome only when all normalized company fields match. The cache is campaign scoped; prompt, ICP content/version, provider/model, or company-data changes produce a different identity. Each lead result stores the exact prompt and ICP IDs, ICP JSON snapshot, input fingerprint, provider/model and evidence. `COMPANY_FIT_BATCH_SIZE` defaults to 50 (maximum 500), `COMPANY_FIT_CONCURRENCY` defaults to 2 (maximum 20), and `LLM_REQUESTS_PER_MINUTE` defaults to 60 (maximum 600).

Title-fit evaluation uses the active editable title prompt and only leads whose company-fit result matches the current company prompt, ICP ID and criteria snapshot, and completed company-fit job. Its fingerprint includes campaign, ICP identity/content, title prompt version, evaluator version, configured provider/model, and normalized person-level fields (job title, seniority, department, function, and available professional profile text). Company fields are not sent as title-level evidence. The unique cache is campaign scoped. Prompt, ICP, model, or relevant person-input changes invalidate the cached result. `TITLE_FIT_BATCH_SIZE` defaults to 50 (maximum 500), `TITLE_FIT_CONCURRENCY` defaults to 2 (maximum 20). The configured LLM request-start limit is shared across stages within each worker process; it is not a distributed limiter across multiple worker processes. Result counters distinguish fit, no-fit, needs-review, pending, failed, actual LLM calls, and cached reuse.

Deterministic validation follows title-fit and accepts only rows from the exact current, completed company-fit/title-fit run with both decisions equal to `fit`. It normalizes email/company domains, checks the configurable personal-provider list, cleans names and persists each check, reason, and outcome in a separate `clean` job result. The original imported fields and raw CSV row are retained. `CLEAN_BATCH_SIZE` defaults to 100. `VERIFIED_COMPANY_DOMAIN_ALIASES` optionally configures exact aliases as `company-domain=alias1|alias2;another-domain=alias`; aliases are explicit evidence and never use substring matching. `PERSONAL_EMAIL_DOMAINS` adds provider domains to the built-in list. A missing company domain or invalid identity remains visible as `needs_review`. The worker does not call an LLM in this stage. `POST/GET /api/campaigns/:campaignId/validation` queues/reports the job, and `GET /api/campaigns/:campaignId/validation/results` returns paginated original and cleaned values with reasons.

Final qualification evaluates each accepted lead in bounded `FINAL_QUALIFICATION_BATCH_SIZE` batches (default 100) after the current company-fit, title-fit, and deterministic-validation jobs complete. It stores an immutable result for each run, linked to the exact stage-result rows, prompt versions, and ICP profile. A lead is `qualified` only when those current results are respectively `fit`, `fit`, and `passed`; explicit disqualifications become `not_qualified`, while missing, stale, or ambiguous evidence becomes `needs_review`. `POST/GET /api/campaigns/:campaignId/final-qualification` starts/reports qualification and `GET /api/campaigns/:campaignId/final-qualification/results` supports status filters, search, sorting, and pagination.

`GET /api/campaigns/:campaignId/final-qualification/export` streams only currently qualified results in bounded pages. The UTF-8 CSV uses stable columns, quotes and escapes cell contents, and prefixes formula-like values (including values with leading whitespace/control characters) so spreadsheet applications treat them as text. Optional location and LinkedIn columns are included only when present in the source CSV. Export requests are campaign-scoped and reject stale or incomplete qualification runs. The API streams directly; it does not create an asynchronous export job. Generated migrations must be reviewed and applied separately to a target database.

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
