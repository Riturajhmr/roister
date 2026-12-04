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

Phase 1 provides the workspace structure, responsive landing page, health endpoint, worker lifecycle shell, shared status schemas, and database/qualification interfaces. It does not yet create database tables or migrations, process CSVs, qualify leads, call an LLM, or implement the full campaign UI. See [Phase 0 requirements](docs/REQUIREMENTS.md) and [implementation plan](docs/IMPLEMENTATION_PLAN.md) for the recorded scope and next steps.
