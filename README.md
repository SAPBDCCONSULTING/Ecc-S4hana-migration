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

Then choose **New project**: name it, upload an abapGit export ZIP (try `npm run sample:zip`, then
`samples/out/demo-export.zip`), review the pre-checks, pick the scope and follow the scan to its findings.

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

1. **Upload.** The browser sends the export (and optional `extract.json`) to `POST /api/v1/projects/:id/uploads`.
   The API streams it to S3 while checking the ZIP signature, size (`UPLOAD_MAX_MB`, `EXTRACT_MAX_MB`) and
   SHA-256, and answers `202` with the upload.
2. **Inspection.** A small job on the `inspections` queue reads only the file names, `extract.json` and package
   files (no ABAP parsing, milliseconds even for large exports) and stores the pre-checks (Unicode, database,
   usage data, empty export) and the packages and object types found. The wizard polls `GET /api/v1/uploads/:id`.
3. **Scope and start.** `POST /api/v1/projects/:id/scans` with `{ uploadId, scope: { packages | null, groups },
   acknowledgeBlockers }`. An empty scope is refused (422), blocking pre-checks must be acknowledged (409), and
   one scan can be active per project (409). The scope is saved on the project for the next scan, and the same
   upload can be scanned again with another scope.
4. **Analysis.** A BullMQ job (id = scan id) is picked up by the worker, which analyses only the objects in scope
   in a worker thread with a time limit (`SCAN_TIMEOUT_MINUTES`) and a memory limit (`SCAN_MAX_HEAP_MB`), and
   saves findings and objects in one transaction. Cancelling, retries after a crash and a reconciler for lost
   jobs are built in.
5. Reference dictionaries (`DICTIONARY_DIR`, see `dictionary:import`) are optional: without them the dictionary
   comparison rules are skipped and the scan says so.

Uploads that are never scanned are deleted with their files after `UPLOAD_RETENTION_HOURS` (default 72);
uploads used by a scan are kept.

Uploads go through a streaming route handler in the web app (`frontend/src/app/api/v1/projects/[projectId]/uploads`),
because the generic `/api` rewrite buffers request bodies and cuts them at 10 MB. A reverse proxy in front of
production can route `/api` straight to the API instead.

## Finding workflow and reports

- Status, owner and comments belong to the project, keyed by the finding's fingerprint (rule + object), so a
  decision made on one scan shows on every scan of that project. Developers, leads and admins can change them;
  viewers can only read. The rules are in `packages/contracts/src/workflow.ts`.
- **Verified** is never set by hand. When a scan finishes, the worker applies it to the project's decisions in
  the same transaction: a finding that is gone becomes Verified, a Verified finding that is found again reopens,
  and a Fixed finding still found in an export uploaded after it was marked fixed reopens. It only concludes for
  what the new scan covered (the rule ran, the object type and package were in scope, the package was in the
  export), so a narrower scan never closes anything outside its scope.
- `GET /api/v1/scans/:id/changes?kind=new|resolved` compares a scan with the project's previous successful one.
- `GET /api/v1/scans/:id/report?format=csv|xlsx` takes the same filters as the findings list. CSV cells that a
  spreadsheet would read as a formula are prefixed with an apostrophe. The printable report page
  (`/scans/:id/report`) is for "Save as PDF" in the browser.

## Project settings

- `/projects/:id/settings`: name, description, target release and the default scope for the next scan
  (`PATCH /api/v1/projects/:id`, project leads and admins). A new target release applies to later scans only.
- People with access are listed read-only (`GET /api/v1/projects/:id/members`): access is per organisation,
  and users are still created with the seed script.
- Deleting a project (`DELETE /api/v1/projects/:id`, admins only, the name must be typed to confirm) removes
  its scans, findings, decisions and uploaded files. It is refused with `409 PROJECT_BUSY` while a scan is
  queued or running or an upload is being checked. Files are removed after the database commit; a file that
  cannot be removed is logged (`Project deleted, but some files could not be removed`). The audit log keeps a
  `project.deleted` entry.

## AI assist

Explains a finding and suggests a code change, on the finding page. Off unless two things are true:

1. The server has a provider: set `OPENAI_API_KEY` (the model is `OPENAI_MODEL`, default `gpt-6-luna`, the
   cheapest suitable one). For a model without a built-in price set `AI_PRICE_INPUT_USD_PER_M` and
   `AI_PRICE_OUTPUT_USD_PER_M`, otherwise AI stays off and the worker logs why. `AI_PROVIDER=fake` gives
   canned answers without network calls for local testing (refused in production).
2. A project lead or admin turns it on in the project's settings. That switch is the consent to send code; it is
   recorded in the audit log (`project.updated`).

How it works:

- `POST /api/v1/findings/:id/ai` with `{ "kind": "explain" | "fix" }` (developers, leads, admins) answers `202`
  and queues a job on the `ai` queue; the page polls `GET /api/v1/findings/:id/ai`. Viewers can read answers.
- The worker reads only that object's files from the stored export and sends the whole object up to 6,000 lines;
  larger objects send 300 lines around each place found and are marked "partial". Also sent: the rule text, the
  standard fix and the places found. Never sent: user names, emails, the SAP system id. The code is passed as
  data, and the prompt tells the model not to follow instructions inside it.
- Answers are structured (validated against a schema), stored in `ai_results`, and only displayed. A suggested
  fix is checked: it must match the current lines, the patched object must parse, and the same rule is re-run on
  it. "Checked" means all three passed; anything else shows "Needs review". It does not prove the change is
  right, so every answer is labelled "AI suggestion, review before use".
- An answer is reused for the same rule version, the same code (hash of the object's files), model and prompt
  version, also in later scans, without a new call.
- Limits: `AI_MONTHLY_BUDGET_USD` per organisation and calendar month (default 25; `429 AI_BUDGET_EXCEEDED`)
  and `AI_REQUESTS_PER_USER_PER_HOUR` (default 30; `429 AI_RATE_LIMITED`). Spend is shown in the settings.
  With `gpt-6-luna` a request costs well under one cent.
- The audit log records `ai.requested`, `ai.completed` and `ai.failed` with model, tokens and cost, never code
  or answers. Requests are sent with `store: false`; OpenAI's API data-retention terms still apply.

## Free test deployment (demo exports only)

Web app on Vercel (Hobby), API and worker in one free Render web service ([render.yaml](render.yaml),
`RUN_WORKER_IN_API=true` with tight memory limits), free Render Key Value, PostgreSQL on Neon (free), files in a
private Vercel Blob store (`STORAGE_DRIVER=vercel-blob`). Free services sleep after 15 minutes without requests;
the next request waits about a minute, so the first page after a pause can fail once: reload. 512 MB is enough
for demo exports, not real ones. Vercel Blob on Hobby: 1 GB stored, about 2,000 uploads a month; going over
blocks the store for 30 days rather than charging.

1. **Neon:** create a project and copy the **direct** (unpooled) connection string. Set `region` in `render.yaml`
   to the same place (us-east-1 = `virginia`).
2. **Vercel Blob:** Storage → Create → Blob, access **Private** (cannot be changed later), region close to Render
   (Washington, D.C. for `virginia`). Copy `BLOB_READ_WRITE_TOKEN`.
3. **Render:** New → Blueprint → this repository and branch.
   Enter the asked values: `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `OPENAI_API_KEY` (empty keeps AI off) and for
   `WEB_ORIGIN` a placeholder (`https://example.com`) until Vercel gives the address. Note the service address
   (`https://migrax-api-….onrender.com`).
4. **Vercel:** New Project → this repository, **Root Directory `frontend`**, framework Next.js, default build
   command (its `prebuild` step builds the shared packages). Environment variable `API_INTERNAL_URL` = the Render
   address from step 3 (no trailing slash). Deploy.
5. **Connect them:** in Render set `WEB_ORIGIN` to the Vercel production address (`https://….vercel.app`, no
   trailing slash) and redeploy. Vercel preview addresses cannot change data (the API rejects other origins).
6. **First admin:** from a machine with the repository: `DATABASE_URL='<direct string>' SEED_ADMIN_EMAIL=...
   SEED_ADMIN_PASSWORD=... SEED_ORG_NAME=... npm run db:seed`.

## Deploying to Render (paid)

[render.paid.yaml](render.paid.yaml) describes one deployment: `migrax-web` (public web app), `migrax-api` (private
service), `migrax-worker` (background worker) and `migrax-queue` (Key Value with `noeviction`). PostgreSQL and
file storage are on Neon.

1. **Neon.** Create a project in one of the regions that have object storage (Singapore, Frankfurt, Ohio,
   Virginia) and match it in `render.yaml` (`region`, all four services; it cannot be changed later). Copy the
   **direct** connection string. Under object storage, create a private bucket and a storage credential with read
   and write access (shown once). Note the branch's storage endpoint and region. Credentials expire after at most
   a year: put the renewal in a calendar.
2. **Render.** New → Blueprint, pick the repository and branch. Render asks for the `sync: false` values on
   `migrax-api`: `WEB_ORIGIN` (`https://` + your app domain), `DATABASE_URL`, `S3_ENDPOINT`, `S3_REGION`,
   `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `OPENAI_API_KEY` (empty keeps AI off). The worker
   copies them from the API. Migrations run as the API's pre-deploy command.
3. **Domain.** Add your domain to `migrax-web` (Settings → Custom Domains) and the DNS record Render shows.
   `WEB_ORIGIN` must match it exactly.
4. **First admin.** The seed script refuses to run in production, so run it once from a machine with the repository
   against Neon: `DATABASE_URL='<direct string>' SEED_ADMIN_EMAIL=... SEED_ADMIN_PASSWORD=... SEED_ORG_NAME=...
   npm run db:seed` (values on the command line win over `.env`).
5. **Check.** Log in, upload `samples/demo-export.zip` and a large real export, run a scan, ask AI for one
   explanation, and read the logs of all three services. The newest row in `sessions` should show your own
   public IP, not a `10.x` address (that would mean `TRUST_PROXY` does not match Render's network).

Reference dictionaries are not deployed (Render disks cannot be shared between services), so the DICT-* rules
are skipped. Rollback: redeploy an earlier deploy in Render; migrations only add, so older versions keep running.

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
- **SeaweedFS** provides a local S3 endpoint (MinIO no longer publishes images). Production uses any
  S3-compatible store; the Render setup uses Neon object storage.


.........................................