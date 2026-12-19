import { instanceIdentity } from "../../shared/instanceIdentity.js";
import { formControl } from "../../shared/formControl.js";

 const defaults = Object.freeze({ disabled: false, form: "", label: "Value", max: 100, min: 0, name: "", required: false, step: 1, value: 50 });
export const sliderDefinition = { defaults, mount(container, initial = {}) {
  let props = { ...defaults, ...initial }; const d = container.ownerDocument, id = `vui-slider-${instanceIdentity()}`, wrap = d.createElement("div"); wrap.className = "vui-slider-group";
  const label = d.createElement("label"); label.htmlFor = id; const input = d.createElement("input"); input.id = id; input.type = "range"; const output = d.createElement("output"); output.htmlFor = id;
  wrap.append(label, input, output); container.replaceChildren(wrap);
  function render() { label.textContent = props.label; input.min = props.min; input.max = props.max; input.step = props.step; input.value = props.value; formControl.apply(input, { disabled: props.disabled, form: props.form, name: props.name, required: props.required }); output.value = input.value; }
  function changed() { props.value = Number(input.value); output.value = input.value; }
  input.addEventListener("input", changed); render();
  return { update(next = {}) { props = { ...props, ...next }; render(); }, destroy() { input.removeEventListener("input", changed); container.replaceChildren(); } };
}};
