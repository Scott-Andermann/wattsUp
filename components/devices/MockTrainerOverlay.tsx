import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';
import { useMockTrainer } from '@/hooks/useMockTrainer';

const BIAS_STEPS = [-25, -5, 5, 25];

function stepLabel(step: number): string {
  return `Bias ${step > 0 ? 'up' : 'down'} ${Math.abs(step)} watts`;
}

/**
 * Dev-only controls for the simulated rider, rendered on the ride screens.
 * Bias drives out-of-zone states and the crack detector; Coast drives stalls;
 * Drop exercises the reconnect banner and the background-gap notice.
 */
export function MockTrainerOverlay() {
  const { enabled, biasWatts, coasting, setBiasWatts, setCoasting, drop } =
    useMockTrainer();
  const [expanded, setExpanded] = useState(false);

  if (!__DEV__ || !enabled) {
    return null;
  }

  return (
    <View style={styles.root}>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel="Simulated trainer controls"
        hitSlop={8}
        style={styles.pill}
      >
        <Text style={styles.pillText}>
          SIM{biasWatts !== 0 ? ` ${formatBias(biasWatts)}` : ''}
          {coasting ? ' COAST' : ''}
        </Text>
      </Pressable>

      {expanded ? (
        <View style={styles.controls}>
          <View style={styles.row}>
            {BIAS_STEPS.map((step) => (
              <Pressable
                key={step}
                onPress={() => setBiasWatts(biasWatts + step)}
                accessibilityRole="button"
                accessibilityLabel={stepLabel(step)}
                style={styles.step}
              >
                <Text style={styles.stepText}>
                  {step > 0 ? `+${step}` : `${step}`}
                </Text>
              </Pressable>
            ))}
            <Text style={styles.biasValue}>{formatBias(biasWatts)}</Text>
          </View>

          <View style={styles.row}>
            <Pressable
              onPress={() => setCoasting(!coasting)}
              accessibilityRole="button"
              accessibilityLabel="Coast"
              style={[styles.step, coasting && styles.stepOn]}
            >
              <Text style={styles.stepText}>COAST</Text>
            </Pressable>
            <Pressable
              onPress={() => drop()}
              accessibilityRole="button"
              accessibilityLabel="Drop connection"
              style={styles.step}
            >
              <Text style={styles.stepText}>DROP</Text>
            </Pressable>
            <Pressable
              onPress={() => setBiasWatts(0)}
              accessibilityRole="button"
              accessibilityLabel="Reset bias"
              style={styles.step}
            >
              <Text style={styles.stepText}>RESET</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function formatBias(watts: number): string {
  return `${watts > 0 ? '+' : ''}${watts} W`;
}

const styles = StyleSheet.create({
  root: {
    gap: 8,
    marginBottom: 8,
  },
  pill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.8,
    color: HUD.muted,
  },
  controls: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  step: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  stepOn: {
    borderColor: HUD.accent,
  },
  stepText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.4,
    color: HUD.text,
  },
  biasValue: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
});
