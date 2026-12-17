import { instanceIdentity } from "../../shared/instanceIdentity.js";
import { formControl } from "../../shared/formControl.js";
import { emit } from "../../shared/events.js";


const defaults = Object.freeze({
  checked: false,
  disabled: false,
  form: "",
  label: "Switch",
  name: "",
  required: false,
  value: "on",
});
export const switchDefinition = {
  defaults,
  mount(container, initialProps = {}) {
    let props = { ...defaults, ...initialProps };
    let invalidState = false;
    let checked = Boolean(props.checked);
    let destroyed = false;
    const feedbackId = `vui-switch-feedback-${instanceIdentity()}`;
    const document = container.ownerDocument;
    const button = document.createElement("button"); button.className = "vui-switch"; button.type = "button"; button.role = "switch";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "vui-switch-input";
    input.tabIndex = -1;
    input.setAttribute("aria-hidden", "true");
    const thumb = document.createElement("span"); thumb.className = "vui-switch-thumb"; thumb.setAttribute("aria-hidden", "true");
    const text = document.createElement("span"); text.className = "vui-switch-label";
    const feedback = document.createElement("span");
    feedback.className = "vui-switch-feedback";
    feedback.id = feedbackId;
    feedback.textContent = "Turn this switch on to continue.";
    feedback.hidden = true;
    const state = document.createElement("span");
    state.className = "vui-switch-state";
    state.setAttribute("aria-hidden", "true");
    button.append(thumb, text);
    container.replaceChildren(input, button, state, feedback);
    function render(setChecked = false) {
      if (setChecked) {
        input.defaultChecked = Boolean(props.checked);
        input.checked = Boolean(props.checked);
      }
      checked = input.checked;
      if (checked || !props.required || props.disabled) invalidState = false;
      button.setAttribute("aria-checked", String(checked));
      if (invalidState) {
        button.setAttribute("aria-invalid", "true");
        button.setAttribute("aria-describedby", feedbackId);
      } else {
        button.removeAttribute("aria-invalid");
        button.removeAttribute("aria-describedby");
      }
      button.disabled = Boolean(props.disabled);
      text.textContent = props.label;
      state.textContent = checked ? "On" : "Off";
      input.value = props.value;
      formControl.apply(input, {
        disabled: props.disabled,
        form: props.form,
        name: props.name,
        required: props.required,
      });
      input.setCustomValidity(
        props.required && !checked
          ? "Turn this switch on to continue."
          : "",
      );
      feedback.hidden = !invalidState;
    }
    function toggle() {
      if (destroyed || button.disabled) return;
      checked = input.checked;
      input.checked = !checked;
      changed();
    }
    function changed(event) {
      if (destroyed || input.disabled) return;
      if (checked === input.checked && !event?.isTrusted) return;
      invalidState = false;
      render();
      emit(container, "vui:switch-change", {
        checked,
        value: input.value,
      });
    }
    function invalid(event) {
      if (destroyed) return;
      event.preventDefault();
      invalidState = true;
      render();
      button.focus();
    }
    button.addEventListener("click", toggle);
    input.addEventListener("change", changed);
    input.addEventListener("invalid", invalid);
    const stopReset = formControl.onReset(input, () => {
      invalidState = false;
      render();
    });
    render(true);
    return {
      update(next = {}) {
        if (destroyed) return;
        props = { ...props, ...next };
        render(Object.hasOwn(next, "checked"));
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        stopReset();
        button.removeEventListener("click", toggle);
        input.removeEventListener("change", changed);
        input.removeEventListener("invalid", invalid);
        container.replaceChildren();
      },
    };
  },
};
