const records = new WeakMap();
const owners = new WeakMap();
const leases = new WeakMap();
const carrierLeases = new WeakMap();
const prepared = new WeakMap();

function requireHost(host) {
  if (host?.nodeType !== 1 || !host.ownerDocument?.defaultView) {
    throw new TypeError("A content slot requires a browser-owned element");
  }
}

function restore(record, host) {
  for (const entry of record?.nodes ?? []) {
    if (entry.parent && entry.parent !== host) {
      entry.parent.insertBefore(entry.node, entry.nextSibling?.parentNode === entry.parent ? entry.nextSibling : null);
    } else {
      entry.node.remove();
    }
  }
}

export function assertWritable(host, value) {
  requireHost(host);
  const current = records.get(host);
  if (current && Object.is(current.value, value)) return;
  if (owners.has(host)) {
    throw new host.ownerDocument.defaultView.DOMException("Cannot replace a framework-owned slot", "InvalidStateError");
  }
}

export function release(host) {
  requireHost(host);
  const record = records.get(host);
  if (!record) return;
  if (owners.has(host)) {
    const lease = leases.get(owners.get(host)?.token);
    if (!lease?.carrier) records.delete(host);
    return;
  }
  restore(record, host);
  records.delete(host);
  host.replaceChildren();
}

export function assertCarrierAvailable(carrier, token) {
  requireHost(carrier);
  const existing = carrierLeases.get(carrier);
  if (existing && existing !== token) {
    throw new carrier.ownerDocument.defaultView.DOMException("Slot carrier already has an owner", "InvalidStateError");
  }
}

export function acquireLease(host, owner, carrier) {
  requireHost(host);
  if (owners.has(host)) {
    throw new host.ownerDocument.defaultView.DOMException("Content slot already has an owner", "InvalidStateError");
  }
  const current = records.get(host);
  if (carrier !== undefined) {
    assertCarrierAvailable(carrier);
    if (carrier.ownerDocument !== host.ownerDocument) {
      throw new TypeError("A slot carrier must belong to its host document");
    }
    set(host, carrier);
    // Keep the core value as its no-op baseline while the framework owns content.
    records.get(host).value = current?.value;
  } else {
    release(host);
    records.set(host, { value: current?.value, nodes: [] });
  }
  const token = Object.freeze({});
  owners.set(host, { token, owner });
  leases.set(token, { host, owner, carrier });
  if (carrier !== undefined) carrierLeases.set(carrier, token);
  return token;
}

export function releaseLease(token) {
  if (!leases.has(token)) throw new TypeError("Unknown content-slot lease");
  const record = leases.get(token);
  if (!record) return false;
  const { host, owner, carrier } = record;
  leases.set(token, null);
  owners.delete(host);
  if (owner !== undefined && host.dataset.vuiPortalOwner === owner) delete host.dataset.vuiPortalOwner;
  if (carrier !== undefined) {
    carrierLeases.delete(carrier);
    release(host);
  }
  else records.delete(host);
  return true;
}

function unusable(node, root) {
  const Node = root.ownerDocument.defaultView.Node;
  return node === root || node.contains(root) ||
    node.nodeType === Node.DOCUMENT_NODE ||
    node.nodeType === Node.DOCUMENT_TYPE_NODE ||
    node.nodeType === Node.ATTRIBUTE_NODE;
}

function validateChanges(changes, root) {
  for (const change of changes) {
    const { host, value, current, node } = change;
    assertWritable(host, value);
    if (records.get(host) !== current) {
      throw new host.ownerDocument.defaultView.DOMException("Content slot changed during preparation", "InvalidStateError");
    }
    if (!node) continue;
    if (unusable(node, host) || (root && unusable(node, root)) ||
        changes.some((other) => other !== change &&
          (node.contains(other.host) || other.host.contains(node) ||
            (other.node && (node.contains(other.node) || other.node.contains(node)))))) {
      throw new host.ownerDocument.defaultView.DOMException("Invalid or shared content-slot node", "HierarchyRequestError");
    }
  }
}

export function prepareAll(entries, root) {
  if (root !== undefined) requireHost(root);
  const hosts = new Set();
  const changes = entries.map(([host, value]) => {
    assertWritable(host, value);
    if (hosts.has(host)) throw new TypeError("A content slot may be prepared only once");
    hosts.add(host);
    const current = records.get(host);
    if (current && Object.is(current.value, value)) return { host, value, current, unchanged: true };
    const resolved = typeof value === "function" ? value(host.ownerDocument) : value;
    return {
      host,
      value,
      current,
      ...(resolved instanceof host.ownerDocument.defaultView.Node
        ? { node: resolved }
        : { text: String(resolved ?? "") }),
    };
  });
  validateChanges(changes, root);
  const token = Object.freeze({});
  prepared.set(token, { changes, root });
  return token;
}

export function commit(token) {
  const record = prepared.get(token);
  if (!record) throw new TypeError("Unknown or consumed content-slot preparation");
  const { changes, root } = record;
  validateChanges(changes, root);
  prepared.delete(token);
  for (const { host, value, node, text, unchanged } of changes) {
    if (unchanged) continue;
    release(host);
    if (node) {
      const nodes = node.nodeType === node.DOCUMENT_FRAGMENT_NODE ? [...node.childNodes] : [node];
      const next = { value, nodes: nodes.map((child) => ({
        node: child, parent: child.parentNode, nextSibling: child.nextSibling,
      })) };
      host.replaceChildren(node);
      records.set(host, next);
    } else {
      host.textContent = text;
      records.set(host, { value, nodes: [] });
    }
  }
}

export function set(host, value) {
  commit(prepareAll([[host, value]]));
}

/**
 * A keyed group of slot values owned by one component.
 *
 * Components that render lists (accordion items, tab panels, carousel slides)
 * cannot use prepareAll directly: their hosts do not exist until the list has
 * been reconciled, and a carousel shows one of many values at a time. A
 * collection splits the work in two, so composition is resolved and validated
 * before the component touches the DOM, and content that is not currently
 * shown keeps its resolved node instead of being rebuilt:
 *
 *   const plan = slots.prepare([[key, value], ...]);  // no DOM mutation
 *   slots.place(plan, [[key, host], ...]);            // one atomic write
 *
 * A key that loses its host, or disappears from the next prepare, has its
 * content released back to wherever the caller took it from, so nothing is
 * stranded in a discarded subtree. clear() releases everything on teardown.
 */
export function collection(root) {
  requireHost(root);
  const entries = new Map();
  const plans = new WeakMap();

  function prepare(values) {
    const next = new Map();
    for (const [key, value] of values) {
      const name = String(key);
      if (next.has(name)) throw new TypeError("A content-slot key may be prepared only once");
      const current = entries.get(name);
      next.set(name, {
        value,
        resolved: current && Object.is(current.value, value)
          ? current.resolved
          : typeof value === "function" ? value(root.ownerDocument) : value,
      });
    }
    const Node = root.ownerDocument.defaultView.Node;
    const content = [...next.values()]
      .map((entry) => entry.resolved)
      .filter((resolved) => resolved instanceof Node);
    content.forEach((node, position) => {
      if (unusable(node, root) || content.some((other, index) =>
        index !== position && (other === node || node.contains(other) || other.contains(node)))) {
        throw new root.ownerDocument.defaultView.DOMException("Invalid or shared content-slot node", "HierarchyRequestError");
      }
    });
    const token = Object.freeze({});
    plans.set(token, next);
    return token;
  }

  function place(token, hosts) {
    const next = plans.get(token);
    if (!next) throw new TypeError("Unknown or consumed content-slot preparation");
    const targets = new Map();
    for (const [key, host] of hosts) {
      const name = String(key);
      if (!next.has(name)) throw new TypeError(`Unknown content-slot key: ${name}`);
      if (targets.has(name)) throw new TypeError("A content-slot key may be placed only once");
      requireHost(host);
      targets.set(name, host);
    }
    const content = prepareAll([...targets].map(([name, host]) => [host, next.get(name).resolved]), root);
    plans.delete(token);
    // Hosts that keep a value are rewritten by the commit below; the rest are
    // released here so vacated and dropped keys hand their content back.
    const retained = new Set(targets.values());
    for (const entry of entries.values()) {
      if (entry.host && !retained.has(entry.host)) release(entry.host);
    }
    commit(content);
    entries.clear();
    for (const [name, entry] of next) {
      entries.set(name, { ...entry, host: targets.get(name) ?? null });
    }
  }

  function clear() {
    for (const entry of entries.values()) {
      if (entry.host) release(entry.host);
    }
    entries.clear();
  }

  return Object.freeze({ clear, place, prepare });
}

export const contentSlots = Object.freeze({ acquireLease, assertCarrierAvailable, assertWritable, collection, commit, prepareAll, release, releaseLease, set });
