import React from "react";
import { Stack } from "expo-router";
import { useTheme } from "@/lib/theme-context";

export default function PayTrackLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.ivory },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="scanner" />
      <Stack.Screen name="preview" />
      <Stack.Screen name="result" />
      <Stack.Screen name="categorize" />
      <Stack.Screen name="history" />
    </Stack>
  );
}
