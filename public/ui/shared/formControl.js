export function apply(control, props) {
  if ("name" in control) control.name = props.name ?? "";
  if ("disabled" in control) control.disabled = Boolean(props.disabled);
  if ("required" in control) control.required = Boolean(props.required);
  if ("readOnly" in control) control.readOnly = Boolean(props.readOnly);
  if ("autocomplete" in control && props.autocomplete !== undefined) {
    control.autocomplete = props.autocomplete;
  }
  if (props.form) {
    control.setAttribute("form", props.form);
  } else {
    control.removeAttribute("form");
  }
}

export function createValueInput(document, resettable = false) {
  const input = document.createElement("input");
  // Hidden inputs cannot hold a dirty value separately from their reset default.
  input.type = resettable ? "text" : "hidden";
  if (resettable) input.hidden = true;
  input.dataset.vuiFormValue = "true";
  return input;
}

export function syncValue(input, props, value) {
  input.name = props.name ?? "";
  input.value = String(value ?? "");
  input.disabled = Boolean(props.disabled) || !props.name;
  if (props.form) {
    input.setAttribute("form", props.form);
  } else {
    input.removeAttribute("form");
  }
}

export function onReset(control, reset) {
  const document = control.ownerDocument;
  let listening = true;
  const pending = new Set();
  function handleReset(event) {
    const form = control.form;
    if (!form || event.target !== form) return;
    // A browser-dispatched reset can run microtasks before its default action.
    const timer = setTimeout(() => {
      pending.delete(timer);
      if (listening && !event.defaultPrevented && control.form === form) reset();
    }, 0);
    pending.add(timer);
  }
  document.addEventListener("reset", handleReset);
  return () => {
    listening = false;
    document.removeEventListener("reset", handleReset);
    for (const timer of pending) clearTimeout(timer);
    pending.clear();
  };
}

export const formControl = Object.freeze({
  apply,
  createValueInput,
  onReset,
  syncValue,
});
