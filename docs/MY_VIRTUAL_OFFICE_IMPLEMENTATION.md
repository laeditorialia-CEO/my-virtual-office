# My Virtual Office — implementation foundation

Status: implementation branch `feat/virtual-office-foundation`. This document records the first integration boundary; it does not claim that cloud services or agents are deployed.

## Product decisions

- Android-first, installable PWA; preserve the existing pixel-art office and its character/scene assets.
- The current upstream app remains the office UI and provider gateway. Do not replace its Python/Node runtime with a Cloudflare Worker.
- Add a central Director General orchestration layer beside the existing provider integrations. It plans, delegates, tracks dependencies, reviews outputs, escalates blockers and replans.
- Start with 18 specialist profiles grouped into 10 departments. Department mapping is provisional until the owner's original org chart is verified; do not overwrite source creative material.
- Keep source originals immutable. Store generated revisions as separate versioned documents.
- Initial infrastructure budget: €0. Do not activate paid services or incur usage charges without explicit approval.

## Authority and approvals

Agents may research, plan, draft, create internal files, code, test, organize tasks and prepare publication material. They must stop for owner approval before:
1. spending money, purchasing, subscribing, hiring or accepting a paid service;
2. publishing or sending material outside the workspace (including KDP, social platforms, email and messaging);
3. entering contracts, making promises, accepting bookings or other external commitments.

An approval is bound to one exact action and must show destination, content or amount, and consequences. Approval does not authorize future similar actions. The owner can cancel any task; cancellation propagates to dependent queued work and is audited.

### Existing server integration contract (audited)

- All HTTP requests pass through the server's `_vo_gate` before route dispatch: host allow-list, same-origin checks and office authentication are already centralized.
- Mutating routes that require owner authority should additionally use the same manager check pattern as `office_life/routes.py` (`_vo_access`, reject agent tokens, require `can_manage`).
- Project data is Markdown-backed through `PROJECT_STORE`; writes use `_PROJECTS_FILE_LOCK`, `_load_projects()` and `_save_projects()` so the store's per-thread snapshot is preserved.
- The existing project workflow already has start/stop/auto-mode handlers. Director integration must coordinate with these rather than create a second workflow runner.
- Never hold the project file lock while calling an AI provider. Persist a state transition under lock, release it, call the provider, then persist the result under lock.
- Cancellation must use the existing provider interruption path for active runs; setting a database flag alone does not stop a running process.

## Runtime boundaries

- GitHub is source control. Work is isolated on this feature branch.
- Supabase is the proposed durable data/auth layer. The migration in `supabase/migrations` is prepared but has not been applied.
- Cloudflare may host the static PWA and edge entry point. The existing Python 3.12 + Node 24 office/provider runtime needs a persistent container host; it cannot be moved wholesale into a Worker.
- Provider credentials belong only in server-side secret storage. Never put API keys, service-role keys or gateway tokens in browser code, committed config or logs.
- The existing local JSON/Markdown/SQLite stores remain the compatibility baseline until a tested dual-write/read migration is implemented. No destructive data migration is authorized.

## Director orchestration core (first implementation)

The additive module app/director_orchestrator.py now provides deterministic primitives and a read-only adapter for the existing Markdown-backed project board:
- project_to_plan(): translates existing project columns/tasks into a validated Director plan without mutating project data or starting the workflow;
- The adapter preserves the source project ID in its normalized plan, so future route handlers can bind approvals and task operations to the correct project.
- The authenticated server exposes `GET /api/director/projects/{project_id}/plan`, a read-only snapshot containing the normalized tasks and dependency-ready task IDs. It does not write project data, approve sensitive actions or start the workflow; malformed plans return HTTP 422.
- plan validation (unique IDs, known dependencies, cycle detection and valid states);
- dependency-aware ready-task selection;
- per-task approval decisions for spending, publishing and external commitments;
- cancellation propagation to child/dependent work, with running work marked for interruption.

Focused unit tests are in tests/test_director_orchestrator.py. A GitHub Actions workflow (`.github/workflows/director-orchestrator-tests.yml`) now runs them on pushes to this feature branch and on pull requests. The first CI run on 9 December 2026 passed all 9 original tests under Python 3.12. After adding the existing-project adapter and its two tests, GitHub Actions run 48347248453 passed all 11 tests (Python 3.12; `Ran 11 tests`, `OK`), including read-only project mapping, one-shot approval and cancelled/completed-task protection. The read-only plan snapshot and API route have now been added, with an additional test for dependency-ready task selection. GitHub Actions run 48347741563 passed all 12 tests under Python 3.12 (`Ran 12 tests`, `OK`). The adapter is covered by two additional unit tests; the module is still not wired into HTTP routes or provider execution: route integration must preserve the server's existing owner/session gate and task-store locking, and must not start provider actions before the approval boundary.

## Orchestration lifecycle

`objective -> plan -> tasks -> dependency scheduling -> specialist execution -> quality review -> approval gate (if sensitive) -> completion`

Every task has an owner agent, status, priority, input/output references, dependency links, timestamps and failure reason. Retries must be bounded and idempotent. A failed task is escalated or replanned; it must not be silently marked complete.

## Data domains

- Organization: departments and agent profiles.
- Work: projects, tasks and task dependencies.
- Knowledge: versioned documents, knowledge records and decisions.
- Governance: approvals and append-only activity log.
- Integrations: provider connection metadata only; secrets remain outside the database.

## Implementation sequence

1. Preserve and test the existing office UI and providers.
2. Apply the Supabase schema only after the owner connects the service and confirms the target project.
3. Implement owner-scoped repository/API adapters and row-level security tests.
4. Integrate and test the Director orchestration primitives with the existing project store and authenticated routes.
5. Add provider execution adapters that respect the approval/cancellation gates.
6. Add mobile UI panels without replacing the existing pixel-art office.
7. Add end-to-end tests, then deploy the static front and persistent runtime separately.

## Current blockers

- GitHub write access is now confirmed and the feature branch exists.
- Supabase is not yet connected in ChatGPT; no project has been selected and no migration has been run.
- Cloudflare deployment account/project is not configured.
- No AI provider credentials have been configured in the runtime.
- CI now runs `py_compile` against `app/server.py` and `app/director_orchestrator.py` before the unit suite, so future route changes are syntax-checked as well as behavior-tested.


### Director persistence and approval API
- `app/director_store.py` adds a separate SQLite store for normalized plans, immutable one-shot approval decisions and an append-only event history. It does not write into the existing project-board store or start provider work.
- The server initializes the store below `STATUS_DIR/director.sqlite3`; database file permissions are tightened where supported.
- `POST /api/director/projects/{project_id}/plan` snapshots an existing project into persistent Director state. It is owner-only and validates the project before saving.
- `POST /api/director/projects/{project_id}/tasks/{task_id}/approval` records an explicit owner decision transactionally. Agent API tokens are denied by both the people-only route gate and the explicit `can_manage` check.
- Approval decisions survive later plan refreshes and cannot be replayed. Approval only changes Director state; it does not trigger task execution, publication, spending or external commitments.
- CI now discovers all `test_director*.py` suites and syntax-compiles the server, orchestrator and store modules.

- `GET /api/director/projects/{project_id}/plan` now returns persisted approval state and the stored revision when a Director plan exists; before the first sync it remains a read-only live snapshot.
- `GET /api/director/projects/{project_id}/events` exposes the plan's audit trail without allowing writes.


### Dispatch integration with the existing workflow
- The existing workflow runner remains the sole execution engine. Its backlog selector now consults the persisted Director plan when one exists.
- Tasks are dispatched only when their Director dependencies are completed and any sensitive action has an explicit persisted approval.
- Projects without a synced Director plan retain their legacy workflow behavior.
- The gate is read-only and runs before the existing runner moves a task to In Progress or calls an agent. Approval does not itself start the runner.
- Unit coverage verifies pending, approved and rejected sensitive tasks and dependency readiness.

- The workflow-dispatch gate passed GitHub Actions run 48349035954: Python 3.12 syntax compilation succeeded and all 18 Director tests passed (`Ran 18 tests`, `OK`).


### Android-first Director General frontend
- Added `app/director.html`, `app/director.css` and `app/director.js`: a standalone responsive control panel in the existing dark pixel-office visual language.
- The existing office's More menu now links to **Director General**. The original office canvas, characters, scenes and source creative assets are untouched.
- The dashboard reads the existing project list, displays a selected project's live or persisted Director plan, ready-task count, approval state and audit events.
- The owner can explicitly synchronize a project and approve/reject tasks flagged as sensitive. The server remains the authority for manager permissions; the UI is not treated as a security boundary.
- The 10 departments and 18 profile slots are clearly marked as a provisional structure, not as connected or running agents. They must be reconciled with the owner's source org chart before activation.
- No deployment was performed. The dashboard is committed to the feature branch and will be served by the existing app once that branch is built/run; the public domain is not assumed to be connected to this branch.
