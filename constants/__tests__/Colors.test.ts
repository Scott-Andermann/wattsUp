import { Colors } from "@/constants/Colors";
import { HUD } from "@/constants/hud";

describe("Colors", () => {
  it("uses the HUD palette for dark mode", () => {
    expect(Colors.dark).toEqual({
      text: HUD.text,
      background: HUD.bg,
      tint: HUD.accent,
      icon: HUD.muted,
      tabIconDefault: HUD.muted,
      tabIconSelected: HUD.accent,
    });
  });

  it("mirrors the HUD brand into light mode", () => {
    expect(Colors.light).toEqual({
      text: HUD.ink,
      background: HUD.text,
      tint: HUD.accent,
      icon: HUD.muted,
      tabIconDefault: HUD.muted,
      tabIconSelected: HUD.accent,
    });
  });
});
