# Legacy Modernization Co-Pilot

AI-driven legacy system modernization platform with configurable LLM providers and a stage-based workflow.

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS, shadcn/ui
- Runtime state: Zustand, TanStack React Query
- Persistence: Browser local storage with optional shared persistence via Platform API
- Optional self-hosted storage stack: PostgreSQL + Redis + MinIO + Storage API
- AI routing: Any OpenAI-compatible gateway endpoint

## Run Locally

### Prerequisites

- Node.js v18+

### Install and Start

```bash
npm install
npm run dev
```

App URL (default): `http://127.0.0.1:5173`

## Open-Source Storage Stack (Implemented)

This repo now includes a self-hosted storage/API layer:

- PostgreSQL (system of record)
- Redis (OTP/session cache)
- MinIO (artifact object storage)
- Storage API (`backend/`) exposing auth, users, projects, members, metrics, and presigned object URLs

Frontend behavior:

- `useAuthStore` and `useProjectStore` now sync against the Platform API when reachable.
- If API is not reachable, the app gracefully falls back to browser-local persistence.

### Start Infrastructure + API

```bash
npm run infra:up
```

Services:

- Storage API: `http://localhost:8787`
- PostgreSQL: `localhost:5432`
- Redis: `localhost:6379`
- MinIO S3 API: `http://localhost:9000`
- MinIO Console: `http://localhost:9001`

### Run API Outside Docker (optional)

```bash
cd backend
npm install
npm run dev
```

Equivalent from repo root:

```bash
npm run api:install
npm run api:dev
```

Copy `backend/.env.example` to `backend/.env` if you need custom ports/credentials.

### Stop Infrastructure

```bash
npm run infra:down
```

### Environment

Create `.env.local`:

```env
VITE_AI_GATEWAY_URL=https://your-gateway.example.com/v1/chat/completions
VITE_AI_GATEWAY_API_KEY=<optional-key>
VITE_AI_GATEWAY_AUTH_SCHEME=Bearer
VITE_PLATFORM_API_URL=http://localhost:8787
VITE_PARALLEL_RUNNER_URL=http://127.0.0.1:8089
```

If your gateway does not require auth, leave `VITE_AI_GATEWAY_API_KEY` empty.

For executable Stage 6 local parallel validation, expose a runner endpoint at
`{VITE_PARALLEL_RUNNER_URL}/parallel-run` that accepts legacy/modern paths and test commands, then returns aligned legacy/modern test results plus assessment.

For Stage 7 GitHub sync, provide a GitHub Personal Access Token (`repo` scope). Stage 7 can pull from and push to a GitHub repository directly via GitHub REST APIs.

## LLM Providers

The app accepts any OpenAI-compatible endpoint and supports per-stage model selection.

- Provider configs are project-scoped
- Stored locally in browser storage
- Stages can use different models/providers for primary and validation roles
- Setup stage supports optional supporting-document upload; uploaded text is injected into stage prompts
- GPT-5 Codex models (`gpt-5-codex`, `gpt-5.1-codex`) are auto-routed to the OpenAI Responses API for chat/stage execution

## Project Structure

```text
src/
  components/
  data/
  hooks/
  lib/
  pages/
  store/
  types/
docs/
  cloud-agnostic-migration.md
skills/
  llm-modernization-stages/
```

## Cloud-Agnostic Deployment

Use `docs/cloud-agnostic-migration.md` for deployment mapping across AWS, Azure, and GCP and to keep one stable AI gateway contract.
