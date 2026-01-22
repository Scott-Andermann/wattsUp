import React, { useState, useMemo } from "react";
import {
  StyleSheet,
  View,
  ScrollView,
  Pressable,
  TextInput,
} from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useThemeColor } from "@/hooks/useThemeColor";
import { useQuery } from "@tanstack/react-query";
import { getUserProfile } from "@/services/firestore";

interface RideInterval {
  id: string;
  duration: number; // in seconds
  powerValue: number;
  powerType: "watts" | "percent";
  targetRpm?: number;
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
    const mins = parseInt(parts[0]) || 0;
    const secs = parseInt(parts[1]) || 0;
    return mins * 60 + secs;
  }
  const val = parseInt(text) || 0;
  // If user just types "5", assume 5 minutes if it's small, otherwise seconds?
  // Let's just assume seconds if no colon.
  return val;
};

const BuildScreen = () => {
  const insets = useSafeAreaInsets();
  const tintColor = useThemeColor({}, "tint");
  const borderColor = useThemeColor({ light: "#eee", dark: "#333" }, "icon");
  const textColor = useThemeColor({}, "text");

  const [intervals, setIntervals] = useState<RideInterval[]>([]);
  
  const { data: profile } = useQuery({
    queryKey: ["userProfile"],
    queryFn: getUserProfile,
  });

  const ftp = profile?.ftp || 200;

  const addInterval = () => {
    const newInterval: RideInterval = {
      id: Math.random().toString(36).substring(7),
      duration: 300, // 5 minutes default
      powerValue: 150,
      powerType: "watts",
      targetRpm: undefined,
    };
    setIntervals([...intervals, newInterval]);
  };

  const deleteInterval = (id: string) => {
    setIntervals(intervals.filter((i) => i.id !== id));
  };

  const duplicateInterval = (id: string) => {
    const index = intervals.findIndex((i) => i.id === id);
    if (index === -1) return;
    const original = intervals[index];
    const duplicate: RideInterval = {
      ...original,
      id: Math.random().toString(36).substring(7),
    };
    const newIntervals = [...intervals];
    newIntervals.splice(index + 1, 0, duplicate);
    setIntervals(newIntervals);
  };

  const moveInterval = (id: string, direction: "up" | "down") => {
    const index = intervals.findIndex((i) => i.id === id);
    if (index === -1) return;
    if (direction === "up" && index === 0) return;
    if (direction === "down" && index === intervals.length - 1) return;

    const newIntervals = [...intervals];
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    [newIntervals[index], newIntervals[targetIndex]] = [
      newIntervals[targetIndex],
      newIntervals[index],
    ];
    setIntervals(newIntervals);
  };

  const updateInterval = (id: string, updates: Partial<RideInterval>) => {
    setIntervals(
      intervals.map((i) => (i.id === id ? { ...i, ...updates } : i))
    );
  };

  const summary = useMemo(() => {
    const totalTime = intervals.reduce((acc, i) => acc + i.duration, 0);
    let totalWork = 0;
    intervals.forEach((i) => {
      const watts =
        i.powerType === "watts" ? i.powerValue : (i.powerValue / 100) * ftp;
      totalWork += watts * i.duration;
    });
    const avgPower = totalTime > 0 ? Math.round(totalWork / totalTime) : 0;
    return { totalTime, avgPower };
  }, [intervals, ftp]);

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <ThemedText type="title">Build a Ride</ThemedText>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {intervals.length === 0 ? (
          <View style={styles.emptyState}>
            <ThemedText style={styles.emptyText}>No intervals yet. Add one to get started!</ThemedText>
          </View>
        ) : (
          intervals.map((interval, index) => (
            <View key={interval.id} style={styles.intervalItem}>
              <View style={styles.intervalMainRow}>
                <View style={styles.reorderButtons}>
                  <Pressable 
                    onPress={() => moveInterval(interval.id, "up")}
                    disabled={index === 0}
                    style={({ pressed }) => ({ opacity: index === 0 ? 0.2 : (pressed ? 0.6 : 1) })}
                  >
                    <Ionicons name="arrow-up" size={20} color={textColor} />
                  </Pressable>
                  <Pressable 
                    onPress={() => moveInterval(interval.id, "down")}
                    disabled={index === intervals.length - 1}
                    style={({ pressed }) => ({ opacity: index === intervals.length - 1 ? 0.2 : (pressed ? 0.6 : 1) })}
                  >
                    <Ionicons name="arrow-down" size={20} color={textColor} />
                  </Pressable>
                </View>

                <View style={styles.intervalValues}>
                  <View style={styles.valueGroup}>
                    <TextInput
                      style={[styles.valueInput, { color: textColor }]}
                      value={formatTime(interval.duration)}
                      onChangeText={(text) => {
                         const secs = parseTime(text);
                         updateInterval(interval.id, { duration: secs });
                      }}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>

                  <View style={styles.valueGroup}>
                    <View style={styles.powerInputRow}>
                      <TextInput
                        style={[styles.valueInput, { color: textColor }]}
                        value={interval.powerValue.toString()}
                        onChangeText={(text) => updateInterval(interval.id, { powerValue: parseInt(text) || 0 })}
                        keyboardType="numeric"
                      />
                      <Pressable 
                        onPress={() => updateInterval(interval.id, { 
                          powerType: interval.powerType === "watts" ? "percent" : "watts" 
                        })}
                      >
                        <ThemedText style={[styles.powerTypeToggle, { color: tintColor }]}>
                          {interval.powerType === "watts" ? "W" : "%"}
                        </ThemedText>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.valueGroup}>
                    <TextInput
                      style={[styles.valueInput, { color: textColor }]}
                      value={interval.targetRpm?.toString() || "--"}
                      placeholder="--"
                      placeholderTextColor="#999"
                      onChangeText={(text) => updateInterval(interval.id, { targetRpm: text === "" ? undefined : (parseInt(text) || undefined) })}
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                <View style={styles.actionButtons}>
                  <Pressable 
                    onPress={() => duplicateInterval(interval.id)}
                    style={[styles.actionButton, { borderColor }]}
                  >
                    <ThemedText style={styles.actionButtonText}>C</ThemedText>
                  </Pressable>
                  <Pressable 
                    onPress={() => deleteInterval(interval.id)}
                    style={[styles.actionButton, { borderColor }]}
                  >
                    <ThemedText style={styles.actionButtonText}>-</ThemedText>
                  </Pressable>
                </View>
              </View>

              <View style={styles.labelRow}>
                <View style={styles.reorderPlaceholder} />
                <View style={styles.labelsContainer}>
                   <View style={[styles.labelButton, { borderColor }]}>
                     <ThemedText style={styles.labelText}>Time</ThemedText>
                   </View>
                   <View style={[styles.labelButton, { borderColor }]}>
                     <ThemedText style={styles.labelText}>Power</ThemedText>
                   </View>
                   <View style={[styles.labelButton, { borderColor }]}>
                     <ThemedText style={styles.labelText}>RPM</ThemedText>
                   </View>
                </View>
                <View style={styles.actionsPlaceholder} />
              </View>
            </View>
          ))
        )}
        
        <Pressable 
          style={[styles.addButton, { borderColor: textColor }]} 
          onPress={addInterval}
        >
          <ThemedText type="subtitle" style={styles.addButtonText}>Add Interval</ThemedText>
        </Pressable>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.summaryItem}>
          <ThemedText style={styles.summaryLabel}>Total</ThemedText>
          <ThemedText type="subtitle">{formatTime(summary.totalTime)}</ThemedText>
        </View>
        <View style={styles.summaryItem}>
          <ThemedText style={styles.summaryLabel}>avg</ThemedText>
          <ThemedText type="subtitle">{summary.avgPower}W</ThemedText>
        </View>
      </View>
    </ThemedView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 24,
    paddingVertical: 16,
    alignItems: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingBottom: 40,
  },
  emptyState: {
    paddingVertical: 60,
    alignItems: "center",
  },
  emptyText: {
    opacity: 0.5,
    textAlign: "center",
  },
  intervalItem: {
    marginBottom: 24,
  },
  intervalMainRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  reorderButtons: {
    width: 30,
    alignItems: 'center',
  },
  intervalValues: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingHorizontal: 10,
  },
  valueGroup: {
    alignItems: "center",
    minWidth: 70,
  },
  valueInput: {
    fontSize: 20,
    fontWeight: "400",
    textAlign: "center",
    padding: 8,
  },
  powerInputRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  powerTypeToggle: {
    fontSize: 16,
    fontWeight: "400",
    marginLeft: 2,
  },
  actionButtons: {
    flexDirection: "row",
    gap: 4,
  },
  actionButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
  },
  actionButtonText: {
    fontSize: 18,
    fontWeight: "400",
  },
  labelRow: {
    flexDirection: 'row',
    marginTop: 8,
  },
  reorderPlaceholder: {
    width: 30,
  },
  actionsPlaceholder: {
    width: 76, // 36*2 + 4
  },
  labelsContainer: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: 10,
  },
  labelButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 6,
    minWidth: 70,
    alignItems: 'center',
  },
  labelText: {
    fontSize: 14,
    fontWeight: '400',
  },
  addButton: {
    height: 60,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
    borderWidth: 1,
  },
  addButtonText: {
    fontSize: 18,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "flex-start",
    paddingHorizontal: 40,
    gap: 40,
  },
  summaryItem: {
    alignItems: "flex-start",
  },
  summaryLabel: {
    fontSize: 14,
    opacity: 0.6,
    marginBottom: 4,
  },
});

export default BuildScreen;