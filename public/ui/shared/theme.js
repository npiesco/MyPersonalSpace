// The Vanilla UI theme system.
//
// A theme is a portable artifact: a name, a colour scheme, a corner radius and
// a fixed-shape palette of sRGB colours. Themes are generated from a single
// brand colour, measured against WCAG, serialised to a compact shareable code
// and applied to the DOM, all without a runtime dependency.
//
// Tokens are layered. This module owns the primitive layer (`--vui-palette-*`);
// tokens.css maps the semantic layer (`--vui-primary`, `--vui-text`, ...) onto
// it exactly once, so a new theme is a palette rather than a second copy of
// every semantic decision.

import {
  contrastRatio,
  formatHex,
  hexToOklch,
  isCanonicalHex,
  oklchToHex,
  parseHex,
  solveContrast,
  solveForeground,
} from "./color.js";

// The palette slots shared by generation, validation and encoding.
export const THEME_SLOTS = Object.freeze([
  "surface",
  "surface-subtle",
  "muted",
  "muted-foreground",
  "text",
  "border",
  "brand",
  "brand-foreground",
  "inverse",
  "inverse-foreground",
  "danger",
  "danger-foreground",
  "danger-surface",
  "danger-surface-foreground",
  "success",
  "success-foreground",
  "success-surface",
  "success-surface-foreground",
  "warning-surface",
  "warning-surface-foreground",
  "highlight",
  "thumb",
]);

export const THEME_SCHEMES = Object.freeze(["light", "dark"]);

export const BODY_TEXT_CONTRAST = 4.5;
export const USER_INTERFACE_CONTRAST = 3;

// Every pair a theme is answerable for, with the WCAG 2.2 level it has to
// reach: 1.4.3 for text, 1.4.11 for the boundaries that carry meaning.
export const THEME_PAIRS = Object.freeze(
  [
    ["text", "surface", BODY_TEXT_CONTRAST],
    ["text", "surface-subtle", BODY_TEXT_CONTRAST],
    ["text", "muted", BODY_TEXT_CONTRAST],
    ["muted-foreground", "surface", BODY_TEXT_CONTRAST],
    ["muted-foreground", "muted", BODY_TEXT_CONTRAST],
    ["brand", "surface", BODY_TEXT_CONTRAST],
    ["brand-foreground", "brand", BODY_TEXT_CONTRAST],
    ["inverse-foreground", "inverse", BODY_TEXT_CONTRAST],
    ["danger", "surface", BODY_TEXT_CONTRAST],
    ["danger-foreground", "danger", BODY_TEXT_CONTRAST],
    ["danger-surface-foreground", "danger-surface", BODY_TEXT_CONTRAST],
    ["success", "surface", BODY_TEXT_CONTRAST],
    ["success-foreground", "success", BODY_TEXT_CONTRAST],
    ["success-surface-foreground", "success-surface", BODY_TEXT_CONTRAST],
    ["warning-surface-foreground", "warning-surface", BODY_TEXT_CONTRAST],
    ["border", "surface", USER_INTERFACE_CONTRAST],
    ["border", "muted", USER_INTERFACE_CONTRAST],
  ].map(([foreground, background, minimum]) =>
    Object.freeze({ foreground, background, minimum }),
  ),
);

// Native form controls are chrome, not palette. Light schemes hand them to the
// platform; dark schemes have to paint them, and they follow the semantic layer
// so a consumer override of --vui-surface still reaches them.
const SCHEME_CHROME = Object.freeze({
  light: Object.freeze({
    "control-background": "Field",
    "control-foreground": "FieldText",
    "control-button-background": "ButtonFace",
    "control-button-foreground": "ButtonText",
    "control-accent": "auto",
  }),
  dark: Object.freeze({
    "control-background": "var(--vui-surface)",
    "control-foreground": "var(--vui-text)",
    "control-button-background": "var(--vui-muted)",
    "control-button-foreground": "var(--vui-text)",
    "control-accent": "var(--vui-primary)",
  }),
});

const THEME_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const RADIUS = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?rem$/;
const RADIUS_STEPS_PER_REM = 32;
const CODE_PREFIX = "vui-";
const HEADER_BYTES = 3;
const CHECKSUM_BYTES = 2;
const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function isThemeName(value) {
  return typeof value === "string" && THEME_NAME.test(value);
}

// Radius is carried in thirty-seconds of a rem so a theme survives its code
// byte-for-byte. Only the canonical spelling of a representable value is
// accepted, which is what makes the round trip exact rather than approximate.
function radiusSteps(radius) {
  if (typeof radius !== "string" || !RADIUS.test(radius)) {
    throw new TypeError(
      `Theme radius must be a rem length, received ${JSON.stringify(radius)}`,
    );
  }
  const steps = Number.parseFloat(radius) * RADIUS_STEPS_PER_REM;
  const rounded = Math.round(steps);
  if (Math.abs(steps - rounded) > 1e-9 || rounded < 0 || rounded > 255) {
    throw new RangeError(
      `Theme radius must be a multiple of ${1 / RADIUS_STEPS_PER_REM}rem below 8rem, received ${radius}`,
    );
  }
  if (formatRadius(rounded) !== radius) {
    throw new RangeError(
      `Theme radius must be written canonically as ${formatRadius(rounded)}, received ${radius}`,
    );
  }
  return rounded;
}

function formatRadius(steps) {
  return `${steps / RADIUS_STEPS_PER_REM}rem`;
}

export function assertThemeArtifact(theme) {
  if (theme === null || typeof theme !== "object" || Array.isArray(theme)) {
    throw new TypeError(
      `A theme must be an object, received ${JSON.stringify(theme)}`,
    );
  }
  if (!isThemeName(theme.name)) {
    throw new TypeError(
      `A theme name must match ${THEME_NAME}, received ${JSON.stringify(theme.name)}`,
    );
  }
  if (!THEME_SCHEMES.includes(theme.scheme)) {
    throw new TypeError(
      `A theme scheme must be one of ${THEME_SCHEMES.join(", ")}, received ${JSON.stringify(theme.scheme)}`,
    );
  }
  radiusSteps(theme.radius);
  const source = theme.palette;
  if (source === null || typeof source !== "object" || Array.isArray(source)) {
    throw new TypeError("A theme palette must be an object");
  }
  const extra = Object.keys(source).filter(
    (slot) => !THEME_SLOTS.includes(slot),
  );
  if (extra.length > 0) {
    throw new TypeError(`Unknown theme palette slots: ${extra.join(", ")}`);
  }
  const palette = {};
  for (const slot of THEME_SLOTS) {
    const value = source[slot];
    if (!isCanonicalHex(value)) {
      throw new TypeError(
        `Theme palette slot ${slot} must be a lowercase six-digit sRGB colour, received ${JSON.stringify(value)}`,
      );
    }
    palette[slot] = value;
  }
  return Object.freeze({
    name: theme.name,
    scheme: theme.scheme,
    radius: theme.radius,
    palette: Object.freeze(palette),
  });
}

export function themeContrastReport(theme) {
  const artifact = assertThemeArtifact(theme);
  return THEME_PAIRS.map((pair) => {
    const foreground = artifact.palette[pair.foreground];
    const background = artifact.palette[pair.background];
    const ratio = contrastRatio(foreground, background);
    return {
      foreground: pair.foreground,
      background: pair.background,
      minimum: pair.minimum,
      foregroundColor: foreground,
      backgroundColor: background,
      ratio,
      passes: ratio >= pair.minimum,
    };
  });
}

// The semantic layer, mirroring tokens.css exactly. Custom properties are
// substituted on the element that declares them, so a theme scoped to a subtree
// has to carry these as well as the palette: overriding only the primitives
// would leave every descendant inheriting the root's already-resolved values.
export const SEMANTIC_TOKENS = Object.freeze(
  [
    ["accordion-background", "surface-subtle"],
    ["accordion-body-background", "surface"],
    ["accordion-body-color", "text"],
    ["accordion-color", "text"],
    ["border", "border"],
    ["button-background", "brand"],
    ["button-color", "brand-foreground"],
    ["control-background", "control-background"],
    ["control-foreground", "control-foreground"],
    ["control-button-background", "control-button-background"],
    ["control-button-foreground", "control-button-foreground"],
    ["control-accent", "control-accent"],
    ["danger", "danger"],
    ["danger-foreground", "danger-foreground"],
    ["danger-surface", "danger-surface"],
    ["danger-surface-foreground", "danger-surface-foreground"],
    ["focus", "brand"],
    ["inverse", "inverse"],
    ["inverse-foreground", "inverse-foreground"],
    ["link", "brand"],
    ["muted", "muted"],
    ["muted-foreground", "muted-foreground"],
    ["primary", "brand"],
    ["primary-foreground", "brand-foreground"],
    ["radius", "radius"],
    ["success", "success"],
    ["success-foreground", "success-foreground"],
    ["success-surface", "success-surface"],
    ["success-surface-foreground", "success-surface-foreground"],
    ["skeleton-highlight", "highlight"],
    ["surface", "surface"],
    ["text", "text"],
    ["toggle-pressed-hover-color", "pressed-foreground"],
    ["switch-thumb-background", "thumb"],
    ["warning-surface", "warning-surface"],
    ["warning-surface-foreground", "warning-surface-foreground"],
  ].map(([token, slot]) =>
    Object.freeze([`--vui-${token}`, `var(--vui-palette-${slot})`]),
  ),
);

const SEMANTIC_LITERALS = Object.freeze([["--vui-button-border", "transparent"]]);

// The declarations a theme block contributes: this is what a theme owns in
// tokens.css, and nothing more.
export function themePaletteStyle(theme) {
  const artifact = assertThemeArtifact(theme);
  const declarations = new Map();
  for (const slot of THEME_SLOTS) {
    declarations.set(`--vui-palette-${slot}`, artifact.palette[slot]);
  }
  for (const [slot, value] of Object.entries(SCHEME_CHROME[artifact.scheme])) {
    declarations.set(`--vui-palette-${slot}`, value);
  }
  declarations.set("--vui-palette-pressed-foreground", "var(--vui-text)");
  declarations.set("--vui-palette-radius", artifact.radius);
  declarations.set("color-scheme", artifact.scheme);
  return declarations;
}

// Everything needed to paint a theme onto any element, root or not. Values are
// already validated, so callers write them verbatim and a shared code can never
// contribute an arbitrary string.
export function applyThemeStyle(theme) {
  const declarations = themePaletteStyle(theme);
  for (const [token, value] of [...SEMANTIC_TOKENS, ...SEMANTIC_LITERALS]) {
    declarations.set(token, value);
  }
  return declarations;
}

export function applyTheme(target, theme) {
  const declarations = applyThemeStyle(theme);
  if (!target || !target.style || typeof target.style.setProperty !== "function") {
    throw new TypeError("A theme can only be applied to an element with a style");
  }
  for (const [property, value] of declarations) {
    target.style.setProperty(property, value);
  }
  return target;
}

export function themeCss(theme) {
  const artifact = assertThemeArtifact(theme);
  const body = [...themePaletteStyle(artifact)]
    .map(([property, value]) => `  ${property}: ${value};`)
    .join("\n");
  return `:root[data-vui-theme="${artifact.name}"] {\n${body}\n}\n`;
}

function base64UrlEncode(bytes) {
  let encoded = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const remaining = Math.min(3, bytes.length - index);
    const group =
      (bytes[index] << 16) |
      ((bytes[index + 1] ?? 0) << 8) |
      (bytes[index + 2] ?? 0);
    for (let position = 0; position <= remaining; position += 1) {
      encoded += ALPHABET[(group >> (18 - position * 6)) & 63];
    }
  }
  return encoded;
}

// Strict, unpadded base64url. Anything outside the alphabet, a dangling
// six-bit group, or non-zero padding bits is a malformed code rather than
// something to salvage.
function base64UrlDecode(text) {
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (let index = 0; index < text.length; index += 1) {
    const value = ALPHABET.indexOf(text[index]);
    if (value < 0) {
      throw new TypeError(
        `Invalid theme code: unsupported character at position ${index}`,
      );
    }
    buffer = ((buffer & 0xff) << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  if (bits === 6 || (buffer & ((1 << bits) - 1)) !== 0) {
    throw new TypeError("Invalid theme code: truncated payload");
  }
  return bytes;
}

function checksum(bytes) {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  }
  return hash & 0xffff;
}

export function encodeTheme(theme) {
  const artifact = assertThemeArtifact(theme);
  const bytes = [
    THEME_SCHEMES.indexOf(artifact.scheme),
    radiusSteps(artifact.radius),
    artifact.name.length,
  ];
  for (let index = 0; index < artifact.name.length; index += 1) {
    bytes.push(artifact.name.charCodeAt(index));
  }
  for (const slot of THEME_SLOTS) {
    const { r, g, b } = parseHex(artifact.palette[slot]);
    bytes.push(r, g, b);
  }
  const sum = checksum(bytes);
  bytes.push((sum >> 8) & 0xff, sum & 0xff);
  return CODE_PREFIX + base64UrlEncode(bytes);
}

export function decodeTheme(code) {
  if (typeof code !== "string" || !code.startsWith(CODE_PREFIX)) {
    throw new TypeError(
      `Invalid theme code: expected a string beginning with ${CODE_PREFIX}`,
    );
  }
  const bytes = base64UrlDecode(code.slice(CODE_PREFIX.length));
  const palette = THEME_SLOTS.length * 3;
  if (bytes.length < HEADER_BYTES + 1 + palette + CHECKSUM_BYTES) {
    throw new TypeError("Invalid theme code: payload is too short");
  }
  const scheme = THEME_SCHEMES[bytes[0]];
  if (scheme === undefined) {
    throw new TypeError(`Invalid theme code: unknown scheme ${bytes[0]}`);
  }
  const nameLength = bytes[2];
  if (bytes.length !== HEADER_BYTES + nameLength + palette + CHECKSUM_BYTES) {
    throw new TypeError("Invalid theme code: declared length does not match");
  }
  const sum = checksum(bytes.slice(0, -CHECKSUM_BYTES));
  if (((bytes.at(-2) << 8) | bytes.at(-1)) !== sum) {
    throw new TypeError("Invalid theme code: checksum does not match");
  }
  let name = "";
  for (let index = 0; index < nameLength; index += 1) {
    name += String.fromCharCode(bytes[HEADER_BYTES + index]);
  }
  if (!isThemeName(name)) {
    throw new TypeError("Invalid theme code: name is outside the theme grammar");
  }
  const decoded = {};
  let offset = HEADER_BYTES + nameLength;
  for (const slot of THEME_SLOTS) {
    decoded[slot] = formatHex({
      r: bytes[offset],
      g: bytes[offset + 1],
      b: bytes[offset + 2],
    });
    offset += 3;
  }
  return assertThemeArtifact({
    name,
    scheme,
    radius: formatRadius(bytes[1]),
    palette: decoded,
  });
}

const DANGER_HUE = 27;
const SUCCESS_HUE = 150;
const WARNING_HUE = 80;
// Foregrounds are solved a little above the WCAG minimum so eight-bit rounding
// in any downstream pipeline cannot push a pair under the line.
const TEXT_TARGET = 7.5;
const AA_TARGET = 4.6;
const UI_TARGET = 3.05;

function lightPalette(hue, chroma, neutral, source) {
  const surface = oklchToHex({ l: 0.9925, c: neutral * 0.35, h: hue });
  const muted = oklchToHex({ l: 0.945, c: neutral, h: hue });
  const brand = solveContrast({
    background: surface,
    hue,
    chroma,
    target: AA_TARGET,
    direction: -1,
    start: source.l,
  });
  const danger = solveContrast({
    background: surface,
    hue: DANGER_HUE,
    chroma: 0.17,
    target: AA_TARGET,
    direction: -1,
    start: 0.55,
  });
  const success = solveContrast({
    background: surface,
    hue: SUCCESS_HUE,
    chroma: 0.14,
    target: AA_TARGET,
    direction: -1,
    start: 0.5,
  });
  const inverse = oklchToHex({ l: 0.255, c: neutral * 1.6, h: hue });
  const dangerSurface = oklchToHex({ l: 0.925, c: 0.048, h: DANGER_HUE });
  const successSurface = oklchToHex({ l: 0.925, c: 0.048, h: SUCCESS_HUE });
  const warningSurface = oklchToHex({ l: 0.945, c: 0.06, h: WARNING_HUE });
  const statusForeground = (background, statusHue) =>
    solveContrast({
      background,
      hue: statusHue,
      chroma: 0.11,
      target: AA_TARGET,
      direction: -1,
      start: 0.42,
    });
  return {
    surface,
    "surface-subtle": oklchToHex({ l: 0.975, c: neutral * 0.7, h: hue }),
    muted,
    "muted-foreground": solveContrast({
      background: muted,
      hue,
      chroma: neutral * 2.2,
      target: AA_TARGET,
      direction: -1,
      start: 0.58,
    }),
    text: solveContrast({
      background: muted,
      hue,
      chroma: neutral * 2.5,
      target: TEXT_TARGET,
      direction: -1,
      start: 0.3,
    }),
    border: solveContrast({
      background: muted,
      hue,
      chroma: neutral * 1.6,
      target: UI_TARGET,
      direction: -1,
      start: 0.82,
    }),
    brand,
    "brand-foreground": solveForeground({
      background: brand,
      hue,
      chroma: Math.min(chroma * 0.15, 0.03),
      target: AA_TARGET,
    }),
    inverse,
    "inverse-foreground": solveForeground({
      background: inverse,
      hue,
      chroma: neutral * 1.2,
      target: AA_TARGET,
    }),
    danger,
    "danger-foreground": solveForeground({
      background: danger,
      hue: DANGER_HUE,
      chroma: 0.03,
      target: AA_TARGET,
    }),
    "danger-surface": dangerSurface,
    "danger-surface-foreground": statusForeground(dangerSurface, DANGER_HUE),
    success,
    "success-foreground": solveForeground({
      background: success,
      hue: SUCCESS_HUE,
      chroma: 0.03,
      target: AA_TARGET,
    }),
    "success-surface": successSurface,
    "success-surface-foreground": statusForeground(successSurface, SUCCESS_HUE),
    "warning-surface": warningSurface,
    "warning-surface-foreground": statusForeground(warningSurface, WARNING_HUE),
    highlight: oklchToHex({ l: 0.986, c: neutral * 0.5, h: hue }),
    thumb: surface,
  };
}

function darkPalette(hue, chroma, neutral, source) {
  const surface = oklchToHex({ l: 0.215, c: neutral * 1.1, h: hue });
  const muted = oklchToHex({ l: 0.3, c: neutral * 1.4, h: hue });
  const text = solveContrast({
    background: muted,
    hue,
    chroma: neutral * 1.2,
    target: TEXT_TARGET,
    direction: 1,
    start: 0.94,
  });
  const brand = solveContrast({
    background: surface,
    hue,
    chroma,
    target: AA_TARGET,
    direction: 1,
    start: source.l,
  });
  const danger = solveContrast({
    background: surface,
    hue: DANGER_HUE,
    chroma: 0.15,
    target: AA_TARGET,
    direction: 1,
    start: 0.72,
  });
  const success = solveContrast({
    background: surface,
    hue: SUCCESS_HUE,
    chroma: 0.14,
    target: AA_TARGET,
    direction: 1,
    start: 0.78,
  });
  const inverse = oklchToHex({ l: 0.95, c: neutral * 0.6, h: hue });
  const dangerSurface = oklchToHex({ l: 0.305, c: 0.07, h: DANGER_HUE });
  const successSurface = oklchToHex({ l: 0.305, c: 0.07, h: SUCCESS_HUE });
  const warningSurface = oklchToHex({ l: 0.315, c: 0.06, h: WARNING_HUE });
  const statusForeground = (background, statusHue) =>
    solveContrast({
      background,
      hue: statusHue,
      chroma: 0.1,
      target: AA_TARGET,
      direction: 1,
      start: 0.84,
    });
  return {
    surface,
    "surface-subtle": oklchToHex({ l: 0.262, c: neutral * 1.3, h: hue }),
    muted,
    "muted-foreground": solveContrast({
      background: muted,
      hue,
      chroma: neutral * 2,
      target: AA_TARGET,
      direction: 1,
      start: 0.74,
    }),
    text,
    border: solveContrast({
      background: muted,
      hue,
      chroma: neutral * 1.8,
      target: UI_TARGET,
      direction: 1,
      start: 0.46,
    }),
    brand,
    "brand-foreground": solveForeground({
      background: brand,
      hue,
      chroma: Math.min(chroma * 0.15, 0.03),
      target: AA_TARGET,
    }),
    inverse,
    "inverse-foreground": solveForeground({
      background: inverse,
      hue,
      chroma: neutral * 1.2,
      target: AA_TARGET,
    }),
    danger,
    "danger-foreground": solveForeground({
      background: danger,
      hue: DANGER_HUE,
      chroma: 0.03,
      target: AA_TARGET,
    }),
    "danger-surface": dangerSurface,
    "danger-surface-foreground": statusForeground(dangerSurface, DANGER_HUE),
    success,
    "success-foreground": solveForeground({
      background: success,
      hue: SUCCESS_HUE,
      chroma: 0.03,
      target: AA_TARGET,
    }),
    "success-surface": successSurface,
    "success-surface-foreground": statusForeground(successSurface, SUCCESS_HUE),
    "warning-surface": warningSurface,
    "warning-surface-foreground": statusForeground(warningSurface, WARNING_HUE),
    highlight: oklchToHex({ l: 0.355, c: neutral * 1.4, h: hue }),
    thumb: text,
  };
}

export function createTheme(options = {}) {
  const { name, brand, scheme, radius = "0.375rem" } = options;
  if (!isThemeName(name)) {
    throw new TypeError(
      `A theme name must match ${THEME_NAME}, received ${JSON.stringify(name)}`,
    );
  }
  if (!THEME_SCHEMES.includes(scheme)) {
    throw new TypeError(
      `A theme scheme must be one of ${THEME_SCHEMES.join(", ")}, received ${JSON.stringify(scheme)}`,
    );
  }
  radiusSteps(radius);
  const source = hexToOklch(brand);
  // An achromatic brand produces an honestly achromatic theme; the hue is only
  // a placeholder the zero chroma never reaches.
  const hue = source.c < 1e-4 ? 250 : source.h;
  const neutral = Math.min(source.c * 0.12, 0.012);
  const palette =
    scheme === "light"
      ? lightPalette(hue, source.c, neutral, source)
      : darkPalette(hue, source.c, neutral, source);
  const artifact = assertThemeArtifact({ name, scheme, radius, palette });
  const failures = themeContrastReport(artifact).filter(
    (entry) => !entry.passes,
  );
  if (failures.length > 0) {
    throw new RangeError(
      `Generated theme ${name} does not meet WCAG AA: ${failures
        .map(
          (entry) =>
            `${entry.foreground} on ${entry.background} = ${entry.ratio.toFixed(2)}:1`,
        )
        .join("; ")}`,
    );
  }
  return artifact;
}

export const builtInThemes = Object.freeze([
  createTheme({ name: "light", brand: "#2756d7", scheme: "light" }),
  createTheme({ name: "dark", brand: "#86a5ff", scheme: "dark" }),
  createTheme({ name: "midnight", brand: "#6366f1", scheme: "dark" }),
  createTheme({ name: "forest", brand: "#10b981", scheme: "dark" }),
  createTheme({ name: "sandstone", brand: "#b45309", scheme: "light" }),
  createTheme({ name: "orchid", brand: "#a855f7", scheme: "light" }),
]);

export function findTheme(name) {
  return builtInThemes.find((theme) => theme.name === name) ?? null;
}
