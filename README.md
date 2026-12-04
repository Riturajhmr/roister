# Roister Lead List Qualification

A TypeScript application foundation for importing, cleaning, and qualifying B2B lead lists against an Ideal Customer Profile (ICP).

## Technology stack

- Next.js App Router, React, TypeScript, and Tailwind CSS
- Node.js TypeScript background worker
- Neon PostgreSQL with Drizzle ORM (database access foundation only)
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

Phases 1–2 provide the workspace foundation, health endpoint, worker lifecycle shell, shared status schemas, Neon/Drizzle schema and initial SQL migration. Phase 3 adds responsive campaign dashboard, creation form, processing, prompt, file, lead, and overview screens. The campaign UI uses clearly labelled development-only sample data; campaign creation and backend APIs are not connected. CSV processing, qualification, LLM calls, and worker jobs are not implemented. See [Phase 0 requirements](docs/REQUIREMENTS.md) and [implementation plan](docs/IMPLEMENTATION_PLAN.md) for the recorded scope and next steps.

## Database architecture

The `@roister/database` workspace uses Neon PostgreSQL and Drizzle ORM. Its schema tracks campaigns, uploaded-file metadata (object keys only; file bytes stay in object storage), extracted ICP profiles, immutable prompt versions, processing jobs and leases, source leads, qualification results, processing errors, and per-stage checkpoints. Campaign and job counters are operational progress fields; lead and result rows remain the source of truth for metrics. A database-level job claim helper uses `FOR UPDATE SKIP LOCKED` and an expiring lease; the worker does not call it yet.

The database module is safe to import without credentials. `getDatabase()` reads `DATABASE_URL` only when called, and `checkDatabaseHealth()` reports an unconfigured database without trying to connect. No database connection or migration was run as part of the foundation work.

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
