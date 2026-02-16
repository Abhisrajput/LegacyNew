# Hyperscaler Mapping Reference

Use this reference when selecting deployment targets without changing stage contracts.

## Core Service Mapping

| Capability | AWS | Azure | GCP |
|---|---|---|---|
| Containers | ECS/Fargate, EKS | Container Apps, AKS | Cloud Run, GKE |
| Serverless | Lambda | Functions | Cloud Functions |
| PostgreSQL | RDS | Azure Database for PostgreSQL | Cloud SQL |
| Object Storage | S3 | Blob Storage | Cloud Storage |
| Messaging | SQS/SNS/EventBridge | Service Bus/Event Grid | Pub/Sub |
| Cache | ElastiCache | Azure Cache for Redis | Memorystore |
| Secrets | Secrets Manager | Key Vault | Secret Manager |
| Identity | Cognito | Entra ID | Identity Platform |

## AI Provider Notes

- OpenAI: direct API or route through centralized gateway.
- Anthropic: direct API or gateway translation layer.
- Azure OpenAI: deployment-based model naming; normalize in gateway.
- AWS Bedrock: model IDs differ by provider; normalize in gateway.
- Google Vertex AI: model naming and auth differ; normalize in gateway.

## Gateway Normalization Rules

Keep one external API contract for all providers:

- Endpoint: `/v1/chat/completions`
- Stream format: OpenAI-compatible SSE (`data:` events + `[DONE]`)
- Auth: standard `Authorization` header
- Metadata pass-through: `projectId`, `stageIndex`, `role`

This lets stage prompts and client code stay unchanged as model providers move.

## Deployment Selection Heuristics

Choose AWS if:
- You need tight integration with Bedrock, event-driven backend, or existing AWS footprint.

Choose Azure if:
- You are Microsoft-stack heavy and want Entra + Azure OpenAI first-party integration.

Choose GCP if:
- You prioritize Cloud Run simplicity, BigQuery workflows, and Vertex AI integrations.
