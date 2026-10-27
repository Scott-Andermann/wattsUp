import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { formatTime } from "@/components/ride/formatTime";
import { DRAFT_CARD_MIN_HEIGHT, HUD, HUD_MONO } from "@/constants/hud";
import { CARD_TEXT } from "@/game/runCards";
import type { RunCardId } from "@/utilities/types";

/**
 * The draft window: three big tiles to tap once, how long is left before the
 * first is taken for the rider, and which room comes next.
 */
export function DraftPanel({
  offer,
  picked,
  remainingSec,
  nextRoom,
  onPick,
}: {
  offer: RunCardId[];
  picked: RunCardId | null;
  remainingSec: number;
  /** e.g. "Room 2 · Hold". */
  nextRoom: string;
  onPick: (card: RunCardId) => void;
}) {
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Draft</Text>
      <Text style={styles.clock}>{formatTime(Math.ceil(remainingSec))}</Text>
      <Text style={styles.next}>{`Next: ${nextRoom}`}</Text>

      <View style={styles.cards}>
        {offer.map((id) => {
          const { name, effect } = CARD_TEXT[id];
          const selected = picked === id;
          return (
            <Pressable
              key={id}
              onPress={() => onPick(id)}
              disabled={picked !== null}
              accessibilityRole="button"
              accessibilityLabel={name}
              accessibilityHint={effect}
              accessibilityState={{ selected, disabled: picked !== null }}
              style={[
                styles.card,
                selected && styles.cardPicked,
                picked !== null && !selected && styles.cardPassed,
              ]}
            >
              <Text style={styles.cardName}>{name}</Text>
              <Text style={styles.cardEffect}>{effect}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignItems: "stretch", gap: 6 },
  title: {
    alignSelf: "center",
    fontFamily: HUD_MONO,
    fontSize: 13,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  clock: { alignSelf: "center", fontFamily: HUD_MONO, fontSize: 44, color: HUD.text },
  next: { alignSelf: "center", fontFamily: HUD_MONO, fontSize: 14, color: HUD.muted },
  cards: { gap: 10, marginTop: 16 },
  card: {
    minHeight: DRAFT_CARD_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.cardTop,
    paddingHorizontal: 18,
    paddingVertical: 14,
    justifyContent: "center",
    gap: 4,
  },
  cardPicked: {
    borderColor: HUD.pillAccent.border,
    backgroundColor: HUD.pillAccent.fill,
  },
  cardPassed: { opacity: 0.4 },
  cardName: { fontSize: 22, fontWeight: "700", color: HUD.text },
  cardEffect: { fontSize: 16, color: HUD.muted },
});
