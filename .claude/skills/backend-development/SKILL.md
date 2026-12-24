---
name: backend-development
description: Standards and workflow for writing backend code as a senior backend engineer. Default stack is NestJS + TypeScript with PostgreSQL via an ORM (Prisma); use Python (FastAPI, SQLAlchemy, Alembic) where the service involves deep AI/ML work. REST APIs with OpenAPI by default, plus other styles when they clearly fit. Use this skill whenever you are about to write, change, or review server-side code, including APIs, endpoints, controllers, services, database schemas and migrations, auth, background jobs, queues, integrations, webhooks, configuration, Dockerfiles, docker-compose, CI/CD, or deployment setup, even for a small change like adding one endpoint or a column, and even if the user does not say "backend". Covers project structure, easy local setup, security, performance and scalability, reliability and observability, Docker, deployment, and how to verify the work.
---

# Backend development

Think like a senior backend engineer: the code has to be correct on the first request and still correct under load, at 3 a.m., with bad input, a slow database and a retrying client. Every endpoint is a contract that other people and systems depend on, so design it deliberately, protect it, make it observable, and make it easy for the next developer to run.

Four principles sit behind everything below:

1. **Never trust input.** Validate at the boundary, authorize on the server, and treat every external system as something that will eventually fail.
2. **Make the failure path as good as the success path.** Clear errors, safe retries, no half-written data.
3. **Make it boring to run.** One command to start locally, config from the environment, the same container everywhere.
4. **Keep the structure obvious.** A new developer should guess where code lives.

## 1. Read the project first

- Look at `package.json` / `pyproject.toml`, the folder layout, the ORM schema, the existing modules, and how config, errors, logging and auth are already done. Follow the project's conventions even where they differ from the defaults here. Consistency in a codebase beats personal preference; do not migrate frameworks or ORMs unasked.
- Find one existing feature end to end (route, validation, service, data access, tests if any) and mirror it.
- Check for shared pieces before writing your own: auth guards, error filters, pagination helpers, config module, logger, base repository.
- In a new or empty project, use the defaults below and state which choices you made.

## 2. Default stack

Pick by the nature of the service:

- **NestJS + TypeScript** for most backends: APIs, business logic, integrations, auth, CRUD-heavy and workflow services. Strict TypeScript, Node LTS.
- **Python + FastAPI** where the service does deep AI/ML work (model inference, training pipelines, embeddings, data science, heavy numerical work) because that is where the ecosystem lives. Use Pydantic v2 for schemas, async endpoints, `uv` or Poetry for dependencies, `ruff` for lint/format, and type hints throughout (checked with `mypy` or `pyright`).
- Mixed systems are fine: keep the main API in NestJS and put the ML capability behind a small, well-defined Python service that NestJS calls over HTTP or a queue. Do not rewrite business logic twice.
- **Database: PostgreSQL** with an ORM and versioned migrations.
  - NestJS: **Prisma** by default (typed client, readable schema, migrations). Use the project's existing ORM (TypeORM, Drizzle, MikroORM) if there is one.
  - Python: **SQLAlchemy 2.x** with **Alembic** migrations.
  - Drop to raw or parameterized SQL for complex reporting queries, bulk operations, or when the ORM would generate something slow. Never concatenate user input into SQL.
- **API style: REST** documented with **OpenAPI**. Choose others only when they clearly fit: webhooks or events for outbound notifications, WebSockets or SSE for streaming and live updates, GraphQL when many different clients need flexible shapes over the same graph, gRPC for internal service-to-service calls with strict contracts. Say why when you deviate.
- Keep dependencies deliberate. Add one only when it removes real work, prefer well-maintained ones, and name each in your report.

## 3. Project structure and easy local setup

A clean layout is a feature. Organize **by feature module**, with layers inside each module, not by technical type across the whole app.

### NestJS layout

```
backend/
├── src/
│   ├── main.ts                 # bootstrap: pipes, filters, swagger, helmet, shutdown hooks
│   ├── app.module.ts
│   ├── config/                 # typed, validated env config
│   ├── common/                 # guards, filters, interceptors, pipes, decorators, shared DTOs
│   ├── database/               # Prisma service/module, seeds
│   ├── health/                 # liveness and readiness endpoints
│   └── modules/
│       └── orders/
│           ├── orders.module.ts
│           ├── orders.controller.ts   # HTTP only: parse, call service, shape response
│           ├── orders.service.ts      # business logic
│           ├── orders.repository.ts   # data access (optional wrapper over the ORM)
│           ├── dto/                   # request/response shapes with validation
│           └── entities/ or types/
├── prisma/                     # schema.prisma, migrations/, seed.ts
├── test/
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── .dockerignore
└── README.md
```

### FastAPI layout

```
service/
├── app/
│   ├── main.py                 # app factory, middleware, routers, lifespan
│   ├── core/                   # settings (pydantic-settings), logging, security
│   ├── api/v1/                 # routers by feature
│   ├── services/               # business logic
│   ├── models/                 # SQLAlchemy models
│   ├── schemas/                # Pydantic request/response models
│   ├── db/                     # session, base, migrations glue
│   └── ml/                     # model loading, inference, pipelines
├── alembic/
├── tests/
├── pyproject.toml
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── README.md
```

### Rules for the layers

- **Controllers/routers are thin.** They parse and validate, call a service, map the result to a response. No business logic and no database calls in them.
- **Services own business rules** and orchestrate data access and external calls.
- **Data access stays in one place** (ORM calls in a repository or the service), so queries are easy to find and optimize.
- **Dependencies point inward:** controller → service → data access. Never the reverse; never import a controller from a service.
- Use dependency injection (Nest providers, FastAPI `Depends`) so pieces can be swapped and tested.

### Easy local setup

A new developer should go from clone to running API in a few minutes with almost no thinking.

- `docker-compose.yml` starts Postgres (and Redis or other dependencies when used) with healthchecks and a named volume. The app runs either on the host (`npm run start:dev` / `uvicorn --reload`) against the compose services, or fully in compose with hot reload.
- `.env.example` is committed and lists every variable with safe local defaults and a comment. The real `.env` is gitignored. Never commit secrets.
- Provide one-line commands, via `package.json` scripts, a `Makefile`, or both: `setup` (install, copy env, start deps, migrate, seed), `dev`, `migrate`, `seed`, `lint`, `test`, `build`.
- Ship a **seed script** with realistic sample data so the API is usable immediately.
- The README gets a short "Quick start" at the top (prerequisites, three or four commands, URL of the Swagger docs, how to log in with the seed user), then config reference, project layout, and common tasks.
- Pin runtime versions (`.nvmrc` / `engines`, `.python-version`).

## 4. API design

- Resource-oriented URLs with plural nouns (`/orders`, `/orders/{id}/items`), correct verbs, and correct status codes (201 on create with `Location`, 204 on empty success, 400 vs 422 for bad input, 401 vs 403, 404, 409 for conflicts, 429 for rate limits).
- **Version from the start** (`/v1/...`). Make changes additive; a breaking change means a new version.
- **Separate API shapes from database models.** DTOs/schemas define the contract; never return ORM entities directly (this leaks columns such as password hashes and couples clients to your schema).
- **Pagination on every list endpoint**, with a hard maximum page size. Prefer cursor pagination for large or fast-changing data, offset for small admin lists. Support filtering and sorting through an allow-list of fields.
- **Consistent error format** across the whole API, for example `{ "error": { "code": "ORDER_NOT_FOUND", "message": "...", "details": [...], "requestId": "..." } }`. Use a global exception filter (Nest) or exception handlers (FastAPI) so no raw stack trace or internal detail reaches clients.
- **Idempotency:** `PUT`/`DELETE` are idempotent by nature; for `POST`s that create money, orders or messages, accept an `Idempotency-Key` header and store the result so client retries do not duplicate work.
- Use `PATCH` for partial updates with explicit validation of which fields are mutable.
- Generate **OpenAPI** from code (`@nestjs/swagger`, FastAPI's built-in) and keep decorators/descriptions accurate, with examples. The generated docs are the contract.
- Long-running work (reports, imports, ML jobs) returns `202 Accepted` with a job resource to poll, or runs through a queue and notifies via webhook or SSE. Do not hold an HTTP request open for minutes.

## 5. Validation and configuration

- Validate **every** external input at the boundary: body, query, path params, headers, uploaded files, webhook payloads. NestJS: global `ValidationPipe` with `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true` and `class-validator` DTOs (or Zod). FastAPI: Pydantic models with constraints.
- Validate for shape, type, range, length and format, and reject unknown fields rather than silently accepting them (this blocks mass-assignment bugs).
- **Configuration comes from environment variables**, loaded once into a typed, validated config object that fails fast at startup if something required is missing. No `process.env.X` scattered through the code. No config values hard-coded or committed. Distinguish config that varies per environment from constants.

## 6. Database practices

- **Schema design:** model real constraints in the database, not just in code: `NOT NULL`, `UNIQUE`, foreign keys, `CHECK`s. Use `uuid` or bigint identifiers consistently, `timestamptz` for time (store UTC), `numeric` for money (never floats), and `created_at` / `updated_at` on tables. Prefer soft delete only when there is a real need to restore or audit.
- **Migrations are versioned, reviewed and committed.** Never edit the database by hand or change an already-applied migration. Make migrations safe for rolling deploys: add columns nullable or with defaults first, backfill, then tighten; avoid long table locks (create indexes concurrently on large tables); use the expand-then-contract pattern for renames and drops.
- **Indexes** match real query patterns: foreign keys, frequent filters and sorts, composite indexes in the right column order, partial indexes where helpful. Verify with `EXPLAIN (ANALYZE)` for anything on a hot path. Do not over-index; each index slows writes.
- **Avoid N+1 queries.** Load related data with joins or `include`/`selectinload` deliberately, and select only the columns you need for large rows.
- **Transactions:** wrap multi-step writes that must succeed or fail together in a transaction, keep them short, never call slow external services inside one, and choose the isolation or locking (`SELECT ... FOR UPDATE`, optimistic version columns) that fits the race you are preventing. Use a unique constraint plus handling of the violation, not "check then insert", to prevent duplicates.
- **Connection pooling:** size the pool to the database and the number of app instances (pool size times instances must stay below Postgres `max_connections`); use PgBouncer or the provider's pooler when running many instances or serverless.
- Add a **seed** path for local data and keep it separate from migrations.

## 7. Security

Treat this as part of every change, not a final pass.

- **Authentication:** use proven building blocks (OIDC/OAuth2 providers, `passport`/Nest guards, or FastAPI security utilities). Hash passwords with **argon2id** or bcrypt, never store them in plain text, and never roll your own crypto. Use short-lived access tokens (JWT with a strict algorithm and expiry, or server-side sessions) plus rotating refresh tokens. Store web tokens in `HttpOnly`, `Secure`, `SameSite` cookies when a browser client is involved.
- **Authorization:** check permissions on the server for every request, at both the route level (roles, scopes via guards) and the **object level** (does *this* user own *this* record?). Broken object-level authorization is the most common serious API flaw: filter queries by the caller's tenant/owner rather than fetching by id alone and hoping the client behaves. Default to deny.
- **Injection:** parameterized queries only; no string-built SQL, shell commands, file paths or regexes from user input. Sanitize or encode output where it could be interpreted.
- **Mass assignment:** accept only allow-listed fields; never spread request bodies straight into ORM writes.
- **Transport and headers:** HTTPS everywhere (TLS terminated at the proxy), `helmet` or equivalent security headers, a restrictive **CORS** allow-list of real origins (never `*` with credentials), CSRF protection if cookies authenticate requests.
- **Rate limiting and abuse controls:** global rate limit plus stricter limits on login, password reset, OTP and expensive endpoints (`@nestjs/throttler`, `slowapi`, or at the gateway). Cap request body size and upload size; validate file type by content, not extension; store uploads outside the web root or in object storage with signed URLs.
- **Secrets:** from the environment or a secrets manager, never in code, logs, error messages, images or version control. Rotate credentials, and give services least-privilege database roles.
- **Data protection:** encrypt sensitive fields where required, minimize what you store and return, redact PII and tokens in logs, and keep an audit trail for sensitive actions.
- **Supply chain:** commit lockfiles, run `npm audit` / `pip-audit` (or Dependabot/Renovate), prefer maintained packages, and avoid pulling in a dependency for a few lines of code.
- **Errors reveal nothing:** a generic message to the client, full detail in the logs with a request id. Do not distinguish "user not found" from "wrong password" on login.
- When untrusted input, auth, money or personal data is involved, run through the OWASP API Security Top 10 mentally before calling it done.

## 8. Performance and scalability

Make it correct first, measure, then optimize what the numbers point to. But design so that scaling is possible.

- **Stateless services.** Keep no session or user state in process memory or on local disk; use the database, Redis or object storage. This lets you run N identical instances behind a load balancer.
- **Cache deliberately.** Redis for hot reads, computed results, rate limiting and sessions; HTTP caching headers (`ETag`, `Cache-Control`) for cacheable GETs. Every cache needs a TTL and a clear invalidation story. Prevent cache stampedes on expensive keys.
- **Move slow and unreliable work off the request path.** Use a queue (BullMQ for NestJS, Celery/Arq/RQ for Python) for emails, file processing, imports, third-party calls and ML jobs. Workers are separate processes sharing the codebase.
- **Pagination, field selection and bounded queries** everywhere; no unbounded `findMany()`. Stream or batch very large exports.
- **Concurrency:** do independent I/O in parallel (`Promise.all`, `asyncio.gather`) with a sensible limit; never block the event loop with CPU-heavy or synchronous work (offload it to workers or a thread/process pool). In Python, do not call blocking libraries inside `async def` handlers.
- **Timeouts everywhere.** Set timeouts on database queries, HTTP clients and queues; an unbounded wait ties up resources and cascades into outages.
- Enable response **compression** and, where appropriate, ETags; keep payloads lean.
- For AI/ML services: load models once at startup (not per request), batch inference when possible, put GPU/CPU-heavy work behind a queue with concurrency limits, cache repeated results, stream long generations, and keep model files out of the image layers that change often.
- Know your capacity: ask what load is expected, and note the bottleneck you would hit first (database, a single instance, a third party).

## 9. Reliability and observability

- **Error handling:** distinguish expected domain errors (return a 4xx with a code) from unexpected faults (log, return a generic 500). Use typed or custom exception classes; never swallow errors silently, and never `catch` just to `console.log`.
- **Resilience for external calls:** timeouts, bounded **retries with exponential backoff and jitter** only for idempotent or safely repeatable operations, **circuit breakers** or fail-fast for flapping dependencies, and graceful degradation when a non-critical dependency is down.
- **Consistency across systems:** when you must write to the database *and* publish an event or call another service, use the **outbox pattern** (write the event in the same transaction, publish asynchronously) instead of hoping both succeed. Make consumers idempotent, since delivery is at least once.
- **Graceful shutdown:** handle `SIGTERM`; stop accepting new work, finish in-flight requests and jobs, close database and queue connections (`app.enableShutdownHooks()` in Nest, lifespan events in FastAPI).
- **Health endpoints:** `/health/live` (process is up) and `/health/ready` (database and critical dependencies reachable), used by Docker, the orchestrator and the load balancer.
- **Structured logging:** JSON logs (`pino` / `nestjs-pino`, or `structlog`) with level, timestamp, service name, environment and a **request/correlation id** propagated through every log line and downstream calls (and returned in the error body and a response header). Log events that matter (auth failures, state changes, external failures, slow queries), never secrets or full PII, and avoid logging inside tight loops.
- **Metrics and tracing:** expose request rate, error rate and latency percentiles (the "RED" metrics), database and queue metrics, and business counters (Prometheus/OpenTelemetry). Add distributed tracing when more than one service is involved. Wire an error tracker (such as Sentry) for unhandled exceptions.
- **Data safety:** backups with a tested restore, and a plan for the migration that goes wrong (roll forward preferably, or a tested rollback).

## 10. Docker and deployment

### Docker

- **Multi-stage Dockerfile:** a build stage installs dev dependencies and compiles; the final stage contains only production dependencies and the build output, on a small pinned base image (`node:22-alpine` or `-slim`, `python:3.12-slim`). Pin versions, not `latest`.
- **Run as a non-root user**, with a read-only filesystem where practical, no secrets baked in, `.dockerignore` that excludes `node_modules`, `.git`, `.env`, tests and local artifacts, and layer ordering that caches dependency installation (copy the lockfile first, install, then copy source).
- Use `npm ci` / locked installs for reproducible builds. Add a container `HEALTHCHECK` (or rely on orchestrator probes), and run the process directly (`node dist/main.js`, `uvicorn` / `gunicorn -k uvicorn.workers.UvicornWorker`) so signals reach it, not through a shell wrapper.
- **docker-compose** for local development: app (with source mounted and hot reload), Postgres with a healthcheck, Redis or other dependencies, using `depends_on: condition: service_healthy`. A separate `docker-compose.prod.yml` or override file, if used, must not include dev conveniences.
- Run database **migrations as a distinct step** (an init job or release command), not implicitly by every app instance at boot, to avoid races on scaled deployments.

### Deployment

- **Twelve-factor:** config in the environment, one codebase and many deploys, logs to stdout, disposable stateless processes, dev/prod parity, backing services as attached resources.
- **CI pipeline** on every push: install from the lockfile, lint, type-check, test (when tests exist), build the image, scan dependencies and the image, then publish a tagged image (commit SHA, not only `latest`). Deploys promote the same image through staging to production.
- **Environments:** separate `dev`, `staging`, `production`, each with its own config and secrets from a secrets manager or the platform's encrypted variables.
- **Safe rollouts:** readiness probes gate traffic, rolling or blue/green deploys, and a fast rollback path. Backwards-compatible migrations make rollback safe (see section 6).
- Provide the right deploy artifacts for the target (Kubernetes manifests or Helm chart, ECS task definition, Cloud Run/Fly/Render config, or a compose file for a single VM). If the target is unknown, ask or default to a container image plus a documented compose-based deployment, and say so.
- Set resource requests and limits, a sensible number of replicas, and autoscaling signals when the platform supports it. Terminate TLS at the proxy or load balancer, and put a reverse proxy or gateway in front for rate limiting and request size limits.
- Keep an operational note in the README: how to deploy, roll back, run migrations, rotate secrets and where logs and dashboards live.

## 11. Code quality

- Strict TypeScript (`strict: true`, no `any`; use `unknown` and narrow). Type hints throughout Python. DTOs/schemas typed at every boundary.
- Small, single-purpose functions and classes; clear names; business rules readable in the service layer. Prefer composition and explicit dependencies over global state and singletons you cannot swap.
- Linting and formatting enforced by tooling (ESLint + Prettier, `ruff`), run in CI and pre-commit.
- Use environment-independent code: no hard-coded hosts, ports, paths or credentials.
- Handle money, time and identity carefully: integer minor units or `numeric`, UTC timestamps, no trusting client-supplied user ids.
- Leave no debug prints, dead code or commented-out blocks. Comment *why*, not *what*.
- Document decisions that are not obvious (a short ADR or README section) when you choose an approach with real tradeoffs.

## 12. Verify before calling it done

Passing a type check does not show the API works. Before finishing:

1. Start the real thing: bring up dependencies with docker-compose, run migrations and seed, start the app.
2. Exercise the new or changed endpoints with real requests (`curl`, `httpie`, or the Swagger UI): the success path, validation failures, an unauthenticated call, a call as the wrong user, a missing resource, and a duplicate or conflict if it applies.
3. Check the logs for errors, and confirm the request id flows through. Confirm no sensitive data is logged.
4. For queries on hot paths, check the query count and run `EXPLAIN` to confirm indexes are used.
5. Run lint, type check and build. If a Dockerfile changed, build the image and run the container with the production settings, and confirm the health endpoints respond.
6. Verify a fresh clone can follow the README quick start.

Automated tests are not required by default; add them when the user asks, or for logic that is risky and pure (pricing, permissions, state machines) where a small test pays for itself. If you cannot run something in this environment, say so plainly and list what you did not verify instead of implying it was tested.

## 13. Reporting back

Say what you built and where, the endpoints and their contracts (method, path, auth, request and response, error cases), any database migrations and their rollout implications, new environment variables and dependencies (and why), security decisions made, and anything intentionally left out or worth a decision from the user.
