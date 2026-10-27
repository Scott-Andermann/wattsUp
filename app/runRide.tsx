import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useEffect, useRef } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MockTrainerOverlay } from "@/components/devices/MockTrainerOverlay";
import { TrainerStatus } from "@/components/ride/TrainerStatus";
import { DraftPanel } from "@/components/run/DraftPanel";
import { RunDevBar } from "@/components/run/RunDevBar";
import { RunHud } from "@/components/run/RunHud";
import { RunResults } from "@/components/run/RunResults";
import { HUD, HUD_MONO } from "@/constants/hud";
import { totalMassKg } from "@/game/coursePhysics";
import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { DEFAULT_FTP } from "@/game/defaultWorkout";
import { roomMult } from "@/game/runCards";
import { bestRunScore, buildRunCommit, toRunResult } from "@/game/runCommit";
import { roomKindAt } from "@/game/runFormat";
import { holdBandWatts } from "@/game/runRooms";
import { phaseRemainingSec } from "@/game/runReducer";
import { useFreshTick } from "@/hooks/useFreshTick";
import { useRideKeepAwake } from "@/hooks/useRideKeepAwake";
import { saveSamplesQuietly } from "@/hooks/useRideRecorder";
import { useRunSession } from "@/hooks/useRunSession";
import { useTrainer } from "@/hooks/useTrainer";
import { commitRideOutcome, loadRideOutcomes } from "@/services/effortRecords";
import { getUserProfile } from "@/services/firestore";
import type { RunPhase, RunRoomKind } from "@/utilities/types";

function roomName(kind: RunRoomKind): string {
  switch (kind) {
    case "hold":
      return "Hold";
    case "climb":
      return "Climb";
    case "grind":
      return "Grind";
  }
}

function phaseTitle(phase: RunPhase): string {
  switch (phase.kind) {
    case "warmup":
      return "Warmup";
    case "room":
      return roomName(phase.roomKind);
    case "draft":
      return "Draft";
    case "cooldown":
      return "Cooldown";
  }
}

/**
 * A run. The reducer decides what the trainer should hold, a grade or an ERG
 * target; this screen writes it, on change and again after a reconnect, and
 * nothing for an unchanged command. Between rooms it shows the draft window's cards. End sends the run
 * to cooldown early. The cooldown shows the results against the personal best;
 * Done saves the run and returns to the hub.
 */
export default function RunRideScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { data: profile } = useQuery({
    queryKey: ["userProfile"],
    queryFn: getUserProfile,
  });
  // Frozen at the first render by the session, like every other ride type.
  const ftp = profile?.ftp && profile.ftp > 0 ? profile.ftp : DEFAULT_FTP;
  const massKg = totalMassKg(profile?.weight);

  const {
    supported,
    status,
    connectedDevice,
    lastTick,
    autoConnect,
    reconnect,
    setSimGrade,
    releaseSim,
    setTargetWatts,
    setErgEnabled,
    releaseErg,
  } = useTrainer();

  // Loaded once, before this run is saved, so it is the best to beat.
  const { data: personalBest = null } = useQuery({
    queryKey: ["rideOutcomes"],
    queryFn: loadRideOutcomes,
    select: bestRunScore,
  });

  const {
    state,
    command,
    pick,
    ready,
    end,
    done,
    pause,
    resume,
    snapshotRecording,
    devSkip,
    devCrack,
    isDevRun,
  } = useRunSession(lastTick, { ftp, massKg });
  const ended = state.status === "ended";
  const connected = status === "connected";

  useEffect(() => {
    autoConnect();
    return () => {
      releaseErg();
      releaseSim();
    };
  }, [autoConnect, releaseErg, releaseSim]);

  // Keyed on the command's value, not its identity, so a steady room writes
  // nothing; and on `connected`, so a reconnect reasserts it. ERG takes the
  // target first, since enabling it writes whatever target the trainer holds,
  // and is enabled only on the way in: a grade releases it, as a dropped link does.
  const { mode } = command;
  const value = command.mode === "erg" ? command.watts : command.gradePct;
  const ergOn = useRef(false);
  useEffect(() => {
    if (!connected) {
      ergOn.current = false;
      return;
    }
    if (ended) return;
    if (mode === "sim") {
      ergOn.current = false;
      void setSimGrade(value);
      return;
    }
    const enable = !ergOn.current;
    ergOn.current = true;
    void (async () => {
      await setTargetWatts(value);
      if (enable) await setErgEnabled(true);
    })();
  }, [connected, ended, mode, value, setSimGrade, setTargetWatts, setErgEnabled]);

  const reconnectAttempted = useRef(false);
  useEffect(() => {
    if (status === "disconnected" && !reconnectAttempted.current) {
      reconnectAttempted.current = true;
      reconnect();
    }
    if (status === "connected") reconnectAttempted.current = false;
  }, [status, reconnect]);

  // Commit on exit, as a race does: the outcome, then the samples quietly.
  // A run the dev bar touched is synthetic, so it just exits.
  const stateRef = useRef(state);
  stateRef.current = state;
  const committed = useRef(false);
  useEffect(() => {
    if (!ended || committed.current) return;
    committed.current = true;
    if (isDevRun) {
      router.back();
      return;
    }
    const finalState = stateRef.current;
    void (async () => {
      try {
        const rideId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        const recording = snapshotRecording();
        const commit = buildRunCommit(finalState, {
          rideId,
          ftpAtRide: finalState.ftp,
          endedAtMs: Date.now(),
          distanceM: recording.distanceM,
        });
        await commitRideOutcome(commit);
        await saveSamplesQuietly(rideId, recording);
      } finally {
        router.back();
      }
    })();
  }, [ended, isDevRun, router, snapshotRecording]);

  useRideKeepAwake(!ended && !state.paused);

  const fresh = useFreshTick(lastTick);
  const { phase } = state;
  const inRoom = phase.kind === "room";
  const inHold = inRoom && phase.roomKind === "hold";
  const cooling = phase.kind === "cooldown";

  const deviceLabel = !supported
    ? "bluetooth unavailable"
    : (connectedDevice?.name ?? (connected ? "trainer" : status));

  const confirmEnd = () => {
    Alert.alert("End run", "End now? This room keeps its points so far.", [
      { text: "Cancel", style: "cancel" },
      { text: "End run", style: "destructive", onPress: end },
    ]);
  };

  const confirmLeave = () => {
    Alert.alert("Leave run", "Leave now? Nothing from this run is kept.", [
      { text: "Cancel", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: () => router.back() },
    ]);
  };

  return (
    <View
      style={[
        styles.page,
        { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 },
      ]}
    >
      <View style={styles.header}>
        <TrainerStatus status={status} label={deviceLabel} />
        <MockTrainerOverlay />
        <RunDevBar onSkip={devSkip} onCrack={devCrack} />
      </View>

      <View style={styles.body}>
        {cooling ? (
          <View style={styles.cooldown}>
            <Text style={styles.cooldownTitle}>{phaseTitle(phase)}</Text>
            <Text style={styles.cooldownWatts}>{`${fresh.watts} W`}</Text>
            <RunResults result={toRunResult(state)} personalBest={personalBest} onDone={done} />
          </View>
        ) : phase.kind === "draft" ? (
          <DraftPanel
            offer={phase.offer}
            picked={phase.picked}
            remainingSec={phase.remainingSec}
            nextRoom={`Room ${phase.nextIndex} · ${roomName(roomKindAt(state.seed, phase.nextIndex))}`}
            onPick={pick}
            onReady={ready}
          />
        ) : (
          <RunHud
            title={phaseTitle(phase)}
            remainingSec={phaseRemainingSec(state)}
            watts={fresh.watts}
            band={inHold ? holdBandWatts({ ftp: state.ftp }) : null}
            roomPoints={inRoom ? phase.basePoints : null}
            mult={inRoom ? roomMult({ kind: phase.roomKind, cards: state.cards }) : null}
            score={state.score}
            shortfall={
              inRoom && phase.shortfallSec > 0
                ? { sec: phase.shortfallSec, latchSec: DEFAULT_CRACK_CONFIG.sustainedSec }
                : null
            }
          />
        )}
      </View>

      <View style={styles.controls}>
        {cooling ? null : (
          <>
            <View style={styles.controlRow}>
              <Pressable
                onPress={() => (state.paused ? resume() : pause())}
                accessibilityRole="button"
                accessibilityLabel={state.paused ? "Resume run" : "Pause run"}
                style={[styles.primaryButton, styles.grow]}
              >
                <Text style={styles.primaryText}>
                  {state.paused ? "Resume" : "Pause"}
                </Text>
              </Pressable>
              <Pressable
                onPress={confirmEnd}
                accessibilityRole="button"
                accessibilityLabel="End run"
                style={styles.endButton}
                hitSlop={8}
              >
                <Text style={styles.leaveText}>End run</Text>
              </Pressable>
            </View>
            <Pressable
              onPress={confirmLeave}
              accessibilityRole="button"
              accessibilityLabel="Leave run"
              style={styles.leaveButton}
              hitSlop={8}
            >
              <Text style={styles.leaveText}>leave</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 16 },
  header: { gap: 8 },
  body: { flex: 1, justifyContent: "center" },
  cooldown: { alignItems: "stretch", gap: 6 },
  cooldownTitle: {
    fontFamily: HUD_MONO,
    fontSize: 13,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    textAlign: "center",
  },
  cooldownWatts: { fontFamily: HUD_MONO, fontSize: 24, color: HUD.text, textAlign: "center" },
  controls: { gap: 8 },
  controlRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  grow: { flex: 1 },
  endButton: { paddingHorizontal: 4 },
  primaryButton: {
    height: 52,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: {
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
  leaveButton: { alignSelf: "center", paddingVertical: 2 },
  leaveText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: "uppercase",
  },
});
