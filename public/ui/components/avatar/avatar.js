const defaults = Object.freeze({ alt: "Avatar", fallback: "UI", src: "" });
export const avatarDefinition = {
  defaults,
  mount(container, initial = {}) {
    let props = { ...defaults, ...initial };
    let image;
    function render() {
      const document = container.ownerDocument;
      const wrapper = document.createElement("span");
      wrapper.className = "vui-avatar";
      image = document.createElement("img");
      image.className = "vui-avatar-image";
      image.alt = props.alt;
      const fallback = document.createElement("span");
      fallback.className = "vui-avatar-fallback";
      fallback.textContent = props.fallback;
      fallback.hidden = Boolean(props.src);
      image.hidden = !props.src;
      const loaded = () => { image.hidden = false; fallback.hidden = true; };
      const failed = () => { image.hidden = true; fallback.hidden = false; };
      image.addEventListener("load", loaded, { once: true });
      image.addEventListener("error", failed, { once: true });
      if (props.src) image.src = props.src;
      wrapper.append(image, fallback);
      container.replaceChildren(wrapper);
    }
    render();
    return { update(next = {}) { props = { ...props, ...next }; render(); }, destroy() { image?.remove(); container.replaceChildren(); } };
  },
};
