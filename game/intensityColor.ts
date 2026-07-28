/**
 * The free ride's power ring carries intensity in its colour rather than in how
 * far an arc has filled, because a free ride has no target to fill toward.
 *
 * Interpolation is over hue, not RGB. Blue to yellow in RGB passes through a
 * muddy olive-grey at the midpoint — which is exactly where FTP sits. Hue runs
 * blue -> cyan -> green -> yellow -> orange -> red, which is the ramp intended.
 */

/** At or below this fraction of FTP the ring is fully cool. */
export const COOL_RATIO = 0.5;
/** At or above this fraction of FTP the ring is fully hot. */
export const HOT_RATIO = 1.5;

export const COOL_HUE = 210;
/** Lands on HUD.accent (#F5C518) at the saturation and lightness below. */
export const FTP_HUE = 48;
export const HOT_HUE = 8;

const SATURATION = 0.9;
const LIGHTNESS = 0.53;

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/**
 * Hue in degrees for a power reading. Two segments rather than one, so yellow
 * lands exactly on FTP instead of somewhere in the greens.
 */
export function intensityHue(watts: number, ftp: number): number {
  const ratio = watts / Math.max(ftp, 1);
  if (ratio <= COOL_RATIO) return COOL_HUE;
  if (ratio >= HOT_RATIO) return HOT_HUE;
  if (ratio <= 1) {
    return lerp(COOL_HUE, FTP_HUE, (ratio - COOL_RATIO) / (1 - COOL_RATIO));
  }
  return lerp(FTP_HUE, HOT_HUE, (ratio - 1) / (HOT_RATIO - 1));
}

/** Converted here rather than emitting `hsl()`, so nothing downstream depends
 * on react-native-svg's colour parsing and the output is exactly assertable. */
function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];

  const channel = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");

  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

export function intensityColor(watts: number, ftp: number): string {
  return hslToHex(intensityHue(watts, ftp), SATURATION, LIGHTNESS);
}

/** Coarse zone name for the power currently being held, relative to FTP. */
export function zoneLabel(watts: number, ftp: number): string {
  const pct = watts / Math.max(ftp, 1);
  if (pct < 0.55) return "Endurance";
  if (pct < 0.75) return "Tempo";
  if (pct < 0.9) return "Threshold";
  if (pct < 1.05) return "VO2";
  return "Anaerobic";
}
