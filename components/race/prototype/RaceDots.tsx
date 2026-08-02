import React, { useEffect, useRef } from "react";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Circle } from "react-native-svg";

import {
  PLAYER_ID,
  type RiderSample,
} from "@/components/race/prototype/cannedRace";
import { glide, NOMINAL_TICK_MS } from "@/components/race/prototype/glide";
import { HUD } from "@/constants/hud";
import { SCREEN_TABLE_STEP_M, type ScreenPoint } from "@/tracks/geometry";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const BOT_RADIUS = 5;
const PLAYER_RADIUS = 6.5;

function RiderDot({
  sample,
  table,
  lapDistanceM,
  playerDistance,
  exaggeration,
  tickAtMs,
  snapToken,
}: {
  sample: RiderSample;
  table: ScreenPoint[];
  lapDistanceM: number;
  playerDistance: SharedValue<number>;
  exaggeration: number;
  tickAtMs: number;
  snapToken: number;
}) {
  const distance = useSharedValue(sample.distanceM);
  const lastSnap = useRef(snapToken);
  const lastTickAt = useRef(tickAtMs);

  const isPlayer = sample.id === PLAYER_ID;

  useEffect(() => {
    // Returning from the background, or a deliberate jump: land, do not glide.
    // Reanimated does not run backgrounded, so animating the catch-up would
    // slide the dot across a third of a lap.
    if (snapToken !== lastSnap.current) {
      lastSnap.current = snapToken;
      lastTickAt.current = tickAtMs;
      cancelAnimation(distance);
      distance.value = sample.distanceM;
      if (isPlayer) {
        cancelAnimation(playerDistance);
        playerDistance.value = sample.distanceM;
      }
      return;
    }

    // A late tick has eaten part of its own glide. Spend what is left rather
    // than stalling and then lurching.
    const lagMs = Math.max(0, tickAtMs - lastTickAt.current - NOMINAL_TICK_MS);
    lastTickAt.current = tickAtMs;

    const { targetM, durationMs } = glide(
      sample.distanceM,
      sample.speedMps,
      lagMs,
    );

    // Race distance only increases. Refuse anything that would slide back.
    if (targetM <= distance.value) return;

    const config = { duration: durationMs, easing: Easing.linear };

    distance.value = withTiming(targetM, config);
    if (isPlayer) playerDistance.value = withTiming(targetM, config);
  }, [
    sample.distanceM,
    sample.speedMps,
    tickAtMs,
    snapToken,
    isPlayer,
    distance,
    playerDistance,
  ]);

  const animatedProps = useAnimatedProps(() => {
    "worklet";
    // Exaggeration stretches the field around the player, so a pack that is
    // 15 m long — under two dot diameters at whole-lap scale — can be pulled
    // apart to see whether the honest version was actually unreadable.
    const drawn =
      playerDistance.value + (distance.value - playerDistance.value) * exaggeration;

    let lapLocal = drawn % lapDistanceM;
    if (lapLocal < 0) lapLocal += lapDistanceM;

    const raw = lapLocal / SCREEN_TABLE_STEP_M;
    const i = Math.floor(raw) % table.length;
    const next = (i + 1) % table.length;
    const f = raw - Math.floor(raw);
    const a = table[i];
    const b = table[next];

    return {
      cx: a.x + (b.x - a.x) * f,
      cy: a.y + (b.y - a.y) * f,
    };
  }, [exaggeration, lapDistanceM, table]);

  const fill =
    sample.state === "attacking"
      ? HUD.accentBright
      : isPlayer
        ? HUD.accent
        : HUD.muted;

  return (
    <>
      {sample.state === "attacking" && (
        <AnimatedCircle
          animatedProps={animatedProps}
          r={isPlayer ? PLAYER_RADIUS + 6 : BOT_RADIUS + 6}
          fill="none"
          stroke={HUD.accentBright}
          strokeWidth={1.5}
          opacity={0.45}
        />
      )}
      <AnimatedCircle
        animatedProps={animatedProps}
        r={isPlayer ? PLAYER_RADIUS : BOT_RADIUS}
        fill={fill}
        stroke={isPlayer ? HUD.text : HUD.ink}
        strokeWidth={isPlayer ? 2 : 1.5}
        opacity={sample.state === "cracked" ? 0.45 : 1}
      />
    </>
  );
}

/**
 * Eight riders on one polyline at `distance mod lapDistanceM`. Laps wrap, so
 * there is no six-lap geometry to draw and no seam to cross.
 *
 * The player is drawn last so a pack never buries them.
 */
export function RaceDots({
  samples,
  table,
  lapDistanceM,
  exaggeration,
  tickAtMs,
  snapToken,
}: {
  samples: RiderSample[];
  table: ScreenPoint[];
  lapDistanceM: number;
  exaggeration: number;
  tickAtMs: number;
  snapToken: number;
}) {
  const playerDistance = useSharedValue(0);
  const ordered = [
    ...samples.filter((s) => s.id !== PLAYER_ID),
    ...samples.filter((s) => s.id === PLAYER_ID),
  ];

  return (
    <>
      {ordered.map((sample) => (
        <RiderDot
          key={sample.id}
          sample={sample}
          table={table}
          lapDistanceM={lapDistanceM}
          playerDistance={playerDistance}
          exaggeration={exaggeration}
          tickAtMs={tickAtMs}
          snapToken={snapToken}
        />
      ))}
    </>
  );
}
