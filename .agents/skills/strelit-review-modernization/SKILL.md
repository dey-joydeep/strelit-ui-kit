---
name: strelit-review-modernization
description: Review a Strelit UI Kit modernization diff for correctness, API stability, documentation, tests, and build impact.
---

# Review Strelit Modernization

Use this workflow when the contributor explicitly requests a modernization
review.

Read the applicable `AGENTS.md` and inspect the diff and affected callers. Use
the requested paths or commit range. If the request leaves the review boundary
unclear, ask which changes to review.

Check correctness, supported API and migration behavior, documentation,
regression coverage, and build and demo impact. Apply the repository review
rubric when the task requires it. Review without editing files.

Report the highest-risk findings first with file references, expected behavior,
and the smallest viable correction. Identify missing tests and documentation
updates, and state which verification commands ran and which remain pending.
