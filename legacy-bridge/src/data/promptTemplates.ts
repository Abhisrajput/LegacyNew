import { STAGE_NAMES } from '@/types/project';

export interface PromptTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  prompts: Record<number, string>;
}

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: 'lean-modernization-multi-project',
    name: 'Lean Multi-Project Migration',
    description: 'Low-token, low-iteration prompts optimized for repeatable legacy modernization programs.',
    category: 'Foundation',
    prompts: {
      0: 'Setup baseline for migration portfolio. Output only: Scope, Non-Goals, Critical Dependencies, Risks+Mitigations, Stage Exit Criteria.',
      1: 'Extract migration intent from legacy code/docs. Output only: Outcomes, Workflows, Rules, Data Contracts, Integrations, Open Assumptions (with confidence).',
      2: 'Lock current behavior before change. Output only: 8-12 BDD scenarios (happy/edge/failure), acceptance criteria, regression checklist.',
      3: 'Map business capabilities to legacy modules. Output only: capability table {owner, modules, dependencies, migration wave, risk score}.',
      4: 'Recommend modernization strategy. Compare 2 options max, then select 1. Output only: decision table, target architecture, anti-corruption plan, phased rollout, rollback gates.',
      5: 'Generate migration implementation aligned to Stage-4 target stack. Output only: modernized file plan with runnable code slices, service/API contracts, data migration changes, test updates, CI/CD updates, and traceability to stage-1.',
      6: 'Run legacy vs modern parallel validation using identical scenarios. Output only: scenario matrix (legacy result vs modern result), defect list, SLA delta, data consistency status, cutover verdict, rollback triggers.',
      7: 'Create continuous modernization operating plan. Output only: 90-day backlog, KPI targets, ownership, automation candidates, governance cadence.',
    },
  },
  {
    id: 'python-spa-modernization',
    name: 'Python + SPA Modernization',
    description: 'Optimized for Flask/Django + Vue/React style apps and similar API + frontend legacy stacks.',
    category: 'Web Apps',
    prompts: {
      0: 'Baseline Python+SPA migration. Output only: current runtime/dependency map, API/frontend boundaries, hosting constraints, migration risks, stage exits.',
      1: 'Extract intent from API routes + frontend flows. Output only: user journeys, API contracts, auth/session rules, data entities, open assumptions.',
      2: 'Lock behavior with API/UI regression scenarios. Output only: priority BDD tests, edge cases, and compatibility checks for existing clients.',
      3: 'Map capabilities by domain and UI module. Output only: capability matrix {owner, backend modules, frontend modules, dependencies, wave}.',
      4: 'Recommend target architecture (max 2 options). Output only: target stack decision, API modernization plan, frontend upgrade plan, deployment plan, rollback plan.',
      5: 'Generate implementation aligned to approved target stack. Output only: backend refactor slices, frontend refactor slices, contract changes, migration scripts, executable tests, CI/CD/security updates.',
      6: 'Validate legacy vs modern app behavior with the same scenarios. Output only: API diff matrix, UI behavior diff matrix, performance delta, data integrity status, go/no-go with rollback triggers.',
      7: 'Define continuous improvement loop. Output only: reliability backlog, performance backlog, security backlog, cost optimization backlog, KPIs.',
    },
  },
  {
    id: 'model-agnostic-baseline',
    name: 'Model-Agnostic Baseline',
    description: 'Provider-neutral stage prompts that work across OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI, and compatible gateways.',
    category: 'Foundation',
    prompts: {
      0: 'Perform setup for a legacy-to-modern migration program. Produce: (1) modernization scope and non-goals, (2) source inventory and external dependencies, (3) current platform constraints, (4) migration risks with mitigations, (5) required SME/architect sign-offs, and (6) entry/exit criteria for all downstream stages.',
      1: 'Extract migration intent from legacy code + documents. Produce a migration-ready requirements document with business outcomes, critical workflows, domain entities, integrations, data contracts, compliance constraints, and unresolved assumptions with confidence level per assumption.',
      2: 'Create behavior lock-in assets before refactor. Produce executable-style BDD scenarios (happy path, edge path, failure path), acceptance criteria, and a regression matrix that protects current business behavior during modernization.',
      3: 'Build a business capability map for migration planning. For each capability provide ownership, dependent legacy modules, upstream/downstream integrations, modernization wave (now/next/later), and risk/value score used for sequencing.',
      4: 'Define the target modernization approach. Compare at least two options (for example strangler, replatform, re-architect, event-driven), then recommend one with trade-off table, anti-corruption strategy, target-state architecture, data migration strategy, and phased rollout plan including rollback gates.',
      5: 'Generate co-creation implementation outputs aligned to approved approach and target stack. Include complete modernized artifacts (code/tests/config), service boundaries, API/interface contracts, schema/data migration scripts, CI/CD updates, observability baseline, and traceability to stage-1 requirements.',
      6: 'Run parallel-run validation between legacy and modernized behavior using identical scenarios. Produce executable-style side-by-side matrix, defect classification, SLA/performance comparison, data consistency checks, cutover readiness verdict, and explicit rollback triggers.',
      7: 'Create a continuous modernization operating plan. Include KPI targets, technical debt backlog, cloud/cost optimization opportunities, security hardening tasks, ownership model, governance cadence, and next-quarter modernization roadmap.',
    },
  },
  {
    id: 'microservices',
    name: 'Microservices Decomposition',
    description: 'Break monolithic legacy systems into independently deployable microservices with clear domain boundaries.',
    category: 'Architecture',
    prompts: {
      0: 'Analyze the legacy codebase for domain boundaries, shared state, and coupling points suitable for microservices decomposition.',
      1: 'Extract business intents focusing on bounded contexts. Identify domain aggregates, commands, and queries that map to independent services.',
      2: 'Define BDD scenarios that validate each microservice boundary independently. Include inter-service communication contracts.',
      3: 'Map business capabilities to individual microservices. Identify shared libraries, data ownership, and service dependencies.',
      4: 'Design a microservices architecture with API gateway, service mesh, independent databases per service, and event-driven communication between services.',
      5: 'Generate microservice code with clear separation: each service gets its own repository structure, API contracts (OpenAPI), and database migrations.',
      6: 'Run parallel tests comparing monolith responses vs. microservice orchestration responses. Validate data consistency across services.',
      7: 'Iteratively refine each microservice: optimize inter-service communication, add circuit breakers, improve error handling, and tune performance.',
    },
  },
  {
    id: 'api-first',
    name: 'API-First Modernization',
    description: 'Transform legacy systems into API-driven architectures with OpenAPI specs and contract-first development.',
    category: 'Architecture',
    prompts: {
      0: 'Catalog all existing interfaces, endpoints, and integration points. Identify undocumented APIs and internal service calls.',
      1: 'Extract intents as API operations. Map legacy functions to RESTful resources with proper HTTP methods and status codes.',
      2: 'Write BDD scenarios as API contract tests. Each scenario should validate request/response schemas, error handling, and edge cases.',
      3: 'Map business capabilities to API domains. Design resource hierarchy, versioning strategy, and authentication scopes.',
      4: 'Generate OpenAPI 3.1 specifications for all APIs. Design rate limiting, pagination, caching headers, and HATEOAS links.',
      5: 'Generate API implementation with controllers, DTOs, validation middleware, and auto-generated SDK clients from OpenAPI specs.',
      6: 'Compare legacy endpoint responses with new API responses. Validate backward compatibility and response time SLAs.',
      7: 'Continuously refine API contracts, add missing endpoints, improve error responses, and optimize query performance.',
    },
  },
  {
    id: 'event-driven',
    name: 'Event-Driven Architecture',
    description: 'Modernize to an event-driven system with message queues, event sourcing, and CQRS patterns.',
    category: 'Architecture',
    prompts: {
      0: 'Identify synchronous operations that should become asynchronous events. Map data flows and side effects in the legacy system.',
      1: 'Extract intents as domain events. Identify commands that produce events and queries that consume projections.',
      2: 'Write BDD scenarios for event flows: command → event → projection. Include eventual consistency and failure recovery scenarios.',
      3: 'Map capabilities to event streams. Design event schemas, topic partitioning, and consumer group strategies.',
      4: 'Design CQRS with separate read/write models, event store, message broker topology (Kafka/RabbitMQ), and saga orchestration for distributed transactions.',
      5: 'Generate event producers, consumers, projectors, and saga handlers. Include dead-letter queues and retry policies.',
      6: 'Validate event ordering, at-least-once delivery guarantees, and projection consistency against legacy system state.',
      7: 'Refine event schemas, add missing event handlers, optimize projection performance, and improve saga error recovery.',
    },
  },
  {
    id: 'cloud-native',
    name: 'Cloud-Native Migration',
    description: 'Lift-and-shift with re-architecture for cloud-native services (containers, serverless, managed services).',
    category: 'Infrastructure',
    prompts: {
      0: 'Assess cloud readiness: identify stateful components, file system dependencies, environment-specific configs, and licensing constraints.',
      1: 'Extract intents with cloud service mapping. Identify candidates for serverless functions, managed databases, and object storage.',
      2: 'Write BDD scenarios covering auto-scaling behavior, failover, cold starts, and multi-region deployment scenarios.',
      3: 'Map capabilities to cloud services (e.g., Lambda, ECS, RDS, S3). Identify cost optimization opportunities.',
      4: 'Design cloud-native architecture with IaC (Terraform/CDK), CI/CD pipelines, observability stack, and disaster recovery strategy.',
      5: 'Generate Dockerfiles, Kubernetes manifests or serverless configs, IaC templates, and cloud-specific service integrations.',
      6: 'Compare performance, cost, and reliability metrics between on-premise legacy and cloud-native deployment.',
      7: 'Continuously optimize cloud resources, tune auto-scaling policies, improve cold start times, and refine cost allocation.',
    },
  },
  {
    id: 'strangler-fig',
    name: 'Strangler Fig Pattern',
    description: 'Incrementally replace legacy components while keeping the system running, using facade routing.',
    category: 'Strategy',
    prompts: {
      0: 'Map all entry points and user journeys. Identify components that can be replaced independently without breaking the monolith.',
      1: 'Extract intents grouped by replaceability priority. Rank by business value, risk, and dependency count.',
      2: 'Write BDD scenarios that work against both legacy and new implementations. Include facade routing validation.',
      3: 'Map capabilities into migration waves. Design the facade/proxy layer that routes between old and new implementations.',
      4: 'Design strangler fig architecture with routing proxy, feature flags for gradual cutover, and rollback strategy per component.',
      5: 'Generate new component implementations behind the facade. Include feature flag integration and A/B routing logic.',
      6: 'Run shadow traffic through both implementations. Compare responses and gradually shift traffic percentage to new components.',
      7: 'Iteratively migrate remaining components, adjust routing weights, and decommission legacy endpoints as confidence grows.',
    },
  },
  {
    id: 'ddd-refactor',
    name: 'Domain-Driven Design Refactor',
    description: 'Restructure legacy code around domain models using DDD tactical patterns (aggregates, entities, value objects).',
    category: 'Design',
    prompts: {
      0: 'Identify domain concepts buried in the codebase. Look for anemic models, transaction scripts, and God classes.',
      1: 'Extract domain intents using ubiquitous language. Map to aggregates, entities, value objects, and domain services.',
      2: 'Write BDD scenarios using domain language. Each scenario should validate aggregate invariants and domain rules.',
      3: 'Define bounded contexts, context maps, and anti-corruption layers. Identify shared kernel and customer-supplier relationships.',
      4: 'Design hexagonal architecture with domain layer, application services, ports & adapters, and infrastructure layer.',
      5: 'Generate rich domain models with encapsulated behavior, repository interfaces, and application service orchestration.',
      6: 'Validate domain model correctness against legacy business rules. Compare edge case handling and invariant enforcement.',
      7: 'Refine domain models, extract missing value objects, improve aggregate boundaries, and add domain event publishing.',
    },
  },
];

export const TEMPLATE_CATEGORIES = [...new Set(PROMPT_TEMPLATES.map((t) => t.category))];
