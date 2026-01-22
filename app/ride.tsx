import { useLocalSearchParams } from "expo-router";
import React from "react";
import { Text, View } from "react-native";

const RideScreen = () => {
  const params = useLocalSearchParams();
  console.log(params)
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000' }}>
      <Text style={{ fontSize: 24, fontWeight: 'bold', color: "#fff" }}>Ride</Text>
    </View>
  );
}

export default RideScreen;