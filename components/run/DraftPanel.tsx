import React from "react";
import { Image } from "expo-image";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { formatTime } from "@/components/ride/formatTime";
import { DRAFT_CARD_MIN_HEIGHT, HUD, HUD_MONO } from "@/constants/hud";
import { CARD_TEXT, isOneShot } from "@/game/runCards";
import type { RunCardId, RunState } from "@/utilities/types";

// Metro needs literal asset paths so every offered card can render offline.
const CARD_IMAGES: Record<RunCardId, number> = {
  metronome: require("@/assets/images/tarotCards/card_metronome_14.webp"),
  mountainGoat: require("@/assets/images/tarotCards/card_mountain_goat_15.webp"),
  kick: require("@/assets/images/tarotCards/card_kick_1.webp"),
  snowball: require("@/assets/images/tarotCards/card_snowball_2.webp"),
  pyro: require("@/assets/images/tarotCards/card_pyro_3.webp"),
  steady: require("@/assets/images/tarotCards/card_steady_4.webp"),
  secondWind: require("@/assets/images/tarotCards/card_secondwind_5.webp"),
  tailwind: require("@/assets/images/tarotCards/card_tailwind_6.webp"),
  deepBreath: require("@/assets/images/tarotCards/card_deepbreath_7.webp"),
  allIn: require("@/assets/images/tarotCards/card_all_in_9.webp"),
  glassLegs: require("@/assets/images/tarotCards/card_glass_legs_8.webp"),
};

/**
 * The draft window: three tarot cards to swipe through and tap, how long is left before the
 * first is taken for the rider, and which room comes next. Choices stay editable
 * until expiry or Ready, which locks the choice and skips to the last few seconds.
 */
export function DraftPanel({
  offer,
  cards,
  picked,
  locked,
  remainingSec,
  nextRoom,
  finishScore,
  onPick,
  onReady,
}: {
  offer: RunCardId[];
  cards: RunState["cards"];
  picked: RunCardId | null;
  locked: boolean;
  remainingSec: number;
  /** e.g. "Room 2 · Hold". */
  nextRoom: string;
  /** The score at finish on the window after it, shown as the finish banner; null otherwise. */
  finishScore: number | null;
  onPick: (card: RunCardId) => void;
  onReady: () => void;
}) {
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(220, width * 0.62);
  const hand = new Map<RunCardId, number>();
  for (const card of cards) {
    if (!card.consumed) hand.set(card.id, (hand.get(card.id) ?? 0) + 1);
  }
  // Preview the pending card; Ready has already added a locked choice to `cards`.
  // A one-shot never joins `cards`, so it is never previewed as held.
  if (!locked && picked !== null && !isOneShot(picked)) {
    hand.set(picked, (hand.get(picked) ?? 0) + 1);
  }

  return (
    <ScrollView
      style={styles.panel}
      contentContainerStyle={styles.panelContent}
      showsVerticalScrollIndicator={false}
    >
      {finishScore !== null ? (
        <View style={styles.finish}>
          <Text style={styles.finishTitle}>Finish</Text>
          <Text style={styles.finishScore} accessibilityLabel="score at finish">
            {finishScore}
          </Text>
          <Text style={styles.finishNext}>Riding on into endless</Text>
        </View>
      ) : null}
      <Text style={styles.title}>Draft</Text>
      <Text style={styles.clock}>{formatTime(Math.ceil(remainingSec))}</Text>
      <Text style={styles.next}>{`Next: ${nextRoom}`}</Text>

      <View style={styles.hand}>
        <Text style={styles.handTitle}>Your hand</Text>
        <ScrollView
          horizontal
          accessibilityLabel="Current hand"
          style={styles.handStrip}
          contentContainerStyle={styles.handCards}
          showsHorizontalScrollIndicator={false}
        >
          {hand.size === 0 ? (
            <Text style={styles.emptyHand}>No cards yet</Text>
          ) : (
            Array.from(hand, ([id, count]) => (
              <View
                key={id}
                accessible
                accessibilityRole="image"
                accessibilityLabel={`${CARD_TEXT[id].name}, ${count} ${count === 1 ? "copy" : "copies"}`}
                style={styles.handCard}
              >
                <Image
                  testID="hand-artwork"
                  source={CARD_IMAGES[id]}
                  contentFit="contain"
                  accessible={false}
                  style={styles.handImage}
                />
                {count > 1 && (
                  <View style={styles.handBadge}>
                    <Text style={styles.handCount}>{`×${count}`}</Text>
                  </View>
                )}
              </View>
            ))
          )}
        </ScrollView>
      </View>

      <ScrollView
        horizontal
        accessibilityLabel="Draft cards"
        style={styles.cardStrip}
        contentContainerStyle={styles.cards}
        showsHorizontalScrollIndicator={false}
      >
        {offer.map((id) => {
          const { name, effect } = CARD_TEXT[id];
          const selected = picked === id;
          return (
            <Pressable
              key={id}
              onPress={() => onPick(id)}
              disabled={locked}
              accessibilityRole="button"
              accessibilityLabel={name}
              accessibilityHint={effect}
              accessibilityState={{ selected, disabled: locked }}
              style={[
                styles.card,
                { width: cardWidth },
                selected && styles.cardPicked,
                locked && !selected && styles.cardPassed,
              ]}
            >
              <Image
                testID="tarot-artwork"
                source={CARD_IMAGES[id]}
                contentFit="contain"
                accessible={false}
                style={styles.cardImage}
              />
              <View style={styles.cardCopy}>
                <Text style={styles.cardName}>{name}</Text>
                <Text style={styles.cardEffect}>{effect}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {picked !== null && (
        <Pressable
          onPress={onReady}
          disabled={locked}
          accessibilityRole="button"
          accessibilityLabel={locked ? "Get ready" : "Ready"}
          accessibilityState={{ disabled: locked }}
          style={[styles.ready, locked && styles.cardPassed]}
        >
          <Text style={styles.readyText}>{locked ? "Get ready" : "Ready"}</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  panel: { flexGrow: 0, flexShrink: 1 },
  panelContent: { gap: 6, paddingVertical: 12 },
  finish: {
    alignItems: "center",
    gap: 2,
    marginBottom: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.pillAccent.border,
    backgroundColor: HUD.pillAccent.fill,
  },
  finishTitle: {
    fontFamily: HUD_MONO,
    fontSize: 13,
    letterSpacing: 2.5,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  finishScore: { fontFamily: HUD_MONO, fontSize: 36, fontWeight: "700", color: HUD.text },
  finishNext: { fontFamily: HUD_MONO, fontSize: 12, color: HUD.muted },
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
  hand: { marginTop: 16, gap: 4 },
  handTitle: { fontFamily: HUD_MONO, fontSize: 12, color: HUD.muted },
  handStrip: { flexGrow: 0 },
  handCards: { gap: 12, padding: 6 },
  handCard: { width: 64 },
  handImage: { width: "100%", aspectRatio: 2 / 3, borderRadius: 6 },
  handBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 26,
    height: 26,
    paddingHorizontal: 5,
    borderRadius: 13,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  handCount: { fontSize: 12, fontWeight: "700", color: HUD.ink },
  emptyHand: { fontSize: 13, color: HUD.muted },
  cardStrip: { flexGrow: 0, marginTop: 16 },
  cards: { gap: 12, paddingBottom: 4 },
  card: {
    minHeight: DRAFT_CARD_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: HUD.hairline,
    backgroundColor: HUD.cardTop,
    padding: 6,
    gap: 8,
  },
  cardImage: { width: "100%", aspectRatio: 2 / 3, borderRadius: 10 },
  cardCopy: { paddingHorizontal: 6, paddingBottom: 8, gap: 4 },
  cardPicked: {
    borderColor: HUD.pillAccent.border,
    backgroundColor: HUD.pillAccent.fill,
  },
  cardPassed: { opacity: 0.4 },
  cardName: { fontSize: 22, fontWeight: "700", color: HUD.text },
  cardEffect: { fontSize: 16, color: HUD.muted },
  ready: {
    minHeight: DRAFT_CARD_MIN_HEIGHT,
    marginTop: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.pillAccent.border,
    backgroundColor: HUD.pillAccent.fill,
    alignItems: "center",
    justifyContent: "center",
  },
  readyText: { fontSize: 22, fontWeight: "700", color: HUD.text },
});
