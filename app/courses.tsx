import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { deriveCourseMetadata, formatKm } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { useCourseLibrary } from "@/hooks/useCourseLibrary";

const CoursesScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const { courses, isLoading } = useCourseLibrary();

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={18} color={HUD.muted} />
        </Pressable>
        <Text style={styles.kicker}>Courses</Text>
        <View style={styles.headerSpacer} />
        <Pressable
          onPress={() => router.push("/course/import")}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Import a GPX course"
        >
          <Ionicons name="add" size={22} color={HUD.accent} />
        </Pressable>
      </View>

      {isLoading ? (
        <ActivityIndicator color={HUD.accent} />
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {courses.map((course) => {
            const meta = deriveCourseMetadata(course);

            return (
              <Pressable
                key={course.id}
                onPress={() =>
                  router.push({
                    pathname: "/course/[id]",
                    params: { id: course.id },
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={course.name}
                style={styles.card}
              >
                <Text style={styles.cardTitle}>{course.name}</Text>
                <Text style={styles.cardStats}>
                  {formatKm(meta.totalDistanceM)} ·{" "}
                  {Math.round(meta.elevationGainM)} m · max{" "}
                  {meta.maxGradePct.toFixed(1)}%
                </Text>
                <CourseProfileChart
                  segments={expandCourse(course)}
                  width={280}
                  height={64}
                />
                <Text style={styles.cardBlurb}>{course.description}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 18 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, height: 40 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  headerSpacer: { flex: 1 },
  scroll: { gap: 14, paddingTop: 8 },
  card: {
    backgroundColor: HUD.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    padding: 16,
    gap: 8,
  },
  cardTitle: { fontSize: 20, fontWeight: "700", color: HUD.text },
  cardStats: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  cardBlurb: { fontSize: 13, lineHeight: 19, color: HUD.muted },
});

export default CoursesScreen;
