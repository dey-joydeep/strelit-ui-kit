---
name: strelit-plan-modernization
description: Plan a scoped modernization change in Strelit UI Kit and identify the files, compatibility risks, and verification it needs.
---

# Plan Strelit Modernization

Use this workflow when the contributor explicitly requests a modernization plan.

Read the applicable `AGENTS.md` and the active phase in
`docs/architecture/product-evolution-policy.md`. Use the modernization goal
supplied with the request. If the goal is missing, ask what to plan.

Inspect the relevant source, tests, docs, and build paths. Identify the smallest
coherent change that preserves the supported Strelit contract and the existing
test, lint, build, and demo workflows. Return a plan without implementing it.

Include current behavior with file references, affected areas, compatibility and
migration risks, implementation order, verification commands, and any decisions
that still need input.
