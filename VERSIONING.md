# Versioning Policy

Strelit UI Kit uses its own product version line. **Golden Layout v2** names
the upstream product series from which Strelit was derived.

## First stable release

`1.0.0` was the first stable Strelit release. Its supported API,
configuration, styling, packaging, and migration boundary are recorded in
[the 1.0 contract](./docs/architecture/stable-contract-1.0.md).

## Release policy

- `0.x`
  - Used while APIs, configuration contracts, CSS class namespaces, and compatibility layers are still being modernized.
  - Breaking changes are allowed when they are intentional and documented.
- `1.0.0`
  - Establishes the first stable Strelit public API and styling/config contract.
- `1.x+`
  - Follow semantic versioning.
  - Major: breaking API, config, CSS namespace, or behavior changes.
  - Minor: backward-compatible features and additive API changes.
  - Patch: backward-compatible fixes only.

## Practical guidance

- Keep `package.json` on a Strelit-native version number.
- Include the product name when referring to Strelit UI Kit 2.0.0 or Golden Layout v2.
- Document intentional breaking changes and migrations in the [changelog](./CHANGELOG.md), release notes, and migration guide.

## Publishing a stable release

Prepare a PR that updates the version in `package.json`, `package-lock.json`,
and `jsr.json`, and adds a matching `## X.Y.Z` section to the changelog. Merge
the reviewed PR and record the full SHA on `main`. Run any maintainer release
checks that need local infrastructure, including Sonar when required, on that SHA.

### One-time publisher setup

- Create the GitHub Actions environment `npm-staging` and restrict deployment
  to the `main` branch.
- In the npm settings for `strelit-ui-kit`, add a GitHub Actions trusted publisher
  for `dey-joydeep/strelit-ui-kit`, workflow `release.yml`, and environment
  `npm-staging`. Leave direct publishing and dist-tag writes disabled for this
  publisher. [npm trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/)
- Link `@strelit/core` to `dey-joydeep/strelit-ui-kit` in the JSR package settings.
  [JSR publishing documentation](https://jsr.io/docs/publishing-packages/#publishing-from-github-actions)

### Release and recovery

1. In GitHub Actions, run **Kit release** on `main` in **verify** mode with the
   version and full SHA. Review the checks and download the `kit-release`
   artifact if needed. This mode checks packaging without staging or publishing.
2. Run **Kit release** on `main` in **stage** mode with the same inputs. It
   rebuilds and checks the frozen commit, saves the npm tarball, dist ZIP,
   checksums, and release notes, then stages that run's tarball on npm. Review
   the stage and approve it on npmjs.com using your account's 2FA. Complete
   or reject an outstanding npm stage before starting another release.
3. If the JSR job stopped while waiting for npm, select **Re-run failed jobs**
   in the same stage run once npm is public. The remaining jobs check that the
   public npm tarball matches the artifact byte for byte, publish the source
   to JSR, then tag the frozen SHA and publish the GitHub release with checksummed
   assets. This works even if `main` moved after the original dispatch.
4. For a GitHub job failure, rerun failed jobs in that original run. Its artifact
   is retained for 30 days. The job reuses the matching tag and any verified
   assets and uploads missing assets to a draft. A conflicting tag or asset
   stops the run for inspection.

If a registry request ended ambiguously, check the registry record before
retrying. In particular, an already-published JSR version blocks its write job.
Check its provenance and use the original run's verified artifact for manual
GitHub completion if the JSR upload succeeded but its job lost the response.
If the original artifact expires, stop and recover the original release files
before completing the release. The workflow handles stable versions and uses npm's default
`latest` tag. GitHub selects its latest release using published versions and
release dates.
