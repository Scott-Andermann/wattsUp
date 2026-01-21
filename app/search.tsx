import React from "react";
import { Text, View } from "react-native";

const SearchScreen = () => {
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000' }}>
      <Text style={{ fontSize: 24, fontWeight: 'bold', color: "#fff" }}>Search</Text>
    </View>
  );
}

export default SearchScreen;