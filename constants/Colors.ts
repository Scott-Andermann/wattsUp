/**
 * App-wide theme tokens. Derived from the HUD palette so tabs, auth, and
 * Themed* components stay on the same brand as the ride screens.
 */

import { HUD } from "@/constants/hud";

export const Colors = {
  light: {
    text: HUD.ink,
    background: HUD.text,
    tint: HUD.accent,
    icon: HUD.muted,
    tabIconDefault: HUD.muted,
    tabIconSelected: HUD.accent,
  },
  dark: {
    text: HUD.text,
    background: HUD.bg,
    tint: HUD.accent,
    icon: HUD.muted,
    tabIconDefault: HUD.muted,
    tabIconSelected: HUD.accent,
  },
};
