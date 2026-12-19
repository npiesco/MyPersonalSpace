import { instanceIdentity } from "../../shared/instanceIdentity.js";
import { contentSlots } from "../../shared/contentSlots.js";
import { domState } from "../../shared/domState.js";
import { emit } from "../../shared/events.js";


const defaultTabs = [
  {
    label: "Tab 1",
    content: "This is the content for Tab 1.",
  },
  {
    label: "Tab 2",
    content: "This is the content for Tab 2.",
  },
  {
    label: "Tab 3",
    content: "This is the content for Tab 3.",
  },
];
const defaults = Object.freeze({
  activeIndex: 0,
  tabs: defaultTabs,
});

export const tabsDefinition = {
  defaults,
  mount(container, initialProps = {}) {
    const instanceId = instanceIdentity();
    let props = { ...defaults, ...initialProps };
    let activeIndex = props.activeIndex;
    let destroyed = false;
    const document = container.ownerDocument;
    const wrapper = document.createElement("div");
    wrapper.className = "vui-tabs";
    const tabList = document.createElement("div");
    tabList.className = "vui-tab-list";
    tabList.role = "tablist";
    const panels = document.createElement("div");
    panels.className = "vui-tab-panels";
    wrapper.append(tabList, panels);
    container.replaceChildren(wrapper);
    let buttons = [];
    let panelNodes = [];
    let nextTabId = 1;
    const identifiers = new Map();
    const slots = contentSlots.collection(container);

    function activate(index, focus = false) {
      const previous = activeIndex;
      activeIndex = buttons.length
        ? ((Math.trunc(Number(index) || 0) % buttons.length) + buttons.length) % buttons.length
        : -1;
      buttons.forEach((tab, tabIndex) => {
        const active = tabIndex === activeIndex;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        panelNodes[tabIndex].hidden = !active;
      });
      if (focus) buttons[activeIndex]?.focus();
      return previous !== activeIndex;
    }

    function render(setActive, content) {
      const focused = domState.focusedWithin(wrapper);
      const activeKey = buttons[activeIndex]?.dataset.vuiKey;
      const entries = domState.keyedItems(props.tabs, (tab) => tab.label);
      if (!setActive) {
        const retained = entries.findIndex((entry) => entry.key === activeKey);
        activeIndex = retained >= 0 ? retained : Math.max(0, Math.min(activeIndex, entries.length - 1));
      }
      const keys = new Set(entries.map((entry) => entry.key));
      for (const key of identifiers.keys()) {
        if (!keys.has(key)) identifiers.delete(key);
      }
      for (const entry of entries) {
        if (!identifiers.has(entry.key)) identifiers.set(entry.key, nextTabId++);
      }
      // Panel content is resolved and validated before the tabs adopt new props
      // or touch the DOM, so a refused composition changes nothing.
      buttons = domState.reconcileKeyed(tabList, entries, (entry) => entry.key, () => {
        const button = document.createElement("button");
        button.className = "vui-tab";
        button.type = "button";
        button.role = "tab";
        return button;
      }, (button, entry) => {
        const id = identifiers.get(entry.key);
        button.id = `vui-tabs-${instanceId}-tab-${id}`;
        button.setAttribute("aria-controls", `vui-tabs-${instanceId}-panel-${id}`);
        button.dataset.index = String(entry.index);
        domState.setText(button, entry.item.label);
      });
      panelNodes = domState.reconcileKeyed(panels, entries, (entry) => entry.key, () => {
        const panel = document.createElement("div");
        panel.className = "vui-tab-panel";
        panel.role = "tabpanel";
        panel.dataset.vuiSlot = "content";
        return panel;
      }, (panel, entry) => {
        const id = identifiers.get(entry.key);
        panel.id = `vui-tabs-${instanceId}-panel-${id}`;
        panel.setAttribute("aria-labelledby", `vui-tabs-${instanceId}-tab-${id}`);
      });
      slots.place(content, entries.map((entry, position) => [entry.key, panelNodes[position]]));
      activate(activeIndex);
      domState.focusAfterUpdate(wrapper, focused, buttons[activeIndex]);
    }

    function prepareContent(tabs) {
      return slots.prepare(
        domState.keyedItems(tabs, (tab) => tab.label).map((entry) => [entry.key, entry.item.content]),
      );
    }

    function select(index, focus = false) {
      if (destroyed) return;
      const changed = activate(index, focus);
      if (!destroyed && changed) {
        emit(container, "vui:tabs-change", { activeIndex });
      }
    }

    function click(event) {
      const button = event.target.closest(".vui-tab");
      if (button && tabList.contains(button)) select(Number(button.dataset.index));
    }

    function keydown(event) {
      const button = event.target.closest(".vui-tab");
      if (!button || !tabList.contains(button)) return;
      const index = Number(button.dataset.index);
      const keys = {
        ArrowLeft: index - 1,
        ArrowRight: index + 1,
        End: buttons.length - 1,
        Home: 0,
      };
      if (Object.hasOwn(keys, event.key)) {
        event.preventDefault();
        select(keys[event.key], true);
      }
    }
    tabList.addEventListener("click", click);
    tabList.addEventListener("keydown", keydown);
    render(true, prepareContent(props.tabs));
    return {
      update(nextProps = {}) {
        if (destroyed) return;
        const candidate = { ...props, ...nextProps };
        const content = prepareContent(candidate.tabs);
        const setActive = Object.hasOwn(nextProps, "activeIndex");
        props = candidate;
        if (setActive) activeIndex = props.activeIndex;
        render(setActive, content);
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        tabList.removeEventListener("click", click);
        tabList.removeEventListener("keydown", keydown);
        identifiers.clear();
        slots.clear();
        container.replaceChildren();
      },
    };
  },
};
