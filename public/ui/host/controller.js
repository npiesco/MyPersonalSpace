import { getInstance, mount, unmount, update } from "../runtime.js";
import { contentSlots } from "../shared/contentSlots.js";
import { prepareProps, snapshotData, snapshotProps } from "./props.js";

const owners = new WeakMap();

function invalidState(host, message) {
  return new host.ownerDocument.defaultView.DOMException(message, "InvalidStateError");
}

function requireHost(host) {
  const view = host?.ownerDocument?.defaultView;
  if (!view || !(host instanceof view.HTMLElement)) {
    throw new TypeError("A binding requires a browser-owned HTML host element");
  }
  if (host.matches("area, base, br, col, embed, hr, img, input, link, meta, param, source, track, wbr")) {
    throw new TypeError("A binding host must be able to contain component DOM");
  }
}

function prepareOptions(host, definition, options, owner, leases) {
  requireHost(host);
  if (!definition || typeof definition.mount !== "function") {
    throw new TypeError("A component definition must provide mount(container, props)");
  }
  if (definition.defaults !== undefined) snapshotProps(definition.defaults);
  if ((owners.has(host) && owners.get(host) !== owner) ||
      (getInstance(host) && owners.get(host) !== owner)) {
    throw invalidState(host, "The host already has a mounted owner");
  }
  const props = snapshotProps(options.props === undefined ? {} : options.props);
  const callbacks = snapshotProps(options.on === undefined ? {} : options.on);
  for (const [name, handler] of Object.entries(callbacks)) {
    if (!name || typeof handler !== "function") {
      throw new TypeError(`Invalid event handler: ${name}`);
    }
  }
  const descriptors = options.slots === undefined ? [] : options.slots;
  if (!Array.isArray(descriptors)) throw new TypeError("Host slots must be an array");
  const names = new Set();
  const properties = new Set();
  const carriers = [];
  const slots = Array.from(descriptors, (entry) => {
    const slot = snapshotProps(entry);
    if (typeof slot.name !== "string" || !slot.name ||
        typeof slot.prop !== "string" || !slot.prop ||
        names.has(slot.name) || properties.has(slot.prop)) {
      throw new TypeError("Host slots require distinct names and prop keys");
    }
    if (slot.owner !== undefined && typeof slot.owner !== "string") {
      throw new TypeError("A slot owner must be a string");
    }
    names.add(slot.name);
    properties.add(slot.prop);
    if (slot.carrier !== undefined) {
      requireHost(slot.carrier);
      const existing = [...leases.values()].find((record) => record.carrier === slot.carrier);
      contentSlots.assertCarrierAvailable(slot.carrier, existing?.token);
      if (slot.carrier.ownerDocument !== host.ownerDocument ||
          slot.carrier === host || slot.carrier.contains(host) ||
          carriers.some((node) => node.contains(slot.carrier) || slot.carrier.contains(node))) {
        throw new TypeError("Slot carriers must be distinct elements in the host document");
      }
      carriers.push(slot.carrier);
    }
    delete props[slot.prop];
    return slot;
  });
  return { host, definition, props, callbacks, slots };
}

function throwErrors(errors, message) {
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, message, { cause: errors[0] });
}

/**
 * Bind one framework/native host. update() is a complete render input: absent
 * props reset to definition defaults, absent handlers and slots are removed.
 * DOM and opaque/accessor-bearing nested values use identity, not deep observation.
 */
export function bindHost(host, definition, initial = {}) {
  const owner = {};
  let active;
  let previous;
  let phase = "idle";
  let destroyRequested = false;
  let callbacks = Object.create(null);
  const listeners = new Map();
  const leases = new Map();
  let slotHosts = Object.freeze(Object.create(null));

  function detachListeners() {
    for (const [name, listener] of listeners) {
      active.host.removeEventListener(name, listener);
    }
    listeners.clear();
    callbacks = Object.create(null);
  }

  function setCallbacks(next) {
    for (const [name, listener] of listeners) {
      if (!Object.hasOwn(next, name)) {
        active.host.removeEventListener(name, listener);
        listeners.delete(name);
      }
    }
    callbacks = next;
    for (const name of Object.keys(next)) {
      if (listeners.has(name)) continue;
      const listener = (event) => callbacks[name]?.(event);
      active.host.addEventListener(name, listener);
      listeners.set(name, listener);
    }
  }

  function releaseSlots(errors, keep = () => false) {
    for (const [name, record] of leases) {
      if (keep(record)) continue;
      leases.delete(name);
      try {
        contentSlots.releaseLease(record.token);
      } catch (error) {
        errors.push(error);
      }
    }
    slotHosts = Object.freeze(Object.fromEntries(
      [...leases].map(([name, record]) => [name, record.host]),
    ));
  }

  function disposeActive() {
    if (!active) return;
    const errors = [];
    detachListeners();
    releaseSlots(errors);
    const target = active.host;
    try {
      unmount(target);
    } catch (error) {
      errors.push(error);
    } finally {
      if (owners.get(target) === owner) owners.delete(target);
      active = undefined;
      previous = undefined;
    }
    throwErrors(errors, "Host disposal failed");
  }

  function acquireSlots(next) {
    const available = [...next.host.querySelectorAll("[data-vui-slot]")].filter((node) => {
      const parent = node.parentElement?.closest("[data-vui-slot]");
      return !parent || parent === next.host || !next.host.contains(parent);
    });
    for (const slot of next.slots) {
      if (leases.has(slot.name)) continue;
      const target = available.find((node) => node.dataset.vuiSlot === slot.name);
      if (!target) throw new Error(`Component has no content host for slot ${slot.name}`);
      const token = contentSlots.acquireLease(target, slot.owner, slot.carrier);
      leases.set(slot.name, { ...slot, host: target, token });
    }
    slotHosts = Object.freeze(Object.fromEntries(
      [...leases].map(([name, record]) => [name, record.host]),
    ));
  }

  function apply(options = {}) {
    if (phase === "disposed") throw new Error("Cannot update a disposed host binding");
    if (phase !== "idle") {
      throw invalidState(active?.host ?? host, "Cannot re-enter a host binding update");
    }
    if (!options || typeof options !== "object" || Array.isArray(options)) {
      throw new TypeError("Host options must be an object");
    }
    const envelope = snapshotProps(options);
    const next = prepareOptions(
      Object.hasOwn(envelope, "host") ? options.host : active?.host ?? host,
      Object.hasOwn(envelope, "definition") ? options.definition : active?.definition ?? definition,
      envelope,
      owner,
      leases,
    );
    const replace = !active || active.host !== next.host || active.definition !== next.definition;
    const prepared = prepareProps(replace ? null : previous, next.props, next.definition.defaults);
    const retained = (record) => next.slots.some((slot) =>
      slot.name === record.name && slot.prop === record.prop &&
      slot.carrier === record.carrier && slot.owner === record.owner);
    if (!replace) {
      for (const record of leases.values()) {
        if (!retained(record)) {
          const reset = prepareProps({ [record.prop]: null }, next.props, next.definition.defaults);
          if (!Object.hasOwn(prepared.changes, record.prop)) {
            Object.defineProperty(prepared.changes, record.prop, {
              value: reset.changes[record.prop], enumerable: true, configurable: true, writable: true,
            });
          }
        }
      }
    }
    phase = "updating";
    try {
      if (replace) {
        disposeActive();
        if (destroyRequested) {
          phase = "disposed";
          return binding;
        }
        active = next;
        owners.set(next.host, owner);
        setCallbacks(next.callbacks);
        mount(next.definition, next.host, snapshotData(prepared.snapshot));
      } else {
        const errors = [];
        releaseSlots(errors, retained);
        throwErrors(errors, "Slot release failed");
        setCallbacks(next.callbacks);
        if (Object.keys(prepared.changes).length) {
          update(next.host, snapshotData(prepared.changes));
        }
      }
      if (destroyRequested) {
        phase = "idle";
        destroy();
        return binding;
      }
      acquireSlots(next);
      active = next;
      previous = prepared.snapshot;
    } catch (error) {
      const errors = [error];
      try {
        disposeActive();
      } catch (cause) {
        errors.push(cause);
      }
      phase = "disposed";
      throwErrors(errors, "Host update and cleanup failed");
    } finally {
      if (phase !== "disposed") phase = "idle";
      if (destroyRequested && phase !== "disposed") destroy();
    }
    return binding;
  }

  function destroy() {
    if (phase === "disposed") return;
    if (phase !== "idle") {
      destroyRequested = true;
      return;
    }
    phase = "disposed";
    disposeActive();
  }

  const binding = Object.freeze({
    update: apply,
    destroy,
    get host() { return active?.host; },
    get definition() { return active?.definition; },
    get instance() { return active ? getInstance(active.host) : undefined; },
    get slotHosts() { return slotHosts; },
    get disposed() { return phase === "disposed"; },
  });
  apply(initial);
  return binding;
}
