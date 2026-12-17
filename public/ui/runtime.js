/**
 * Definition-based component runtime.
 *
 * This is the canonical runtime that ships as owned source. It deliberately has
 * no global registry and no string component ids: a caller passes the definition
 * it imported, so a copied component cannot be silently shadowed by another copy
 * that happens to share a name, and a missing dependency is a module resolution
 * error rather than a mount-time lookup failure.
 */

import { contentSlots } from "./shared/contentSlots.js";
import { layerManager } from "./shared/layerManager.js";

const instances = new WeakMap();
const operations = new WeakSet();

function requireContainer(container) {
  const Element = container?.ownerDocument?.defaultView?.Element;
  if (!Element || !(container instanceof Element)) {
    throw new TypeError("Vanilla UI requires a DOM Element container");
  }
}

function requireDefinition(definition) {
  if (!definition || typeof definition.mount !== "function") {
    throw new TypeError("A component definition must provide mount(container, props)");
  }
}

function exclusive(container, operation) {
  if (operations.has(container)) {
    throw new container.ownerDocument.defaultView.DOMException(
      "Cannot re-enter a Vanilla UI host lifecycle operation",
      "InvalidStateError",
    );
  }
  operations.add(container);
  try {
    return operation();
  } finally {
    operations.delete(container);
  }
}

function cleanupFailedMount(
  container,
  error,
  instance,
  message = "Component mount and cleanup failed",
  preexisting = [],
) {
  const errors = [error];
  try {
    if (typeof instance?.destroy === "function") instance.destroy();
  } catch (cause) {
    errors.push(cause);
  }
  for (const slot of container.querySelectorAll("[data-vui-slot]")) {
    try {
      contentSlots.release(slot);
    } catch (cause) {
      errors.push(cause);
    }
  }
  // Discard everything the failed lifecycle added while restoring the content the
  // host already carried, including nodes the failure relocated inside the host.
  // Nodes the failure moved out of the host stay where they are, so borrowed
  // content released above is never taken back from its origin.
  container.replaceChildren(...preexisting.filter(
    (node) => node.parentNode === null || container.contains(node),
  ));
  try {
    layerManager.refresh(container.ownerDocument);
  } catch (cause) {
    errors.push(cause);
  }
  if (errors.length > 1) {
    throw new AggregateError(errors, message, { cause: error });
  }
  throw error;
}

function dispose(container) {
  const record = instances.get(container);
  if (!record) return false;
  instances.delete(container);
  try {
    record.instance.destroy();
  } catch (error) {
    cleanupFailedMount(container, error, undefined, "Component disposal and cleanup failed");
  }
  return true;
}

export function mount(definition, container, props = {}) {
  requireDefinition(definition);
  requireContainer(container);
  const initialize = definition.mount;
  return exclusive(container, () => {
    dispose(container);
    // Captured after dispose so a previous component's teardown is not resurrected,
    // and before initialize so a failed mount can restore what the host carried.
    const preexisting = [...container.childNodes];
    let instance;
    try {
      instance = initialize.call(definition, container, props);
      if (
        !instance ||
        typeof instance.update !== "function" ||
        typeof instance.destroy !== "function"
      ) {
        throw new TypeError("A component must return update() and destroy() methods");
      }
    } catch (error) {
      cleanupFailedMount(container, error, instance, undefined, preexisting);
    }
    instances.set(container, { definition, instance });
    return instance;
  });
}

export function update(container, props = {}) {
  requireContainer(container);
  return exclusive(container, () => {
    const record = instances.get(container);
    if (!record) {
      throw new Error("Cannot update an unmounted Vanilla UI container");
    }
    record.instance.update(props);
    return record.instance;
  });
}

export function getInstance(container) {
  requireContainer(container);
  return instances.get(container)?.instance;
}

export function unmount(container) {
  requireContainer(container);
  return exclusive(container, () => dispose(container));
}
