import { instanceIdentity } from "../../shared/instanceIdentity.js";
import { domState } from "../../shared/domState.js";
import { emit } from "../../shared/events.js";
import { formControl } from "../../shared/formControl.js";


const defaults = Object.freeze({
  disabled: false,
  form: "",
  label: "Select",
  name: "",
  options: [
    { label: "Option 1", value: "one" },
    { label: "Option 2", value: "two" },
  ],
  required: false,
  value: "one",
});

export const selectDefinition = {
  defaults,
  mount(container, initialProps = {}) {
    const id = `vui-select-${instanceIdentity()}`;
    let props = { ...defaults, ...initialProps };
    let value = props.value;
    const document = container.ownerDocument;
    const wrapper = document.createElement("div");
    wrapper.className = "vui-select-group";
    const label = document.createElement("label");
    label.htmlFor = id;
    const select = document.createElement("select");
    select.id = id;
    select.className = "vui-select";
    wrapper.append(label, select);
    container.replaceChildren(wrapper);

    function availableValue(candidate) {
      return props.options.some(
        (option) => option.value === candidate,
      )
        ? candidate
        : props.options[0]?.value ?? "";
    }

    function render() {
      domState.setText(label, props.label);
      domState.reconcileKeyed(
        select,
        props.options,
        (option) => option.value,
        () => document.createElement("option"),
        (optionElement, option) => {
          optionElement.value = option.value;
          domState.setText(optionElement, option.label);
        },
      );
      value = availableValue(value);
      select.value = value;
      formControl.apply(select, {
        disabled: props.disabled,
        form: props.form,
        name: props.name,
        required: props.required,
      });
    }

    function changed() {
      const nextValue = select.value;
      value = nextValue;
      emit(container, "vui:select-change", {
        value: nextValue,
      });
    }

    select.addEventListener("change", changed);
    render();
    return {
      update(next = {}) {
        props = { ...props, ...next };
        if (Object.hasOwn(next, "value")) {
          value = props.value;
        }
        render();
      },
      destroy() {
        select.removeEventListener("change", changed);
        container.replaceChildren();
      },
    };
  },
};
