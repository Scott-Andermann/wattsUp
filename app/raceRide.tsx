import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  gapSeconds,
  INITIAL_AHEAD,
  INITIAL_LEADER,
  type AheadState,
  type LeaderState,
  updateAhead,
  updateLeader,
} from "@/components/race/gap";
import { GateCue } from "@/components/race/GateCue";
import { RaceDots } from "@/components/race/RaceDots";
import { RaceHud } from "@/components/race/RaceHud";
import { RaceMap } from "@/components/race/RaceMap";
import { RaceWarmup } from "@/components/race/RaceWarmup";
import { ConfirmExit } from "@/components/ride/ConfirmExit";
import { HUD, HUD_MONO } from "@/constants/hud";
import { useGateAudio } from "@/hooks/useGateAudio";
import { buildRaceCommit } from "@/game/raceCommit";
import {
  mpsToKph,
  totalMassKg,
} from "@/game/coursePhysics";
import { DEFAULT_FTP } from "@/game/defaultWorkout";
import { NEUTRAL_ROLLOUT_SEC, tickWarmup } from "@/game/neutralZone";
import { RACE_LAPS } from "@/game/raceFormat";
import { playerRider, standings } from "@/game/raceReducer";
import { useFreshTick } from "@/hooks/useFreshTick";
import { useRideClock } from "@/hooks/useRideClock";
import {
  FLAT_SIM_PARAMS,
  type RaceSimParameters,
  useRaceSession,
} from "@/hooks/useRaceSession";
import { saveSamplesQuietly } from "@/hooks/useRideRecorder";
import { useTrainer } from "@/hooks/useTrainer";
import { commitRideOutcome } from "@/services/effortRecords";
import { getUserProfile } from "@/services/firestore";
import {
  fitTrack,
  gradeAtDistance,
  screenPointTable,
  trackPolyline,
} from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RaceDifficulty } from "@/utilities/types";

const MAP_PADDING = 28;
/** Room at the bottom for pause / end / leave. */
const CONTROLS_HEIGHT = 118;

/**
 * The race itself: a whole-lap plan view of The Block with gliding dots, the
 * lap/position HUD, and the composed grade written to the trainer through
 * `setDesiredSim`. The reducer does the racing; this screen does the wiring.
 *
 * No braking prompt and no braking-zone indicator, by design. Ending commits
 * the outcome and its samples, then returns to the hub; there is no summary
 * screen yet.
 */
export default function RaceRideScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const { difficulty, seed, warmupMin } = useLocalSearchParams<{
    trackId: string;
    difficulty: string;
    seed: string;
    warmupMin: string;
  }>();

  const warmupSec = Math.max(0, Number(warmupMin ?? 0)) * 60;
  const [warmupRemainingSec, setWarmupRemainingSec] = useState(warmupSec);
  const warmingUp = warmupRemainingSec > 0;

  const { data: profile } = useQuery({
    queryKey: ["userProfile"],
    queryFn: getUserProfile,
  });
  // Same freeze-on-first-render behaviour as the other ride sessions: a late
  // profile fetch must not re-scale the field mid-race.
  const playerFtp = profile?.ftp && profile.ftp > 0 ? profile.ftp : DEFAULT_FTP;
  const massKg = totalMassKg(profile?.weight);

  const {
    lastTick,
    autoConnect,
    releaseErg,
    releaseSim,
    setDesiredSim,
  } = useTrainer();

  // The warm-up runs on the same 1 Hz clock as everything else, so a silent
  // trainer still counts it down rather than stalling the rider on the screen.
  useRideClock(lastTick, warmingUp, (_tick, dt) => {
    setWarmupRemainingSec((remaining) => tickWarmup(remaining, dt));
  });

  const fresh = useFreshTick(lastTick);

  const onSimParameters = useCallback(
    (params: RaceSimParameters) => {
      void setDesiredSim(params);
    },
    [setDesiredSim],
  );

  const session = useRaceSession(lastTick, {
    playerFtp,
    massKg,
    difficulty: (difficulty as RaceDifficulty) ?? "standard",
    seed: Number(seed ?? 0),
    enabled: !warmingUp,
    onSimParameters,
  });
  const {
    state,
    shelter,
    wallWrite,
    gateHeld,
    gateTargetKph,
    snapshotRecording,
    pause,
    resume,
  } = session;

  useGateAudio({ wallWrite, gateHeld });

  useEffect(() => {
    autoConnect();
    // A target left holding from an earlier workout ride would keep the trainer
    // locked in ERG, which is exactly what a race must not be.
    releaseErg();
    return () => {
      releaseSim();
    };
  }, [autoConnect, releaseErg, releaseSim]);

  // A warm-up is an easy pedal: whatever grade a previous ride left holding,
  // flatten it now rather than at the line.
  useEffect(() => {
    if (!warmingUp) return;
    void setDesiredSim(FLAT_SIM_PARAMS);
  }, [warmingUp, setDesiredSim]);

  // `stateRef` keeps the commit effect off `state`, which changes every tick.
  // Ending — completed or abandoned — commits and lands back on the hub.
  const stateRef = useRef(state);
  stateRef.current = state;
  const committed = useRef(false);

  useEffect(() => {
    if (state.status !== "ended" || committed.current) return;
    committed.current = true;

    const ended = stateRef.current;
    void (async () => {
      try {
        const rideId = `race-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        // Taken once, before the commit: the recording is both the ride's
        // distance and its sample stream, and the two must agree.
        const recording = snapshotRecording();
        const commit = buildRaceCommit(ended, {
          rideId,
          ftpAtRide: playerFtp,
          endedAtMs: Date.now(),
          distanceM: recording.distanceM,
        });
        await commitRideOutcome(commit);

        // Last and quiet, as on every other ride type: the outcome is already
        // saved, so a failed sample write must not report the race as lost.
        // There is no summary screen to surface it on, so it only logs.
        await saveSamplesQuietly(rideId, recording);
      } finally {
        router.back();
      }
    })();
  }, [state.status, router, playerFtp, snapshotRecording]);

  const geometry = useMemo(() => trackPolyline(THE_BLOCK), []);

  const mapWidth = width;
  const mapHeight = height - insets.top - insets.bottom - CONTROLS_HEIGHT;
  const viewport = useMemo(
    () => fitTrack(geometry.bounds, mapWidth, mapHeight, MAP_PADDING),
    [geometry, mapWidth, mapHeight],
  );
  // Pre-projected once, so the gliding worklet never calls back into `tracks/`.
  const table = useMemo(
    () => screenPointTable(geometry, viewport),
    [geometry, viewport],
  );

  // When a tick landed, for the dots' late-tick catch-up; and a token that
  // snaps rather than glides after a backgrounded gap, since Reanimated does
  // not run while backgrounded.
  const [tickAtMs, setTickAtMs] = useState(() => Date.now());
  const [snapToken, setSnapToken] = useState(0);

  useEffect(() => {
    setTickAtMs(Date.now());
  }, [state.elapsedSec]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") setSnapToken((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  const player = playerRider(state);
  const riderSnapshots = useMemo(
    () => state.riders.map((r) => ({ id: r.riderId, distanceM: r.distanceM })),
    [state.riders],
  );

  // Threaded tick to tick, so the gap figures and the rider each one names
  // hold still. Refs rather than state: they change on every tick and nothing
  // renders off them except the two HUD readouts.
  const aheadRef = useRef<AheadState>(INITIAL_AHEAD);
  const leaderRef = useRef<LeaderState>(INITIAL_LEADER);
  const lastElapsedSec = useRef(state.elapsedSec);
  const dt = Math.max(state.elapsedSec - lastElapsedSec.current, 0.001);
  lastElapsedSec.current = state.elapsedSec;
  aheadRef.current = updateAhead(aheadRef.current, riderSnapshots, player.riderId, dt);
  leaderRef.current = updateLeader(
    leaderRef.current,
    riderSnapshots,
    player.riderId,
    dt,
  );

  const position = useMemo(
    () => standings(state).findIndex((r) => r.isPlayer) + 1,
    [state],
  );
  const lap = Math.min(
    RACE_LAPS,
    Math.floor(Math.max(0, player.distanceM) / state.lapDistanceM) + 1,
  );

  const attackBanner = useMemo(() => {
    if (state.phase === "neutral") return null;
    if (!state.liveAttack || state.liveAttack.riderId === "player") return null;
    const elapsed = state.elapsedSec - state.liveAttack.latchedAtSec;
    if (elapsed > 3) return null;
    return "Attack! Shut it down";
  }, [state.phase, state.liveAttack, state.elapsedSec]);

  // Both gaps are seconds at the player's own speed: metres mean nothing to a
  // rider deciding whether a wheel is reachable.
  const gapLeaderS = leaderRef.current.riderId
    ? gapSeconds(leaderRef.current.gapM, player.speedMps)
    : null;
  const gapAheadS = aheadRef.current.riderId
    ? gapSeconds(aheadRef.current.gapM, player.speedMps)
    : null;

  const [exitPromptOpen, setExitPromptOpen] = useState(false);

  const confirmLeave = () => {
    Alert.alert(
      "Leave race",
      "Are you sure you want to leave? Any progress will be lost.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Leave", style: "destructive", onPress: () => router.back() },
      ],
    );
  };

  if (warmingUp) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <RaceWarmup
          remainingSec={warmupRemainingSec}
          ftp={playerFtp}
          watts={fresh.watts}
          cadence={fresh.cadence}
          speedKph={fresh.speedKph}
          live={fresh.fresh}
          onStartRace={() => setWarmupRemainingSec(0)}
          onLeave={confirmLeave}
        />
      </View>
    );
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <View style={[styles.map, { width: mapWidth, height: mapHeight }]}>
        <RaceMap
          geometry={geometry}
          viewport={viewport}
          width={mapWidth}
          height={mapHeight}
        >
          <RaceDots
            riders={state.riders}
            table={table}
            lapDistanceM={state.lapDistanceM}
            tickAtMs={tickAtMs}
            snapToken={snapToken}
          />
        </RaceMap>

        <View style={styles.hud} pointerEvents="none">
          <RaceHud
            lap={lap}
            laps={RACE_LAPS}
            position={position}
            fieldSize={state.riders.length}
            watts={player.watts}
            speedKph={mpsToKph(player.speedMps)}
            gradePct={gradeAtDistance(geometry, player.distanceM)}
            shelter={shelter}
            gapLeaderS={gapLeaderS}
            gapAheadS={gapAheadS}
            attackBanner={attackBanner}
            neutralRemainingSec={
              state.phase === "neutral" ? state.neutralRemainingSec : null
            }
          />
          {gateTargetKph !== null ? (
            <GateCue targetKph={gateTargetKph} speedKph={mpsToKph(player.speedMps)} />
          ) : null}
        </View>
      </View>

      <View style={[styles.controls, { paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.controlRow}>
          <Pressable
            onPress={() => (state.paused ? resume() : pause())}
            accessibilityRole="button"
            accessibilityLabel={state.paused ? "Resume race" : "Pause race"}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryText}>
              {state.paused ? "Resume" : "Pause"}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setExitPromptOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="End race"
            style={styles.endButton}
            hitSlop={8}
          >
            <Text style={styles.endText}>End race</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={confirmLeave}
          accessibilityRole="button"
          accessibilityLabel="Leave race"
          style={styles.leaveButton}
          hitSlop={8}
        >
          <Text style={styles.endText}>leave</Text>
        </Pressable>
      </View>

      {exitPromptOpen ? (
        <ConfirmExit
          onConfirm={() => {
            setExitPromptOpen(false);
            session.end();
          }}
          onCancel={() => setExitPromptOpen(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg },
  map: { position: "relative" },
  hud: { ...StyleSheet.absoluteFillObject, paddingHorizontal: 20, paddingTop: 8 },
  controls: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  controlRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  primaryButton: {
    flex: 1,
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
  endButton: { paddingHorizontal: 4 },
  leaveButton: { alignSelf: "center", paddingVertical: 2 },
  endText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: "uppercase",
  },
});
