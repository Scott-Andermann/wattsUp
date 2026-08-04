import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ConnectTrainerModal } from "@/components/devices/ConnectTrainerModal";
import { HudCard } from "@/components/ride/HudCard";
import { HUD, HUD_MONO } from "@/constants/hud";
import { useStartRideGate } from "@/hooks/useStartRideGate";
import { getUserProfile } from "@/services/firestore";
import { Image } from "expo-image";

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { modalVisible, requestRide, cancel } = useStartRideGate();

  const { data: profile } = useQuery({
    queryKey: ["userProfile"],
    queryFn: getUserProfile,
  });

  const ftp = profile?.ftp;
  const hasFtp = ftp != null && ftp > 0;

  return (
    <View
      style={[
        styles.page,
        {
          paddingTop: insets.top + 8,
          paddingBottom: Math.max(insets.bottom, 12) + 56,
        },
      ]}
    >
      <HudCard>
        <View style={styles.cardInner}>
          <Image
            source={require("@/assets/images/home/glow.png")}
            contentFit="contain"
            style={styles.glow}
          />

          <View style={styles.header}>
            <Pressable
              onPress={() => router.push("/profile")}
              accessibilityRole="button"
              accessibilityLabel="Profile"
              style={({ pressed }) => [
                styles.profilePill,
                pressed && styles.profilePillPressed,
              ]}
            >
              <Text style={styles.profilePillText}>Profile</Text>
            </Pressable>
          </View>

          <View style={styles.hero}>
            <Image
              source={require("@/assets/images/mainLogo.png")}
              contentFit="contain"
              style={styles.logo}
            />
            <Text style={styles.tagline}>Get on the bike</Text>

            {hasFtp ? (
              <View style={styles.ftpChip}>
                <Text style={styles.ftpChipText}>
                  FTP <Text style={styles.ftpChipValue}>{ftp} W</Text>
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.actions}>
            {!hasFtp ? (
              <Pressable
                onPress={() => requestRide({ mode: "ftpRamp" })}
                accessibilityRole="button"
                accessibilityLabel="Set your FTP. Start test"
                style={({ pressed }) => [
                  styles.ftpCta,
                  pressed && styles.ftpCtaPressed,
                ]}
              >
                <View style={styles.ftpCtaCopy}>
                  <Text style={styles.ftpCtaEyebrow}>Before you ride</Text>
                  <Text style={styles.ftpCtaTitle}>Set your FTP</Text>
                </View>
                <View style={styles.ftpCtaBadge}>
                  <Text style={styles.ftpCtaBadgeText}>Start test</Text>
                </View>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => router.push("/workouts")}
              accessibilityRole="button"
              accessibilityLabel="Select Workout"
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Select Workout</Text>
            </Pressable>

            <Pressable
              onPress={() => requestRide({}, "/freeRide")}
              accessibilityRole="button"
              accessibilityLabel="Free ride"
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Just Ride</Text>
            </Pressable>

            <Pressable
              onPress={() => router.push("/courses")}
              accessibilityRole="button"
              accessibilityLabel="Courses"
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Courses</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push("/race")}
              accessibilityRole="button"
              accessibilityLabel="Race"
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Race</Text>
            </Pressable>

            <View
              style={styles.secondaryNav}
              accessibilityRole="toolbar"
              accessibilityLabel="Secondary"
            >
              {/*
              Hold off on the build logic - I'll add it in the future 
              <Pressable
                onPress={() => router.push("/build")}
                accessibilityRole="button"
                accessibilityLabel="Build"
                hitSlop={8}
                style={({ pressed }) => pressed && styles.linkPressed}
              >
                <Text style={styles.link}>Build</Text>
              </Pressable>
              <View style={styles.dot} /> */}
              <Pressable
                onPress={() => router.push("/history")}
                accessibilityRole="button"
                accessibilityLabel="History"
                hitSlop={8}
                style={({ pressed }) => pressed && styles.linkPressed}
              >
                <Text style={styles.link}>History</Text>
              </Pressable>
              <View style={styles.dot} />
              <Pressable
                onPress={() => router.push("/settings")}
                accessibilityRole="button"
                accessibilityLabel="Profile"
                hitSlop={8}
                style={({ pressed }) => pressed && styles.linkPressed}
              >
                <Text style={styles.link}>Settings</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </HudCard>
      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 12,
  },
  cardInner: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 32,
  },
  glow: {
    position: "absolute",
    top: "22%",
    alignSelf: "center",
    width: 224,
    height: 224,
    opacity: 0.25,
  },
  header: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 1,
  },
  brand: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 3.2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  profilePill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  profilePillPressed: {
    borderColor: "rgba(245,197,24,0.35)",
  },
  profilePillText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  hero: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
    zIndex: 1,
  },
  eyebrow: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 4.6,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  title: {
    marginTop: 16,
    fontSize: 56,
    fontWeight: "700",
    letterSpacing: -0.8,
    lineHeight: 60,
    color: HUD.text,
  },
  tagline: {
    marginTop: 0,
    maxWidth: 256,
    fontSize: 16,
    lineHeight: 24,
    color: HUD.muted,
    textAlign: "center",
  },
  ftpChip: {
    marginTop: 24,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: HUD.surface,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  ftpChipText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  ftpChipValue: {
    color: HUD.accent,
  },
  actions: {
    gap: 12,
    zIndex: 1,
  },
  ftpCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(245,197,24,0.45)",
    backgroundColor: "rgba(245,197,24,0.12)",
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  ftpCtaPressed: {
    backgroundColor: "rgba(245,197,24,0.18)",
  },
  ftpCtaCopy: {
    flex: 1,
    gap: 2,
  },
  ftpCtaEyebrow: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.2,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  ftpCtaTitle: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: -0.3,
    color: HUD.text,
  },
  ftpCtaBadge: {
    borderRadius: 999,
    backgroundColor: HUD.accent,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  ftpCtaBadgeText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.6,
    color: HUD.ink,
    textTransform: "uppercase",
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonPressed: {
    backgroundColor: HUD.accentBright,
  },
  primaryButtonText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: -0.3,
    color: HUD.ink,
  },
  secondaryNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    paddingTop: 4,
  },
  link: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  ftpButton: {
    borderColor: "#F5C518",
    backgroundColor: "rgba(245,197,24,0.08)",
  },
  linkPressed: {
    opacity: 0.7,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  logo: {
    width: 250,
    height: 140,

  }
});
