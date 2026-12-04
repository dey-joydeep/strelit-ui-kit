// @vitest-environment node

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import autoprefixer from 'autoprefixer';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

interface LessCompiler {
  render: (
    input: string,
    options?: { filename?: string },
  ) => Promise<{ css: string }>;
}

const require = createRequire(import.meta.url);
const less = require('less') as LessCompiler;

const THEME_FILES = [
  'src/less/themes/strelit-light-theme.less',
  'src/less/themes/strelit-dark-theme.less',
  'src/less/themes/strelit-borderless-dark-theme.less',
  'src/less/themes/strelit-soda-theme.less',
  'src/less/themes/strelit-translucent-theme.less',
] as const;

const REQUIRED_LM_CLASSES = [
  '.lm_root',
  '.lm_item',
  '.lm_content',
  '.lm_header',
  '.lm_tab',
  '.lm_splitter',
  '.lm_stack',
  '.lm_dragProxy',
  '.lm_dropTargetIndicator',
  '.lm_maximised',
  '.lm_popin',
] as const;

const REQUIRED_VAR_THEME_TOKENS = [
  '--strelit-surface-bg',
  '--strelit-content-bg',
  '--strelit-popin-border-color',
  '--strelit-tab-active-color',
  '--strelit-drop-target-outline-color',
  '--strelit-splitter-hover-bg',
  '--strelit-tab-color',
  '--strelit-tab-bg',
  '--strelit-header-selected-bg',
  '--strelit-transition-border-color',
  '--strelit-icon-color',
  '--strelit-tab-focused-bg',
  '--strelit-drag-proxy-shadow',
  '--strelit-drop-target-shadow',
  '--strelit-drop-target-inner-bg',
  '--strelit-splitter-bg',
  '--strelit-splitter-hover-opacity',
  '--strelit-header-height',
  '--strelit-tab-font-family',
  '--strelit-tab-font-size',
  '--strelit-close-tab-size',
  '--strelit-header-maximised-bg',
  '--strelit-transition-bg',
  '--strelit-popin-bg',
] as const;

async function compileWithPostcss(relativePath: string) {
  const fullPath = resolve(relativePath);
  const source = readFileSync(fullPath, 'utf8');
  const lessOutput = await less.render(source, { filename: fullPath });
  const prefixed = await postcss([autoprefixer]).process(lessOutput.css, {
    from: fullPath,
  });
  return {
    css: prefixed.css,
    warnings: prefixed.warnings(),
  };
}

describe('CSS custom properties and containment', () => {
  it('compiles strelit-base.less via Less + PostCSS with --strelit-* tokens, containment, and .lm_* classes', async () => {
    const { css, warnings } = await compileWithPostcss(
      'src/less/strelit-base.less',
    );

    expect(warnings).toHaveLength(0);
    expect(css).toContain(':where(:root)');
    expect(css).toContain('--strelit-header-height: 20px;');
    expect(css).toContain('--strelit-z-header: 1;');
    expect(css).toContain('--strelit-z-splitter: 2;');
    expect(css).toContain('--strelit-z-tabdropdown: 5;');
    expect(css).toContain('--strelit-z-maximised: 40;');
    expect(css).toContain('--strelit-z-popin: 9999;');
    expect(css).toContain('--strelit-icon-color: #ffffff;');

    for (const className of REQUIRED_LM_CLASSES) {
      expect(css).toContain(className);
    }

    expect(css).toMatch(/\.lm_item\s*\{[^}]*contain:\s*style;/u);
    expect(css).toMatch(/\.lm_content\s*\{[^}]*contain:\s*layout style;/u);
    expect(css).not.toMatch(/contain:\s*(?:size|strict)\b/u);
    expect(css).not.toContain('content-visibility: auto');
  });

  it('compiles all 5 themes via Less + PostCSS with --strelit-* tokens and concrete fallbacks', async () => {
    for (const themePath of THEME_FILES) {
      const { css, warnings } = await compileWithPostcss(themePath);

      expect(warnings).toHaveLength(0);
      expect(css).toContain(':where(:root)');
      expect(css).toContain('--strelit-icon-color:');
      expect(css).toContain('--strelit-surface-bg:');
      expect(css).toContain('--strelit-content-bg:');
      expect(css).toContain('--strelit-header-height:');
      expect(css).toContain('--strelit-splitter-bg:');
      expect(css).toContain('--strelit-splitter-hover-bg:');
      expect(css).toContain('var(--strelit-icon-color,');
      expect(css).toContain('var(--strelit-surface-bg,');
      expect(css).toContain('var(--strelit-content-bg,');

      if (themePath.endsWith('strelit-soda-theme.less')) {
        expect(css).toMatch(
          /--strelit-header-side-bg:\s*linear-gradient\(to right,/u,
        );
        expect(css).toMatch(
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

    const lessTokens = Array.from(
      lessBase.matchAll(/(--strelit-[a-z0-9-]+):/gu),
      (match) => match[1],
    );
    const scssTokens = Array.from(
      scssBase.matchAll(/(--strelit-[a-z0-9-]+):/gu),
      (match) => match[1],
    );

    expect(lessTokens.length).toBeGreaterThan(20);
    expect(scssTokens).toEqual(lessTokens);

    expect(scssBase).toMatch(/\.lm_item\s*\{\s*contain:\s*style;/u);
    expect(scssBase).toMatch(/\.lm_content\s*\{[^}]*contain:\s*layout style;/u);

    for (const token of REQUIRED_VAR_THEME_TOKENS) {
      expect(scssVarTheme).toContain(token);
    }
  });
});
