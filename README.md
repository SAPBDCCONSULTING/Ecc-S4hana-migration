# Migrax AI

Assesses what custom SAP ECC code, tables, fields and CDS views need for a brownfield conversion to S/4HANA.
Product context: [docs/CONTEXT.md](docs/CONTEXT.md) · Build plan and status: [docs/PLAN.md](docs/PLAN.md) · The
original clickable prototype: [prototype/](prototype/index.html).

## Quick start

Prerequisites: Node 24 (`nvm use` reads `.nvmrc`), Docker Desktop running.

```bash
npm install
npm run setup     # creates .env, starts Postgres/Valkey/S3 containers, builds packages, migrates, seeds
npm run dev       # API on :4000, scan worker, web on :3000, packages rebuilt on change
```

Then open a project, upload an abapGit export ZIP (try `npm run sample:zip`, then
`samples/out/demo-export.zip`) and follow the scan to its findings.

- Web app: http://localhost:3000 (sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `.env`;
  defaults `admin@example.com` / `ChangeMe-Local-123`, local only)
- API docs (development only): http://localhost:4000/api/docs
- Health: http://localhost:4000/api/health/live and `/api/health/ready`

## Layout

| Folder | What it is |
|---|---|
| `frontend/` | Next.js App Router UI (CSS Modules + design tokens, Radix, TanStack Table) |
| `backend/` | NestJS on Fastify: REST API under `/api/v1` (`dist/main.js`), scan worker (`dist/worker.js`), Drizzle schema and migrations |
| `packages/contracts/` | zod schemas and types shared by frontend and backend |
| `packages/rule-engine/` | Pure rule engine: facts + catalogue in, findings out |
| `packages/abap-parser/` | abapGit export (ZIP or folder) → facts |
| `packages/sap-dictionary/` | Reference dictionary import (DD02L/DD03L), lookup and ECC↔S/4 comparison |
| `packages/scanner/` | One assessment run (parse → dictionaries → rules) and the scan CLI |
| `catalogue/` | Curated rules (YAML) and their test fixtures |
| `samples/demo-export/` | Synthetic abapGit export with `extract.json`, used by the demo and its test |
| `data/` | Imported dictionaries and generated reports; git-ignored |
| `infra/` | docker-compose for local dependencies |
| `docs/` | Context and plan |
| `prototype/` | Static HTML prototype (reference) |
| `ecc/`, `s4hana/` | Reference SAP dictionary spreadsheets; git-ignored, never commit |

## Common tasks

| Task | Command |
|---|---|
| Start / stop containers | `npm run infra:up` / `npm run infra:down` |
| New migration after editing `backend/src/database/schema` | `npm run db:generate -- --name <change>` then `npm run db:migrate` |
| Seed again (idempotent) | `npm run db:seed` |
| Lint / type check / format | `npm run lint` / `npm run typecheck` / `npm run format` |
| Production build | `npm run build` |
| Tests (catalogue fixtures, dictionary, demo export) | `npm test` |
| Import a reference dictionary (DD02L*/DD03L* files) | `npm run dictionary:import -- --system ecc --dir ecc` |
| Compare two imported dictionaries | `npm run dictionary:compare -- --source ecc --target s4hana` |
| Scan an export (folder or ZIP) | `npm run scan:cli -- samples/demo-export --release 2023` |
| Pack the demo export as a ZIP | `npm run sample:zip` |
| Run only the API or only the worker (after `npm run build -w backend`) | `npm run start -w backend` / `npm run start:worker -w backend` |

Migrations are a separate step and never run on application start.

## Configuration

Every variable is listed with a comment in [.env.example](.env.example). The backend validates them at start-up
and exits with a readable message when one is missing or invalid. In production set `COOKIE_SECURE=true` (the
API refuses to start otherwise), use real S3, and keep secrets in the platform's secret store.

## How a scan runs

1. The browser uploads the export (and optional `extract.json`) to `POST /api/v1/projects/:id/scans`. The API
   streams it to S3 while checking the ZIP signature, size (`UPLOAD_MAX_MB`, `EXTRACT_MAX_MB`) and SHA-256, then
   answers `202` with the scan. One scan can be active per project.
2. A BullMQ job (id = scan id) is picked up by the worker, which runs the analysis in a worker thread with a time
   limit (`SCAN_TIMEOUT_MINUTES`) and a memory limit (`SCAN_MAX_HEAP_MB`), and saves findings and objects in one
   transaction. Cancelling, retries after a crash and a reconciler for lost jobs are built in.
3. Reference dictionaries (`DICTIONARY_DIR`, see `dictionary:import`) are optional: without them the dictionary
   comparison rules are skipped and the scan says so.

Uploads go through a streaming route handler in the web app (`frontend/src/app/api/v1/projects/[projectId]/scans`),
because the generic `/api` rewrite buffers request bodies and cuts them at 10 MB. A reverse proxy in front of
production can route `/api` straight to the API instead.

## Security notes

- Sessions: random token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production); only its SHA-256
  hash is stored. Passwords are hashed with argon2id.
- State-changing requests from an origin other than `WEB_ORIGIN` are rejected.
- Login is rate-limited per email+IP and per IP (stored in Redis, so it holds across instances).
- Every tenant-owned query is filtered by the caller's organisation membership; other organisations' data
  answers 404.
- Logs are JSON (pretty in development) with a request id that is also returned in the `x-request-id` header
  and in error bodies. Cookies and authorization headers are redacted.

## Local dependency choices

- **Valkey** (BSD licence, Redis-compatible) stands in for Redis; BullMQ supports it. Swap the image in
  `infra/docker-compose.yml` for `redis:8-alpine` if you prefer Redis itself.
- **SeaweedFS** provides a local S3 endpoint (MinIO no longer publishes images). Production uses AWS S3.
