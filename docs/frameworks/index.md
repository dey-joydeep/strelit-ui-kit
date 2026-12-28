# Frameworks

Typically frameworks wrap HTML elements with their own components. Instead of an application being a tree of HTML elements, it is a tree of framework components, each of which wrap an HTML element.

With the traditional [**embedding via events**](../binding-components/index.md#embedding-via-events) component binding, Strelit Layout injects itself into this the tree of HTML elements. However with frameworks, this interferes with the tree of components. Advanced framework techniques are required to work around this problem.

[**Virtual via events**](../binding-components/index.md#virtual-via-events) component binding allows Strelit Layout to be used within framework applications without interfering with the tree of components. This is the recommended approach to binding components to Strelit Layout in framework applications.

## Angular

Use [**virtual via events**](../binding-components/index.md#virtual-via-events) binding so Angular retains ownership of component creation, dependency injection, and DOM placement when panels move. There is no official `@strelit/angular` package yet. A TypeScript example using `ViewContainerRef.createComponent()` is available [here](./angular/virtual-via-events.md).

## React

Use [**virtual via events**](../binding-components/index.md#virtual-via-events) binding so React retains ownership of component instances, context, and state when panels move. There is no official `@strelit/react` package yet, and legacy `type: 'react-component'` configs are not supported. A TypeScript example using React 18/19 `createPortal` is available [here](./react/virtual-via-events.md).

## Vue

Use [**virtual via events**](../binding-components/index.md#virtual-via-events) binding so Vue retains ownership of component instances, provide/inject context, and host elements when panels move. There is no official `@strelit/vue` package yet. A TypeScript example using Vue 3 `<Teleport>` is available [here](./vue/virtual-via-events.md).

### Using Vue with 'embedding via events' component binding

While we recommend using 'virtual via events' component binding when integrating with Vue, some users may wish to use 'embedding via events' binding. Snippets of code demonstrating are available [here](./vue/embedding-via-events.md).

## Other Frameworks

For other frameworks, use [**Virtual via events**](../binding-components/index.md#virtual-via-events) component binding and set up the handlers using the guide in this section. Once this is done, functions that create components can be used. For example:

- `LayoutManager.loadLayout()`
- `LayoutManager.addComponent()`
