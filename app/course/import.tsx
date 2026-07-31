import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { deriveCourseMetadata, formatKm } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { importGpx, type GpxImportResult } from "@/courses/gpx/import";
import { GpxParseError } from "@/courses/gpx/parse";
import { USER_COURSES_QUERY_KEY } from "@/hooks/useCourseLibrary";
import { saveUserCourse } from "@/services/courses";

const UNREADABLE = "Could not read this file.";
const SAVE_FAILED = "Could not save this course.";

const CourseImportScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState<GpxImportResult | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    setError(null);

    // GPX has no reliable MIME type across iOS and Android, so the picker is
    // opened wide and the parser is what rejects a file that is not a route.
    const picked = await DocumentPicker.getDocumentAsync({
      type: "*/*",
      copyToCacheDirectory: true,
    });
    if (picked.canceled) return;

    const asset = picked.assets[0];
    setBusy(true);
    try {
      // `File.text()` is declared `Promise<string>` on the installed SDK 55
      // types, but a patch bump could still change that — awaiting is
      // harmless either way, so keep it unconditional.
      const text = await new File(asset.uri).text();
      const result = importGpx(text, asset.name ?? "Imported course.gpx");
      setDraft(result);
      setName(result.course.name);
    } catch (caught) {
      setDraft(null);
      setError(caught instanceof GpxParseError ? caught.message : UNREADABLE);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;

    setBusy(true);
    setError(null);
    try {
      const id = await saveUserCourse({
        ...draft.course,
        name: name.trim() || draft.course.name,
      });
      await queryClient.invalidateQueries({ queryKey: USER_COURSES_QUERY_KEY });
      router.replace({ pathname: "/course/[id]", params: { id } });
    } catch {
      setError(SAVE_FAILED);
    } finally {
      setBusy(false);
    }
  };

  const meta = draft ? deriveCourseMetadata(draft.course) : null;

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
          <Text style={styles.kicker}>Import course</Text>
        </View>

        <Pressable
          onPress={pick}
          accessibilityRole="button"
          accessibilityLabel="Choose a GPX file"
          style={styles.pickButton}
        >
          <Text style={styles.pickText}>
            {draft ? "Choose another file" : "Choose a GPX file"}
          </Text>
        </Pressable>

        {busy ? <ActivityIndicator color={HUD.accent} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {draft && meta ? (
          <>
            <Text style={styles.fieldLabel}>Name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              accessibilityLabel="Course name"
              style={styles.input}
              placeholderTextColor={HUD.muted}
            />

            <Text style={styles.stats}>
              {formatKm(meta.totalDistanceM)} ·{" "}
              {Math.round(meta.elevationGainM)} m · max{" "}
              {meta.maxGradePct.toFixed(1)}%
            </Text>

            <CourseProfileChart
              segments={expandCourse(draft.course)}
              width={320}
              height={120}
            />

            {draft.notices.map((notice) => (
              <Text key={notice} style={styles.notice}>
                {notice}
              </Text>
            ))}

            <Text style={styles.sectionLabel}>
              {draft.course.segments.length} segments
            </Text>

            <Pressable
              onPress={save}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Save course"
              style={styles.primaryButton}
            >
              <Text style={styles.primaryText}>Save course</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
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
  pickButton: {
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  pickText: { fontSize: 16, fontWeight: "600", color: HUD.text },
  fieldLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 6,
  },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 14,
    fontSize: 16,
    color: HUD.text,
  },
  stats: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  notice: { fontSize: 12, lineHeight: 18, color: HUD.muted },
  sectionLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 6,
  },
  error: { fontSize: 14, lineHeight: 21, color: HUD.text },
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
});

export default CourseImportScreen;
