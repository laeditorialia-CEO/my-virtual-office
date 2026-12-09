# KDP My Virtual Office — implementation foundation

Status: planning baseline created on `kdp-office-foundation`. This document is additive: it does not change the existing office application, its UI, or any production assets.

## 1. Product boundary

My Virtual Office is the visual operations room for the KDP publishing operation. It is not, by itself, the publishing workflow engine, asset repository, or approval authority. Existing office capabilities (agent providers, chats, workspaces, browser and PC views) remain intact.

The first production line is **La Pandilla de Medianoche**. Its existing character identities, voices, scripts, scene designs, gestures, continuity and Instagram account are canonical source material. Do not regenerate, rewrite, replace, rename, or migrate those originals as part of infrastructure work. Integrations must reference the originals and preserve their provenance.

## 2. Decision and approval policy

The Director General / orchestration layer may autonomously research, plan, draft, organize, validate, prepare files, run tests and report progress.

Human approval is mandatory before:
- spending money, starting paid subscriptions or incurring usage charges;
- publishing, scheduling or materially editing public content;
- contacting third parties or making external commitments;
- deleting, overwriting, migrating or replacing canonical creative assets;
- changing credentials, access controls, production infrastructure or public DNS.

Default to least privilege, reversible changes, audit logs and explicit approval records. Never store secrets in Git.

## 3. Current verified baseline (9 Dec 2026)

- GitHub repository: `laeditorialia-CEO/my-virtual-office`.
- Default branch: `main`; a working branch `kdp-office-foundation` has been created for additive KDP-specific work.
- The repository contains the My Virtual Office application, Docker Compose deployment, documentation, tests, integrations and a website folder.
- Latest observed commit on `main`: `3c618bcd95d5d68c4b3a7ebe34a0d4e36e5909e0`, labelled version 0.16.1.
- The upstream README describes a self-hosted office and a setup wizard at `/setup`; this does not prove that the KDP instance is deployed or publicly reachable.
- Previously supplied infrastructure status: Cloudflare not configured; Supabase not configured; GitHub available. Re-verify before using any external service.

## 4. Target architecture

1. **Office / operator interface** — My Virtual Office, preserving the existing UI and agent-provider integrations.
2. **Orchestration** — role-based agents with explicit task ownership, handoffs, retry rules and status reporting.
3. **Production registry** — projects, production lines, episodes/assets, versions, dependencies and provenance. Canonical originals are read-only by default.
4. **Workflow engine** — task queue and state transitions: backlog → brief → research → script → production → quality review → approval → scheduled/published → analytics.
5. **Asset storage** — durable object storage with versioning and backups; never rely on Git as the media library.
6. **Database** — operational metadata, approvals, task state and audit trail. Supabase is a candidate, not an assumed or provisioned dependency.
7. **Deployment and secrets** — private deployment configuration, encrypted secrets, health checks, backups and rollback. Cloudflare is a candidate, not an assumed or provisioned dependency.
8. **External platforms** — Instagram/KDP and other destinations connected only through authorized APIs or approved manual workflows.

## 5. Initial roles

- Director General: coordinates priorities, assigns work, checks quality and escalates reserved decisions.
- Editorial / Creative Director: protects the creative bible and continuity.
- Research: sources, verifies and records evidence.
- Script / Story: prepares drafts against approved canonical material.
- Production: prepares media and production packages without publishing.
- Quality Control: checks factual accuracy, continuity, format, rights and technical requirements.
- Distribution: prepares platform metadata and scheduling proposals; publication remains approval-gated.
- Analytics: reports performance and proposes experiments; changes to public content remain approval-gated.

These are target responsibilities, not a claim that agents are already configured or running.

## 6. Safe implementation sequence

### Phase A — discovery and safeguards
- Inventory repository, current deployment, secrets handling, existing creative files and connected providers.
- Confirm what is already running before provisioning anything.
- Establish a canonical-asset manifest and backup/restore procedure.
- Keep all KDP-specific changes on this feature branch until reviewed.

### Phase B — operational foundation
- Define the production registry schema and workflow states.
- Add an approval ledger and audit events.
- Define agent role contracts, task input/output formats and escalation rules.
- Add health checks and a documented deployment procedure.

### Phase C — first-line integration
- Register La Pandilla de Medianoche as production line one.
- Link to existing source assets without copying over or rewriting them.
- Build a single-episode workflow from brief through quality review and approval.
- Test with non-published drafts and sample assets.

### Phase D — controlled operation
- Run a complete dry-run.
- Verify backups, permissions, audit trail and rollback.
- Request approval for any paid infrastructure or public deployment.
- Enable publication only after an explicit human approval step is tested end to end.

## 7. Acceptance criteria

- Existing office functionality and visual design remain unchanged.
- Canonical La Pandilla de Medianoche assets remain untouched and recoverable.
- Every production task has an owner, status, input references and output references.
- Every approval records who approved what and when.
- No agent can publish, spend, contact externally or destroy canonical assets without the required approval.
- A dry-run can complete without publishing or incurring unapproved costs.
- Deployment status is reported from live checks, not inferred from repository contents.

## 8. Immediate next actions

1. Inspect repository configuration and workflow/test status.
2. Determine whether a live instance exists and identify its hosting owner without exposing credentials.
3. Inventory the actual source assets and their location; do not assume they are in this repository.
4. Select the smallest deployable architecture only after current infrastructure is confirmed.
5. Implement the production registry and approval ledger as isolated, reviewable additions.


## 9. Implemented KDP approval enforcement (9 Dec 2026)

- The persistent approval ledger is exposed through owner-authenticated routes: `GET /api/kdp/approvals`, `POST /api/kdp/approvals/request`, and `POST /api/kdp/approvals/{approval_id}/decision`.
- Agent tokens and remote callers on an unprotected installation are denied access to the approval API. Decisions require a human office session or trusted loopback; remote use therefore requires the office passcode/session protection.
- The native workflow checks KDP tasks before dispatch. A task marked with `kdp_reserved_action` remains in Backlog unless the ledger contains an approved record matching the exact task ID, reserved action, approval ID and scope.
- Supported reserved actions: spend, publish, schedule, external contact, canonical asset change, credentials/permissions change, and infrastructure/DNS change.
- Only an office manager may set or change the task's KDP approval metadata. Agents cannot remove the gate or substitute an approval record through the task update API.
- Internal tasks without reserved-action metadata continue through the normal workflow. Non-KDP projects are unaffected.
- This is a gate on the native KDP workflow dispatch path. It does **not yet** intercept every provider-native tool or external integration an agent might invoke outside that workflow. Provider-level enforcement and live end-to-end testing remain required before enabling public operations.
