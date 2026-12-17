const paths = {
  close: ["M6 6l12 12", "M18 6 6 18"],
  sort: ["M8 9l4-4 4 4", "M16 15l-4 4-4-4"],
};

export function createIcon(document, name) {
  const icon = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "svg",
  );
  icon.classList.add("vui-icon", `vui-icon-${name}`);
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("fill", "none");
  icon.setAttribute("stroke", "currentColor");
  icon.setAttribute("stroke-width", "2");
  icon.setAttribute("stroke-linecap", "round");
  icon.setAttribute("stroke-linejoin", "round");

  if (name === "ellipsis") {
    for (const cx of [6, 12, 18]) {
      const circle = document.createElementNS(icon.namespaceURI, "circle");
      circle.setAttribute("cx", String(cx));
      circle.setAttribute("cy", "12");
      circle.setAttribute("r", "1");
      circle.setAttribute("fill", "currentColor");
      circle.setAttribute("stroke", "none");
      icon.append(circle);
    }
    return icon;
  }

  if (!paths[name]) {
    throw new Error(`Unknown Vanilla UI icon: ${name}`);
  }
  for (const definition of paths[name]) {
    const iconPath = document.createElementNS(icon.namespaceURI, "path");
    iconPath.setAttribute("d", definition);
    icon.append(iconPath);
  }
  return icon;
}
