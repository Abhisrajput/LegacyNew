---
name: llm-modernization-stages
description: Run an 8-stage legacy modernization workflow with model-agnostic prompts, strict output contracts, and cloud-portable guidance. Use when planning, executing, or validating modernization work across any LLM provider (OpenAI, Anthropic, Gemini, Azure OpenAI, Bedrock, Ollama, or proxies).
---

# LLM Modernization Stages

## Overview

Use a consistent stage workflow independent of model vendor. Keep prompts portable and keep outputs structured so they can be validated and compared across providers.

## Execute Workflow

1. Select the active modernization stage (0-7).
2. Load the matching stage section from `references/stages.md`.
3. Inject project context, source artifacts, and constraints into that template.
4. Require the stage output contract exactly as defined in the reference.
5. Run a validation pass with a second model (or same model with stricter temperature).
6. Record unresolved assumptions before advancing to the next stage.

## Enforce Model-Agnostic Rules

- Avoid provider-specific syntax in prompts.
- Avoid model-specific tool APIs unless guarded by fallback text instructions.
- Require deterministic sections in every response (summary, assumptions, artifacts, risks, next actions).
- Require explicit traceability between source artifacts and generated outputs.

## Use Cloud Guidance

When deployment target matters, load `references/hyperscalers.md` and map each workload capability to AWS, Azure, or GCP equivalents without changing stage contracts.

## Resources

- `references/stages.md`: Stage-by-stage prompt templates, output contracts, and quality gates.
- `references/hyperscalers.md`: Cloud capability mapping and deployment choices for AWS/Azure/GCP.
