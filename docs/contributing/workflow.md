# Contributor Workflow

This repository uses a contract-driven contributor workflow for non-trivial
tasks. The same quality gates apply to human- and AI-authored changes.

## Default Flow

1. Read `AGENTS.md`
2. Read the active phase in the
   [product evolution policy](../architecture/product-evolution-policy.md) and
   current planning or migration documents
3. Inspect the relevant code, tests, docs, and build surfaces
4. State the behavioral contract, invariants, risk, and failure classes
5. Produce a short implementation plan for non-trivial work
6. Add regression or acceptance evidence before the implementation when practical
7. Implement in the smallest safe slice
8. Perform an adversarial self-review of the complete diff
9. For high-risk work, obtain an independent review using the
   [AI change quality rubric](./ai-change-quality-rubric.md)
10. Resolve review findings, update docs, and run risk-appropriate verification

For a high-risk pull request, finish that flow with the model-independent
handoff command after the candidate and its exact-head review evidence are
committed:

```bash
npm run review:finalize -- --pr <number>
```

This command runs the definitive local gate, records an exact-head receipt,
pushes that same commit, confirms that the pull request head and base match the
receipt, and only then posts an exact-head `@codex review`. A tracked pre-push
hook rejects a high-risk current commit push when its receipt is missing or
stale, including explicit `HEAD` and SHA refspecs. `npm install` integrates that
hook with Git's default hook directory without disabling existing hooks, and
refuses to replace a pre-existing custom hook path.

Use `npm run review:prepare` when only the local gate and receipt are needed,
and `npm run review:request -- --pr <number>` when the verified commit is already
on GitHub. A new commit or working-tree change invalidates the receipt. These
commands do not replace independent review, the external current-head review
signal, finding disposition, or the maintainer's merge decision.

Review requests are idempotent for a pull request, exact head, and reviewed
base. A retry therefore does not create another comment after an ambiguous
client failure. To intentionally reopen review for the same boundary, run
`npm run review:request -- --pr <number> --reopen`.

The independent reviewer must be a human or separate agent context that did not
implement the change. If that reviewer is unavailable, high-risk work remains
incomplete. A high-risk pull request additionally requires a current-head
external review signal: either formal approval by the declared reviewer or a
completed Codex review reporting no major issues. Repository branch rules may
require formal approval separately. Updating the head invalidates either signal.

Use a finding-closure pass to verify specific fixes, then use a fresh reviewer
context for final discovery over the whole PR from merge base through current
head. A review of only the latest patch cannot satisfy the high-risk gate. Record
`Review scope: Whole PR` and `Review pass: Fresh discovery` in the PR review
evidence.

## Main Branch Enforcement

After the governance workflow is merged and its checks pass on a test pull
request, configure `main` to require `pr-metadata` and the stable `ci-required`
check. Remove obsolete version-specific CI check names. For a repository with
no distinct GitHub approver, set the required approving-review count to zero
and disable required code-owner reviews while retaining the independent local
review and current-head external review gates above. Enforce branch protection
for administrators so a failed required check cannot be bypassed during a
routine merge. Repository settings are a separate deployment step; editing
this file does not change them.

## Shared Setup In A Worktree

`AGENTS.md`, the skills under `.agents/skills/`, the Git hook, and the
verification commands are shared repository files. Use any AI client or follow
the workflow manually. The same review and verification requirements apply.

Create a scoped worktree from the commit or branch that contains the shared
setup. For a task based on the latest `main`:

```powershell
git fetch origin main
git worktree add -b my-task ../strelit-my-task origin/main
Set-Location ../strelit-my-task
```

Git checks out the committed guidance and tooling in the new worktree. Open
your AI client there and use its skill discovery when available. Otherwise,
point it to `AGENTS.md` and the relevant `SKILL.md` in that checkout. For
example, request `strelit-plan-modernization` with a task goal or
`strelit-review-modernization` with a diff or commit range. Each client can use
the same files in place.

Keep personal models, permissions, and custom roles in your client's
user-level configuration if you want them in every worktree. Repo-local
`.codex/` is ignored, and Git leaves those files in the worktree where they were
created. Use Git's local exclude file for other personal paths.

On Windows, a worktree with the same dependency lockfile can use a local
`node_modules` junction when the primary checkout's installation matches that
lockfile. Run dependency installs in the primary checkout while sharing the
installation. Use a separate installation for a task that changes its
dependency manifest or lockfile. Run verification from the task worktree.

## Preferred Validation Set

During iteration, run the narrowest relevant checks. Before handoff, run:

```bash
npm run verify:pr
```

This classifies the changed files and runs the checks required by `AGENTS.md`.
Verification complements independent semantic review; it does not replace it.

Add when relevant:

```bash
npm run apitest:build
npm run apitest:smoke
npm run doc
npm run bench
```

Oxlint validates JSDoc access and tag syntax. Every new or changed public API must also have a meaningful summary and document observable errors or limits. The required lint command runs TypeDoc's strict public-documentation audit after Oxlint. It can also be run independently with:

```bash
npm run lint:docs
```

The TypeDoc configuration excludes only setter reflections whose contracts are documented on their getters, as required by API Extractor. It does not exempt undocumented public declarations.

Maintainer-facing Node scripts are not part of the generated public API, but their processing stages, safety invariants, extension points, and release checks must be documented. See the [migration tool](../migration/migration-tool-maintenance.md), [compatibility audit](../architecture/compatibility-audit-maintenance.md), and [verification pipeline](./verification-pipeline.md) maintenance guides.

## Priority Questions For This Repo

When planning or reviewing, ask:

1. Does this preserve or intentionally transition the supported Strelit
   contract for the active product-evolution phase?
2. Does it preserve the current modern stack?
3. Does it keep API/documentation/build outputs coherent?
4. Is the diff narrow enough to validate confidently?

## Current Main Tracks

1. Namespace-to-module modernization
2. Typing/API quality improvements
3. Docs/TSDoc cleanup
4. Rebrand cleanup in safe repo-facing surfaces
5. Review of remaining jQuery-era compatibility seams

Golden Layout inventories inform migration and disposition work; they do not
permanently constrain Strelit's architecture. A repository-wide phase change
must update the product evolution policy explicitly and cannot occur merely
because its review date has arrived.
