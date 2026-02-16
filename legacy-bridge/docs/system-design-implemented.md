# Legacy Bridge System Design (Implemented State)

Last updated: 2026-02-15

## 1. Purpose

Legacy Bridge is a stage-driven migration platform that helps modernize legacy systems into modern stacks with:

- Human approval gates
- Configurable LLM providers and models
- Persistent project/workflow state
- Co-creation of modernized artifacts
- Parallel legacy-vs-modern validation
- Continuous modernization with IDE-like editing and AI assistant

This document describes what is implemented in code today.

## 2. High-Level Architecture

```mermaid
flowchart LR
  UI["React Web App (Vite + Zustand)"] --> API["Storage API (Express)"]
  UI --> LLM["LLM Providers (OpenAI-compatible / Responses API)"]
  UI --> GH["GitHub REST API"]
  UI --> PR["Parallel Runner API (optional)"]

  API --> PG["PostgreSQL"]
  API --> RD["Redis (OTP cache, optional fallback to memory)"]
  API --> S3["MinIO S3-compatible object storage"]
```

## 3. Major Components

### 3.1 Frontend Application

- Stack: React 18, TypeScript, Vite, Zustand, shadcn/ui, Tailwind.
- Core responsibilities:
  - 8-stage migration workflow orchestration
  - User auth UX (password/OTP)
  - Project settings, members, prompts, model config
  - Stage artifacts and approval history management
  - IDE-like Stage 7 editor + chat assistant
  - GitHub pull/push integration
  - Optional Stage 6 local runner integration
- Primary files:
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/src/App.tsx`
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/src/store/useProjectStore.ts`
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/src/store/useAuthStore.ts`

### 3.2 Storage API (Backend)

- Stack: Express + pg + redis + AWS S3 SDK (for MinIO).
- Responsibilities:
  - Auth endpoints (password + OTP)
  - User CRUD and invite/update/delete
  - Project state upsert/read/delete
  - Project member persistence and synchronization
  - Project metrics persistence
  - Artifact upload/download presigning
- Primary file:
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/backend/src/server.ts`

### 3.3 Data Services

- PostgreSQL: system of record for users/projects/members/metrics/artifacts.
- Redis: OTP challenge cache; in-memory fallback if Redis unavailable.
- MinIO: S3-compatible artifact object storage.
- Infra definition:
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/infra/docker-compose.storage.yml`

### 3.4 AI Orchestration Layer

- Stage and chat execution route through project-scoped provider configuration.
- Supports:
  - OpenAI-compatible `chat/completions` SSE streaming
  - OpenAI `responses` SSE for codex models (`gpt-5.x-codex` pattern)
- Enforces execution/validation model separation.
- Includes JSON extraction and recovery logic for unstable model outputs.
- Key files:
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/src/lib/aiClient.ts`
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/src/lib/stageAI.ts`
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/src/lib/localPersistence.ts`

## 4. Data Model (Implemented)

### 4.1 Core Tables

- `users`
  - `id`, `email` (unique), `username`, `role`, `auth_mode`, `password_hash`, `created_at`
- `projects`
  - Core metadata + workflow columns:
  - `current_stage`, `completed`, `stages` (JSONB), `settings` (JSONB), `task_config` (JSONB), `stage_prompts` (JSONB), `prompt_history` (JSONB)
  - Source and artifacts context:
  - `codebase_source` (JSONB), `supporting_documents` (JSONB), `folder_structure` (JSONB), `custom_models` (JSONB), `modernized_files` (JSONB), `applied_template`
- `project_members`
  - `project_id`, `user_email`, `name`, `role`, `added_at` (unique project+email)
- `project_metrics`
  - `project_id`, `files_processed`, `lines_analyzed`, `lines_after_migration`, `tokens_used`
- `project_artifacts`
  - `project_id`, `object_key`, `bucket_name`, `content_type`, `size_bytes`, `created_at`

### 4.2 Frontend Persisted State

- Local storage:
  - Auth cache and OTP fallback challenges
  - Project store and stage drafts
  - LLM provider and per-stage model configs
  - Git sync logs

## 5. Workflow and Stage Design

The implemented stage sequence:

1. Setup
2. Intent Extraction
3. Behavior Lock-in
4. Business Capability Map
5. Modernization Approach
6. CoCreate
7. Parallel Run
8. Continuous Modernization

### 5.1 Stage Execution

- Stage requests build compact project context from:
  - project metadata
  - codebase source
  - recent supporting documents
  - stage-specific goal
- AI output streamed and token usage estimated into project metrics.
- Validation run per stage with confidence score + findings.
- Validation fallback exists for non-JSON responses.

### 5.2 Approval and Confidence Gating

- Approval gate tracks approve/reject/rerun/skip/prompt_edit/failure actions.
- Skip is shown only when stage was previously approved and is rerun.
- Auto-approve timer: 3 hours (blocked when confidence below threshold).
- CoCreate confidence minimum is enforced by project threshold and 80% floor.

## 6. Continuous Modernization (Stage 7) Design

### 6.1 IDE-like Experience

- Explorer, tabs, file create/edit/save/save-all, dirty tracking.
- Syntax-highlight overlay (light mode) with editable textarea.
- Stage draft persists chat history and Git settings.

### 6.2 Chat Assistant Modes

- Internal modes:
  - `agent` for actionable implementation requests
  - `copilot` for advisory requests
- Model list comes from project provider configuration only.
- Execution model changes auto-adjust validation model to keep them different.
- Lightweight context logic reduces token use for short acknowledgments.

### 6.3 GitHub Integration

- Dialog-based GitHub config and auth.
- Auth verification via `/user`.
- Pull:
  - git-tree API first
  - fallback to contents API for PAT restrictions (403 resource restrictions)
- Push:
  - blob/tree/commit/ref workflow
  - creates branch if needed
  - supports deletes by tree diff
- Logs sync status and failures to stage draft and audit.

## 7. Parallel Run (Stage 6) Design

- Two modes:
  - `local` executable comparison via runner endpoint
  - `ai` estimate-only comparison
- Local mode supports modern target source:
  - in-memory files
  - local path
  - gateway contract also supports git target
- Produces:
  - aligned scenario matrix
  - durations and delta
  - optional legacy and modern logs

Contract reference:

- `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/docs/parallel-runner-contract.md`

## 8. Authentication and Authorization

- Roles: `admin`, `sme`, `architect`, `developer`.
- Auth modes:
  - admin => `both` (password + OTP)
  - non-admin => `otp`
- API-backed auth when available, local fallback if API unavailable.
- Dashboard scoping:
  - admin sees all projects and platform metrics
  - non-admin sees only assigned project metrics

## 9. API Surface (Implemented)

Main routes:

- Health: `GET /api/health`
- Auth: password sign-in, OTP request/verify
- Users: list/invite/update/delete
- Projects: list/create/upsert-state/delete
- Members: add/remove
- Metrics: patch
- Storage: presign upload/download

Reference:

- `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/backend/README.md`

## 10. Deployment Topology (Current)

### 10.1 Local/Single-Node

- Frontend dev server on Vite
- Storage API on `:8787`
- Docker compose services:
  - Postgres `:5432`
  - Redis `:6379`
  - MinIO `:9000`/`:9001`

### 10.2 Cloud-Agnostic Direction (Documented)

- Provider-neutral mapping documented for AWS/Azure/GCP.
- Stable AI gateway contract and service decomposition guidance available in:
  - `/Users/abhisheksingh/Desktop/LegacyMod/legacy-bridge/docs/cloud-agnostic-migration.md`

## 11. Operational Behavior and Failure Handling

- Stage failures are logged into approval history with `failed` action.
- Failure notifications are emitted via notification store.
- Audit log page displays detailed failure comments.
- Sync/API failures are warning-throttled to reduce noise.

## 12. Security Notes (Current State)

- Password hashing currently uses SHA-256 (no salt/work factor) and should be upgraded to Argon2/bcrypt.
- API keys for LLM providers are stored in browser local storage today.
- OTP currently generated and returned with debug code outside production mode.
- No JWT/session backend; session is local store-based.

## 13. Scale Fit (Current Implementation)

Expected to support moderate usage (for example, tens of users and multiple projects) with PostgreSQL/Redis/MinIO backend. Practical limits will depend on:

- size of `modernized_files` JSON payloads stored per project
- frequency of full project state upserts
- browser local state size in long-running sessions

## 14. Known Gaps / Next Hardening Steps

1. Replace local-storage LLM secrets with secure server-side secret management.
2. Move OTP delivery to real channel (email/SMS) with rate limits and audit trails.
3. Add API auth tokens and server-side authorization checks per route.
4. Add proper password hashing (Argon2/bcrypt) and password policy.
5. Externalize stage execution and AI orchestration to backend jobs for reliability and traceability.
6. Add automated integration tests (current test coverage is minimal).
7. Add retention policy/versioning for large modernized file sets.
