import {
  CommandRegistry,
  ComponentItem,
  ContentItem,
  ItemType,
  Side,
  type LayoutConfig,
  Stack,
  type WorkspaceCommandContext,
  createLayoutConfigFromResolved,
} from '../src';
import * as Strelit from '../src';
import { App } from './app';
import { prefinedLayouts } from './predefined-layouts';

function element<T extends HTMLElement>(selector: string): T {
  const result = document.querySelector<T>(selector);
  if (result === null) {
    throw new Error(`Workbench element missing: ${selector}`);
  }
  return result;
}

class CommandPalette {
  private readonly dialog = element<HTMLDialogElement>('#commandPalette');
  private readonly search = element<HTMLInputElement>('#commandSearch');
  private readonly results = element<HTMLElement>('#commandResults');
  private readonly status = element<HTMLElement>('#commandSearchStatus');
  private options: { element: HTMLElement; commandId: string }[] = [];
  private selectedIndex = -1;

  constructor(
    private readonly commands: CommandRegistry,
    private readonly context: WorkspaceCommandContext,
  ) {
    const close = element<HTMLButtonElement>('#closeCommandPalette');
    close.addEventListener('click', () => this.dialog.close());
    this.search.addEventListener('input', () => this.filter());
    this.search.addEventListener('keydown', (event) => this.onKeyDown(event));
  }

  open(): boolean {
    if (this.dialog.open) return false;
    this.search.value = '';
    this.filter();
    this.dialog.showModal();
    return true;
  }

  private filter(): void {
    const query = this.search.value.trim().toLowerCase();
    this.options = [];
    this.results.replaceChildren();
    for (const command of this.commands.list()) {
      if (!command.title?.toLowerCase().includes(query)) continue;
      const option = document.createElement('li');
      option.id = `command-option-${this.results.childElementCount}`;
      option.textContent = command.title;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      // Workbench predicates are side-effect free. The registry rechecks on execution.
      if (command.when?.(this.context) === false) {
        option.setAttribute('aria-disabled', 'true');
      } else {
        this.options.push({ element: option, commandId: command.id });
        option.addEventListener('click', () => this.run(command.id));
      }
      this.results.append(option);
    }
    this.results.hidden = this.results.childElementCount === 0;
    this.search.setAttribute('aria-expanded', String(!this.results.hidden));
    this.status.textContent = this.results.hidden
      ? 'No matching commands.'
      : '';
    this.selectedIndex = -1;
    this.search.removeAttribute('aria-activedescendant');
    if (this.options.length > 0) this.select(0);
  }

  private select(index: number): void {
    this.options[this.selectedIndex]?.element.setAttribute(
      'aria-selected',
      'false',
    );
    this.selectedIndex = index;
    const option = this.options[index].element;
    option.setAttribute('aria-selected', 'true');
    this.search.setAttribute('aria-activedescendant', option.id);
    if (this.dialog.open) option.scrollIntoView({ block: 'nearest' });
  }

  private run(commandId: string, event?: KeyboardEvent): void {
    if (!this.dialog.open) return;
    // Close first so native focus restoration cannot override the command.
    this.dialog.close();
    void this.commands.execute(commandId, { ...this.context, event });
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      this.options.length === 0
    ) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const count = this.options.length;
        this.select((this.selectedIndex + direction + count) % count);
        break;
      }
      case 'Enter':
        event.preventDefault();
        if (!event.repeat) {
          this.run(this.options[this.selectedIndex].commandId, event);
        }
        break;
    }
  }
}

/** Human-operated controls for the local API demo. */
export class Workbench {
  private readonly configEditor = element<HTMLTextAreaElement>('#configEditor');
  private readonly layoutSelect = element<HTMLSelectElement>('#layoutSelect');
  private readonly headerPositionSelect = element<HTMLSelectElement>(
    '#headerPositionSelect',
  );
  private readonly targetSelect =
    element<HTMLSelectElement>('#apiTargetSelect');
  private readonly actionSelect =
    element<HTMLSelectElement>('#apiActionSelect');
  private readonly actionValue = element<HTMLInputElement>('#apiActionValue');
  private readonly status = element<HTMLElement>('#workbenchStatus');
  private readonly summary = element<HTMLElement>('#layoutSummary');
  private readonly snapshot = element<HTMLElement>('#liveSnapshot');
  private readonly activity = element<HTMLOListElement>('#activityLog');
  private readonly apiObjectSelect =
    element<HTMLSelectElement>('#apiObjectSelect');
  private readonly apiMethodSelect =
    element<HTMLSelectElement>('#apiMethodSelect');
  private readonly apiArgsEditor =
    element<HTMLTextAreaElement>('#apiArgsEditor');
  private readonly methodResult = element<HTMLElement>('#methodResult');
  private refreshScheduled = false;
  private selectedTarget: ComponentItem | undefined;
  private targetSelectionInitialized = false;

  constructor(private readonly app: App) {
    this.installCommandPalette();
    element<HTMLButtonElement>('#configFromPresetButton').addEventListener(
      'click',
      () => this.showPresetConfig(),
    );
    element<HTMLButtonElement>('#configFromLiveButton').addEventListener(
      'click',
      () => this.showLiveConfig(),
    );
    element<HTMLButtonElement>('#applyConfigButton').addEventListener(
      'click',
      () => this.applyConfig(),
    );
    element<HTMLButtonElement>('#apiRunButton').addEventListener('click', () =>
      this.runAction(),
    );
    element<HTMLButtonElement>('#refreshSnapshotButton').addEventListener(
      'click',
      () => this.refresh(),
    );
    element<HTMLButtonElement>('#clearLogButton').addEventListener(
      'click',
      () => this.activity.replaceChildren(),
    );
    element<HTMLButtonElement>('#runMethodButton').addEventListener(
      'click',
      () => void this.runMethod(),
    );
    this.apiObjectSelect.addEventListener('change', () =>
      this.refreshMethods(),
    );
    this.targetSelect.addEventListener('change', () => {
      const index = Number(this.targetSelect.value);
      this.selectedTarget =
        this.targetSelect.value !== '' && Number.isInteger(index)
          ? this.components[index]
          : undefined;
      this.refreshMethods();
    });
    this.layoutSelect.addEventListener('change', () => this.showPresetConfig());
    this.headerPositionSelect.addEventListener('change', () =>
      this.setHeaderPosition(),
    );
    this.app.layout.on('stateChanged', () => this.scheduleRefresh());
    this.app.layout.on('windowOpened', () => this.scheduleRefresh());
    this.app.layout.on('windowClosed', () => this.scheduleRefresh());
    this.app.layout.container.addEventListener('input', () =>
      this.scheduleRefresh(),
    );
    globalThis.addEventListener('error', (event) =>
      this.reportError(event.error ?? event.message),
    );
    globalThis.addEventListener('unhandledrejection', (event) =>
      this.reportError(event.reason),
    );
    for (const id of [
      'loadLayoutButton',
      'clearButton',
      'addComponentButton',
      'loadComponentAsRootButton',
      'replaceComponentButton',
      'reloadSavedLayoutButton',
    ]) {
      element<HTMLButtonElement>(`#${id}`).addEventListener('click', () => {
        if (
          id === 'loadLayoutButton' ||
          id === 'loadComponentAsRootButton' ||
          id === 'reloadSavedLayoutButton'
        ) {
          this.targetSelectionInitialized = false;
        }
        this.scheduleRefresh();
      });
    }
    this.showPresetConfig();
    this.refresh();
    this.refreshMethods();
    this.log('Standard layout loaded. Try a tab, pane control, or API action.');
  }

  private installCommandPalette(): void {
    const commands = new CommandRegistry({
      onError: (error) => this.reportError(error),
    });
    const palette = new CommandPalette(commands, { layout: this.app.layout });
    const opener = element<HTMLButtonElement>('#openCommandPalette');
    opener.addEventListener('click', () => palette.open());
    commands.register({
      id: 'workbench.openCommandPalette',
      shortcut: 'Mod+K',
      when: ({ event }) => !event?.repeat && !event?.isComposing,
      execute: () => palette.open(),
    });
    commands.register({
      id: 'workbench.copyLiveConfig',
      title: 'Copy current layout to editor',
      execute: () => this.showLiveConfig(),
    });
    commands.register({
      id: 'workbench.editConfig',
      title: 'Edit layout configuration',
      execute: () => this.configEditor.focus(),
    });
    commands.register({
      id: 'workbench.closeSelectedComponent',
      title: 'Close selected component',
      when: () => this.target?.isClosable === true,
      execute: () => this.runAction('close'),
    });
    commands.bindShortcuts(document);
  }

  private get components(): ComponentItem[] {
    return this.app.layout
      .getItemsByType(ItemType.component)
      .filter((item): item is ComponentItem =>
        ContentItem.isComponentItem(item),
      );
  }

  private get target(): ComponentItem | undefined {
    return this.selectedTarget !== undefined &&
      this.components.includes(this.selectedTarget)
      ? this.selectedTarget
      : undefined;
  }

  private showPresetConfig(): void {
    const preset = prefinedLayouts.allComponents.find(
      (item) => item.name === this.layoutSelect.value,
    );
    if (preset === undefined) {
      this.reportError(new Error('Select a preset first'));
      return;
    }
    this.configEditor.value = JSON.stringify(preset.config, null, 2);
    this.setStatus(`${preset.name} preset ready`, false);
  }

  private showLiveConfig(): void {
    try {
      const config = createLayoutConfigFromResolved(
        this.app.layout.saveLayout(),
      );
      this.configEditor.value = JSON.stringify(config, null, 2);
      this.setStatus('Current layout copied to editor', false);
      this.log('Converted saveLayout() to editable LayoutConfig.');
    } catch (error) {
      this.reportError(error);
    }
  }

  private setHeaderPosition(): void {
    try {
      const selected = this.headerPositionSelect.value;
      let position: Side;
      switch (selected) {
        case Side.top:
        case Side.bottom:
        case Side.left:
        case Side.right:
          position = selected;
          break;
        default:
          throw new Error(`Unknown header position: ${selected}`);
      }
      const stacks = this.app.layout
        .getItemsByType(ItemType.stack)
        .filter((item): item is Stack => item instanceof Stack);
      for (const stack of stacks) stack.positionHeader(position);
      this.setStatus(`Headers moved to ${position}`, false);
      this.log(`Header position: ${position}`);
      this.refresh();
    } catch (error) {
      this.reportError(error);
    }
  }

  private applyConfig(): void {
    try {
      const parsed: unknown = JSON.parse(this.configEditor.value);
      if (
        parsed === null ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed)
      ) {
        throw new Error('LayoutConfig must be a JSON object');
      }
      this.targetSelectionInitialized = false;
      this.app.layout.loadLayout(parsed as LayoutConfig);
      this.setStatus('Configuration applied', false);
      this.log('loadLayout() applied the edited JSON.');
      this.refresh();
    } catch (error) {
      this.reportError(error);
    }
  }

  private runAction(action = this.actionSelect.value): void {
    try {
      const layout = this.app.layout;
      const target = this.target;
      if (action === 'blur') {
        layout.clearComponentFocus();
      } else if (action === 'popin') {
        const popout = layout.openPopouts[layout.openPopouts.length - 1];
        if (popout === undefined) throw new Error('No pop-out window is open');
        popout.popIn();
      } else {
        if (target === undefined) throw new Error('Select a component first');
        this.runTargetAction(action, target);
      }
      this.setStatus(`${action} completed`, false);
      const targetLabel = target === undefined ? '' : ` · ${target.title}`;
      this.log(`API action: ${action}${targetLabel}`);
      this.scheduleRefresh();
    } catch (error) {
      this.reportError(error);
    }
  }

  private runTargetAction(action: string, target: ComponentItem): void {
    switch (action) {
      case 'focus':
        this.app.layout.focusComponent(target);
        break;
      case 'rename': {
        const title = this.actionValue.value.trim();
        if (title === '') throw new Error('Enter a title before renaming');
        target.container.setTitle(title);
        break;
      }
      case 'close':
        target.close();
        break;
      case 'maximize':
      case 'popout': {
        const stack = target.parentItem;
        if (!(stack instanceof Stack)) {
          throw new TypeError('Selected component is not inside a stack');
        }
        if (action === 'maximize') stack.toggleMaximise();
        else stack.popout();
        break;
      }
      default:
        throw new Error(`Unknown API action: ${action}`);
    }
  }

  private get methodObject(): object | undefined {
    const target = this.target;
    switch (this.apiObjectSelect.value) {
      case 'layout':
        return this.app.layout;
      case 'selected':
        return target;
      case 'container':
        return target?.container;
      case 'stack':
        return this.methodObjectForStack();
      case 'popout':
        return this.app.layout.openPopouts[
          this.app.layout.openPopouts.length - 1
        ];
      case 'exports':
        return Strelit;
      default:
        return undefined;
    }
  }

  private refreshMethods(): void {
    const object = this.methodObject;
    const previous = this.apiMethodSelect.value;
    const methods = new Set<string>();
    let current: object | null | undefined = object;
    while (
      current !== null &&
      current !== undefined &&
      current !== Object.prototype
    ) {
      for (const name of Object.getOwnPropertyNames(current)) {
        const descriptor = Object.getOwnPropertyDescriptor(current, name);
        if (
          name !== 'constructor' &&
          !name.startsWith('_') &&
          typeof descriptor?.value === 'function'
        ) {
          methods.add(name);
        }
      }
      current = Object.getPrototypeOf(current) as object | null;
    }
    const names = [...methods].sort((left, right) => left.localeCompare(right));
    this.apiMethodSelect.replaceChildren(
      ...names.map((name) => new Option(`${name}()`, name)),
    );
    if (names.length === 0) {
      this.apiMethodSelect.add(new Option('No methods available', ''));
    } else if (names.includes(previous)) {
      this.apiMethodSelect.value = previous;
    } else if (names.includes('saveLayout')) {
      this.apiMethodSelect.value = 'saveLayout';
    }
  }

  private resolveArgument(value: unknown): unknown {
    if (Array.isArray(value))
      return value.map((item) => this.resolveArgument(item));
    if (value !== null && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if (Object.keys(record).length === 1 && typeof record.$ref === 'string') {
        return this.resolveReference(record.$ref);
      }
      return Object.fromEntries(
        Object.entries(record).map(([key, item]) => [
          key,
          this.resolveArgument(item),
        ]),
      );
    }
    return value;
  }

  private resolveReference(reference: string): unknown {
    let referenced: unknown;
    switch (reference) {
      case 'selected':
        referenced = this.target;
        break;
      case 'stack':
        referenced = this.methodObjectForStack();
        break;
      case 'root':
        referenced = this.app.layout.rootItem;
        break;
      case 'saved':
        return this.app.layout.saveLayout();
      case 'config':
        return JSON.parse(this.configEditor.value) as unknown;
      default:
        throw new Error(`Unknown reference: ${reference}`);
    }
    if (referenced === undefined) {
      throw new Error(`No ${reference} object is available`);
    }
    return referenced;
  }

  private methodObjectForStack(): Stack | undefined {
    const parent = this.target?.parentItem;
    return parent instanceof Stack ? parent : undefined;
  }

  private async runMethod(): Promise<void> {
    try {
      const object = this.methodObject;
      if (object === undefined)
        throw new Error('Select an available API object');
      const name = this.apiMethodSelect.value;
      const method = Reflect.get(object, name) as unknown;
      if (typeof method !== 'function')
        throw new Error('Select a callable method');
      const parsed: unknown = JSON.parse(this.apiArgsEditor.value);
      if (!Array.isArray(parsed))
        throw new Error('Arguments must be a JSON array');
      const args = parsed.map((value) => this.resolveArgument(value));
      const result: unknown = await Reflect.apply(method, object, args);
      this.methodResult.textContent = this.formatMethodResult(result);
      this.setStatus(`${name}() completed`, false);
      this.log(`Called ${this.apiObjectSelect.value}.${name}()`);
      this.refresh();
    } catch (error) {
      this.methodResult.textContent = this.formatMethodError(error);
      this.reportError(error);
    }
  }

  private formatMethodResult(result: unknown): string {
    if (result === undefined) return 'undefined';
    try {
      return (
        JSON.stringify(result, null, 2) ??
        Object.prototype.toString.call(result)
      );
    } catch {
      return Object.prototype.toString.call(result);
    }
  }

  private formatMethodError(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    if (!stack) return message;
    return stack.includes(message) ? stack : `${message}\n${stack}`;
  }

  private scheduleRefresh(): void {
    if (this.refreshScheduled) return;
    this.refreshScheduled = true;
    globalThis.setTimeout(() => {
      this.refreshScheduled = false;
      this.refresh();
    }, 0);
  }

  private refresh(): void {
    try {
      const components = this.components;
      const selectedIndex =
        this.selectedTarget === undefined
          ? -1
          : components.indexOf(this.selectedTarget);
      this.targetSelect.replaceChildren(
        ...components.map(
          (item, index) =>
            new Option(`${index + 1}. ${item.title}`, String(index)),
        ),
      );
      if (components.length === 0) {
        this.targetSelect.add(new Option('No components', ''));
        this.selectedTarget = undefined;
      } else if (selectedIndex >= 0) {
        this.targetSelect.selectedIndex = selectedIndex;
      } else if (!this.targetSelectionInitialized) {
        this.targetSelect.selectedIndex = 0;
        this.selectedTarget = components[0];
      } else {
        this.targetSelect.prepend(new Option('Select a component', ''));
        this.targetSelect.value = '';
        this.selectedTarget = undefined;
      }
      this.targetSelectionInitialized = true;
      const stackItems = this.app.layout
        .getItemsByType(ItemType.stack)
        .filter((item): item is Stack => item instanceof Stack);
      const stacks = stackItems.length;
      this.headerPositionSelect.disabled = stacks === 0;
      if (stacks > 0) {
        const firstSide = stackItems[0].headerSide;
        this.headerPositionSelect.value = stackItems.every(
          (stack) => stack.headerSide === firstSide,
        )
          ? firstSide
          : 'mixed';
      }
      const popouts = this.app.layout.openPopouts.length;
      this.summary.textContent = `${components.length} components · ${stacks} stacks · ${popouts} pop-outs`;
      this.snapshot.textContent = JSON.stringify(
        this.app.layout.saveLayout(),
        null,
        2,
      );
      this.refreshMethods();
    } catch (error) {
      this.reportError(error);
      this.snapshot.textContent = `Snapshot unavailable: ${String(error)}`;
    }
  }

  private setStatus(message: string, isError: boolean): void {
    this.status.textContent = message;
    this.status.classList.toggle('error', isError);
  }

  private reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.setStatus(message, true);
    this.log(`Error: ${message}`);
  }

  private log(message: string): void {
    const entry = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = new Date().toLocaleTimeString();
    const content = document.createElement('span');
    content.textContent = message;
    entry.append(time, content);
    this.activity.prepend(entry);
    while (this.activity.childElementCount > 30) {
      this.activity.lastElementChild?.remove();
    }
  }
}
