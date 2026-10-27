import { getAuth, signOut } from '@react-native-firebase/auth';
import { useRouter } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DevicesPanel } from '@/components/devices/DevicesPanel';
import { HudCard } from '@/components/ride/HudCard';
import { HUD, HUD_MONO } from '@/constants/hud';

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.page,
        {
          paddingTop: insets.top + 8,
          paddingBottom: Math.max(insets.bottom, 12) + 56,
        },
      ]}
    >
      <HudCard>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Text style={styles.kicker}>Settings</Text>
            <Text style={styles.title}>Your gear</Text>
          </View>

          <DevicesPanel />

          <Pressable
            onPress={() => router.push('/profile')}
            accessibilityRole="button"
            accessibilityLabel="Profile"
            style={({ pressed }) => [
              styles.profilePill,
              pressed && styles.profilePillPressed,
            ]}
          >
            <Text style={styles.profilePillText}>Profile</Text>
          </Pressable>

          {__DEV__ ? (
            <>
              <Pressable
                onPress={() => router.push('/dev/ftmsProbe')}
                accessibilityRole="button"
                accessibilityLabel="FTMS response probe"
                style={({ pressed }) => [
                  styles.profilePill,
                  pressed && styles.profilePillPressed,
                ]}
              >
                <Text style={styles.profilePillText}>FTMS response probe</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push('/dev/runSetup')}
                accessibilityRole="button"
                accessibilityLabel="Run harness"
                style={({ pressed }) => [
                  styles.profilePill,
                  pressed && styles.profilePillPressed,
                ]}
              >
                <Text style={styles.profilePillText}>Run harness</Text>
              </Pressable>
            </>
          ) : null}

          <Pressable
            onPress={() => {
              signOut(getAuth()).catch((err) =>
                Alert.alert('Error', err.message),
              );
            }}
            accessibilityRole="button"
            accessibilityLabel="Sign Out"
            style={styles.signOut}
            hitSlop={8}
          >
            <Text style={styles.signOutText}>Sign Out</Text>
          </Pressable>
        </ScrollView>
      </HudCard>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 12,
  },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 24,
    gap: 20,
  },
  header: {
    gap: 4,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  profilePill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  profilePillPressed: {
    borderColor: 'rgba(245,197,24,0.35)',
  },
  profilePillText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  signOut: {
    alignSelf: 'center',
    paddingVertical: 4,
  },
  signOutText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
});
