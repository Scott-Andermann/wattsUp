import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { HUD, HUD_MONO } from "@/constants/hud";

/**
 * The gate readout, on screen only while the wall is written — so it arrives
 * with the alert tone rather than with the wall it is warning about.
 *
 * The target is fixed; the colour lives on the current speed, because that is
 * the number the rider is steering. Over the gate it burns; at or under it, it
 * goes to the accent and the rider knows the tone is coming.
 */
export function GateCue({
  targetKph,
  speedKph,
}: {
  targetKph: number;
  speedKph: number;
}) {
  const met = speedKph <= targetKph;

  return (
    <View
      style={styles.wrap}
      pointerEvents="none"
      accessibilityLabel={`speed gate ${Math.round(targetKph)} kph`}
    >
      <Text style={styles.label}>GATE</Text>
      <Text style={styles.target}>{Math.round(targetKph)}</Text>
      <Text style={[styles.speed, { color: met ? HUD.accent : HUD.over }]}>
        {Math.round(speedKph)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    alignSelf: "center",
    top: "34%",
    alignItems: "center",
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: HUD.sunken,
    borderWidth: 1,
    borderColor: HUD.pillAccent.border,
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.4,
    color: HUD.muted,
  },
  target: {
    fontFamily: HUD_MONO,
    fontSize: 48,
    lineHeight: 54,
    color: HUD.accent,
  },
  speed: {
    fontFamily: HUD_MONO,
    fontSize: 22,
    letterSpacing: 1.2,
  },
});
