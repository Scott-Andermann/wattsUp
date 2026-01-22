import { useLocalSearchParams } from "expo-router";
import React from "react";
import { Text, View } from "react-native";

const ProfileScreen = () => {
  const params = useLocalSearchParams();
  console.log(params)
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff' }}>
      <Text style={{ fontSize: 24, fontWeight: 'bold', color: "#fff" }}>Profile</Text>
    </View>
  );
}

export default ProfileScreen;