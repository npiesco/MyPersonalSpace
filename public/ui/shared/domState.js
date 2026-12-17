import { focusScope } from "./focusScope.js";

export function createParts(document, component, structure) {
  return Object.fromEntries(Object.entries(structure).map(([name, definition]) => {
    const node = document.createElement(typeof definition === "string" ? definition : definition.tag);
    node.className = `vui-${component}-${name}`;
    node.dataset.vuiPart = name;
    if (typeof definition === "object" && definition.slot) node.dataset.vuiSlot = name;
    return [name, node];
  }));
}

export function keyedItems(items, keyOf) {
  const occurrences = new Map();
  return items.map((item, index) => {
    const identity = String(keyOf(item, index));
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return { item, index, key: JSON.stringify([identity, occurrence]) };
  });
}

export function focusedWithin(root) {
  const focused = root.ownerDocument.activeElement;
  return root.contains(focused) ? focused : null;
}

function availableFocus(root, node) {
  return Boolean(
    node?.isConnected &&
    root.contains(node) &&
    !node.matches(":disabled") &&
    !node.closest("[hidden], [inert], [aria-hidden='true']") &&
    node.getClientRects().length,
  );
}

export function focusAfterUpdate(root, previous, preferred) {
  if (!previous || availableFocus(root, previous)) return;
  const current = root.ownerDocument.activeElement;
  if (
    current !== previous &&
    current !== root.ownerDocument.body &&
    current?.isConnected &&
    !root.contains(current)
  ) return;
  const target = availableFocus(root, preferred)
    ? preferred
    : focusScope.tabbables(root).find((node) => availableFocus(root, node)) ?? root;
  if (target === root && !root.hasAttribute("tabindex")) root.tabIndex = -1;
  target.focus({ preventScroll: true });
}

export function reconcileKeyed(
  parent,
  items,
  keyOf,
  create,
  update,
  remove,
) {
  const focused = focusedWithin(parent);
  const seen = new Set();
  const existing = new Map(
    [...parent.children].map((node) => [
      node.dataset.vuiKey,
      node,
    ]),
  );
  const ordered = items.map((item, index) => {
    const itemKey = String(keyOf(item, index));
    if (seen.has(itemKey)) {
      throw new Error(`Duplicate keyed item: ${itemKey}`);
    }
    seen.add(itemKey);
    const node = existing.get(itemKey) ?? create(item, index);
    node.dataset.vuiKey = itemKey;
    existing.delete(itemKey);
    update(node, item, index);
    return node;
  });
  for (const node of existing.values()) {
    remove?.(node);
    if (node.parentNode === parent) {
      node.remove();
    }
  }
  const focusIndex = ordered.findIndex((node) => node.contains(focused));
  function placeBefore(nodes, boundary) {
    for (let index = nodes.length - 1; index >= 0; index -= 1) {
      const node = nodes[index];
      if (node.parentNode !== parent || node.nextElementSibling !== boundary) {
        parent.insertBefore(node, boundary);
      }
      boundary = node;
    }
  }
  // Moving a focused subtree with insertBefore blurs it. Move its siblings instead.
  if (focusIndex >= 0) {
    placeBefore(ordered.slice(0, focusIndex), ordered[focusIndex]);
    placeBefore(ordered.slice(focusIndex + 1), null);
  } else {
    placeBefore(ordered, null);
  }
  return ordered;
}

export function setText(node, value) {
  const text = String(value ?? "");
  if (node.textContent !== text) {
    node.textContent = text;
  }
}

export const domState = Object.freeze({
  createParts,
  focusAfterUpdate,
  focusedWithin,
  keyedItems,
  reconcileKeyed,
  setText,
});
