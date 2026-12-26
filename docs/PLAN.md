# Build plan

How the product is built, in what order, and what "done" means for each phase. Product context: [CONTEXT.md](CONTEXT.md). Decisions: section 12 of [CLAUDE.md](../CLAUDE.md).

## 1. Architecture

Modular monolith: one backend codebase started as two process types (API and worker), one frontend, pure libraries for parsing and rules.

```
Customer SAP ── abapGit ZIP + extract.json ──▶ upload
                                                │
Browser ── Next.js (frontend) ── /api/* proxy ──▶ Backend API (NestJS on Fastify) ──▶ S3 (uploads, source)
                                                │            │
                                                │            ▼
                                                │      PostgreSQL (Drizzle) ◀──┐
                                                ▼                              │
                                          Redis (BullMQ queues) ──▶ Workers (same backend code)
                                                                   use packages: abap-parser, rule-engine,
                                                                   sap-dictionary, catalogue, AI provider (OpenAI)
```

- The browser only talks to the Next.js origin; Next.js proxies `/api/*` to the backend. Session cookies stay first-party, no CORS needed.
- Long work (ingest, parse, analyse, reports, AI) runs in workers through BullMQ. The API never blocks on it.
- Workers scale horizontally; everything stateful lives in Postgres, Redis or S3.

## 2. Repository layout

```
Ecc-S4Hana-AI-tool/
├── package.json              # npm workspaces + root scripts
├── tsconfig.base.json        # shared strict TypeScript settings
├── .env.example              # every variable, safe local defaults
├── infra/                    # docker-compose (Postgres, Redis, MinIO as local S3), Dockerfiles
├── backend/                  # NestJS on Fastify: API (src/main.ts) + worker (src/worker.ts)
│   ├── src/config            # typed, validated environment config
│   ├── src/common            # errors, filters, guards, request id, zod validation
│   ├── src/database          # Drizzle client, schema, migrations, seed
│   ├── src/health
│   └── src/modules           # identity, organizations, projects, extracts, scans, catalogue,
│                             # findings, objects, reports, ai, audit
├── frontend/                 # Next.js App Router, CSS Modules + design tokens, Radix, TanStack Table
├── packages/
│   ├── contracts/            # zod schemas + TypeScript types shared by frontend and backend
│   ├── rule-engine/          # pure: rule schema, loader, index, matchers, post-processing
│   ├── abap-parser/          # abapGit ZIP → facts (wraps @abaplint/core)
│   └── sap-dictionary/       # DD02L/DD03L readers (xlsx/csv), compact store, ECC↔S4 comparison
├── catalogue/                # curated rules (YAML) + fixtures per rule + release metadata
├── samples/                  # generator for the synthetic customer export (abapGit ZIP + extract.json)
├── collector/                # ABAP collector program for customers (phase 6)
├── docs/                     # CONTEXT.md, PLAN.md, extract specification
├── prototype/                # clickable HTML prototype (reference, unchanged)
├── ecc/  s4hana/             # reference dictionary spreadsheets (git-ignored)
```

## 3. Technology (versions checked 2026-12-24)

| Area | Choice |
|---|---|
| Runtime | Node 24 LTS (nvm), npm 11 workspaces |
| Language | TypeScript 6.0 (pinned: NestJS CLI requires ~6.0; TS 7's native compiler is not yet a safe base for decorator metadata) |
| Backend | NestJS 12 with `@nestjs/platform-fastify` |
| Validation / API contract | zod 4 schemas in `packages/contracts`, `nestjs-zod` for pipes and OpenAPI |
| Database | PostgreSQL 17, Drizzle ORM + drizzle-kit migrations, `pg` driver; bulk writes with multi-row inserts / COPY |
| Jobs | BullMQ 6 + Redis |
| Storage | S3 via `@aws-sdk/client-s3`; MinIO in docker-compose for local development |
| Auth | Built-in: argon2id password hashes, server-side sessions (random token in an HttpOnly, Secure, SameSite=Lax cookie; only its hash stored) |
| Logging | `nestjs-pino`, JSON logs with request id |
| Frontend | Next.js 16 App Router, React 19, CSS Modules + `tokens.css`, Radix primitives (`radix-ui`), TanStack Table 9 + TanStack Virtual |
| ABAP parsing | `@abaplint/core` (MIT) |
| AI | OpenAI API behind an `AiProvider` interface; opt-in per project |
| Spreadsheets | Small `fflate`-based reader (dictionary imports) and streaming writer (Excel reports); no exceljs |
| Tests | Vitest, only for the rule engine, scoring, workflow state machine and parser fixtures |

Package scope: `@migrax/*` (product name Migrax AI, taken from the earlier project folder name; easy to rename).

## 4. Backend modules

| Module | Responsibility |
|---|---|
| identity | users, password login/logout, sessions, current user |
| organizations | organisations and memberships with roles: admin, lead, developer, viewer |
| projects | conversion projects: source system, target release, scope |
| extracts | upload to S3, ZIP safety checks, manifest, pre-checks |
| scans | scan lifecycle, BullMQ flow (ingest → parse batches → analyse), progress |
| catalogue | catalogue releases (curated rules + dictionary comparison), browse rules |
| findings | findings per scan, decisions per project by fingerprint, status workflow, assignment, comments |
| objects | custom objects, fields, references, dependency graph and impact queries |
| reports | CSV / Excel / PDF exports as background jobs |
| ai | explain / suggest fix through the provider, caching, cost limits |
| audit | append-only log of decisions and status changes |

Every tenant-owned row carries `organization_id`; every query is filtered by the caller's memberships.

## 5. Data model (main tables)

- `organizations`, `users`, `memberships(role)`, `sessions`
- `projects(organization_id, name, source_release, target_release, settings)`
- `extracts(project_id, s3_key, checksum, size, status, system_info, prechecks)`
- `scans(project_id, extract_id, catalogue_release_id, status, progress, summary)`
- `scan_objects(scan_id, type, name, package, source_key, source_hash, usage_runs, loc)`
- `scan_fields(scan_id, object_id, field, rollname, domname, datatype, length, decimals)`
- `scan_references(scan_id, from_object_id, target_kind, target_name, target_field, access, line)`
- `scan_dependents(scan_id, object_id, direct, total)`
- `findings(scan_id, fingerprint, rule_id, rule_version, object_id, certainty, severity, score, effort_hours, disposition, evidence)`
- `finding_decisions(project_id, fingerprint, status, assignee_id, dismiss_reason, updated_by)`
- `finding_comments`, `audit_log`
- `catalogue_releases(version, rules_hash, dictionary_pair)`, `catalogue_rules(release_id, rule_id, body)`
- `dictionary_releases(system, release)`, `dictionary_tables`, `dictionary_fields` (reference ECC / S4)
- `ai_suggestions(finding fingerprint, source_hash, rule_version, kind, content, model, tokens)`

Scan tables are write-once per scan; old scans are removed by retention.

## 6. Rule engine

**Separation:** detection rules (catalogue, data) vs product policies (status workflow, scoring weights, permissions: code in backend modules).

**Flow:** facts → index lookup → matchers → raw hits → merge → certainty → score → effort → disposition → fingerprint.

**Rule sources**
1. Curated rules: one YAML file per rule in `catalogue/rules/<area>/`, validated by a zod schema at load. Fields: `id`, `version`, `title`, `area`, `source` (simplification item / SAP note), `releases`, `matcher {kind, params}`, `certainty`, `severity`, `effort`, `fix {template, params, explanation}`, `tests {positive, negative}`, `status`, `reviewed_by`, `reviewed_on`.
2. Dictionary knowledge: generated by comparing the reference ECC and S/4 dictionaries (table not in target, field removed, data element / field length or type changed). Used by the `dictionary` matcher. Curated rules take precedence when both hit the same object and target.

**Matcher kinds:** `table-reference`, `field-type`, `statement-pattern`, `structure`, `system`, `fallback`, `dictionary`, `custom` (TypeScript escape hatch registered by id).

**Execution:** rules are indexed by trigger (table name, data element, statement kind); each object is evaluated only against rules whose triggers appear in its facts. Batches run in parallel workers.

**Governance:** a rule is `active` only with at least one positive and one negative fixture; `npm run catalogue:test` runs every fixture; a catalogue release is immutable and every scan records the release it used.

## 7. Phases

Each phase ends runnable and is verified before the next starts. Status: ☐ not started, ◐ in progress, ☑ done.

### Phase 0: Foundation ☑ (2026-12-24)
- ☑ Workspaces, shared tsconfig (TypeScript 6.0, NodeNext), ESLint + Prettier, `.nvmrc`, `.env.example`
- ☑ docker-compose: Postgres 17, Valkey 8 (Redis-compatible), SeaweedFS (local S3), with healthchecks and named volumes
- ☑ Backend: NestJS 12 on Fastify 5, typed config, pino logs with request id, global error format, zod validation pipe, health endpoints, OpenAPI at `/api/docs` (development only), graceful shutdown
- ☑ Database: Drizzle schema for organizations, users, memberships, sessions, projects, audit_log; first migration; idempotent seed
- ☑ Auth: login, logout, current user, global session guard (deny by default), membership/role checks, Origin check on mutations, login rate limit in Redis
- ☑ Projects API: list (keyset pagination), get, create (lead/admin, duplicate-name conflict, audit entry)
- ☑ Frontend: Next.js 16, tokens from the prototype, login page, app shell, projects list with empty/loading/error states, New project dialog (Radix), `/api` proxy
- ☑ README quick start; `npm run setup`, `dev`, `build`, `lint`, `typecheck`
- Verified: 28 API checks (direct and through the web proxy), browser walk-through (login failure/success, dialog validation, duplicate name, Escape, 390 px layout, sign-out, 404), lint, type check, production builds.

### Phase 1: Core engine ☑ (2026-12-24)
- ☑ `packages/sap-dictionary`: streams DD02L/DD03L spreadsheets (or TSV/CSV) → gzipped store in `data/dictionary/<system>` (git-ignored); data element types derived from DD03L; ECC↔S4 comparison report with customer/generated filters. `npm run dictionary:import -- --system ecc --dir ecc`, `npm run dictionary:compare -- --source ecc --target s4hana`
- ☑ `packages/abap-parser`: abapGit ZIP or folder → objects, fields, references, statement patterns, CDS sources (abaplint, per basis release)
- ☑ `packages/rule-engine`: schema, loader, trigger index, matchers, dictionary-generated rules, merge, scoring, disposition, fingerprints
- ☑ `catalogue/`: 22 curated rules, each with positive and negative fixtures (34 since phase 2: 12 web-researched rules added)
- ☑ `samples/demo-export/`: 29-object abapGit export + `extract.json` mirroring the prototype; `npm run sample:zip` packs it
- ☑ `packages/scanner` + CLI: `npm run scan:cli -- samples/demo-export` (folder or ZIP)
- Verified: 54 tests (catalogue fixtures, dictionary reader/store/compare, demo export exact findings); real import of both reference systems (ECC 116,530 tables / 1.21 M fields in 14 s; S/4 154,762 / 1.78 M in 22 s); comparison spot-checked (MATNR CHAR 18→40, VBTYP CHAR 1→4, GLT0/FAGLFLEXT/COSP removed, ACDOCA/MATDOC/PRCD_ELEMENTS added).
- Known limits: text replacements are a starting point (a VBUK join becomes a VBAK self-join; AI rewrite in phase 5); the two reference systems are different landscapes, so add-on fields (IS-Oil, /XLSO/) appear as "removed"; DD02L exports contain transparent tables only (no KONV/BSEG cluster tables).

### Phase 2: Scan pipeline ☑ (2026-12-24)
- ☑ Upload streamed to S3 with ZIP signature, size limit and SHA-256 checks; optional `extract.json` validated; Content-Length precheck for an instant 413; stored files removed when a request fails
- ☑ BullMQ queue (job id = scan id), separate worker process, analysis in a worker thread (time limit, heap limit, cancel), retries with backoff, reconciler for lost jobs, heartbeat; one active scan per project (partial unique index)
- ☑ Results saved in one transaction (findings, objects with fields and dependencies, prechecks, warnings); catalogue release registered per scan; dictionaries read from files (decided, see CLAUDE.md)
- ☑ API: upload limits, create/list/get/cancel scans, findings list (filters, keyset pages, total on first page), facets, finding detail, objects list and detail; audit entries
- Verified: 50 API checks plus edge runs (cancel queued/running, worker killed mid-scan, timeout, Redis down during upload, foreign org, viewer role, size limits, corrupt and path-traversal ZIPs, parallel uploads).

### Phase 3: Frontend screens ☑ (2026-12-24)
- ☑ Project page with drag-and-drop upload (type/size checks, progress, cancel) and scan list; scan page with live progress and cancel, failure and cancelled states, overview (tiles, retire callout, fix-first list, severity and action bars), findings table (filters in the URL, debounced search, facet counts, sort, show more), scan details
- ☑ Objects tab, finding detail (current vs suggested code, replacements, impact, source), object detail (fields, uses/used by, findings); loading skeletons; not-found for unknown, foreign and malformed ids
- ☑ Impact map tab: pick an SAP change, see the objects that need work and everything that depends on them (server-rendered SVG plus a table; capped at 300 objects / 6 steps, with a note when cut)
- ☑ ECC vs S/4HANA comparison on dictionary findings (removed table, removed field, changed data element), stored with each occurrence
- ☑ Setup wizard: project → upload → quick inspection with pre-checks (system facts, Unicode, database, usage data, empty export) → scope (object types and packages, with counts; saved on the project) → scan. Blocking pre-checks need an acknowledgement; uploads never scanned are removed after `UPLOAD_RETENTION_HOURS`; a failed scan can be re-run from the same upload
- Moved: findings board view to phase 4 (needs the status workflow). Deferred: list virtualisation (decided, see CLAUDE.md)
- Verified in headless Chrome: 48-step walk-through (upload → progress → overview → filters → details → objects, bad file type, corrupt export, 16.8 MB upload, cancel, active-scan lock, viewer, foreign/malformed ids, 375 px width, console errors).
- Wizard verified: 51 API checks (inspection counts and pre-checks, scope validation and normalisation, scoped scan results, saved scope, blockers and acknowledgement, corrupt and path-traversal ZIPs, parallel starts, viewer, foreign project, retention clean-up and expiry guard) and a 37-step browser walk-through (all steps, saved scope on re-scan, blocker gate, active-scan lock, failed/missing uploads, viewer, 375 px).

### Phase 4: Workflow and verification ☑ (2026-12-25)
- ☑ Status workflow as a pure, tested state machine (`packages/contracts/src/workflow.ts`): Open → In progress → Fixed (waiting for re-scan) → Verified, plus Retired and Dismissed (reason required); closed findings can be reopened. Decisions are stored per project by fingerprint (rule + object), so they show on every scan of the project
- ☑ Owner (developers, leads and admins of the organisation), comments, history per finding; optimistic concurrency (`expectedVersion`, 409 `WORKFLOW_CHANGED`); bulk changes for up to 500 findings that report what was skipped and why; viewers read-only
- ☑ Re-scan carry-over inside the save transaction: gone → Verified, retired object removed → Verified, Verified found again → reopened, Fixed but still found in an export uploaded after it was marked → reopened. Only concluded for what the new scan covered (rule ran, object type and package in scope, package in the export); every change is logged as system history. Untouched findings of the previous scan that are gone are recorded as Verified too
- ☑ Changes view (new and resolved against the previous successful scan, with a warning when the scopes differ); progress on the overview; board view (To do, In progress, Waiting for re-scan, Done)
- ☑ Reports: CSV (formula-injection safe, UTF-8 BOM) and Excel (Summary, Findings, Pre-checks; streamed, written with fflate) generated by the server with the list's filters; printable report page for "Save as PDF"
- Verified: 14 state-machine unit tests; 64 API checks (transitions, reasons, versions and concurrent edits, owners, permissions, comments, bulk, filters and facets, re-scan with a fixed sample, a narrower scan, the old export again); 24 report checks (CSV and Excel content, filters, injection, errors, permissions; 20,000 findings export in about 1 s); a 40-step browser walk-through (status panel, dialogs and focus, conflict, bulk, board, re-scan, changes, report and print, viewer, 390 px).

### Phase 5: AI assist ☐
- Explain finding / program, suggest fix, labelled "AI-suggested", opt-in per project, cached, rate and cost limited
- Done when: suggestions appear for sample findings and pass the validation step.

### Phase 6: Pilot readiness ☐
- ABAP collector program (`extract.json`), extract specification, ATC result import, deployment package for a single-tenant hosted instance (option B), backups, retention
- Done when: a real export from the SAP system runs end to end.

## 8. Risks to watch

- abaplint coverage of old ECC syntax (checked early in phase 1).
- Dictionary comparison noise and gaps (see CONTEXT.md section 4).
- Rule content quality: depends on the SAP expert review (`reviewed_by`).
- Customer code confidentiality, especially when AI is enabled.
- Licence for reusing SAP simplification content in the catalogue (open question).
