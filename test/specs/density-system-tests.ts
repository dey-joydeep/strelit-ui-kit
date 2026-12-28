// @vitest-environment node

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import autoprefixer from 'autoprefixer';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const less = createRequire(import.meta.url)('less') as {
  render: (
    input: string,
    opts?: { filename?: string },
  ) => Promise<{ css: string }>;
};

const DENSITY_MODES = ['compact', 'comfortable', 'spacious'] as const;
type DensityMode = (typeof DENSITY_MODES)[number];

const THEME_FILES = [
  'light',
  'dark',
  'borderless-dark',
  'soda',
  'translucent',
].map((name) => `src/less/themes/strelit-${name}-theme.less`);

const DENSITY_TOKENS = [
  '--strelit-header-height',
  '--strelit-tab-height',
  '--strelit-tab-font-size',
  '--strelit-tab-padding-x',
  '--strelit-tab-padding-right',
  '--strelit-tab-gap',
  '--strelit-control-size',
  '--strelit-close-tab-size',
  '--strelit-splitter-size',
] as const;

async function compileWithPostcss(relativePath: string) {
  const fullPath = resolve(relativePath);
  const { css } = await less.render(readFileSync(fullPath, 'utf8'), {
    filename: fullPath,
  });
  return postcss([autoprefixer]).process(css, { from: fullPath });
}

function parseBlockTokens(css: string, selectorPattern: RegExp) {
  const match = css.match(selectorPattern);
  if (match === null) {
    throw new Error(`Missing CSS block for ${String(selectorPattern)}`);
  }
  const tokens = new Map<string, string>();
  for (const decl of match[1].matchAll(
    /(--strelit-[a-z0-9-]+)\s*:\s*([^;]+);/gu,
  )) {
    tokens.set(decl[1], decl[2].trim());
  }
  return tokens;
}

function parsePx(value: string | undefined, label: string): number {
  if (value === undefined) {
    throw new Error(`Missing token value for ${label}`);
  }
  const match = /^(\d+(?:\.\d+)?)px$/u.exec(value);
  if (match === null) {
    throw new Error(`Expected px value for ${label}, received "${value}"`);
  }
  return Number(match[1]);
}

describe('Density system CSS tokens and theme compatibility', () => {
  it('defines all three density selectors and matching default/comfortable values in compiled base CSS', async () => {
    const compiled = await compileWithPostcss('src/less/strelit-base.less');
    expect(compiled.warnings()).toHaveLength(0);
    const css = compiled.css;

    const defaults = parseBlockTokens(css, /:where\(:root\)\s*\{([^}]*)\}/u);
    const byMode = new Map<DensityMode, Map<string, string>>();
    for (const mode of DENSITY_MODES) {
      const pattern = new RegExp(
        `\\[data-strelit-density=['"]${mode}['"]\\]\\s*\\{([^}]*)\\}`,
        'u',
      );
      byMode.set(mode, parseBlockTokens(css, pattern));
    }

    const comfortable = byMode.get('comfortable')!;
    const compact = byMode.get('compact')!;
    const spacious = byMode.get('spacious')!;

    for (const token of DENSITY_TOKENS) {
      expect(defaults.has(token), `default missing ${token}`).toBe(true);
      expect(compact.has(token), `compact missing ${token}`).toBe(true);
      expect(comfortable.has(token), `comfortable missing ${token}`).toBe(true);
      expect(spacious.has(token), `spacious missing ${token}`).toBe(true);
      expect(comfortable.get(token)).toBe(defaults.get(token));

      const compactPx = parsePx(compact.get(token), `compact ${token}`);
      const comfortablePx = parsePx(
        comfortable.get(token),
        `comfortable ${token}`,
      );
      const spaciousPx = parsePx(spacious.get(token), `spacious ${token}`);

      expect(compactPx, `${token}: compact < comfortable`).toBeLessThan(
        comfortablePx,
      );
      expect(comfortablePx, `${token}: comfortable < spacious`).toBeLessThan(
        spaciousPx,
      );
    }

    expect(defaults.get('--strelit-header-height')).toBe('20px');
    expect(defaults.get('--strelit-tab-height')).toBe('14px');
    expect(defaults.get('--strelit-tab-font-size')).toBe('12px');
    expect(defaults.get('--strelit-control-size')).toBe('18px');
    expect(defaults.get('--strelit-close-tab-size')).toBe('11px');
    expect(defaults.get('--strelit-splitter-size')).toBe('5px');
  });

  it('compiles all 5 themes using density custom properties with preserved defaults', async () => {
    for (const themePath of THEME_FILES) {
      const result = await compileWithPostcss(themePath);
      expect(result.warnings()).toHaveLength(0);
      expect(result.css).toMatch(
        /\.lm_header\s*\{[^}]*height:\s*var\(--strelit-header-height,\s*(?:20|28)px\);/u,
      );
      if (themePath.endsWith('strelit-soda-theme.less')) {
        const rootTokens = parseBlockTokens(
          result.css,
          /:where\(:root\)\s*\{([^}]*)\}/u,
        );
        expect(rootTokens.get('--strelit-header-height')).toBe('28px');
        expect(rootTokens.get('--strelit-tab-gap')).toBe('0');
        expect(result.css).toContain('var(--strelit-tab-gap, 0)');
      } else {
        expect(result.css).toContain('var(--strelit-tab-gap, 2px)');
      }
    }
  });

  it('keeps SCSS base density tokens and var-theme aligned with LESS base', () => {
    const lessBase = readFileSync(
      resolve('src/less/strelit-base.less'),
      'utf8',
    );
    const scssBase = readFileSync(
      resolve('src/scss/strelit-base.scss'),
      'utf8',
    );
    const scssVarTheme = readFileSync(
      resolve('src/scss/themes/_strelit-var-theme.scss'),
      'utf8',
    );

    const lessDefaults = parseBlockTokens(
      lessBase,
      /:where\(:root\)\s*\{([^}]*)\}/u,
    );
    const scssDefaults = parseBlockTokens(
      scssBase,
      /:where\(:root\)\s*\{([^}]*)\}/u,
    );
    for (const token of DENSITY_TOKENS) {
      expect(scssDefaults.get(token), `scss default ${token}`).toBe(
        lessDefaults.get(token),
      );
    }

    for (const mode of DENSITY_MODES) {
      const pattern = new RegExp(
        `\\[data-strelit-density=['"]${mode}['"]\\]\\s*\\{([^}]*)\\}`,
        'u',
      );
      const lessBlock = parseBlockTokens(lessBase, pattern);
      const scssBlock = parseBlockTokens(scssBase, pattern);
      for (const token of DENSITY_TOKENS) {
        expect(scssBlock.get(token), `scss ${mode} ${token}`).toBe(
          lessBlock.get(token),
        );
      }
    }

    expect(scssBase).toContain('[data-strelit-density]');
    expect(scssVarTheme).toContain(
      'height: var(--strelit-header-height, 20px);',
    );
    expect(scssVarTheme).toContain(
      'margin-right: var(--strelit-tab-gap, 2px);',
    );
    expect(scssVarTheme).toContain('--strelit-splitter-paint:');
    expect(lessBase).toContain('background: transparent !important;');
    expect(scssBase).toContain('background: transparent !important;');
    expect(lessBase).toContain('> * > .lm_content');
    expect(scssBase).toContain('> * > .lm_content');
  });

  it('wires --strelit-splitter-paint on all 5 themes for density splitter rendering', async () => {
    for (const themePath of THEME_FILES) {
      const result = await compileWithPostcss(themePath);
      expect(result.warnings()).toHaveLength(0);
      expect(result.css).toMatch(
        /\.lm_splitter\s*\{[^}]*--strelit-splitter-paint:\s*var\(--strelit-splitter-bg,/u,
      );
      expect(result.css).toMatch(
        /\.lm_splitter:hover[^{]*\{[^}]*--strelit-splitter-paint:\s*var\(--strelit-splitter-hover-bg,/u,
      );
    }
  });
});
