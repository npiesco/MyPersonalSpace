const defaults = Object.freeze({ text: "Badge", variant: "neutral" });
export const badgeDefinition = { defaults, mount(container, initial = {}) {
  let props = { ...defaults, ...initial };
  const badge = container.ownerDocument.createElement("span"); badge.className = "vui-badge"; badge.role = "status"; container.replaceChildren(badge);
  function render() { badge.className = `vui-badge is-${props.variant}`; badge.textContent = props.text; }
  render(); return { update(next = {}) { props = { ...props, ...next }; render(); }, destroy() { container.replaceChildren(); } };
}};
