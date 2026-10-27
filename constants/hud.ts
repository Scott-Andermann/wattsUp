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
  /** Clean/cracked pill tints, so a pill or chip never re-copies the rgba. */
  pillAccent: {
    border: 'rgba(245,197,24,0.35)',
    fill: 'rgba(245,197,24,0.10)',
  },
  pillOver: {
    border: 'rgba(255,107,61,0.4)',
    fill: 'rgba(255,107,61,0.12)',
  },
} as const;

/** The only custom face loaded in `app/_layout.tsx`; used for all HUD labels. */
export const HUD_MONO = 'SpaceMono';

/** A draft card is tapped mid-ride, breathing hard: no tile shorter than this. */
export const DRAFT_CARD_MIN_HEIGHT = 88;
