import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* User Info Section */}
        <Pressable onPress={() => router.push('/profile')}  >
          <ThemedView style={styles.userInfoSection}>
            <Image 
              source={{ uri: 'https://placehold.co/100x100?text=Profile' }} 
              style={styles.profileImage}
              />
            <ThemedView style={styles.userDetails}>
              <ThemedText type="subtitle">User 123</ThemedText>
              <ThemedText>FTP: 278W</ThemedText>
              <ThemedText>Rides: 24</ThemedText>
            </ThemedView>
          </ThemedView>
        </Pressable>

        {/* Featured Ride Section */}
        <ThemedView style={styles.section}>
          <ThemedText type="subtitle" style={styles.sectionHeader}>Featured Ride</ThemedText>
          <Pressable 
            style={styles.chartPlaceholder}
            onPress={() => router.push({pathname: '../ride', params: {id: 2, type: "featured"}})}
          >
            <ThemedText>Chart</ThemedText>
          </Pressable>
        </ThemedView>

        {/* Last Ride Section */}
        <ThemedView style={styles.section}>
          <ThemedText type="subtitle" style={styles.sectionHeader}>Last Ride</ThemedText>
          <Pressable 
            style={styles.chartPlaceholder}
            onPress={() => router.push({pathname: '../ride', params: {id: 1, type: "last"}})}
          >
            <ThemedText>Chart</ThemedText>
          </Pressable>
        </ThemedView>

        {/* Action Buttons Section */}
        <ThemedView style={styles.buttonSection}>
          <Pressable 
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            onPress={() => router.push('/build')}
          >
            <ThemedText type="defaultSemiBold">Build a Ride</ThemedText>
          </Pressable>

          <Pressable 
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            onPress={() => router.push('../search')}
          >
            <ThemedText type="defaultSemiBold">Search</ThemedText>
          </Pressable>
        </ThemedView>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 24,
    gap: 24,
    paddingBottom: 72,
  },
  userInfoSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
    marginBottom: 10,
  },
  profileImage: {
    width: 100,
    height: 100,
    borderRadius: 12,
    backgroundColor: '#ccc',
  },
  userDetails: {
    gap: 4,
  },
  section: {
    gap: 12,
  },
  sectionHeader: {
    fontSize: 18,
    fontWeight: '600',
  },
  chartPlaceholder: {
    height: 180,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#333',
    justifyContent: 'center',
    alignItems: 'center',
    borderStyle: 'solid',
  },
  buttonSection: {
    gap: 16,
    marginTop: 10,
    paddingBottom: 24,
  },
  button: {
    height: 56,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#333',
    justifyContent: 'center',
    alignItems: 'center',
    borderStyle: 'solid',
    backgroundColor: 'transparent',
  },
  buttonPressed: {
    opacity: 0.7,
    backgroundColor: 'rgba(0,0,0,0.05)',
  },
});
