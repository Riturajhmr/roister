# Roister Lead List Qualification — Implementation Plan

## Planning basis

This plan follows the assignment brief and the supplied references. The PDF has detailed criteria for Market Research & Consulting Firms, while six other segments are named without detailed qualification rules. Treat those gaps as configuration/product decisions, not as facts inferred by the application. This is a practical recommendation for the assignment scope, not a commitment to optional infrastructure.

## Recommended architecture

Use a small TypeScript monorepo with a Next.js application, a Node.js background worker, Neon PostgreSQL, durable object storage, and an LLM provider behind a narrow adapter. Keep deterministic cleaning and validation in shared TypeScript modules. A database-backed job queue is sufficient at assignment scale and avoids operating an additional queue service; use leased jobs and checkpointed batches so work can resume after worker restarts.

```text
Browser
  └─ Next.js UI + API routes
       ├─ Neon PostgreSQL (campaigns, files, prompts, jobs, lead results)
       ├─ Object storage (CSV and ICP PDF; database holds object keys/metadata)
       └─ LLM provider adapter

Node worker
  ├─ claims durable jobs from PostgreSQL
  ├─ streams/parses CSV and persists bounded batches
  ├─ calls LLM for ICP extraction and fit stages
  └─ checkpoints progress and retry state in PostgreSQL
```

### Suggested project structure

```text
apps/
  web/                 # Next.js campaign UI and API routes
  worker/              # Node.js job poller/worker entry point
packages/
  shared/              # types, schemas, deterministic cleaning/validation
  database/            # SQL schema, queries, migrations (later phase)
  qualification/       # ICP and LLM orchestration, result normalization
docs/
  REQUIREMENTS.md
  IMPLEMENTATION_PLAN.md
```

This structure separates the user interface from long-running work while keeping the domain logic reusable. If the existing project already has a suitable structure, adapt it rather than forcing a monorepo.

## Responsibilities

- **Frontend:** Campaign list/create screens, upload feedback, progress/status, overview, editable prompts, leads table, filters, errors, and CSV export controls.
- **Backend/API:** Validate requests and uploads, create campaign/job records, issue signed storage uploads/downloads, expose campaign/results/metrics, authorize prompt changes, and request safe retries.
- **Database:** Durable campaign, upload metadata, extracted ICP, prompt versions, job checkpoints, per-row source data, deterministic check outcomes, fit results/reasons, and aggregate counts.
- **Worker:** Claim and heartbeat jobs, stream files, parse and clean in batches, call the LLM in bounded batches, persist stage results, update metrics, and retry or mark terminal failures.
- **Object storage:** Retain uploaded CSV and PDF outside ephemeral deployment disks; keep only object identifiers and metadata in PostgreSQL.
- **LLM adapter:** Encapsulate provider/model configuration, structured output validation, timeouts, rate limiting, and safe retries. Keep API credentials in environment/secret management.

## Database entities and relationships

Recommended initial entities (names are illustrative):

- `campaign`: name, status, created/updated timestamps, active job ID/state, aggregate counters, and relevant error summary.
- `campaign_file`: campaign ID, kind (CSV/ICP), object key, original filename, content type, size, checksum, upload/parse status.
- `icp_profile`: campaign ID, source file ID, extracted structured criteria JSON, extraction status, errors, model metadata.
- `prompt_version`: campaign ID, fit stage (company/title), prompt text, source ICP version, version number, edited/created timestamps, optional active marker.
- `processing_job`: campaign ID, status, stage, lease/heartbeat, retry count, checkpoint (row/batch position), idempotency key, error details, timestamps.
- `lead`: campaign ID, source row number and raw row JSON, original and cleaned person/company/email values, normalized email/domain, deterministic cleaning/check status and reason.
- `qualification_result`: lead ID, prompt version IDs, company-fit result/reason, title-fit result/reason, deterministic post-fit outcomes/reasons, final status, model metadata, timestamps.
- Optional `processing_event`: append-only stage/error events for detailed audit and recovery; use if the assignment needs user-visible per-row history.

Relationships: campaign has many files, prompt versions, jobs, leads, and an ICP profile; a lead has at most one current qualification result per campaign run/version policy. Use unique constraints for campaign-scoped normalized email and idempotency keys, while retaining duplicate rows or duplicate accounting as needed by the chosen duplicate policy. Keep raw source values separate from cleaned values.

## Processing flows

### Campaign and file intake

1. Create a campaign and request signed upload targets for CSV and PDF.
2. Upload directly to durable object storage; record file metadata and checksums.
3. Validate file type/size and create an idempotent processing job.
4. Show import/clean progress and surface parse errors without discarding valid rows.

### ICP extraction and prompt generation

1. Worker reads the ICP PDF from object storage and extracts text (including pages where available).
2. Send text to the LLM adapter with a strict structured schema for segments, firmographics, geographies, buyer titles, pains, signals, exclusions, and unknowns.
3. Validate the structured response; retain extraction errors and source/model metadata.
4. Generate distinct company-fit and title-fit prompts from the extracted profile. Store prompt versions and show them for review/editing.
5. **Open decision:** whether user edits must be approved before processing. Recommended: create prompts during campaign setup and allow edits before qualification; snapshot the selected versions on every result.

### CSV streaming and cleaning

1. Stream CSV bytes from object storage through a standards-compliant parser; do not load all rows into memory.
2. Validate headers and map each record using actual uploaded header names; retain original row number and raw row payload.
3. Capture row-level parse/field-count errors, increment the malformed-row metric, and continue with parseable records.
4. Apply deterministic email checks in order: blank, syntax/format, then campaign-scoped duplicate detection using normalized addresses. Store the specific drop reason.
5. Clean person and company names while retaining originals. Record source row counts and checkpoint each committed batch.
6. Resolve canonical company fields and verify email-company domain association with a conservative domain matcher, not substring matching. Record evidence and outcome.

### Company fit, title fit, and post-fit checks

1. Group eligible leads by company where possible to reduce repeated company evaluation; preserve lead-to-company relationship and evaluation rationale.
2. Evaluate company fit using the campaign's active company prompt and available company description/industry/size/location data. Store structured result and explanation.
3. Only for company-fit passes, evaluate title fit using the title prompt and lead title. Store result/reason. A company no-fit must never invoke title evaluation.
4. Apply deterministic post-fit personal-provider and company-domain checks and finalize names/qualification state per the confirmed stage ordering. Preserve reasons for every exclusion.
5. Update counters from persisted outcomes, not volatile in-memory increments, so retries cannot double-count.

The assignment positions deterministic checks as post-fit checks; its precise ordering against LLM stages is somewhat ambiguous. This plan keeps company fit before title fit and makes the post-fit stage explicit, while seeking confirmation on domain-check placement before coding.

## Job processing, retries, and recovery

- Use a PostgreSQL-backed job table with atomic claim/lease semantics, a heartbeat, and a checkpoint for the current stage and CSV batch/row position.
- Make every batch transaction idempotent. Use unique keys/upserts for source rows, normalized email handling, and results tied to campaign/run/prompt versions.
- Persist each batch and its counters before moving the checkpoint. On worker restart, reclaim expired leases and resume from the last committed checkpoint.
- Retry transient storage/LLM/network errors with bounded exponential backoff and jitter. Distinguish permanent parse/schema errors from transient provider failures.
- For a failed item, preserve error details and continue where policy allows; mark a job failed only when the campaign cannot safely proceed. Provide an explicit retry action that reuses idempotency keys.
- Bound concurrency and batch sizes; respect provider rate limits. Add cancellation only if time permits and represent it as a persisted job state.

## API endpoints

Suggested REST endpoints (adapt to the chosen Next.js route conventions):

- `POST /api/campaigns` — create campaign metadata.
- `GET /api/campaigns` — list campaigns and summary state.
- `GET /api/campaigns/:id` — campaign overview and metrics.
- `POST /api/campaigns/:id/uploads` — create signed upload targets and file records.
- `POST /api/campaigns/:id/process` — validate prerequisites and enqueue processing.
- `GET /api/campaigns/:id/status` — stage, progress, counters, and recent errors (polling initially).
- `GET /api/campaigns/:id/prompts` — retrieve active prompts and versions.
- `PATCH /api/campaigns/:id/prompts/:promptId` — save an edited prompt as a new version.
- `GET /api/campaigns/:id/leads` — paginated leads with fit/status filters.
- `GET /api/campaigns/:id/export.csv` — stream qualified leads as CSV.
- `GET /api/campaigns/:id/errors` — row/job errors with pagination.
- `POST /api/campaigns/:id/retry` — retry an eligible failed/incomplete job idempotently.

Protect all endpoints with authentication/authorization appropriate to the submission environment; the auth model is currently unspecified.

## Testing strategy

No tests have been run or application code written in Phase 0. In implementation, prioritize:

- Unit tests for email normalization/validation, duplicate policy, personal-provider exceptions, domain matching, and every supplied name/company cleaning example.
- CSV parser tests for quoted commas/newlines, malformed rows, missing columns, duplicate headers, encodings, blank values, and continued processing after a bad row.
- Qualification orchestration tests proving company fit runs first and title fit is skipped on company no-fit; deterministic post-fit rejection retains a clear reason.
- Integration tests for database constraints, checkpoint recovery, retries, duplicate job submission, prompt version snapshots, and export contents.
- UI tests for campaign creation/upload validation, progress, prompt edits, filters, pagination, errors, and export action.
- A bounded end-to-end run using the supplied 337-row CSV and ICP PDF after business-rule ambiguities are resolved.

## Deployment strategy

- Deploy the Next.js application to a persistent web platform, the worker as a separate long-running process, Neon PostgreSQL for durable state, and an S3-compatible object store for uploads.
- Configure secrets through deployment secret management; commit only an example environment file with names, never values.
- Apply schema migrations as a separate controlled deployment step and monitor worker heartbeat/job age, failed batches, LLM errors, and storage/database failures.
- Verify file size limits, signed URL expiry, access control, retention, and CSV export streaming before submission.
- **Open:** The expected hosting provider, storage vendor, auth mechanism, domain, and submission checklist are not in the references.

## Ordered implementation phases and dependencies

1. **Confirm scope decisions:** resolve segment criteria, prompt edit/approval behavior, email/domain and duplicate policies, post-fit ordering, export schema, deployment/auth/storage expectations. Depends on product/assignment clarification.
2. **Project foundation:** inspect the existing repository, select/adapt structure, configure TypeScript/Next.js/Node worker, lint/build tooling, environment handling. Depends on repository audit.
3. **Persistence and storage:** define schema and migrations, database access layer, signed upload flow, campaign/file/job states. Depends on domain entities and chosen providers.
4. **Deterministic ingestion:** implement streaming CSV parse, row-error continuation, email dedupe/validation, name cleaning, domain verification, incremental batch upserts and counters. Depends on confirmed cleaning policies.
5. **ICP and prompt flow:** implement PDF text extraction, structured LLM ICP extraction, prompt generation/versioning/editing. Depends on output schema and confirmation of prompt workflow.
6. **Qualification worker:** add company-fit evaluation, conditional title-fit evaluation, post-fit checks, result persistence, bounded retries/checkpoints. Depends on phases 3–5 and confirmed fit semantics.
7. **Campaign UI and reporting:** implement the six wireframe views, progress/errors, paginated/filterable results, prompt display/editing, and qualified CSV export. Depends on stable API/result schema.
8. **Hardening and submission:** run unit/integration/end-to-end checks, exercise crash/retry/idempotency, validate sample references, configure deployment, document setup and known limitations. Depends on a complete vertical slice.

For a tight assignment deadline, deliver a thin vertical slice first: create campaign → upload → process one batch through deterministic cleaning and mocked LLM adapter in development → persist/display results. Then connect the real LLM and complete recovery/export behavior. Any development-only stub must be clearly isolated and never presented as production qualification output.
