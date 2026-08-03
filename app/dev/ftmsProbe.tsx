/**
 * Dev-only harness for issue #24: how small a grade step is perceptible at
 * crit speed on this hardware?
 *
 * Deliberately outside the ride pipeline. It writes opcode 0x11 straight at
 * the control point on its own GATT connection — no `game/`, no reducer, no
 * `SensorRegistry`. Delete this route with `probe/` once the numbers are in.
 */

import { useKeepAwake } from "expo-keep-awake";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HUD, HUD_MONO } from "@/constants/hud";
import { probeDurationMs } from "@/probe/protocol";
import type { PerceptibilityRating } from "@/probe/types";
import { useProbeSession } from "@/probe/useProbeSession";
import { SensorRegistry } from "@/services/sensors/SensorRegistry";
import { loadLastDevice } from "@/services/sensors/persistence";
import type { PersistedDevice } from "@/utilities/types";

const RATINGS: PerceptibilityRating[] = ["felt", "maybe", "nothing"];

function clock(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export default function FtmsProbeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  useKeepAwake();

  const { state, elapsedMs, start, save, felt, rate, abort } =
    useProbeSession();
  const [device, setDevice] = useState<PersistedDevice | null>(null);
  const [massText, setMassText] = useState("75");
  const [result, setResult] = useState<{
    path: string;
    summary: string;
  } | null>(null);

  useEffect(() => {
    void loadLastDevice("trainer").then(setDevice);
  }, []);

  // The probe holds its own connection, and a trainer accepts one central.
  useEffect(() => {
    if (state.status === "finished") setResult(save());
  }, [state.status, save]);

  if (!__DEV__) {
    return (
      <View style={styles.page}>
        <Text style={styles.body}>The FTMS probe is a development tool.</Text>
      </View>
    );
  }

  const onStart = async () => {
    if (!device) return;
    setResult(null);
    // The registry must let go first, or the trainer refuses the connection.
    await SensorRegistry.disconnect();
    await start(device.deviceId, Number(massText) || 75);
  };

  return (
    <View
      style={[
        styles.page,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 },
      ]}
    >
      <View style={styles.header}>
        <Text style={styles.kicker}>Dev · issue #24</Text>
        <Text style={styles.title}>Draft-grade perceptibility</Text>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.link}>Close</Text>
        </Pressable>
      </View>

      {state.status === "idle" || state.status === "error" ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.body}>
            {device
              ? `Trainer: ${device.name}`
              : "No saved trainer. Pair one in Settings first."}
          </Text>
          <Text style={styles.muted}>
            {`About ${Math.round(probeDurationMs() / 60000)} minutes on the bike. Spin up to ~40 km/h, then hold steady. Sub-percent grade steps (0.5–1.0 %) in both directions — tap FELT IT when resistance changes, then rate felt, maybe, or nothing. Some steps are shams; treat every step the same.`}
          </Text>

          <View style={styles.field}>
            <Text style={styles.label}>Rider mass (kg)</Text>
            <TextInput
              value={massText}
              onChangeText={setMassText}
              keyboardType="number-pad"
              style={styles.input}
              accessibilityLabel="Rider mass in kilograms"
            />
          </View>

          {state.errorMessage ? (
            <Text style={styles.error}>{state.errorMessage}</Text>
          ) : null}

          <Pressable
            onPress={onStart}
            disabled={!device}
            accessibilityRole="button"
            accessibilityLabel="Start probe"
            style={[styles.primary, !device && styles.disabled]}
          >
            <Text style={styles.primaryText}>Start probe</Text>
          </Pressable>
        </ScrollView>
      ) : null}

      {state.status === "connecting" ? (
        <Text style={styles.body}>Connecting…</Text>
      ) : null}

      {state.status === "running" ? (
        <View style={styles.run}>
          <Text style={styles.phase}>
            {`${state.phase}  ·  ${state.stepIndex}/${state.stepCount}  ·  ${clock(elapsedMs)}`}
          </Text>
          <Text style={styles.cue}>{state.cue}</Text>
          <Text style={styles.speed}>
            {state.speedKph == null
              ? "— km/h"
              : `${state.speedKph.toFixed(1)} km/h`}
          </Text>
          <Pressable
            onPress={felt}
            disabled={!state.awaitingFelt}
            accessibilityRole="button"
            accessibilityLabel="Felt it"
            style={[styles.felt, !state.awaitingFelt && styles.disabled]}
          >
            <Text style={styles.feltText}>FELT IT</Text>
          </Pressable>

          {state.awaitingRating ? (
            <View style={styles.ratings}>
              {RATINGS.map((value) => (
                <Pressable
                  key={value}
                  onPress={() => rate(value)}
                  accessibilityRole="button"
                  accessibilityLabel={`Rate ${value}`}
                  style={styles.rating}
                >
                  <Text style={styles.ratingText}>{value}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <Text style={styles.muted}>
            {`${state.writes} writes · ${state.writeErrors} rejected`}
          </Text>

          <Pressable
            onPress={abort}
            accessibilityRole="button"
            accessibilityLabel="Stop probe"
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>Stop and save</Text>
          </Pressable>
        </View>
      ) : null}

      {state.status === "finished" && result ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.summary}>{result.summary}</Text>
          <Text style={styles.muted}>{`Trace: ${result.path}`}</Text>
          <Pressable
            onPress={() => Share.share({ message: result.summary })}
            accessibilityRole="button"
            accessibilityLabel="Share summary"
            style={styles.primary}
          >
            <Text style={styles.primaryText}>Share summary</Text>
          </Pressable>
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 18, gap: 16 },
  header: { gap: 4 },
  kicker: {
    color: HUD.accent,
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  title: { color: HUD.text, fontFamily: HUD_MONO, fontSize: 22 },
  link: { color: HUD.muted, fontFamily: HUD_MONO, fontSize: 13, paddingTop: 4 },
  scroll: { gap: 16, paddingBottom: 40 },
  run: { flex: 1, gap: 16 },
  body: { color: HUD.text, fontFamily: HUD_MONO, fontSize: 14 },
  muted: {
    color: HUD.muted,
    fontFamily: HUD_MONO,
    fontSize: 12,
    lineHeight: 18,
  },
  error: { color: HUD.over, fontFamily: HUD_MONO, fontSize: 13 },
  field: { gap: 6 },
  label: { color: HUD.muted, fontFamily: HUD_MONO, fontSize: 11 },
  input: {
    backgroundColor: HUD.surface,
    borderRadius: 10,
    color: HUD.text,
    fontFamily: HUD_MONO,
    fontSize: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  phase: { color: HUD.muted, fontFamily: HUD_MONO, fontSize: 12 },
  cue: { color: HUD.text, fontFamily: HUD_MONO, fontSize: 20, lineHeight: 28 },
  speed: { color: HUD.accent, fontFamily: HUD_MONO, fontSize: 32 },
  felt: {
    alignItems: "center",
    backgroundColor: HUD.accent,
    borderRadius: 18,
    justifyContent: "center",
    paddingVertical: 44,
  },
  feltText: {
    color: HUD.ink,
    fontFamily: HUD_MONO,
    fontSize: 28,
    letterSpacing: 3,
  },
  ratings: { flexDirection: "row", gap: 10 },
  rating: {
    backgroundColor: HUD.surface,
    borderRadius: 12,
    flex: 1,
    paddingVertical: 18,
  },
  ratingText: {
    color: HUD.text,
    fontFamily: HUD_MONO,
    fontSize: 13,
    textAlign: "center",
  },
  primary: {
    alignItems: "center",
    backgroundColor: HUD.accent,
    borderRadius: 14,
    paddingVertical: 16,
  },
  primaryText: { color: HUD.ink, fontFamily: HUD_MONO, fontSize: 15 },
  secondary: {
    alignItems: "center",
    borderColor: HUD.hairline,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 14,
  },
  secondaryText: { color: HUD.muted, fontFamily: HUD_MONO, fontSize: 13 },
  disabled: { opacity: 0.35 },
  summary: {
    color: HUD.text,
    fontFamily: HUD_MONO,
    fontSize: 11,
    lineHeight: 17,
  },
});
