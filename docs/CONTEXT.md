# Project context

What this product is, who it is for, and the SAP knowledge the code relies on. Decisions (stack, deployment, policies) are recorded in section 12 of [CLAUDE.md](../CLAUDE.md); the build plan is in [PLAN.md](PLAN.md).

## 1. The product in one paragraph

Migrax AI tells a company moving from SAP ECC to SAP S/4HANA (brownfield conversion: the existing system is upgraded) **what in their custom code, tables, fields and CDS views will break, why, what else depends on it, how to fix it, and how much work it is**. It works from an export of the customer's custom objects, compares it with a catalogue of SAP's changes, and tracks every finding from "open" to "verified" after a re-scan. It never connects to SAP live and never changes SAP.

## 2. Users

| User | Needs |
|---|---|
| ABAP developer | Exactly what to change, with suggested code and the field comparison |
| Consultant / project lead | The full list, fix-first order, effort, owners, progress |
| Manager | A report: totals, hours, what can be retired |
| Our SAP expert (internal) | Writes and reviews catalogue rules |

## 3. Words used in the code

| Term | Meaning |
|---|---|
| ECC | The old SAP ERP system (source) |
| S/4HANA, S4 | The new SAP system (target) |
| Standard object | Delivered by SAP (MARA, VBUK, KONV) |
| Custom object | Written by the customer; names start with Z or Y, or a `/NAMESPACE/` |
| Table / field | A database table and one of its columns |
| Data element / domain | The reusable "type" of a field (MATNR: material number, CHAR 18 in ECC, CHAR 40 in S/4) |
| Append | Customer fields added to a standard table (`ZZ_` fields) |
| CDS view | A view defined in ABAP's Core Data Services language |
| Simplification item | SAP's official description of one change between ECC and S/4HANA |
| Catalogue ("what changed" book) | Our rule set: curated rules (YAML) plus knowledge generated from dictionary comparison |
| Facts | The normalised description of what a customer object contains and uses, produced by the parser |
| Finding | One detected problem in one custom object, with evidence, certainty, severity and effort |
| Fingerprint | Stable identity of a finding across re-scans, so decisions survive |
| abapGit | Open-source ABAP tool that serialises objects into files; its offline ZIP is our code input format |
| DD02L / DD03L | SAP dictionary tables: list of tables / list of fields per table |
| DD04L / DD01L | SAP dictionary tables: data elements / domains |
| TADIR / TDEVC | SAP object directory / packages (who owns which object) |
| ATC | ABAP Test Cockpit, SAP's own code checker; its results can be imported |

## 4. Where knowledge comes from

| Knowledge | Source | Notes |
|---|---|---|
| Customer custom code, tables, views | abapGit offline ZIP from the customer system | No business data |
| System facts, usage counts, standard tables the code uses, appends | Our collector program (ABAP) output, `extract.json` | Collector built in phase 6; sample files are generated before that |
| SAP standard changes with meaning (VBUK → VBAK) | Curated YAML rules in `catalogue/rules/` | Sourced from SAP simplification items and notes; `reviewed_by` filled in by the SAP expert |
| SAP standard changes that can be computed (table gone, field length changed) | Comparing a reference ECC dictionary with a reference S/4 dictionary | Source files in `ecc/` and `s4hana/` (git-ignored) |

### Reference dictionary files we have (git-ignored, local only)

- `ecc/DD02L_ECC.XLSX`: 116,530 tables, **transparent tables only** (no cluster/pool tables such as KONV, BSEG; no views).
- `ecc/DD03L_ECC_*.XLSX`: field list split over 14 files.
- `s4hana/DD02l_S4H.xlsx`: 154,762 tables, transparent tables only.
- `s4hana/DD03L_S4H_*.xlsx`: field list split over 7 files.

Known limits of a pure dictionary comparison (checked on these files):
- SAP kept many obsolete tables in S/4 (VBUK, VBUP, MSEG, MKPF, KNKK all exist in both), so "still exists" does not mean "still used". Curated rules cover these.
- Tables missing from the S/4 transparent list (GLT0, FAGLFLEXT, BSIS, BSAS, BSID, BSAD, BSIK, BSAK) may exist in S/4 as compatibility views, so reads may still work while writes break. Without the S/4 view list, such findings are rated Potential.
- System-generated tables (condition tables `A###`, `/1…` namespaces) differ per system and must be filtered out.
- Still wanted from the reference systems: DD02L with all table classes, DD04L, DD01L, TADIR/TDEVC, CVERS, ideally as tab-separated text.

## 5. The end-to-end flow

1. **Create project:** brownfield conversion, choose target S/4HANA release.
2. **Export:** customer runs abapGit offline export for their custom packages plus our collector (`extract.json`).
3. **Upload and pre-checks:** blockers (non-Unicode), warnings (no usage data).
4. **Scope:** object types and packages.
5. **Scan:** parse → facts → dependency graph → rule matching → merge, certainty, score, effort, fingerprint → carry over earlier decisions.
6. **Review:** findings list/board, finding detail (old vs new code, field comparison, dependents), impact map, data model.
7. **Fix:** a developer applies the change in SAP development (the tool never writes to SAP).
8. **Re-scan and verify:** compare scans; resolved findings become Verified. Reports (CSV, Excel, PDF).

## 6. Kinds of findings

| Category | Example | Typical suggestion |
|---|---|---|
| Standard table replaced | KONV → PRCD_ELEMENTS | Read the new table |
| Standard table obsolete, data moved | VBUK status → VBAK | Read the status from VBAK |
| Field length / type changed | Material number CHAR 18 → 40 | Use SAP's data element |
| Custom field hard-coded to old size | ZMM_MAT_EXT-MATNR CHAR 18 | Switch to data element MATNR |
| Custom data element copy | ZMATNR18 | Switch to MATNR |
| Append on changed standard table | ZZ field on VBUK | Move to VBAK / new extension method |
| Code writes to changed table | Direct UPDATE on MSEG | Use the official posting function |
| Old transaction / feature | CALL TRANSACTION 'XD01', KNKK credit | Business Partner / new credit tables |
| Database behaviour | SELECT SINGLE without ORDER BY relied on | Add explicit ordering |
| CDS view on changed table | View on VBUK, CAST to CHAR 18 | Change the view |
| Uncertain | Dynamic table name, unreadable code | Manual review |
| Unused | No runs in 13 months | Retire |

## 7. Product principles

- Read-only towards SAP; a person applies every fix.
- Rules decide, AI assists (explain, draft the fix); AI is opt-in per project and its output is labelled.
- Deterministic and explainable: every finding shows the rule, the matched fact and the source line.
- Decisions survive re-scans (fingerprints).
- Customer code is confidential: retention policy, deletion on request, no real data in demos or tests.
- Never claim complete detection; uncertain cases are flagged, not hidden.
