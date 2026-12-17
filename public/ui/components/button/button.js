import { emit } from "../../shared/events.js";

const defaults = Object.freeze({
  disabled: false,
  label: "Click Me",
});

export const buttonDefinition = {
  defaults,
  mount(container, initialProps = {}) {
    let props = {
      ...defaults,
      ...initialProps,
    };
    const document = container.ownerDocument;
    const wrapper = document.createElement("div");
    wrapper.className = "vui-button-component";
    const button = document.createElement("button");
    button.className = "vui-button";
    button.type = "button";
    wrapper.append(button);
    container.replaceChildren(wrapper);

    function render() {
      button.disabled = Boolean(props.disabled);
      button.textContent = String(props.label);
    }

    function click(event) {
      emit(event.currentTarget, "vui:button-click", {
        label: event.currentTarget.textContent,
      });
    }

    button.addEventListener("click", click);
    render();

    return {
      update(nextProps = {}) {
        props = { ...props, ...nextProps };
        render();
      },
      destroy() {
        button.removeEventListener("click", click);
        container.replaceChildren();
      },
    };
  },
};
