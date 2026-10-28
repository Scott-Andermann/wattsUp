import { Pressable, StyleSheet, Text, View } from "react-native";

import { HUD, HUD_MONO } from "@/constants/hud";

interface Props {
  /** The time warp the run rides at; badged above ×1. */
  warp: number;
  onSkip: () => void;
  onCrack: () => void;
}

/**
 * Dev-only run controls, beside the simulated-trainer overlay. Skip rides the
 * phase out as a competent rider; Crack rides 0 W until the room closes. A
 * run either touches is never saved.
 */
export function RunDevBar({ warp, onSkip, onCrack }: Props) {
  if (!__DEV__) return null;

  return (
    <View style={styles.row}>
      {warp > 1 ? (
        <Text style={[styles.text, styles.badge]} accessibilityLabel="time warp">
          {`×${warp}`}
        </Text>
      ) : null}
      <Pressable
        onPress={onSkip}
        accessibilityRole="button"
        accessibilityLabel="Dev skip"
        hitSlop={8}
        style={styles.button}
      >
        <Text style={styles.text}>SKIP</Text>
      </Pressable>
      <Pressable
        onPress={onCrack}
        accessibilityRole="button"
        accessibilityLabel="Dev crack"
        hitSlop={8}
        style={styles.button}
      >
        <Text style={styles.text}>CRACK</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 6 },
  button: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  text: { fontFamily: HUD_MONO, fontSize: 10, letterSpacing: 1.4, color: HUD.text },
  badge: {
    color: HUD.ink,
    backgroundColor: HUD.accent,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    overflow: "hidden",
  },
});
