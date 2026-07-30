/* eslint-disable react/no-children-prop */
import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { IconSymbol } from "@/components/ui/IconSymbol";
import { useThemeColor } from "@/hooks/useThemeColor";
import { getUserProfile, updateUserProfile } from "@/services/firestore";
import { getProfileImage, saveProfileImage } from "@/services/storage";
import type { UserProfile } from "@/utilities/types";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";

const ProfileScreen = () => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const tintColor = useThemeColor({}, "tint");
  const textColor = useThemeColor({}, "text");
  const inputBgColor = useThemeColor({ light: "#f8f8f8", dark: "#252323" }, "background");
  const borderColor = useThemeColor({ light: "#eee", dark: "#333" }, "icon");
  const placeholderColor = useThemeColor({ light: "#999", dark: "#666" }, "text");

  const [localImage, setLocalImage] = useState<string | null>(null);

  const { data: profile, isLoading: isFetching } = useQuery({
    queryKey: ["userProfile"],
    queryFn: getUserProfile,
  });

  const mutation = useMutation({
    mutationFn: updateUserProfile,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["userProfile"] });
      Alert.alert("Success", "Profile updated successfully");
      router.back();
    },
    onError: (error: any) => {
      Alert.alert("Error", error.message || "Failed to update profile");
    },
  });

  const form = useForm({
    defaultValues: {
      name: profile?.name || "",
      age: profile?.age,
      weight: profile?.weight,
      height: profile?.height,
    } as UserProfile,
    onSubmit: async ({ value }) => {
      mutation.mutate(value);
    },
  });

  useEffect(() => {
    const loadImage = async () => {
      const uri = await getProfileImage();
      if (uri) setLocalImage(uri);
    };
    loadImage();
  }, []);

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });

    if (!result.canceled) {
      const uri = result.assets[0].uri;
      setLocalImage(uri);
      await saveProfileImage(uri);
      // We can also invalidate a local cache if needed, but for now we just update state
    }
  };

  if (isFetching) {
    return (
      <ThemedView style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={tintColor} />
      </ThemedView>
    );
  }

  const handleNumericChange = (field: any, value: string) => {
    const numValue = value === "" ? undefined : parseFloat(value);
    field.handleChange(numValue);
  };

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Pressable onPress={() => router.back()} style={styles.backButton}>
              <IconSymbol name="chevron.left" size={24} color={textColor} />
            </Pressable>
            <ThemedText type="title" style={styles.title}>Edit Profile</ThemedText>
            <View style={{ width: 40 }} />
          </View>

          <View style={styles.avatarContainer}>
            <Pressable onPress={pickImage} style={({ pressed }) => [styles.avatarPlaceholder, { backgroundColor: tintColor + "15", opacity: pressed ? 0.7 : 1 }]}>
              {localImage ? (
                <Image source={{ uri: localImage }} style={styles.avatarImage} />
              ) : (
                <IconSymbol name="person.fill" size={60} color={tintColor} />
              )}
              <View style={[styles.editBadge, { backgroundColor: tintColor }]}>
                <IconSymbol name="paperplane.fill" size={12} color="#fff" />
              </View>
            </Pressable>
          </View>

          <View style={styles.form}>
            <form.Field
              name="name"
              children={(field) => (
                <View style={styles.inputGroup}>
                  <ThemedText type="defaultSemiBold" style={styles.label}>Full Name</ThemedText>
                  <TextInput
                    style={[styles.input, { backgroundColor: inputBgColor, borderColor: borderColor, color: textColor }]}
                    placeholder="Enter your name"
                    placeholderTextColor={placeholderColor}
                    value={field.state.value}
                    onChangeText={field.handleChange}
                  />
                </View>
              )}
            />

            <form.Field
              name="age"
              children={(field) => (
                <View style={styles.inputGroup}>
                  <ThemedText type="defaultSemiBold" style={styles.label}>Age</ThemedText>
                  <TextInput
                    style={[styles.input, { backgroundColor: inputBgColor, borderColor: borderColor, color: textColor }]}
                    placeholder="Enter your age"
                    placeholderTextColor={placeholderColor}
                    value={field.state.value?.toString() || ""}
                    onChangeText={(v) => handleNumericChange(field, v)}
                    keyboardType="numeric"
                  />
                </View>
              )}
            />

            <View style={styles.row}>
              <form.Field
                name="weight"
                children={(field) => (
                  <View style={[styles.inputGroup, { flex: 1 }]}>
                    <ThemedText type="defaultSemiBold" style={styles.label}>Weight (kg)</ThemedText>
                    <TextInput
                      style={[styles.input, { backgroundColor: inputBgColor, borderColor: borderColor, color: textColor }]}
                      placeholder="e.g. 75"
                      placeholderTextColor={placeholderColor}
                      value={field.state.value?.toString() || ""}
                      onChangeText={(v) => handleNumericChange(field, v)}
                      keyboardType="numeric"
                    />
                  </View>
                )}
              />
              <View style={{ width: 16 }} />
              <form.Field
                name="height"
                children={(field) => (
                  <View style={[styles.inputGroup, { flex: 1 }]}>
                    <ThemedText type="defaultSemiBold" style={styles.label}>Height (cm)</ThemedText>
                    <TextInput
                      style={[styles.input, { backgroundColor: inputBgColor, borderColor: borderColor, color: textColor }]}
                      placeholder="e.g. 180"
                      placeholderTextColor={placeholderColor}
                      value={field.state.value?.toString() || ""}
                      onChangeText={(v) => handleNumericChange(field, v)}
                      keyboardType="numeric"
                    />
                  </View>
                )}
              />
            </View>

            <form.Subscribe
              selector={(state) => [state.canSubmit, state.isSubmitting]}
              children={([canSubmit, isSubmitting]) => (
                <Pressable
                  style={[
                    styles.saveButton,
                    { backgroundColor: tintColor },
                    (!canSubmit || mutation.isPending) && styles.buttonDisabled,
                  ]}
                  onPress={() => form.handleSubmit()}
                  disabled={!canSubmit || mutation.isPending}
                >
                  {mutation.isPending ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <ThemedText type="defaultSemiBold" style={styles.saveButtonText}>Save Changes</ThemedText>
                  )}
                </Pressable>
              )}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: Platform.OS === "ios" ? 60 : 40,
    paddingBottom: 40,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 32,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  title: {
    fontSize: 24,
  },
  avatarContainer: {
    alignItems: "center",
    marginBottom: 32,
  },
  avatarPlaceholder: {
    width: 120,
    height: 120,
    borderRadius: 60,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 4,
    borderColor: "rgba(0,0,0,0.05)",
    overflow: 'hidden',
    position: 'relative',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  editBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  form: {
    gap: 24,
  },
  inputGroup: {
    gap: 8,
  },
  row: {
    flexDirection: "row",
  },
  label: {
    fontSize: 14,
    marginLeft: 4,
    opacity: 0.8,
  },
  input: {
    height: 56,
    borderRadius: 16,
    paddingHorizontal: 16,
    fontSize: 16,
    borderWidth: 1,
  },
  saveButton: {
    height: 56,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: "#fff",
    fontSize: 17,
  },
});

export default ProfileScreen;