# Strelit UI Kit

Strelit UI Kit is a TypeScript docking and workspace layout library derived from the Golden Layout codebase and being modernized as a standalone product line under `CTHub`.

## Current State

- TypeScript-first source in `src/`
- Fast test runner with `Vitest`
- API demo app served with `Vite`
- Linting with `Oxlint`
- JSDoc access and tag validation during linting
- Formatting with `Prettier`
- API surface checks with `api-extractor`
- HTML docs generated with `TypeDoc`
- Migration guide and codemod available for Golden Layout adopters

## Versioning

This repository uses Strelit's own version line. For **Strelit UI Kit 2.0.0**,
see the [1.x to 2.0 migration guide](docs/migration/strelit-1-to-2.md).
**Golden Layout v2** refers to the upstream project.

- `1.0.0` defines the first stable Strelit release, with its supported API, configuration, styling, and packaging boundary recorded in [the 1.0 contract](https://github.com/dey-joydeep/strelit-ui-kit/blob/main/docs/architecture/stable-contract-1.0.md).
- After `1.0.0`, semantic versioning applies normally:
  - major for breaking API, config, styling, or documented behavior changes
  - minor for backward-compatible features
  - patch for backward-compatible fixes

See [VERSIONING.md](https://github.com/dey-joydeep/strelit-ui-kit/blob/main/VERSIONING.md) for the repo policy.
See the [changelog](CHANGELOG.md) for release changes.

## Installation

Install the published npm package with `npm install strelit-ui-kit`.
See [npm](https://www.npmjs.com/package/strelit-ui-kit),
[JSR](https://jsr.io/@strelit/core), and
[GitHub Releases](https://github.com/dey-joydeep/strelit-ui-kit/releases) for published versions.

## Development

Node.js 24.x is required for development and verification.

Install dependencies:

```bash
npm ci
```

Main workflows:

```bash
npm run test
npm run bench
npm run lint
npm run build
npm run doc
npm run apitest:serve
npm run migrate:golden-layout -- --target ../my-app --dry-run
```

`npm run apitest:serve` opens the local [Layout Workbench](https://github.com/dey-joydeep/strelit-ui-kit/blob/main/apitest/README.md)
at `http://localhost:3000/`. It starts with a populated layout and provides
configuration editing, guided runtime actions, live saved state, and an API
method explorer for manual browser verification.

Public API documentation is generated with TypeDoc. `npm run lint` rejects undocumented public reflections, and new or changed public APIs must include a meaningful contract, including relevant failure and resource-limit behavior.

Benchmark workflows:

```bash
npm run bench
```

This builds the package and runs the benchmark specs in `test/bench`, including
both config-oriented and JSDOM-backed layout benchmarks.

## Output

`npm run build` generates:

- CommonJS output in `dist/cjs`
- ESM output in `dist/esm`
- Browser IIFE output in `dist/iife/index.global.js` as `window.strelitUIKit`
- Browser IIFE package path `strelit-ui-kit/dist/iife/index.global.js`
- rolled-up declarations in `dist/types`
- CSS/LESS/SCSS assets in `dist`

## JSR core and browser styles

The JSR package `@strelit/core` contains the TypeScript API without CSS. Browser
applications using it should load the base stylesheet and one theme from the
same version of the `strelit-ui-kit` npm package. For a bundler, install that
npm version for its style assets and import:

```typescript
import 'strelit-ui-kit/dist/css/strelit-base.css';
import 'strelit-ui-kit/dist/css/themes/strelit-dark-theme.css';
```

Keep the JSR package and npm style asset versions aligned.

## Notes

- Strelit exposes its own API and configuration contract; Golden Layout compatibility is handled by the migration tool rather than the runtime.
- The original upstream license notices are preserved where required.

## Migration

For a Strelit upgrade, see the [Strelit UI Kit 1.x to 2.0 migration guide](docs/migration/strelit-1-to-2.md).

If you are moving an existing Golden Layout based application onto Strelit UI Kit:

- read [docs/migration/index.md](https://github.com/dey-joydeep/strelit-ui-kit/blob/main/docs/migration/index.md)
- run `npm run migrate:golden-layout -- --target <path> --dry-run`
