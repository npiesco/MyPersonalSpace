import { instanceIdentity } from "../../shared/instanceIdentity.js";
import { contentSlots } from "../../shared/contentSlots.js";
import { createIcon } from "../../shared/icons.js";
import { layerManager } from "../../shared/layerManager.js";


const defaults = Object.freeze({
  body: "Use a drawer for quick actions that rise from the bottom edge.",
  title: "Quick actions",
});

export const drawerDefinition = {
  defaults,
  mount(container, initialProps = {}) {
    const document = container.ownerDocument;
    const titleId = `vui-drawer-title-${instanceIdentity()}`;
    const trigger = document.createElement("button");
    const layerRoot = document.createElement("div");
    const overlay = document.createElement("button");
    const drawer = document.createElement("aside");
    const title = document.createElement("h2");
    const handle = document.createElement("div");
    const closeButton = document.createElement("button");
    const body = document.createElement("div");
    let props = { ...defaults, ...initialProps };
    let open = false;
    let layer = null;

    trigger.className = "vui-drawer-trigger";
    trigger.type = "button";
    trigger.textContent = "Open drawer";
    layerRoot.className = "vui-drawer-layer";
    overlay.className = "vui-drawer-overlay";
    overlay.type = "button";
    overlay.hidden = true;
    overlay.setAttribute("aria-label", "Close drawer");
    drawer.className = "vui-drawer";
    drawer.hidden = true;
    drawer.role = "dialog";
    drawer.tabIndex = -1;
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-labelledby", titleId);
    handle.className = "vui-drawer-handle";
    handle.setAttribute("aria-hidden", "true");
    title.id = titleId;
    closeButton.className = "vui-drawer-close";
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Close drawer");
    closeButton.append(createIcon(document, "close"));
    body.className = "vui-drawer-body";
    body.dataset.vuiSlot = "body";
    drawer.append(handle, title, closeButton, body);
    layerRoot.append(overlay, drawer);
    container.replaceChildren(trigger, layerRoot);

    // Body content is resolved and validated before the drawer adopts new
    // props, so a refused composition leaves the open drawer exactly as it was.
    function applyContent(candidate) {
      contentSlots.commit(
        contentSlots.prepareAll([[body, candidate.body]], container),
      );
    }

    function render() {
      title.textContent = props.title;
      overlay.hidden = !open;
      drawer.hidden = !open;
    }

    function show() {
      if (open) return;
      open = true;
      render();
      layer = layerManager.open({
        focusRoot: drawer,
        initialFocus: closeButton,
        modal: true,
        onDismiss: hide,
        root: layerRoot,
        trigger,
      });
    }

    function hide() {
      if (!open) return;
      open = false;
      render();
      layerManager.close(layer);
      layer = null;
    }

    trigger.addEventListener("click", show);
    closeButton.addEventListener("click", hide);
    overlay.addEventListener("click", hide);
    applyContent(props);
    render();
    return {
      open: show,
      close: hide,
      update(nextProps = {}) {
        const candidate = { ...props, ...nextProps };
        applyContent(candidate);
        props = candidate;
        render();
      },
      destroy() {
        hide();
        trigger.removeEventListener("click", show);
        closeButton.removeEventListener("click", hide);
        overlay.removeEventListener("click", hide);
        contentSlots.release(body);
        container.replaceChildren();
      },
    };
  },
};
