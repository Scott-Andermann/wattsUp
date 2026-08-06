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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseMap, FOLLOW_RADIUS_M } from "@/components/course/CourseMap";
import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { CourseStatTiles } from "@/components/course/CourseStatTiles";
import { CourseSummary } from "@/components/course/CourseSummary";
import { nextTerrainView } from "@/components/course/terrainCycle";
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

  // A stored view outlives the course it was chosen on, so it is validated
  // against this one rather than trusted.
  useEffect(() => {
    let cancelled = false;
    getCourseTerrainView().then((stored) => {
      if (cancelled || !stored || stored === "profile") return;
      if (!hasRoute) return;
      if (stored === "follow" && session.totalDistanceM <= FOLLOW_RADIUS_M * 2) {
        setTerrainView("route");
        return;
      }
      setTerrainView(stored);
    });
    return () => {
      cancelled = true;
    };
    // Read once on mount: the course cannot change under a running ride.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cycleTerrainView = useCallback(() => {
    setTerrainView((current) => {
      const next = nextTerrainView(
        current,
        hasRoute,
        session.totalDistanceM,
        FOLLOW_RADIUS_M,
      );
      void saveCourseTerrainView(next);
      return next;
    });
  }, [hasRoute, session.totalDistanceM]);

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

  const next = session.position?.next ?? null;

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

          {(() => {
            const terrain =
              terrainView !== "profile" && course.route ? (
                <CourseMap
                  route={course.route}
                  distanceM={session.distanceM}
                  followRadiusM={
                    terrainView === "follow" ? FOLLOW_RADIUS_M : undefined
                  }
                  width={300}
                  height={90}
                />
              ) : (
                <CourseProfileChart
                  segments={expandCourse(course)}
                  distanceM={session.distanceM}
                  width={300}
                  height={90}
                />
              );

            return hasRoute ? (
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
          })()}

          <Text testID="course-grade" style={styles.grade}>
            {session.gradePct.toFixed(1)}%
          </Text>

          {next ? (
            <Text testID="course-lookahead" style={styles.lookahead}>
              {next.segment.name} — {km(next.segment.distanceM)} at{" "}
              {next.segment.gradePct.toFixed(1)}% in {km(next.distanceToM)}
            </Text>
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
            onPress={() => (session.paused ? session.resume() : session.pause())}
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
  grade: {
    fontFamily: HUD_MONO,
    fontSize: 30,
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
