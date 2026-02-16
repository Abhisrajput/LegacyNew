# Cloud-Agnostic Migration Plan (AWS / Azure / GCP)

This guide shows how to move the app from a Supabase-first backend to a cloud-portable architecture while keeping stage workflows and LLM prompts stable.

## 1) Current Lock-In Points

- `src/integrations/supabase/client.ts`: frontend auth/session client is Supabase-specific.
- `src/store/useAuthStore.ts`: auth, profile, and roles come from Supabase Auth + tables.
- `src/components/settings/LLMProviderSettings.tsx`: provider config is stored in Supabase tables.
- `src/lib/aiClient.ts`: client currently defaults to Supabase edge function, but now supports `VITE_AI_GATEWAY_URL`.
- `supabase/functions/ai-modernize/index.ts`: LLM routing logic is tied to Supabase Edge Functions runtime.
- `supabase/migrations/*.sql`: schema and RLS are written for Supabase-managed Postgres/Auth.

## 2) Target Portable Architecture

Use stable interfaces and swap cloud-native implementations under them.

- Frontend: static hosting + CDN.
- API/BFF layer: one service for auth/session, project APIs, and LLM orchestration.
- Database: managed PostgreSQL.
- Auth: cloud identity provider + JWT verification in API layer.
- Object storage: cloud bucket for code uploads/artifacts.
- AI gateway: one OpenAI-compatible API contract for all model providers.
- Observability: logs, traces, metrics, and alerting.

## 3) Hyperscaler Mapping

| Capability | AWS | Azure | GCP |
|---|---|---|---|
| Static frontend | S3 + CloudFront | Blob Storage Static Website + Front Door | Cloud Storage + Cloud CDN |
| API runtime | ECS/Fargate or Lambda | Container Apps or Functions | Cloud Run or Cloud Functions |
| PostgreSQL | RDS PostgreSQL | Azure Database for PostgreSQL | Cloud SQL PostgreSQL |
| Auth/Identity | Cognito | Entra ID B2C / Entra External ID | Identity Platform / Firebase Auth |
| Object storage | S3 | Blob Storage | Cloud Storage |
| Secrets | Secrets Manager | Key Vault | Secret Manager |
| AI models | Bedrock or gateway | Azure OpenAI or gateway | Vertex AI or gateway |
| Observability | CloudWatch + X-Ray | Azure Monitor + App Insights | Cloud Logging + Cloud Trace |

## 4) Recommended Migration Sequence

### Phase 1: Decouple AI path first (lowest risk)

1. Keep Supabase for auth/data temporarily.
2. Set `VITE_AI_GATEWAY_URL` and route model calls to your own gateway.
3. Keep the request/response format OpenAI-compatible (`chat/completions` + SSE).
4. Reuse stage prompts from `skills/llm-modernization-stages/references/stages.md`.

### Phase 2: Extract data/auth API

1. Introduce your own API/BFF service (`/api/projects`, `/api/stages`, `/api/providers`).
2. Move DB schema to migration tooling of choice (Flyway, Liquibase, Prisma, Alembic, etc.).
3. Keep identical DTOs to reduce frontend changes.

### Phase 3: Replace Supabase auth dependency

1. Implement OIDC/OAuth2 login with chosen cloud IdP.
2. Map roles (`admin`, `sme`, `developer`, `architect`) into JWT claims.
3. Enforce authorization in API layer (same project membership semantics).

### Phase 4: Decommission Supabase services

1. Move stored artifacts to cloud object storage.
2. Replace edge-function triggers with API jobs/queues if needed.
3. Remove direct Supabase SDK usage from frontend stores/components.

## 5) AI Gateway Contract (Keep This Stable)

Request:
- POST `/v1/chat/completions`
- Headers: `Authorization`, `Content-Type: application/json`
- Body:
  - `model`
  - `messages`
  - `stream: true`
  - optional metadata: `projectId`, `stageIndex`, `role`

Response:
- SSE stream with OpenAI-style `data: { ...choices[0].delta.content... }`
- terminate with `data: [DONE]`

Keeping this contract stable lets you switch LLM backends without touching stage UI logic.

## 6) Immediate Next Refactors in This Repo

1. Add service interfaces for auth/projects/providers and move Supabase calls behind adapters.
2. Keep one `SupabaseAdapter` implementation while building cloud-specific adapters.
3. Move `supabase/functions/ai-modernize/index.ts` logic into a standalone API service.
4. Keep stage prompt logic and output contracts model-agnostic (see skill pack).
