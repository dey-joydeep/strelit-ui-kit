import type { ComponentContainer } from '../container/component-container';
import type { StrelitLayoutComponentFactoryFunction } from '../strelit-layout';
import type { ResolvedComponentItemConfig } from './resolved-config';

// Keep title provenance and binding defaults out of persisted layout configs.
export const componentConfigsWithOmittedTitle: WeakSet<ResolvedComponentItemConfig> =
  new WeakSet();

export const componentFactoryTitleDefaults: WeakMap<
  StrelitLayoutComponentFactoryFunction,
  () => string | undefined
> = new WeakMap();

export const boundComponentDefaultTitles: WeakMap<ComponentContainer, string> =
  new WeakMap();
