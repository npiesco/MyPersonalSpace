import { domState } from "../../shared/domState.js";
import { emit } from "../../shared/events.js";

const defaults = Object.freeze({
  options: [
    { label: "One", value: "one" },
    { label: "Two", value: "two" },
  ],
  type: "single",
  value: "one",
});

export const toggleGroupDefinition = {
  defaults,
  mount(container, initialProps = {}) {
    let props = { ...defaults, ...initialProps };
    let value = props.value;
    const document = container.ownerDocument;
    const group = document.createElement("div");
    group.className = "vui-toggle-group";
    group.role = "group";
    container.replaceChildren(group);
    let buttons = [];

    function selected(candidate) {
      return props.type === "multiple"
        ? Array.isArray(value) && value.includes(candidate)
        : value === candidate;
    }

    function activate(candidate) {
      const previous = value;
      if (props.type === "multiple") {
        const values = new Set(Array.isArray(value) ? value : []);
        values.has(candidate) ? values.delete(candidate) : values.add(candidate);
        value = [...values];
      } else {
        if (value === candidate) return;
        value = candidate;
      }
      applyState();
      // The selection is what an application acts on, so it travels with the
      // event. A programmatic update() is the application's own change and is
      // not announced back to it.
      if (value !== previous) {
        emit(container, "vui:toggle-group-change", {
          value: Array.isArray(value) ? [...value] : value,
        });
      }
    }

    function applyState() {
      buttons.forEach((button) => {
        const pressed = selected(button.dataset.value);
        button.setAttribute("aria-pressed", String(pressed));
        button.classList.toggle("is-pressed", pressed);
      });
    }

    function render() {
      const focused = domState.focusedWithin(group);
      const tabStopKey = buttons.find((button) => button === focused || button.tabIndex === 0)?.dataset.vuiKey;
      buttons = domState.reconcileKeyed(
        group,
        domState.keyedItems(props.options, (option) => option.value),
        (entry) => entry.key,
        () => {
          const button = document.createElement("button");
          button.className = "vui-toggle-group-item";
          button.type = "button";
          return button;
        },
        (button, entry) => {
          button.dataset.value = entry.item.value;
          domState.setText(button, entry.item.label);
        },
      );
      const available = new Set(props.options.map((option) => option.value));
      value = Array.isArray(value)
        ? value.filter((candidate) => available.has(candidate))
        : available.has(value) ? value : "";
      const tabStop = buttons.find((button) => button.dataset.vuiKey === tabStopKey) ?? buttons[0];
      buttons.forEach((button) => { button.tabIndex = button === tabStop ? 0 : -1; });
      applyState();
      domState.focusAfterUpdate(group, focused, tabStop);
    }

    function click(event) {
      const button = event.target.closest(".vui-toggle-group-item");
      if (!button || !group.contains(button)) return;
      buttons.forEach((candidate) => { candidate.tabIndex = candidate === button ? 0 : -1; });
      activate(button.dataset.value);
    }

    function keydown(event) {
      const button = event.target.closest(".vui-toggle-group-item");
      if (!button || !group.contains(button) || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      const next = (buttons.indexOf(button) + delta + buttons.length) % buttons.length;
      buttons.forEach((candidate, index) => { candidate.tabIndex = index === next ? 0 : -1; });
      buttons[next].focus();
    }

    group.addEventListener("click", click);
    group.addEventListener("keydown", keydown);
    render();
    return {
      update(nextProps = {}) {
        props = { ...props, ...nextProps };
        if (Object.hasOwn(nextProps, "value")) value = props.value;
        render();
      },
      destroy() {
        group.removeEventListener("click", click);
        group.removeEventListener("keydown", keydown);
        container.replaceChildren();
      },
    };
  },
};
