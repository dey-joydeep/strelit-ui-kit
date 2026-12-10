# Versioning Policy

Strelit UI Kit uses its own product version line. **Strelit UI Kit 2.0.0**
names the planned Strelit release. **Golden Layout v2** names the upstream
product series from which Strelit was derived.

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
