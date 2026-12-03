import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface MinimatchLike {
  readonly comment?: boolean;
  readonly isWindows?: boolean;
  readonly options?: Record<string, unknown>;
  readonly preserveMultipleSlashes?: boolean;
  readonly set: ReadonlyArray<ReadonlyArray<unknown>>;
  matchOne?(
    file: readonly string[],
    pattern: readonly unknown[],
    partial?: boolean,
  ): boolean;
}

interface MinimatchConstructorLike {
  new (pattern: string, options?: Record<string, unknown>): MinimatchLike;
  prototype: {
    matchOne?: (
      file: readonly string[],
      pattern: readonly unknown[],
      partial?: boolean,
    ) => boolean;
  };
}

interface MinimatchModuleLike {
  readonly GLOBSTAR: symbol;
  readonly Minimatch: MinimatchConstructorLike;
}

interface CompatPluginModule {
  createMatchOne(
    globstar: symbol,
  ): (
    this: MinimatchLike,
    file: readonly string[],
    pattern: readonly unknown[],
    partial?: boolean,
  ) => boolean;
  installMinimatchOneCompat(minimatchModule: unknown): boolean;
  load(): Promise<void>;
}

const require = createRequire(import.meta.url);
const compatPluginPath = resolve(
  process.cwd(),
  'scripts/typedoc-minimatch-compat.js',
);
const compatPlugin = require(compatPluginPath) as CompatPluginModule;

function createSyntheticMinimatchModule(
  existingMatchOne?: MinimatchConstructorLike['prototype']['matchOne'],
): MinimatchModuleLike {
  const GLOBSTAR = Symbol('globstar');
  class SyntheticMinimatch implements MinimatchLike {
    readonly comment: boolean;
    readonly isWindows: boolean;
    readonly options: Record<string, unknown>;
    readonly preserveMultipleSlashes: boolean;
    readonly set: ReadonlyArray<ReadonlyArray<unknown>> = [];
    declare matchOne?: MinimatchLike['matchOne'];

    constructor(_pattern: string, options: Record<string, unknown> = {}) {
      this.options = options;
      this.isWindows = options.platform === 'win32';
      this.preserveMultipleSlashes = Boolean(options.preserveMultipleSlashes);
      this.comment = Boolean(options.comment);
    }
  }
  if (existingMatchOne !== undefined) {
    SyntheticMinimatch.prototype.matchOne = existingMatchOne;
  }
  return { GLOBSTAR, Minimatch: SyntheticMinimatch };
}

describe('typedoc-minimatch-compat plugin', () => {
  it('installs non-enumerable matchOne idempotently and rejects invalid modules', () => {
    const fakeModule = createSyntheticMinimatchModule();
    expect(compatPlugin.installMinimatchOneCompat(fakeModule)).toBe(true);
    expect(compatPlugin.installMinimatchOneCompat(fakeModule)).toBe(false);

    const descriptor = Object.getOwnPropertyDescriptor(
      fakeModule.Minimatch.prototype,
      'matchOne',
    );
    expect(descriptor?.enumerable).toBe(false);
    expect(typeof descriptor?.value).toBe('function');

    const preserved = () => true;
    const withExisting = createSyntheticMinimatchModule(preserved);
    expect(compatPlugin.installMinimatchOneCompat(withExisting)).toBe(false);
    expect(withExisting.Minimatch.prototype.matchOne).toBe(preserved);

    expect(() => compatPlugin.installMinimatchOneCompat(null)).toThrow(
      TypeError,
    );
    expect(() =>
      compatPlugin.installMinimatchOneCompat({ Minimatch: () => undefined }),
    ).toThrow(TypeError);
  });

  it('patches both CJS and ESM minimatch v11 graphs via load() for TypeDoc globs', async () => {
    await compatPlugin.load();

    const cjsMinimatch = require('minimatch') as unknown as MinimatchModuleLike;
    const esmMinimatch =
      (await import('minimatch')) as unknown as MinimatchModuleLike;

    expect(typeof cjsMinimatch.Minimatch.prototype.matchOne).toBe('function');
    expect(typeof esmMinimatch.Minimatch.prototype.matchOne).toBe('function');

    const globPattern = new esmMinimatch.Minimatch('./src/**/*.ts');
    expect(
      globPattern.set.some((row) =>
        globPattern.matchOne!(['.', 'src', 'ts'], row, true),
      ),
    ).toBe(true);
    expect(
      globPattern.set.some((row) =>
        globPattern.matchOne!(['.', 'src', '.git'], row, true),
      ),
    ).toBe(false);
    expect(
      globPattern.set.some((row) =>
        globPattern.matchOne!(['.', 'src', 'ts', 'index.ts'], row, false),
      ),
    ).toBe(true);
    expect(
      globPattern.set.some((row) =>
        globPattern.matchOne!(['.', 'other', 'index.ts'], row, true),
      ),
    ).toBe(false);
  });

  it('supports partial traversal, dotfile rules, level-2 resolution, and Windows roots', () => {
    const fakeModule = createSyntheticMinimatchModule();
    compatPlugin.installMinimatchOneCompat(fakeModule);
    const { GLOBSTAR, Minimatch } = fakeModule;

    const regexMatcher = {
      test(segment: string): boolean {
        return segment.endsWith('.ts');
      },
    };
    const globInstance = new Minimatch('**', { dot: false });
    expect(
      globInstance.matchOne!(
        ['src', 'ts'],
        ['src', GLOBSTAR, regexMatcher],
        false,
      ),
    ).toBe(false);
    expect(
      globInstance.matchOne!(
        ['src', 'ts'],
        ['src', GLOBSTAR, regexMatcher],
        true,
      ),
    ).toBe(true);
    expect(
      globInstance.matchOne!(
        ['src', '.hidden'],
        ['src', GLOBSTAR, regexMatcher],
        true,
      ),
    ).toBe(false);
    expect(
      new Minimatch('**', { dot: true }).matchOne!(
        ['src', '.hidden'],
        ['src', GLOBSTAR, regexMatcher],
        true,
      ),
    ).toBe(true);

    expect(
      new Minimatch('**', { optimizationLevel: 2 }).matchOne!(
        ['src', 'ignored', '..', 'index.ts'],
        ['src', 'index.ts'],
        false,
      ),
    ).toBe(true);

    const winInstance = new Minimatch('**', { platform: 'win32' });
    expect(
      winInstance.matchOne!(
        ['C:', 'repo', 'src'],
        ['c:', 'repo', 'src', 'index.ts'],
        true,
      ),
    ).toBe(true);
    expect(
      winInstance.matchOne!(
        ['', '', 'server', 'share', 'src'],
        ['', '', 'SERVER', 'SHARE', GLOBSTAR, 'index.ts'],
        true,
      ),
    ).toBe(true);
  });

  it('rejects malformed receivers, arguments, and unsupported pattern segments', () => {
    const fakeModule = createSyntheticMinimatchModule();
    compatPlugin.installMinimatchOneCompat(fakeModule);
    const matchOne = fakeModule.Minimatch.prototype.matchOne!;
    const instance = new fakeModule.Minimatch('src');

    expect(() =>
      matchOne.call(null as unknown as MinimatchLike, ['src'], ['src']),
    ).toThrow(TypeError);
    expect(() =>
      instance.matchOne!('src' as unknown as string[], ['src']),
    ).toThrow(TypeError);
    expect(() =>
      instance.matchOne!([123 as unknown as string], ['src']),
    ).toThrow(TypeError);
    expect(() => instance.matchOne!(['src'], [42])).toThrow(TypeError);
    expect(
      new fakeModule.Minimatch('#c', { comment: true }).matchOne!(
        ['#c'],
        ['#c'],
      ),
    ).toBe(false);
  });
});
