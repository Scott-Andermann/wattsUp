import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseMap } from "@/components/course/CourseMap";
import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { ConnectTrainerModal } from "@/components/devices/ConnectTrainerModal";
import { STRETCH_COLORS } from "@/constants/gradeColors";
import { HUD, HUD_MONO } from "@/constants/hud";
import { deriveCourseMetadata, formatKm } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { courseKeyStretches } from "@/courses/keyStretches";
import { USER_COURSES_QUERY_KEY, useCourse } from "@/hooks/useCourseLibrary";
import { useStartRideGate } from "@/hooks/useStartRideGate";
import { deleteUserCourse } from "@/services/courses";

const DELETE_FAILED = "Could not delete this course.";

const CourseDetailScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { modalVisible, requestRide, cancel } = useStartRideGate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { course, isLoading } = useCourse(id ?? "");

  if (isLoading) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <ActivityIndicator color={HUD.accent} />
      </View>
    );
  }

  if (!course) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <Text style={styles.missing}>That course is no longer available.</Text>
      </View>
    );
  }

  const meta = deriveCourseMetadata(course);
  const laps = course.laps && course.laps > 1 ? course.laps : null;

  // One lap's worth plus the finale: an eight-lap crit repeats the same road,
  // and eight copies of one climb is not a list anyone reads.
  const stretches = courseKeyStretches(course);
  const stretchRows = stretches.filter(
    (stretch) => stretch.lap === 0 || stretch.kind === "finale",
  );

  const remove = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteUserCourse(course.id);
      await queryClient.invalidateQueries({ queryKey: USER_COURSES_QUERY_KEY });
      router.back();
    } catch {
      setDeleteError(DELETE_FAILED);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: insets.bottom + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={18} color={HUD.muted} />
          </Pressable>
          <Text style={styles.kicker}>Course</Text>
        </View>

        <Text style={styles.title}>{course.name}</Text>
        <Text style={styles.stats}>
          {formatKm(meta.totalDistanceM)} · {Math.round(meta.elevationGainM)} m ·
          max {meta.maxGradePct.toFixed(1)}%
          {laps ? ` · ${laps} laps` : ""}
        </Text>
        <Text style={styles.blurb}>{course.description}</Text>

        {course.route ? (
          <CourseMap
            route={course.route}
            stretches={stretchRows}
            width={320}
            height={160}
          />
        ) : null}
        <CourseProfileChart segments={expandCourse(course)} width={320} height={120} />

        <Text style={styles.sectionLabel}>
          Key stretches{laps ? " · per lap" : ""}
        </Text>
        {stretchRows.map((stretch) => (
          <View key={`${stretch.id}-${stretch.lap}`} style={styles.segmentRow}>
            <View
              style={[
                styles.swatch,
                { backgroundColor: STRETCH_COLORS[stretch.kind] },
              ]}
            />
            <Text style={styles.segmentName}>{stretch.name}</Text>
            <Text style={styles.segmentStats}>
              {formatKm(stretch.distanceM)} · {stretch.gradePct.toFixed(1)}%
            </Text>
          </View>
        ))}

        <Text style={styles.note}>
          Courses run in simulation mode. ERG stays off — change gear and pace
          yourself over the terrain.
        </Text>

        <Pressable
          onPress={() => requestRide({ courseId: course.id }, "/courseRide")}
          accessibilityRole="button"
          accessibilityLabel="Start course"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>Start course</Text>
        </Pressable>

        {course.source === "user" ? (
          confirmingDelete ? (
            <>
              {deleteError ? (
                <Text style={styles.error}>{deleteError}</Text>
              ) : null}
              <View style={styles.confirmRow}>
                <Pressable
                  onPress={() => setConfirmingDelete(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Keep course"
                  style={styles.confirmButton}
                >
                  <Text style={styles.confirmText}>Keep</Text>
                </Pressable>
                <Pressable
                  onPress={remove}
                  disabled={deleting}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm delete course"
                  style={styles.confirmButton}
                >
                  <Text style={styles.destructiveText}>Delete</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <Pressable
              onPress={() => setConfirmingDelete(true)}
              accessibilityRole="button"
              accessibilityLabel="Delete course"
              style={styles.deleteButton}
            >
              <Text style={styles.destructiveText}>Delete course</Text>
            </Pressable>
          )
        ) : null}
      </ScrollView>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 18 },
  scroll: { gap: 12, paddingTop: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, height: 40 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, color: HUD.text },
  stats: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  blurb: { fontSize: 14, lineHeight: 21, color: HUD.muted },
  sectionLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 6,
  },
  segmentRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  segmentName: { flex: 1, fontSize: 14, color: HUD.text },
  segmentStats: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
  note: { fontSize: 12, lineHeight: 18, color: HUD.muted, marginTop: 8 },
  missing: { fontSize: 14, color: HUD.muted },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  primaryText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
  deleteButton: { height: 48, alignItems: "center", justifyContent: "center" },
  confirmRow: { flexDirection: "row", gap: 12 },
  confirmButton: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmText: { fontSize: 15, fontWeight: "600", color: HUD.text },
  destructiveText: { fontSize: 15, fontWeight: "600", color: HUD.over },
  error: { fontSize: 14, lineHeight: 21, color: HUD.text },
});

export default CourseDetailScreen;
