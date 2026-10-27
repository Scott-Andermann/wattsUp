import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ConnectTrainerModal } from "@/components/devices/ConnectTrainerModal";
import { TrainerStatus } from "@/components/ride/TrainerStatus";
import { HUD, HUD_MONO } from "@/constants/hud";
import { useStartRideGate } from "@/hooks/useStartRideGate";
import { useTrainer } from "@/hooks/useTrainer";

/** One card per ride type. Presentational, so it stays with its only caller. */
function RideCard({
  title,
  blurb,
  onPress,
}: {
  title: string;
  blurb: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardBlurb}>{blurb}</Text>
    </Pressable>
  );
}

/**
 * The one way into every ride type. Adding a ride type is adding a card, not
 * adding a tab. Just Ride and Run start a ride from here, so only they pass
 * through the connect gate; the other three open browsing screens that gate for
 * themselves before they start anything.
 */
export default function RideHubScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { supported, status, connectedDevice } = useTrainer();
  const { modalVisible, requestRide, cancel } = useStartRideGate();

  const connected = status === "connected";
  const deviceLabel = !supported
    ? "bluetooth unavailable"
    : (connectedDevice?.name ?? (connected ? "trainer" : status));

  return (
    <View style={[styles.page, { paddingTop: insets.top + 24 }]}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Ride</Text>
        <Text style={styles.title}>Choose your ride</Text>
        <TrainerStatus status={status} label={deviceLabel} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.cards,
          { paddingBottom: insets.bottom + 90 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <RideCard
          title="Just Ride"
          blurb="No plan and no targets."
          onPress={() => requestRide({}, "/freeRide")}
        />
        <RideCard
          title="Workouts"
          blurb="Power targets against your FTP."
          onPress={() => router.push("/workouts")}
        />
        <RideCard
          title="Courses"
          blurb="Distance and grade."
          onPress={() => router.push("/courses")}
        />
        <RideCard
          title="Race"
          blurb="Six laps of The Block against seven riders"
          onPress={() => router.push("/race")}
        />
        <RideCard
          title="Run"
          blurb="Timed rooms that score how well you hold the line."
          onPress={() => requestRide({}, "/runRide")}
        />
      </ScrollView>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 24,
  },
  header: {
    gap: 8,
    paddingBottom: 24,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 34,
    fontWeight: "700",
    letterSpacing: -0.6,
    color: HUD.text,
  },
  cards: {
    gap: 12,
  },
  card: {
    gap: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 20,
    paddingVertical: 20,
  },
  cardPressed: {
    borderColor: "rgba(245,197,24,0.35)",
  },
  cardTitle: {
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.3,
    color: HUD.text,
  },
  cardBlurb: {
    fontSize: 14,
    lineHeight: 20,
    color: HUD.muted,
  },
});
