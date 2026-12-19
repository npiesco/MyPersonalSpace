// Colour mathematics for the Vanilla UI theme system.
//
// Everything here is hand-rolled against published references so the core
// package keeps its zero-dependency contract:
//   * the sRGB transfer function from IEC 61966-2-1, as restated by WCAG 2.2,
//   * relative luminance and contrast ratio from WCAG 2.2 SC 1.4.3 / 1.4.11,
//   * the OKLab transform published by Bjorn Ottosson, reached through linear
//     sRGB and exposed in its polar OKLCH form,
//   * gamut mapping by chroma reduction, which preserves the perceived
//     lightness and hue of a requested colour instead of clipping channels.

const HEX = /^#[0-9a-fA-F]{6}$/;
const CANONICAL_HEX = /^#[0-9a-f]{6}$/;
// The sRGB piecewise join, expressed so the decode and encode halves are exact
// inverses of one another rather than the two independently rounded constants
// the specification prints.
const SRGB_JOIN = 0.04045;
const LINEAR_JOIN = SRGB_JOIN / 12.92;
const LUMINANCE_WEIGHTS = [0.2126, 0.7152, 0.0722];

const LMS_FROM_LINEAR = [
  [0.4122214708, 0.5363325363, 0.0514459929],
  [0.2119034982, 0.6806995451, 0.1073969566],
  [0.0883024619, 0.2817188376, 0.6299787005],
];
const OKLAB_FROM_LMS = [
  [0.2104542553, 0.793617785, -0.0040720468],
  [1.9779984951, -2.428592205, 0.4505937099],
  [0.0259040371, 0.7827717662, -0.808675766],
];
const LMS_FROM_OKLAB = [
  [1, 0.3963377774, 0.2158037573],
  [1, -0.1055613458, -0.0638541728],
  [1, -0.0894841775, -1.291485548],
];
const LINEAR_FROM_LMS = [
  [4.0767416621, -3.3077115913, 0.2309699292],
  [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.707614701],
];

function apply(matrix, vector) {
  return matrix.map(
    (row) => row[0] * vector[0] + row[1] * vector[1] + row[2] * vector[2],
  );
}

export function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

export function parseHex(value) {
  if (typeof value !== "string" || !HEX.test(value)) {
    throw new TypeError(
      `Expected a six-digit sRGB colour such as #2756d7, received ${JSON.stringify(value)}`,
    );
  }
  return {
    r: Number.parseInt(value.slice(1, 3), 16),
    g: Number.parseInt(value.slice(3, 5), 16),
    b: Number.parseInt(value.slice(5, 7), 16),
  };
}

export function isCanonicalHex(value) {
  return typeof value === "string" && CANONICAL_HEX.test(value);
}

export function formatHex({ r, g, b }) {
  return `#${[r, g, b]
    .map((channel) => {
      const byte = Math.round(clamp(channel, 0, 255));
      return byte.toString(16).padStart(2, "0");
    })
    .join("")}`;
}

export function srgbToLinear(channel) {
  return channel <= SRGB_JOIN
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(channel) {
  return channel <= LINEAR_JOIN
    ? channel * 12.92
    : 1.055 * channel ** (1 / 2.4) - 0.055;
}

export function hexToLinear(hex) {
  const { r, g, b } = parseHex(hex);
  return [r, g, b].map((channel) => srgbToLinear(channel / 255));
}

export function linearToHex(linear) {
  return formatHex({
    r: linearToSrgb(clamp(linear[0], 0, 1)) * 255,
    g: linearToSrgb(clamp(linear[1], 0, 1)) * 255,
    b: linearToSrgb(clamp(linear[2], 0, 1)) * 255,
  });
}

export function relativeLuminance(hex) {
  const linear = hexToLinear(hex);
  return (
    LUMINANCE_WEIGHTS[0] * linear[0] +
    LUMINANCE_WEIGHTS[1] * linear[1] +
    LUMINANCE_WEIGHTS[2] * linear[2]
  );
}

export function contrastFromLuminance(first, second) {
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export function contrastRatio(foreground, background) {
  return contrastFromLuminance(
    relativeLuminance(foreground),
    relativeLuminance(background),
  );
}

// A foreground is easiest to place on a background when it moves away from the
// background's luminance. This is the crossover point where black and white
// contrast equally, and it is also the worst case for any background: the best
// of black and white still reaches 4.583:1 there.
export const LUMINANCE_CROSSOVER = Math.sqrt(0.0525) - 0.05;

export function normalizeHue(hue) {
  if (!Number.isFinite(hue)) return 0;
  return ((hue % 360) + 360) % 360;
}

export function oklchToLinear({ l, c, h }) {
  const radians = (normalizeHue(h) * Math.PI) / 180;
  const lab = [l, c * Math.cos(radians), c * Math.sin(radians)];
  const cones = apply(LMS_FROM_OKLAB, lab).map((cone) => cone ** 3);
  return apply(LINEAR_FROM_LMS, cones);
}

export function linearToOklch(linear) {
  const cones = apply(LMS_FROM_LINEAR, linear).map((cone) => Math.cbrt(cone));
  const [l, a, b] = apply(OKLAB_FROM_LMS, cones);
  const c = Math.hypot(a, b);
  return {
    l,
    c,
    h: c < 1e-7 ? 0 : normalizeHue((Math.atan2(b, a) * 180) / Math.PI),
  };
}

export function hexToOklch(hex) {
  return linearToOklch(hexToLinear(hex));
}

// Chromium and every other sRGB surface rounds to 8 bits, so a linear channel a
// hair outside the cube is still representable. The tolerance keeps colours
// that sit exactly on the gamut boundary, such as pure red, from being pulled
// inward by floating-point noise.
function inGamut(linear) {
  return linear.every((channel) => channel >= -1e-6 && channel <= 1 + 1e-6);
}

export function oklchInGamut(oklch) {
  return inGamut(oklchToLinear(oklch));
}

export function oklchToHex(oklch) {
  const request = {
    l: clamp(oklch.l, 0, 1),
    c: Math.max(0, oklch.c),
    h: normalizeHue(oklch.h),
  };
  if (inGamut(oklchToLinear(request))) {
    return linearToHex(oklchToLinear(request));
  }
  let reachable = 0;
  let unreachable = request.c;
  for (let step = 0; step < 40; step += 1) {
    const chroma = (reachable + unreachable) / 2;
    if (inGamut(oklchToLinear({ ...request, c: chroma }))) {
      reachable = chroma;
    } else {
      unreachable = chroma;
    }
  }
  return linearToHex(oklchToLinear({ ...request, c: reachable }));
}

function ladder(chroma) {
  return [chroma, chroma * 0.75, chroma * 0.5, chroma * 0.25, 0];
}

// Finds the colour nearest `start` on the requested hue that still reaches
// `target` contrast against `background`, walking towards `direction` (-1 for
// darker, +1 for lighter). Chroma is surrendered only when the requested hue
// cannot reach the target at all, and the returned colour is always measured
// after quantisation, so the guarantee survives the trip through 8-bit sRGB.
export function solveContrast({
  background,
  hue,
  chroma,
  target,
  direction,
  start,
}) {
  const backgroundLuminance = relativeLuminance(background);
  const ratioAt = (lightness, saturation) => {
    const hex = oklchToHex({ l: lightness, c: saturation, h: hue });
    return {
      hex,
      ratio: contrastFromLuminance(
        relativeLuminance(hex),
        backgroundLuminance,
      ),
    };
  };
  const limit = direction < 0 ? 0 : 1;
  for (const saturation of ladder(Math.max(0, chroma))) {
    if (ratioAt(limit, saturation).ratio < target) continue;
    const origin = ratioAt(clamp(start, 0, 1), saturation);
    if (origin.ratio >= target) return origin.hex;
    let reached = limit;
    let short = clamp(start, 0, 1);
    for (let step = 0; step < 32; step += 1) {
      const lightness = (reached + short) / 2;
      if (ratioAt(lightness, saturation).ratio >= target) {
        reached = lightness;
      } else {
        short = lightness;
      }
    }
    return ratioAt(reached, saturation).hex;
  }
  throw new RangeError(
    `No colour on hue ${normalizeHue(hue).toFixed(1)} reaches ${target}:1 against ${background}`,
  );
}

// Picks the side of the background that has room for a foreground, then solves
// on it. The worst case for any background is 4.583:1, so every WCAG AA body
// target is reachable from here.
export function solveForeground({ background, hue, chroma, target }) {
  const direction =
    relativeLuminance(background) > LUMINANCE_CROSSOVER ? -1 : 1;
  return solveContrast({
    background,
    hue,
    chroma,
    target,
    direction,
    start: direction < 0 ? 0.28 : 0.96,
  });
}
