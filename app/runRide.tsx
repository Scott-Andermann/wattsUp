import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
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
import { DEFAULT_FTP } from "@/game/defaultWorkout";
import { CARD_POOL, crackConfigFor } from "@/game/runCards";
import { bestRunScore, buildRunCommit, toRunResult } from "@/game/runCommit";
import { roomKindAt } from "@/game/runFormat";
import { holdBandWatts } from "@/game/runRooms";
import {
  finishBannerScore,
  liveRoomMult,
  phaseRemainingSec,
  roomContext,
} from "@/game/runReducer";
import { useFreshTick } from "@/hooks/useFreshTick";
import { useRideKeepAwake } from "@/hooks/useRideKeepAwake";
import { saveSamplesQuietly } from "@/hooks/useRideRecorder";
import { type RunDevOptions, useRunSession } from "@/hooks/useRunSession";
import { useTrainer } from "@/hooks/useTrainer";
import { commitRideOutcome, commitRideRecords, loadRideOutcomes } from "@/services/effortRecords";
import { getUserProfile } from "@/services/firestore";
import type { RunCardId, RunPhase, RunRoomKind } from "@/utilities/types";

function roomName(kind: RunRoomKind): string {
  switch (kind) {
    case "hold":
      return "Hold";
    case "climb":
      return "Climb";
    case "sprint":
      return "Sprint";
    case "grind":
      return "Grind";
    case "ramp":
      return "Ramp";
  }
}

/** The run harness's route params, from `app/dev/runSetup.tsx`. */
type HarnessParams = { seed?: string; warp?: string; startRoom?: string; cards?: string };

/**
 * Reads the harness params into session options. Development builds only:
 * elsewhere they are ignored and the run is an ordinary, saved one. Trainer
 * actuation is not warped, so a warp above ×1 needs the simulated trainer;
 * on a real one the run falls back to ×1 and says so. `cards` is a comma
 * list of card ids; anything else in it is dropped.
 */
function harnessOptions(
  params: HarnessParams,
  simulated: boolean,
): { dev?: RunDevOptions; warpRefused: boolean } {
  const { seed: seedParam, warp: warpParam, startRoom: roomParam, cards: cardsParam } = params;
  if (!__DEV__ || [seedParam, warpParam, roomParam, cardsParam].every((p) => p === undefined)) {
    return { warpRefused: false };
  }
  const seed = Number(seedParam);
  const warp = Number(warpParam);
  const startRoom = Number(roomParam);
  const requested = Number.isFinite(warp) && warp > 1 ? warp : 1;
  const warpRefused = requested > 1 && !simulated;
  return {
    dev: {
      seed: seedParam !== undefined && Number.isInteger(seed) ? seed : undefined,
      timeWarp: warpRefused ? 1 : requested,
      startRoom: roomParam !== undefined && Number.isInteger(startRoom) && startRoom >= 1 ? startRoom : undefined,
      startingCards: (cardsParam ?? "")
        .split(",")
        .filter((id): id is RunCardId => (CARD_POOL as readonly string[]).includes(id)),
    },
    warpRefused,
  };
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
 * nothing for an unchanged command. Between rooms it shows the draft window's
 * cards, under the finish banner on the window after the finish. End sends the
 * run to cooldown, as an endless crack does. The cooldown shows the results against the personal best;
 * Done saves the run and returns to the hub. In development builds the run
 * harness's `seed`, `warp`, `startRoom` and `cards` params make a run that is
 * never saved.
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
    mockEnabled,
    autoConnect,
    reconnect,
    setSimGrade,
    releaseSim,
    setTargetWatts,
    setErgEnabled,
    releaseErg,
  } = useTrainer();

  // Frozen at the first render, as the session freezes it.
  const params = useLocalSearchParams<HarnessParams>();
  const [harness] = useState(() => harnessOptions(params, mockEnabled));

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
  } = useRunSession(lastTick, { ftp, massKg, dev: harness.dev });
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
  // The run's targets are not the rider's, so they are not remembered for workouts.
  // ERG counts as on only once the trainer takes it, so a rejection is retried
  // with the next target. Every pass bumps `writeSeq`; an enable whose target
  // resolves after a newer pass is dropped, so ERG never lands after a later grade.
  const { mode } = command;
  const value = command.mode === "erg" ? command.watts : command.gradePct;
  const ergOn = useRef(false);
  const writeSeq = useRef(0);
  useEffect(() => {
    const seq = ++writeSeq.current;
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
    void (async () => {
      await setTargetWatts(value, { persist: false });
      if (!enable || seq !== writeSeq.current) return;
      const accepted = await setErgEnabled(true);
      if (accepted && seq === writeSeq.current) ergOn.current = true;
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

  // Commit on exit, as a race does: the outcome, the ride tally, then the samples quietly.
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
        // A run sets no effort records; this bumps the ride tally when the commit counts.
        await commitRideRecords(commit);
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
        <RunDevBar warp={harness.dev?.timeWarp ?? 1} onSkip={devSkip} onCrack={devCrack} />
        {harness.warpRefused ? (
          <Text style={styles.notice}>
            Time warp needs the simulated trainer. Running at ×1.
          </Text>
        ) : null}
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
            cards={state.cards}
            picked={phase.picked}
            locked={phase.locked}
            remainingSec={phase.remainingSec}
            nextRoom={`Room ${phase.nextIndex} · ${roomName(roomKindAt(state.seed, phase.nextIndex))}`}
            finishScore={finishBannerScore(state)}
            onPick={pick}
            onReady={ready}
          />
        ) : (
          <RunHud
            title={phaseTitle(phase)}
            remainingSec={phaseRemainingSec(state)}
            watts={fresh.watts}
            band={inHold ? holdBandWatts(roomContext(state)) : null}
            roomPoints={inRoom ? phase.basePoints : null}
            mult={liveRoomMult(state)}
            score={state.score}
            shortfall={
              inRoom && phase.shortfallSec > 0
                ? { sec: phase.shortfallSec, latchSec: crackConfigFor(state.cards).sustainedSec }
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
  notice: { fontFamily: HUD_MONO, fontSize: 11, letterSpacing: 1, color: HUD.over },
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
