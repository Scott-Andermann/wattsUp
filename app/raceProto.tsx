import { useRouter } from "expo-router";
import React, { useMemo, useRef, useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { G, Text as SvgText } from "react-native-svg";

import {
  PLAYER_ID,
  RACE_LAPS,
  RIDER_IDS,
} from "@/components/race/prototype/cannedRace";
import {
  gapSeconds,
  INITIAL_AHEAD,
  updateAhead,
  type AheadState,
} from "@/components/race/prototype/gap";
import { RaceDevControls } from "@/components/race/prototype/RaceDevControls";
import { RaceDots } from "@/components/race/prototype/RaceDots";
import { RaceHud } from "@/components/race/prototype/RaceHud";
import { RaceMap } from "@/components/race/prototype/RaceMap";
import { useCannedRace } from "@/components/race/prototype/useCannedRace";
import { HUD, HUD_MONO } from "@/constants/hud";
import {
  fitTrack,
  projectPoint,
  pointAtDistance,
  screenPointTable,
  trackPolyline,
} from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";

const MAP_PADDING = 28;

/**
 * PROTOTYPE — throwaway. Answers issue #15: does a whole-lap plan view with
 * gliding dots read as a race?
 *
 * No physics, no trainer, no persistence. The riders are canned. Deliberately
 * no braking prompt — map decision 11 excludes one, and if the screen turns
 * out to need a caption to be playable that is evidence for issue #10.
 */
export default function RaceProtoScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width, height } = useWindowDimensions();

  const geometry = useMemo(() => trackPolyline(THE_BLOCK), []);

  const mapWidth = width;
  const mapHeight = height - insets.top - insets.bottom - 150;
  const viewport = useMemo(
    () => fitTrack(geometry.bounds, mapWidth, mapHeight, MAP_PADDING),
    [geometry, mapWidth, mapHeight],
  );
  const table = useMemo(
    () => screenPointTable(geometry, viewport),
    [geometry, viewport],
  );

  const race = useCannedRace(geometry);
  const [exaggeration, setExaggeration] = useState(1);

  const player = race.samples.find((s) => s.id === PLAYER_ID)!;

  // Threaded tick to tick, so the gap figure and the rider it names both hold
  // still. A ref rather than state: it changes on every tick and nothing
  // renders off it except the label below.
  const aheadRef = useRef<AheadState>(INITIAL_AHEAD);
  const lastTRef = useRef(0);
  const dt = Math.max(race.tSec - lastTRef.current, 0.001);
  lastTRef.current = race.tSec;
  aheadRef.current = updateAhead(aheadRef.current, race.samples, PLAYER_ID, dt);
  const ahead = aheadRef.current;

  const lap = Math.min(
    RACE_LAPS,
    Math.floor(player.distanceM / geometry.lapDistanceM) + 1,
  );
  const position =
    [...race.samples]
      .sort((a, b) => b.distanceM - a.distanceM)
      .findIndex((s) => s.id === PLAYER_ID) + 1;

  // The gap is drawn inside the SVG so it travels with the dot. Whether that
  // stays readable as it crosses the line is one of the things to find out.
  const gapAnchor = projectPoint(
    pointAtDistance(geometry, player.distanceM),
    viewport,
  );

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
            samples={race.samples}
            table={table}
            lapDistanceM={geometry.lapDistanceM}
            exaggeration={exaggeration}
            tickAtMs={race.tickAtMs}
            snapToken={race.snapToken}
          />
          {ahead.riderId && (
            <G>
              <SvgText
                x={gapAnchor.x}
                y={gapAnchor.y - 14}
                fill={HUD.text}
                fontFamily={HUD_MONO}
                fontSize={11}
                textAnchor="middle"
              >
                {`+${gapSeconds(ahead.gapM, player.speedMps).toFixed(1)}s`}
              </SvgText>
            </G>
          )}
        </RaceMap>

        <View style={styles.hud} pointerEvents="box-none">
          <RaceHud
            lap={lap}
            laps={RACE_LAPS}
            position={position}
            fieldSize={RIDER_IDS.length}
            watts={player.watts}
            speedKph={player.speedMps * 3.6}
            gradePct={player.gradePct}
            shelter={player.shelter}
          />
        </View>
      </View>

      <View style={[styles.controls, { paddingBottom: insets.bottom + 8 }]}>
        <RaceDevControls
          running={race.running}
          exaggeration={exaggeration}
          onToggleRunning={race.toggleRunning}
          onLateTick={race.injectLateTick}
          onDroppedTick={race.injectDroppedTick}
          onJump={race.injectJump}
          onExaggeration={setExaggeration}
        />
        <Text style={styles.exit} onPress={() => router.back()}>
          leave
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg },
  map: { position: "relative" },
  hud: { ...StyleSheet.absoluteFillObject, paddingHorizontal: 20, paddingTop: 8 },
  controls: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  exit: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.muted,
    letterSpacing: 2,
  },
});
