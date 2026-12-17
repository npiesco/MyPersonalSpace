const selector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function tabbables(root) {
  return [...root.querySelectorAll(selector)].filter(
    (element) =>
      !element.closest("[hidden], [inert], [aria-hidden='true']") &&
      element.getClientRects().length > 0,
  );
}

export function handleTab(root, event) {
  const elements = tabbables(root);
  if (elements.length === 0) {
    event.preventDefault();
    root.focus();
    return;
  }
  const current = root.ownerDocument.activeElement;
  const index = elements.indexOf(current);
  if (event.shiftKey && (index <= 0 || index === -1)) {
    event.preventDefault();
    elements.at(-1).focus();
  } else if (!event.shiftKey && index === elements.length - 1) {
    event.preventDefault();
    elements[0].focus();
  }
}

export const focusScope = Object.freeze({ handleTab, tabbables });
