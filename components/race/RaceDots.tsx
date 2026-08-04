import React, { useEffect, useRef } from "react";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Circle } from "react-native-svg";

import { glide, NOMINAL_TICK_MS } from "@/components/race/glide";
import { HUD } from "@/constants/hud";
import { SCREEN_TABLE_STEP_M, type ScreenPoint } from "@/tracks/geometry";
import type { RaceRider } from "@/utilities/types";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const BOT_RADIUS = 5;
const PLAYER_RADIUS = 6.5;

function RiderDot({
  rider,
  table,
  lapDistanceM,
  tickAtMs,
  snapToken,
}: {
  rider: RaceRider;
  table: ScreenPoint[];
  lapDistanceM: number;
  tickAtMs: number;
  snapToken: number;
}) {
  const distance = useSharedValue(rider.distanceM);
  const lastSnap = useRef(snapToken);
  const lastTickAt = useRef(tickAtMs);

  const isPlayer = rider.isPlayer;

  useEffect(() => {
    // Returning from the background, or a deliberate jump: land, do not glide.
    // Reanimated does not run backgrounded, so animating the catch-up would
    // slide the dot across a third of a lap.
    if (snapToken !== lastSnap.current) {
      lastSnap.current = snapToken;
      lastTickAt.current = tickAtMs;
      cancelAnimation(distance);
      distance.value = rider.distanceM;
      return;
    }

    // A late tick has eaten part of its own glide. Spend what is left rather
    // than stalling and then lurching.
    const lagMs = Math.max(0, tickAtMs - lastTickAt.current - NOMINAL_TICK_MS);
    lastTickAt.current = tickAtMs;

    const { targetM, durationMs } = glide(
      rider.distanceM,
      rider.speedMps,
      lagMs,
    );

    // Race distance only increases. Refuse anything that would slide back.
    if (targetM <= distance.value) return;

    distance.value = withTiming(targetM, {
      duration: durationMs,
      easing: Easing.linear,
    });
  }, [rider.distanceM, rider.speedMps, tickAtMs, snapToken, distance]);

  const animatedProps = useAnimatedProps(() => {
    "worklet";
    let lapLocal = distance.value % lapDistanceM;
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
  }, [lapDistanceM, table]);

  const fill = rider.attacking
    ? HUD.accentBright
    : isPlayer
      ? HUD.accent
      : HUD.muted;

  return (
    <>
      {rider.attacking && (
        <AnimatedCircle
          testID={`race-halo-${rider.riderId}`}
          animatedProps={animatedProps}
          r={isPlayer ? PLAYER_RADIUS + 6 : BOT_RADIUS + 6}
          fill="none"
          stroke={HUD.accentBright}
          strokeWidth={1.5}
          opacity={0.45}
        />
      )}
      <AnimatedCircle
        testID={`race-dot-${rider.riderId}`}
        animatedProps={animatedProps}
        r={isPlayer ? PLAYER_RADIUS : BOT_RADIUS}
        fill={fill}
        stroke={isPlayer ? HUD.text : HUD.ink}
        strokeWidth={isPlayer ? 2 : 1.5}
        opacity={rider.cracked ? 0.45 : 1}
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
  riders,
  table,
  lapDistanceM,
  tickAtMs,
  snapToken,
}: {
  riders: RaceRider[];
  table: ScreenPoint[];
  lapDistanceM: number;
  tickAtMs: number;
  snapToken: number;
}) {
  const ordered = [
    ...riders.filter((r) => !r.isPlayer),
    ...riders.filter((r) => r.isPlayer),
  ];

  return (
    <>
      {ordered.map((rider) => (
        <RiderDot
          key={rider.riderId}
          rider={rider}
          table={table}
          lapDistanceM={lapDistanceM}
          tickAtMs={tickAtMs}
          snapToken={snapToken}
        />
      ))}
    </>
  );
}
