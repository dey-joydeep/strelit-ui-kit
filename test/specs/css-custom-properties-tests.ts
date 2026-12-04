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

const THEME_FILES = 'light dark borderless-dark soda translucent'
  .split(' ')
  .map((name) => `src/less/themes/strelit-${name}-theme.less`);

const REQUIRED_LM_CLASSES =
  '.lm_root .lm_item .lm_content .lm_header .lm_tab .lm_splitter .lm_stack .lm_dragProxy .lm_dropTargetIndicator .lm_maximised .lm_popin'.split(
    ' ',
  );

const REQUIRED_VAR_THEME_TOKENS = (
  '--strelit-surface-bg --strelit-content-bg --strelit-popin-border-color ' +
  '--strelit-tab-active-color --strelit-drop-target-outline-color --strelit-splitter-hover-bg ' +
  '--strelit-tab-color --strelit-tab-bg --strelit-header-selected-bg ' +
  '--strelit-transition-border-color --strelit-icon-color --strelit-tab-focused-bg ' +
  '--strelit-drag-proxy-shadow --strelit-drop-target-shadow --strelit-drop-target-inner-bg ' +
  '--strelit-splitter-bg --strelit-splitter-hover-opacity --strelit-tab-active-bg ' +
  '--strelit-tab-font-family --strelit-tab-font-size --strelit-close-tab-size ' +
  '--strelit-header-maximised-bg --strelit-transition-bg --strelit-popin-bg'
).split(' ');

async function compileWithPostcss(relativePath: string) {
  const fullPath = resolve(relativePath);
  const { css } = await less.render(readFileSync(fullPath, 'utf8'), {
    filename: fullPath,
  });
  return postcss([autoprefixer]).process(css, { from: fullPath });
}

describe('CSS custom properties and containment', () => {
  it('compiles strelit-base.less via Less + PostCSS with --strelit-* tokens, containment, and .lm_* classes', async () => {
    const result = await compileWithPostcss('src/less/strelit-base.less');
    expect(result.warnings()).toHaveLength(0);
    for (const expected of [
      ':where(:root)',
      '--strelit-z-header: 1;',
      '--strelit-z-splitter: 2;',
      '--strelit-z-tabdropdown: 5;',
      '--strelit-z-maximised: 40;',
      '--strelit-z-popin: 9999;',
      '--strelit-icon-color: #ffffff;',
      ...REQUIRED_LM_CLASSES,
    ]) {
      expect(result.css).toContain(expected);
    }
    expect(result.css).toMatch(/\.lm_item\s*\{[^}]*contain:\s*style;/u);
    expect(result.css).toMatch(
      /\.lm_content\s*\{[^}]*contain:\s*layout style;/u,
    );
    expect(result.css).not.toMatch(/contain:\s*(?:size|strict)\b/u);
    expect(result.css).not.toContain('content-visibility: auto');
  });

  it('compiles all 5 themes via Less + PostCSS with --strelit-* tokens and concrete fallbacks', async () => {
    for (const themePath of THEME_FILES) {
      const result = await compileWithPostcss(themePath);
      expect(result.warnings()).toHaveLength(0);
      for (const expected of [
        ':where(:root)',
        '--strelit-icon-color:',
        '--strelit-surface-bg:',
        '--strelit-content-bg:',
        '--strelit-splitter-bg:',
        '--strelit-splitter-hover-bg:',
        'var(--strelit-icon-color,',
        'var(--strelit-surface-bg,',
        'var(--strelit-content-bg,',
      ]) {
        expect(result.css).toContain(expected);
      }
      if (themePath.endsWith('strelit-soda-theme.less')) {
        expect(result.css).toMatch(
          /--strelit-header-side-bg:\s*linear-gradient\(to right,/u,
        );
        expect(result.css).toMatch(
          /\.lm_stack\.lm_left\s+\.lm_header[\s\S]*?var\(--strelit-header-side-bg,\s*linear-gradient\(to right,/u,
        );
      }
    }
  });

  it('keeps SCSS base and var-theme synchronized with full --strelit-* token coverage and containment', () => {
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
    const extractTokens = (css: string) =>
      Array.from(css.matchAll(/(--strelit-[a-z0-9-]+):/gu), (m) => m[1]);
    const lessTokens = extractTokens(lessBase);
    expect(lessTokens.length).toBeGreaterThan(20);
    expect(extractTokens(scssBase)).toEqual(lessTokens);
    expect(scssBase).toMatch(/\.lm_item\s*\{\s*contain:\s*style;/u);
    expect(scssBase).toMatch(/\.lm_content\s*\{[^}]*contain:\s*layout style;/u);
    expect(scssVarTheme).toMatch(
      /:where\(:root\)\s*\{[\s\S]*--strelit-surface-bg:\s*initial;/u,
    );
    expect(scssVarTheme).toMatch(
      /var\(\s*--strelit-surface-bg,\s*var\(--color-layout-base-bkgd,\s*#000000\)\s*\)/u,
    );
    for (const token of REQUIRED_VAR_THEME_TOKENS) {
      expect(scssVarTheme).toContain(token);
    }
  });
});
