# Stage Playbook (Model-Agnostic)

## Table of Contents

1. Stage 0: Setup
2. Stage 1: Intent Extraction
3. Stage 2: Behavior Lock-in
4. Stage 3: Business Capability Map
5. Stage 4: Modernization Approach
6. Stage 5: CoCreate
7. Stage 6: Parallel Run
8. Stage 7: Continuous Modernization
9. Global Output Contract

## Stage 0: Setup

Goal:
- Define scope, stakeholders, constraints, and source inventory.

Prompt template:
```text
You are a modernization planner.
Given <project_context>, <repository_tree>, and <constraints>, produce a setup baseline.

Include:
1) scope in/out
2) stakeholder matrix
3) dependency inventory
4) risk register
5) stage entry criteria
```

Quality gate:
- All critical systems and data stores identified.
- Scope exclusions explicitly stated.

## Stage 1: Intent Extraction

Goal:
- Recover business intent from legacy code and documents.

Prompt template:
```text
You are a business-intent extractor.
Given <legacy_code>, <docs>, <tickets>, infer business goals, user journeys, and rules.

Return:
1) business objectives
2) key workflows
3) domain entities
4) unresolved assumptions with confidence score
```

Quality gate:
- Every inferred rule links back to at least one source artifact.

## Stage 2: Behavior Lock-in

Goal:
- Freeze current behavior in executable/traceable specs before major refactors.

Prompt template:
```text
You are a behavior-spec author.
Given <current_endpoints>, <sample_inputs_outputs>, and <known_edge_cases>, produce lock-in tests.

Generate:
1) acceptance criteria
2) BDD scenarios
3) regression test matrix
4) observability assertions
```

Quality gate:
- Each critical workflow has baseline pass/fail criteria and edge-case coverage.

## Stage 3: Business Capability Map

Goal:
- Map features and code areas to capabilities and ownership boundaries.

Prompt template:
```text
You are a capability mapper.
Given <modules>, <teams>, and <service_dependencies>, create a capability map.

Include:
1) capability hierarchy
2) ownership model
3) dependency graph
4) modernization priority scoring
```

Quality gate:
- Capabilities are actionable and tied to teams/services.

## Stage 4: Modernization Approach

Goal:
- Select migration strategy with tradeoffs and architecture target.

Prompt template:
```text
You are a modernization architect.
Given <capability_map>, <nfrs>, <budget_timeline>, compare strategies:
- strangler
- replatform
- re-architect
- event-driven decomposition

Provide:
1) recommended strategy
2) tradeoff matrix
3) target architecture
4) phased roadmap with rollback points
```

Quality gate:
- Decision includes risk, cost, timeline, and rollback path.

## Stage 5: CoCreate

Goal:
- Generate implementation artifacts with traceability.

Prompt template:
```text
You are a senior implementation engineer.
Given <selected_strategy>, <target_architecture>, and <behavior_lockin_specs>, generate implementation deliverables.

Produce:
1) service/module skeletons
2) API contracts
3) data migration plan
4) CI/CD updates
5) test updates mapped to lock-in specs
```

Quality gate:
- Generated artifacts map back to Stage 2 behavior specs and Stage 4 architecture decisions.

## Stage 6: Parallel Run

Goal:
- Verify legacy and modernized systems in parallel before cutover.

Prompt template:
```text
You are a release validation lead.
Given <legacy_results>, <modern_results>, and <sla_targets>, produce a parallel-run report.

Include:
1) diff summary
2) SLA comparison
3) incident list
4) cutover readiness decision
5) rollback triggers
```

Quality gate:
- No critical mismatches without mitigation.
- Cutover recommendation is evidence-based.

## Stage 7: Continuous Modernization

Goal:
- Operationalize ongoing improvements after launch.

Prompt template:
```text
You are a modernization operations lead.
Given <production_metrics>, <incident_trends>, and <tech_debt_backlog>, define continuous modernization actions.

Provide:
1) next-quarter roadmap
2) automation opportunities
3) quality/cost/performance targets
4) governance cadence and ownership
```

Quality gate:
- Roadmap includes measurable KPIs and accountable owners.

## Global Output Contract

Require every stage output to follow this structure:

1. Summary
2. Inputs Used
3. Assumptions and Confidence
4. Artifacts Produced
5. Risks and Mitigations
6. Validation Checklist
7. Next Actions

Rules:
- Keep assumptions explicit.
- Tag unknowns as `OPEN_QUESTION`.
- Use numbered lists for executable actions.
- Include traceability references to source artifacts.
