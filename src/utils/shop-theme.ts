// The shop colour only paints the left sidebar. Text on it is chosen automatically:
// white on dark colours, near-black on light colours.
export const THEME_PRESETS = {
  graphite: { label: "Graphite", bg: "#1b1b1b" },
  green: { label: "Forest", bg: "#1f3a2b" },
  blue: { label: "Navy", bg: "#1c3557" },
  purple: { label: "Plum", bg: "#3b2a5c" },
  burgundy: { label: "Burgundy", bg: "#5a1f2d" },
  pink: { label: "Pink", bg: "#f3a6c6" },
  yellow: { label: "Sun", bg: "#f6d85c" },
  sky: { label: "Sky", bg: "#bfe0f5" },
  sand: { label: "Sand", bg: "#e7dcc6" },
} as const;

export type ThemeId = keyof typeof THEME_PRESETS;
export const DEFAULT_THEME: ThemeId = "graphite";

const hexPattern = /^#[0-9a-f]{6}$/i;

export function isThemeValue(value: string) {
  return value in THEME_PRESETS || hexPattern.test(value);
}

export function themeColor(value: string) {
  if (value in THEME_PRESETS) return THEME_PRESETS[value as ThemeId].bg;
  return hexPattern.test(value) ? value.toLowerCase() : THEME_PRESETS[DEFAULT_THEME].bg;
}

function luminance(hex: string) {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** White or near-black, whichever reads better on the colour. */
export function readableTextOn(hex: string) {
  const lum = luminance(hex);
  const whiteContrast = 1.05 / (lum + 0.05);
  const darkContrast = (lum + 0.05) / (luminance("#111111") + 0.05);
  return whiteContrast >= darkContrast ? "#ffffff" : "#111111";
}
