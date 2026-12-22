# Strelit UI Kit

Strelit UI Kit is a TypeScript library for building docking workspaces with tabs,
resizable panes, and browser popout windows.

## Current State

- TypeScript-first source in `src/`
- Fast test runner with `Vitest`
- API demo app served with `Vite`
- Linting with `Oxlint`
- JSDoc access and tag validation during linting
- Formatting with `Prettier`
- API surface checks with `api-extractor`
- HTML docs generated with `TypeDoc`

## Versioning

This repository uses Strelit's own version line. For **Strelit UI Kit 2.0.0**,
see the [1.x to 2.0 migration guide](docs/migration/strelit-1-to-2.md).

- `1.0.0` defines the first stable Strelit release, with its supported API, configuration, styling, and packaging boundary recorded in [the 1.0 contract](https://github.com/dey-joydeep/strelit-ui-kit/blob/main/docs/architecture/stable-contract-1.0.md).
- After `1.0.0`, semantic versioning applies normally:
  - major for breaking API, config, styling, or documented behavior changes
  - minor for backward-compatible features
  - patch for backward-compatible fixes

See [VERSIONING.md](https://github.com/dey-joydeep/strelit-ui-kit/blob/main/VERSIONING.md) for the repo policy.
See the [changelog](CHANGELOG.md) for release changes.

## Quick start

In a browser application with a bundler that supports TypeScript and CSS imports,
install Strelit UI Kit 2.x.

```bash
npm install strelit-ui-kit@^2
```

In `index.html`, add a workspace container with an explicit height and
controls for saving and restoring the layout.

```html
<button id="save-layout" type="button">Save layout</button>
<button id="restore-layout" type="button">Restore layout</button>
<div id="workspace" style="height: 60vh"></div>
<script type="module" src="/main.ts"></script>
```

In `main.ts`, load the base stylesheet followed by one theme. Register the
component type before loading a layout that uses it.

```typescript
import {
  createLayoutConfigFromResolved,
  StrelitLayout,
  type LayoutConfig,
} from 'strelit-ui-kit';
import 'strelit-ui-kit/dist/css/strelit-base.css';
import 'strelit-ui-kit/dist/css/themes/strelit-dark-theme.css';

const workspace = document.querySelector<HTMLElement>('#workspace');
if (!workspace) throw new Error('Missing workspace container');

const layout = new StrelitLayout(workspace);
layout.resizeWithContainerAutomatically = true;
layout.registerComponentFactoryFunction('notes', (container) => {
  const panel = document.createElement('p');
  panel.textContent = 'Workspace notes';
  container.element.append(panel);
  return panel;
});

const initialLayout: LayoutConfig = {
  root: { type: 'component', componentType: 'notes', title: 'Notes' },
};
layout.loadLayout(initialLayout);

const storageKey = 'example:workspace-layout';
document.querySelector('#save-layout')?.addEventListener('click', () => {
  const config = createLayoutConfigFromResolved(layout.saveLayout());
  localStorage.setItem(storageKey, JSON.stringify(config));
});
document.querySelector('#restore-layout')?.addEventListener('click', () => {
  const saved = localStorage.getItem(storageKey);
  if (saved !== null) {
    const config: LayoutConfig = JSON.parse(saved);
    layout.loadLayout(config);
  }
});
```

`saveLayout()` returns a resolved snapshot. Converting it before storing the
JSON gives you the input shape expected by `loadLayout()`. This example restores
the JSON it wrote to browser storage. See [config resolution](docs/config/config-resolution.md)
for input validation and [popout behavior](docs/popouts/index.md) for layouts
that open child windows. Call `layout.destroy()` when your application removes
the workspace.

Start your application's dev server to open the workspace. To customize the
theme, put the following rules in `workspace.css` and add
`import './workspace.css';` after the theme import in `main.ts`.
Strelit renders `.lm_strelit` on its layout root and `.lm_content` on pane content.

```css
#workspace .lm_strelit {
  --strelit-surface-bg: #182033;
  --strelit-tab-active-bg: #304362;
}
```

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

The raw `dist/less/*` and `dist/scss/*` imports are deprecated as of 2.1.0 and
remain available throughout 2.x. The [stylesheet migration guide](docs/migration/stylesheet-imports.md)
covers theme imports, variables and mixins.

## Notes

- The original upstream license notices are preserved where required.

## Migration

Follow the [Strelit UI Kit 1.x to 2.0 upgrade guide](docs/migration/strelit-1-to-2.md)
for an existing Strelit app. For other migrations, see the [migration index](docs/migration/index.md).
