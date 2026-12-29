import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  StrelitActivityRail,
  StrelitAppShell,
  StrelitHeader,
  StrelitStatusBar,
} from '../../src';

describe('App Shell primitives', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('StrelitHeader', () => {
    it('renders banner landmark with start, center, and end slots', () => {
      const endEl = document.createElement('button');
      endEl.textContent = 'Settings';
      const header = new StrelitHeader({
        ariaLabel: 'Application header',
        start: 'Brand',
        center: ['Workspace', ' / Main'],
        end: endEl,
      });

      expect(header.element.tagName).toBe('HEADER');
      expect(header.element.getAttribute('role')).toBe('banner');
      expect(header.element.getAttribute('aria-label')).toBe(
        'Application header',
      );
      expect(header.getSlot('start').textContent).toBe('Brand');
      expect(header.getSlot('center').textContent).toBe('Workspace / Main');
      expect(header.getSlot('end').contains(endEl)).toBe(true);

      header.setSlot('start', 'Updated');
      expect(header.getSlot('start').textContent).toBe('Updated');
      header.appendToSlot('start', '!');
      expect(header.getSlot('start').textContent).toBe('Updated!');
      header.clearSlot('center');
      expect(header.getSlot('center').childNodes.length).toBe(0);

      document.body.appendChild(header.element);
      header.destroy();
      expect(header.isDestroyed).toBe(true);
      expect(header.element.isConnected).toBe(false);
      // Idempotent destroy and no-op writes after destroy
      header.destroy();
      header.setSlot('start', 'ignored');
      expect(header.getSlot('start').childNodes.length).toBe(0);
    });
  });

  describe('StrelitActivityRail', () => {
    it('renders navigation landmark, handles selection, active state, and disabled items', () => {
      const onSelect = vi.fn();
      const rail = new StrelitActivityRail({
        ariaLabel: 'Primary navigation',
        items: [
          { id: 'explorer', label: 'Explorer', icon: 'E', active: true },
          { id: 'search', label: 'Search', icon: 'S', badge: 3 },
          { id: 'debug', label: 'Debug', icon: 'D', disabled: true },
        ],
        onSelect,
      });
      document.body.appendChild(rail.element);

      expect(rail.element.tagName).toBe('NAV');
      expect(rail.element.getAttribute('role')).toBe('navigation');
      expect(rail.element.getAttribute('aria-label')).toBe(
        'Primary navigation',
      );
      expect(rail.position).toBe('left');
      expect(rail.activeId).toBe('explorer');

      const buttons = rail.element.querySelectorAll('button');
      expect(buttons.length).toBe(3);
      expect(buttons[0].getAttribute('aria-current')).toBe('page');
      expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
      expect(buttons[1].getAttribute('aria-current')).toBeNull();
      expect(buttons[1].getAttribute('aria-pressed')).toBe('false');
      expect(buttons[1].textContent).toContain('3');
      expect(buttons[2].disabled).toBe(true);

      // Clicking disabled item does nothing
      buttons[2].click();
      expect(rail.activeId).toBe('explorer');
      expect(onSelect).not.toHaveBeenCalled();

      // Clicking enabled item updates active state and invokes callback
      buttons[1].click();
      expect(rail.activeId).toBe('search');
      expect(buttons[0].getAttribute('aria-current')).toBeNull();
      expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
      expect(buttons[1].getAttribute('aria-current')).toBe('page');
      expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith(
        'search',
        expect.objectContaining({ id: 'search', active: true }),
      );

      // Programmatic setActive rejects disabled or unknown items
      expect(rail.setActive('debug')).toBe(false);
      expect(rail.setActive('missing')).toBe(false);
      expect(rail.activeId).toBe('search');
      expect(rail.setActive(undefined)).toBe(true);
      expect(rail.activeId).toBeUndefined();

      // Position and badge helpers
      rail.setPosition('right');
      expect(rail.position).toBe('right');
      expect(
        rail.element.classList.contains('strelit-activity-rail--right'),
      ).toBe(true);
      expect(rail.setBadge('search', 12)).toBe(true);
      expect(buttons[1].textContent).toContain('12');
      expect(rail.setBadge('search', undefined)).toBe(true);
      expect(
        buttons[1].querySelector('.strelit-activity-rail__badge'),
      ).toBeNull();

      // Disabling currently active item clears active selection
      rail.setActive('explorer');
      rail.setDisabled('explorer', true);
      expect(rail.activeId).toBeUndefined();

      rail.destroy();
      expect(rail.isDestroyed).toBe(true);
      expect(rail.element.isConnected).toBe(false);
      rail.destroy();
    });

    it('supports ArrowUp, ArrowDown, Home, End, Enter, and Space keyboard navigation', () => {
      const onSelect = vi.fn();
      const rail = new StrelitActivityRail({
        items: [
          { id: 'a', label: 'A', icon: 'A' },
          { id: 'b', label: 'B', icon: 'B', disabled: true },
          { id: 'c', label: 'C', icon: 'C' },
          { id: 'd', label: 'D', icon: 'D' },
        ],
        onSelect,
      });
      document.body.appendChild(rail.element);

      const btn = (id: string) =>
        rail.element.querySelector<HTMLButtonElement>(
          `button[data-item-id="${id}"]`,
        )!;
      const press = (el: HTMLElement, key: string) =>
        el.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            bubbles: true,
            cancelable: true,
          }),
        );

      btn('a').focus();
      expect(btn('a').tabIndex).toBe(0);
      expect(btn('c').tabIndex).toBe(-1);

      // ArrowDown skips disabled item 'b'
      press(btn('a'), 'ArrowDown');
      expect(document.activeElement).toBe(btn('c'));
      expect(btn('c').tabIndex).toBe(0);
      expect(btn('a').tabIndex).toBe(-1);

      // End jumps to last enabled item
      press(btn('c'), 'End');
      expect(document.activeElement).toBe(btn('d'));

      // ArrowDown wraps to first enabled item
      press(btn('d'), 'ArrowDown');
      expect(document.activeElement).toBe(btn('a'));

      // ArrowUp wraps to last enabled item
      press(btn('a'), 'ArrowUp');
      expect(document.activeElement).toBe(btn('d'));

      // Home jumps to first enabled item
      press(btn('d'), 'Home');
      expect(document.activeElement).toBe(btn('a'));

      // Enter selects focused item
      press(btn('a'), 'Enter');
      expect(rail.activeId).toBe('a');
      expect(onSelect).toHaveBeenCalledTimes(1);

      // Space selects focused item
      press(btn('a'), 'ArrowDown');
      press(btn('c'), ' ');
      expect(rail.activeId).toBe('c');
      expect(onSelect).toHaveBeenCalledTimes(2);

      rail.destroy();
    });

    it('rejects duplicate or empty item ids', () => {
      const rail = new StrelitActivityRail();
      expect(() => rail.setItems([{ id: '  ', label: 'Bad' }])).toThrow();
      expect(() =>
        rail.setItems([
          { id: 'dup', label: 'One' },
          { id: 'dup', label: 'Two' },
        ]),
      ).toThrow();
      rail.destroy();
    });
  });

  describe('StrelitStatusBar', () => {
    it('renders contentinfo landmark and manages keyed items across slots', () => {
      const statusBar = new StrelitStatusBar({
        ariaLabel: 'Workspace status',
        items: [
          { id: 'branch', content: 'main', slot: 'start', title: 'Git branch' },
          { id: 'mode', content: 'Ready', slot: 'center' },
          { id: 'encoding', content: 'UTF-8', slot: 'end' },
        ],
      });

      expect(statusBar.element.tagName).toBe('FOOTER');
      expect(statusBar.element.getAttribute('role')).toBe('contentinfo');
      expect(statusBar.hasItem('branch')).toBe(true);
      expect(statusBar.getSlot('start').textContent).toBe('main');
      expect(statusBar.getSlot('center').textContent).toBe('Ready');
      expect(statusBar.getSlot('end').textContent).toBe('UTF-8');

      // Update item in place
      statusBar.setItem({ id: 'mode', content: 'Building...', slot: 'center' });
      expect(statusBar.getSlot('center').textContent).toBe('Building...');

      // Move item to another slot
      statusBar.setItem({ id: 'branch', content: 'feat/shell', slot: 'end' });
      expect(statusBar.getSlot('start').textContent).toBe('');
      expect(statusBar.getSlot('end').textContent).toBe('UTF-8feat/shell');

      expect(statusBar.removeItem('encoding')).toBe(true);
      expect(statusBar.removeItem('missing')).toBe(false);
      expect(statusBar.hasItem('encoding')).toBe(false);

      statusBar.clearItems();
      expect(statusBar.getSlot('center').textContent).toBe('');
      expect(statusBar.getSlot('end').textContent).toBe('');

      document.body.appendChild(statusBar.element);
      statusBar.destroy();
      expect(statusBar.isDestroyed).toBe(true);
      expect(statusBar.element.isConnected).toBe(false);
      statusBar.destroy();
    });
  });

  describe('StrelitAppShell', () => {
    it('composes shell slots, toggles density attribute, and preserves caller content on destroy', () => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const externalContent = document.createElement('main');
      externalContent.id = 'caller-content';
      externalContent.textContent = 'Strelit host';

      const header = new StrelitHeader({ start: 'Title' });
      const rail = new StrelitActivityRail({
        items: [{ id: 'home', label: 'Home', icon: 'H' }],
      });
      const statusBar = new StrelitStatusBar({
        items: [{ id: 'status', content: 'OK', slot: 'start' }],
      });

      const shell = new StrelitAppShell({
        container,
        density: 'compact',
        header,
        activityRail: rail,
        content: externalContent,
        statusBar,
      });

      expect(shell.element.getAttribute('data-strelit-density')).toBe(
        'compact',
      );
      expect(shell.density).toBe('compact');
      expect(shell.contentElement.contains(externalContent)).toBe(true);
      expect(container.contains(shell.element)).toBe(true);

      shell.setDensity('spacious');
      expect(shell.element.getAttribute('data-strelit-density')).toBe(
        'spacious',
      );
      shell.setDensity(undefined);
      expect(shell.element.hasAttribute('data-strelit-density')).toBe(false);

      shell.destroy();
      expect(shell.isDestroyed).toBe(true);
      expect(shell.element.isConnected).toBe(false);
      expect(header.isDestroyed).toBe(true);
      expect(rail.isDestroyed).toBe(true);
      expect(statusBar.isDestroyed).toBe(true);
      // Caller-owned content node is detached safely without being destroyed
      expect(externalContent.isConnected).toBe(false);
      expect(externalContent.textContent).toBe('Strelit host');
      shell.destroy();
    });

    it('can detach without destroying primitives when destroyOwnedPrimitives is false', () => {
      const header = new StrelitHeader({ start: 'Keep me' });
      const rail = new StrelitActivityRail({
        items: [{ id: 'x', label: 'X', icon: 'X' }],
      });
      const statusBar = new StrelitStatusBar({ start: 'Ready' });

      const shell = new StrelitAppShell({
        header,
        activityRail: rail,
        statusBar,
        destroyOwnedPrimitives: false,
      });

      shell.destroy();
      expect(header.isDestroyed).toBe(false);
      expect(rail.isDestroyed).toBe(false);
      expect(statusBar.isDestroyed).toBe(false);

      header.destroy();
      rail.destroy();
      statusBar.destroy();
    });
  });
});
