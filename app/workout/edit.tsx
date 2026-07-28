import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { formatDuration } from "@/components/WorkoutCard";
import { WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { getUserProfile } from "@/services/firestore";
import { currentUid, newWorkoutId, saveUserWorkout } from "@/services/workouts";
import { deriveMetadata } from "@/workouts/derive";
import { duplicateWorkout } from "@/workouts/duplicate";
import {
  addInterval,
  addIntervalToBlock,
  addRepeat,
  emptyWorkout,
  moveChild,
  moveSegment,
  removeInterval,
  removeSegment,
  updateInterval,
  updateRepeat,
} from "@/workouts/edit";
import { expandWorkout } from "@/workouts/expand";
import { resolveWorkout } from "@/workouts/resolve";
import { isGeneratedWorkout, type RideInterval, type Workout } from "@/workouts/types";
import { validateWorkout } from "@/workouts/validate";

/** `useLocalSearchParams` returns `string | string[] | undefined` for any param. */
function paramId(raw: string | string[] | undefined): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw;
}

const formatTime = (seconds: number) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
};

const parseTime = (text: string): number => {
  if (!text) return 0;
  const parts = text.split(":");
  if (parts.length === 2) {
    return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
  }
  return parseInt(text, 10) || 0;
};

export default function WorkoutEditScreen() {
  const { id: rawId, duplicateFrom: rawDuplicateFrom } = useLocalSearchParams<{
    id?: string;
    duplicateFrom?: string;
  }>();
  const id = paramId(rawId);
  const duplicateFrom = paramId(rawDuplicateFrom);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const { data: profile } = useQuery({ queryKey: ["userProfile"], queryFn: getUserProfile });
  const ftp = profile?.ftp || 200;

  const [workout, setWorkout] = useState<Workout>(() => emptyWorkout(newWorkoutId));
  console.log("🚀 ~ WorkoutEditScreen ~ workout:", workout.segments)
  const [dirty, setDirty] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  const sourceId = id ?? duplicateFrom;
  const hasSource = Boolean(sourceId);

  const { data: loaded, isPending: sourceIsPending } = useQuery({
    queryKey: ["workout", sourceId],
    queryFn: () => resolveWorkout(sourceId as string),
    enabled: hasSource,
  });

  useEffect(() => {
    // A generated workout (e.g. the FTP ramp) has no segments to edit and
    // must never be duplicated, edited, or saved — the not-found branch
    // below covers it for both `id` and `duplicateFrom`, so leave the
    // builder's state alone here.
    if (!loaded || isGeneratedWorkout(loaded)) return;
    setWorkout(duplicateFrom ? duplicateWorkout(loaded, currentUid(), newWorkoutId) : loaded);
  }, [loaded, duplicateFrom]);

  const intervals = useMemo(() => expandWorkout(workout), [workout]);
  const meta = useMemo(() => deriveMetadata(workout, ftp), [workout, ftp]);
  const validation = useMemo(() => validateWorkout(workout), [workout]);

  const apply = (next: Workout) => {
    setWorkout(next);
    setDirty(true);
  };

  const save = useMutation({
    mutationFn: () => saveUserWorkout(workout),
    onSuccess: (savedId) => {
      queryClient.invalidateQueries({ queryKey: ["userWorkouts"] });
      queryClient.invalidateQueries({ queryKey: ["workout", savedId] });
      setDirty(false);
      router.dismiss();
      router.replace({ pathname: "/workout/[id]", params: { id: savedId } });
    },
    onError: () =>
      Alert.alert("Could not save", "Your changes are still here. Check your connection."),
  });

  const goBack = () => {
    if (!dirty) return router.back();
    Alert.alert("Discard changes?", "This workout has unsaved changes.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => router.back() },
    ]);
  };

  const errorFor = (segmentId: string) =>
    validation.errors.find((error) => error.path === segmentId)?.message;

  const backChevron = (
    <Pressable
      onPress={goBack}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel="Back"
      testID="back"
    >
      <Ionicons name="chevron-back" size={22} color={HUD.muted} />
    </Pressable>
  );

  if (hasSource && sourceIsPending) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <View style={styles.header}>{backChevron}</View>
        <View style={styles.centered}>
          <ActivityIndicator testID="workout-edit-spinner" color={HUD.accent} />
        </View>
      </View>
    );
  }

  if (hasSource && !sourceIsPending && (!loaded || isGeneratedWorkout(loaded))) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <View style={styles.header}>{backChevron}</View>
        <View style={styles.centered}>
          <Text style={styles.emptyText}>That workout no longer exists.</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        {backChevron}
        <TextInput
          testID="workout-name"
          style={styles.nameInput}
          value={workout.name}
          onChangeText={(name) => apply({ ...workout, name })}
          placeholder="Workout name"
          placeholderTextColor={HUD.muted}
        />
      </View>

      <View style={styles.chartWrap}>
        <WorkoutProfileChart intervals={intervals} ftp={ftp} height={100} width={320} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {workout.segments.map((segment, index) => {
          const canMoveUp = index > 0;
          const canMoveDown = index < workout.segments.length - 1;

          if (segment.kind === "interval") {
            return (
              <IntervalRow
                key={segment.id}
                interval={segment.interval}
                error={errorFor(segment.id)}
                canMoveUp={canMoveUp}
                canMoveDown={canMoveDown}
                onMove={(direction) => apply(moveSegment(workout, segment.id, direction))}
                onChange={(patch) => apply(updateInterval(workout, segment.interval.id, patch))}
                onDelete={() => apply(removeInterval(workout, segment.interval.id))}
              />
            );
          }

          const selected = selectedBlockId === segment.id;
          const blockSec = segment.children.reduce((acc, c) => acc + c.duration, 0);

          return (
            <View
              key={segment.id}
              testID={`repeat-block-${segment.id}`}
              style={[styles.block, selected && styles.blockSelected]}
            >
              <Pressable
                testID={`repeat-header-${segment.id}`}
                onPress={() => setSelectedBlockId(selected ? null : segment.id)}
                style={styles.blockHeader}
              >
                <View style={styles.reorder}>
                  <Pressable
                    onPress={() => apply(moveSegment(workout, segment.id, "up"))}
                    disabled={!canMoveUp}
                    style={{ opacity: canMoveUp ? 1 : 0.25 }}
                  >
                    <Ionicons name="arrow-up" size={18} color={HUD.muted} />
                  </Pressable>
                  <Pressable
                    onPress={() => apply(moveSegment(workout, segment.id, "down"))}
                    disabled={!canMoveDown}
                    style={{ opacity: canMoveDown ? 1 : 0.25 }}
                  >
                    <Ionicons name="arrow-down" size={18} color={HUD.muted} />
                  </Pressable>
                </View>

                <TextInput
                  testID={`reps-${segment.id}`}
                  style={styles.repsInput}
                  value={segment.reps.toString()}
                  onChangeText={(text) =>
                    apply(updateRepeat(workout, segment.id, { reps: parseInt(text, 10) || 0 }))
                  }
                  keyboardType="numeric"
                />
                <Text style={styles.blockSummary}>
                  {`× · ${formatDuration(blockSec * segment.reps)}`}
                </Text>

                <Pressable
                  onPress={() => {
                    apply(removeSegment(workout, segment.id));
                    if (selectedBlockId === segment.id) setSelectedBlockId(null);
                  }}
                  style={styles.deleteButton}
                  testID={`delete-block-${segment.id}`}
                >
                  <Ionicons name="trash-outline" size={16} color={HUD.over} />
                </Pressable>
              </Pressable>

              {errorFor(segment.id) ? (
                <Text style={styles.error}>{errorFor(segment.id)}</Text>
              ) : null}

              {selected
                ? segment.children.map((child, childIndex) => (
                    <IntervalRow
                      key={child.id}
                      interval={child}
                      error={errorFor(child.id)}
                      canMoveUp={childIndex > 0}
                      canMoveDown={childIndex < segment.children.length - 1}
                      onMove={(direction) => apply(moveChild(workout, segment.id, child.id, direction))}
                      onChange={(patch) => apply(updateInterval(workout, child.id, patch))}
                      onDelete={() => apply(removeInterval(workout, child.id))}
                    />
                  ))
                : null}
            </View>
          );
        })}

        <View style={styles.addRow}>
          <Pressable
            testID="add-interval"
            style={styles.addButton}
            onPress={() =>
              apply(
                selectedBlockId
                  ? addIntervalToBlock(workout, selectedBlockId, newWorkoutId)
                  : addInterval(workout, newWorkoutId)
              )
            }
          >
            <Ionicons name="add" size={18} color={HUD.accent} />
            <Text style={styles.addButtonText}>
              {selectedBlockId ? "Add to Repeat" : "Add Interval"}
            </Text>
          </Pressable>

          <Pressable
            testID="add-repeat"
            style={styles.addButton}
            onPress={() => {
              const next = addRepeat(workout, newWorkoutId);
              apply(next);
              setSelectedBlockId(next.segments[next.segments.length - 1].id);
            }}
          >
            <Ionicons name="repeat" size={18} color={HUD.accent} />
            <Text style={styles.addButtonText}>Add Repeat</Text>
          </Pressable>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.summary}>
          <Summary label="Total" value={formatDuration(meta.totalDurationSec)} />
          <Summary label="IF" value={meta.intensityFactor.toFixed(2)} />
          <Summary label="TSS" value={String(Math.round(meta.tss))} />
        </View>

        <Pressable
          testID="save-workout"
          disabled={!validation.ok || save.isPending}
          onPress={() => save.mutate()}
          style={[styles.saveButton, { opacity: validation.ok ? 1 : 0.4 }]}
        >
          <Text style={styles.saveButtonText}>Save</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

interface RowProps {
  interval: RideInterval;
  error?: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: "up" | "down") => void;
  onChange: (patch: Partial<RideInterval>) => void;
  onDelete: () => void;
}

function IntervalRow({
  interval,
  error,
  canMoveUp,
  canMoveDown,
  onMove,
  onChange,
  onDelete,
}: RowProps) {
  return (
    <View style={styles.row} testID={`interval-row-${interval.id}`}>
      <View style={styles.rowMain}>
        <View style={styles.reorder}>
          <Pressable
            testID={`move-up-${interval.id}`}
            onPress={() => onMove("up")}
            disabled={!canMoveUp}
            style={{ opacity: canMoveUp ? 1 : 0.25 }}
          >
            <Ionicons name="arrow-up" size={18} color={HUD.muted} />
          </Pressable>
          <Pressable
            testID={`move-down-${interval.id}`}
            onPress={() => onMove("down")}
            disabled={!canMoveDown}
            style={{ opacity: canMoveDown ? 1 : 0.25 }}
          >
            <Ionicons name="arrow-down" size={18} color={HUD.muted} />
          </Pressable>
        </View>

        <View style={styles.values}>
          <TextInput
            testID={`duration-${interval.id}`}
            style={styles.valueInput}
            value={formatTime(interval.duration)}
            onChangeText={(text) => onChange({ duration: parseTime(text) })}
            keyboardType="numbers-and-punctuation"
          />

          <View style={styles.powerRow}>
            <TextInput
              testID={`power-${interval.id}`}
              style={styles.valueInput}
              value={interval.powerValue.toString()}
              onChangeText={(text) => onChange({ powerValue: parseInt(text, 10) || 0 })}
              keyboardType="numeric"
            />
            <Pressable
              onPress={() =>
                onChange({ powerType: interval.powerType === "watts" ? "percent" : "watts" })
              }
            >
              <Text style={styles.powerToggle}>
                {interval.powerType === "watts" ? "W" : "%"}
              </Text>
            </Pressable>
          </View>

          <Pressable
            testID={`ramp-toggle-${interval.id}`}
            onPress={() =>
              onChange({
                powerEndValue: interval.powerEndValue === undefined ? interval.powerValue : undefined,
              })
            }
          >
            <Text style={styles.powerToggle}>
              {interval.powerEndValue === undefined ? "→" : "×"}
            </Text>
          </Pressable>

          {interval.powerEndValue !== undefined ? (
            <TextInput
              testID={`power-end-${interval.id}`}
              style={styles.valueInput}
              value={interval.powerEndValue ? interval.powerEndValue.toString() : ""}
              onChangeText={(text) => onChange({ powerEndValue: parseInt(text, 10) || 0 })}
              keyboardType="numeric"
            />
          ) : null}

          <TextInput
            testID={`rpm-${interval.id}`}
            style={styles.valueInput}
            value={interval.targetRpm?.toString() ?? ""}
            placeholder="--"
            placeholderTextColor={HUD.muted}
            onChangeText={(text) =>
              onChange({ targetRpm: text === "" ? 0 : parseInt(text, 10) || 0 })
            }
            keyboardType="numeric"
          />
        </View>

        <Pressable onPress={onDelete} style={styles.deleteButton} testID={`delete-${interval.id}`}>
          <Ionicons name="trash-outline" size={16} color={HUD.over} />
        </Pressable>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    paddingHorizontal: 24,
  },
  emptyText: {
    color: HUD.text,
    textAlign: "center",
    fontSize: 15,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 24,
    paddingBottom: 12,
  },
  nameInput: {
    flex: 1,
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
    padding: 0,
  },
  chartWrap: {
    marginHorizontal: 24,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 16,
    padding: 12,
    alignItems: "center",
  },
  scroll: {
    flex: 1,
    marginTop: 16,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingBottom: 40,
    gap: 12,
  },
  row: {
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 14,
    padding: 12,
  },
  rowMain: {
    flexDirection: "row",
    alignItems: "center",
  },
  reorder: {
    width: 28,
    alignItems: "center",
    gap: 6,
  },
  values: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
  },
  valueInput: {
    fontFamily: HUD_MONO,
    fontSize: 15,
    color: HUD.text,
    textAlign: "center",
    padding: 6,
    minWidth: 56,
  },
  powerRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  powerToggle: {
    fontFamily: HUD_MONO,
    fontSize: 13,
    color: HUD.accent,
    marginLeft: 2,
  },
  deleteButton: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HUD.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  error: {
    marginTop: 8,
    fontSize: 12,
    color: HUD.over,
  },
  addRow: {
    flexDirection: "row",
    gap: 12,
  },
  addButton: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  addButtonText: {
    color: HUD.accent,
    fontSize: 15,
    fontWeight: "600",
  },
  block: {
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  blockSelected: {
    borderColor: HUD.accent,
  },
  blockHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  repsInput: {
    fontFamily: HUD_MONO,
    fontSize: 18,
    color: HUD.text,
    padding: 8,
    minWidth: 40,
    textAlign: "center",
    borderWidth: 1,
    borderColor: HUD.hairline,
    borderRadius: 8,
  },
  blockSummary: {
    flex: 1,
    fontFamily: HUD_MONO,
    fontSize: 13,
    color: HUD.muted,
  },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    gap: 12,
  },
  summary: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 16,
    padding: 16,
  },
  stat: {
    alignItems: "flex-start",
    gap: 4,
  },
  statLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  statValue: {
    fontSize: 16,
    fontWeight: "700",
    color: HUD.text,
  },
  saveButton: {
    height: 52,
    borderRadius: 14,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  saveButtonText: {
    color: HUD.ink,
    fontSize: 16,
    fontWeight: "700",
  },
});
