import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseMap, FOLLOW_RADIUS_M } from "@/components/course/CourseMap";
import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { CourseStatTiles } from "@/components/course/CourseStatTiles";
import { CourseSummary } from "@/components/course/CourseSummary";
import {
  nextTerrainView,
  resolveTerrainView,
} from "@/components/course/terrainCycle";
import {
  GRADE_COMPACT_FONT_SIZE,
  HUD_HORIZONTAL_PADDING_PX,
  isTerrainExpanded,
  terrainLayout,
} from "@/components/course/terrainLayout";
import { MockTrainerOverlay } from "@/components/devices/MockTrainerOverlay";
import { ConfirmExit } from "@/components/ride/ConfirmExit";
import { HudCard } from "@/components/ride/HudCard";
import { MetricTiles } from "@/components/ride/MetricTiles";
import { PowerRing } from "@/components/ride/PowerRing";
import { RecordingGapBanner } from "@/components/ride/RecordingGapBanner";
import { TrainerStatus } from "@/components/ride/TrainerStatus";
import { HUD, HUD_MONO } from "@/constants/hud";
import { formatKm as km } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { useCourse } from "@/hooks/useCourseLibrary";
import { useCourseSession } from "@/hooks/useCourseSession";
import { useFreshTick } from "@/hooks/useFreshTick";
import { useRideBackgroundGapNotice } from "@/hooks/useRideBackgroundGapNotice";
import { useRideKeepAwake } from "@/hooks/useRideKeepAwake";
import { useTrainer } from "@/hooks/useTrainer";
import {
  getCourseTerrainView,
  saveCourseTerrainView,
} from "@/services/storage";
import type { Course, CourseTerrainView } from "@/utilities/types";

/**
 * One duration and curve for every part of the terrain transition, so the box,
 * the grade and the lookahead cannot drift apart mid-flight.
 */
const TERRAIN_TRANSITION = {
  duration: 260,
  easing: Easing.out(Easing.cubic),
} as const;

/**
 * A ride over terrain. Same clock, same effort budget and same chrome as the
 * free-ride HUD, with the course in place of the plan: the profile replaces
 * the interval badge, gradient replaces the target, and distance replaces the
 * interval countdown.
 *
 * ERG is excluded structurally rather than by a flag — this screen releases it
 * on the way in and renders no ERG control, so there is no path to it.
 */
const CourseRideScreen = () => {
  const insets = useSafeAreaInsets();
  const { courseId } = useLocalSearchParams<{ courseId: string }>();

  const { course, isLoading } = useCourse(courseId ?? "");

  // The HUD proper is a separate component so it can call `useCourseSession`
  // unconditionally with a course that is known to exist. Hooks cannot be
  // called conditionally, and `useCourseSession` expands the course on mount,
  // so the guard has to sit above the hook rather than beside it.
  if (!course) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        {isLoading ? (
          <ActivityIndicator color={HUD.accent} />
        ) : (
          <Text style={styles.error}>That course is no longer available.</Text>
        )}
      </View>
    );
  }

  return <CourseRideHud course={course} />;
};

const CourseRideHud = ({ course }: { course: Course }) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const {
    supported,
    status,
    connectedDevice,
    errorMessage,
    lastTick,
    simError,
    autoConnect,
    reconnect,
    releaseErg,
    setSimGrade,
    releaseSim,
  } = useTrainer();

  const onSimGrade = useCallback(
    (gradePct: number) => {
      void setSimGrade(gradePct);
    },
    [setSimGrade],
  );

  const session = useCourseSession(lastTick, course, { onSimGrade });

  const connected = status === "connected";
  const reconnectAttempted = useRef(false);

  useEffect(() => {
    autoConnect();
    // A target left holding from an earlier workout ride would keep the trainer
    // locked in ERG, which is exactly what a course must not be.
    releaseErg();
    return () => {
      releaseSim();
    };
  }, [autoConnect, releaseErg, releaseSim]);

  useEffect(() => {
    if (status === "disconnected" && !reconnectAttempted.current) {
      reconnectAttempted.current = true;
      reconnect();
    }
    if (status === "connected") {
      reconnectAttempted.current = false;
    }
  }, [status, reconnect]);

  const { watts, cadence, speedKph } = useFreshTick(lastTick);

  useRideKeepAwake(!session.ended && !session.paused);
  const { visible: gapNoticeVisible, dismiss: dismissGapNotice } =
    useRideBackgroundGapNotice(!session.ended);

  const [exitPromptOpen, setExitPromptOpen] = useState(false);

  const [terrainView, setTerrainView] = useState<CourseTerrainView>("profile");

  const hasRoute = (course.route?.length ?? 0) > 1;

  useEffect(() => {
    let cancelled = false;
    getCourseTerrainView().then((stored) => {
      if (cancelled) return;
      setTerrainView(
        resolveTerrainView(
          stored,
          hasRoute,
          session.totalDistanceM,
          FOLLOW_RADIUS_M,
        ),
      );
    });
    return () => {
      cancelled = true;
    };
    // Read once on mount: the course cannot change under a running ride.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The write stays out of the updater, which React may run more than once.
  const cycleTerrainView = useCallback(() => {
    const next = nextTerrainView(
      terrainView,
      hasRoute,
      session.totalDistanceM,
      FOLLOW_RADIUS_M,
    );
    setTerrainView(next);
    void saveCourseTerrainView(next);
  }, [terrainView, hasRoute, session.totalDistanceM]);

  // A GPS line is a shape and needs room, so a map view is given a third of the
  // screen and the readouts around it give way: the grade shrinks and the
  // lookahead goes. Both ends of the transition come from one rule, and every
  // moving part is driven off it.
  const screen = useWindowDimensions();
  const layout = terrainLayout(
    isTerrainExpanded(terrainView),
    screen.height,
    screen.width - HUD_HORIZONTAL_PADDING_PX,
  );

  // The SVG holds the size it is heading for while the box animates around it,
  // so the map is centre-cropped and un-crops as the box opens. Re-fitting the
  // route to a new frame every frame is the one cost `CourseMap` is written to
  // avoid — this way a tap costs exactly one re-projection.
  const terrainStyle = useAnimatedStyle(() => ({
    width: withTiming(layout.width, TERRAIN_TRANSITION),
    height: withTiming(layout.height, TERRAIN_TRANSITION),
  }));

  const gradeStyle = useAnimatedStyle(() => ({
    fontSize: withTiming(layout.gradeFontSize, TERRAIN_TRANSITION),
  }));

  const deviceLabel = !supported
    ? "bluetooth unavailable"
    : (connectedDevice?.name ?? (connected ? "trainer" : status));

  if (session.ended) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <HudCard>
          <CourseSummary session={session} onDone={() => router.back()} />
        </HudCard>
      </View>
    );
  }

  const next = session.lookahead;

  const terrain = (
    <Animated.View style={[styles.terrain, terrainStyle]}>
      {terrainView !== "profile" && course.route ? (
        <CourseMap
          route={course.route}
          distanceM={session.distanceM}
          followRadiusM={terrainView === "follow" ? FOLLOW_RADIUS_M : undefined}
          stretches={session.stretches}
          width={layout.width}
          height={layout.height}
        />
      ) : (
        <CourseProfileChart
          segments={expandCourse(course)}
          distanceM={session.distanceM}
          width={layout.width}
          height={layout.height}
        />
      )}
    </Animated.View>
  );

  const terrainElement = hasRoute ? (
    <Pressable
      onPress={cycleTerrainView}
      accessibilityRole="button"
      accessibilityLabel="Change terrain view"
    >
      {terrain}
    </Pressable>
  ) : (
    terrain
  );

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <HudCard>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: insets.bottom + 20 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable
              onPress={() => {
                Alert.alert(
                  "Back",
                  "Are you sure you want to leave the ride? You will lose any progress you've made.",
                  [
                    { text: "Cancel", style: "cancel" },
                    { text: "Leave", onPress: () => router.back() },
                  ],
                );
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <Ionicons name="chevron-back" size={18} color={HUD.muted} />
            </Pressable>
            <View>
              <Text style={styles.brand}>wattsUp</Text>
              <TrainerStatus status={status} label={deviceLabel} />
            </View>
          </View>

          <Text style={styles.title}>{course.name}</Text>

          <MockTrainerOverlay />

          {gapNoticeVisible ? (
            <RecordingGapBanner onDismiss={dismissGapNotice} />
          ) : null}

          {simError ? (
            <Text testID="course-sim-error" style={styles.error}>
              Resistance is not being controlled: {simError}. Change gear and
              pace yourself.
            </Text>
          ) : null}

          {terrainElement}

          <Animated.Text
            testID="course-grade"
            style={[styles.grade, gradeStyle]}
          >
            {session.gradePct.toFixed(1)}%
          </Animated.Text>

          {next && layout.lookaheadVisible ? (
            <Animated.Text
              testID="course-lookahead"
              style={styles.lookahead}
              entering={FadeIn.duration(TERRAIN_TRANSITION.duration)}
              exiting={FadeOut.duration(TERRAIN_TRANSITION.duration)}
            >
              {next.stretch.name} — {km(next.stretch.distanceM)} at{" "}
              {next.stretch.gradePct.toFixed(1)}% in {km(next.distanceToM)}
            </Animated.Text>
          ) : null}

          <CourseStatTiles
            distanceM={session.distanceM}
            remainingM={session.remainingM}
            elevationGainM={session.elevationGainM}
            elapsedSec={session.elapsedSec}
            avgWatts={session.avgWatts}
            matchesBurned={session.matchesBurned}
          />

          <PowerRing
            watts={watts}
            scale={{ kind: "intensity", ftp: session.ftp }}
            live={connected}
          />

          <MetricTiles cadence={cadence} speedKph={speedKph} />

          {errorMessage && !connected ? (
            <Text style={styles.error}>{errorMessage}</Text>
          ) : null}

          <Pressable
            onPress={() =>
              session.paused ? session.resume() : session.pause()
            }
            accessibilityRole="button"
            accessibilityLabel={session.paused ? "Resume ride" : "Pause ride"}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryText}>
              {session.paused ? "Resume" : "Pause"}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setExitPromptOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="End ride"
            style={styles.endButton}
            hitSlop={8}
          >
            <Text style={styles.endText}>End ride</Text>
          </Pressable>
        </ScrollView>
      </HudCard>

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
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  scroll: { paddingHorizontal: 18, paddingTop: 16, gap: 14 },
  header: { flexDirection: "row", alignItems: "center", gap: 6 },
  brand: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    lineHeight: 15,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
  },
  // The box clips the terrain while it grows, so the drawing inside can already
  // be at its destination size; centred, so it un-crops from the middle out.
  terrain: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  grade: {
    fontFamily: HUD_MONO,
    fontSize: GRADE_COMPACT_FONT_SIZE,
    letterSpacing: -1,
    color: HUD.accent,
  },
  lookahead: {
    fontFamily: HUD_MONO,
    fontSize: 14,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  error: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.over },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
  endButton: { alignSelf: "center", paddingVertical: 4 },
  endText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: "uppercase",
  },
});

export default CourseRideScreen;
