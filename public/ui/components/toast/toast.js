import { createIcon } from "../../shared/icons.js";

const defaults = Object.freeze({ durationMs: 5000, message: "Notification", triggerLabel: "Show toast" });
export const toastDefinition = { defaults, mount(container, initial = {}) {
  let props = { ...defaults, ...initial }; const timers = new Set(), d = container.ownerDocument;
  const trigger = d.createElement("button"); trigger.className = "vui-toast-trigger"; trigger.type = "button";
  const region = d.createElement("div"); region.className = "vui-toast-region"; region.setAttribute("aria-live", "polite"); container.replaceChildren(trigger, region);
  function remove(toast) { toast.remove(); }
  function show() { const toast = d.createElement("div"); toast.className = "vui-toast-message"; toast.role = "status"; const text = d.createElement("span"); text.textContent = props.message; const close = d.createElement("button"); close.className = "vui-toast-close"; close.type = "button"; close.append(createIcon(d, "close")); close.setAttribute("aria-label", "Dismiss notification"); close.addEventListener("click", () => remove(toast), { once: true }); toast.append(text, close); region.append(toast); if (props.durationMs > 0) { const timer = globalThis.setTimeout(() => { timers.delete(timer); remove(toast); }, props.durationMs); timers.add(timer); } }
  function render() { trigger.textContent = props.triggerLabel; }
  trigger.addEventListener("click", show); render();
  return { show, update(next = {}) { props = { ...props, ...next }; render(); }, destroy() { trigger.removeEventListener("click", show); for (const timer of timers) globalThis.clearTimeout(timer); container.replaceChildren(); } };
}};
