import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const migrationScript = resolve(
  process.cwd(),
  'scripts/migrate-golden-layout-to-strelit.js',
);
const temporaryDirectories: string[] = [];

function createFixture(content: string, fileName = 'consumer.ts'): string {
  const directory = mkdtempSync(join(tmpdir(), 'strelit-migration-'));
  temporaryDirectories.push(directory);
  const filePath = join(directory, fileName);
  writeFileSync(filePath, content);
  return filePath;
}

function migrate(filePath: string, additionalArguments: string[] = []): string {
  return execFileSync(
    process.execPath,
    [migrationScript, '--target', filePath, ...additionalArguments, '--write'],
    { encoding: 'utf8' },
  );
}

function compileFixture(fixtureName: string): void {
  const directory = mkdtempSync(join(tmpdir(), 'strelit-compile-fixture-'));
  temporaryDirectories.push(directory);
  const fixturePath = join(directory, 'consumer.ts');
  copyFileSync(
    resolve(process.cwd(), 'test/migration-fixtures', fixtureName),
    fixturePath,
  );
  migrate(fixturePath);

  const publicApiPath = resolve(process.cwd(), 'src/index.ts').replaceAll(
    '\\',
    '/',
  );
  const tsconfigPath = join(directory, 'tsconfig.json');
  writeFileSync(
    tsconfigPath,
    JSON.stringify({
      compilerOptions: {
        strict: true,
        strictPropertyInitialization: false,
        noEmit: true,
        target: 'ES2020',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        lib: ['ES2020', 'DOM'],
        paths: { 'strelit-ui-kit': [publicApiPath] },
      },
      files: [fixturePath.replaceAll('\\', '/')],
    }),
  );

  try {
    execFileSync(
      process.execPath,
      [
        resolve(process.cwd(), 'node_modules/typescript/bin/tsc'),
        '--project',
        tsconfigPath,
      ],
      { encoding: 'utf8' },
    );
  } catch (error) {
    const processError = error as { stdout?: string; stderr?: string };
    throw new Error(
      [processError.stdout, processError.stderr].filter(Boolean).join('\n'),
    );
  }
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('Golden Layout source migration', () => {
  it('migrates branded and namespace APIs without changing general lm_ selectors', () => {
    const filePath = createFixture(`
import GoldenLayout, { LayoutConfig, LayoutManager, SizeUnitEnum } from 'golden-layout';
import 'golden-layout/dist/css/goldenlayout-base.css';

type Settings = LayoutConfig.Settings;
type Labels = LayoutConfig.Labels;
const rootSelector = LayoutManager.LocationSelector.TypeId.Root;
const resolved = LayoutConfig.resolve(config);
const unit = SizeUnitEnum.tryParse('%');
const selectors = 'lm_header lm_goldenlayout';
const layout = new GoldenLayout(container);
layout.updateSize(800, 600);
`);

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain("from 'strelit-ui-kit'");
    expect(migrated).toContain(
      "import 'strelit-ui-kit/dist/css/strelit-base.css'",
    );
    expect(migrated).toContain('StrelitLayout');
    expect(migrated).toContain('LayoutConfigSettings');
    expect(migrated).toContain('LayoutConfigHeader');
    expect(migrated).toContain('LayoutManagerLocationSelectorTypeId.Root');
    expect(migrated).toContain('resolveLayoutConfig(config)');
    expect(migrated).toContain("tryParseSizeUnit('%')");
    expect(migrated).toContain("'lm_header lm_strelit'");
    expect(migrated).toContain('layout.setSize(800, 600)');
    expect(output).not.toContain('receiver type for layout.updateSize');
  });

  it('is idempotent', () => {
    const filePath = createFixture(
      "import { GoldenLayout } from 'golden-layout';\nnew GoldenLayout();\n",
    );

    migrate(filePath);
    const firstMigration = readFileSync(filePath, 'utf8');
    const secondOutput = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(firstMigration);
    expect(secondOutput).toContain('Updated 0 file(s).');
  });

  it('preserves updateSize calls without two explicit dimensions', () => {
    const filePath = createFixture(`
import GoldenLayout from 'golden-layout';
const layout = new GoldenLayout(container);
layout.updateSize();
layout.updateSize(800);
layout.updateSize(undefined, undefined);
layout.updateSize(800, 600);
`);

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain('layout.updateSize();');
    expect(migrated).toContain('layout.updateSize(800);');
    expect(migrated).toContain('layout.updateSize(undefined, undefined);');
    expect(migrated).toContain('layout.setSize(800, 600);');
    expect(
      output.match(/requires exactly two explicit dimensions/g),
    ).toHaveLength(1);
  });

  it('aliases generated imports when the target name is already bound', () => {
    const filePath = createFixture(`
import { LayoutConfig } from 'golden-layout';
const resolveLayoutConfig = () => 'application helper';
const resolved = LayoutConfig.resolve(config);
`);

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      'resolveLayoutConfig as resolveLayoutConfigFromStrelit',
    );
    expect(migrated).toContain('resolveLayoutConfigFromStrelit(config)');
    expect(migrated).toContain(
      "const resolveLayoutConfig = () => 'application helper'",
    );
  });

  it('aliases renamed package imports when the target name is already bound', () => {
    const filePath = createFixture(`
const StrelitLayout = class ApplicationLayout {};
import { GoldenLayout } from 'golden-layout';
const layout = new GoldenLayout();
`);

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain('StrelitLayout as StrelitLayoutFromStrelit');
    expect(migrated).toContain('new StrelitLayoutFromStrelit()');
    expect(migrated).toContain(
      'const StrelitLayout = class ApplicationLayout {}',
    );
  });

  it('migrates CommonJS default-package bindings structurally', () => {
    const filePath = createFixture(
      "const GoldenLayout = require('golden-layout');\nnew GoldenLayout();\n",
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      "const { StrelitLayout } = require('strelit-ui-kit')",
    );
    expect(migrated).toContain('new StrelitLayout()');
  });

  it('migrates supported CommonJS member and assignment forms', () => {
    const filePath = createFixture(
      `let GoldenLayout;\nGoldenLayout = require('golden-layout');\nconst OtherLayout = require('golden-layout').GoldenLayout;\nnew GoldenLayout();\nnew OtherLayout();\n`,
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      `StrelitLayout = require('strelit-ui-kit').StrelitLayout`,
    );
    expect(migrated).toContain(
      `const OtherLayout = require('strelit-ui-kit').StrelitLayout`,
    );
    expect(migrated).toContain('new StrelitLayout()');
    expect(migrated).toContain('new OtherLayout()');
  });

  it('renames bindings assigned from CommonJS package members', () => {
    const filePath = createFixture(
      `let GoldenLayout;
GoldenLayout = require('golden-layout').GoldenLayout;
new GoldenLayout();
`,
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      `StrelitLayout = require('strelit-ui-kit').StrelitLayout`,
    );
    expect(migrated).toContain('new StrelitLayout()');
  });

  it('migrates computed and bare CommonJS default expressions atomically', () => {
    const filePath = createFixture(
      `const StaticLayout = require('golden-layout')['GoldenLayout'];
module.exports = require('golden-layout');
function load() { return require('golden-layout'); }
`,
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      `const StaticLayout = require('strelit-ui-kit')['StrelitLayout']`,
    );
    expect(migrated).toContain(
      `module.exports = require('strelit-ui-kit').StrelitLayout`,
    );
    expect(migrated).toContain(
      `return require('strelit-ui-kit').StrelitLayout`,
    );
  });

  it('preserves dynamic CommonJS package members for manual migration', () => {
    const filePath = createFixture(
      `const key = getExportName();
const Layout = require('golden-layout')[key];
`,
      'consumer.cjs',
    );

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toContain(
      `require('golden-layout')[key]`,
    );
    expect(output).toContain(
      'dynamic CommonJS package member requires manual migration',
    );
  });

  it('preserves CommonJS destructuring assignments for manual migration', () => {
    const source = `({ GoldenLayout } = require('golden-layout'));\n`;
    const filePath = createFixture(source, 'consumer.cjs');

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain(
      'CommonJS destructuring assignments require manual migration',
    );
  });

  it('migrates type-only defaults and CommonJS default destructuring', () => {
    const typeFilePath = createFixture(
      `import type GoldenLayout from 'golden-layout';\nlet layout: GoldenLayout;\n`,
    );
    const commonJsFilePath = createFixture(
      `const { default: GoldenLayout } = require('golden-layout');\nnew GoldenLayout();\n`,
      'consumer.cjs',
    );

    migrate(typeFilePath);
    migrate(commonJsFilePath);

    expect(readFileSync(typeFilePath, 'utf8')).toContain(
      `import type { StrelitLayout } from 'strelit-ui-kit';`,
    );
    expect(readFileSync(typeFilePath, 'utf8')).toContain(
      'let layout: StrelitLayout',
    );
    expect(readFileSync(commonJsFilePath, 'utf8')).toContain(
      `const { StrelitLayout } = require('strelit-ui-kit');`,
    );
    expect(readFileSync(commonJsFilePath, 'utf8')).toContain(
      'new StrelitLayout()',
    );
  });

  it('preserves CommonJS binding defaults across migrated export shapes', () => {
    const filePath = createFixture(
      `const {
  GoldenLayout = fallback,
  GoldenLayout: GL = fallback,
  default: DefaultLayout = fallback,
} = require('golden-layout');
new GoldenLayout();
new GL();
new DefaultLayout();
`,
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain('StrelitLayout = fallback');
    expect(migrated).toContain('StrelitLayout: GL = fallback');
    expect(migrated).toContain('StrelitLayout: DefaultLayout = fallback');
    expect(migrated).toContain('new StrelitLayout()');
    expect(migrated).toContain("require('strelit-ui-kit')");
  });

  it.each([
    'golden-layout/dist/index.js',
    'golden-layout/dist/cjs/index.js',
    'golden-layout/index.js',
  ])('migrates CommonJS entry binding %s structurally', (legacyPath) => {
    const filePath = createFixture(
      `const GoldenLayout = require('${legacyPath}');\nnew GoldenLayout();\n`,
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      "const { StrelitLayout } = require('strelit-ui-kit')",
    );
    expect(migrated).toContain('new StrelitLayout()');
  });

  it.each([
    'golden-layout/dist/scss/goldenlayout-dark-theme.scss',
    'golden-layout/dist/scss/themes/goldenlayout-dark-theme.scss',
    'golden-layout/dist/scss/_goldenlayout-var-theme.scss',
    'golden-layout/dist/scss/themes/_goldenlayout-var-theme.scss',
    'golden-layout/dist/scss/_goldenlayout-var-theme.scss?inline',
    'golden-layout/dist/scss/themes/goldenlayout-dark-theme.scss#asset',
  ])('preserves unavailable SCSS theme import %s', (legacyPath) => {
    const legacyImport = `import '${legacyPath}';`;
    const filePath = createFixture(`${legacyImport}\n`);

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toContain(legacyImport);
    expect(output).toContain(
      'SCSS theme imports require a manual Strelit theme selection',
    );
  });

  it('preserves query-suffixed SCSS theme imports in text files', () => {
    const legacyImport =
      '@import "golden-layout/dist/scss/_goldenlayout-var-theme.scss?inline";';
    const filePath = createFixture(`${legacyImport}\n`, 'consumer.scss');

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toContain(legacyImport);
    expect(output).toContain(
      'SCSS theme imports require a manual Strelit theme selection',
    );
  });

  it.each([
    {
      fileName: 'consumer.css',
      legacyPath: 'golden-layout/src/css/goldenlayout-dark-theme.css?inline',
      migratedPath:
        'strelit-ui-kit/dist/css/themes/strelit-dark-theme.css?inline',
    },
    {
      fileName: 'consumer.less',
      legacyPath:
        'golden-layout/dist/less/themes/goldenlayout-dark-theme.less#asset',
      migratedPath:
        'strelit-ui-kit/dist/less/themes/strelit-dark-theme.less#asset',
    },
  ])(
    'preserves resource suffixes when migrating $fileName theme imports',
    ({ fileName, legacyPath, migratedPath }) => {
      const filePath = createFixture(`@import "${legacyPath}";\n`, fileName);

      migrate(filePath);

      expect(readFileSync(filePath, 'utf8')).toContain(
        `@import "${migratedPath}";`,
      );
    },
  );

  it('preserves query/hash suffixes when migrating SCSS base imports', () => {
    const legacyImport =
      '@import "golden-layout/dist/scss/goldenlayout-base.scss?inline";';
    const filePath = createFixture(`${legacyImport}\n`, 'consumer.scss');

    migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toContain(
      '@import "strelit-ui-kit/dist/scss/strelit-base.scss?inline";',
    );
  });

  it.each([
    ['consumer.ts', 'dist/css/goldenlayout-missing-theme.css?inline#asset'],
    ['consumer.css', 'src/css/themes/goldenlayout-dark-theme.less#asset'],
    ['consumer.less', 'dist/less/internal/goldenlayout-dark-theme.less'],
    ['consumer.scss', 'src/scss/themes/_goldenlayout-icons.scss?inline'],
    ['consumer.html', 'dist/css/extra/goldenlayout-base.css'],
    ['consumer.json', 'dist/less/goldenlayout-unknown.less'],
  ])('preserves an unsupported style path in %s (%s)', (fileName, path) => {
    const specifier = `golden-layout/${path}`;
    const contentByFileName: Record<string, string> = {
      'consumer.ts': `import '${specifier}';\n`,
      'consumer.html': `<link rel="stylesheet" href="${specifier}">\n`,
      'consumer.json': JSON.stringify({ stylesheet: specifier }),
    };
    const content = contentByFileName[fileName] ?? `@import "${specifier}";\n`;
    const filePath = createFixture(content, fileName);

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(content);
    expect(output).toContain(
      'unsupported Golden Layout stylesheet import requires manual migration',
    );
  });

  it('preserves the full suffix and produces no further stylesheet edits', () => {
    const filePath = createFixture(
      '@import "golden-layout/src/less/themes/goldenlayout-soda-theme.less?asset=base.css#section";\n',
      'consumer.less',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');
    expect(migrated).toBe(
      '@import "strelit-ui-kit/dist/less/themes/strelit-soda-theme.less?asset=base.css#section";\n',
    );
    expect(migrate(filePath)).toContain('Updated 0 file(s).');
    expect(readFileSync(filePath, 'utf8')).toBe(migrated);
  });

  it('renames text selectors without changing supported or unsupported style fragments', () => {
    const supported =
      'golden-layout/dist/css/goldenlayout-base.css#lm_goldenlayout';
    const unsupported =
      'golden-layout/dist/css/goldenlayout-other-theme.css#lm_goldenlayout';
    const filePath = createFixture(
      `@import '${supported}';\n@import '${unsupported}';\n.lm_goldenlayout {}\n`,
      'consumer.css',
    );
    const expected = `@import 'strelit-ui-kit/dist/css/strelit-base.css#lm_goldenlayout';\n@import '${unsupported}';\n.lm_strelit {}\n`;

    expect(migrate(filePath)).toContain('unsupported Golden Layout stylesheet');
    expect(readFileSync(filePath, 'utf8')).toBe(expected);
    expect(migrate(filePath)).toContain('Updated 0 file(s).');
    expect(readFileSync(filePath, 'utf8')).toBe(expected);
  });

  it('preserves the original spelling of escaped resource suffixes in source', () => {
    const text = String.raw`import 'golden-layout/dist/css/goldenlayout-base.css?quote=\u0027#lm_goldenlayout';
require("golden-layout/dist/css/goldenlayout-base.css\x3Fquote=\"#lm_goldenlayout");
`;
    const filePath = createFixture(text);
    const expected = text.replaceAll(
      'golden-layout/dist/css/goldenlayout-base.css',
      'strelit-ui-kit/dist/css/strelit-base.css',
    );

    migrate(filePath);
    expect(readFileSync(filePath, 'utf8')).toBe(expected);
    expect(migrate(filePath)).toContain('Updated 0 file(s).');
    expect(readFileSync(filePath, 'utf8')).toBe(expected);
  });

  it.each([
    ['consumer.css', '\\\n'],
    ['consumer.less', '\\\r\n'],
    ['consumer.html', '\n'],
  ])(
    'diagnoses and preserves a multiline stylesheet path in %s',
    (fileName, continuation) => {
      const path = `golden-layout/dist/css/goldenlayout-base.css?inline=${continuation}1#lm_goldenlayout`;
      const importText = fileName.endsWith('.html')
        ? `<link rel="stylesheet" href="${path}">\n<style>.lm_goldenlayout {}</style>\n`
        : `@import "${path}";\n.lm_goldenlayout {}\n`;
      const filePath = createFixture(importText, fileName);
      const expected = importText.replace(
        '.lm_goldenlayout {}',
        '.lm_strelit {}',
      );

      expect(migrate(filePath)).toContain(
        'multiline Golden Layout stylesheet import requires manual migration',
      );
      expect(readFileSync(filePath, 'utf8')).toBe(expected);
      expect(migrate(filePath)).toContain('Updated 0 file(s).');
      expect(readFileSync(filePath, 'utf8')).toBe(expected);
    },
  );

  it('migrates known bare CSS URLs and preserves unsupported ones and their suffixes', () => {
    const known =
      'golden-layout/dist/css/goldenlayout-base.css?inline#lm_goldenlayout';
    const unknown =
      'golden-layout/dist/css/goldenlayout-unknown-theme.css#lm_goldenlayout';
    const content = `@import URL( ${known} ) screen;\n@import url(${unknown});\n.lm_goldenlayout {}\n`;
    const filePath = createFixture(content, 'consumer.css');
    const expected = content
      .replace(
        known,
        'strelit-ui-kit/dist/css/strelit-base.css?inline#lm_goldenlayout',
      )
      .replace('.lm_goldenlayout {}', '.lm_strelit {}');

    expect(migrate(filePath)).toContain('unsupported Golden Layout stylesheet');
    expect(readFileSync(filePath, 'utf8')).toBe(expected);
    expect(migrate(filePath)).toContain('Updated 0 file(s).');
    expect(readFileSync(filePath, 'utf8')).toBe(expected);
  });

  it.each([
    'void import(`golden-layout/dist/css/goldenlayout-base.css#lm_goldenlayout`);',
    'void import(`golden-layout/dist/css/goldenlayout-${theme}-theme.css#lm_goldenlayout`);',
    'void import(`golden-layout/dist/css/goldenlayout-base.css#lm_goldenlayout`, { with: { type: "css" } });',
    'void import("golden-layout/dist/css/goldenlayout-base.css#lm_goldenlayout", { with: { type: "css" } });',
    'void import((`golden-layout/dist/css/goldenlayout-base.css#lm_goldenlayout`));',
  ])(
    'leaves dynamic stylesheet module expressions for review (%s)',
    (statement) => {
      const filePath = createFixture(
        `${statement}\nconst selector = ".lm_goldenlayout";\n`,
      );

      expect(migrate(filePath)).toContain(
        'dynamic imports require manual migration',
      );
      expect(readFileSync(filePath, 'utf8')).toBe(
        `${statement}\nconst selector = ".lm_strelit";\n`,
      );
    },
  );

  it('preserves package URL fragments in source templates outside import calls', () => {
    const url =
      'const path = `strelit-ui-kit/dist/css/themes/strelit-${theme}-theme.css#lm_goldenlayout`;';
    const filePath = createFixture(
      `${url}\nconst selector = \`#workspace .lm_goldenlayout\`;\n`,
    );

    migrate(filePath);
    expect(readFileSync(filePath, 'utf8')).toBe(
      `${url}\nconst selector = \`#workspace .lm_strelit\`;\n`,
    );
  });

  it('collapses supported JS entries and preserves unsupported deep imports', () => {
    const filePath = createFixture(`
import GoldenLayout from 'golden-layout/dist/esm/index.js';
import { LayoutConfig } from 'golden-layout/dist/cjs/index.js';
import 'golden-layout/dist/index.js';
import 'golden-layout/index.js';
import GoldenLayoutInternal, { ItemContainer, LayoutConfig as InternalLayoutConfig } from 'golden-layout/src/utils/helper.js';
import GoldenLayoutWorker from 'golden-layout/dist/index.js?worker';
const internal = new GoldenLayoutInternal();
const container: ItemContainer = internal.container;
const element = container.getElement();
const resolved = InternalLayoutConfig.resolve(config);
`);

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');
    expect(migrated).toContain(
      "import { StrelitLayout } from 'strelit-ui-kit';",
    );
    expect(migrated).toContain(
      "import { LayoutConfig } from 'strelit-ui-kit';",
    );
    expect(migrated).toContain("import 'strelit-ui-kit';");
    expect(migrated).toContain(
      "import GoldenLayoutInternal, { ItemContainer, LayoutConfig as InternalLayoutConfig } from 'golden-layout/src/utils/helper.js';",
    );
    expect(migrated).toContain('new GoldenLayoutInternal()');
    expect(migrated).toContain('container: ItemContainer');
    expect(migrated).toContain('container.getElement()');
    expect(migrated).toContain('InternalLayoutConfig.resolve(config)');
    expect(migrated).toContain(
      "import GoldenLayoutWorker from 'golden-layout/dist/index.js?worker';",
    );
    expect(output).toContain(
      'unsupported Golden Layout JavaScript deep import requires manual migration',
    );
  });

  it('preserves namespace imports and their bindings for manual review', () => {
    const filePath = createFixture(
      `import GoldenLayout, * as GL from 'golden-layout';\nconst layout = new GoldenLayout();\nconst config: GL.LayoutConfig = {};\n`,
    );

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      "import GoldenLayout, * as GL from 'golden-layout';",
    );
    expect(migrated).toContain('new GoldenLayout()');
    expect(migrated).toContain('GL.LayoutConfig');
    expect(output).toContain(
      'namespace package imports require member-by-member migration',
    );
  });

  it('preserves unsupported CommonJS deep-import bindings', () => {
    const filePath = createFixture(
      `const GoldenLayout = require('golden-layout/src/js/legacy.js');\nnew GoldenLayout();\n`,
      'consumer.cjs',
    );

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      "const GoldenLayout = require('golden-layout/src/js/legacy.js')",
    );
    expect(migrated).toContain('new GoldenLayout()');
    expect(output).toContain(
      'unsupported Golden Layout JavaScript deep import requires manual migration',
    );
  });

  it('preserves aliased destructuring from unsupported CommonJS imports', () => {
    const source = `const { GoldenLayout: LegacyLayout } = require('golden-layout/src/internal.js');\nnew LegacyLayout();\n`;
    const filePath = createFixture(source, 'consumer.cjs');

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain(
      'unsupported Golden Layout JavaScript deep import requires manual migration',
    );
  });

  it('preserves bindings from nested unsupported CommonJS imports', () => {
    const source = `const GoldenLayout = require('golden-layout/src/internal.js').GoldenLayout;\nnew GoldenLayout();\n`;
    const filePath = createFixture(source, 'consumer.cjs');

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain(
      'unsupported Golden Layout JavaScript deep import requires manual migration',
    );
  });

  it('preserves assignment bindings from nested unsupported requires', () => {
    const source = `GoldenLayout = require('golden-layout/src/internal.js').GoldenLayout;\nnew GoldenLayout();\n`;
    const filePath = createFixture(source, 'consumer.cjs');

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain(
      'unsupported Golden Layout JavaScript deep import requires manual migration',
    );
  });

  it('preserves unsupported deep re-exports', () => {
    const source = `export { ItemContainer, GoldenLayout } from 'golden-layout/src/internal.js';\n`;
    const filePath = createFixture(source);

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain(
      'unsupported Golden Layout JavaScript deep import requires manual migration',
    );
  });

  it('migrates named re-exports from supported package entries', () => {
    const filePath = createFixture(
      `export { GoldenLayout, ItemContainer as LegacyContainer } from 'golden-layout';\n`,
    );

    migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toContain(
      `export { StrelitLayout, ComponentContainer as LegacyContainer } from 'strelit-ui-kit';`,
    );
  });

  it('migrates named-default imports and branded export aliases', () => {
    const filePath = createFixture(`
import { default as GoldenLayout } from 'golden-layout';
export { GoldenLayout as GoldenLayout } from 'golden-layout';
new GoldenLayout();
`);

    migrate(filePath);

    const migrated = readFileSync(filePath, 'utf8');
    expect(migrated).toContain(
      `import { StrelitLayout } from 'strelit-ui-kit';`,
    );
    expect(migrated).toContain(
      `export { StrelitLayout } from 'strelit-ui-kit';`,
    );
    expect(migrated).toContain('new StrelitLayout()');
    expect(migrated).not.toContain('GoldenLayout');
  });

  it('preserves a GoldenLayout local alias for a non-constructor export', () => {
    const filePath = createFixture(
      `import { LayoutConfig as GoldenLayout } from 'golden-layout';
const config: GoldenLayout = getConfig();
`,
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      `import { LayoutConfig as GoldenLayout } from 'strelit-ui-kit';`,
    );
    expect(migrated).toContain('const config: GoldenLayout = getConfig()');
  });

  it('migrates default re-exports from supported package entries', () => {
    const filePath = createFixture(
      `export { default as GoldenLayout } from 'golden-layout';
export { default as GL } from 'golden-layout';
export { default } from 'golden-layout';
export { default as default } from 'golden-layout';
export { type default as LegacyLayout } from 'golden-layout';
`,
    );

    migrate(filePath);

    const migrated = readFileSync(filePath, 'utf8');
    expect(migrated).toContain(
      `export { StrelitLayout } from 'strelit-ui-kit';`,
    );
    expect(migrated).toContain(
      `export { StrelitLayout as GL } from 'strelit-ui-kit';`,
    );
    expect(migrated.match(/StrelitLayout as default/g)).toHaveLength(2);
    expect(migrated).toContain(
      `export { type StrelitLayout as LegacyLayout } from 'strelit-ui-kit';`,
    );
  });

  it('preserves dynamic and TypeScript import-equals forms for manual review', () => {
    const filePath = createFixture(`
import GoldenLayoutModule = require('golden-layout');
const modulePromise = import('golden-layout');
const GoldenLayout = await import('golden-layout');
type LegacyModule = typeof import('golden-layout');
const layout = new GoldenLayoutModule.GoldenLayout();
const dynamicLayout = new GoldenLayout.GoldenLayout();
`);

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      "import GoldenLayoutModule = require('golden-layout')",
    );
    expect(migrated).toContain("import('golden-layout')");
    expect(migrated).toContain('GoldenLayoutModule.GoldenLayout');
    expect(migrated).toContain('const GoldenLayout = await import');
    expect(migrated).toContain('GoldenLayout.GoldenLayout');
    expect(output).toContain(
      'TypeScript import-equals declarations require manual migration',
    );
    expect(output).toContain('dynamic imports require manual migration');
    expect(output).toContain('import types require manual migration');
  });

  it('preserves chained dynamic-import callbacks as one manual-only unit', () => {
    const source = `import('golden-layout').then(({ GoldenLayout }) => new GoldenLayout());\n`;
    const filePath = createFixture(source);

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain('dynamic imports require manual migration');
  });

  it('preserves import-type aliases and their references', () => {
    const source = `type GoldenLayout = import('golden-layout').GoldenLayout;\nlet layout: GoldenLayout;\n`;
    const filePath = createFixture(source);

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain('import types require manual migration');
  });

  it('migrates unrelated APIs outside a preserved import type', () => {
    const filePath = createFixture(
      `import { LayoutConfig } from 'golden-layout';\nfunction f(x: import('golden-layout').GoldenLayout) { return LayoutConfig.resolve(config); }\n`,
    );

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      "import { LayoutConfig, resolveLayoutConfig } from 'strelit-ui-kit';",
    );
    expect(migrated).toContain("x: import('golden-layout').GoldenLayout");
    expect(migrated).toContain('return resolveLayoutConfig(config)');
    expect(output).toContain('import types require manual migration');
  });

  it('handles import types in non-binding property declarations', () => {
    const filePath = createFixture(
      `class Consumer { 'legacy': import('golden-layout').GoldenLayout; }\n`,
    );

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toContain(
      "'legacy': import('golden-layout').GoldenLayout",
    );
    expect(output).toContain('import types require manual migration');
  });

  it.each([
    {
      fileName: 'consumer.html',
      content: `<script type="importmap">
{"imports":{"golden-layout":"golden-layout","helper":"golden-layout/src/utils/helper.js"}}
</script>
<p>GoldenLayout ItemContainer LayoutConfig.resolve</p>
`,
      unrelatedText: '<p>GoldenLayout ItemContainer LayoutConfig.resolve</p>',
    },
    {
      fileName: 'import-map.json',
      content: JSON.stringify({
        imports: {
          'golden-layout': 'golden-layout',
          helper: 'golden-layout/src/utils/helper.js',
        },
        label: 'GoldenLayout ItemContainer LayoutConfig.resolve',
      }),
      unrelatedText: 'GoldenLayout ItemContainer LayoutConfig.resolve',
    },
  ])(
    'uses conservative package migration in $fileName',
    ({ fileName, content, unrelatedText }) => {
      const filePath = createFixture(content, fileName);

      const output = migrate(filePath);
      const migrated = readFileSync(filePath, 'utf8');

      expect(migrated).toContain('"strelit-ui-kit":"strelit-ui-kit"');
      expect(migrated).toContain(
        '"helper":"golden-layout/src/utils/helper.js"',
      );
      expect(migrated).toContain(unrelatedText);
      expect(output).toContain(
        'unsupported Golden Layout JavaScript deep import requires manual migration',
      );
      expect(output).toContain(
        'embedded Golden Layout source APIs require manual migration',
      );

      const firstMigration = readFileSync(filePath, 'utf8');
      migrate(filePath);
      expect(readFileSync(filePath, 'utf8')).toBe(firstMigration);
    },
  );

  it('preserves unknown package subpaths and reports them', () => {
    const filePath = createFixture(
      `import metadata from 'golden-layout/dist/internal/metadata.json';\n`,
    );

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toContain(
      "from 'golden-layout/dist/internal/metadata.json'",
    );
    expect(output).toContain(
      'unsupported Golden Layout package subpath requires manual migration',
    );
  });

  it('uses CommonJS syntax for generated imports in .cjs files', () => {
    const filePath = createFixture(
      `const { LayoutConfig } = require('golden-layout');\nconst resolved = LayoutConfig.resolve(config);\n`,
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      "const { LayoutConfig, resolveLayoutConfig } = require('strelit-ui-kit')",
    );
    expect(migrated).toContain('resolveLayoutConfig(config)');
    expect(migrated).not.toContain('import {');
  });

  it('preserves shebangs and CommonJS style for generated imports in .js files', () => {
    const filePath = createFixture(
      `#!/usr/bin/env node
const LayoutConfig = require('golden-layout').LayoutConfig;
const resolved = LayoutConfig.resolve(config);
`,
      'consumer.js',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated.startsWith('#!/usr/bin/env node\n')).toBe(true);
    expect(migrated).toContain(
      "const { resolveLayoutConfig } = require('strelit-ui-kit')",
    );
    expect(migrated).toContain('resolveLayoutConfig(config)');
    expect(migrated).not.toContain('import {');
  });

  it('inserts generated helpers after shebangs and directives', () => {
    const filePath = createFixture(
      `#!/usr/bin/env node
'use strict';
'use client';
const LayoutConfig = require('golden-layout').LayoutConfig;
const resolved = LayoutConfig.resolve(config);
`,
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');
    const shebangIndex = migrated.indexOf('#!/usr/bin/env node');
    const strictIndex = migrated.indexOf("'use strict'");
    const clientIndex = migrated.indexOf("'use client'");
    const requireIndex = migrated.indexOf("require('strelit-ui-kit')");

    expect(shebangIndex).toBe(0);
    expect(strictIndex).toBeGreaterThan(shebangIndex);
    expect(clientIndex).toBeGreaterThan(strictIndex);
    expect(requireIndex).toBeGreaterThan(clientIndex);
    expect(migrated).toContain('resolveLayoutConfig(config)');
  });

  it('discovers modern TypeScript module extensions', () => {
    const directory = mkdtempSync(join(tmpdir(), 'strelit-migration-modules-'));
    temporaryDirectories.push(directory);
    const mtsPath = join(directory, 'consumer.mts');
    const ctsPath = join(directory, 'consumer.cts');
    writeFileSync(
      mtsPath,
      "import { GoldenLayout } from 'golden-layout';\nnew GoldenLayout();\n",
    );
    writeFileSync(
      ctsPath,
      "import { GoldenLayout } from 'golden-layout';\nnew GoldenLayout();\n",
    );

    migrate(directory);

    expect(readFileSync(mtsPath, 'utf8')).toContain('StrelitLayout');
    expect(readFileSync(ctsPath, 'utf8')).toContain('StrelitLayout');
  });

  it('preserves unbound legacy-looking identifiers for manual review', () => {
    const source = `class GoldenLayout {}\nconst Json = { local: true };\nnew GoldenLayout();\n`;
    const filePath = createFixture(source);

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain(
      'unbound Golden Layout-like identifiers require manual migration',
    );
  });

  it('does not rewrite a local that shadows a proven package binding', () => {
    const filePath = createFixture(
      `import { GoldenLayout } from 'golden-layout';\nfunction create(GoldenLayout: new () => object) { return new GoldenLayout(); }\nconst layout = new GoldenLayout();\n`,
    );

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      'function create(GoldenLayout: new () => object)',
    );
    expect(migrated).toContain('return new GoldenLayout()');
    expect(migrated).toContain('const layout = new StrelitLayout()');
    expect(output).toContain(
      'unbound Golden Layout-like identifiers require manual migration',
    );
  });

  it('aliases generated helper imports away from nested bindings', () => {
    const filePath = createFixture(
      `import { LayoutConfig } from 'golden-layout';
function resolve(resolveLayoutConfig: (value: unknown) => unknown) {
  return LayoutConfig.resolve(config);
}
`,
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      'resolveLayoutConfig as resolveLayoutConfigFromStrelit',
    );
    expect(migrated).toContain('return resolveLayoutConfigFromStrelit(config)');
    expect(migrated).toContain(
      'function resolve(resolveLayoutConfig: (value: unknown) => unknown)',
    );
  });

  it('adds a safe helper alias when an existing import is shadowed', () => {
    const filePath = createFixture(
      `import { resolveLayoutConfig } from 'strelit-ui-kit';
import { LayoutConfig } from 'golden-layout';
function resolve(resolveLayoutConfig: (value: unknown) => unknown) {
  return LayoutConfig.resolve(config);
}
`,
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      'resolveLayoutConfig, resolveLayoutConfig as resolveLayoutConfigFromStrelit',
    );
    expect(migrated).toContain('return resolveLayoutConfigFromStrelit(config)');
  });

  it('scopes config-property rewrites and preserves string escapes', () => {
    const filePath = createFixture(String.raw`
import type { ComponentItemConfig } from 'golden-layout';
const metadata = { type: 'button', componentName: 'Button' };
const config = { type: 'component', componentName: 'editor' };
const shorthandConfig = { type: 'component', componentName };
const layoutItem: ComponentItemConfig = {
  type: 'component',
  componentName: 'editor',
};
const selector = "line\nlm_goldenlayout";
const mixed = 'xlm_goldenlayout lm_goldenlayout';
const escapedFirst = '\x6cm_goldenlayout';
const escapedSecond = 'l\u006d_goldenlayout';
const escapedBoundary = '\x20lm_goldenlayout';
const misaligned = '\x41lm_goldenlayout \u006cm_goldenlayout';
`);

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain("type: 'button', componentName: 'Button'");
    expect(migrated).toContain(
      "const config = { type: 'component', componentName: 'editor' }",
    );
    expect(migrated).toContain(
      "const shorthandConfig = { type: 'component', componentName }",
    );
    expect(migrated).toContain('const layoutItem: ComponentItemConfig');
    expect(migrated).toContain("componentType: 'editor'");
    expect(migrated).toContain(String.raw`"line\nlm_strelit"`);
    expect(migrated).toContain("'xlm_goldenlayout lm_strelit'");
    expect(migrated.match(/"lm_strelit"/g)).toHaveLength(2);
    expect(migrated).toContain('" lm_strelit"');
    expect(migrated).toContain('"Alm_goldenlayout lm_strelit"');
  });

  it.each([
    {
      form: 'identifier properties in dry-run mode',
      arguments: [] as string[],
      declarations: '',
      properties: `componentName: 'legacy-editor', componentType: 'modern-editor'`,
    },
    {
      form: 'a shorthand property in write mode',
      arguments: ['--write'],
      declarations: `const componentName = 'legacy-editor';\n`,
      properties: `componentName, componentType: 'modern-editor'`,
    },
    {
      form: 'computed string properties in write mode',
      arguments: ['--write'],
      declarations: '',
      properties: `['componentName']: 'legacy-editor', ['componentType']: 'modern-editor'`,
    },
    {
      form: 'an as-const computed componentType property in write mode',
      arguments: ['--write'],
      declarations: '',
      properties: `componentName: 'legacy-editor', ['componentType' as const]: 'modern-editor'`,
    },
    {
      form: 'an as-const computed componentName property in dry-run mode',
      arguments: [],
      declarations: '',
      properties: `['componentName' as const]: 'legacy-editor', componentType: 'modern-editor'`,
    },
  ])(
    'preserves a source file with conflicting component identities for $form',
    ({ arguments: migrationArguments, declarations, properties }) => {
      const source = `import type { LayoutConfig } from 'golden-layout';
${declarations}const layout: LayoutConfig = {
  root: {
    type: 'row',
    content: [
      { type: 'component', ${properties} },
      { type: 'component', componentName: 'migratable-sibling' },
    ],
  },
};
`;
      const filePath = createFixture(source);

      const output = execFileSync(
        process.execPath,
        [migrationScript, '--target', filePath, ...migrationArguments],
        { encoding: 'utf8' },
      );

      expect(readFileSync(filePath, 'utf8')).toBe(source);
      expect(output).toContain(
        'componentType and componentName values; component selection requires manual review',
      );
      expect(output).not.toContain('would update');
      expect(output).not.toContain('update consumer.ts');
      expect(output).toContain(
        migrationArguments.includes('--write')
          ? 'Updated 0 file(s).'
          : 'Matched 0 file(s).',
      );

      const secondOutput = execFileSync(
        process.execPath,
        [migrationScript, '--target', filePath, ...migrationArguments],
        { encoding: 'utf8' },
      );
      expect(readFileSync(filePath, 'utf8')).toBe(source);
      expect(secondOutput).toBe(output);
    },
  );

  it.each([
    {
      form: 'literal values',
      declarations: '',
      properties: `componentName: 'editor', componentType: "editor"`,
      expectedProperty: `componentType: "editor"`,
      removedProperty: 'componentName:',
    },
    {
      form: 'a shorthand value',
      declarations: `const componentName = 'editor';\n`,
      properties: `componentName, componentType: componentName`,
      expectedProperty: 'componentType: componentName',
      removedProperty: '  componentName, componentType',
    },
    {
      form: 'computed string properties',
      declarations: '',
      properties: `['componentName']: 'editor', ['componentType']: 'editor'`,
      expectedProperty: `['componentType']: 'editor'`,
      removedProperty: `['componentName']`,
    },
    {
      form: 'as-const computed string properties',
      declarations: '',
      properties: `['componentName' as const]: 'editor', ['componentType' as const]: 'editor'`,
      expectedProperty: `['componentType' as const]: 'editor'`,
      removedProperty: `['componentName' as const]`,
    },
  ])(
    'removes a redundant componentName alias for $form',
    ({ declarations, properties, expectedProperty, removedProperty }) => {
      const filePath =
        createFixture(`import type { ComponentItemConfig } from 'golden-layout';
${declarations}const item: ComponentItemConfig = {
  type: 'component',
  ${properties},
};
`);

      const output = migrate(filePath);
      const migrated = readFileSync(filePath, 'utf8');

      expect(output).toContain('Updated 1 file(s).');
      expect(migrated).toContain(expectedProperty);
      expect(migrated).not.toContain(removedProperty);
      expect(migrated.match(/componentType/g)).toHaveLength(1);

      const secondOutput = migrate(filePath);
      expect(readFileSync(filePath, 'utf8')).toBe(migrated);
      expect(secondOutput).toContain('Updated 0 file(s).');
    },
  );

  it('adds helpers only to the matching Strelit import declaration', () => {
    const esmPath = createFixture(`
import { unrelated } from './other';
const metadata = { closingBrace: '}' };
import { StrelitLayout } from 'strelit-ui-kit';
import { LayoutConfig } from 'golden-layout';
const resolved = LayoutConfig.resolve(config);
`);
    const cjsPath = createFixture(
      `
const { unrelated } = require('./other');
const metadata = { closingBrace: '}' };
const { StrelitLayout } = require('strelit-ui-kit');
const { LayoutConfig } = require('golden-layout');
const resolved = LayoutConfig.resolve(config);
`,
      'consumer.cjs',
    );

    migrate(esmPath);
    migrate(cjsPath);
    const esm = readFileSync(esmPath, 'utf8');
    const cjs = readFileSync(cjsPath, 'utf8');

    expect(esm).toContain("import { unrelated } from './other'");
    expect(esm).toContain("const metadata = { closingBrace: '}' }");
    expect(esm).toContain(
      "import { StrelitLayout, resolveLayoutConfig } from 'strelit-ui-kit'",
    );
    expect(esm).toContain('const resolved = resolveLayoutConfig(config)');
    expect(cjs).toContain("const { unrelated } = require('./other')");
    expect(cjs).toContain("const metadata = { closingBrace: '}' }");
    expect(cjs).toContain(
      "const { StrelitLayout, resolveLayoutConfig } = require('strelit-ui-kit')",
    );
    expect(cjs).toContain('const resolved = resolveLayoutConfig(config)');
  });

  it('does not add generated bindings to a nested CommonJS require', () => {
    const filePath = createFixture(
      `
function loadPanel() {
  const { StrelitLayout } = require('strelit-ui-kit');
  return StrelitLayout;
}
const { LayoutConfig } = require('golden-layout');
const resolved = LayoutConfig.resolve(config);
`,
      'consumer.cjs',
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain(
      "const { LayoutConfig, resolveLayoutConfig } = require('strelit-ui-kit')",
    );
    expect(migrated).toContain(
      "const { StrelitLayout } = require('strelit-ui-kit')",
    );
    expect(migrated).toContain('const resolved = resolveLayoutConfig(config)');
    expect(migrated).not.toContain(
      'const { StrelitLayout, resolveLayoutConfig }',
    );
  });

  it('does not rewrite item-like application objects without layout context', () => {
    const filePath = createFixture(`
const widget = {
  type: WidgetType.component,
  componentName: 'editor',
  width: 300,
  minWidth: 120,
};
`);

    migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toContain(`
const widget = {
  type: WidgetType.component,
  componentName: 'editor',
  width: 300,
  minWidth: 120,
};
`);
  });

  it('preserves JSX attribute text while migrating selector tokens', () => {
    const filePath = createFixture(
      String.raw`const view = (
  <Pane
    escaped='.foo\:bar .lm_goldenlayout'
    quoted="&quot; lm_goldenlayout"
    encoded='\u006cm_goldenlayout'
    expression={'.foo\:bar .lm_goldenlayout'}
  />
);
`,
      'selectors.tsx',
    );

    migrate(filePath);

    const migrated = readFileSync(filePath, 'utf8');
    expect(migrated).toContain(String.raw`escaped='.foo\:bar .lm_strelit'`);
    expect(migrated).toContain('quoted="&quot; lm_strelit"');
    expect(migrated).toContain(String.raw`encoded='\u006cm_goldenlayout'`);
    expect(migrated).toContain(String.raw`expression={".foo:bar .lm_strelit"}`);
  });

  it('migrates selector tokens throughout template literals', () => {
    const filePath = createFixture(
      [
        "const part = 'value';",
        'const basic = `.lm_goldenlayout`;',
        'const dynamic = `before .lm_goldenlayout ${part} after .lm_goldenlayout`;',
        'const escaped = `\\x41lm_goldenlayout \\u006cm_goldenlayout`;',
      ].join('\n'),
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain('const basic = `.lm_strelit`');
    expect(migrated).toContain(
      'const dynamic = `before .lm_strelit ${part} after .lm_strelit`',
    );
    expect(migrated).toContain('const escaped = `Alm_goldenlayout lm_strelit`');
    expect(migrated.match(/lm_goldenlayout/g)).toHaveLength(1);
  });

  it('migrates react-component source items atomically', () => {
    const filePath = createFixture(`
import type { ComponentItemConfig, LayoutConfig } from 'golden-layout';
const item: ComponentItemConfig = {
  type: 'react-component',
  componentName: 'editor',
};
const layout: LayoutConfig = {
  root: { type: "react-component", componentName: 'preview' },
};
`);

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated.match(/type: ['"]component['"]/g)).toHaveLength(2);
    expect(migrated.match(/componentType:/g)).toHaveLength(2);
    expect(migrated).not.toContain('react-component');
    expect(output).toContain(
      'react-component items require a modern framework adapter',
    );
  });

  it('migrates aliased APIs using their proven import symbols', () => {
    const filePath = createFixture(
      `import { GoldenLayout as GL, LayoutConfig as LC } from 'golden-layout';\nconst resolved = LC.resolve(config);\nnew GL();\n`,
    );

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain('StrelitLayout as GL');
    expect(migrated).toContain('resolveLayoutConfig(config)');
    expect(migrated).toContain('new GL()');
  });

  it('preserves malformed source for manual migration', () => {
    const source = `import GoldenLayout from 'golden-layout';\nconst layout = new GoldenLayout(;\n`;
    const filePath = createFixture(source);

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain(
      'source file contains syntax errors and requires manual migration',
    );
  });

  it('preserves malformed JSON with an explicit manual-review diagnostic', () => {
    const source = '{ "root": { "type": "component",';
    const filePath = createFixture(source, 'layout.json');

    const output = migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain('malformed JSON requires manual migration');
  });

  it('places migrated source theme imports under themes directory', () => {
    const filePath = createFixture(`
import 'golden-layout/dist/css/goldenlayout-dark-theme.css';
import 'golden-layout/src/css/goldenlayout-light-theme.css';
`);

    migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');
    expect(migrated).toContain(
      "import 'strelit-ui-kit/dist/css/themes/strelit-dark-theme.css';",
    );
    expect(migrated).toContain(
      "import 'strelit-ui-kit/dist/css/themes/strelit-light-theme.css';",
    );
  });

  it('rejects directory links and junctions before traversing outside the target', () => {
    const fixture = mkdtempSync(join(tmpdir(), 'strelit-migration-link-'));
    temporaryDirectories.push(fixture);
    const selected = join(fixture, 'target');
    const outside = join(fixture, 'target-two');
    const outsideFile = join(outside, 'legacy.js');
    mkdirSync(selected);
    mkdirSync(outside);
    writeFileSync(outsideFile, 'const layout = new GoldenLayout();\n');
    symlinkSync(
      outside,
      join(selected, 'linked'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    expect(() => migrate(selected)).toThrow(
      /Refusing symbolic link or reparse point/,
    );
    expect(readFileSync(outsideFile, 'utf8')).toContain('GoldenLayout');
  });

  it('skips ignored directory links without inspecting their targets', () => {
    const fixture = mkdtempSync(join(tmpdir(), 'strelit-migration-ignored-'));
    temporaryDirectories.push(fixture);
    const selected = join(fixture, 'target');
    const outside = join(fixture, 'outside');
    const outsideFile = join(outside, 'legacy.js');
    const selectedFile = join(selected, 'legacy.js');
    mkdirSync(selected);
    mkdirSync(outside);
    writeFileSync(outsideFile, 'const layout = new GoldenLayout();\n');
    writeFileSync(
      selectedFile,
      "import { GoldenLayout } from 'golden-layout';\nconst layout = new GoldenLayout();\n",
    );
    symlinkSync(
      outside,
      join(selected, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    expect(() => migrate(selected)).not.toThrow();
    expect(readFileSync(selectedFile, 'utf8')).toContain('StrelitLayout');
    expect(readFileSync(outsideFile, 'utf8')).toContain('GoldenLayout');
  });

  it('rejects multiply-linked files before writing through them', () => {
    const fixture = mkdtempSync(join(tmpdir(), 'strelit-migration-hardlink-'));
    temporaryDirectories.push(fixture);
    const selected = join(fixture, 'target');
    const outside = join(fixture, 'outside');
    const outsideFile = join(outside, 'legacy.js');
    mkdirSync(selected);
    mkdirSync(outside);
    writeFileSync(outsideFile, 'const layout = new GoldenLayout();\n');
    linkSync(outsideFile, join(selected, 'legacy.js'));

    expect(() => migrate(selected)).toThrow(/Refusing multiply-linked file/);
    expect(readFileSync(outsideFile, 'utf8')).toContain('GoldenLayout');
  });

  it('keeps regular nested targets contained and dry runs non-writing', () => {
    const fixture = mkdtempSync(join(tmpdir(), 'strelit-migration-regular-'));
    temporaryDirectories.push(fixture);
    const selected = join(fixture, 'target');
    const nested = join(selected, 'nested');
    const legacyFile = join(nested, 'legacy.js');
    mkdirSync(nested, { recursive: true });
    writeFileSync(
      legacyFile,
      "import { GoldenLayout } from 'golden-layout';\nconst layout = new GoldenLayout();\n",
    );

    const dryRunOutput = execFileSync(
      process.execPath,
      [migrationScript, '--target', selected],
      { encoding: 'utf8' },
    );
    expect(dryRunOutput).toContain('would update');
    expect(readFileSync(legacyFile, 'utf8')).toContain('GoldenLayout');

    migrate(selected);
    expect(readFileSync(legacyFile, 'utf8')).toContain('StrelitLayout');
  });

  it('rejects conflicting write and dry-run modes', () => {
    const filePath = createFixture(
      `import { GoldenLayout } from 'golden-layout';\n`,
    );

    expect(() =>
      execFileSync(
        process.execPath,
        [migrationScript, '--target', filePath, '--write', '--dry-run'],
        { encoding: 'utf8', stdio: 'pipe' },
      ),
    ).toThrow();
    expect(readFileSync(filePath, 'utf8')).toContain("from 'golden-layout'");
  });

  it('rewrites proven container and stack receivers and flags unknown ones', () => {
    const filePath = createFixture(`
import { ComponentContainer, Stack } from 'golden-layout';
function migrateContainer(container: ComponentContainer) {
  return container.getElement();
}
function migrateStack(stack: Stack, unknownReceiver: unknown) {
  stack.setActiveContentItem(stack.getActiveContentItem());
  (unknownReceiver as { updateSize(): void }).updateSize();
}
`);

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain('return container.element');
    expect(migrated).toContain('stack.setActiveComponentItem');
    expect(migrated).toContain('stack.getActiveComponentItem()');
    expect(output).toContain('receiver type for');
  });

  it('flags the ambiguous deprecated drag-source callback shape', () => {
    const filePath = createFixture(`
import { DragSource } from 'golden-layout';
const config: DragSource.ComponentItemConfig = {
  type: 'editor',
  state: { text: 'hello' },
};
`);

    const output = migrate(filePath);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain('ComponentItemConfig');
    expect(output).toContain('type/state to componentType/componentState');
  });

  it('migrates deterministic saved-layout fields', () => {
    const filePath = createFixture(
      JSON.stringify({
        content: [
          {
            type: 'component',
            componentName: 'editor',
            width: 60,
            minWidth: 120,
            id: ['editor', '__glMaximised'],
          },
        ],
        settings: {
          hasHeaders: false,
          showCloseIcon: false,
        },
        labels: { popout: 'Open separately' },
        dimensions: { minItemWidth: 10, minItemHeight: 5 },
      }),
      'layout.json',
    );

    const output = migrate(filePath, ['--from', 'v2']);
    const migrated = JSON.parse(readFileSync(filePath, 'utf8')) as {
      root: Record<string, unknown>;
      header: Record<string, unknown>;
      dimensions: Record<string, unknown>;
    };

    expect(migrated.root).toMatchObject({
      type: 'component',
      componentType: 'editor',
      size: '60%',
      minSize: '120px',
      id: 'editor',
      maximised: true,
    });
    expect(migrated.header).toMatchObject({
      show: false,
      popout: 'Open separately',
      close: false,
    });
    expect(migrated.dimensions).toMatchObject({
      defaultMinItemWidth: '10px',
      defaultMinItemHeight: '5px',
    });
    expect(output).toContain('Flagged 0 file(s) for manual review.');

    const firstMigration = readFileSync(filePath, 'utf8');
    migrate(filePath, ['--from', 'v2']);
    expect(readFileSync(filePath, 'utf8')).toBe(firstMigration);
  });

  it.each([
    ['minItemWidth', 'wide'],
    ['minItemHeight', -1],
  ])('preserves unsafe saved-layout dimension %s', (dimension, value) => {
    const source = JSON.stringify({
      root: { type: 'component', componentType: 'editor' },
      dimensions: { [dimension]: value },
    });
    const filePath = createFixture(source, 'layout.json');

    const output = migrate(filePath, ['--from', 'v2']);
    const migrated = JSON.parse(readFileSync(filePath, 'utf8')) as {
      dimensions: Record<string, unknown>;
    };

    expect(migrated.dimensions[dimension]).toBe(value);
    expect(
      migrated.dimensions[`defaultM${dimension.slice(1)}`],
    ).toBeUndefined();
    expect(output).toContain(
      `dimensions.${dimension} could not be converted safely and was preserved`,
    );
    expect(readFileSync(filePath, 'utf8')).toBe(source);
  });

  it.each([
    {
      mode: 'write',
      arguments: ['--from', 'v1', '--write'],
      source: {
        root: {
          type: 'component',
          componentType: 'modern-editor',
          componentName: 'legacy-editor',
        },
      },
      itemPath: '$.root',
    },
    {
      mode: 'dry run with a migratable sibling',
      arguments: ['--from', 'v1'],
      source: {
        root: {
          type: 'row',
          content: [
            {
              type: 'component',
              componentType: 'modern-editor',
              componentName: 'legacy-editor',
            },
            {
              type: 'component',
              componentName: 'preview',
              width: 40,
            },
          ],
        },
      },
      itemPath: '$.root.content[0]',
    },
  ])(
    'preserves differing component identities for manual review in $mode mode',
    ({ arguments: migrationArguments, source: layout, itemPath }) => {
      const source = JSON.stringify(layout);
      const filePath = createFixture(source, 'layout.json');

      const output = execFileSync(
        process.execPath,
        [migrationScript, '--target', filePath, ...migrationArguments],
        { encoding: 'utf8' },
      );

      expect(readFileSync(filePath, 'utf8')).toBe(source);
      expect(output).toContain(
        `${itemPath} defines differing componentType and componentName values; component selection requires manual review`,
      );
      expect(output).not.toContain('would update');
      expect(output).toContain(
        migrationArguments.includes('--write')
          ? 'Updated 0 file(s).'
          : 'Matched 0 file(s).',
      );

      const secondOutput = execFileSync(
        process.execPath,
        [migrationScript, '--target', filePath, ...migrationArguments],
        { encoding: 'utf8' },
      );
      expect(readFileSync(filePath, 'utf8')).toBe(source);
      expect(secondOutput).toBe(output);
    },
  );

  it('removes a redundant matching componentName alias', () => {
    const filePath = createFixture(
      JSON.stringify({
        root: {
          type: 'component',
          componentType: 'editor',
          componentName: 'editor',
        },
      }),
      'layout.json',
    );

    migrate(filePath, ['--from', 'v1']);

    expect(JSON.parse(readFileSync(filePath, 'utf8'))).toEqual({
      root: { type: 'component', componentType: 'editor' },
    });
  });

  it('preserves a saved layout with multiple roots for manual review', () => {
    const source = JSON.stringify({
      content: [
        { type: 'component', componentName: 'editor' },
        { type: 'component', componentName: 'preview' },
      ],
    });
    const filePath = createFixture(source, 'layout.json');

    const output = migrate(filePath, ['--from', 'v1']);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain('multiple roots');
  });

  it('preserves a saved layout item with multiple non-protocol IDs', () => {
    const source = JSON.stringify({
      root: {
        type: 'component',
        componentName: 'editor',
        id: ['editor', 'workspace-editor', '__glMaximised'],
      },
    });
    const filePath = createFixture(source, 'layout.json');

    const output = migrate(filePath, ['--from', 'v1']);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(output).toContain('multiple non-protocol IDs');
  });

  it('rolls back earlier files when a later atomic replacement fails', () => {
    const directory = mkdtempSync(join(tmpdir(), 'strelit-migration-batch-'));
    temporaryDirectories.push(directory);
    const firstPath = join(directory, 'a.json');
    const secondPath = join(directory, 'b.json');
    const firstSource = JSON.stringify({
      root: { type: 'component', componentName: 'first' },
    });
    const secondSource = JSON.stringify({
      root: { type: 'component', componentName: 'second' },
    });
    writeFileSync(firstPath, firstSource);
    writeFileSync(secondPath, secondSource);
    const preloadPath = join(directory, 'fail-second-rename.cjs');
    writeFileSync(
      preloadPath,
      `const fs = require('node:fs');
const path = require('node:path');
const linkSync = fs.linkSync;
fs.linkSync = (source, destination) => {
  if (path.basename(destination) === 'b.json' && source.includes('-next-')) {
    throw new Error('injected second replacement failure');
  }
  return linkSync(source, destination);
};
`,
    );

    expect(() =>
      execFileSync(
        process.execPath,
        [migrationScript, '--target', directory, '--from', 'v1', '--write'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            NODE_OPTIONS: `--require=${preloadPath}`,
          },
        },
      ),
    ).toThrow(/injected second replacement failure/);

    expect(readFileSync(firstPath, 'utf8')).toBe(firstSource);
    expect(readFileSync(secondPath, 'utf8')).toBe(secondSource);
    expect(
      readdirSync(directory).filter((name) => name.includes('.strelit-')),
    ).toEqual([]);
  });

  it('rolls back a published file when staged-link cleanup fails', () => {
    const directory = mkdtempSync(
      join(tmpdir(), 'strelit-migration-publication-cleanup-'),
    );
    temporaryDirectories.push(directory);
    const filePath = join(directory, 'layout.json');
    const source = JSON.stringify({
      root: { type: 'component', componentName: 'editor' },
    });
    writeFileSync(filePath, source);
    const preloadPath = join(directory, 'fail-publication-cleanup.cjs');
    writeFileSync(
      preloadPath,
      `const fs = require('node:fs');
const unlinkSync = fs.unlinkSync;
let failed = false;
fs.unlinkSync = (path) => {
  if (!failed && path.includes('-next-')) {
    failed = true;
    throw new Error('injected publication cleanup failure');
  }
  return unlinkSync(path);
};
`,
    );

    expect(() =>
      execFileSync(
        process.execPath,
        [migrationScript, '--target', directory, '--from', 'v1', '--write'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            NODE_OPTIONS: `--require=${preloadPath}`,
          },
        },
      ),
    ).toThrow(/injected publication cleanup failure/u);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
    expect(
      readdirSync(directory).filter((name) => name.includes('.strelit-')),
    ).toEqual([]);
  });

  it('refuses to publish a file changed after migration discovery', () => {
    const directory = mkdtempSync(join(tmpdir(), 'strelit-migration-stale-'));
    temporaryDirectories.push(directory);
    const firstPath = join(directory, 'a.json');
    const secondPath = join(directory, 'b.json');
    const firstSource = JSON.stringify({
      root: { type: 'component', componentName: 'first' },
    });
    const secondSource = JSON.stringify({
      root: { type: 'component', componentName: 'second' },
    });
    writeFileSync(firstPath, firstSource);
    writeFileSync(secondPath, secondSource);
    const preloadPath = join(directory, 'change-after-discovery.cjs');
    writeFileSync(
      preloadPath,
      `const fs = require('node:fs');
const path = require('node:path');
const linkSync = fs.linkSync;
fs.linkSync = (source, destination) => {
  if (path.basename(destination) === 'a.json' && source.includes('-next-')) {
    fs.writeFileSync(path.join(path.dirname(destination), 'b.json'), 'concurrent edit');
  }
  return linkSync(source, destination);
};
`,
    );

    expect(() =>
      execFileSync(
        process.execPath,
        [migrationScript, '--target', directory, '--from', 'v1', '--write'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            NODE_OPTIONS: `--require=${preloadPath}`,
          },
        },
      ),
    ).toThrow(/stale migration plan/);

    expect(readFileSync(firstPath, 'utf8')).toBe(firstSource);
    expect(readFileSync(secondPath, 'utf8')).toBe('concurrent edit');
    expect(
      readdirSync(directory).filter((name) => name.includes('.strelit-')),
    ).toEqual([]);
  });

  it('does not overwrite a file changed after its publication check', () => {
    const directory = mkdtempSync(
      join(tmpdir(), 'strelit-migration-publication-race-'),
    );
    temporaryDirectories.push(directory);
    const firstPath = join(directory, 'a.json');
    writeFileSync(
      firstPath,
      JSON.stringify({
        root: { type: 'component', componentName: 'first' },
      }),
    );
    const preloadPath = join(directory, 'change-before-publication.cjs');
    writeFileSync(
      preloadPath,
      `const fs = require('node:fs');
const path = require('node:path');
const linkSync = fs.linkSync;
fs.linkSync = (source, destination) => {
  if (path.basename(destination) === 'a.json' && source.includes('-next-')) {
    fs.writeFileSync(destination, 'concurrent edit');
  }
  return linkSync(source, destination);
};
`,
    );

    expect(() =>
      execFileSync(
        process.execPath,
        [migrationScript, '--target', directory, '--from', 'v1', '--write'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            NODE_OPTIONS: `--require=${preloadPath}`,
          },
        },
      ),
    ).toThrow(/stale migration plan|concurrent/u);

    expect(readFileSync(firstPath, 'utf8')).toBe('concurrent edit');
  });

  it('preserves a rollback backup when restoration itself fails', () => {
    const directory = mkdtempSync(
      join(tmpdir(), 'strelit-migration-recovery-'),
    );
    temporaryDirectories.push(directory);
    const firstPath = join(directory, 'a.json');
    const secondPath = join(directory, 'b.json');
    const firstSource = JSON.stringify({
      root: { type: 'component', componentName: 'first' },
    });
    writeFileSync(firstPath, firstSource);
    writeFileSync(
      secondPath,
      JSON.stringify({
        root: { type: 'component', componentName: 'second' },
      }),
    );
    const preloadPath = join(directory, 'fail-replacement-and-rollback.cjs');
    writeFileSync(
      preloadPath,
      `const fs = require('node:fs');
const path = require('node:path');
const linkSync = fs.linkSync;
let publicationFailed = false;
fs.linkSync = (source, destination) => {
  if (path.basename(destination) === 'b.json' && source.includes('-next-')) {
    publicationFailed = true;
    throw new Error('injected replacement failure');
  }
  if (publicationFailed && path.basename(destination) === 'a.json') {
    throw new Error('injected rollback failure');
  }
  return linkSync(source, destination);
};
`,
    );

    expect(() =>
      execFileSync(
        process.execPath,
        [migrationScript, '--target', directory, '--from', 'v1', '--write'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            NODE_OPTIONS: `--require=${preloadPath}`,
          },
        },
      ),
    ).toThrow(/rollback was incomplete/);

    const recoveryBackup = readdirSync(directory).find(
      (name) =>
        name.startsWith('.a.json.strelit-') && name.includes('-backup-'),
    );
    expect(recoveryBackup).toBeDefined();
    expect(readFileSync(join(directory, recoveryBackup!), 'utf8')).toBe(
      firstSource,
    );
    expect(readFileSync(firstPath, 'utf8')).toContain('"componentType"');
  });

  it('preserves concurrent edits made before stale-plan rollback', () => {
    const directory = mkdtempSync(
      join(tmpdir(), 'strelit-migration-concurrent-rollback-'),
    );
    temporaryDirectories.push(directory);
    const firstPath = join(directory, 'a.json');
    const secondPath = join(directory, 'b.json');
    writeFileSync(
      firstPath,
      JSON.stringify({ root: { type: 'component', componentName: 'first' } }),
    );
    writeFileSync(
      secondPath,
      JSON.stringify({ root: { type: 'component', componentName: 'second' } }),
    );
    const preloadPath = join(directory, 'concurrent-rollback.cjs');
    writeFileSync(
      preloadPath,
      `const fs = require('node:fs');
const path = require('node:path');
const linkSync = fs.linkSync;
fs.linkSync = (source, destination) => {
  if (path.basename(destination) === 'a.json' && source.includes('-next-')) {
    const result = linkSync(source, destination);
    fs.writeFileSync(destination, 'concurrent edit to a');
    fs.writeFileSync(path.join(path.dirname(destination), 'b.json'), 'concurrent edit to b');
    return result;
  }
  return linkSync(source, destination);
};
`,
    );

    expect(() =>
      execFileSync(
        process.execPath,
        [migrationScript, '--target', directory, '--from', 'v1', '--write'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            NODE_OPTIONS: `--require=${preloadPath}`,
          },
        },
      ),
    ).toThrow(/rollback was incomplete/);

    expect(readFileSync(firstPath, 'utf8')).toBe('concurrent edit to a');
    expect(readFileSync(secondPath, 'utf8')).toBe('concurrent edit to b');
    expect(
      readdirSync(directory).some(
        (name) =>
          name.startsWith('.a.json.strelit-') && name.includes('-backup-'),
      ),
    ).toBe(true);
  });

  it('migrates standalone item JSON without dropping its wrapper or children', () => {
    const filePath = createFixture(
      JSON.stringify({
        type: 'row',
        width: 75,
        content: [
          { type: 'component', componentName: 'editor' },
          { type: 'component', componentName: 'preview' },
        ],
      }),
      'item.json',
    );

    migrate(filePath, ['--from', 'v1']);
    const migrated = JSON.parse(readFileSync(filePath, 'utf8')) as {
      type: string;
      size: string;
      content: Array<{ componentType: string }>;
    };

    expect(migrated.type).toBe('row');
    expect(migrated.size).toBe('75%');
    expect(migrated.content.map((item) => item.componentType)).toEqual([
      'editor',
      'preview',
    ]);
  });

  it('leaves component-shaped non-layout JSON unchanged', () => {
    const source = JSON.stringify({
      type: 'component',
      componentName: 'Button',
      width: 320,
      height: 200,
    });
    const filePath = createFixture(source, 'metadata.json');

    migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);

    migrate(filePath, ['--from', 'v1']);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
  });

  it('leaves unrelated empty-popout metadata unchanged', () => {
    const source = JSON.stringify({
      openPopouts: [],
      componentName: 'application-dialog',
    });
    const filePath = createFixture(source, 'metadata.json');

    migrate(filePath);

    expect(readFileSync(filePath, 'utf8')).toBe(source);
  });

  it('migrates a componentName-only item in explicit v1 mode', () => {
    const filePath = createFixture(
      JSON.stringify({ type: 'component', componentName: 'editor' }),
      'item.json',
    );

    migrate(filePath, ['--from', 'v1']);

    expect(JSON.parse(readFileSync(filePath, 'utf8'))).toEqual({
      type: 'component',
      componentType: 'editor',
    });
  });

  it('migrates BOM-prefixed saved layouts into valid JSON', () => {
    const filePath = createFixture(
      `\ufeff${JSON.stringify({
        root: { type: 'component', componentName: 'editor' },
      })}`,
      'layout.json',
    );

    migrate(filePath, ['--from', 'v1']);

    expect(JSON.parse(readFileSync(filePath, 'utf8'))).toEqual({
      root: { type: 'component', componentType: 'editor' },
    });
  });

  it('reports malformed saved-layout structures instead of silently normalizing them', () => {
    const source = JSON.stringify({
      settings: false,
      root: {
        type: 'component',
        componentName: 'editor',
        width: 'wide',
        hasHeaders: true,
        header: false,
      },
      openPopouts: 'invalid',
    });
    const filePath = createFixture(source, 'layout.json');

    const output = migrate(filePath, ['--from', 'v1']);

    expect(output).toContain('has a non-numeric legacy size');
    expect(output).toContain('header is not an object');
    expect(output).toContain('settings is not an object');
    expect(output).toContain('openPopouts is not an array');
    expect(readFileSync(filePath, 'utf8')).toBe(source);
  });

  it('migrates numeric sizing from the original v2 demo layout pattern', () => {
    const filePath = createFixture(`
import { ItemType, LayoutConfig } from 'golden-layout';

const demoLayout: LayoutConfig = {
  dimensions: { minItemWidth: 250 },
  root: {
    type: ItemType.row,
    content: [
      {
        type: ItemType.component,
        componentType: 'editor',
        width: 30,
        minWidth: 120,
      },
      {
        type: ItemType.column,
        height: 70,
        content: [],
      },
    ],
  },
};

const componentState = { minItemWidth: 12 };
`);

    const output = migrate(filePath, ['--from', 'v2']);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain("from 'strelit-ui-kit'");
    expect(migrated).toContain("size: '30%'");
    expect(migrated).toContain("minSize: '120px'");
    expect(migrated).toContain("defaultMinItemWidth: '250px'");
    expect(migrated).toContain("size: '70%'");
    expect(migrated).not.toContain('dimensions: { minItemWidth:');
    expect(migrated).not.toContain('width: 30');
    expect(migrated).not.toContain('minWidth: 120');
    expect(migrated).not.toContain('height: 70');
    expect(migrated).toContain('componentState = { minItemWidth: 12 }');
    expect(output).not.toContain(
      'item width/height fields must become size strings',
    );
  });

  it('migrates layout literals through nullable and utility type wrappers', () => {
    const filePath = createFixture(`
import { LayoutConfig } from 'golden-layout';

const nullableLayout: LayoutConfig | undefined = {
  root: { type: 'component', componentName: 'nullable-editor' },
};
const readonlyLayout: Readonly<LayoutConfig> = {
  root: { type: 'component', componentName: 'readonly-editor' },
};
`);

    migrate(filePath, ['--from', 'v1']);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain("componentType: 'nullable-editor'");
    expect(migrated).toContain("componentType: 'readonly-editor'");
    expect(migrated).not.toContain('componentName');
  });

  it('does not rewrite unrelated dimensions or duplicate modern defaults', () => {
    const filePath = createFixture(`
import { LayoutConfig } from 'golden-layout';

const chart = {
  dimensions: { minItemWidth: 12 },
};
const layout: LayoutConfig = {
  dimensions: { defaultMinItemWidth: '30px', minItemWidth: 10 },
  root: { type: 'component', componentType: 'editor' },
};
`);

    const output = migrate(filePath, ['--from', 'v2']);
    const migrated = readFileSync(filePath, 'utf8');

    expect(migrated).toContain('dimensions: { minItemWidth: 12 }');
    expect(migrated).toContain(
      "dimensions: { defaultMinItemWidth: '30px', minItemWidth: 10 }",
    );
    expect(migrated.match(/defaultMinItemWidth/g)).toHaveLength(1);
    expect(output).toContain('removed config fields must be converted');
  });

  it('flags v1-only framework and nested-stack layouts', () => {
    const filePath = createFixture(
      JSON.stringify({
        content: [
          {
            type: 'stack',
            content: [
              {
                type: 'row',
                content: [
                  {
                    type: 'react-component',
                    componentName: 'legacy-react-panel',
                  },
                ],
              },
            ],
          },
        ],
      }),
      'v1-layout.json',
    );

    const output = migrate(filePath, ['--from', 'v1']);

    expect(output).toContain('modern framework adapter');
    expect(output).toContain('nested stack content and requires redesign');
  });

  it.each(['v1-consumer.ts', 'v2-consumer.ts', 'v2-api-demo.ts'])(
    'compiles the migrated %s fixture against Strelit',
    (fixtureName) => {
      compileFixture(fixtureName);
    },
    180_000,
  );
});
