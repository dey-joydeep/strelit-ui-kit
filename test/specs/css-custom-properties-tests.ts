// @vitest-environment node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import less from 'less';
import { describe, expect, it } from 'vitest';

const THEME_FILES = [
  'src/less/themes/strelit-light-theme.less',
  'src/less/themes/strelit-dark-theme.less',
  'src/less/themes/strelit-borderless-dark-theme.less',
  'src/less/themes/strelit-soda-theme.less',
  'src/less/themes/strelit-translucent-theme.less',
] as const;

describe('CSS custom properties and containment', () => {
  it('compiles strelit-base.less with --strelit-* tokens and safe CSS containment', async () => {
    const basePath = resolve('src/less/strelit-base.less');
    const source = readFileSync(basePath, 'utf8');
    const output = await less.render(source, { filename: basePath });

    expect(output.css).toContain(':where(:root)');
    expect(output.css).toContain('--strelit-header-height: 20px;');
    expect(output.css).toContain('--strelit-z-header: 1;');
    expect(output.css).toContain('--strelit-z-splitter: 2;');
    expect(output.css).toContain('--strelit-z-tabdropdown: 5;');
    expect(output.css).toContain('--strelit-z-maximised: 40;');
    expect(output.css).toContain('--strelit-z-popin: 9999;');
    expect(output.css).toContain('--strelit-icon-color: #ffffff;');

    expect(output.css).toMatch(/\.lm_item\s*\{[^}]*contain:\s*style;/u);
    expect(output.css).toMatch(
      /\.lm_content\s*\{[^}]*contain:\s*layout style;/u,
    );
    expect(output.css).not.toMatch(/contain:\s*(?:size|strict)\b/u);
    expect(output.css).not.toContain('content-visibility: auto');
  });

  it('compiles all 5 themes with --strelit-* tokens and concrete fallbacks', async () => {
    for (const themePath of THEME_FILES) {
      const fullPath = resolve(themePath);
      const source = readFileSync(fullPath, 'utf8');
      const output = await less.render(source, { filename: fullPath });

      expect(output.css).toContain(':where(:root)');
      expect(output.css).toContain('--strelit-icon-color:');
      expect(output.css).toContain('--strelit-surface-bg:');
      expect(output.css).toContain('--strelit-content-bg:');
      expect(output.css).toContain('--strelit-header-height:');
      expect(output.css).toContain('--strelit-splitter-bg:');
      expect(output.css).toContain('--strelit-splitter-hover-bg:');
      expect(output.css).toContain('var(--strelit-icon-color,');
      expect(output.css).toContain('var(--strelit-surface-bg,');
      expect(output.css).toContain('var(--strelit-content-bg,');
    }
  });

  it('keeps SCSS base and var-theme synchronized with --strelit-* tokens and containment', () => {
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

    expect(scssVarTheme).toContain('--strelit-surface-bg');
    expect(scssVarTheme).toContain('--strelit-content-bg');
    expect(scssVarTheme).toContain('--strelit-icon-color');
    expect(scssVarTheme).toContain('--strelit-header-height');
    expect(scssVarTheme).toContain('--strelit-splitter-hover-opacity');
  });
});
