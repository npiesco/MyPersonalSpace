import { emit } from "../../shared/events.js";
import { findTheme, isThemeName } from "../../shared/theme.js";

const defaults = Object.freeze({ restoreOnDestroy: false });
// The historical cycle. A toggle with no configured themes still flips between
// exactly these two, in this order, so existing consumers see no change.
const DEFAULT_THEMES = Object.freeze(["dark", "light"]);

export const themeToggleDefinition = {
  defaults,
  mount(container, initialProps = {}) {
    let props = { ...defaults, ...initialProps };
    const document = container.ownerDocument;
    const root = document.documentElement;
    const original = {
      bodyClass: document.body.className,
      theme: root.getAttribute("data-vui-theme"),
    };
    const customAdapter =
      typeof props.readTheme === "function" &&
      typeof props.writeTheme === "function";

    // Two themes are a cycle of length two. Longer cycles are the same
    // mechanism, which is what lets a consumer rotate through a whole palette
    // set without a second component. The cycle is resolved before anything is
    // attached, so a rejected configuration leaves no listener behind.
    function resolveCycle(configured) {
      if (configured === undefined || configured === null) {
        return DEFAULT_THEMES;
      }
      if (
        !Array.isArray(configured) ||
        configured.length < 2 ||
        !configured.every((name) => isThemeName(name))
      ) {
        throw new TypeError(
          `themeToggle themes must be at least two theme names, received ${JSON.stringify(configured)}`,
        );
      }
      return [...configured];
    }

    let cycle = resolveCycle(props.themes);

    function readTheme() {
      return customAdapter
        ? props.readTheme()
        : root.getAttribute("data-vui-theme") || "dark";
    }

    function upcomingTheme() {
      return cycle[(cycle.indexOf(readTheme()) + 1) % cycle.length];
    }

    function writeTheme(theme) {
      if (customAdapter) {
        props.writeTheme(theme);
      } else {
        root.setAttribute("data-vui-theme", theme);
        for (const name of [...document.body.classList]) {
          if (name.startsWith("vui-theme-")) {
            document.body.classList.remove(name);
          }
        }
        if (isThemeName(theme)) {
          document.body.classList.add(`vui-theme-${theme}`);
        }
      }
      emit(container, "vui:theme-change", { theme });
    }

    const button = document.createElement("button");
    button.className = "vui-theme-toggle";
    button.type = "button";
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("class", "vui-theme-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "2");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    const label = document.createElement("span");
    label.textContent = "Toggle Theme";
    const direction = document.createElement("span");
    direction.className = "vui-theme-direction";
    button.append(icon, label, direction);
    container.replaceChildren(button);

    function render() {
      const isDark = findTheme(readTheme())?.scheme === "dark";
      const upcoming = upcomingTheme();
      button.setAttribute(
        "aria-label",
        `Toggle Theme, switch to ${upcoming} theme`,
      );
      icon.dataset.icon = isDark ? "moon" : "sun";
      icon.replaceChildren();
      if (isDark) {
        const moon = document.createElementNS(icon.namespaceURI, "path");
        moon.setAttribute(
          "d",
          "M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z",
        );
        icon.append(moon);
      } else {
        const circle = document.createElementNS(icon.namespaceURI, "circle");
        circle.setAttribute("cx", "12");
        circle.setAttribute("cy", "12");
        circle.setAttribute("r", "4");
        icon.append(circle);
        for (const [x1, y1, x2, y2] of [
          [12, 2, 12, 4],
          [12, 20, 12, 22],
          [4.93, 4.93, 6.34, 6.34],
          [17.66, 17.66, 19.07, 19.07],
          [2, 12, 4, 12],
          [20, 12, 22, 12],
          [4.93, 19.07, 6.34, 17.66],
          [17.66, 6.34, 19.07, 4.93],
        ]) {
          const line = document.createElementNS(icon.namespaceURI, "line");
          line.setAttribute("x1", String(x1));
          line.setAttribute("y1", String(y1));
          line.setAttribute("x2", String(x2));
          line.setAttribute("y2", String(y2));
          icon.append(line);
        }
      }
      direction.textContent = `, switch to ${upcoming} theme`;
    }

    function toggle() {
      writeTheme(upcomingTheme());
      render();
    }

    button.addEventListener("click", toggle);
    document.addEventListener("vui:theme-change", render);
    render();

    return {
      update(nextProps = {}) {
        const staged = { ...props, ...nextProps };
        cycle = resolveCycle(staged.themes);
        props = staged;
        render();
      },
      destroy() {
        button.removeEventListener("click", toggle);
        document.removeEventListener("vui:theme-change", render);
        if (
          props.restoreOnDestroy &&
          customAdapter &&
          typeof props.restoreTheme === "function"
        ) {
          props.restoreTheme();
          emit(container, "vui:theme-change", {
            theme: readTheme(),
          });
        } else if (props.restoreOnDestroy && !customAdapter) {
          if (original.theme === null) {
            root.removeAttribute("data-vui-theme");
          } else {
            root.setAttribute("data-vui-theme", original.theme);
          }
          document.body.className = original.bodyClass;
          emit(container, "vui:theme-change", {
            theme: original.theme,
          });
        }
        container.replaceChildren();
      },
    };
  },
};
