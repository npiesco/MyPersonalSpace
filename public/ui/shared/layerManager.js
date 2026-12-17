import { focusScope } from "./focusScope.js";
import { scrollLock } from "./scrollLock.js";

const documents = new WeakMap();

function inertOutside(root, records) {
  let branch = root;
  while (branch?.parentElement) {
    const parent = branch.parentElement;
    for (const sibling of parent.children) {
      if (sibling === branch) continue;
      if (!records.has(sibling)) {
        records.set(sibling, {
          ariaHidden: sibling.getAttribute("aria-hidden"),
          inert: sibling.inert,
        });
      }
      sibling.inert = true;
      sibling.setAttribute("aria-hidden", "true");
    }
    if (parent === root.ownerDocument.body) break;
    branch = parent;
  }
}

function restoreInert(records) {
  for (const [element, record] of records) {
    element.inert = record.inert;
    if (record.ariaHidden === null) {
      element.removeAttribute("aria-hidden");
    } else {
      element.setAttribute("aria-hidden", record.ariaHidden);
    }
  }
  records.clear();
}

function refreshInert(state) {
  restoreInert(state.inertRecords);
  const modal = state.stack.findLast((layer) => layer.modal);
  if (modal) {
    inertOutside(modal.root, state.inertRecords);
  }
}

function stateFor(document) {
  let state = documents.get(document);
  if (state) return state;
  state = { inertRecords: new Map(), stack: [] };
  state.keydown = (event) => {
    const topLayer = state.stack.at(-1);
    if (!topLayer) return;
    if (event.key === "Escape") {
      const dismissLayer = [...state.stack]
        .reverse()
        .find((layer) => layer.dismissEscape);
      if (!dismissLayer) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      dismissLayer.onDismiss("escape");
    } else if (event.key === "Tab") {
      const modal = state.stack.findLast((layer) => layer.modal);
      if (modal) {
        focusScope.handleTab(modal.focusRoot, event);
      }
    }
  };
  state.pointerdown = (event) => {
    const layer = state.stack.at(-1);
    if (
      !layer?.dismissOutside ||
      layer.root.contains(event.target) ||
      layer.trigger?.contains(event.target)
    ) {
      return;
    }
    layer.onDismiss("outside");
  };
  state.focusin = (event) => {
    const layer = state.stack.findLast((entry) => entry.focusRoot?.contains(event.target));
    if (layer) layer.focusedElement = event.target;
  };
  document.addEventListener("keydown", state.keydown, true);
  document.addEventListener("pointerdown", state.pointerdown, true);
  document.addEventListener("focusin", state.focusin, true);
  documents.set(document, state);
  return state;
}

export function open(options) {
  const document = options?.root?.ownerDocument;
  if (!document?.defaultView || typeof options.root.contains !== "function") {
    throw new TypeError("A layer requires a browser-owned root");
  }
  if ((options.modal || options.moveFocus !== false) &&
      (options.focusRoot?.ownerDocument !== document ||
        typeof options.focusRoot.querySelectorAll !== "function" ||
        typeof options.focusRoot.focus !== "function")) {
    throw new TypeError("A layer requires a focus root in its document");
  }
  if (options.initialFocus !== undefined && options.initialFocus !== null &&
      (options.initialFocus.ownerDocument !== document ||
        typeof options.initialFocus.focus !== "function")) {
    throw new TypeError("A layer requires a valid initial focus target");
  }
  if ((options.dismissOutside || options.dismissEscape !== false) && typeof options.onDismiss !== "function") {
    throw new TypeError("A dismissible layer requires an onDismiss callback");
  }
  const layer = {
    document,
    body: document.body,
    dismissOutside: Boolean(options.dismissOutside),
    dismissEscape: options.dismissEscape !== false,
    focusRoot: options.focusRoot,
    modal: Boolean(options.modal),
    moveFocus: options.moveFocus !== false,
    onDismiss: options.onDismiss,
    previousFocus: document.activeElement,
    focusedElement: null,
    root: options.root,
    trigger: options.trigger,
  };
  if (layer.modal) {
    layer.scrollLease = scrollLock.acquireLease(document);
  }
  const state = stateFor(document);
  state.stack.push(layer);
  refreshInert(state);
  if (options.moveFocus !== false) {
    const initialFocus =
      options.initialFocus ??
      focusScope.tabbables(options.focusRoot)[0] ??
      options.focusRoot;
    initialFocus.focus();
  }
  return layer;
}

export function close(layer, options = {}) {
  if (!layer) return;
  const document = layer.document;
  const state = documents.get(document);
  const index = state?.stack.indexOf(layer) ?? -1;
  if (index === -1) return;
  const wasTop = index === state.stack.length - 1;
  state.stack.splice(index, 1);
  refreshInert(state);
  if (layer.modal) {
    scrollLock.releaseLease(layer.scrollLease);
  }
  if (state.stack.length === 0) {
    document.removeEventListener("keydown", state.keydown, true);
    document.removeEventListener("pointerdown", state.pointerdown, true);
    document.removeEventListener("focusin", state.focusin, true);
    documents.delete(document);
  }
  if (wasTop && options.restoreFocus !== false) {
    const previousVisible =
      layer.previousFocus?.isConnected &&
      layer.previousFocus.getClientRects().length > 0;
    const target = previousVisible
      ? layer.previousFocus
      : layer.trigger;
    target?.focus();
  }
}

export function refresh(document) {
  const state = documents.get(document);
  if (!state) return;
  const moved = new Set();
  for (const layer of [...state.stack]) {
    if (!layer.root.isConnected || layer.root.ownerDocument !== document) {
      close(layer, { restoreFocus: false });
      continue;
    }
    if (layer.body !== document.body) {
      if (layer.modal) {
        const next = scrollLock.acquireLease(document);
        const previous = layer.scrollLease;
        layer.scrollLease = next;
        scrollLock.releaseLease(previous);
      }
      layer.body = document.body;
      moved.add(layer);
    }
  }
  refreshInert(state);
  const focusOwned = state.stack.some((layer) => layer.focusRoot?.contains(document.activeElement));
  const owner = state.stack.findLast((layer) =>
    moved.has(layer) && layer.focusRoot && (layer.focusedElement || layer.moveFocus));
  if (owner && !focusOwned) {
    const previous = owner.focusedElement;
    const usable = previous?.isConnected && owner.focusRoot.contains(previous) &&
      previous.getClientRects().length > 0 &&
      !previous.matches(":disabled") &&
      !previous.closest("[hidden], [inert], [aria-hidden='true']");
    const target = usable ? previous : focusScope.tabbables(owner.focusRoot)[0] ?? owner.focusRoot;
    target.focus();
  }
}

export const layerManager = Object.freeze({ close, open, refresh });
