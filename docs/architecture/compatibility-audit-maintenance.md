# Compatibility Audit Maintenance

`scripts/audit-compatibility.js` keeps the modernization decisions reproducible. It compares Strelit's public API and tests with immutable Golden Layout v2.6.0 source at commit `f442a2d` and records v1 feature dispositions.

The audit is a disposition ledger, not a permanent parity requirement. Its role
depends on the active phase in the
[product evolution policy](./product-evolution-policy.md). A baseline item may
be preserved, replaced, migrated, diagnosed, or intentionally removed with an
explicit rationale. During the current Bridge phase, the audit remains part of
normal high-risk verification.

For Strelit UI Kit 2.0, the Strelit 1.x consumer disposition for popout
closability and browser-window closure is recorded in the
[1.x to 2.0 migration guide](../migration/strelit-1-to-2.md#major-release-review).
The Golden Layout inventories continue to map the existing API symbols.

The 2.x stylesheet disposition is **preserve with deprecation** for the
published Less and SCSS paths and **preserve** for the compiled base and five
themes. The [stylesheet migration guide](../migration/stylesheet-imports.md)
records the CSS replacements and manual conversions. Unknown stylesheet
subpaths receive a manual-review diagnostic. The future removal review is
tracked in [issue #76](https://github.com/dey-joydeep/strelit-ui-kit/issues/76).

## Inputs And Outputs

The audit expects sibling source repositories described in `docs/architecture/v1-v2-compatibility-modernization-audit.md`. It reads source and API Extractor data from those baselines and writes the generated JSON inventories under `docs/architecture/generated/`.

The inventories are reviewed artifacts, not runtime inputs:

- `v2-api-disposition.json` maps every baseline declaration to a current API, migration rule, diagnostic, or intentional removal.
- `v2-test-disposition.json` records how every baseline test behavior is preserved, consolidated, replaced, or rejected.
- `v1-api-disposition.json` records selected v1-only features and their long-term product decision.

## Modes

- `npm run audit:compatibility` validates the committed snapshots and their source provenance.
- `npm run audit:compatibility:check` regenerates in memory and fails when tracked output is stale.
- `npm run audit:compatibility:refresh` rewrites snapshots after an intentional mapping change.

Never refresh snapshots merely to make verification pass. Inspect the diff and update mapping logic or the written audit rationale in the same change. A missing current target must receive an explicit migration or product disposition; it must not disappear from the inventory.

An approved phase transition may change where this audit runs or which
dispositions are acceptable. That transition must update the policy,
verification pipeline, support windows, and migration ownership together; an
elapsed review date does not change audit behavior automatically.

When changing public API, baseline mappings, migration rules, or test coverage, run all three modes in order, review the generated diff, then run `npm run verify:ordered`.
