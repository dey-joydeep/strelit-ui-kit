# Migrate raw stylesheet imports to compiled CSS

Strelit UI Kit deprecates `strelit-ui-kit/dist/less/*` and
`strelit-ui-kit/dist/scss/*` in 2.1.0. Both paths remain available throughout
2.x. Removal requires maintainer approval for a future major release.

## Load the base and a theme

```ts
import 'strelit-ui-kit/dist/css/strelit-base.css';
import 'strelit-ui-kit/dist/css/themes/strelit-dark-theme.css';
import './workspace.css';
```

If you use JSR `@strelit/core` for the TypeScript API, install the matching
version of `strelit-ui-kit` from npm and use the same stylesheet imports.
The JSR package contains the API source. The npm package supplies the CSS.
Load the base, theme, and applicable overrides in popout documents as well.

All paths in the table are relative to `strelit-ui-kit/dist/`.

| Raw path                                                       | Compiled CSS                                                                              |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `less/strelit-base.less` or `scss/strelit-base.scss`           | `css/strelit-base.css`                                                                    |
| `less/themes/strelit-borderless-dark-theme.less`               | `css/themes/strelit-borderless-dark-theme.css`                                            |
| `less/themes/strelit-dark-theme.less`                          | `css/themes/strelit-dark-theme.css`                                                       |
| `less/themes/strelit-light-theme.less`                         | `css/themes/strelit-light-theme.css`                                                      |
| `less/themes/strelit-soda-theme.less`                          | `css/themes/strelit-soda-theme.css`                                                       |
| `less/themes/strelit-translucent-theme.less`                   | `css/themes/strelit-translucent-theme.css`                                                |
| `scss/themes/_strelit-var-theme.scss`                          | Use the base plus a built-in theme as a starting point and port its overrides manually.   |
| `less/strelit-icons.less` or `scss/themes/_strelit-icons.scss` | Built-in icons are part of the compiled themes. Port direct uses of the helpers manually. |

## Convert variable overrides

Use the properties consumed by the selected theme. A numbered Less variable
can affect several rules and can have a different role in another theme.
For example, dark `@color0` contributes to the surface, splitter, maximised
header, transition, drop target and shadows. Set each affected property
explicitly. The light theme uses `@color11` for the surface. Soda uses a
gradient combining `@color0` and `@color1`. Where a token expects a complete
background or shadow, give it the full gradient or shadow value.

```css
#workspace .lm_strelit {
  --strelit-surface-bg: #182033;
  --strelit-splitter-bg: #29344d;
  --strelit-tab-active-bg: #304362;
  --strelit-tab-font-size: 13px;
  --strelit-icon-color: #f5f7fb;
}
```

Use `:root` for overrides that should also reach overlays outside the layout
root. Use a workspace selector when the override should stay inside it.

For Less `@width4` / `@height5` and their Sass counterparts, use
`--strelit-control-size` for a shared width and height. Use
`--strelit-tab-height` for the tab use of `height2`, and
`--strelit-close-tab-size` for the built-in theme's square tab close icon.
Independent widths and heights, dropdown width and hard-coded tab shadows
need a targeted rule in application CSS. For example, place an override such
as `#workspace .lm_tabdropdown_list { width: 12rem; }` after the theme.

The Sass variable theme includes the Sass base and uses `--color-layout-*`
fallbacks. Move each value to the corresponding property in your overrides.
For example, copy `--color-layout-base-bkgd` to `--strelit-surface-bg`,
`--color-layout-single-pane-content-bkgd` to `--strelit-content-bg`, and
`--color-layout-drop-down-arrow-fore` to `--strelit-icon-color`. If both your
application and Strelit need the value, keep your application property and
reference it with `var()` from the Strelit override. Compare the result with
the old theme and port remaining selector-level differences.

## Convert mixins and preprocessor-only uses

The icon helpers expose SVG masks for close, maximise, minimise, popout, and
pop-in. For built-in controls, choose a theme and use
`--strelit-icon-color` where the theme uses it. To replace an icon or reuse a
mask on an application control, supply your own SVG and mask declarations
in application CSS.

```css
.workspace-close-icon {
  background-color: var(--strelit-icon-color, currentColor);
  -webkit-mask: url('./close.svg') center / contain no-repeat;
  mask: url('./close.svg') center / contain no-repeat;
}
```

Compiled CSS cannot provide Sass module members, Less reference imports,
mixins, or values used in preprocessor calculations. Move those inputs into
your own preprocessor files, or replace their output with CSS rules. Test the
result in the application, including active and focused tabs, splitters, and
popouts when used.
