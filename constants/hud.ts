/** Palette and type scale for the ride HUD. */
export const HUD = {
  bg: '#07080A',
  cardTop: '#1A1C22',
  accent: '#F5C518',
  accentBright: '#FFD84A',
  over: '#FF6B3D',
  text: '#F4F1E8',
  muted: '#8B919C',
  hairline: 'rgba(255,255,255,0.06)',
  surface: 'rgba(255,255,255,0.03)',
  sunken: 'rgba(0,0,0,0.2)',
  track: 'rgba(245,197,24,0.12)',
  ink: '#12141A',
} as const;

/** The only custom face loaded in `app/_layout.tsx`; used for all HUD labels. */
export const HUD_MONO = 'SpaceMono';
