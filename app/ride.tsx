import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RideTrainerChrome } from "@/components/devices/RideTrainerChrome";
import GaugeComponent from "@/components/GaugeComponent";
import RideChart from "@/components/RideChart";
import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { useTrainer } from "@/hooks/useTrainer";

const RideScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const trainer = useTrainer();
  const {
    status,
    lastTick,
    ergEnabled,
    targetWatts: ergTarget,
    autoConnect,
    reconnect,
    releaseErg,
  } = trainer;
  const reconnectAttempted = useRef(false);

  const [time, setTime] = useState(0);
  const [intervalTime, setIntervalTime] = useState(0);

  const watts = lastTick?.watts ?? 0;
  const targetWatts = ergEnabled ? ergTarget : 250;
  const hr = 142;
  const maxHr = 180;

  useEffect(() => {
    autoConnect();
    return () => {
      releaseErg();
    };
  }, [autoConnect, releaseErg]);

  useEffect(() => {
    if (status === "disconnected" && !reconnectAttempted.current) {
      reconnectAttempted.current = true;
      reconnect();
    }
    if (status === "connected") {
      reconnectAttempted.current = false;
    }
  }, [status, reconnect]);

  useEffect(() => {
    const timer = setInterval(() => {
      setTime((prev) => prev + 1);
      setIntervalTime((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const chartData = Array.from({ length: 20 }, (_, i) => ({
    x: i,
    y: Math.random() * 100 + 150,
  }));

  const gaugeTotal = Math.max(targetWatts * 1.5, watts * 1.2, 100);

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="chevron-back" size={28} color="#fff" />
        </Pressable>
      </View>

      <RideTrainerChrome trainer={trainer} />

      <View style={styles.gaugesContainer}>
        <View style={styles.gaugeWrapper}>
          <GaugeComponent
            value={watts}
            total={gaugeTotal}
            label="Watts"
            subLabel={ergEnabled ? `/${targetWatts}` : undefined}
            side="left"
            color="#00FFA3"
          />
          <GaugeComponent
            value={hr}
            total={maxHr}
            label="HR"
            side="right"
            color="#FF3B30"
          />
        </View>
      </View>

      <View style={styles.statsContainer}>
        <View style={styles.statItem}>
          <ThemedText style={styles.statLabel}>Time</ThemedText>
          <ThemedText type="title" style={styles.statValue}>
            {formatTime(time)}
          </ThemedText>
          <ThemedText style={styles.statSubLabel}>/45:00</ThemedText>
        </View>
        <View style={styles.statItem}>
          <ThemedText style={styles.statLabel}>Interval</ThemedText>
          <ThemedText type="title" style={styles.statValue}>
            {formatTime(intervalTime)}
          </ThemedText>
          <ThemedText style={styles.statSubLabel}>/15:00</ThemedText>
        </View>
        {lastTick?.cadence != null ? (
          <View style={styles.statItem}>
            <ThemedText style={styles.statLabel}>RPM</ThemedText>
            <ThemedText type="title" style={styles.statValue}>
              {Math.round(lastTick.cadence)}
            </ThemedText>
          </View>
        ) : null}
      </View>

      <View style={styles.chartContainer}>
        <RideChart
          data={chartData}
          lineColor="#00FFA3"
          areaColor="#00FFA3"
          height={220}
        />
      </View>
    </ThemedView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 24,
  },
  header: {
    height: 60,
    justifyContent: "center",
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: "center",
  },
  gaugesContainer: {
    alignItems: "center",
    marginVertical: 20,
  },
  gaugeWrapper: {
    flexDirection: "row",
    justifyContent: "center",
    width: "100%",
  },
  statsContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginVertical: 30,
  },
  statItem: {
    alignItems: "center",
    flex: 1,
  },
  statLabel: {
    fontSize: 14,
    color: "#888",
    textTransform: "uppercase",
    marginBottom: 4,
  },
  statValue: {
    fontSize: 36,
    fontWeight: "bold",
  },
  statSubLabel: {
    fontSize: 14,
    color: "#666",
  },
  chartContainer: {
    flex: 1,
    marginTop: 20,
    marginBottom: 40,
    justifyContent: "flex-end",
  },
});

export default RideScreen;
