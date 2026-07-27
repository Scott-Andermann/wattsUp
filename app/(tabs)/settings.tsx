import { Pressable, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { getAuth, signOut } from '@react-native-firebase/auth';

import { DevicesPanel } from '@/components/devices/DevicesPanel';
import ParallaxScrollView from '@/components/ParallaxScrollView';
import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { IconSymbol } from '@/components/ui/IconSymbol';

export default function SettingsScreen() {
  const router = useRouter();

  return (
    <ParallaxScrollView
      headerBackgroundColor={{ light: '#D0D0D0', dark: '#353636' }}
      headerImage={
        <IconSymbol
          size={310}
          color="#808080"
          name="chevron.left.forwardslash.chevron.right"
          style={styles.headerImage}
        />
      }>
      <ThemedView style={styles.titleContainer}>
        <ThemedText type="title">Settings</ThemedText>
      </ThemedView>

      <Pressable
        style={[styles.profileButton, { backgroundColor: '#007AFF15' }]}
        onPress={() => router.push('/profile')}
      >
        <IconSymbol name="person.fill" size={24} color="#007AFF" />
        <ThemedText style={styles.profileButtonText}>Edit Profile</ThemedText>
        <IconSymbol name="chevron.right" size={20} color="#007AFF" />
      </Pressable>

      <DevicesPanel />

      <TouchableOpacity
        style={styles.logoutButton}
        onPress={() => {
          signOut(getAuth()).catch((err) =>
            Alert.alert('Error', err.message),
          );
        }}
      >
        <ThemedText style={styles.logoutText}>Sign Out</ThemedText>
      </TouchableOpacity>
    </ParallaxScrollView>
  );
}

const styles = StyleSheet.create({
  headerImage: {
    color: '#808080',
    bottom: -90,
    left: -35,
    position: 'absolute',
  },
  titleContainer: {
    flexDirection: 'row',
    gap: 8,
  },
  logoutButton: {
    marginTop: 20,
    backgroundColor: '#FF3B30',
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 40,
  },
  logoutText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  profileButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    marginVertical: 12,
    gap: 12,
  },
  profileButtonText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: '#007AFF',
  },
});
