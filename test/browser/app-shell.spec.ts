import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve('.tmp/app-shell-screenshots');
const DENSITY_MODES = ['compact', 'comfortable', 'spacious'] as const;

test('renders App Shell primitives across densities with landmarks and no overlap', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.lm_tab').first()).toBeVisible();

  try {
    await page.evaluate(() => {
      const E = window.strelitApiTestExports;
      const host = document.createElement('div');
      host.id = 'app-shell-e2e-host';
      host.style.cssText =
        'position:fixed;inset:0;z-index:99999;background:#1e1e1e;color:#f3f3f3;' +
        '--strelit-shell-bg:#1e1e1e;--strelit-shell-fg:#f3f3f3;' +
        '--strelit-shell-border-color:#3c3c3c;';
      document.body.appendChild(host);

      const content = document.createElement('main');
      content.id = 'app-shell-e2e-content';
      content.style.cssText =
        'width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:#252526;';
      content.textContent = 'Strelit Workspace Content';

      const header = new E.StrelitHeader({
        ariaLabel: 'Application header',
        start: 'Strelit UI',
        center: 'App Shell Demo',
        end: 'v2.1',
      });

      const rail = new E.StrelitActivityRail({
        ariaLabel: 'Workspace navigation',
        items: [
          { id: 'files', label: 'Files', icon: 'F', active: true },
          { id: 'search', label: 'Search', icon: 'S', badge: 3 },
          { id: 'settings', label: 'Settings', icon: 'G' },
        ],
      });

      const statusBar = new E.StrelitStatusBar({
        ariaLabel: 'Workspace status',
        items: [
          { id: 'branch', content: 'main', slot: 'start' },
          { id: 'density', content: 'compact', slot: 'center' },
          { id: 'encoding', content: 'UTF-8', slot: 'end' },
        ],
      });

      const shell = new E.StrelitAppShell({
        container: host,
        density: 'compact',
        header,
        activityRail: rail,
        content,
        statusBar,
      });

      (
        window as unknown as {
          __appShellTest?: {
            host: HTMLElement;
            shell: typeof shell;
            rail: typeof rail;
            statusBar: typeof statusBar;
          };
        }
      ).__appShellTest = { host, shell, rail, statusBar };
    });

    // Verify accessible landmarks and active rail item
    await expect(
      page.getByRole('banner', { name: 'Application header' }),
    ).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Workspace navigation' }),
    ).toBeVisible();
    await expect(
      page.getByRole('contentinfo', { name: 'Workspace status' }),
    ).toBeVisible();

    const activeItem = page.locator(
      '.strelit-activity-rail__item[data-item-id="files"]',
    );
    await expect(activeItem).toHaveAttribute('aria-current', 'page');
    await expect(activeItem).toHaveAttribute('aria-pressed', 'true');
    await expect(activeItem).toHaveClass(/strelit-activity-rail__item--active/);

    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const heights: Record<
      string,
      { header: number; rail: number; status: number }
    > = {};

    for (const mode of DENSITY_MODES) {
      await page.evaluate((density) => {
        const state = (
          window as unknown as {
            __appShellTest: {
              shell: { setDensity: (d: string) => void };
              statusBar: {
                setItem: (i: {
                  id: string;
                  content: string;
                  slot: string;
                }) => void;
              };
            };
          }
        ).__appShellTest;
        state.shell.setDensity(density);
        state.statusBar.setItem({
          id: 'density',
          content: `density: ${density}`,
          slot: 'center',
        });
      }, mode);

      await page.evaluate(
        () =>
          new Promise<void>((resolveFrame) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolveFrame()),
            );
          }),
      );

      const metrics = await page.evaluate(() => {
        const rect = (sel: string) =>
          document.querySelector(sel)!.getBoundingClientRect();
        const overlaps = (a: DOMRect, b: DOMRect) =>
          a.left < b.right - 0.5 &&
          a.right > b.left + 0.5 &&
          a.top < b.bottom - 0.5 &&
          a.bottom > b.top + 0.5;
        const shell = rect('.strelit-app-shell');
        const header = rect('.strelit-header');
        const rail = rect('.strelit-activity-rail');
        const content = rect('.strelit-app-shell__content');
        const status = rect('.strelit-status-bar');
        const railItems = Array.from(
          document.querySelectorAll('.strelit-activity-rail__item'),
        ).map((el) => el.getBoundingClientRect());
        const railItemOverflow = railItems.some(
          (r) => r.left < rail.left - 1 || r.right > rail.right + 1,
        );

        const badgeOverlaps = Array.from(
          document.querySelectorAll('.strelit-activity-rail__item'),
        ).some((item) => {
          const badge = item.querySelector('.strelit-activity-rail__badge');
          if (!badge) return false;
          const badgeRect = badge.getBoundingClientRect();
          const target = item.querySelector(
            '.strelit-activity-rail__icon, .strelit-activity-rail__label',
          );
          if (!target) return false;
          return overlaps(badgeRect, target.getBoundingClientRect());
        });

        const checkSlotRow = (containerSel: string, slotPrefix: string) => {
          const container = rect(containerSel);
          const start = rect(`${slotPrefix}start`);
          const center = rect(`${slotPrefix}center`);
          const end = rect(`${slotPrefix}end`);
          const clipped = [start, center, end].some(
            (r) =>
              r.top < container.top - 1 ||
              r.bottom > container.bottom + 1 ||
              r.left < container.left - 1 ||
              r.right > container.right + 1,
          );
          const slotOverlap =
            overlaps(start, center) ||
            overlaps(center, end) ||
            overlaps(start, end);
          return { clipped, slotOverlap };
        };

        return {
          shell,
          header,
          rail,
          content,
          status,
          railItemOverflow,
          badgeOverlaps,
          headerSlots: checkSlotRow('.strelit-header', '.strelit-header__'),
          statusSlots: checkSlotRow(
            '.strelit-status-bar',
            '.strelit-status-bar__',
          ),
        };
      });

      heights[mode] = {
        header: metrics.header.height,
        rail: metrics.rail.width,
        status: metrics.status.height,
      };

      // Zero overlap / clipping checks
      expect(
        metrics.header.bottom,
        `${mode} header above content`,
      ).toBeLessThanOrEqual(metrics.content.top + 1);
      expect(
        metrics.header.bottom,
        `${mode} header above rail`,
      ).toBeLessThanOrEqual(metrics.rail.top + 1);
      expect(
        metrics.rail.right,
        `${mode} rail left of content`,
      ).toBeLessThanOrEqual(metrics.content.left + 1);
      expect(
        metrics.content.bottom,
        `${mode} content above status bar`,
      ).toBeLessThanOrEqual(metrics.status.top + 1);
      expect(
        metrics.status.bottom,
        `${mode} status bar inside shell`,
      ).toBeLessThanOrEqual(metrics.shell.bottom + 1);
      expect(
        metrics.railItemOverflow,
        `${mode} rail items fit inside rail`,
      ).toBe(false);
      expect(
        metrics.badgeOverlaps,
        `${mode} rail badge does not overlap icon or label`,
      ).toBe(false);
      expect(
        metrics.headerSlots.clipped,
        `${mode} header slots not clipped`,
      ).toBe(false);
      expect(
        metrics.headerSlots.slotOverlap,
        `${mode} header slots do not overlap`,
      ).toBe(false);
      expect(
        metrics.statusSlots.clipped,
        `${mode} status bar slots not clipped`,
      ).toBe(false);
      expect(
        metrics.statusSlots.slotOverlap,
        `${mode} status bar slots do not overlap`,
      ).toBe(false);

      if (testInfo.project.name === 'chromium') {
        await page.screenshot({
          path: resolve(SCREENSHOT_DIR, `${mode}.png`),
        });
      }
    }

    expect(heights.compact.header).toBeLessThan(heights.comfortable.header);
    expect(heights.comfortable.header).toBeLessThan(heights.spacious.header);
    expect(heights.compact.rail).toBeLessThan(heights.comfortable.rail);
    expect(heights.comfortable.rail).toBeLessThan(heights.spacious.rail);
    expect(heights.compact.status).toBeLessThan(heights.comfortable.status);
    expect(heights.comfortable.status).toBeLessThan(heights.spacious.status);

    // Check position: 'right' rail geometry
    await page.evaluate(() => {
      const state = (
        window as unknown as {
          __appShellTest: { rail: { setPosition: (p: string) => void } };
        }
      ).__appShellTest;
      state.rail.setPosition('right');
    });
    const rightRailMetrics = await page.evaluate(() => {
      const rect = (sel: string) =>
        document.querySelector(sel)!.getBoundingClientRect();
      return {
        shell: rect('.strelit-app-shell'),
        content: rect('.strelit-app-shell__content'),
        rail: rect('.strelit-activity-rail'),
      };
    });
    expect(rightRailMetrics.content.right).toBeLessThanOrEqual(
      rightRailMetrics.rail.left + 1,
    );
    expect(rightRailMetrics.rail.right).toBeLessThanOrEqual(
      rightRailMetrics.shell.right + 1,
    );
  } finally {
    await page.evaluate(() => {
      const win = window as unknown as {
        __appShellTest?: {
          host: HTMLElement;
          shell: { destroy: () => void };
        };
      };
      win.__appShellTest?.shell.destroy();
      win.__appShellTest?.host.remove();
      delete win.__appShellTest;
    });
  }
});

test('renders legible default colors without inline shell token overrides', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto('/');
  await expect(page.locator('.lm_tab').first()).toBeVisible();

  const colors = await page.evaluate(() => {
    const E = window.strelitApiTestExports;
    const host = document.createElement('div');
    host.style.cssText =
      'position:fixed;inset:0;z-index:99999;background:#ffffff;color:#111111;';
    document.body.appendChild(host);

    const header = new E.StrelitHeader({ start: 'Title' });
    const shell = new E.StrelitAppShell({ container: host, header });

    try {
      const hostStyle = getComputedStyle(host);
      const headerStyle = getComputedStyle(header.element);
      return {
        hostBg: hostStyle.backgroundColor,
        headerBg: headerStyle.backgroundColor,
        headerFg: headerStyle.color,
      };
    } finally {
      shell.destroy();
      host.remove();
    }
  });

  // Unpaired theme tokens must not force an opaque dark surface behind dark inherited text
  expect(colors.headerBg).toBe('rgba(0, 0, 0, 0)');
  expect(colors.headerFg).toBe('rgb(17, 17, 17)');
  expect(colors.headerFg).not.toBe(colors.hostBg);
});
