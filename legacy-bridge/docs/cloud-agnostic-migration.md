# Cloud-Agnostic Deployment Blueprint (AWS / Azure / GCP)

Use stable interfaces so workloads can move across hyperscalers without prompt or UI rewrites.

## Target Architecture

- Static frontend on CDN/object storage
- API/BFF layer for auth, projects, and orchestration
- Managed PostgreSQL for durable app data
- Object storage for artifacts and code snapshots
- One AI gateway contract (`/v1/chat/completions`) for all model providers
- Centralized observability (logs, traces, metrics, alerts)

## Capability Mapping

| Capability | AWS | Azure | GCP |
|---|---|---|---|
| Static frontend | S3 + CloudFront | Blob + Front Door | Cloud Storage + Cloud CDN |
| API runtime | ECS/Fargate or Lambda | Container Apps or Functions | Cloud Run or Cloud Functions |
| PostgreSQL | RDS PostgreSQL | Azure Database for PostgreSQL | Cloud SQL PostgreSQL |
| Identity | Cognito | Entra External ID | Identity Platform |
| Object storage | S3 | Blob Storage | Cloud Storage |
| Messaging | SQS/SNS/EventBridge | Service Bus/Event Grid | Pub/Sub |
| Secrets | Secrets Manager | Key Vault | Secret Manager |
| LLM runtime | Bedrock or gateway | Azure OpenAI or gateway | Vertex AI or gateway |

## AI Gateway Contract (Keep Stable)

Request:
- POST `/v1/chat/completions`
- Headers: `Authorization` (optional), `Content-Type: application/json`
- Body: `model`, `messages`, `stream: true`, optional `projectId`, `stageIndex`, `role`

Response:
- OpenAI-style SSE stream
- chunk payload in `data:` lines
- termination event `data: [DONE]`

## Rollout Sequence

1. Stabilize interfaces (`auth`, `projects`, `llm provider config`, `git sync log`) in one API contract.
2. Keep stage prompts and output contracts provider-neutral.
3. Deploy runtime stack on one cloud, then mirror on a second cloud for portability testing.
4. Add IaC modules (`infra/aws`, `infra/azure`, `infra/gcp`) once API and data contracts are fixed.
